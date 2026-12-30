import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  SlidingKeyRateLimiter,
  hashAdminPasswordScrypt,
  hmacSha256Hex,
  isDisallowedLuckPermsGroup,
  signPluginRequest,
  verifyAdminPasswordScrypt,
  verifyPluginSignature,
  verifyWebhookHmacSignature,
} from './tuPluginCrypto.js';
import { TuPluginStore } from './tuPluginStore.js';
import { fetchRemoteRankStoreData } from './rankStoreSync.js';

function createTempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tu-plugin-test-'));
  const filePath = path.join(dir, 'tu-plugin-store.json');
  return {
    store: new TuPluginStore(filePath),
    filePath,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

const TEST_SECRET = 'test-plugin-signing-secret-123456';
const TEST_PEPPER = 'test-id-code-pepper-secret-789012';

test('plugin HMAC signing accepts valid request and rejects tampering, skew, and nonce replay', () => {
  const seen = new Map<string, number>();
  const nowMs = Date.UTC(2026, 11, 30, 12, 0, 0);
  const ts = Math.floor(nowMs / 1000);
  const nonce = crypto.randomUUID();
  const body = JSON.stringify({ online: 12 });
  const sig = signPluginRequest({
    secret: TEST_SECRET,
    method: 'POST',
    pathAndQuery: '/api/plugin/snapshot',
    timestamp: ts,
    nonce,
    rawBody: body,
  });

  const ok = verifyPluginSignature({
    secret: TEST_SECRET,
    method: 'POST',
    pathAndQuery: '/api/plugin/snapshot',
    timestampHeader: String(ts),
    nonceHeader: nonce,
    signatureHeader: sig,
    rawBody: body,
    nowMs,
    hasSeenNonce: (n) => seen.has(n),
    recordNonce: (n, t) => seen.set(n, t),
  });
  assert.equal(ok.ok, true);

  // Nonce replay must be rejected
  const replay = verifyPluginSignature({
    secret: TEST_SECRET,
    method: 'POST',
    pathAndQuery: '/api/plugin/snapshot',
    timestampHeader: String(ts),
    nonceHeader: nonce,
    signatureHeader: sig,
    rawBody: body,
    nowMs,
    hasSeenNonce: (n) => seen.has(n),
    recordNonce: (n, t) => seen.set(n, t),
  });
  assert.equal(replay.ok, false);
  assert.equal(replay.status, 401);

  // Clock drift > 60s must be rejected
  const oldTs = ts - 61;
  const oldNonce = crypto.randomUUID();
  const oldSig = signPluginRequest({
    secret: TEST_SECRET,
    method: 'POST',
    pathAndQuery: '/api/plugin/snapshot',
    timestamp: oldTs,
    nonce: oldNonce,
    rawBody: body,
  });
  const skew = verifyPluginSignature({
    secret: TEST_SECRET,
    method: 'POST',
    pathAndQuery: '/api/plugin/snapshot',
    timestampHeader: String(oldTs),
    nonceHeader: oldNonce,
    signatureHeader: oldSig,
    rawBody: body,
    nowMs,
    hasSeenNonce: (n) => seen.has(n),
    recordNonce: (n, t) => seen.set(n, t),
  });
  assert.equal(skew.ok, false);
  assert.equal(skew.status, 401);

  // Tampered body must be rejected
  const tamperNonce = crypto.randomUUID();
  const tamperSig = signPluginRequest({
    secret: TEST_SECRET,
    method: 'POST',
    pathAndQuery: '/api/plugin/snapshot',
    timestamp: ts,
    nonce: tamperNonce,
    rawBody: body,
  });
  const tamper = verifyPluginSignature({
    secret: TEST_SECRET,
    method: 'POST',
    pathAndQuery: '/api/plugin/snapshot',
    timestampHeader: String(ts),
    nonceHeader: tamperNonce,
    signatureHeader: tamperSig,
    rawBody: JSON.stringify({ online: 999 }),
    nowMs,
    hasSeenNonce: (n) => seen.has(n),
    recordNonce: (n, t) => seen.set(n, t),
  });
  assert.equal(tamper.ok, false);
  assert.equal(tamper.status, 401);
});

test('ranks reject staff/default groups, produce stable ETags, and omit deleted ranks', () => {
  const { store, cleanup } = createTempStore();
  try {
    assert.equal(isDisallowedLuckPermsGroup('default'), true);
    assert.equal(isDisallowedLuckPermsGroup('admin'), true);
    assert.equal(isDisallowedLuckPermsGroup('owner'), true);
    assert.equal(isDisallowedLuckPermsGroup('moderator'), true);
    assert.equal(isDisallowedLuckPermsGroup('staff'), true);
    assert.equal(isDisallowedLuckPermsGroup('*'), true);
    assert.equal(isDisallowedLuckPermsGroup('supporter_1'), false);

    const bad = store.upsertRank(
      {
        name: 'Bad',
        price: 100,
        currency: 'INR',
        perks: [],
        icon: 'tu:rank_1',
        luckpermsGroup: 'admin',
        prefix: '[ADMIN]',
        active: true,
      },
      'tester'
    );
    assert.equal(bad.ok, false);

    const good = store.upsertRank(
      {
        id: 'supporter',
        name: 'Supporter',
        price: 149,
        currency: 'INR',
        perks: ['Gold prefix'],
        icon: 'tu:rank_2',
        luckpermsGroup: 'supporter_cosmetic',
        prefix: '[SUPPORTER]',
        active: true,
      },
      'tester'
    );
    assert.equal(good.ok, true);

    const first = store.listPluginRanks();
    const second = store.listPluginRanks();
    assert.equal(first.etag, second.etag);
    assert.equal(first.ranks.length, 1);

    assert.equal(store.deleteRank('supporter', 'tester'), true);
    const afterDelete = store.listPluginRanks();
    assert.equal(afterDelete.ranks.length, 0);
    assert.notEqual(afterDelete.etag, first.etag);
  } finally {
    cleanup();
  }
});

test('orders enforce server price, webhook idempotency, 5-failure threshold, and refund revocation', () => {
  const { store, cleanup } = createTempStore();
  try {
    store.upsertRank(
      {
        id: 'vip',
        name: 'VIP Cosmetic',
        price: 199,
        currency: 'INR',
        perks: ['Cosmetic flair'],
        icon: 'tu:rank_1',
        luckpermsGroup: 'tu_vip',
        prefix: '[VIP]',
        active: true,
      },
      'tester'
    );
    store.upsertCards(
      [
        {
          uuid: '11111111-1111-4111-8111-111111111111',
          name: 'TamilBuilder',
          id: 'TU-1001',
          rank: 'Member',
          joined: '30 Dec 2026',
          playtime: '12h 40m',
          discordLinked: true,
          supporter: false,
          stats: { kills: 5, deaths: 1, kd: 5, blocks: 2500, mobs: 40, balance: 500, lastSeen: 'now' },
          statsHidden: false,
          profileHidden: false,
          revoked: false,
          warps: [{ name: 'spawn', visits: 10 }],
          social: [],
          code: 'SECRET-CODE-1',
        },
      ],
      TEST_PEPPER
    );

    const created = store.createPendingOrder({ username: 'TamilBuilder', rankId: 'vip' });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(created.order.amount, 199);
    assert.equal(created.order.status, 'pending');

    // Webhook signature verification helper
    const payload = JSON.stringify({ eventId: 'evt_1', orderId: created.order.id });
    const whSecret = 'webhook-secret-value';
    const goodSig = hmacSha256Hex(whSecret, payload);
    assert.equal(
      verifyWebhookHmacSignature({ secret: whSecret, rawBody: payload, providedSignatureHex: goodSig }),
      true
    );
    assert.equal(
      verifyWebhookHmacSignature({ secret: whSecret, rawBody: payload, providedSignatureHex: '0'.repeat(64) }),
      false
    );

    // Repeat webhook is idempotent
    const p1 = store.applyVerifiedWebhookEvent({
      eventId: 'evt_paid_1',
      orderId: created.order.id,
      type: 'payment.paid',
      amountMatchesServer: true,
    });
    assert.equal(p1.ok, true);
    assert.equal(p1.ok && p1.duplicate, false);

    const p2 = store.applyVerifiedWebhookEvent({
      eventId: 'evt_paid_1',
      orderId: created.order.id,
      type: 'payment.paid',
      amountMatchesServer: true,
    });
    assert.equal(p2.ok, true);
    assert.equal(p2.ok && p2.duplicate, true);

    assert.equal(store.listPluginOrders(['paid']).length, 1);

    // 5 failures marks order failed
    for (let i = 1; i <= 4; i++) {
      const f = store.markOrderFailedAttempt(created.order.id, `fail ${i}`);
      assert.equal(f.ok && f.order.status, 'paid');
    }
    const f5 = store.markOrderFailedAttempt(created.order.id, 'fail 5');
    assert.equal(f5.ok && f5.order.status, 'failed');
    assert.equal(store.listPluginOrders(['paid']).length, 0);

    // Admin requeue restores to paid queue
    const req = store.adminRequeueOrder(created.order.id, 'admin');
    assert.equal(req.ok && req.order.status, 'paid');

    // Deliver idempotently
    const d1 = store.markOrderDelivered(created.order.id);
    assert.equal(d1.ok && d1.order.status, 'delivered');
    assert.equal(d1.ok && d1.idempotent, false);
    const d2 = store.markOrderDelivered(created.order.id);
    assert.equal(d2.ok && d2.idempotent, true);
    assert.equal(store.listPluginOrders(['paid']).length, 0);

    // Refund sets revoked and queues until confirmed
    const rev = store.applyVerifiedWebhookEvent({
      eventId: 'evt_refund_1',
      orderId: created.order.id,
      type: 'payment.refunded',
    });
    assert.equal(rev.ok && rev.order.status, 'revoked');
    assert.equal(store.listPluginOrders(['revoked']).length, 1);

    const rConf = store.markOrderRevokedConfirmed(created.order.id);
    assert.equal(rConf.ok, true);
    assert.equal(store.listPluginOrders(['revoked']).length, 0);
  } finally {
    cleanup();
  }
});

test('card verification hashes codes with HMAC-SHA256 and honours privacy/revocation rules', () => {
  const { store, filePath, cleanup } = createTempStore();
  try {
    const rawCode = 'TU-PLAIN-9988';
    store.upsertCards(
      [
        {
          uuid: '22222222-2222-4222-8222-222222222222',
          name: 'HiddenStatsPlayer',
          id: 'TU-2002',
          rank: 'Member',
          joined: '30 Dec 2026',
          playtime: '5h 10m',
          discordLinked: false,
          supporter: true,
          stats: { kills: 99, deaths: 2, kd: 49.5, blocks: 1000, mobs: 50, balance: 200, lastSeen: 'now' },
          statsHidden: true,
          profileHidden: false,
          revoked: false,
          warps: [{ name: 'market', visits: 3 }],
          social: [{ platform: 'YouTube', url: 'https://youtube.com/@example' }],
          code: rawCode,
        },
        {
          uuid: '33333333-3333-4333-8333-333333333333',
          name: 'RevokedPlayer',
          id: 'TU-3003',
          rank: 'Member',
          joined: '30 Dec 2026',
          playtime: '1h 0m',
          discordLinked: false,
          supporter: false,
          stats: { kills: 0, deaths: 0, kd: 0, blocks: 10, mobs: 0, balance: 0, lastSeen: 'now' },
          statsHidden: false,
          profileHidden: false,
          revoked: true,
          warps: [],
          social: [],
          code: 'REVOKED-SECRET',
        },
        {
          uuid: '44444444-4444-4444-8444-444444444444',
          name: 'PrivateProfile',
          id: 'TU-4004',
          rank: 'Member',
          joined: '30 Dec 2026',
          playtime: '2h 0m',
          discordLinked: false,
          supporter: false,
          stats: { kills: 1, deaths: 1, kd: 1, blocks: 50, mobs: 2, balance: 10, lastSeen: 'now' },
          statsHidden: false,
          profileHidden: true,
          revoked: false,
          warps: [],
          social: [],
        },
      ],
      TEST_PEPPER
    );

    // Ensure plaintext codes are NEVER persisted to disk
    const persistedRaw = fs.readFileSync(filePath, 'utf-8');
    assert.equal(persistedRaw.includes(rawCode), false);
    assert.equal(persistedRaw.includes('REVOKED-SECRET'), false);

    // Valid card with statsHidden returns stats: null
    const valid = store.verifyCardByIdAndCode('TU-2002', rawCode, TEST_PEPPER);
    assert.equal(valid.status, 'valid');
    if (valid.status === 'valid') {
      assert.equal(valid.stats, null);
    }

    // Wrong code on revoked card returns not_found (never leaks revoked status)
    assert.deepEqual(store.verifyCardByIdAndCode('TU-3003', 'WRONG', TEST_PEPPER), {
      status: 'not_found',
    });

    // Right code on revoked card returns revoked
    assert.deepEqual(store.verifyCardByIdAndCode('TU-3003', 'REVOKED-SECRET', TEST_PEPPER), {
      status: 'revoked',
    });

    // Public player card privacy checks
    const pub = store.getPublicPlayerCard('HiddenStatsPlayer');
    assert.ok(pub);
    assert.equal(pub.stats, null);
    assert.equal('codeHash' in pub, false);
    assert.equal(store.getPublicPlayerCard('RevokedPlayer'), null);
    assert.equal(store.getPublicPlayerCard('PrivateProfile'), null);
  } finally {
    cleanup();
  }
});

test('scrypt password hashing and rate limiter work correctly', () => {
  const hash = hashAdminPasswordScrypt('SuperStrongPass!2026');
  assert.equal(verifyAdminPasswordScrypt('SuperStrongPass!2026', hash), true);
  assert.equal(verifyAdminPasswordScrypt('wrong', hash), false);

  const limiter = new SlidingKeyRateLimiter(2, 60_000);
  assert.equal(limiter.consume('ip:1', 1000).allowed, true);
  assert.equal(limiter.consume('ip:1', 1001).allowed, true);
  assert.equal(limiter.consume('ip:1', 1002).allowed, false);
});

test('admin panel config persists settings, masks secrets, hashes passwords, and never leaks secrets publicly', () => {
  const { store, filePath, cleanup } = createTempStore();
  try {
    const gen = store.generateAndStoreSecret('pluginSigningSecret', 'admin@example.com');
    assert.equal(gen.secret.length, 64);
    assert.equal(store.getEffectivePluginSigningSecret(), gen.secret);

    const updated = store.updateAdminConfig(
      {
        settings: {
          paymentProvider: 'razorpay',
          defaultCurrency: 'USD',
          livePollSeconds: 5,
          liveStaleSeconds: 20,
          maxFailureAttempts: 3,
          storePageTitle: 'Tamil Store',
        },
        secrets: {
          idCodePepper: 'pepper-configured-from-admin-panel-1234',
          paymentWebhookSecret: 'webhook-configured-from-admin-panel-5678',
          adminPassword: 'AdminPanelPassword!99',
        },
      },
      'admin@example.com'
    );

    // Admin view returns masked previews, NEVER plaintext secrets
    assert.equal(updated.checkoutConfigured, true);
    assert.equal(updated.secrets.pluginSigningSecret.source, 'admin_panel');
    assert.equal(updated.secrets.pluginSigningSecret.preview.includes(gen.secret), false);
    assert.equal(updated.secrets.idCodePepper.preview.includes('pepper-configured'), false);
    assert.equal(updated.secrets.adminPasswordHash.preview.startsWith('scrypt$'), true);

    // Plaintext password is never written to disk
    const disk = fs.readFileSync(filePath, 'utf-8');
    assert.equal(disk.includes('AdminPanelPassword!99'), false);
    assert.equal(
      verifyAdminPasswordScrypt('AdminPanelPassword!99', store.getEffectiveAdminPasswordHash()),
      true
    );

    // Reveal returns active value and logs event without storing plaintext secret in audit log
    const revealed = store.revealEffectiveSecret('pluginSigningSecret', 'admin@example.com');
    assert.equal(revealed, gen.secret);
    const revealEntry = store.listAuditLogs().find((l) => l.action === 'config.secret_revealed');
    assert.ok(revealEntry);
    assert.equal(revealEntry.detail.includes(gen.secret), false);

    // Public config never includes any secrets or hashes
    const pub = store.getPublicConfig() as unknown as Record<string, unknown>;
    assert.equal(pub.storePageTitle, 'Tamil Store');
    assert.equal(pub.livePollSeconds, 5);
    assert.equal(pub.checkoutConfigured, true);
    assert.equal('secrets' in pub, false);
    assert.equal('pluginSigningSecret' in pub, false);
    assert.equal('idCodePepper' in pub, false);
    assert.equal('paymentWebhookSecret' in pub, false);
  } finally {
    cleanup();
  }
});

test('own payment gateway (tu_pay) enforces proof review, blocks duplicate UTRs, and queues approved orders', () => {
  const { store, cleanup } = createTempStore();
  try {
    assert.equal(store.getPublicConfig().paymentProvider, 'tu_pay');
    assert.equal(
      store.getPublicConfig().externalCheckoutUrl,
      'https://tamilulagamsmpranks.vercel.app/checkout'
    );
    assert.equal(store.isCheckoutConfigured(), true);

    store.updateAdminConfig({ settings: { externalCheckoutUrl: '' } }, 'admin@example.com');
    assert.equal(store.isCheckoutConfigured(), false);

    // Configuring UPI ID enables direct pay checkout
    store.updateAdminConfig(
      {
        settings: {
          paymentProvider: 'tu_pay',
          gatewayDisplayName: 'Tamil Ulagam Direct Pay',
          gatewayUpiId: 'tamilulagam@upi',
          gatewayPayeeName: 'Tamil Ulagam SMP',
        },
      },
      'admin@example.com'
    );
    assert.equal(store.isCheckoutConfigured(), true);
    assert.equal(store.getPublicConfig().gatewayUpiId, 'tamilulagam@upi');

    store.upsertRank(
      {
        id: 'hero',
        name: 'Hero Cosmetic',
        price: 299,
        currency: 'INR',
        perks: ['Cosmetic tag'],
        icon: 'tu:rank_2',
        luckpermsGroup: 'tu_hero',
        prefix: '[HERO]',
        active: true,
      },
      'admin'
    );
    store.upsertCards(
      [
        {
          uuid: '55555555-5555-4555-8555-555555555555',
          name: 'DirectBuyer',
          id: 'TU-5005',
          rank: 'Member',
          joined: '30 Dec 2026',
          playtime: '8h 20m',
          discordLinked: true,
          supporter: false,
          stats: { kills: 2, deaths: 1, kd: 2, blocks: 900, mobs: 15, balance: 150, lastSeen: 'now' },
          statsHidden: false,
          profileHidden: false,
          revoked: false,
          warps: [],
          social: [],
        },
      ],
      TEST_PEPPER
    );

    const o1 = store.createPendingOrder({ username: 'DirectBuyer', rankId: 'hero' });
    const o2 = store.createPendingOrder({ username: 'DirectBuyer', rankId: 'hero' });
    assert.equal(o1.ok && o2.ok, true);
    if (!o1.ok || !o2.ok) return;

    // Invalid short UTR rejected
    const badProof = store.submitOwnGatewayProof({ orderId: o1.order.id, transactionRef: '123' });
    assert.equal(badProof.ok, false);
    if (!badProof.ok) assert.equal(badProof.status, 400);

    // Valid proof keeps order pending (buyer cannot mark paid)
    const goodProof = store.submitOwnGatewayProof({
      orderId: o1.order.id,
      transactionRef: '412345678901',
      payerNote: 'Paid via GPay',
    });
    assert.equal(goodProof.ok, true);
    if (!goodProof.ok) return;
    assert.equal(goodProof.order.status, 'pending');
    assert.equal(goodProof.order.paymentReviewStatus, 'awaiting_verification');
    assert.equal(store.listPluginOrders(['paid']).length, 0);

    // Duplicate UTR on another order rejected with 409
    const dupProof = store.submitOwnGatewayProof({
      orderId: o2.order.id,
      transactionRef: '412345678901',
    });
    assert.equal(dupProof.ok, false);
    if (!dupProof.ok) assert.equal(dupProof.status, 409);

    // Admin rejection marks rejected and frees the UTR
    const rejected = store.adminRejectOrderPayment(o1.order.id, 'admin', 'UTR mismatch');
    assert.equal(rejected.ok, true);
    if (rejected.ok) {
      assert.equal(rejected.order.status, 'pending');
      assert.equal(rejected.order.paymentReviewStatus, 'rejected');
    }
    const retryProof = store.submitOwnGatewayProof({
      orderId: o1.order.id,
      transactionRef: '412345678909',
    });
    assert.equal(retryProof.ok, true);

    // Admin approval marks paid and queues for plugin delivery
    const approved = store.adminApproveOrderPayment(o1.order.id, 'admin@example.com');
    assert.equal(approved.ok, true);
    if (approved.ok) {
      assert.equal(approved.order.status, 'paid');
      assert.equal(approved.order.paymentReviewStatus, 'approved');
    }
    assert.equal(store.listPluginOrders(['paid']).length, 1);
    assert.equal(
      store.listAuditLogs().some((l) => l.action === 'order.payment_approved'),
      true
    );
  } finally {
    cleanup();
  }
});

test('remote rank store sync decodes Firestore storeConfig/storeRanks and filters disallowed staff groups', async () => {
  const payload = {
    updateTime: '2026-12-30T00:00:00Z',
    fields: {
      siteCustomization: {
        mapValue: {
          fields: {
            storeConfig: {
              mapValue: {
                fields: {
                  storeName: { stringValue: 'TAMIL ULAGAM RANK STORE' },
                  currencySymbol: { stringValue: '₹' },
                  promoCode: { stringValue: 'launch' },
                  promoDiscountPercent: { integerValue: '2' },
                  upiId: { stringValue: 'example@oksbi' },
                },
              },
            },
            storeRanks: {
              arrayValue: {
                values: [
                  {
                    mapValue: {
                      fields: {
                        id: { stringValue: 'vip' },
                        name: { stringValue: 'VIP' },
                        price: { integerValue: '199' },
                        luckpermsGroup: { stringValue: 'vip' },
                        chatPrefix: { stringValue: '[VIP]' },
                        active: { booleanValue: true },
                        perks: { arrayValue: { values: [{ stringValue: 'Gold tag' }] } },
                      },
                    },
                  },
                  {
                    mapValue: {
                      fields: {
                        id: { stringValue: 'bad_staff' },
                        name: { stringValue: 'FakeAdmin' },
                        price: { integerValue: '10' },
                        luckpermsGroup: { stringValue: 'admin' },
                        active: { booleanValue: true },
                      },
                    },
                  },
                ],
              },
            },
          },
        },
      },
    },
  };

  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const fetched = await fetchRemoteRankStoreData({
      force: true,
      docUrl: `http://127.0.0.1:${addr.port}/doc`,
    });
    assert.equal(fetched.ok, true);
    if (!fetched.ok) return;
    assert.equal(fetched.meta.currency, 'INR');
    assert.equal(fetched.meta.promoCode, 'LAUNCH');
    assert.equal(fetched.meta.promoDiscountPercent, 2);
    assert.equal(fetched.meta.upiId, 'example@oksbi');
    assert.equal(fetched.ranks.length, 1);
    assert.equal(fetched.ranks[0].id, 'vip');
    assert.equal(fetched.ranks[0].price, 199);
    assert.deepEqual(fetched.ranks[0].perks, ['Gold tag']);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('cloud sync payload excludes secrets, normalizes baseApiUrl, and hydrates cold stores cleanly', () => {
  const first = createTempStore();
  const second = createTempStore();
  try {
    first.store.updateAdminConfig(
      {
        settings: {
          baseApiUrl: 'https://tamilulagamsmp.fun///',
          gatewayUpiId: 'tamilulagam@upi',
          defaultCurrency: 'usd',
          showStoreNav: false,
        },
        secrets: {
          pluginSigningSecret: 'super-secret-plugin-signing-key-1234',
        },
      },
      'admin@example.com'
    );
    assert.equal(first.store.wasLastSaveSuccessful(), true);
    assert.equal(first.store.getSettings().baseApiUrl, 'https://tamilulagamsmp.fun');
    assert.equal(first.store.getSettings().defaultCurrency, 'USD');
    first.store.upsertRank(
      {
        id: 'legend',
        name: 'Legend',
        price: 15,
        currency: 'USD',
        perks: ['Cosmetic tag'],
        icon: 'tu:rank_3',
        luckpermsGroup: 'legend',
        prefix: '[Legend]',
        active: true,
      },
      'admin@example.com'
    );

    const cloudPayload = first.store.getCloudSyncPayload();
    assert.equal('secrets' in (cloudPayload as Record<string, unknown>), false);
    assert.equal(cloudPayload.ranks.length, 1);

    const hydrated = second.store.hydrateFromCloudSnapshot(cloudPayload);
    assert.equal(hydrated, true);
    assert.equal(second.store.getSettings().gatewayUpiId, 'tamilulagam@upi');
    assert.equal(second.store.getSettings().showStoreNav, false);
    assert.equal(second.store.listAdminRanks().length, 1);

    const secretHydrated = second.store.hydrateSecretsFromEnvStore({
      TU_PLUGIN_SIGNING_SECRET: 'super-secret-plugin-signing-key-1234',
    });
    assert.equal(secretHydrated, true);
    assert.equal(
      second.store.getEffectivePluginSigningSecret(),
      'super-secret-plugin-signing-key-1234'
    );
  } finally {
    first.cleanup();
    second.cleanup();
  }
});
