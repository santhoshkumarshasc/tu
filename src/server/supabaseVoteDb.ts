import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import type {
  PollVoteActivityRecord,
  PublicPollTally,
} from './pollVoteStore.js';

const DEFAULT_SUPABASE_ENV_FILE = path.resolve(process.cwd(), '.env.supabase');
const ALLOWED_SUPABASE_ENV_KEYS = new Set([
  'SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'VITE_SUPABASE_URL',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_PUBLISHABLE_KEY',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'VITE_SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_ANON_KEY',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
]);

let cachedEnvMtimeMs = -1;
let cachedEnvVars: Record<string, string> = {};

export function readSupabaseEnvFile(
  filePath: string = DEFAULT_SUPABASE_ENV_FILE
): Record<string, string> {
  try {
    if (!fs.existsSync(filePath)) {
      if (filePath === DEFAULT_SUPABASE_ENV_FILE) {
        cachedEnvMtimeMs = -1;
        cachedEnvVars = {};
      }
      return {};
    }
    const stat = fs.statSync(filePath);
    if (filePath === DEFAULT_SUPABASE_ENV_FILE && stat.mtimeMs === cachedEnvMtimeMs) {
      return cachedEnvVars;
    }
    const parsed = dotenv.parse(fs.readFileSync(filePath, 'utf-8'));
    const filtered: Record<string, string> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (ALLOWED_SUPABASE_ENV_KEYS.has(key) && typeof val === 'string' && val.trim()) {
        filtered[key] = val.trim();
      }
    }
    if (filePath === DEFAULT_SUPABASE_ENV_FILE) {
      cachedEnvMtimeMs = stat.mtimeMs;
      cachedEnvVars = filtered;
    }
    return filtered;
  } catch {
    return {};
  }
}

export type SupabaseKeyType = 'secret' | 'publishable' | 'unset';

export interface SupabaseVoteDbConfig {
  url: string;
  apiKey: string;
  keyType: SupabaseKeyType;
  host: string;
}

export interface SupabaseVoteDbHealth {
  configured: boolean;
  reachable: boolean;
  tablesReady: boolean;
  keyType: SupabaseKeyType;
  host: string;
  rowCount: number | null;
  error?: string;
}

export interface SupabaseVoteRow {
  poll_id: string;
  vote_id: string;
  option_id: string;
  updated_at?: string;
}

export interface SupabaseAliasRow {
  poll_id: string;
  identity_key: string;
  vote_id: string;
  updated_at?: string;
}

export interface SupabaseVoteHistoryRow {
  id: string;
  poll_id: string;
  option_id: string;
  previous_option_id?: string | null;
  action: 'cast' | 'switched';
  voter_kind: 'google' | 'discord' | 'web';
  voter_label: string;
  voted_at: string;
}

const VALID_POLL_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_OPTION_ID_RE = /^[a-zA-Z0-9_-]{1,32}$/;
const VALID_VOTE_ID_RE = /^v_[a-zA-Z0-9_-]{6,64}$/;
const VALID_IDENTITY_KEY_RE = /^(ip|ck|uid|dc):[a-f0-9]{64}$/;

export function isValidSupabaseUrl(rawUrl: string): boolean {
  const clean = (rawUrl || '').trim();
  if (!clean) return false;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return host.endsWith('.supabase.co') || host.endsWith('.supabase.in');
  } catch {
    return false;
  }
}

