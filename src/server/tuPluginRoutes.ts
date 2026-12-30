import crypto from 'crypto';
import type express from 'express';
import { z } from 'zod';
import {
  ALLOWED_RANK_ICONS,
  SlidingKeyRateLimiter,
  getClientIp,
  hmacSha256Hex,
  timingSafeHexEqual,
  verifyAdminPasswordScrypt,
  verifyPluginSignature,
  verifyWebhookHmacSignature,
} from './tuPluginCrypto.js';
import {
  getTuPluginStore,
  type TuPluginStore,
  type TuStoredSecrets,
} from './tuPluginStore.js';
import {
  fetchRemoteRankStoreData,
  getCachedRemoteStoreMeta,
  syncRanksFromRemoteStore,
} from './rankStoreSync.js';

export type TuEnvSecretKey =
  | 'TU_PLUGIN_SIGNING_SECRET'
  | 'TU_ID_CODE_PEPPER'
  | 'TU_ADMIN_PASSWORD_HASH'
  | 'TU_ADMIN_SESSION_SECRET'
  | 'TU_PAYMENT_WEBHOOK_SECRET';

export interface TuPluginRoutesDeps {
  store?: TuPluginStore;
  verifyAdminWithPermission: (
    req: express.Request,
    perms?: Array<
      | 'reviewApplications'
      | 'deleteApplications'
      | 'customizeSite'
      | 'managePrograms'
      | 'manageDiscord'
      | 'manageEmails'
      | 'manageTeam'
    >
  ) => Promise<
    | { ok: true; caller: { uid: string; email: string; idToken?: string } }
    | { ok: false; status: 401 | 403; error: string }
  >;
  hydrateTuCloudState?: (
    idToken: string,
    force?: boolean
  ) => Promise<{
    settings?: unknown;
    ranks?: unknown;
    envValues?: Partial<Record<string, string>>;
  } | null>;
  persistTuSettingsAndRanks?: (
    idToken: string,
    uid: string,
    payload: { settings: Record<string, unknown>; ranks: unknown[] }
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  persistTuSecrets?: (
    idToken: string,
    uid: string,
    secretPatch: Partial<Record<TuEnvSecretKey, string | null>>
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
}

const ADMIN_SESSION_COOKIE = 'tu_admin_session';
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;

interface AdminCookieSession {
  actor: string;
  expiresAt: number;
}

const failedReasonSchema = z.object({
  reason: z.string().trim().min(1).max(240),
});

const snapshotSchema = z.object({
  sentAt: z.string().trim().min(1).max(64),
  online: z.number().int().min(0).max(100_000),
  maxPlayers: z.number().int().min(0).max(100_000),
  tps: z.number().min(0).max(25),
  top3: z
    .array(
      z.object({
        position: z.number().int().min(1).max(3),
        name: z.string().trim().min(1).max(32),
        uuid: z.string().trim().max(64).nullable(),
        value: z.union([z.number(), z.string().max(64), z.null()]),
      })
    )
    .max(3),
  supporters: z
    .array(
      z.object({
        name: z.string().trim().max(32).min(1),
        uuid: z.string().trim().max(64).nullable(),
      })
    )
    .max(50),
});

const cardStatsSchema = z.object({
  kills: z.number().min(0).default(0),
  deaths: z.number().min(0).default(0),
  kd: z.number().min(0).default(0),
  blocks: z.number().min(0).default(0),
  mobs: z.number().min(0).default(0),
  balance: z.number().default(0),
  lastSeen: z.string().max(48).optional().default(''),
});

const cardSchema = z.object({
  uuid: z.string().trim().min(8).max(64),
  name: z.string().trim().min(1).max(32),
  id: z.string().trim().min(1).max(48),
  rank: z.string().trim().min(1).max(48),
  joined: z.string().trim().min(1).max(40),
  playtime: z.string().trim().min(1).max(40),
  discordLinked: z.boolean().default(false),
  supporter: z.boolean().default(false),
  stats: cardStatsSchema.nullable().optional(),
  statsHidden: z.boolean().default(false),
  profileHidden: z.boolean().default(false),
  revoked: z.boolean().default(false),
  warps: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(48),
        visits: z.number().min(0).default(0),
      })
    )
    .max(30)
    .optional()
    .default([]),
  social: z
    .array(
      z.object({
        platform: z.string().trim().min(1).max(32),
        url: z
          .string()
          .trim()
          .min(1)
          .max(300)
          .refine((val) => {
            if (!/^https:\/\//i.test(val)) return false;
            try {
              return new URL(val).protocol === 'https:';
            } catch {
              return false;
            }
          }, 'Social URLs must start with https://'),
      })
    )
    .max(12)
    .optional()
    .default([]),
});

const cardsBatchSchema = z.object({
  cards: z.array(cardSchema).max(100, 'A maximum of 100 cards can be upserted per batch.'),
});

const rankInputSchema = z.object({
  id: z.string().trim().max(48).optional(),
  name: z.string().trim().min(1).max(60),
  price: z.number().min(0).max(1_000_000),
  currency: z.string().trim().min(3).max(8).default('INR'),
  perks: z.array(z.string().trim().max(140)).max(20).default([]),
  icon: z.enum(ALLOWED_RANK_ICONS),
  luckpermsGroup: z.string().trim().min(1).max(48),
  prefix: z.string().trim().max(64).default(''),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
  active: z.boolean().default(true),
});

