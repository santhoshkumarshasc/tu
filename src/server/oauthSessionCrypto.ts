import crypto from 'crypto';
import type { DiscordOAuthUser } from './verificationStore.js';

export interface SignedSessionPayload {
  u: DiscordOAuthUser;
  exp: number;
  jti: string;
}

interface SignedOAuthStatePayload {
  s: string;
  e: number;
  h: string;
}

interface SignedVerifyCodePayload {
  c: string;
  n: string;
  u: string;
  ed: 'java' | 'bedrock';
  e: number;
  j: string;
}

const MAX_TOKEN_LENGTH = 2048;

declare global {
  var __tuOAuthSessionFallbackKey: Buffer | undefined;
  var __tuOAuthStateFallbackKey: Buffer | undefined;
  var __tuVerifyCodeFallbackKey: Buffer | undefined;
  var __tuGuildMemberProofFallbackKey: Buffer | undefined;
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getFallbackKey(purpose: 'session' | 'state'): Buffer {
  if (purpose === 'session') {
    if (!globalThis.__tuOAuthSessionFallbackKey) {
      globalThis.__tuOAuthSessionFallbackKey = crypto.randomBytes(32);
    }
    return globalThis.__tuOAuthSessionFallbackKey;
  }
  if (!globalThis.__tuOAuthStateFallbackKey) {
    globalThis.__tuOAuthStateFallbackKey = crypto.randomBytes(32);
  }
  return globalThis.__tuOAuthStateFallbackKey;
}

function resolveSigningKey(
  purpose: 'session' | 'state',
  env: NodeJS.ProcessEnv = process.env,
  pluginSecretFallback = ''
): Buffer {
  const domain = purpose === 'session' ? 'tu-oauth-session-v1:' : 'tu-oauth-state-v1:';
  const sessionSecret = (env.SESSION_SECRET || '').trim();
  if (sessionSecret) {
    return sha256Buffer(`${domain}s:${sessionSecret}`);
  }
  const discordSecret = (env.DISCORD_CLIENT_SECRET || '').trim();
  if (discordSecret) {
    return sha256Buffer(`${domain}d:${discordSecret}`);
  }
  const pluginSecret = (env.MINECRAFT_PLUGIN_SECRET || pluginSecretFallback || '').trim();
  if (pluginSecret) {
    return sha256Buffer(`${domain}p:${pluginSecret}`);
  }
  return getFallbackKey(purpose);
}

export function resolveSessionSigningKey(
  env: NodeJS.ProcessEnv = process.env,
  pluginSecretFallback = ''
): Buffer {
  return resolveSigningKey('session', env, pluginSecretFallback);
}

export function resolveStateSigningKey(
  env: NodeJS.ProcessEnv = process.env,
  pluginSecretFallback = ''
): Buffer {
  return resolveSigningKey('state', env, pluginSecretFallback);
}

export function resolveVerifyCodeSigningKey(
  env: NodeJS.ProcessEnv = process.env,
  pluginSecretFallback = ''
): Buffer {
  const domain = 'tu-mc-verify-code-v1:';
  const pluginSecret = (env.MINECRAFT_PLUGIN_SECRET || pluginSecretFallback || '').trim();
  if (pluginSecret) {
    return sha256Buffer(`${domain}p:${pluginSecret}`);
  }
  const sessionSecret = (env.SESSION_SECRET || '').trim();
  if (sessionSecret) {
    return sha256Buffer(`${domain}s:${sessionSecret}`);
  }
  const discordSecret = (env.DISCORD_CLIENT_SECRET || '').trim();
  if (discordSecret) {
    return sha256Buffer(`${domain}d:${discordSecret}`);
  }
  if (!globalThis.__tuVerifyCodeFallbackKey) {
    globalThis.__tuVerifyCodeFallbackKey = crypto.randomBytes(32);
  }
  return globalThis.__tuVerifyCodeFallbackKey;
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function signBody(body: string, key: Buffer): string {
  return crypto.createHmac('sha256', key).update(body, 'utf8').digest('base64url');
}

function isValidDiscordUser(value: unknown): value is DiscordOAuthUser {
  if (!value || typeof value !== 'object') return false;
  const u = value as Record<string, unknown>;
  return (
    typeof u.id === 'string' &&
    u.id.length >= 1 &&
    u.id.length <= 32 &&
    typeof u.username === 'string' &&
    u.username.length >= 1 &&
    u.username.length <= 100 &&
    typeof u.globalName === 'string' &&
    u.globalName.length <= 120 &&
    typeof u.avatarUrl === 'string' &&
    u.avatarUrl.length <= 400
  );
}

export function pruneExpiryMap(map: Map<string, number>, maxEntries: number, nowMs = Date.now()): void {
  for (const [k, exp] of map.entries()) {
    if (exp <= nowMs) {
      map.delete(k);
    }
  }
  while (map.size > maxEntries) {
    const oldest = map.keys().next().value;
    if (!oldest) break;
    map.delete(oldest);
  }
}

export function signSessionToken(
  user: DiscordOAuthUser,
  ttlMs: number,
  options?: { key?: Buffer; nowMs?: number }
): { token: string; jti: string; expiresAt: number } {
  const nowMs = options?.nowMs ?? Date.now();
  const key = options?.key ?? resolveSessionSigningKey();
  const jti = crypto.randomBytes(16).toString('hex');
  const expiresAt = nowMs + ttlMs;
  const payload: SignedSessionPayload = {
    u: {
      id: user.id.slice(0, 32),
      username: user.username.slice(0, 100),
      globalName: (user.globalName || user.username).slice(0, 120),
      avatarUrl: user.avatarUrl.slice(0, 400),
    },
    exp: expiresAt,
    jti,
  };
  const body = toBase64Url(JSON.stringify(payload));
  const sig = signBody(body, key);
  return { token: `${body}.${sig}`, jti, expiresAt };
}

export function verifySessionToken(
  token: string,
  options?: { key?: Buffer; revokedJtis?: Map<string, number>; nowMs?: number }
): SignedSessionPayload | null {
  if (!token || typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) {
    return null;
  }
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf('.')) {
    return null;
  }
  const body = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(body) || !/^[A-Za-z0-9_-]+$/.test(sig)) {
    return null;
  }

  const key = options?.key ?? resolveSessionSigningKey();
  const expectedSig = signBody(body, key);
  if (!safeEqualStrings(sig, expectedSig)) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') {
    return null;
  }
  const p = parsed as Record<string, unknown>;
  const nowMs = options?.nowMs ?? Date.now();
  if (
    typeof p.exp !== 'number' ||
    !Number.isFinite(p.exp) ||
    p.exp <= nowMs ||
    typeof p.jti !== 'string' ||
    !/^[a-f0-9]{16,64}$/.test(p.jti) ||
    !isValidDiscordUser(p.u)
  ) {
    return null;
  }

  if (options?.revokedJtis && options.revokedJtis.has(p.jti)) {
    return null;
  }

  return {
    u: p.u,
    exp: p.exp,
    jti: p.jti,
  };
}

