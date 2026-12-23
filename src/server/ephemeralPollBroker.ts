/**
 * Optional ephemeral shared state relay for multi-instance / serverless deployments.
 * Uses Redis/Upstash-compatible REST commands strictly with automatic TTL expiration (`EX`).
 * Never writes permanent database tables or disk files.
 *
 * When EPHEMERAL_REDIS_REST_URL / EPHEMERAL_REDIS_REST_TOKEN are not configured,
 * all operations are safe no-ops and the server uses pure in-memory ephemeral sessions.
 */

export interface EphemeralPollSnapshotPayload {
  pollId: string;
  optionCounts: Record<string, number>;
  totalVotes: number;
  status: 'active' | 'ended';
  expiresAtMs: number;
  updatedAt: string;
}

interface RedisRestConfig {
  url: string;
  token: string;
}

function resolveRedisConfig(env: NodeJS.ProcessEnv = process.env): RedisRestConfig | null {
  const rawUrl = (env.EPHEMERAL_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = (env.EPHEMERAL_REDIS_REST_TOKEN || '').trim();
  if (!rawUrl || !token) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    // Block unsafe schemes/metadata endpoints
    if (parsed.hostname === '169.254.169.254') return null;
    return { url: rawUrl, token };
  } catch {
    return null;
  }
}

const KEY_PREFIX = 'tu:ephemeral:poll:';
const MIN_TTL_SECONDS = 5;
const MAX_TTL_SECONDS = 86_400; // 24 hours max ephemeral lifetime

function buildKey(pollId: string): string {
  return `${KEY_PREFIX}${pollId}`;
}

export function isEphemeralSharedBrokerEnabled(env?: NodeJS.ProcessEnv): boolean {
  return resolveRedisConfig(env) !== null;
}

async function runRedisCommand(
  cfg: RedisRestConfig,
  command: Array<string | number>,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; result?: unknown }> {
  try {
    const resp = await fetchImpl(cfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(2500),
    });
    if (!resp.ok) return { ok: false };
    const json = (await resp.json()) as { result?: unknown };
    return { ok: true, result: json?.result };
  } catch {
    return { ok: false };
  }
}

export async function publishEphemeralPollState(
  snapshot: EphemeralPollSnapshotPayload,
  nowMs = Date.now(),
  fetchImpl: typeof fetch = fetch,
  env?: NodeJS.ProcessEnv
): Promise<boolean> {
  const cfg = resolveRedisConfig(env);
  if (!cfg) return false;

  if (snapshot.status === 'ended' || snapshot.expiresAtMs <= nowMs) {
    const delRes = await runRedisCommand(cfg, ['DEL', buildKey(snapshot.pollId)], fetchImpl);
    return delRes.ok;
  }

  const ttlSeconds = Math.min(
    MAX_TTL_SECONDS,
    Math.max(MIN_TTL_SECONDS, Math.ceil((snapshot.expiresAtMs - nowMs) / 1000))
  );
  const res = await runRedisCommand(
    cfg,
    ['SET', buildKey(snapshot.pollId), JSON.stringify(snapshot), 'EX', ttlSeconds],
    fetchImpl
  );
  return res.ok;
}

export async function deleteEphemeralPollState(
  pollId: string,
  fetchImpl: typeof fetch = fetch,
  env?: NodeJS.ProcessEnv
): Promise<boolean> {
  const cfg = resolveRedisConfig(env);
  if (!cfg) return false;
  const res = await runRedisCommand(cfg, ['DEL', buildKey(pollId)], fetchImpl);
  return res.ok;
}

export async function fetchEphemeralPollState(
  pollId: string,
  fetchImpl: typeof fetch = fetch,
  env?: NodeJS.ProcessEnv
): Promise<EphemeralPollSnapshotPayload | null> {
  const cfg = resolveRedisConfig(env);
  if (!cfg) return null;
  const res = await runRedisCommand(cfg, ['GET', buildKey(pollId)], fetchImpl);
  if (!res.ok || typeof res.result !== 'string') return null;
  try {
    const parsed = JSON.parse(res.result) as EphemeralPollSnapshotPayload;
    if (!parsed || typeof parsed !== 'object' || parsed.pollId !== pollId) return null;
    if (typeof parsed.expiresAtMs !== 'number' || parsed.expiresAtMs <= Date.now()) {
      void deleteEphemeralPollState(pollId, fetchImpl, env);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