const reorderSchema = z.object({
  orderedIds: z.array(z.string().trim().min(1).max(48)).min(1).max(100),
});

const storeOrderSchema = z.object({
  username: z.string().trim().min(2).max(32).regex(/^[A-Za-z0-9_.]+$/, 'Invalid Minecraft username.'),
  rankId: z.string().trim().min(1).max(48),
});

const playerCheckSchema = z.object({
  username: z.string().trim().min(2).max(32).regex(/^[A-Za-z0-9_.]+$/, 'Invalid Minecraft username.'),
});

const SAFE_QR_IMAGE_RE =
  /^(?:https:\/\/[^\s]+|data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+)$/i;

const adminConfigUpdateSchema = z.object({
  settings: z
    .object({
      storeEnabled: z.boolean().optional(),
      defaultCurrency: z.string().trim().min(3).max(8).optional(),
      cosmeticNoticeText: z.string().trim().min(1).max(500).optional(),
      paymentProvider: z
        .enum(['tu_pay', 'none', 'razorpay', 'stripe', 'paypal', 'cashfree', 'custom_hmac'])
        .optional(),
      allowOrdersWhenCheckoutPending: z.boolean().optional(),
      gatewayDisplayName: z.string().trim().min(1).max(80).optional(),
      gatewayUpiId: z.string().trim().max(100).optional(),
      gatewayPayeeName: z.string().trim().max(80).optional(),
      gatewayQrImageUrl: z
        .string()
        .trim()
        .max(400_000)
        .refine((v) => !v || SAFE_QR_IMAGE_RE.test(v), 'QR code must be an https:// URL or PNG/JPG/WEBP image.')
        .optional(),
      gatewayInstructions: z.string().trim().max(500).optional(),
      gatewaySupportNote: z.string().trim().max(240).optional(),
      externalCheckoutUrl: z
        .string()
        .trim()
        .max(300)
        .refine(
          (v) => !v || /^https:\/\/[^\s]+$/i.test(v),
          'External checkout URL must start with https://.'
        )
        .optional(),
      baseApiUrl: z
        .string()
        .trim()
        .min(8, 'Public Base URL must be a valid https:// or http:// URL.')
        .max(200)
        .refine(
          (v) => /^https?:\/\/[^\s/]+/i.test(v),
          'Public Base URL must start with https:// or http://.'
        )
        .optional(),
      livePollSeconds: z.number().int().min(3).max(60).optional(),
      liveStaleSeconds: z.number().int().min(10).max(300).optional(),
      idVerifyRateLimitPerMin: z.number().int().min(3).max(120).optional(),
      playerCardRateLimitPerMin: z.number().int().min(5).max(300).optional(),
      maxFailureAttempts: z.number().int().min(1).max(20).optional(),
      storePageTitle: z.string().trim().min(1).max(80).optional(),
      idPageTitle: z.string().trim().min(1).max(80).optional(),
      cardPageTitle: z.string().trim().min(1).max(80).optional(),
      showStoreNav: z.boolean().optional(),
      showCardNav: z.boolean().optional(),
      showIdNav: z.boolean().optional(),
      showLiveStripOnHome: z.boolean().optional(),
    })
    .optional(),
  secrets: z
    .object({
      pluginSigningSecret: z.string().trim().max(200).optional(),
      idCodePepper: z.string().trim().max(200).optional(),
      adminPassword: z.string().max(200).optional(),
      adminSessionSecret: z.string().trim().max(200).optional(),
      paymentWebhookSecret: z.string().trim().max(240).optional(),
    })
    .optional(),
});

const submitPaymentProofSchema = z.object({
  transactionRef: z.string().trim().min(6).max(64),
  payerNote: z.string().trim().max(160).optional(),
});

const generateSecretSchema = z.object({
  key: z.enum([
    'pluginSigningSecret',
    'idCodePepper',
    'adminSessionSecret',
    'paymentWebhookSecret',
  ]),
});

const clearSecretSchema = z.object({
  key: z.enum([
    'pluginSigningSecret',
    'idCodePepper',
    'adminPasswordHash',
    'adminSessionSecret',
    'paymentWebhookSecret',
  ]),
});

const webhookEventSchema = z.object({
  eventId: z.string().trim().min(1).max(120),
  orderId: z.string().trim().min(1).max(80),
  type: z.enum(['payment.paid', 'payment.refunded']),
  amount: z.number().min(0).optional(),
  providerRef: z.string().trim().max(120).optional(),
});

function getRawBody(req: express.Request): Buffer {
  const maybeRaw = (req as express.Request & { rawBody?: Buffer }).rawBody;
  if (Buffer.isBuffer(maybeRaw)) return maybeRaw;
  if (req.method === 'GET' || req.method === 'HEAD') return Buffer.alloc(0);
  if (req.body && Object.keys(req.body).length > 0) {
    return Buffer.from(JSON.stringify(req.body), 'utf8');
  }
  return Buffer.alloc(0);
}

function signSessionToken(session: AdminCookieSession, secret: string): string {
  const payloadB64 = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
  const sig = hmacSha256Hex(secret, payloadB64);
  return `${payloadB64}.${sig}`;
}