export function signOAuthState(
  nonce: string,
  ttlMs: number,
  options?: { key?: Buffer; nowMs?: number }
): { state: string; stateId: string; expiresAt: number } {
  const nowMs = options?.nowMs ?? Date.now();
  const key = options?.key ?? resolveStateSigningKey();
  const stateId = crypto.randomBytes(16).toString('hex');
  const expiresAt = nowMs + ttlMs;
  const payload: SignedOAuthStatePayload = {
    s: stateId,
    e: expiresAt,
    h: sha256Hex(nonce),
  };
  const body = toBase64Url(JSON.stringify(payload));
  const sig = signBody(body, key);
  return { state: `${body}.${sig}`, stateId, expiresAt };
}

export function verifyOAuthState(
  state: string,
  cookieNonce: string,
  options?: { key?: Buffer; consumedIds?: Map<string, number>; nowMs?: number }
): { ok: true; stateId: string; expiresAt: number } | { ok: false } {
  if (!state || !cookieNonce || state.length > 512) {
    return { ok: false };
  }
  const dotIdx = state.indexOf('.');
  if (dotIdx <= 0 || dotIdx !== state.lastIndexOf('.')) {
    return { ok: false };
  }
  const body = state.slice(0, dotIdx);
  const sig = state.slice(dotIdx + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(body) || !/^[A-Za-z0-9_-]+$/.test(sig)) {
    return { ok: false };
  }

  const key = options?.key ?? resolveStateSigningKey();
  const expectedSig = signBody(body, key);
  if (!safeEqualStrings(sig, expectedSig)) {
    return { ok: false };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false };
  }
  const p = parsed as Record<string, unknown>;
  const nowMs = options?.nowMs ?? Date.now();
  if (
    typeof p.s !== 'string' ||
    !/^[a-f0-9]{16,64}$/.test(p.s) ||
    typeof p.e !== 'number' ||
    !Number.isFinite(p.e) ||
    p.e <= nowMs ||
    typeof p.h !== 'string' ||
    !/^[a-f0-9]{64}$/.test(p.h)
  ) {
    return { ok: false };
  }

  if (options?.consumedIds && options.consumedIds.has(p.s)) {
    return { ok: false };
  }

  if (!safeEqualStrings(sha256Hex(cookieNonce), p.h)) {
    return { ok: false };
  }

  return { ok: true, stateId: p.s, expiresAt: p.e };
}

