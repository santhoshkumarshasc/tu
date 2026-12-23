import crypto from 'crypto';
import path from 'path';
import {
  getServerDataDir,
  readResilientJson,
  writeResilientJson,
} from './resilientStore.js';

export type PollVoterKind = 'google' | 'discord' | 'web';

export interface PollVoteActivityRecord {
  id: string;
  pollId: string;
  optionId: string;
  previousOptionId?: string;
  action: 'cast' | 'switched';
  voterKind: PollVoterKind;
  voterLabel: string;
  votedAt: string;
}

export interface PollTallyRecord {
  optionCounts: Record<string, number>;
  totalVotes: number;
  votesById: Record<string, string>;
  identityToVoteId: Record<string, string>;
  expiresAtMs: number;
  updatedAt: string;
}

interface EphemeralPollMemoryState {
  hmacSecret: string;
  sessions: Record<string, PollTallyRecord>;
  voteHistory: PollVoteActivityRecord[];
}

export interface VoterIdentityInput {
  rawClientIp?: string;
  userUid?: string;
  discordUserId?: string;
  voterKind?: PollVoterKind;
  voterLabel?: string;
}

export const DEFAULT_EPHEMERAL_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours max ephemeral session lifetime
const DURABLE_NO_EXPIRY_MS = 10 * 365 * 24 * 60 * 60 * 1000; // 10 years when poll has no closing deadline
const MAX_VOTES_PER_POLL = 50_000;
const MAX_VOTE_HISTORY = 150;
const SWEEP_INTERVAL_MS = 15_000;
const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_OPTION_ID_RE = /^[a-zA-Z0-9_-]{1,32}$/;

export function getPollVoteStorePath(customDir?: string): string {
  return path.join(customDir || getServerDataDir(), 'poll-votes.json');
}

export interface PollVoteStreamEvent {
  type: 'vote' | 'reset';
  event?: 'vote' | 'reset' | 'session_started' | 'session_ended';
  pollId: string;
  optionCounts: Record<string, number>;
  totalVotes: number;
  expiresAtMs?: number;
  updatedAt: string;
  voteEvent?: PollVoteActivityRecord;
}

declare global {
  var __tuEphemeralPollState: EphemeralPollMemoryState | undefined;
  var __tuPollVoteLoadedFromFile: string | undefined;
  var __tuPollVoteDirtyBlocked: boolean | undefined;
  var __tuPollVoteListeners: Set<(event: PollVoteStreamEvent) => void> | undefined;
  var __tuPollSweepTimer: ReturnType<typeof setInterval> | undefined;
}

function generateSecret(): string {
  return crypto.randomBytes(32).toString('hex');
}

function generateVoteId(): string {
  return `v_${crypto.randomBytes(12).toString('hex')}`;
}

function expandIpv6(address: string): string[] | null {
  const clean = address.split('%')[0]?.trim().toLowerCase() || '';
  if (!clean || !clean.includes(':')) return null;

  const dblParts = clean.split('::');
  if (dblParts.length > 2) return null;

  const parseGroups = (part: string): string[] | null => {
    if (!part) return [];
    const groups = part.split(':');
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    }
    return groups;
  };

  if (dblParts.length === 1) {
    const groups = parseGroups(clean);
    if (!groups || groups.length !== 8) return null;
    return groups.map((g) => g.padStart(4, '0'));
  }

  const left = parseGroups(dblParts[0] || '');
  const right = parseGroups(dblParts[1] || '');
  if (!left || !right || left.length + right.length >= 8) return null;
  const fillCount = 8 - left.length - right.length;
  return [...left, ...Array<string>(fillCount).fill('0000'), ...right].map((g) =>
    g.padStart(4, '0')
  );
}

/**
 * Normalizes IPv4/IPv6 addresses for ephemeral duplicate-vote prevention during an active poll.
 * Collapses IPv6 addresses to their /64 prefix to reduce trivial privacy-address rotation.
 */
export function normalizeClientIp(rawIp: string | undefined | null): string {
  const trimmed = (rawIp || '').trim().toLowerCase();
  if (!trimmed) return 'unknown';

  const unwrapped = trimmed.startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
  if (unwrapped === '::1' || unwrapped === '127.0.0.1') {
    return '127.0.0.1';
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(unwrapped)) {
    return unwrapped;
  }
  if (unwrapped.includes(':')) {
    const groups = expandIpv6(unwrapped);
    if (groups) {
      return `${groups.slice(0, 4).join(':')}::/64`;
    }
  }
  return unwrapped.slice(0, 64);
}