function verifySessionToken(token: string | undefined, secret: string): AdminCookieSession | null {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expected = hmacSha256Hex(secret, payloadB64);
  if (!timingSafeHexEqual(expected, sig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as AdminCookieSession;
    if (!parsed || typeof parsed.actor !== 'string' || typeof parsed.expiresAt !== 'number') {
      return null;
    }
    if (Date.now() > parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

function verifySameOriginCsrf(req: express.Request): boolean {
  const origin = req.headers.origin;
  if (!origin) {
    // Allow non-browser Bearer token API requests; cookie-auth mutations require matching Origin
    return Boolean(req.headers.authorization?.startsWith('Bearer '));
  }
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const requestHost = (req.headers['x-forwarded-host'] || req.headers.host || '')
      .toString()
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(originHost && requestHost && originHost === requestHost);
  } catch {
    return false;
  }
}

export function registerTuPluginRoutes(app: express.Express, deps: TuPluginRoutesDeps): void {
  const store = deps.store || getTuPluginStore();
  const ephemeralSessionSecret = crypto.randomBytes(32).toString('hex');
  const getSessionSecret = () =>
    store.getEffectiveAdminSessionSecret() ||
    store.getEffectivePluginSigningSecret() ||
    ephemeralSessionSecret;

  let playerCardLimit = store.getSettings().playerCardRateLimitPerMin;
  let playerCardLimiter = new SlidingKeyRateLimiter(playerCardLimit, 60_000);
  const getPlayerCardLimiter = () => {
    const desired = store.getSettings().playerCardRateLimitPerMin;
    if (desired !== playerCardLimit) {
      playerCardLimit = desired;
      playerCardLimiter = new SlidingKeyRateLimiter(desired, 60_000);
    }
    return playerCardLimiter;
  };

  const adminLoginLimiter = new SlidingKeyRateLimiter(6, 15 * 60_000);
  const storeOrderLimiter = new SlidingKeyRateLimiter(10, 10 * 60_000);

  // Middleware: enforce HMAC-SHA256 signing + 60s clock skew + nonce replay check on all /api/plugin/*
  const requirePluginSignature: express.RequestHandler = (req, res, next) => {
    const result = verifyPluginSignature({
      secret: store.getEffectivePluginSigningSecret(),
      method: req.method,
      pathAndQuery: req.originalUrl,
      timestampHeader: req.header('X-TU-Timestamp'),
      nonceHeader: req.header('X-TU-Nonce'),
      signatureHeader: req.header('X-TU-Signature'),
      rawBody: getRawBody(req),
      hasSeenNonce: (nonce, nowMs) => store.hasSeenNonce(nonce, nowMs),
      recordNonce: (nonce, nowMs) => store.recordNonce(nonce, nowMs),
    });

    if (!result.ok) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(result.status).json({ error: result.error });
      return;
    }
    next();
  };

  async function resolveAdminActor(
    req: express.Request
  ): Promise<
    | { ok: true; actor: string; uid?: string; idToken?: string }
    | { ok: false; status: 401 | 403; error: string }
  > {
    const cookieToken = (req.cookies as Record<string, string | undefined> | undefined)?.[
      ADMIN_SESSION_COOKIE
    ];
    const cookieSession = verifySessionToken(cookieToken, getSessionSecret());
    if (cookieSession) {
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !verifySameOriginCsrf(req)) {
        return { ok: false, status: 403, error: 'Invalid CSRF origin header.' };
      }
      return { ok: true, actor: cookieSession.actor };
    }

    const fbAuth = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageTeam',
      'managePrograms',
    ]);
    if (!fbAuth.ok) return fbAuth;
    return {
      ok: true,
      actor: fbAuth.caller.email || fbAuth.caller.uid,
      uid: fbAuth.caller.uid,
      idToken: fbAuth.caller.idToken,
    };
  }

  async function maybeHydrateCloud(
    auth: { uid?: string; idToken?: string },
    force = false
  ): Promise<void> {
    if (!deps.hydrateTuCloudState || !auth.idToken) return;
    try {
      const cloud = await deps.hydrateTuCloudState(auth.idToken, force);
      if (!cloud) return;
      if (cloud.settings || cloud.ranks) {
        store.hydrateFromCloudSnapshot({
          settings: cloud.settings,
          ranks: cloud.ranks,
        });
      }
      if (cloud.envValues) {
        store.hydrateSecretsFromEnvStore(cloud.envValues);
      }
    } catch {
      // Keep local state if cloud hydration fails transiently
    }
  }

  async function persistSettingsAndRanksCloud(auth: {
    uid?: string;
    idToken?: string;
  }): Promise<{ cloudSaved: boolean; cloudWarning?: string }> {
    if (!deps.persistTuSettingsAndRanks || !auth.idToken || !auth.uid) {
      return { cloudSaved: false };
    }
    const payload = store.getCloudSyncPayload();
    const res = await deps.persistTuSettingsAndRanks(auth.idToken, auth.uid, {
      settings: payload.settings as unknown as Record<string, unknown>,
      ranks: payload.ranks as unknown[],
    });
    if (!res.ok) {
      return { cloudSaved: false, cloudWarning: res.error };
    }
    return { cloudSaved: true };
  }

  const SECRET_FIELD_TO_ENV: Record<keyof TuStoredSecrets, TuEnvSecretKey> = {
    pluginSigningSecret: 'TU_PLUGIN_SIGNING_SECRET',
    idCodePepper: 'TU_ID_CODE_PEPPER',
    adminPasswordHash: 'TU_ADMIN_PASSWORD_HASH',
    adminSessionSecret: 'TU_ADMIN_SESSION_SECRET',
    paymentWebhookSecret: 'TU_PAYMENT_WEBHOOK_SECRET',
  };

  async function persistSecretsCloud(
    auth: { uid?: string; idToken?: string },
    secretPatch: Partial<Record<TuEnvSecretKey, string | null>>
  ): Promise<{ cloudSaved: boolean; cloudWarning?: string }> {
    if (Object.keys(secretPatch).length === 0) return { cloudSaved: true };
    if (!deps.persistTuSecrets || !auth.idToken || !auth.uid) {
      return { cloudSaved: false };
    }
    const res = await deps.persistTuSecrets(auth.idToken, auth.uid, secretPatch);
    if (!res.ok) {
      return { cloudSaved: false, cloudWarning: res.error };
    }
    return { cloudSaved: true };
  }

  // ==================== PLUGIN ENDPOINTS (/api/plugin/*) ====================

  app.get('/api/plugin/ranks', requirePluginSignature, (req, res) => {
    const { ranks, etag } = store.listPluginRanks();
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, no-cache');
    if (req.header('If-None-Match') === etag) {
      res.status(304).end();
      return;
    }
    res.json({ ranks });
  });

  app.get('/api/plugin/orders', requirePluginSignature, (req, res) => {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : 'paid,revoked';
    const statuses = rawStatus
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s): s is 'paid' | 'revoked' => s === 'paid' || s === 'revoked');

    const effective = statuses.length > 0 ? statuses : (['paid', 'revoked'] as Array<'paid' | 'revoked'>);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ orders: store.listPluginOrders(effective) });
  });

  app.post('/api/plugin/orders/:id/delivered', requirePluginSignature, (req, res) => {
    const result = store.markOrderDelivered(req.params.id);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, id: result.order.id, status: result.order.status, idempotent: result.idempotent });
  });

  app.post('/api/plugin/orders/:id/revoked', requirePluginSignature, (req, res) => {
    const result = store.markOrderRevokedConfirmed(req.params.id);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, id: result.order.id, status: result.order.status, idempotent: result.idempotent });
  });

  app.post('/api/plugin/orders/:id/failed', requirePluginSignature, (req, res) => {
    const parsed = failedReasonSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'A failure reason string is required.' });
      return;
    }
    const result = store.markOrderFailedAttempt(req.params.id, parsed.data.reason);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      ok: true,
      id: result.order.id,
      status: result.order.status,
      failureCount: result.order.failureCount,
      idempotent: result.idempotent,
    });
  });

  app.post('/api/plugin/snapshot', requirePluginSignature, (req, res) => {
    const parsed = snapshotSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid snapshot payload.' });
      return;
    }
    const saved = store.saveSnapshot(parsed.data);
    res.json({ ok: true, updatedAt: saved.updatedAt });
  });

  app.post('/api/plugin/cards', requirePluginSignature, (req, res) => {
    const parsed = cardsBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid cards batch payload (max 100 cards).',
      });
      return;
    }

    try {
      const result = store.upsertCards(parsed.data.cards);
      res.json({ ok: true, count: result.count });
    } catch {
      res.status(400).json({ error: 'Failed to process cards batch.' });
    }
  });

  // ==================== PUBLIC LIVE & PLAYER CARD ====================

  app.get('/api/public/tu-config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(store.getPublicConfig());
  });

  app.get('/api/live', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(store.getLiveSnapshot());
  });

  async function proxyMinecraftHeadAvatar(uuidOrName: string, res: express.Response): Promise<void> {
    const safeId = encodeURIComponent(uuidOrName.trim());
    if (!/^[A-Za-z0-9_.-]{2,64}$/.test(uuidOrName.trim())) {
      res.status(400).json({ error: 'Invalid player identifier.' });
      return;
    }
    try {
      const upstream = await fetch(`https://mc-heads.net/avatar/${safeId}/128`, {
        signal: AbortSignal.timeout(6000),
      });
      if (!upstream.ok) {
        res.status(502).json({ error: 'Avatar service unavailable.' });
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'image/png';
      if (!contentType.startsWith('image/')) {
        res.status(502).json({ error: 'Unexpected avatar response type.' });
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(buf);
    } catch {
      res.status(502).json({ error: 'Unable to fetch player avatar.' });
    }
  }

  app.get('/api/players', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ip = getClientIp(req);
    const rate = getPlayerCardLimiter().consume(`players-list:${ip}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({ error: 'Rate limit exceeded. Please try again in a minute.' });
      return;
    }

    const page = Number(req.query.page || 1) || 1;
    const limit = Number(req.query.limit || 24) || 24;
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const rank = typeof req.query.rank === 'string' ? req.query.rank : 'all';
    const supporter = typeof req.query.supporter === 'string' ? req.query.supporter : 'all';

    const list = store.listPublicPlayerCards({ page, limit, query, rank, supporter });
    res.json({ ok: true, ...list });
  });

  app.get('/api/players/:name/avatar', async (req, res) => {
    const ip = getClientIp(req);
    const rate = getPlayerCardLimiter().consume(`avatar:${ip}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({ error: 'Rate limit exceeded.' });
      return;
    }
    const rawName = (req.params.name || '').trim();
    if (!/^[A-Za-z0-9_.-]{2,48}$/.test(rawName)) {
      res.status(404).json({ error: 'Player card not found.' });
      return;
    }
    const card = store.getPublicPlayerCard(rawName);
    if (!card) {
      res.status(404).json({ error: 'Player card not found.' });
      return;
    }
    await proxyMinecraftHeadAvatar(card.uuid || card.name, res);
  });

  app.get('/api/players/:name', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ip = getClientIp(req);
    const rate = getPlayerCardLimiter().consume(`card:${ip}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({ error: 'Rate limit exceeded. Please try again in a minute.' });
      return;
    }

    const rawName = (req.params.name || '').trim();
    if (!/^[A-Za-z0-9_.-]{2,48}$/.test(rawName)) {
      res.status(404).json({ error: 'Player card not found.' });
      return;
    }

    const card = store.getPublicPlayerCard(rawName);
    if (!card) {
      res.status(404).json({ error: 'Player card not found.' });
      return;
    }
    res.json(card);
  });

  // ==================== PUBLIC STORE ENDPOINTS ====================

  app.get('/api/store/ranks', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const pub = store.getPublicConfig();
    let remoteMeta = getCachedRemoteStoreMeta();
    const localRanks = pub.storeEnabled ? store.listActiveStoreRanks() : [];
    const fetched = await fetchRemoteRankStoreData();
    if (fetched.ok) {
      remoteMeta = fetched.meta;
    }
    res.json({
      cosmeticOnly: true,
      storeEnabled: pub.storeEnabled,
      cosmeticNoticeText: pub.cosmeticNoticeText,
      defaultCurrency: pub.defaultCurrency,
      paymentProvider: pub.paymentProvider,
      checkoutConfigured: pub.checkoutConfigured,
      allowOrdersWhenCheckoutPending: pub.allowOrdersWhenCheckoutPending,
      externalCheckoutUrl: pub.externalCheckoutUrl,
      storePageTitle: pub.storePageTitle,
      remoteStore: remoteMeta
        ? {
            storeUrl: remoteMeta.storeUrl,
            checkoutUrl: remoteMeta.checkoutUrl,
            storeName: remoteMeta.storeName,
            promoCode: remoteMeta.promoCode,
            promoDiscountPercent: remoteMeta.promoDiscountPercent,
            supportDiscordUrl: remoteMeta.supportDiscordUrl,
            remoteRanksCount: remoteMeta.remoteRanksCount,
            lastSyncedAt: remoteMeta.lastSyncedAt,
          }
        : null,
      gateway: {
        displayName: pub.gatewayDisplayName,
        upiId: pub.gatewayUpiId,
        payeeName: pub.gatewayPayeeName,
        qrImageUrl: pub.gatewayQrImageUrl,
        instructions: pub.gatewayInstructions,
        supportNote: pub.gatewaySupportNote,
      },
      ranks: localRanks,
    });
  });

  app.post('/api/store/player-check', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = playerCheckSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ found: false, error: 'Enter a valid Minecraft username.' });
      return;
    }
    const card = store.findCardByName(parsed.data.username);
    if (!card || card.revoked) {
      res.json({
        found: false,
        error: 'No synced card found for that player. Join the server first to appear in the store.',
      });
      return;
    }
    res.json({
      found: true,
      username: card.name,
      uuid: card.uuid,
    });
  });

  app.post('/api/store/orders', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const settings = store.getSettings();
    const checkoutConfigured = store.isCheckoutConfigured();
    if (!settings.storeEnabled) {
      res.status(403).json({ error: 'The store is currently paused by server staff.' });
      return;
    }
    if (!checkoutConfigured && !settings.allowOrdersWhenCheckoutPending) {
      res.status(503).json({ error: 'Online checkout is not configured yet.' });
      return;
    }

    const ip = getClientIp(req);
    const rate = storeOrderLimiter.consume(`order:${ip}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({ error: 'Too many orders started. Please wait before trying again.' });
      return;
    }

    const parsed = storeOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid Minecraft username and select a rank.' });
      return;
    }

    const result = store.createPendingOrder(parsed.data);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    let checkoutUrl: string | null = null;
    if (settings.externalCheckoutUrl) {
      try {
        const u = new URL(settings.externalCheckoutUrl);
        if (u.protocol === 'https:') {
          u.searchParams.set('orderId', result.order.id);
          u.searchParams.set('rank', result.order.rankId);
          u.searchParams.set('username', result.order.username);
          u.searchParams.set('amount', String(result.order.amount));
          u.searchParams.set('currency', result.order.currency);
          checkoutUrl = u.toString();
        }
      } catch {
        checkoutUrl = null;
      }
    }

    res.status(201).json({
      ok: true,
      checkoutConfigured,
      checkoutUrl,
      message: checkoutConfigured
        ? 'Order created at the server price.'
        : 'Order reserved at the server price. Configure your payment provider & webhook secret in Admin Panel to activate automated checkout.',
      order: {
        id: result.order.id,
        minecraftUuid: result.order.minecraftUuid,
        username: result.order.username,
        rankId: result.order.rankId,
        luckpermsGroup: result.order.luckpermsGroup,
        amount: result.order.amount,
        currency: result.order.currency,
        status: result.order.status,
        createdAt: result.order.createdAt,
      },
    });
  });

  // Signature-verified payment webhook (idempotent). Secret is configured in Admin Panel.
  app.post('/api/store/webhook/:provider', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const configuredProvider = store.getSettings().paymentProvider;
    const requestedProvider = (req.params.provider || '').trim().toLowerCase();
    const secret = store.getEffectivePaymentWebhookSecret();
    if (configuredProvider === 'none' || !secret || secret.length < 12) {
      res.status(503).json({ error: 'Payment webhook is not configured.' });
      return;
    }
    if (requestedProvider !== configuredProvider) {
      res.status(400).json({ error: 'Payment provider mismatch.' });
      return;
    }

    const sigHeader =
      req.header('X-TU-Webhook-Signature') ||
      req.header('X-Razorpay-Signature') ||
      req.header('X-Webhook-Signature') ||
      '';
    const rawBody = getRawBody(req);
    if (!verifyWebhookHmacSignature({ secret, rawBody, providedSignatureHex: sigHeader })) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }

    const parsed = webhookEventSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid webhook event payload.' });
      return;
    }
    const existing = store.getOrderById(parsed.data.orderId);
    if (!existing) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const amountMatchesServer =
      parsed.data.amount === undefined ? true : Math.abs(parsed.data.amount - existing.amount) < 0.01;
    const result = store.applyVerifiedWebhookEvent({
      eventId: parsed.data.eventId,
      orderId: parsed.data.orderId,
      type: parsed.data.type,
      providerRef: parsed.data.providerRef || null,
      amountMatchesServer,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, duplicate: result.duplicate, status: result.order.status });
  });

  app.post('/api/store/orders/:id/submit-payment', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const ip = getClientIp(req);
    const rate = storeOrderLimiter.consume(`proof:${ip}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({ error: 'Too many payment submissions. Please wait a few minutes.' });
      return;
    }
    const parsed = submitPaymentProofSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid UTR / Transaction Reference ID (6–64 characters).' });
      return;
    }
    const result = store.submitOwnGatewayProof({
      orderId: req.params.id,
      transactionRef: parsed.data.transactionRef,
      payerNote: parsed.data.payerNote,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      ok: true,
      order: {
        id: result.order.id,
        status: result.order.status,
        paymentReviewStatus: result.order.paymentReviewStatus || 'none',
        paymentProofRef: result.order.paymentProofRef || null,
        paymentSubmittedAt: result.order.paymentSubmittedAt || null,
      },
    });
  });

  app.get('/api/store/orders/:id', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const order = store.getOrderById(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    res.json({
      id: order.id,
      username: order.username,
      rankId: order.rankId,
      amount: order.amount,
      currency: order.currency,
      status: order.status,
      paymentReviewStatus: order.paymentReviewStatus || 'none',
      paymentProofRef: order.paymentProofRef || null,
      paymentReviewReason: order.paymentReviewReason || null,
      createdAt: order.createdAt,
    });
  });

  // ==================== OPTIONAL SCRYPT PASSWORD ADMIN AUTH ====================

  app.get('/api/admin/tu/auth/session', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cookieToken = (req.cookies as Record<string, string | undefined> | undefined)?.[
      ADMIN_SESSION_COOKIE
    ];
    const session = verifySessionToken(cookieToken, getSessionSecret());
    res.json({
      passwordLoginEnabled: Boolean(store.getEffectiveAdminPasswordHash()),
      authenticated: Boolean(session),
      actor: session?.actor || null,
    });
  });

  app.post('/api/admin/tu/auth/login', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const hash = store.getEffectiveAdminPasswordHash();
    if (!hash) {
      res.status(503).json({ error: 'Password admin login is not configured.' });
      return;
    }
    const ip = getClientIp(req);
    const rate = adminLoginLimiter.consume(`admin-login:${ip}`);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({ error: 'Too many login attempts. Please wait 15 minutes.' });
      return;
    }
    if (!verifySameOriginCsrf(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    const body = z.object({ password: z.string().min(1).max(200) }).safeParse(req.body);
    if (!body.success || !verifyAdminPasswordScrypt(body.data.password, hash)) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }

    const session: AdminCookieSession = {
      actor: 'admin-password',
      expiresAt: Date.now() + ADMIN_SESSION_TTL_MS,
    };
    const token = signSessionToken(session, getSessionSecret());
    const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
    res.cookie(ADMIN_SESSION_COOKIE, token, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'lax' : 'lax',
      maxAge: ADMIN_SESSION_TTL_MS,
      path: '/',
    });
    store.appendAudit({
      actor: session.actor,
      action: 'auth.login',
      targetType: 'auth',
      targetId: 'admin',
      detail: 'Password admin session created',
    });
    res.json({ ok: true, actor: session.actor });
  });

  app.post('/api/admin/tu/auth/logout', (_req, res) => {
    res.clearCookie(ADMIN_SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  // ==================== ADMIN STORE / RANKS / ORDERS / AUDIT ====================

  app.get('/api/admin/tu/summary', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    res.json({
      ok: true,
      summary: store.getSummaryStats(),
      pluginSigningConfigured: store.getEffectivePluginSigningSecret().length >= 16,
      idPepperConfigured: store.getEffectiveIdCodePepper().length >= 16,
      checkoutConfigured: store.isCheckoutConfigured(),
    });
  });

  app.get('/api/admin/tu/config', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    await maybeHydrateCloud(auth, req.query.refresh === '1');
    res.json({ ok: true, ...store.getAdminConfigView() });
  });

  app.put('/api/admin/tu/config', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const parsed = adminConfigUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid configuration payload.' });
      return;
    }
    if (parsed.data.secrets?.pluginSigningSecret && parsed.data.secrets.pluginSigningSecret.length < 16) {
      res.status(400).json({ error: 'Plugin signing secret must be at least 16 characters.' });
      return;
    }
    if (parsed.data.secrets?.idCodePepper && parsed.data.secrets.idCodePepper.length < 16) {
      res.status(400).json({ error: 'ID code pepper must be at least 16 characters.' });
      return;
    }
    if (parsed.data.secrets?.adminPassword && parsed.data.secrets.adminPassword.length < 8) {
      res.status(400).json({ error: 'Admin password must be at least 8 characters.' });
      return;
    }
    const view = store.updateAdminConfig(parsed.data, auth.actor);
    const localSaved = store.wasLastSaveSuccessful();

    const secretPatch: Partial<Record<TuEnvSecretKey, string | null>> = {};
    if (parsed.data.secrets?.pluginSigningSecret?.trim()) {
      secretPatch.TU_PLUGIN_SIGNING_SECRET = parsed.data.secrets.pluginSigningSecret.trim();
    }
    if (parsed.data.secrets?.idCodePepper?.trim()) {
      secretPatch.TU_ID_CODE_PEPPER = parsed.data.secrets.idCodePepper.trim();
    }
    if (parsed.data.secrets?.adminSessionSecret?.trim()) {
      secretPatch.TU_ADMIN_SESSION_SECRET = parsed.data.secrets.adminSessionSecret.trim();
    }
    if (parsed.data.secrets?.paymentWebhookSecret?.trim()) {
      secretPatch.TU_PAYMENT_WEBHOOK_SECRET = parsed.data.secrets.paymentWebhookSecret.trim();
    }
    if (parsed.data.secrets?.adminPassword?.trim()) {
      const hash = store.getStoredAdminPasswordHash();
      if (hash) secretPatch.TU_ADMIN_PASSWORD_HASH = hash;
    }

    const [settingsCloud, secretsCloud] = await Promise.all([
      parsed.data.settings
        ? persistSettingsAndRanksCloud(auth)
        : Promise.resolve({ cloudSaved: true as boolean, cloudWarning: undefined as string | undefined }),
      persistSecretsCloud(auth, secretPatch),
    ]);

    const warnings = [settingsCloud.cloudWarning, secretsCloud.cloudWarning].filter(
      (w): w is string => Boolean(w)
    );
    const hasCloudTarget = Boolean(deps.persistTuSettingsAndRanks && auth.idToken && auth.uid);
    const cloudSaved = hasCloudTarget ? settingsCloud.cloudSaved && secretsCloud.cloudSaved : false;

    if (!localSaved && !cloudSaved) {
      res.status(500).json({
        error: warnings[0] || 'Failed to save configuration to both server disk and Cloud Firestore.',
      });
      return;
    }

    res.json({
      ok: true,
      localSaved,
      cloudSaved,
      cloudWarning: warnings.length > 0 ? warnings.join(' · ') : undefined,
      savedAt: new Date().toISOString(),
      ...view,
    });
  });

  app.post('/api/admin/tu/config/generate-secret', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const parsed = generateSecretSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid secret key identifier.' });
      return;
    }
    const generated = store.generateAndStoreSecret(parsed.data.key, auth.actor);
    const localSaved = store.wasLastSaveSuccessful();
    const envKey = SECRET_FIELD_TO_ENV[parsed.data.key];
    const cloud = await persistSecretsCloud(auth, { [envKey]: generated.secret });
    res.json({
      ok: true,
      key: parsed.data.key,
      secret: generated.secret,
      localSaved,
      cloudSaved: cloud.cloudSaved,
      cloudWarning: cloud.cloudWarning,
      ...generated.config,
    });
  });

  app.post('/api/admin/tu/config/clear-secret', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const parsed = clearSecretSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid secret key identifier.' });
      return;
    }
    const key = parsed.data.key as keyof TuStoredSecrets;
    const view = store.clearStoredSecret(key, auth.actor);
    const localSaved = store.wasLastSaveSuccessful();
    const envKey = SECRET_FIELD_TO_ENV[key];
    const cloud = await persistSecretsCloud(auth, { [envKey]: null });
    res.json({
      ok: true,
      localSaved,
      cloudSaved: cloud.cloudSaved,
      cloudWarning: cloud.cloudWarning,
      ...view,
    });
  });

  app.post('/api/admin/tu/config/reveal-secret', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    await maybeHydrateCloud(auth, false);
    const parsed = generateSecretSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'This key cannot be revealed or copied.' });
      return;
    }
    const secret = store.revealEffectiveSecret(parsed.data.key, auth.actor);
    if (!secret) {
      res.status(404).json({ error: 'Secret is not configured yet.' });
      return;
    }
    res.json({ ok: true, key: parsed.data.key, secret });
  });

  app.post('/api/admin/tu/sync-remote-ranks', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const result = await syncRanksFromRemoteStore(store, auth.actor);
    if (!result.ok) {
      res.status(502).json({ error: result.error });
      return;
    }
    const cloud = await persistSettingsAndRanksCloud(auth);
    res.json({ ...result, cloudSaved: cloud.cloudSaved, cloudWarning: cloud.cloudWarning });
  });

  app.get('/api/admin/tu/ranks', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    await maybeHydrateCloud(auth, false);
    res.json({ ranks: store.listAdminRanks() });
  });

  app.post('/api/admin/tu/ranks', async (req, res) => {
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const parsed = rankInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid rank payload.' });
      return;
    }
    const result = store.upsertRank(parsed.data, auth.actor);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    const cloud = await persistSettingsAndRanksCloud(auth);
    res.status(201).json({ ok: true, rank: result.rank, cloudSaved: cloud.cloudSaved, cloudWarning: cloud.cloudWarning });
  });

  app.put('/api/admin/tu/ranks/:id', async (req, res) => {
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const parsed = rankInputSchema.safeParse({ ...req.body, id: req.params.id });
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid rank payload.' });
      return;
    }
    const result = store.upsertRank(parsed.data, auth.actor);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    const cloud = await persistSettingsAndRanksCloud(auth);
    res.json({ ok: true, rank: result.rank, cloudSaved: cloud.cloudSaved, cloudWarning: cloud.cloudWarning });
  });

  app.post('/api/admin/tu/ranks/reorder', async (req, res) => {
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const parsed = reorderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid rank order payload.' });
      return;
    }
    const ranks = store.reorderRanks(parsed.data.orderedIds, auth.actor);
    const cloud = await persistSettingsAndRanksCloud(auth);
    res.json({ ok: true, ranks, cloudSaved: cloud.cloudSaved, cloudWarning: cloud.cloudWarning });
  });

  app.delete('/api/admin/tu/ranks/:id', async (req, res) => {
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const ok = store.deleteRank(req.params.id, auth.actor);
    if (!ok) {
      res.status(404).json({ error: 'Rank not found.' });
      return;
    }
    const cloud = await persistSettingsAndRanksCloud(auth);
    res.json({ ok: true, cloudSaved: cloud.cloudSaved, cloudWarning: cloud.cloudWarning });
  });

  app.get('/api/admin/tu/orders', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    res.json({ orders: store.listAdminOrders({ query, status }) });
  });

  app.post('/api/admin/tu/orders/:id/approve-payment', async (req, res) => {
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const result = store.adminApproveOrderPayment(req.params.id, auth.actor);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, order: result.order });
  });

  app.post('/api/admin/tu/orders/:id/reject-payment', async (req, res) => {
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const result = store.adminRejectOrderPayment(req.params.id, auth.actor, reason);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, order: result.order });
  });

  app.post('/api/admin/tu/orders/:id/revoke', async (req, res) => {
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const result = store.adminRevokeOrder(req.params.id, auth.actor, reason);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, order: result.order });
  });

  app.post('/api/admin/tu/orders/:id/requeue', async (req, res) => {
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const result = store.adminRequeueOrder(req.params.id, auth.actor);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, order: result.order });
  });

  // ==================== ADMIN ID CARDS MANAGER ====================

  app.get('/api/admin/tu/cards', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const result = store.listAdminCards({
      query: typeof req.query.q === 'string' ? req.query.q : '',
      rank: typeof req.query.rank === 'string' ? req.query.rank : 'all',
      supporter: typeof req.query.supporter === 'string' ? req.query.supporter : 'all',
      discordLinked: typeof req.query.discord === 'string' ? req.query.discord : 'all',
      hidden: typeof req.query.hidden === 'string' ? req.query.hidden : 'all',
      revoked: typeof req.query.revoked === 'string' ? req.query.revoked : 'all',
    });
    res.json({ ok: true, ...result });
  });

  app.get('/api/admin/tu/cards/:uuid/avatar', async (req, res) => {
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const card = store.findCardByUuid(req.params.uuid);
    if (!card) {
      res.status(404).json({ error: 'Player card not found.' });
      return;
    }
    await proxyMinecraftHeadAvatar(card.uuid || card.name, res);
  });

  app.post('/api/admin/tu/cards/:uuid/revoke', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const result = store.adminSetCardRevoked(req.params.uuid, true, auth.actor, reason);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, card: result.card });
  });

  app.post('/api/admin/tu/cards/:uuid/restore', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
    const result = store.adminSetCardRevoked(req.params.uuid, false, auth.actor, reason);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, card: result.card });
  });

  app.get('/api/admin/tu/audit', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await resolveAdminActor(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    res.json({ logs: store.listAuditLogs(150) });
  });
}