export function signVerificationCodeToken(
  input: {
    code: string;
    minecraftName: string;
    minecraftUuid?: string;
    edition: 'java' | 'bedrock';
    expiresAtMs: number;
  },
  options?: { key?: Buffer }
): { token: string; tokenId: string } {
  const key = options?.key ?? resolveVerifyCodeSigningKey();
  const tokenId = crypto.randomBytes(12).toString('hex');
  const payload: SignedVerifyCodePayload = {
    c: input.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''),
    n: input.minecraftName.trim().slice(0, 32),
    u: (input.minecraftUuid || '').trim().slice(0, 64),
    ed: input.edition === 'bedrock' ? 'bedrock' : 'java',
    e: input.expiresAtMs,
    j: tokenId,
  };
  const body = toBase64Url(JSON.stringify(payload));
  const sig = signBody(body, key);
  return { token: `${body}.${sig}`, tokenId };
}

export function verifyVerificationCodeToken(
  token: string,
  expectedCode: string,
  options?: { key?: Buffer; consumedIds?: Map<string, number>; nowMs?: number }
):
  | {
      ok: true;
      tokenId: string;
      code: string;
      minecraftName: string;
      minecraftUuid: string;
      edition: 'java' | 'bedrock';
      expiresAtMs: number;
    }
  | { ok: false; reason: 'invalid' | 'expired' | 'consumed' | 'mismatch' } {
  if (!token || typeof token !== 'string' || token.length > 1024) {
    return { ok: false, reason: 'invalid' };
  }
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf('.')) {
    return { ok: false, reason: 'invalid' };
  }
  const body = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(body) || !/^[A-Za-z0-9_-]+$/.test(sig)) {
    return { ok: false, reason: 'invalid' };
  }

  const key = options?.key ?? resolveVerifyCodeSigningKey();
  const expectedSig = signBody(body, key);
  if (!safeEqualStrings(sig, expectedSig)) {
    return { ok: false, reason: 'invalid' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, reason: 'invalid' };
  }
  const p = parsed as Record<string, unknown>;
  if (
    typeof p.c !== 'string' ||
    !/^[A-Z0-9]{4,16}$/.test(p.c) ||
    typeof p.n !== 'string' ||
    p.n.length < 2 ||
    p.n.length > 32 ||
    typeof p.u !== 'string' ||
    p.u.length > 64 ||
    (p.ed !== 'java' && p.ed !== 'bedrock') ||
    typeof p.e !== 'number' ||
    !Number.isFinite(p.e) ||
    typeof p.j !== 'string' ||
    !/^[a-f0-9]{16,48}$/.test(p.j)
  ) {
    return { ok: false, reason: 'invalid' };
  }

  const normalizedCode = expectedCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!normalizedCode || !safeEqualStrings(p.c, normalizedCode)) {
    return { ok: false, reason: 'mismatch' };
  }

  const nowMs = options?.nowMs ?? Date.now();
  if (p.e <= nowMs) {
    return { ok: false, reason: 'expired' };
  }

  if (options?.consumedIds && options.consumedIds.has(p.j)) {
    return { ok: false, reason: 'consumed' };
  }

  return {
    ok: true,
    tokenId: p.j,
    code: p.c,
    minecraftName: p.n,
    minecraftUuid: p.u,
    edition: p.ed,
    expiresAtMs: p.e,
  };
}

export interface GuildMemberProofPayload {
  id: string;
  username: string;
  globalName: string;
  avatarUrl: string;
  guildId: string;
  nick?: string;
}

