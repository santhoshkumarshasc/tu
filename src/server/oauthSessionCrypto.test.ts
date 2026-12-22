import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  resolveSessionSigningKey,
  resolveStateSigningKey,
  safeJsonForInlineScript,
  signOAuthState,
  signSessionToken,
  verifyOAuthState,
  verifySessionToken,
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
