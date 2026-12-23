import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { readResilientJson, writeResilientJson } from './resilientStore.js';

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
  votesByIpHash: Record<string, string>;
  updatedAt: string;
}

interface PollVoteStoreData {
  ipHashSecret: string;
  polls: Record<string, PollTallyRecord>;
  voteHistory: PollVoteActivityRecord[];
}

export interface VoterIdentityInput {
  rawClientIp?: string;
  voterToken?: string;
  userUid?: string;
  discordUserId?: string;
  voterKind?: PollVoterKind;
  voterLabel?: string;
}

const DATA_DIR = process.env.VERCEL
  ? path.resolve('/tmp', '.data')
  : path.resolve(process.cwd(), '.data');
const DEFAULT_STORE_FILE = path.join(DATA_DIR, 'poll-votes.json');
const MAX_VOTES_PER_POLL = 50_000;
const MAX_ALIASES_PER_POLL = 200_000;
const MAX_VOTE_HISTORY = 5000;
const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_OPTION_ID_RE = /^[a-zA-Z0-9_-]{1,32}$/;
const VALID_HEX64_RE = /^[a-f0-9]{64}$/;
const VALID_IDENTITY_KEY_RE = /^(ip|ck|uid|dc):[a-f0-9]{64}$/;
const VALID_VOTE_ID_RE = /^v_[a-zA-Z0-9_-]{6,64}$/;

export interface PollVoteStreamEvent {
  type: 'vote' | 'reset';
  pollId: string;
  optionCounts: Record<string, number>;
  totalVotes: number;
  updatedAt: string;
  voteEvent?: PollVoteActivityRecord;
}

declare global {
  var __tuPollVoteStore: PollVoteStoreData | undefined;
  var __tuPollVoteStoreMtimeMs: number | undefined;
  var __tuPollVoteListeners: Set<(event: PollVoteStreamEvent) => void> | undefined;
}

function generateSecret(): string {
  return crypto.randomBytes(32).toString('hex');
}

function generateVoteId(): string {
  return `v_${crypto.randomBytes(12).toString('hex')}`;
}

function generateActivityId(): string {
  return `ve_${crypto.randomBytes(10).toString('hex')}`;
}

function sanitizeVoterKind(kind: unknown, identity?: VoterIdentityInput): PollVoterKind {
  if (kind === 'google' || kind === 'discord' || kind === 'web') {
    return kind;
  }
  if (identity?.discordUserId && /^\d{15,24}$/.test(identity.discordUserId.trim())) {
    return 'discord';
  }
  if (identity?.userUid && identity.userUid.trim().length >= 6) {
    return 'google';
  }
  return 'web';
}

function sanitizeVoterLabel(rawLabel: unknown, voterKind: PollVoterKind): string {
  if (typeof rawLabel === 'string') {
    const cleaned = rawLabel.replace(/[\r\n\t<>]/g, ' ').trim().slice(0, 40);
    if (cleaned) return cleaned;
  }
  if (voterKind === 'google') return 'Google Account';
  if (voterKind === 'discord') return 'Discord Member';
  return 'Community Voter';
}

function expandIpv6(address: string): string[] | null {
  const clean = address.split('%')[0]?.trim().toLowerCase() || '';
  if (!clean || !clean.includes(':')) return null;

  // Reject more than one '::'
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

  if (dblParts.length === 2) {
    const left = parseGroups(dblParts[0] || '');
    const right = parseGroups(dblParts[1] || '');
    if (!left || !right) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    return [...left, ...Array<string>(missing).fill('0'), ...right].map((g) => g.padStart(4, '0'));
  }

  const full = parseGroups(clean);
  if (!full || full.length !== 8) return null;
  return full.map((g) => g.padStart(4, '0'));
}

/**
 * Normalizes client IPs to block IPv4-mapped IPv6 bypasses and IPv6 privacy address rotation (/64).
 */