function recomputeCounts(
  votesById: Record<string, string>,
  validOptionIds?: string[]
): { optionCounts: Record<string, number>; totalVotes: number } {
  const validSet = validOptionIds && validOptionIds.length > 0 ? new Set(validOptionIds) : null;
  const optionCounts: Record<string, number> = {};
  if (validSet) {
    for (const id of validSet) {
      if (VALID_OPTION_ID_RE.test(id)) optionCounts[id] = 0;
    }
  }

  let totalVotes = 0;
  for (const optId of Object.values(votesById)) {
    if (!VALID_OPTION_ID_RE.test(optId)) continue;
    if (validSet && !validSet.has(optId)) continue;
    optionCounts[optId] = (optionCounts[optId] ?? 0) + 1;
    totalVotes += 1;
  }

  return { optionCounts, totalVotes };
}

function resolveSessionExpiryMs(
  closesAtMs: number | null | undefined,
  nowMs: number,
  defaultTtlMs: number
): number {
  const maxExpiry = nowMs + defaultTtlMs;
  if (typeof closesAtMs === 'number' && Number.isFinite(closesAtMs)) {
    return Math.min(closesAtMs, maxExpiry);
  }
  return maxExpiry;
}

function resolveEffectiveSecret(
  state: EphemeralPollMemoryState,
  env: NodeJS.ProcessEnv = process.env,
  secretOverride?: string
): string {
  const override = (secretOverride || '').trim();
  if (override.length >= 16) return override;
  const pollSecret = (env.POLL_IP_SECRET || '').trim();
  if (pollSecret.length >= 16) return pollSecret;
  return state.hmacSecret;
}

function hashIdentityKey(
  secret: string,
  pollId: string,
  kind: 'ip' | 'uid' | 'dc',
  rawValue: string
): string {
  const digest = crypto
    .createHmac('sha256', secret)
    .update(`tu-ephemeral-vote-v3:${pollId}:${kind}:${rawValue}`, 'utf8')
    .digest('hex');
  return `${kind}:${digest}`;
}

function buildIdentityKeys(
  secret: string,
  pollId: string,
  identity: VoterIdentityInput
): string[] {
  const keys: string[] = [];

  const userUid = (identity.userUid || '').trim();
  if (userUid && /^[a-zA-Z0-9_:-]{6,128}$/.test(userUid)) {
    keys.push(hashIdentityKey(secret, pollId, 'uid', userUid));
  }

  const discordUserId = (identity.discordUserId || '').trim();
  if (discordUserId && /^\d{15,24}$/.test(discordUserId)) {
    keys.push(hashIdentityKey(secret, pollId, 'dc', discordUserId));
  }

  const normalizedIp = normalizeClientIp(identity.rawClientIp);
  if (normalizedIp && normalizedIp !== 'unknown') {
    keys.push(hashIdentityKey(secret, pollId, 'ip', normalizedIp));
  }

  return Array.from(new Set(keys));
}

export interface PublicPollTally {
  optionCounts: Record<string, number>;
  totalVotes: number;
}