export function resolveSupabaseVoteDbConfig(
  env?: NodeJS.ProcessEnv,
  supabaseEnvFile?: string
): SupabaseVoteDbConfig | null {
  const fileVars =
    env === undefined || supabaseEnvFile !== undefined
      ? readSupabaseEnvFile(supabaseEnvFile)
      : {};
  const effectiveEnv: NodeJS.ProcessEnv = { ...fileVars, ...(env ?? process.env) };

  const rawUrl = (
    effectiveEnv.SUPABASE_URL ||
    effectiveEnv.NEXT_PUBLIC_SUPABASE_URL ||
    effectiveEnv.VITE_SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');

  if (!isValidSupabaseUrl(rawUrl)) {
    return null;
  }

  const secretKey = (
    effectiveEnv.SUPABASE_SECRET_KEY ||
    effectiveEnv.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();
  const publishableKey = (
    effectiveEnv.SUPABASE_PUBLISHABLE_KEY ||
    effectiveEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    effectiveEnv.VITE_SUPABASE_PUBLISHABLE_KEY ||
    effectiveEnv.SUPABASE_ANON_KEY ||
    effectiveEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  const apiKey = secretKey || publishableKey;
  if (!apiKey || apiKey.length < 16) {
    return null;
  }

  const keyType: SupabaseKeyType = secretKey ? 'secret' : 'publishable';
  let host = '';
  try {
    host = new URL(rawUrl).hostname;
  } catch {
    host = '';
  }

  return {
    url: rawUrl,
    apiKey,
    keyType,
    host,
  };
}

function buildHeaders(
  cfg: SupabaseVoteDbConfig,
  extra?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: cfg.apiKey,
    'Content-Type': 'application/json',
    ...extra,
  };
  // Legacy JWT anon/service_role keys work with Authorization Bearer too;
  // modern sb_publishable_ / sb_secret_ keys are sent via apikey header.
  if (cfg.apiKey.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${cfg.apiKey}`;
  }
  return headers;
}

function sanitizeSupabaseError(status: number, bodyText: string): string {
  const trimmed = (bodyText || '').replace(/\s+/g, ' ').trim();
  if (status === 404 || trimmed.includes('PGRST205') || trimmed.includes('Could not find the table')) {
    return 'Voting tables not found in Supabase yet. Run supabase/voting_schema.sql in your Supabase SQL Editor.';
  }
  if (status === 401 || status === 403 || trimmed.includes('42501') || trimmed.toLowerCase().includes('row-level security')) {
    return 'Supabase rejected access (check RLS policies in supabase/voting_schema.sql or add SUPABASE_SECRET_KEY).';
  }
  return `Supabase returned HTTP ${status}${trimmed ? `: ${trimmed.slice(0, 140)}` : ''}`;
}

export function aggregateSupabaseVoteRows(
  rows: SupabaseVoteRow[]
): Record<string, PublicPollTally> {
  const tallies: Record<string, PublicPollTally> = {};
  for (const row of rows) {
    if (
      !row ||
      !VALID_POLL_ID_RE.test(row.poll_id) ||
      !VALID_VOTE_ID_RE.test(row.vote_id) ||
      !VALID_OPTION_ID_RE.test(row.option_id)
    ) {
      continue;
    }
    let bucket = tallies[row.poll_id];
    if (!bucket) {
      bucket = { optionCounts: {}, totalVotes: 0 };
      tallies[row.poll_id] = bucket;
    }
    bucket.optionCounts[row.option_id] = (bucket.optionCounts[row.option_id] ?? 0) + 1;
    bucket.totalVotes += 1;
  }
  return tallies;
}

export async function checkSupabaseVoteDbHealth(
  fetchImpl: typeof fetch = fetch,
  env?: NodeJS.ProcessEnv
): Promise<SupabaseVoteDbHealth> {
  const cfg = resolveSupabaseVoteDbConfig(env);
  if (!cfg) {
    return {
      configured: false,
      reachable: false,
      tablesReady: false,
      keyType: 'unset',
      host: '',
      rowCount: null,
      error: 'Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY (or SUPABASE_SECRET_KEY) in .env.supabase or environment variables.',
    };
  }

  try {
    const resp = await fetchImpl(
      `${cfg.url}/rest/v1/poll_votes?select=vote_id&limit=1`,
      {
        method: 'GET',
        headers: buildHeaders(cfg, { Prefer: 'count=exact' }),
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      return {
        configured: true,
        reachable: true,
        tablesReady: false,
        keyType: cfg.keyType,
        host: cfg.host,
        rowCount: null,
        error: sanitizeSupabaseError(resp.status, text),
      };
    }

    const contentRange = resp.headers.get('content-range') || '';
    const totalMatch = contentRange.match(/\/(\d+)$/);
    const rowCount = totalMatch ? Number(totalMatch[1]) : null;

    return {
      configured: true,
      reachable: true,
      tablesReady: true,
      keyType: cfg.keyType,
      host: cfg.host,
      rowCount: Number.isFinite(rowCount) ? rowCount : null,
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      tablesReady: false,
      keyType: cfg.keyType,
      host: cfg.host,
      rowCount: null,
      error: err instanceof Error ? err.message : 'Unable to reach Supabase.',
    };
  }
}

export async function upsertSupabasePollVote(
  params: {
    pollId: string;
    voteId: string;
    optionId: string;
    identityKeys?: string[];
    voteEvent?: PollVoteActivityRecord;
  },
  fetchImpl: typeof fetch = fetch,
  env?: NodeJS.ProcessEnv
): Promise<{ ok: boolean; error?: string }> {
  const cfg = resolveSupabaseVoteDbConfig(env);
  if (!cfg) return { ok: false, error: 'Supabase voting database is not configured.' };

  if (
    !VALID_POLL_ID_RE.test(params.pollId) ||
    !VALID_VOTE_ID_RE.test(params.voteId) ||
    !VALID_OPTION_ID_RE.test(params.optionId)
  ) {
    return { ok: false, error: 'Invalid poll vote identifier.' };
  }

  const nowIso = params.voteEvent?.votedAt || new Date().toISOString();
  try {
    const voteResp = await fetchImpl(
      `${cfg.url}/rest/v1/poll_votes?on_conflict=poll_id,vote_id`,
      {
        method: 'POST',
        headers: buildHeaders(cfg, {
          Prefer: 'resolution=merge-duplicates,return=minimal',
        }),
        body: JSON.stringify([
          {
            poll_id: params.pollId,
            vote_id: params.voteId,
            option_id: params.optionId,
            updated_at: nowIso,
          },
        ]),
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!voteResp.ok) {
      const text = await voteResp.text().catch(() => '');
      return { ok: false, error: sanitizeSupabaseError(voteResp.status, text) };
    }

    const validKeys = (params.identityKeys || []).filter((k) => VALID_IDENTITY_KEY_RE.test(k));
    if (validKeys.length > 0) {
      const aliasRows: SupabaseAliasRow[] = validKeys.map((identityKey) => ({
        poll_id: params.pollId,
        identity_key: identityKey,
        vote_id: params.voteId,
        updated_at: nowIso,
      }));
      await fetchImpl(
        `${cfg.url}/rest/v1/poll_vote_aliases?on_conflict=poll_id,identity_key`,
        {
          method: 'POST',
          headers: buildHeaders(cfg, {
            Prefer: 'resolution=merge-duplicates,return=minimal',
          }),
          body: JSON.stringify(aliasRows),
          signal: AbortSignal.timeout(5000),
        }
      ).catch(() => undefined);
    }

    if (params.voteEvent) {
      const histRow: SupabaseVoteHistoryRow = {
        id: params.voteEvent.id.slice(0, 64),
        poll_id: params.voteEvent.pollId,
        option_id: params.voteEvent.optionId,
        previous_option_id: params.voteEvent.previousOptionId || null,
        action: params.voteEvent.action,
        voter_kind: params.voteEvent.voterKind,
        voter_label: params.voteEvent.voterLabel.slice(0, 40),
        voted_at: params.voteEvent.votedAt,
      };
      await fetchImpl(`${cfg.url}/rest/v1/poll_vote_history`, {
        method: 'POST',
        headers: buildHeaders(cfg, {
          Prefer: 'resolution=ignore-duplicates,return=minimal',
        }),
        body: JSON.stringify([histRow]),
        signal: AbortSignal.timeout(5000),
      }).catch(() => undefined);
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed writing vote to Supabase.',
    };
  }
}

export async function fetchAllSupabaseVoteSnapshot(
  fetchImpl: typeof fetch = fetch,
  env?: NodeJS.ProcessEnv
): Promise<{
  ok: boolean;
  votes: SupabaseVoteRow[];
  aliases: SupabaseAliasRow[];
  history: SupabaseVoteHistoryRow[];
  error?: string;
}> {
  const cfg = resolveSupabaseVoteDbConfig(env);
  if (!cfg) {
    return { ok: false, votes: [], aliases: [], history: [], error: 'Supabase not configured.' };
  }

  try {
    const [votesResp, aliasesResp, histResp] = await Promise.all([
      fetchImpl(`${cfg.url}/rest/v1/poll_votes?select=poll_id,vote_id,option_id,updated_at&limit=10000`, {
        method: 'GET',
        headers: buildHeaders(cfg),
        signal: AbortSignal.timeout(6000),
      }),
      fetchImpl(`${cfg.url}/rest/v1/poll_vote_aliases?select=poll_id,identity_key,vote_id,updated_at&limit=25000`, {
        method: 'GET',
        headers: buildHeaders(cfg),
        signal: AbortSignal.timeout(6000),
      }).catch(() => null),
      fetchImpl(`${cfg.url}/rest/v1/poll_vote_history?select=id,poll_id,option_id,previous_option_id,action,voter_kind,voter_label,voted_at&order=voted_at.desc&limit=500`, {
        method: 'GET',
        headers: buildHeaders(cfg),
        signal: AbortSignal.timeout(6000),
      }).catch(() => null),
    ]);

    if (!votesResp.ok) {
      const text = await votesResp.text().catch(() => '');
      return {
        ok: false,
        votes: [],
        aliases: [],
        history: [],
        error: sanitizeSupabaseError(votesResp.status, text),
      };
    }

    const votes = (await votesResp.json()) as SupabaseVoteRow[];
    const aliases =
      aliasesResp && aliasesResp.ok ? ((await aliasesResp.json()) as SupabaseAliasRow[]) : [];
    const history =
      histResp && histResp.ok ? ((await histResp.json()) as SupabaseVoteHistoryRow[]) : [];

    return {
      ok: true,
      votes: Array.isArray(votes) ? votes : [],
      aliases: Array.isArray(aliases) ? aliases : [],
      history: Array.isArray(history) ? history : [],
    };
  } catch (err) {
    return {
      ok: false,
      votes: [],
      aliases: [],
      history: [],
      error: err instanceof Error ? err.message : 'Unable to read votes from Supabase.',
    };
  }
}

export async function resetSupabasePollVotes(
  pollId: string,
  fetchImpl: typeof fetch = fetch,
  env?: NodeJS.ProcessEnv
): Promise<{ ok: boolean; error?: string }> {
  const cfg = resolveSupabaseVoteDbConfig(env);
  if (!cfg) return { ok: false, error: 'Supabase not configured.' };
  if (!VALID_POLL_ID_RE.test(pollId)) {
    return { ok: false, error: 'Invalid poll ID.' };
  }

  const encoded = encodeURIComponent(`eq.${pollId}`);
  try {
    const resp = await fetchImpl(`${cfg.url}/rest/v1/poll_votes?poll_id=${encoded}`, {
      method: 'DELETE',
      headers: buildHeaders(cfg, { Prefer: 'return=minimal' }),
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      return { ok: false, error: sanitizeSupabaseError(resp.status, text) };
    }
    await Promise.all([
      fetchImpl(`${cfg.url}/rest/v1/poll_vote_aliases?poll_id=${encoded}`, {
        method: 'DELETE',
        headers: buildHeaders(cfg, { Prefer: 'return=minimal' }),
        signal: AbortSignal.timeout(5000),
      }).catch(() => undefined),
      fetchImpl(`${cfg.url}/rest/v1/poll_vote_history?poll_id=${encoded}`, {
        method: 'DELETE',
        headers: buildHeaders(cfg, { Prefer: 'return=minimal' }),
        signal: AbortSignal.timeout(5000),
      }).catch(() => undefined),
    ]);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reset poll votes in Supabase.',
    };
  }
}

export async function pushBulkVotesToSupabase(
  params: {
    votes: SupabaseVoteRow[];
    aliases: SupabaseAliasRow[];
    history: SupabaseVoteHistoryRow[];
  },
  fetchImpl: typeof fetch = fetch,
  env?: NodeJS.ProcessEnv
): Promise<{ ok: boolean; pushedVotes: number; error?: string }> {
  const cfg = resolveSupabaseVoteDbConfig(env);
  if (!cfg) return { ok: false, pushedVotes: 0, error: 'Supabase not configured.' };

  try {
    if (params.votes.length > 0) {
      for (let i = 0; i < params.votes.length; i += 250) {
        const chunk = params.votes.slice(i, i + 250);
        const resp = await fetchImpl(
          `${cfg.url}/rest/v1/poll_votes?on_conflict=poll_id,vote_id`,
          {
            method: 'POST',
            headers: buildHeaders(cfg, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
            body: JSON.stringify(chunk),
            signal: AbortSignal.timeout(6000),
          }
        );
        if (!resp.ok) {
          const text = await resp.text().catch(() => '');
          return {
            ok: false,
            pushedVotes: i,
            error: sanitizeSupabaseError(resp.status, text),
          };
        }
      }
    }

    if (params.aliases.length > 0) {
      for (let i = 0; i < params.aliases.length; i += 250) {
        const chunk = params.aliases.slice(i, i + 250);
        await fetchImpl(
          `${cfg.url}/rest/v1/poll_vote_aliases?on_conflict=poll_id,identity_key`,
          {
            method: 'POST',
            headers: buildHeaders(cfg, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
            body: JSON.stringify(chunk),
            signal: AbortSignal.timeout(6000),
          }
        ).catch(() => undefined);
      }
    }

    if (params.history.length > 0) {
      for (let i = 0; i < params.history.length; i += 250) {
        const chunk = params.history.slice(i, i + 250);
        await fetchImpl(`${cfg.url}/rest/v1/poll_vote_history`, {
          method: 'POST',
          headers: buildHeaders(cfg, { Prefer: 'resolution=ignore-duplicates,return=minimal' }),
          body: JSON.stringify(chunk),
          signal: AbortSignal.timeout(6000),
        }).catch(() => undefined);
      }
    }

    return { ok: true, pushedVotes: params.votes.length };
  } catch (err) {
    return {
      ok: false,
      pushedVotes: 0,
      error: err instanceof Error ? err.message : 'Unable to push votes to Supabase.',
    };
  }
}

export async function deleteSupabasePollVoteIds(
  pollId: string,
  voteIds: string[],
  fetchImpl: typeof fetch = fetch,
  env?: NodeJS.ProcessEnv
): Promise<{ ok: boolean; deletedVotes: number; error?: string }> {
  const cfg = resolveSupabaseVoteDbConfig(env);
  if (!cfg) return { ok: false, deletedVotes: 0, error: 'Supabase not configured.' };
  if (!VALID_POLL_ID_RE.test(pollId)) {
    return { ok: false, deletedVotes: 0, error: 'Invalid poll ID.' };
  }

  const validIds = voteIds.filter((id) => VALID_VOTE_ID_RE.test(id));
  if (validIds.length === 0) {
    return { ok: true, deletedVotes: 0 };
  }

  const encodedPoll = encodeURIComponent(`eq.${pollId}`);
  let deleted = 0;

  try {
    for (let i = 0; i < validIds.length; i += 100) {
      const chunk = validIds.slice(i, i + 100);
      const inExpr = encodeURIComponent(`in.(${chunk.join(',')})`);
      const resp = await fetchImpl(
        `${cfg.url}/rest/v1/poll_votes?poll_id=${encodedPoll}&vote_id=${inExpr}`,
        {
          method: 'DELETE',
          headers: buildHeaders(cfg, { Prefer: 'return=minimal' }),
          signal: AbortSignal.timeout(5000),
        }
      );
      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        return {
          ok: false,
          deletedVotes: deleted,
          error: sanitizeSupabaseError(resp.status, text),
        };
      }
      await fetchImpl(
        `${cfg.url}/rest/v1/poll_vote_aliases?poll_id=${encodedPoll}&vote_id=${inExpr}`,
        {
          method: 'DELETE',
          headers: buildHeaders(cfg, { Prefer: 'return=minimal' }),
          signal: AbortSignal.timeout(5000),
        }
      ).catch(() => undefined);
      deleted += chunk.length;
    }
    return { ok: true, deletedVotes: deleted };
  } catch (err) {
    return {
      ok: false,
      deletedVotes: deleted,
      error: err instanceof Error ? err.message : 'Unable to delete votes from Supabase.',
    };
  }
}

export async function checkPortalStoreSnapshotsReady(
  fetchImpl: typeof fetch = fetch,
  env?: NodeJS.ProcessEnv
): Promise<{ configured: boolean; ready: boolean; error?: string }> {
  const cfg = resolveSupabaseVoteDbConfig(env);
  if (!cfg) {
    return { configured: false, ready: false, error: 'Supabase not configured.' };
  }
  try {
    const resp = await fetchImpl(
      `${cfg.url}/rest/v1/portal_store_snapshots?select=store_key&limit=1`,
      {
        method: 'GET',
        headers: buildHeaders(cfg),
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!resp.ok) {
      return { configured: true, ready: false };
    }
    return { configured: true, ready: true };
  } catch (err) {
    return {
      configured: true,
      ready: false,
      error: err instanceof Error ? err.message : 'Unable to reach Supabase.',
    };
  }
}

export async function pushPortalStoreSnapshotToSupabase(
  storeKey: string,
  payload: unknown,
  fetchImpl: typeof fetch = fetch,
  env?: NodeJS.ProcessEnv
): Promise<{ ok: boolean; error?: string }> {
  const cfg = resolveSupabaseVoteDbConfig(env);
  if (!cfg) return { ok: false, error: 'Supabase not configured.' };
  if (!/^[a-z0-9_-]{2,64}$/.test(storeKey)) {
    return { ok: false, error: 'Invalid store key.' };
  }
  try {
    const { computePayloadDigest } = await import('./resilientStore.js');
    const serialized = JSON.stringify(payload ?? {});
    const sha256 = computePayloadDigest(serialized);
    const resp = await fetchImpl(
      `${cfg.url}/rest/v1/portal_store_snapshots?on_conflict=store_key`,
      {
        method: 'POST',
        headers: buildHeaders(cfg, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify([
          {
            store_key: storeKey,
            sha256,
            payload: payload ?? {},
            updated_at: new Date().toISOString(),
          },
        ]),
        signal: AbortSignal.timeout(5000),
      }
    );
    if (!resp.ok) {
      const text = await resp.text().catch(() => '');
      return { ok: false, error: sanitizeSupabaseError(resp.status, text) };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to mirror snapshot to Supabase.',
    };
  }
}