export function normalizeClientIp(rawIp: string | undefined): string {
  const trimmed = (rawIp || '').trim().toLowerCase();
  if (!trimmed) return 'unknown';

  const firstHop = trimmed.split(',')[0]?.trim() || trimmed;
  const withoutBrackets = firstHop.startsWith('[') && firstHop.includes(']')
    ? firstHop.slice(1, firstHop.indexOf(']'))
    : firstHop;

  const withoutPort =
    withoutBrackets.includes('.') &&
    withoutBrackets.includes(':') &&
    !withoutBrackets.startsWith('::ffff:')
      ? withoutBrackets.split(':')[0] || withoutBrackets
      : withoutBrackets;

  const unwrapped = withoutPort.replace(/^::ffff:/, '');
  if (unwrapped === '::1') return '127.0.0.1';

  // Collapse IPv6 addresses to their /64 prefix so privacy-extension rotations map to the same key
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
  const optionCounts: Record<string, number> = {};
  const validSet = validOptionIds && validOptionIds.length > 0 ? new Set(validOptionIds) : null;

  if (validOptionIds) {
    for (const id of validOptionIds) {
      optionCounts[id] = 0;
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

function loadStoreFromFile(storeFile: string): { data: PollVoteStoreData; readOk: boolean } {
  const fallback: PollVoteStoreData = {
    ipHashSecret: generateSecret(),
    polls: {},
    voteHistory: [],
  };

  try {
    const readRes = readResilientJson<Partial<PollVoteStoreData>>(storeFile);
    if (!readRes.ok || !readRes.data) {
      const hasAnyDiskFile = fs.existsSync(storeFile) || fs.existsSync(`${storeFile}.bak`);
      if (!hasAnyDiskFile) {
        writeResilientJson(storeFile, fallback);
        return { data: fallback, readOk: true };
      }
      // Never overwrite an existing primary or backup file with an empty store
      return { data: fallback, readOk: false };
    }
    const parsed = readRes.data;
    const ipHashSecret =
      typeof parsed.ipHashSecret === 'string' && parsed.ipHashSecret.trim().length >= 32
        ? parsed.ipHashSecret.trim()
        : generateSecret();

    const polls: Record<string, PollTallyRecord> = {};
    if (parsed.polls && typeof parsed.polls === 'object') {
      for (const [pollId, rawRec] of Object.entries(parsed.polls)) {
        if (!VALID_ID_RE.test(pollId) || !rawRec || typeof rawRec !== 'object') continue;

        const votesById: Record<string, string> = {};
        const identityToVoteId: Record<string, string> = {};
        const votesByIpHash: Record<string, string> = {};

        // Load canonical v2 vote map if present
        const rawVotesById = (rawRec as Partial<PollTallyRecord>).votesById;
        if (rawVotesById && typeof rawVotesById === 'object') {
          let vCount = 0;
          for (const [voteId, optId] of Object.entries(rawVotesById)) {
            if (vCount >= MAX_VOTES_PER_POLL) break;
            if (!VALID_VOTE_ID_RE.test(voteId) || typeof optId !== 'string' || !VALID_OPTION_ID_RE.test(optId)) {
              continue;
            }
            votesById[voteId] = optId;
            vCount += 1;
          }
        }

        const rawAliases = (rawRec as Partial<PollTallyRecord>).identityToVoteId;
        if (rawAliases && typeof rawAliases === 'object') {
          let aCount = 0;
          for (const [identityKey, voteId] of Object.entries(rawAliases)) {
            if (aCount >= MAX_ALIASES_PER_POLL) break;
            if (
              !VALID_IDENTITY_KEY_RE.test(identityKey) ||
              typeof voteId !== 'string' ||
              !votesById[voteId]
            ) {
              continue;
            }
            identityToVoteId[identityKey] = voteId;
            if (identityKey.startsWith('ip:')) {
              votesByIpHash[identityKey.slice(3)] = votesById[voteId];
            }
            aCount += 1;
          }
        }

        // Migrate any legacy votesByIpHash entries not yet mapped into canonical votesById
        if (rawRec.votesByIpHash && typeof rawRec.votesByIpHash === 'object') {
          for (const [ipHash, optId] of Object.entries(rawRec.votesByIpHash)) {
            if (Object.keys(votesById).length >= MAX_VOTES_PER_POLL) break;
            if (!VALID_HEX64_RE.test(ipHash) || typeof optId !== 'string' || !VALID_OPTION_ID_RE.test(optId)) {
              continue;
            }
            const aliasKey = `ip:${ipHash}`;
            if (!identityToVoteId[aliasKey]) {
              const voteId = `v_leg_${ipHash.slice(0, 24)}`;
              if (!votesById[voteId]) {
                votesById[voteId] = optId;
              }
              identityToVoteId[aliasKey] = voteId;
              votesByIpHash[ipHash] = votesById[voteId];
            }
          }
        }

        // Recompute tallies strictly from canonical unique votesById (prevents drift/duplication)
        const { optionCounts, totalVotes } = recomputeCounts(votesById);

        polls[pollId] = {
          optionCounts,
          totalVotes,
          votesById,
          identityToVoteId,
          votesByIpHash,
          updatedAt:
            typeof rawRec.updatedAt === 'string' && rawRec.updatedAt
              ? rawRec.updatedAt
              : new Date().toISOString(),
        };
      }
    }

    const voteHistory: PollVoteActivityRecord[] = [];
    if (Array.isArray(parsed.voteHistory)) {
      for (const rawItem of parsed.voteHistory) {
        if (voteHistory.length >= MAX_VOTE_HISTORY) break;
        if (!rawItem || typeof rawItem !== 'object') continue;
        const item = rawItem as Partial<PollVoteActivityRecord>;
        if (
          typeof item.id !== 'string' ||
          typeof item.pollId !== 'string' ||
          typeof item.optionId !== 'string' ||
          !VALID_ID_RE.test(item.pollId) ||
          !VALID_OPTION_ID_RE.test(item.optionId)
        ) {
          continue;
        }
        const voterKind = sanitizeVoterKind(item.voterKind);
        voteHistory.push({
          id: item.id.slice(0, 64),
          pollId: item.pollId,
          optionId: item.optionId,
          ...(typeof item.previousOptionId === 'string' && VALID_OPTION_ID_RE.test(item.previousOptionId)
            ? { previousOptionId: item.previousOptionId }
            : {}),
          action: item.action === 'switched' ? 'switched' : 'cast',
          voterKind,
          voterLabel: sanitizeVoterLabel(item.voterLabel, voterKind),
          votedAt:
            typeof item.votedAt === 'string' && !Number.isNaN(Date.parse(item.votedAt))
              ? item.votedAt
              : new Date().toISOString(),
        });
      }
    }

    return { data: { ipHashSecret, polls, voteHistory }, readOk: true };
  } catch {
    return { data: fallback, readOk: false };
  }
}

function persistStoreToFile(storeFile: string, store: PollVoteStoreData): number {
  return writeResilientJson(storeFile, store);
}

function resolveEffectiveSecret(
  store: PollVoteStoreData,
  env: NodeJS.ProcessEnv = process.env,
  secretOverride?: string
): string {
  const override = (secretOverride || '').trim();
  if (override.length >= 16) return override;
  const pollSecret = (env.POLL_IP_SECRET || '').trim();
  if (pollSecret.length >= 16) return pollSecret;
  const sessionSecret = (env.SESSION_SECRET || '').trim();
  if (sessionSecret.length >= 16) return sessionSecret;
  const discordSecret = (env.DISCORD_CLIENT_SECRET || '').trim();
  if (discordSecret.length >= 16) return discordSecret;
  const pluginSecret = (env.MINECRAFT_PLUGIN_SECRET || '').trim();
  if (pluginSecret.length >= 16) return pluginSecret;
  return store.ipHashSecret;
}

function hashIdentityKey(
  secret: string,
  pollId: string,
  kind: 'ip' | 'ck' | 'uid' | 'dc',
  rawValue: string
): string {
  const digest = crypto
    .createHmac('sha256', secret)
    .update(`tu-poll-vote-v2:${pollId}:${kind}:${rawValue}`, 'utf8')
    .digest('hex');
  return `${kind}:${digest}`;
}

function buildIdentityKeys(
  secret: string,
  pollId: string,
  identity: VoterIdentityInput
): string[] {
  const keys: string[] = [];

  const voterToken = (identity.voterToken || '').trim();
  if (voterToken && /^[a-zA-Z0-9_-]{16,128}$/.test(voterToken)) {
    keys.push(hashIdentityKey(secret, pollId, 'ck', voterToken));
  }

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

function syncLegacyIpMirror(record: PollTallyRecord): void {
  const mirror: Record<string, string> = {};
  for (const [identityKey, voteId] of Object.entries(record.identityToVoteId)) {
    if (!identityKey.startsWith('ip:')) continue;
    const optId = record.votesById[voteId];
    if (optId) {
      mirror[identityKey.slice(3)] = optId;
    }
  }
  record.votesByIpHash = mirror;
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
      voteEvent: PollVoteActivityRecord;
      voteId?: string;
      identityKeys?: string[];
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
      addedVotes: Array<{ poll_id: string; vote_id: string; option_id: string; updated_at: string }>;
      removedVoteIds: string[];
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export function createPollVoteStore(options?: {
  storeFile?: string;
  secretOverride?: string;
  persist?: boolean;
}) {
  const storeFile = options?.storeFile || DEFAULT_STORE_FILE;
  const shouldPersist = options?.persist !== false;
  let storeInstance: PollVoteStoreData | null = null;

  const getStore = (): PollVoteStoreData => {
    const getFileMtime = (): number => {
      if (!shouldPersist) return 0;
      try {
        return fs.existsSync(storeFile) ? fs.statSync(storeFile).mtimeMs : 0;
      } catch {
        return 0;
      }
    };

    if (!options?.storeFile && !options?.secretOverride) {
      const diskMtime = getFileMtime();
      const cachedMtime = globalThis.__tuPollVoteStoreMtimeMs ?? 0;
      if (!globalThis.__tuPollVoteStore) {
        globalThis.__tuPollVoteStore = loadStoreFromFile(storeFile).data;
        globalThis.__tuPollVoteStoreMtimeMs = getFileMtime();
      } else if (diskMtime > 0 && diskMtime !== cachedMtime) {
        const reloaded = loadStoreFromFile(storeFile);
        if (reloaded.readOk) {
          globalThis.__tuPollVoteStore = reloaded.data;
          globalThis.__tuPollVoteStoreMtimeMs = getFileMtime();
        }
      }
      if (!Array.isArray(globalThis.__tuPollVoteStore.voteHistory)) {
        globalThis.__tuPollVoteStore.voteHistory = [];
      }
      return globalThis.__tuPollVoteStore;
    }
    if (!storeInstance) {
      storeInstance = shouldPersist
        ? loadStoreFromFile(storeFile).data
        : { ipHashSecret: generateSecret(), polls: {}, voteHistory: [] };
    }
    return storeInstance;
  };

  const persist = (store: PollVoteStoreData): void => {
    if (shouldPersist) {
      const nextMtime = persistStoreToFile(storeFile, store);
      if (!options?.storeFile && !options?.secretOverride && nextMtime > 0) {
        globalThis.__tuPollVoteStoreMtimeMs = nextMtime;
      }
    }
  };

  const getRecentPollVotesSnapshot = (
    pollId?: string,
    limit = 60
  ): PollVoteActivityRecord[] => {
    const store = getStore();
    const safeLimit = Math.min(200, Math.max(1, Math.floor(limit || 60)));
    const cleanPollId = pollId && VALID_ID_RE.test(pollId) ? pollId : null;
    const filtered = cleanPollId
      ? store.voteHistory.filter((item) => item.pollId === cleanPollId)
      : store.voteHistory;
    return filtered.slice(0, safeLimit).map((item) => ({ ...item }));
  };

  const getPublicPollStateForVoter = (
    identity: VoterIdentityInput
  ): {
    tallies: Record<string, PublicPollTally>;
    myVotes: Record<string, string>;
    recentVotes: PollVoteActivityRecord[];
  } => {
    const store = getStore();
    const secret = resolveEffectiveSecret(store, process.env, options?.secretOverride);

    const tallies: Record<string, PublicPollTally> = {};
    const myVotes: Record<string, string> = {};

    for (const [pollId, rec] of Object.entries(store.polls)) {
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
      recentVotes: getRecentPollVotesSnapshot(undefined, 60),
    };
  };

  const getAllTalliesSnapshot = (): Record<string, PublicPollTally> => {
    const store = getStore();
    const tallies: Record<string, PublicPollTally> = {};
    for (const [pollId, rec] of Object.entries(store.polls)) {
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
  }): CastIpVoteResult => {
    const { pollId, optionId, identity, validOptionIds, allowChangeVote } = params;
    if (!VALID_ID_RE.test(pollId) || !VALID_OPTION_ID_RE.test(optionId)) {
      return { ok: false, status: 400, error: 'Invalid poll or option identifier.' };
    }
    if (!validOptionIds.includes(optionId)) {
      return { ok: false, status: 400, error: 'Selected poll option is no longer valid.' };
    }

    const store = getStore();
    const secret = resolveEffectiveSecret(store, process.env, options?.secretOverride);
    const identityKeys = buildIdentityKeys(secret, pollId, identity);
    if (identityKeys.length === 0) {
      return {
        ok: false,
        status: 400,
        error: 'Unable to verify your voter identity. Please refresh and try again.',
      };
    }

    let record = store.polls[pollId];
    if (!record) {
      record = {
        optionCounts: Object.fromEntries(validOptionIds.map((id) => [id, 0])),
        totalVotes: 0,
        votesById: {},
        identityToVoteId: {},
        votesByIpHash: {},
        updatedAt: new Date().toISOString(),
      };
      store.polls[pollId] = record;
    }

    // Check ALL matching identity keys so switching IP/cookie/account cannot spawn a duplicate vote
    const matchedVoteIds: string[] = [];
    for (const key of identityKeys) {
      const existingVoteId = record.identityToVoteId[key];
      if (existingVoteId && record.votesById[existingVoteId] && !matchedVoteIds.includes(existingVoteId)) {
        matchedVoteIds.push(existingVoteId);
      }
    }

    let changed = false;
    let previousOptionId: string | undefined;
    let deduplicated = false;

    let activeVoteId = '';
    if (matchedVoteIds.length > 0) {
      const canonicalVoteId = matchedVoteIds[0];
      activeVoteId = canonicalVoteId;
      const existingOptionId = record.votesById[canonicalVoteId];

      // Collapse any duplicate legacy voteIds linked to the same voter's identities
      if (matchedVoteIds.length > 1) {
        const duplicateSet = new Set(matchedVoteIds.slice(1));
        for (const dupId of duplicateSet) {
          delete record.votesById[dupId];
        }
        for (const [aliasKey, mappedId] of Object.entries(record.identityToVoteId)) {
          if (duplicateSet.has(mappedId)) {
            record.identityToVoteId[aliasKey] = canonicalVoteId;
          }
        }
        deduplicated = true;
      }

      // Bind every current identity key to the single canonical voteId
      for (const key of identityKeys) {
        record.identityToVoteId[key] = canonicalVoteId;
      }

      if (existingOptionId === optionId) {
        const counts = recomputeCounts(record.votesById, validOptionIds);
        record.optionCounts = counts.optionCounts;
        record.totalVotes = counts.totalVotes;
        syncLegacyIpMirror(record);
        record.updatedAt = new Date().toISOString();
        persist(store);
        return {
          ok: false,
          status: 409,
          error: 'Duplicate vote blocked — you have already voted for this option.',
        };
      }

      // Allow selecting a valid option only when poll allows changing votes (or old option was deleted)
      const existingStillValid = validOptionIds.includes(existingOptionId);
      if (!allowChangeVote && existingStillValid) {
        if (deduplicated) {
          const counts = recomputeCounts(record.votesById, validOptionIds);
          record.optionCounts = counts.optionCounts;
          record.totalVotes = counts.totalVotes;
          syncLegacyIpMirror(record);
          record.updatedAt = new Date().toISOString();
          persist(store);
        }
        return {
          ok: false,
          status: 409,
          error: 'Duplicate vote blocked — only 1 vote per person/device is allowed on this poll.',
        };
      }

      previousOptionId = existingOptionId;
      record.votesById[canonicalVoteId] = optionId;
      changed = true;
    } else {
      if (Object.keys(record.votesById).length >= MAX_VOTES_PER_POLL) {
        return { ok: false, status: 429, error: 'This poll has reached the maximum number of votes.' };
      }
      const newVoteId = generateVoteId();
      activeVoteId = newVoteId;
      record.votesById[newVoteId] = optionId;
      for (const key of identityKeys) {
        record.identityToVoteId[key] = newVoteId;
      }
    }

    const derived = recomputeCounts(record.votesById, validOptionIds);
    record.optionCounts = derived.optionCounts;
    record.totalVotes = derived.totalVotes;
    syncLegacyIpMirror(record);
    const updatedAt = new Date().toISOString();
    record.updatedAt = updatedAt;

    const voterKind = sanitizeVoterKind(identity.voterKind, identity);
    const voteEvent: PollVoteActivityRecord = {
      id: generateActivityId(),
      pollId,
      optionId,
      ...(changed && previousOptionId && VALID_OPTION_ID_RE.test(previousOptionId)
        ? { previousOptionId }
        : {}),
      action: changed ? 'switched' : 'cast',
      voterKind,
      voterLabel: sanitizeVoterLabel(identity.voterLabel, voterKind),
      votedAt: updatedAt,
    };

    store.voteHistory = [voteEvent, ...store.voteHistory].slice(0, MAX_VOTE_HISTORY);

    persist(store);
    const result: CastIpVoteResult = {
      ok: true,
      changed,
      pollId,
      myVoteOptionId: optionId,
      optionCounts: { ...record.optionCounts },
      totalVotes: record.totalVotes,
      voteEvent: { ...voteEvent },
      voteId: activeVoteId,
      identityKeys: [...identityKeys],
    };

    if (!options?.storeFile && !options?.secretOverride) {
      emitPollVoteStreamEvent({
        type: 'vote',
        pollId,
        optionCounts: { ...record.optionCounts },
        totalVotes: record.totalVotes,
        updatedAt,
        voteEvent: { ...voteEvent },
      });
    }

    return result;
  };

  const resetPollVotesInStore = (pollId: string): void => {
    if (!VALID_ID_RE.test(pollId)) return;
    const store = getStore();
    const hadHistory = store.voteHistory.some((item) => item.pollId === pollId);
    if (store.polls[pollId] || hadHistory) {
      delete store.polls[pollId];
      if (hadHistory) {
        store.voteHistory = store.voteHistory.filter((item) => item.pollId !== pollId);
      }
      persist(store);
    }
    if (!options?.storeFile && !options?.secretOverride) {
      emitPollVoteStreamEvent({
        type: 'reset',
        pollId,
        optionCounts: {},
        totalVotes: 0,
        updatedAt: new Date().toISOString(),
      });
    }
  };

  const adjustPollOptionVotes = (params: {
    pollId: string;
    optionId: string;
    delta: number;
    validOptionIds?: string[];
  }): AdminAdjustVoteResult => {
    const { pollId, optionId, delta, validOptionIds } = params;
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

    const cleanValidIds = Array.isArray(validOptionIds) && validOptionIds.length > 0
      ? validOptionIds.filter((id) => VALID_OPTION_ID_RE.test(id))
      : undefined;
    if (cleanValidIds && !cleanValidIds.includes(optionId)) {
      return { ok: false, status: 400, error: 'Selected poll option is not valid.' };
    }

    const store = getStore();
    let record = store.polls[pollId];
    if (!record) {
      if (delta < 0) {
        return {
          ok: true,
          pollId,
          optionId,
          appliedDelta: 0,
          optionCounts: Object.fromEntries((cleanValidIds || [optionId]).map((id) => [id, 0])),
          totalVotes: 0,
          addedVotes: [],
          removedVoteIds: [],
        };
      }
      record = {
        optionCounts: Object.fromEntries((cleanValidIds || [optionId]).map((id) => [id, 0])),
        totalVotes: 0,
        votesById: {},
        identityToVoteId: {},
        votesByIpHash: {},
        updatedAt: new Date().toISOString(),
      };
      store.polls[pollId] = record;
    }

    const updatedAt = new Date().toISOString();
    const addedVotes: Array<{ poll_id: string; vote_id: string; option_id: string; updated_at: string }> = [];
    const removedVoteIds: string[] = [];
    let appliedDelta = 0;

    if (delta > 0) {
      const currentTotal = Object.keys(record.votesById).length;
      const availableCapacity = Math.max(0, MAX_VOTES_PER_POLL - currentTotal);
      if (availableCapacity === 0) {
        return { ok: false, status: 429, error: 'This poll has reached the maximum number of votes.' };
      }
      const addCount = Math.min(delta, availableCapacity);
      for (let i = 0; i < addCount; i += 1) {
        const voteId = `v_adm_${crypto.randomBytes(9).toString('hex')}`;
        record.votesById[voteId] = optionId;
        addedVotes.push({
          poll_id: pollId,
          vote_id: voteId,
          option_id: optionId,
          updated_at: updatedAt,
        });
      }
      appliedDelta = addCount;
    } else {
      const removeTarget = Math.abs(delta);
      const matchingIds = Object.entries(record.votesById)
        .filter(([, opt]) => opt === optionId)
        .map(([voteId]) => voteId)
        .sort((a, b) => {
          const aAdmin = a.startsWith('v_adm_') ? 0 : 1;
          const bAdmin = b.startsWith('v_adm_') ? 0 : 1;
          return aAdmin - bAdmin;
        });

      const toRemove = matchingIds.slice(0, removeTarget);
      if (toRemove.length > 0) {
        const removeSet = new Set(toRemove);
        for (const voteId of toRemove) {
          delete record.votesById[voteId];
          removedVoteIds.push(voteId);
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
    syncLegacyIpMirror(record);
    record.updatedAt = updatedAt;

    if (appliedDelta !== 0) {
      persist(store);
      if (!options?.storeFile && !options?.secretOverride) {
        emitPollVoteStreamEvent({
          type: 'vote',
          pollId,
          optionCounts: { ...record.optionCounts },
          totalVotes: record.totalVotes,
          updatedAt,
        });
      }
    }

    return {
      ok: true,
      pollId,
      optionId,
      appliedDelta,
      optionCounts: { ...record.optionCounts },
      totalVotes: record.totalVotes,
      addedVotes,
      removedVoteIds,
    };
  };

  const exportCanonicalPollVotes = () => {
    const store = getStore();
    const votes: Array<{ poll_id: string; vote_id: string; option_id: string; updated_at: string }> = [];
    const aliases: Array<{ poll_id: string; identity_key: string; vote_id: string; updated_at: string }> = [];
    for (const [pollId, rec] of Object.entries(store.polls)) {
      const updatedAt = rec.updatedAt || new Date().toISOString();
      for (const [voteId, optionId] of Object.entries(rec.votesById)) {
        if (!VALID_VOTE_ID_RE.test(voteId) || !VALID_OPTION_ID_RE.test(optionId)) continue;
        votes.push({ poll_id: pollId, vote_id: voteId, option_id: optionId, updated_at: updatedAt });
      }
      for (const [identityKey, voteId] of Object.entries(rec.identityToVoteId)) {
        if (!VALID_IDENTITY_KEY_RE.test(identityKey) || !rec.votesById[voteId]) continue;
        aliases.push({ poll_id: pollId, identity_key: identityKey, vote_id: voteId, updated_at: updatedAt });
      }
    }
    const history = store.voteHistory.map((item) => ({
      id: item.id,
      poll_id: item.pollId,
      option_id: item.optionId,
      previous_option_id: item.previousOptionId || null,
      action: item.action,
      voter_kind: item.voterKind,
      voter_label: item.voterLabel,
      voted_at: item.votedAt,
    }));
    return { votes, aliases, history };
  };

  const mergeCanonicalPollVotesFromRemote = (params: {
    votes: Array<{ poll_id: string; vote_id: string; option_id: string; updated_at?: string }>;
    aliases?: Array<{ poll_id: string; identity_key: string; vote_id: string }>;
    history?: Array<{
      id: string;
      poll_id: string;
      option_id: string;
      previous_option_id?: string | null;
      action: 'cast' | 'switched';
      voter_kind: PollVoterKind;
      voter_label: string;
      voted_at: string;
    }>;
  }): { addedVotes: number; updatedVotes: number; pollCount: number } => {
    const store = getStore();
    let addedVotes = 0;
    let updatedVotes = 0;
    const touchedPolls = new Set<string>();

    for (const row of params.votes) {
      if (
        !row ||
        !VALID_ID_RE.test(row.poll_id) ||
        !VALID_VOTE_ID_RE.test(row.vote_id) ||
        !VALID_OPTION_ID_RE.test(row.option_id)
      ) {
        continue;
      }
      let rec = store.polls[row.poll_id];
      if (!rec) {
        rec = {
          optionCounts: {},
          totalVotes: 0,
          votesById: {},
          identityToVoteId: {},
          votesByIpHash: {},
          updatedAt: row.updated_at || new Date().toISOString(),
        };
        store.polls[row.poll_id] = rec;
      }
      if (!rec.votesById[row.vote_id]) {
        rec.votesById[row.vote_id] = row.option_id;
        addedVotes += 1;
        touchedPolls.add(row.poll_id);
      } else if (rec.votesById[row.vote_id] !== row.option_id) {
        const remoteTs = row.updated_at ? Date.parse(row.updated_at) : 0;
        const localTs = rec.updatedAt ? Date.parse(rec.updatedAt) : 0;
        if (remoteTs > localTs) {
          rec.votesById[row.vote_id] = row.option_id;
          updatedVotes += 1;
          touchedPolls.add(row.poll_id);
        }
      }
    }

    if (Array.isArray(params.aliases)) {
      for (const alias of params.aliases) {
        if (
          !alias ||
          !VALID_ID_RE.test(alias.poll_id) ||
          !VALID_IDENTITY_KEY_RE.test(alias.identity_key) ||
          !VALID_VOTE_ID_RE.test(alias.vote_id)
        ) {
          continue;
        }
        const rec = store.polls[alias.poll_id];
        if (!rec || !rec.votesById[alias.vote_id]) continue;
        if (!rec.identityToVoteId[alias.identity_key]) {
          rec.identityToVoteId[alias.identity_key] = alias.vote_id;
          touchedPolls.add(alias.poll_id);
        }
      }
    }

    if (Array.isArray(params.history) && params.history.length > 0) {
      const existingIds = new Set(store.voteHistory.map((h) => h.id));
      let addedHist = false;
      for (const item of params.history) {
        if (!item || !item.id || existingIds.has(item.id)) continue;
        if (!VALID_ID_RE.test(item.poll_id) || !VALID_OPTION_ID_RE.test(item.option_id)) continue;
        const voterKind = sanitizeVoterKind(item.voter_kind);
        store.voteHistory.push({
          id: item.id.slice(0, 64),
          pollId: item.poll_id,
          optionId: item.option_id,
          ...(item.previous_option_id && VALID_OPTION_ID_RE.test(item.previous_option_id)
            ? { previousOptionId: item.previous_option_id }
            : {}),
          action: item.action === 'switched' ? 'switched' : 'cast',
          voterKind,
          voterLabel: sanitizeVoterLabel(item.voter_label, voterKind),
          votedAt:
            typeof item.voted_at === 'string' && !Number.isNaN(Date.parse(item.voted_at))
              ? item.voted_at
              : new Date().toISOString(),
        });
        existingIds.add(item.id);
        addedHist = true;
      }
      if (addedHist) {
        store.voteHistory = store.voteHistory
          .sort((a, b) => Date.parse(b.votedAt) - Date.parse(a.votedAt))
          .slice(0, MAX_VOTE_HISTORY);
      }
    }

    if (touchedPolls.size > 0) {
      const nowIso = new Date().toISOString();
      for (const pollId of touchedPolls) {
        const rec = store.polls[pollId];
        if (!rec) continue;
        const derived = recomputeCounts(rec.votesById);
        rec.optionCounts = derived.optionCounts;
        rec.totalVotes = derived.totalVotes;
        syncLegacyIpMirror(rec);
        rec.updatedAt = nowIso;
        if (!options?.storeFile && !options?.secretOverride) {
          emitPollVoteStreamEvent({
            type: 'vote',
            pollId,
            optionCounts: { ...rec.optionCounts },
            totalVotes: rec.totalVotes,
            updatedAt: nowIso,
          });
        }
      }
      persist(store);
    }

    return {
      addedVotes,
      updatedVotes,
      pollCount: Object.keys(store.polls).length,
    };
  };

  return {
    getPublicPollStateForVoter,
    getAllTalliesSnapshot,
    getRecentPollVotesSnapshot,
    castPollVote,
    adjustPollOptionVotes,
    resetPollVotesInStore,
    exportCanonicalPollVotes,
    mergeCanonicalPollVotesFromRemote,
  };
}

function getPollVoteListeners(): Set<(event: PollVoteStreamEvent) => void> {
  if (!globalThis.__tuPollVoteListeners) {
    globalThis.__tuPollVoteListeners = new Set();
  }
  return globalThis.__tuPollVoteListeners;
}

function emitPollVoteStreamEvent(event: PollVoteStreamEvent): void {
  for (const listener of getPollVoteListeners()) {
    try {
      listener(event);
    } catch {
      // Ignore failing subscriber callbacks
    }
  }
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

const defaultStore = createPollVoteStore();

export function getAllPollTalliesSnapshot(): Record<string, PublicPollTally> {
  return defaultStore.getAllTalliesSnapshot();
}

export function getRecentPollVotesSnapshot(
  pollId?: string,
  limit = 60
): PollVoteActivityRecord[] {
  return defaultStore.getRecentPollVotesSnapshot(pollId, limit);
}

export function getPublicPollStateForVoter(identity: VoterIdentityInput) {
  return defaultStore.getPublicPollStateForVoter(identity);
}

export function getPublicPollStateForIp(rawClientIp: string) {
  return defaultStore.getPublicPollStateForVoter({ rawClientIp });
}

export function castPollVote(params: {
  pollId: string;
  optionId: string;
  identity: VoterIdentityInput;
  validOptionIds: string[];
  allowChangeVote: boolean;
}): CastIpVoteResult {
  return defaultStore.castPollVote(params);
}

export function castIpPollVote(params: {
  pollId: string;
  optionId: string;
  rawClientIp: string;
  validOptionIds: string[];
  allowChangeVote: boolean;
}): CastIpVoteResult {
  return defaultStore.castPollVote({
    pollId: params.pollId,
    optionId: params.optionId,
    identity: { rawClientIp: params.rawClientIp },
    validOptionIds: params.validOptionIds,
    allowChangeVote: params.allowChangeVote,
  });
}

export function resetPollVotesInStore(pollId: string): void {
  defaultStore.resetPollVotesInStore(pollId);
}

export function adjustPollOptionVotes(params: {
  pollId: string;
  optionId: string;
  delta: number;
  validOptionIds?: string[];
}): AdminAdjustVoteResult {
  return defaultStore.adjustPollOptionVotes(params);
}

export function exportCanonicalPollVotes() {
  return defaultStore.exportCanonicalPollVotes();
}

export function mergeCanonicalPollVotesFromRemote(
  params: Parameters<typeof defaultStore.mergeCanonicalPollVotesFromRemote>[0]
) {
  return defaultStore.mergeCanonicalPollVotesFromRemote(params);
}