export type CastIpVoteResult =
  | {
      ok: true;
      changed: boolean;
      pollId: string;
      myVoteOptionId: string;
      optionCounts: Record<string, number>;
      totalVotes: number;
      updatedAt: string;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export type AdminAdjustVoteResult =
  | {
      ok: true;
      pollId: string;
      optionId: string;
      appliedDelta: number;
      optionCounts: Record<string, number>;
      totalVotes: number;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export function createPollVoteStore(options?: {
  secretOverride?: string;
  sessionTtlMs?: number;
  nowFn?: () => number;
  filePath?: string;
  persistToDisk?: boolean;
}) {
  const isDefaultSingleton =
    !options?.secretOverride &&
    !options?.nowFn &&
    options?.sessionTtlMs === undefined &&
    options?.filePath === undefined &&
    options?.persistToDisk === undefined;
  const persistToDisk = options?.persistToDisk ?? (isDefaultSingleton || Boolean(options?.filePath));
  const resolvedFilePath = persistToDisk ? options?.filePath || getPollVoteStorePath() : '';
  const hasExplicitSessionTtl = typeof options?.sessionTtlMs === 'number' && options.sessionTtlMs > 0;
  const sessionTtlMs = hasExplicitSessionTtl
    ? (options!.sessionTtlMs as number)
    : DEFAULT_EPHEMERAL_SESSION_TTL_MS;
  const nowFn = options?.nowFn || (() => Date.now());
  const shouldBroadcast = isDefaultSingleton;

  let instanceState: EphemeralPollMemoryState | null = null;
  let instanceDirtyBlocked = false;

  const parseDiskState = (raw: unknown): EphemeralPollMemoryState | null => {
    if (!raw || typeof raw !== 'object') return null;
    const data = raw as Partial<EphemeralPollMemoryState>;
    const hmacSecret =
      typeof data.hmacSecret === 'string' && data.hmacSecret.length >= 16
        ? data.hmacSecret
        : generateSecret();
    const sessions: Record<string, PollTallyRecord> = {};
    if (data.sessions && typeof data.sessions === 'object') {
      for (const [pollId, rec] of Object.entries(data.sessions)) {
        if (!VALID_ID_RE.test(pollId) || !rec || typeof rec !== 'object') continue;
        const votesById: Record<string, string> = {};
        if (rec.votesById && typeof rec.votesById === 'object') {
          for (const [vId, optId] of Object.entries(rec.votesById)) {
            if (typeof optId === 'string' && VALID_OPTION_ID_RE.test(optId)) {
              votesById[vId] = optId;
            }
          }
        }
        const identityToVoteId: Record<string, string> = {};
        if (rec.identityToVoteId && typeof rec.identityToVoteId === 'object') {
          for (const [k, vId] of Object.entries(rec.identityToVoteId)) {
            if (typeof vId === 'string' && votesById[vId]) {
              identityToVoteId[k] = vId;
            }
          }
        }
        const derived = recomputeCounts(votesById);
        const expiresAtMs =
          typeof rec.expiresAtMs === 'number' && Number.isFinite(rec.expiresAtMs)
            ? rec.expiresAtMs
            : nowFn() + DURABLE_NO_EXPIRY_MS;
        sessions[pollId] = {
          optionCounts: derived.optionCounts,
          totalVotes: derived.totalVotes,
          votesById,
          identityToVoteId,
          expiresAtMs,
          updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date(nowFn()).toISOString(),
        };
      }
    }
    const voteHistory: PollVoteActivityRecord[] = [];
    if (Array.isArray(data.voteHistory)) {
      for (const item of data.voteHistory.slice(0, MAX_VOTE_HISTORY)) {
        if (!item || typeof item !== 'object') continue;
        const r = item as Partial<PollVoteActivityRecord>;
        if (
          typeof r.id !== 'string' ||
          typeof r.pollId !== 'string' ||
          !VALID_ID_RE.test(r.pollId) ||
          typeof r.optionId !== 'string' ||
          !VALID_OPTION_ID_RE.test(r.optionId) ||
          typeof r.votedAt !== 'string'
        ) {
          continue;
        }
        voteHistory.push({
          id: r.id.slice(0, 64),
          pollId: r.pollId,
          optionId: r.optionId,
          ...(typeof r.previousOptionId === 'string' && VALID_OPTION_ID_RE.test(r.previousOptionId)
            ? { previousOptionId: r.previousOptionId }
            : {}),
          action: r.action === 'switched' ? 'switched' : 'cast',
          voterKind: r.voterKind === 'google' || r.voterKind === 'discord' ? r.voterKind : 'web',
          voterLabel:
            typeof r.voterLabel === 'string' && r.voterLabel.trim()
              ? r.voterLabel.trim().slice(0, 64)
              : 'Web Voter',
          votedAt: r.votedAt,
        });
      }
    }
    return { hmacSecret, sessions, voteHistory };
  };

  const getState = (): EphemeralPollMemoryState => {
    if (isDefaultSingleton) {
      if (
        !globalThis.__tuEphemeralPollState ||
        globalThis.__tuPollVoteLoadedFromFile !== resolvedFilePath
      ) {
        if (persistToDisk && resolvedFilePath) {
          const readRes = readResilientJson<EphemeralPollMemoryState>(resolvedFilePath);
          if (readRes.ok && readRes.data) {
            globalThis.__tuEphemeralPollState = parseDiskState(readRes.data) || {
              hmacSecret: generateSecret(),
              sessions: {},
              voteHistory: [],
            };
            globalThis.__tuPollVoteDirtyBlocked = false;
          } else if (!readRes.integrityOk) {
            globalThis.__tuEphemeralPollState = {
              hmacSecret: generateSecret(),
              sessions: {},
              voteHistory: [],
            };
            globalThis.__tuPollVoteDirtyBlocked = true;
          } else {
            globalThis.__tuEphemeralPollState = {
              hmacSecret: generateSecret(),
              sessions: {},
              voteHistory: [],
            };
            globalThis.__tuPollVoteDirtyBlocked = false;
          }
        } else {
          globalThis.__tuEphemeralPollState = {
            hmacSecret: generateSecret(),
            sessions: {},
            voteHistory: [],
          };
          globalThis.__tuPollVoteDirtyBlocked = false;
        }
        globalThis.__tuPollVoteLoadedFromFile = resolvedFilePath;
      }
      return globalThis.__tuEphemeralPollState;
    }

    if (!instanceState) {
      if (persistToDisk && resolvedFilePath) {
        const readRes = readResilientJson<EphemeralPollMemoryState>(resolvedFilePath);
        if (readRes.ok && readRes.data) {
          instanceState = parseDiskState(readRes.data) || {
            hmacSecret: generateSecret(),
            sessions: {},
            voteHistory: [],
          };
          instanceDirtyBlocked = false;
        } else if (!readRes.integrityOk) {
          instanceState = { hmacSecret: generateSecret(), sessions: {}, voteHistory: [] };
          instanceDirtyBlocked = true;
        } else {
          instanceState = { hmacSecret: generateSecret(), sessions: {}, voteHistory: [] };
          instanceDirtyBlocked = false;
        }
      } else {
        instanceState = {
          hmacSecret: generateSecret(),
          sessions: {},
          voteHistory: [],
        };
      }
    }
    return instanceState;
  };

  const persistState = (state: EphemeralPollMemoryState): void => {
    if (!persistToDisk || !resolvedFilePath) return;
    if (isDefaultSingleton ? globalThis.__tuPollVoteDirtyBlocked : instanceDirtyBlocked) return;
    writeResilientJson(resolvedFilePath, state);
  };

  const effectiveDefaultTtlMs = persistToDisk && !hasExplicitSessionTtl
    ? DURABLE_NO_EXPIRY_MS
    : sessionTtlMs;

  const broadcastEvent = (event: PollVoteStreamEvent): void => {
    if (!shouldBroadcast) return;
    emitPollVoteStreamEvent(event);
  };

  const destroySession = (
    pollId: string,
    eventKind: 'reset' | 'session_ended' = 'reset'
  ): boolean => {
    const state = getState();
    const existed = Boolean(state.sessions[pollId]);
    const prevHistoryLen = state.voteHistory.length;
    state.voteHistory = state.voteHistory.filter((item) => item.pollId !== pollId);
    if (existed || state.voteHistory.length !== prevHistoryLen) {
      delete state.sessions[pollId];
      persistState(state);
    }
    const updatedAt = new Date(nowFn()).toISOString();
    broadcastEvent({
      type: 'reset',
      event: eventKind,
      pollId,
      optionCounts: {},
      totalVotes: 0,
      updatedAt,
    });
    return existed;
  };

  /**
   * Purges expired sessions ONLY in non-persistent ephemeral test mode.
   * Persistent disk mode keeps saved vote tallies intact on close/expiry until an admin explicitly resets or deletes.
   */
  const sweepExpiredPollSessions = (): string[] => {
    if (persistToDisk && !hasExplicitSessionTtl) {
      return [];
    }
    const state = getState();
    const now = nowFn();
    const expiredIds: string[] = [];
    for (const [pollId, rec] of Object.entries(state.sessions)) {
      if (!rec || rec.expiresAtMs <= now) {
        expiredIds.push(pollId);
      }
    }
    for (const pollId of expiredIds) {
      destroySession(pollId, 'session_ended');
    }
    return expiredIds;
  };

  const startPollSession = (
    pollId: string,
    params?: { closesAtMs?: number | null; reset?: boolean }
  ): PublicPollTally | null => {
    if (!VALID_ID_RE.test(pollId)) return null;
    sweepExpiredPollSessions();

    const now = nowFn();
    const state = getState();
    if (
      typeof params?.closesAtMs === 'number' &&
      Number.isFinite(params.closesAtMs) &&
      params.closesAtMs <= now
    ) {
      if (params?.reset) {
        destroySession(pollId, 'reset');
        return null;
      }
      // Preserve existing saved votes for closed/expired polls
      const existing = state.sessions[pollId];
      return existing
        ? { optionCounts: { ...existing.optionCounts }, totalVotes: existing.totalVotes }
        : null;
    }

    const expiresAtMs = resolveSessionExpiryMs(params?.closesAtMs, now, effectiveDefaultTtlMs);
    const updatedAt = new Date(now).toISOString();

    if (params?.reset || !state.sessions[pollId]) {
      state.sessions[pollId] = {
        optionCounts: {},
        totalVotes: 0,
        votesById: {},
        identityToVoteId: {},
        expiresAtMs,
        updatedAt,
      };
      if (params?.reset) {
        state.voteHistory = state.voteHistory.filter((item) => item.pollId !== pollId);
      }
      persistState(state);
      broadcastEvent({
        type: 'reset',
        event: 'session_started',
        pollId,
        optionCounts: {},
        totalVotes: 0,
        expiresAtMs,
        updatedAt,
      });
    } else {
      state.sessions[pollId].expiresAtMs = expiresAtMs;
      state.sessions[pollId].updatedAt = updatedAt;
      persistState(state);
    }

    const rec = state.sessions[pollId];
    return {
      optionCounts: { ...rec.optionCounts },
      totalVotes: rec.totalVotes,
    };
  };

  const endPollSession = (pollId: string): boolean => {
    if (!VALID_ID_RE.test(pollId)) return false;
    if (persistToDisk && !hasExplicitSessionTtl) {
      const state = getState();
      const existing = state.sessions[pollId];
      if (!existing) return false;
      existing.updatedAt = new Date(nowFn()).toISOString();
      persistState(state);
      return true;
    }
    return destroySession(pollId, 'session_ended');
  };

  const getRecentPollVotesSnapshot = (
    pollId?: string,
    limit = 60
  ): PollVoteActivityRecord[] => {
    const state = getState();
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limit || 60)));
    const filtered = pollId
      ? state.voteHistory.filter((item) => item.pollId === pollId)
      : state.voteHistory;
    return filtered.slice(0, safeLimit).map((item) => ({ ...item }));
  };

  const getPublicPollStateForVoter = (
    identity: VoterIdentityInput
  ): {
    tallies: Record<string, PublicPollTally>;
    myVotes: Record<string, string>;
    recentVotes: PollVoteActivityRecord[];
  } => {
    sweepExpiredPollSessions();
    const state = getState();
    const secret = resolveEffectiveSecret(state, process.env, options?.secretOverride);

    const tallies: Record<string, PublicPollTally> = {};
    const myVotes: Record<string, string> = {};

    for (const [pollId, rec] of Object.entries(state.sessions)) {
      const derived = recomputeCounts(rec.votesById);
      tallies[pollId] = {
        optionCounts: derived.optionCounts,
        totalVotes: derived.totalVotes,
      };
      const keys = buildIdentityKeys(secret, pollId, identity);
      for (const key of keys) {
        const voteId = rec.identityToVoteId[key];
        if (voteId && rec.votesById[voteId]) {
          myVotes[pollId] = rec.votesById[voteId];
          break;
        }
      }
    }

    return {
      tallies,
      myVotes,
      recentVotes: state.voteHistory.slice(0, 40).map((item) => ({ ...item })),
    };
  };

  const getAllTalliesSnapshot = (): Record<string, PublicPollTally> => {
    sweepExpiredPollSessions();
    const state = getState();
    const tallies: Record<string, PublicPollTally> = {};
    for (const [pollId, rec] of Object.entries(state.sessions)) {
      const derived = recomputeCounts(rec.votesById);
      tallies[pollId] = {
        optionCounts: derived.optionCounts,
        totalVotes: derived.totalVotes,
      };
    }
    return tallies;
  };

  const castPollVote = (params: {
    pollId: string;
    optionId: string;
    identity: VoterIdentityInput;
    validOptionIds: string[];
    allowChangeVote: boolean;
    closesAtMs?: number | null;
    status?: string;
  }): CastIpVoteResult => {
    const {
      pollId,
      optionId,
      identity,
      validOptionIds,
      allowChangeVote,
      closesAtMs,
      status,
    } = params;

    if (!VALID_ID_RE.test(pollId) || !VALID_OPTION_ID_RE.test(optionId)) {
      return { ok: false, status: 400, error: 'Invalid poll or option identifier.' };
    }

    sweepExpiredPollSessions();
    const now = nowFn();

    if (status && status !== 'active') {
      if (!persistToDisk || hasExplicitSessionTtl) {
        destroySession(pollId, 'session_ended');
      }
      return { ok: false, status: 400, error: 'Voting on this poll has closed.' };
    }
    if (typeof closesAtMs === 'number' && Number.isFinite(closesAtMs) && closesAtMs <= now) {
      if (!persistToDisk || hasExplicitSessionTtl) {
        destroySession(pollId, 'session_ended');
      }
      return { ok: false, status: 400, error: 'This poll has reached its closing time.' };
    }
    if (!validOptionIds.includes(optionId)) {
      return { ok: false, status: 400, error: 'Selected poll option is no longer valid.' };
    }

    const state = getState();
    const secret = resolveEffectiveSecret(state, process.env, options?.secretOverride);
    const identityKeys = buildIdentityKeys(secret, pollId, identity);
    const expiresAtMs = resolveSessionExpiryMs(closesAtMs, now, effectiveDefaultTtlMs);

    let record = state.sessions[pollId];
    if (!record) {
      record = {
        optionCounts: {},
        totalVotes: 0,
        votesById: {},
        identityToVoteId: {},
        expiresAtMs,
        updatedAt: new Date(now).toISOString(),
      };
      state.sessions[pollId] = record;
    } else {
      record.expiresAtMs = expiresAtMs;
    }

    // Check every identity key to prevent duplicate votes during the poll
    const matchedVoteIds: string[] = [];
    for (const key of identityKeys) {
      const existingVoteId = record.identityToVoteId[key];
      if (existingVoteId && record.votesById[existingVoteId] && !matchedVoteIds.includes(existingVoteId)) {
        matchedVoteIds.push(existingVoteId);
      }
    }

    let changed = false;
    let previousOptionId: string | undefined;
    if (matchedVoteIds.length > 0) {
      const canonicalVoteId = matchedVoteIds[0];
      const existingOptionId = record.votesById[canonicalVoteId];

      for (const key of identityKeys) {
        record.identityToVoteId[key] = canonicalVoteId;
      }

      if (existingOptionId === optionId) {
        return {
          ok: false,
          status: 409,
          error: 'Duplicate vote blocked — you have already voted for this option in this active poll.',
        };
      }

      const existingStillValid = validOptionIds.includes(existingOptionId);
      if (!allowChangeVote && existingStillValid) {
        return {
          ok: false,
          status: 409,
          error: 'Duplicate vote blocked — only 1 vote per voter is allowed during an active poll.',
        };
      }

      previousOptionId = existingOptionId;
      record.votesById[canonicalVoteId] = optionId;
      changed = true;
    } else {
      if (Object.keys(record.votesById).length >= MAX_VOTES_PER_POLL) {
        return { ok: false, status: 429, error: 'This poll session has reached its maximum capacity.' };
      }
      const newVoteId = generateVoteId();
      record.votesById[newVoteId] = optionId;
      for (const key of identityKeys) {
        record.identityToVoteId[key] = newVoteId;
      }
    }

    const derived = recomputeCounts(record.votesById, validOptionIds);
    record.optionCounts = derived.optionCounts;
    record.totalVotes = derived.totalVotes;
    const updatedAt = new Date(now).toISOString();
    record.updatedAt = updatedAt;

    const safeLabel = (identity.voterLabel || '').trim().slice(0, 64) || 'Web Voter';
    const voteEvent: PollVoteActivityRecord = {
      id: `va_${crypto.randomBytes(6).toString('hex')}`,
      pollId,
      optionId,
      ...(previousOptionId ? { previousOptionId } : {}),
      action: changed ? 'switched' : 'cast',
      voterKind:
        identity.voterKind === 'google' || identity.voterKind === 'discord'
          ? identity.voterKind
          : 'web',
      voterLabel: safeLabel,
      votedAt: updatedAt,
    };
    state.voteHistory.unshift(voteEvent);
    if (state.voteHistory.length > MAX_VOTE_HISTORY) {
      state.voteHistory.length = MAX_VOTE_HISTORY;
    }

    persistState(state);

    broadcastEvent({
      type: 'vote',
      event: 'vote',
      pollId,
      optionCounts: { ...record.optionCounts },
      totalVotes: record.totalVotes,
      expiresAtMs: record.expiresAtMs,
      updatedAt,
      voteEvent,
    });

    return {
      ok: true,
      changed,
      pollId,
      myVoteOptionId: optionId,
      optionCounts: { ...record.optionCounts },
      totalVotes: record.totalVotes,
      updatedAt,
    };
  };

  const resetPollVotesInStore = (pollId: string): void => {
    if (!VALID_ID_RE.test(pollId)) return;
    destroySession(pollId, 'reset');
  };

  const adjustPollOptionVotes = (params: {
    pollId: string;
    optionId: string;
    delta: number;
    validOptionIds?: string[];
    closesAtMs?: number | null;
  }): AdminAdjustVoteResult => {
    const { pollId, optionId, delta, validOptionIds, closesAtMs } = params;
    if (!VALID_ID_RE.test(pollId) || !VALID_OPTION_ID_RE.test(optionId)) {
      return { ok: false, status: 400, error: 'Invalid poll or option identifier.' };
    }
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1000) {
      return {
        ok: false,
        status: 400,
        error: 'Vote adjustment must be a non-zero integer between -1000 and +1000.',
      };
    }

    sweepExpiredPollSessions();
    const now = nowFn();
    const expiresAtMs =
      persistToDisk && !hasExplicitSessionTtl
        ? now + DURABLE_NO_EXPIRY_MS
        : resolveSessionExpiryMs(closesAtMs, now, effectiveDefaultTtlMs);
    if (expiresAtMs <= now) {
      return { ok: false, status: 400, error: 'This poll session has ended.' };
    }

    const cleanValidIds =
      Array.isArray(validOptionIds) && validOptionIds.length > 0
        ? validOptionIds.filter((id) => VALID_OPTION_ID_RE.test(id))
        : undefined;
    if (cleanValidIds && !cleanValidIds.includes(optionId)) {
      return { ok: false, status: 400, error: 'Selected poll option is not valid.' };
    }

    const state = getState();
    let record = state.sessions[pollId];
    if (!record) {
      if (delta < 0) {
        return {
          ok: true,
          pollId,
          optionId,
          appliedDelta: 0,
          optionCounts: Object.fromEntries((cleanValidIds || [optionId]).map((id) => [id, 0])),
          totalVotes: 0,
        };
      }
      record = {
        optionCounts: Object.fromEntries((cleanValidIds || [optionId]).map((id) => [id, 0])),
        totalVotes: 0,
        votesById: {},
        identityToVoteId: {},
        expiresAtMs,
        updatedAt: new Date(now).toISOString(),
      };
      state.sessions[pollId] = record;
    }

    const updatedAt = new Date(now).toISOString();
    let appliedDelta = 0;

    if (delta > 0) {
      const availableCapacity = Math.max(0, MAX_VOTES_PER_POLL - Object.keys(record.votesById).length);
      if (availableCapacity === 0) {
        return { ok: false, status: 429, error: 'This poll session has reached its maximum capacity.' };
      }
      const addCount = Math.min(delta, availableCapacity);
      for (let i = 0; i < addCount; i += 1) {
        const voteId = `v_adm_${crypto.randomBytes(9).toString('hex')}`;
        record.votesById[voteId] = optionId;
      }
      appliedDelta = addCount;
    } else {
      const removeTarget = Math.abs(delta);
      const matchingIds = Object.entries(record.votesById)
        .filter(([, opt]) => opt === optionId)
        .map(([voteId]) => voteId)
        .sort((a, b) => (a.startsWith('v_adm_') ? 0 : 1) - (b.startsWith('v_adm_') ? 0 : 1));

      const toRemove = matchingIds.slice(0, removeTarget);
      if (toRemove.length > 0) {
        const removeSet = new Set(toRemove);
        for (const voteId of toRemove) {
          delete record.votesById[voteId];
        }
        for (const [identityKey, mappedVoteId] of Object.entries(record.identityToVoteId)) {
          if (removeSet.has(mappedVoteId)) {
            delete record.identityToVoteId[identityKey];
          }
        }
      }
      appliedDelta = -toRemove.length;
    }

    const derived = recomputeCounts(record.votesById, cleanValidIds);
    record.optionCounts = derived.optionCounts;
    record.totalVotes = derived.totalVotes;
    record.updatedAt = updatedAt;

    if (appliedDelta !== 0) {
      persistState(state);
      broadcastEvent({
        type: 'vote',
        event: 'vote',
        pollId,
        optionCounts: { ...record.optionCounts },
        totalVotes: record.totalVotes,
        expiresAtMs: record.expiresAtMs,
        updatedAt,
      });
    }

    return {
      ok: true,
      pollId,
      optionId,
      appliedDelta,
      optionCounts: { ...record.optionCounts },
      totalVotes: record.totalVotes,
    };
  };

  return {
    getPublicPollStateForVoter,
    getAllTalliesSnapshot,
    getRecentPollVotesSnapshot,
    castPollVote,
    resetPollVotesInStore,
    startPollSession,
    endPollSession,
    sweepExpiredPollSessions,
    adjustPollOptionVotes,
  };
}