export function resolveGuildMemberProofKey(
  secretOverride?: string,
  env: NodeJS.ProcessEnv = process.env,
  pluginSecretFallback = ''
): Buffer {
  const domain = 'tu-discord-member-proof-v1:';
  const override = (secretOverride || '').trim();
  if (override) {
    return sha256Buffer(`${domain}o:${override}`);
  }
  const sessionSecret = (env.SESSION_SECRET || '').trim();
  if (sessionSecret) {
    return sha256Buffer(`${domain}s:${sessionSecret}`);
  }
  const discordSecret = (env.DISCORD_CLIENT_SECRET || '').trim();
  if (discordSecret) {
    return sha256Buffer(`${domain}d:${discordSecret}`);
  }
  const pluginSecret = (env.MINECRAFT_PLUGIN_SECRET || pluginSecretFallback || '').trim();
  if (pluginSecret) {
    return sha256Buffer(`${domain}p:${pluginSecret}`);
  }
  if (!globalThis.__tuGuildMemberProofFallbackKey) {
    globalThis.__tuGuildMemberProofFallbackKey = crypto.randomBytes(32);
  }
  return globalThis.__tuGuildMemberProofFallbackKey;
}

export function signGuildMemberProof(
  member: GuildMemberProofPayload,
  ttlMs = 15 * 60 * 1000,
  options?: { key?: Buffer; nowMs?: number }
): { token: string; expiresAtMs: number } {
  const nowMs = options?.nowMs ?? Date.now();
  const key = options?.key ?? resolveGuildMemberProofKey();
  const expiresAtMs = nowMs + ttlMs;
  const payload = {
    m: {
      id: member.id,
      username: member.username,
      globalName: member.globalName || member.username,
      avatarUrl: member.avatarUrl || '',
      guildId: member.guildId,
      ...(member.nick ? { nick: member.nick.slice(0, 32) } : {}),
    },
    e: expiresAtMs,
    j: crypto.randomBytes(12).toString('hex'),
  };
  const body = toBase64Url(JSON.stringify(payload));
  const sig = signBody(body, key);
  return { token: `${body}.${sig}`, expiresAtMs };
}

export function verifyGuildMemberProof(
  token: string,
  options?: { key?: Buffer; expectedGuildId?: string; nowMs?: number }
):
  | { ok: true; member: GuildMemberProofPayload; expiresAtMs: number }
  | { ok: false; reason: 'invalid' | 'expired' | 'guild_mismatch' } {
  if (!token || typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) {
    return { ok: false, reason: 'invalid' };
  }
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf('.')) {
    return { ok: false, reason: 'invalid' };
  }
  const body = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(body) || !/^[A-Za-z0-9_-]+$/.test(sig)) {
    return { ok: false, reason: 'invalid' };
  }

  const key = options?.key ?? resolveGuildMemberProofKey();
  const expectedSig = signBody(body, key);
  if (!safeEqualStrings(sig, expectedSig)) {
    return { ok: false, reason: 'invalid' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, reason: 'invalid' };
  }
  const p = parsed as Record<string, unknown>;
  const m = p.m as Record<string, unknown> | undefined;
  if (
    typeof p.e !== 'number' ||
    !Number.isFinite(p.e) ||
    !m ||
    typeof m !== 'object' ||
    typeof m.id !== 'string' ||
    !/^\d{15,24}$/.test(m.id) ||
    typeof m.username !== 'string' ||
    !m.username ||
    typeof m.guildId !== 'string' ||
    !/^\d{15,24}$/.test(m.guildId)
  ) {
    return { ok: false, reason: 'invalid' };
  }

  const nowMs = options?.nowMs ?? Date.now();
  if (p.e <= nowMs) {
    return { ok: false, reason: 'expired' };
  }
  if (options?.expectedGuildId && m.guildId !== options.expectedGuildId) {
    return { ok: false, reason: 'guild_mismatch' };
  }

  return {
    ok: true,
    member: {
      id: m.id,
      username: m.username.slice(0, 64),
      globalName: typeof m.globalName === 'string' && m.globalName ? m.globalName.slice(0, 64) : m.username.slice(0, 64),
      avatarUrl: typeof m.avatarUrl === 'string' ? m.avatarUrl.slice(0, 400) : '',
      guildId: m.guildId,
      ...(typeof m.nick === 'string' && m.nick ? { nick: m.nick.slice(0, 32) } : {}),
    },
    expiresAtMs: p.e,
  };
}

export function safeJsonForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
