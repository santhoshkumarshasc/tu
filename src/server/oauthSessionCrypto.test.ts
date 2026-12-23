import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  resolveGuildMemberProofKey,
  resolveSessionSigningKey,
  resolveStateSigningKey,
  resolveVerifyCodeSigningKey,
  safeJsonForInlineScript,
  signGuildMemberProof,
  signOAuthState,
  signSessionToken,
  signVerificationCodeToken,
  verifyGuildMemberProof,
  verifyOAuthState,
  verifySessionToken,
  verifyVerificationCodeToken,
} from './oauthSessionCrypto.js';

const sampleUser = {
  id: '123456789012345678',
  username: 'tamilplayer',
  globalName: 'Tamil Player',
  avatarUrl: 'https://cdn.discordapp.com/embed/avatars/0.png',
};

test('session token signs, verifies, and survives fresh verifier key resolution', () => {
  const env = { DISCORD_CLIENT_SECRET: 'super-secret-discord-oauth-client-secret' };
  const keyA = resolveSessionSigningKey(env);
  const keyB = resolveSessionSigningKey(env);
  assert.ok(keyA.equals(keyB), 'keys derived from same secret must match across restarts');

  const nowMs = 1_700_000_000_000;
  const { token, jti } = signSessionToken(sampleUser, 60_000, { key: keyA, nowMs });
  const verified = verifySessionToken(token, { key: keyB, nowMs: nowMs + 1_000 });
  assert.ok(verified);
  assert.equal(verified.jti, jti);
  assert.deepEqual(verified.u, sampleUser);
});

test('session token rejects tampering, expiry, wrong key, and revoked jti', () => {
  const key = resolveSessionSigningKey({ SESSION_SECRET: 'session-secret-test-value-12345' });
  const otherKey = resolveSessionSigningKey({ SESSION_SECRET: 'different-secret-value-123456' });
  const nowMs = 1_700_000_000_000;
  const { token, jti, expiresAt } = signSessionToken(sampleUser, 10_000, { key, nowMs });

  // Wrong key
  assert.equal(verifySessionToken(token, { key: otherKey, nowMs }), null);
  // Tampered payload
  const [body, sig] = token.split('.');
  const mutatedBody = `${body.slice(0, -1)}${body.endsWith('A') ? 'B' : 'A'}`;
  assert.equal(verifySessionToken(`${mutatedBody}.${sig}`, { key, nowMs }), null);
  // Expired
  assert.equal(verifySessionToken(token, { key, nowMs: expiresAt + 1 }), null);
  // Revoked
  const revoked = new Map<string, number>([[jti, expiresAt]]);
  assert.equal(verifySessionToken(token, { key, revokedJtis: revoked, nowMs: nowMs + 500 }), null);
});

test('state signing binds to cookie nonce and enforces single-use consumed map', () => {
  const env = { DISCORD_CLIENT_SECRET: 'super-secret-discord-oauth-client-secret' };
  const sessionKey = resolveSessionSigningKey(env);
  const stateKey = resolveStateSigningKey(env);
  assert.ok(!sessionKey.equals(stateKey), 'state and session signing keys must be domain separated');

  const nonce = crypto.randomBytes(32).toString('hex');
  const nowMs = 1_700_000_000_000;
  const { state, stateId, expiresAt } = signOAuthState(nonce, 60_000, { key: stateKey, nowMs });

  // Wrong nonce fails
  assert.deepEqual(verifyOAuthState(state, 'wrong-nonce', { key: stateKey, nowMs }), { ok: false });

  // Valid nonce passes
  const check = verifyOAuthState(state, nonce, { key: stateKey, nowMs: nowMs + 500 });
  assert.deepEqual(check, { ok: true, stateId, expiresAt });

  // Consumed replay fails
  const consumed = new Map<string, number>([[stateId, expiresAt]]);
  assert.deepEqual(verifyOAuthState(state, nonce, { key: stateKey, consumedIds: consumed, nowMs }), {
    ok: false,
  });

  // Expired fails
  assert.deepEqual(verifyOAuthState(state, nonce, { key: stateKey, nowMs: expiresAt + 1 }), {
    ok: false,
  });
});

test('safeJsonForInlineScript escapes script-breaking characters', () => {
  const encoded = safeJsonForInlineScript({ error: '</script><script>alert(1)&foo</script>' });
  assert.ok(!encoded.includes('<'));
  assert.ok(!encoded.includes('>'));
  assert.ok(!encoded.includes('&'));
  assert.equal(
    JSON.parse(encoded).error,
    '</script><script>alert(1)&foo</script>'
  );
});