function getPollVoteListeners(): Set<(event: PollVoteStreamEvent) => void> {
  if (!globalThis.__tuPollVoteListeners) {
    globalThis.__tuPollVoteListeners = new Set();
  }
  return globalThis.__tuPollVoteListeners;
}

export function subscribeToPollVoteUpdates(
  listener: (event: PollVoteStreamEvent) => void
): () => void {
  const listeners = getPollVoteListeners();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emitPollVoteStreamEvent(event: PollVoteStreamEvent): void {
  const listeners = getPollVoteListeners();
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Isolate individual listener errors
    }
  }
}

const defaultStore = createPollVoteStore();

// Periodic background sweeper ensures expired temporary vote data is destroyed promptly
if (!globalThis.__tuPollSweepTimer) {
  const timer = setInterval(() => {
    defaultStore.sweepExpiredPollSessions();
  }, SWEEP_INTERVAL_MS);
  timer.unref?.();
  globalThis.__tuPollSweepTimer = timer;
}

export function getPublicPollStateForVoter(identity: VoterIdentityInput) {
  return defaultStore.getPublicPollStateForVoter(identity);
}

export function getAllPollTalliesSnapshot(): Record<string, PublicPollTally> {
  return defaultStore.getAllTalliesSnapshot();
}

export function getRecentPollVotesSnapshot(
  pollId?: string,
  limit = 60
): PollVoteActivityRecord[] {
  return defaultStore.getRecentPollVotesSnapshot(pollId, limit);
}

export function castPollVote(params: {
  pollId: string;
  optionId: string;
  identity: VoterIdentityInput;
  validOptionIds: string[];
  allowChangeVote: boolean;
  closesAtMs?: number | null;
  status?: string;
}): CastIpVoteResult {
  return defaultStore.castPollVote(params);
}

export function resetPollVotesInStore(pollId: string): void {
  defaultStore.resetPollVotesInStore(pollId);
}

export function startPollSession(
  pollId: string,
  params?: { closesAtMs?: number | null; reset?: boolean }
): PublicPollTally | null {
  return defaultStore.startPollSession(pollId, params);
}

export function endPollSession(pollId: string): boolean {
  return defaultStore.endPollSession(pollId);
}

export function sweepExpiredPollSessions(): string[] {
  return defaultStore.sweepExpiredPollSessions();
}

export function adjustPollOptionVotes(params: {
  pollId: string;
  optionId: string;
  delta: number;
  validOptionIds?: string[];
  closesAtMs?: number | null;
}): AdminAdjustVoteResult {
  return defaultStore.adjustPollOptionVotes(params);
}
