import crypto from 'crypto';
import type express from 'express';

export const MAX_SIGNATURE_CLOCK_SKEW_SECONDS = 60;
export const NONCE_TTL_MS = 180_000;
export const MAX_CACHED_NONCES = 20_000;

export const ALLOWED_RANK_ICONS = ['tu:rank_1', 'tu:rank_2', 'tu:rank_3'] as const;
export type TuRankIcon = (typeof ALLOWED_RANK_ICONS)[number];

const DISALLOWED_GROUP_NAMES = new Set([
  'default',
  'admin',
  'administrator',
  'superadmin',
  'headadmin',
  'head-admin',
  'owner',
  'coowner',
  'co-owner',
  'founder',
  'mod',
  'moderator',
  'srmod',
  'sr-mod',
  'jrmod',
  'jr-mod',
  'helper',
  'trialhelper',
  'trial-helper',
  'trial',
  'staff',
  'dev',
  'developer',
  'builder',
  'manager',
  'support',
  'op',
  'operator',
  'console',
  'root',
  'system',
  'everyone',
  'all',
  '*',
]);

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_64_PATTERN = /^[a-f0-9]{64}$/;

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hmacSha256Hex(secret: string, payload: string | Buffer): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function timingSafeHexEqual(expectedHex: string, actualHex: string): boolean {
  const normExpected = expectedHex.trim().toLowerCase();
  const normActual = actualHex.trim().toLowerCase();
  if (!HEX_64_PATTERN.test(normExpected) || !HEX_64_PATTERN.test(normActual)) {
    return false;
  }
  const a = Buffer.from(normExpected, 'hex');
  const b = Buffer.from(normActual, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Computes the canonical HMAC-SHA256 signature for /api/plugin/* requests:
 * METHOD\nPATH_AND_QUERY\nTIMESTAMP\nNONCE\nSHA256_HEX(body)
 */
export function buildPluginCanonicalMessage(params: {
  method: string;
  pathAndQuery: string;
  timestamp: string;
  nonce: string;
  rawBody: string | Buffer;
}): string {
  const method = params.method.trim().toUpperCase();
  const pathAndQuery = params.pathAndQuery.trim();
  const timestamp = params.timestamp.trim();
  const nonce = params.nonce.trim();
  const bodyHash = sha256Hex(params.rawBody);
  return `${method}\n${pathAndQuery}\n${timestamp}\n${nonce}\n${bodyHash}`;
}

export function signPluginRequest(params: {
  secret: string;
  method: string;
  pathAndQuery: string;
  timestamp: string | number;
  nonce: string;
  rawBody: string | Buffer;
}): string {
  const canonical = buildPluginCanonicalMessage({
    method: params.method,
    pathAndQuery: params.pathAndQuery,
    timestamp: String(params.timestamp),
    nonce: params.nonce,
    rawBody: params.rawBody,
  });
  return hmacSha256Hex(params.secret, canonical);
}

export interface PluginSignatureCheckInput {
  secret: string;
  method: string;
  pathAndQuery: string;
  timestampHeader: string | undefined;
  nonceHeader: string | undefined;
  signatureHeader: string | undefined;
  rawBody: string | Buffer;
  nowMs?: number;
  hasSeenNonce: (nonce: string, nowMs: number) => boolean;
  recordNonce: (nonce: string, nowMs: number) => void;
}

export type PluginSignatureCheckResult =
  | { ok: true; timestampSeconds: number; nonce: string }
  | { ok: false; status: 401 | 503; error: string };

export function verifyPluginSignature(
  input: PluginSignatureCheckInput
): PluginSignatureCheckResult {
  if (!input.secret || input.secret.trim().length < 16) {
    return {
      ok: false,
      status: 503,
      error: 'Plugin signing secret is not configured on the server.',
    };
  }

  const tsRaw = (input.timestampHeader || '').trim();
  const nonce = (input.nonceHeader || '').trim().toLowerCase();
  const signature = (input.signatureHeader || '').trim().toLowerCase();

  if (!tsRaw || !nonce || !signature) {
    return { ok: false, status: 401, error: 'Missing required plugin signature headers.' };
  }

  if (!/^\d{9,12}$/.test(tsRaw)) {
    return { ok: false, status: 401, error: 'Invalid X-TU-Timestamp header.' };
  }

  if (!UUID_PATTERN.test(nonce)) {
    return { ok: false, status: 401, error: 'Invalid X-TU-Nonce UUID header.' };
  }

  if (!HEX_64_PATTERN.test(signature)) {
    return { ok: false, status: 401, error: 'Invalid X-TU-Signature format.' };
  }

  const timestampSeconds = Number(tsRaw);
  const nowMs = input.nowMs ?? Date.now();
  const nowSeconds = Math.floor(nowMs / 1000);
  if (Math.abs(nowSeconds - timestampSeconds) > MAX_SIGNATURE_CLOCK_SKEW_SECONDS) {
    return { ok: false, status: 401, error: 'Request timestamp outside allowed 60s window.' };
  }

  const expectedSignature = signPluginRequest({
    secret: input.secret,
    method: input.method,
    pathAndQuery: input.pathAndQuery,
    timestamp: tsRaw,
    nonce,
    rawBody: input.rawBody,
  });

  if (!timingSafeHexEqual(expectedSignature, signature)) {
    return { ok: false, status: 401, error: 'Invalid plugin request signature.' };
  }

  if (input.hasSeenNonce(nonce, nowMs)) {
    return { ok: false, status: 401, error: 'Replayed nonce rejected.' };
  }

  input.recordNonce(nonce, nowMs);
  return { ok: true, timestampSeconds, nonce };
}

export function normalizeVerificationCode(rawCode: string): string {
  return rawCode.trim().toUpperCase().replace(/\s+/g, '');
}

export function hashCardCode(code: string, pepper: string): string {
  if (!pepper || pepper.trim().length < 16) {
    throw new Error('TU_ID_CODE_PEPPER must be configured with at least 16 characters.');
  }
  return hmacSha256Hex(pepper, normalizeVerificationCode(code));
}

export function verifyCardCodeConstantTime(
  storedHashHex: string | null | undefined,
  candidateCode: string,
  pepper: string
): boolean {
  if (!storedHashHex || !candidateCode || !pepper || pepper.trim().length < 16) {
    return false;
  }
  const candidateHash = hashCardCode(candidateCode, pepper);
  return timingSafeHexEqual(storedHashHex, candidateHash);
}

export function isDisallowedLuckPermsGroup(group: string): boolean {
  const cleaned = group.trim().toLowerCase();
  if (!cleaned) return true;
  if (DISALLOWED_GROUP_NAMES.has(cleaned)) return true;
  if (
    cleaned.startsWith('group.') ||
    cleaned.includes('*') ||
    cleaned.includes('admin') ||
    cleaned.includes('owner') ||
    cleaned.includes('staff') ||
    cleaned.includes('moderator') ||
    /(^|[_-])(op|mod|dev|helper)([_-]|$)/.test(cleaned)
  ) {
    return true;
  }
  return false;
}

export function computeRanksETag(payloadJson: string): string {
  const digest = sha256Hex(payloadJson).slice(0, 32);
  return `"tu-ranks-${digest}"`;
}

export function verifyWebhookHmacSignature(params: {
  secret: string;
  rawBody: string | Buffer;
  providedSignatureHex: string | undefined;
}): boolean {
  if (!params.secret || !params.providedSignatureHex) return false;
  const expected = hmacSha256Hex(params.secret, params.rawBody);
  return timingSafeHexEqual(expected, params.providedSignatureHex);
}

export function hashAdminPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyAdminPasswordScrypt(password: string, storedHash: string): boolean {
  if (!password || !storedHash) return false;
  const parts = storedHash.trim().split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !/^[a-f0-9]{128}$/i.test(expectedHex)) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

interface RateBucket {
  count: number;
  resetAt: number;
}

export class SlidingKeyRateLimiter {
  private buckets = new Map<string, RateBucket>();
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  consume(key: string, nowMs: number = Date.now()): {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
  } {
    if (this.buckets.size > 10_000) {
      for (const [k, b] of this.buckets.entries()) {
        if (b.resetAt <= nowMs) this.buckets.delete(k);
      }
    }

    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= nowMs) {
      this.buckets.set(key, { count: 1, resetAt: nowMs + this.windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, this.maxRequests - 1),
        retryAfterSeconds: Math.ceil(this.windowMs / 1000),
      };
    }

    existing.count += 1;
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000));
    if (existing.count > this.maxRequests) {
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - existing.count),
      retryAfterSeconds,
    };
  }
}

export function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}