test('verification code link token verifies across instances and rejects mismatch/expiry/replay', () => {
  const env = { MINECRAFT_PLUGIN_SECRET: 'shared-minecraft-plugin-secret-123456' };
  const keyA = resolveVerifyCodeSigningKey(env);
  const keyB = resolveVerifyCodeSigningKey(env);
  const sessionKey = resolveSessionSigningKey(env);
  assert.ok(keyA.equals(keyB));
  assert.ok(!keyA.equals(sessionKey), 'verify-code key must be domain separated from session key');

  const nowMs = 1_700_000_000_000;
  const expiresAtMs = nowMs + 600_000;
  const { token, tokenId } = signVerificationCodeToken(
    {
      code: 'K7M9P2',
      minecraftName: 'KarthikMC',
      minecraftUuid: '1234-5678',
      edition: 'java',
      expiresAtMs,
    },
    { key: keyA }
  );

  // Valid across instance (keyB) with lowercase/spaced code input
  const okRes = verifyVerificationCodeToken(token, 'k7m-9p2', { key: keyB, nowMs: nowMs + 1_000 });
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.minecraftName, 'KarthikMC');
    assert.equal(okRes.code, 'K7M9P2');
    assert.equal(okRes.tokenId, tokenId);
  }

  // Wrong code rejected
  assert.deepEqual(verifyVerificationCodeToken(token, 'WRONG9', { key: keyB, nowMs }), {
    ok: false,
    reason: 'mismatch',
  });

  // Expired rejected
  assert.deepEqual(verifyVerificationCodeToken(token, 'K7M9P2', { key: keyB, nowMs: expiresAtMs + 1 }), {
    ok: false,
    reason: 'expired',
  });

  // Consumed replay rejected
  const consumed = new Map<string, number>([[tokenId, expiresAtMs]]);
  assert.deepEqual(
    verifyVerificationCodeToken(token, 'K7M9P2', { key: keyB, consumedIds: consumed, nowMs }),
    { ok: false, reason: 'consumed' }
  );

  // Tampered payload rejected
  const [body, sig] = token.split('.');
  const badBody = `${body.slice(0, -1)}${body.endsWith('A') ? 'B' : 'A'}`;
  assert.deepEqual(verifyVerificationCodeToken(`${badBody}.${sig}`, 'K7M9P2', { key: keyB, nowMs }), {
    ok: false,
    reason: 'invalid',
  });
});

test('guild member proof token verifies matching guild and rejects mismatch/expiry/tampering', () => {
  const env = { DISCORD_CLIENT_SECRET: 'super-secret-discord-oauth-client-secret' };
  const keyA = resolveGuildMemberProofKey(undefined, env);
  const keyB = resolveGuildMemberProofKey(undefined, env);
  const sessionKey = resolveSessionSigningKey(env);
  assert.ok(keyA.equals(keyB));
  assert.ok(!keyA.equals(sessionKey), 'guild member proof key must be domain separated');

  const nowMs = 1_700_000_000_000;
  const member = {
    ...sampleUser,
    guildId: '987654321098765432',
    nick: 'KarthikMC',
  };
  const { token, expiresAtMs } = signGuildMemberProof(member, 15 * 60_000, {
    key: keyA,
    nowMs,
  });

  // Valid token
  const ok = verifyGuildMemberProof(token, {
    key: keyB,
    expectedGuildId: '987654321098765432',
    nowMs: nowMs + 1_000,
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.member.guildId, '987654321098765432');
    assert.equal(ok.member.id, sampleUser.id);
    assert.equal(ok.member.username, sampleUser.username);
    assert.equal(ok.member.nick, 'KarthikMC');
  }

  // Wrong guild ID rejected
  assert.deepEqual(
    verifyGuildMemberProof(token, {
      key: keyB,
      expectedGuildId: '111111111111111111',
      nowMs: nowMs + 1_000,
    }),
    { ok: false, reason: 'guild_mismatch' }
  );

  // Expired token rejected
  assert.deepEqual(
    verifyGuildMemberProof(token, {
      key: keyB,
      expectedGuildId: '987654321098765432',
      nowMs: expiresAtMs + 1,
    }),
    { ok: false, reason: 'expired' }
  );

  // Tampered payload rejected
  const [body, sig] = token.split('.');
  const badBody = `${body.slice(0, -1)}${body.endsWith('A') ? 'B' : 'A'}`;
  assert.deepEqual(
    verifyGuildMemberProof(`${badBody}.${sig}`, {
      key: keyB,
      expectedGuildId: '987654321098765432',
      nowMs,
    }),
    { ok: false, reason: 'invalid' }
  );
});

