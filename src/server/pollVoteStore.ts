import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface PollTallyRecord {
  optionCounts: Record<string, number>;
  totalVotes: number;
  votesByIpHash: Record<string, string>;
  updatedAt: string;
}

interface PollVoteStoreData {
  ipHashSecret: string;
  polls: Record<string, PollTallyRecord>;
}

const DATA_DIR = process.env.VERCEL
  ? path.resolve('/tmp', '.data')
  : path.resolve(process.cwd(), '.data');
const STORE_FILE = path.join(DATA_DIR, 'poll-votes.json');
const MAX_POLL_RECORDS = 500;
const MAX_VOTES_PER_POLL = 50_000;
const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_OPTION_ID_RE = /^[a-zA-Z0-9_-]{1,32}$/;

declare global {
  var __tuPollVoteStore: PollVoteStoreData | undefined;
}

function generateSecret(): string {
  return crypto.randomBytes(32).toString('hex');
}

function loadStoreFromDisk(): PollVoteStoreData {
  const fallback: PollVoteStoreData = {
    ipHashSecret: generateSecret(),
    polls: {},
  };

  try {
    if (!fs.existsSync(STORE_FILE)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STORE_FILE, JSON.stringify(fallback, null, 2), 'utf-8');
      return fallback;
    }
    const raw = fs.readFileSync(STORE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PollVoteStoreData>;
    const ipHashSecret =
      typeof parsed.ipHashSecret === 'string' && parsed.ipHashSecret.trim().length >= 32
        ? parsed.ipHashSecret.trim()
        : generateSecret();

    const polls: Record<string, PollTallyRecord> = {};
    if (parsed.polls && typeof parsed.polls === 'object') {
      let count = 0;
      for (const [pollId, rawRec] of Object.entries(parsed.polls)) {
        if (count >= MAX_POLL_RECORDS) break;
        if (!VALID_ID_RE.test(pollId) || !rawRec || typeof rawRec !== 'object') continue;
        const optionCounts: Record<string, number> = {};
        if (rawRec.optionCounts && typeof rawRec.optionCounts === 'object') {
          for (const [optId, rawCnt] of Object.entries(rawRec.optionCounts)) {
            if (!VALID_OPTION_ID_RE.test(optId)) continue;
            const n = Number(rawCnt);
            optionCounts[optId] = Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
          }
        }
        const votesByIpHash: Record<string, string> = {};
        if (rawRec.votesByIpHash && typeof rawRec.votesByIpHash === 'object') {
          let voteCount = 0;
          for (const [ipHash, optId] of Object.entries(rawRec.votesByIpHash)) {
            if (voteCount >= MAX_VOTES_PER_POLL) break;
            if (!/^[a-f0-9]{64}$/.test(ipHash) || typeof optId !== 'string' || !VALID_OPTION_ID_RE.test(optId)) {
              continue;
            }
            votesByIpHash[ipHash] = optId;
            voteCount += 1;
          }
        }
        const totalVotes = Object.values(optionCounts).reduce((sum, n) => sum + n, 0);
        polls[pollId] = {
          optionCounts,
          totalVotes,
          votesByIpHash,
          updatedAt:
            typeof rawRec.updatedAt === 'string' && rawRec.updatedAt
              ? rawRec.updatedAt
              : new Date().toISOString(),
        };
        count += 1;
      }
    }

    return { ipHashSecret, polls };
  } catch {
    return fallback;
  }
}

function getStore(): PollVoteStoreData {
  if (!globalThis.__tuPollVoteStore) {
    globalThis.__tuPollVoteStore = loadStoreFromDisk();
  }
  return globalThis.__tuPollVoteStore;
}

function persistStore(store: PollVoteStoreData): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf-8');
    fs.renameSync(tmpFile, STORE_FILE);
  } catch {
    // Non-fatal in ephemeral environments; in-memory store stays active
  }
}

function getEffectiveIpSecret(store: PollVoteStoreData): string {
  const envSecret = (process.env.POLL_IP_SECRET || '').trim();
  if (envSecret.length >= 16) return envSecret;
  return store.ipHashSecret;
}

export function normalizeClientIp(rawIp: string | undefined): string {
  const trimmed = (rawIp || '').trim().toLowerCase();
  if (!trimmed) return 'unknown';
  const withoutPort =
    trimmed.includes('.') && trimmed.includes(':') && !trimmed.startsWith('::ffff:')
      ? trimmed.split(':')[0] || trimmed
      : trimmed;
  const unwrapped = withoutPort.replace(/^::ffff:/, '');
  if (unwrapped === '::1') return '127.0.0.1';
  return unwrapped.slice(0, 64);
}

function hashVoterIp(secret: string, pollId: string, normalizedIp: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${pollId}:${normalizedIp}`, 'utf8')
    .digest('hex');
}

export interface PublicPollTally {
  optionCounts: Record<string, number>;
  totalVotes: number;
}

export function getPublicPollStateForIp(rawClientIp: string): {
  tallies: Record<string, PublicPollTally>;
  myVotes: Record<string, string>;
} {
  const store = getStore();
  const normalizedIp = normalizeClientIp(rawClientIp);
  const secret = getEffectiveIpSecret(store);

  const tallies: Record<string, PublicPollTally> = {};
  const myVotes: Record<string, string> = {};

  for (const [pollId, rec] of Object.entries(store.polls)) {
    tallies[pollId] = {
      optionCounts: { ...rec.optionCounts },
      totalVotes: rec.totalVotes,
    };
    if (normalizedIp !== 'unknown') {
      const ipHash = hashVoterIp(secret, pollId, normalizedIp);
      const votedOption = rec.votesByIpHash[ipHash];
      if (votedOption) {
        myVotes[pollId] = votedOption;
      }
    }
  }

  return { tallies, myVotes };
}

export type CastIpVoteResult =
  | {
      ok: true;
      changed: boolean;
      pollId: string;
      myVoteOptionId: string;
      optionCounts: Record<string, number>;
      totalVotes: number;
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export function castIpPollVote(params: {
  pollId: string;
  optionId: string;
  rawClientIp: string;
  validOptionIds: string[];
  allowChangeVote: boolean;
}): CastIpVoteResult {
  const { pollId, optionId, rawClientIp, validOptionIds, allowChangeVote } = params;
  if (!VALID_ID_RE.test(pollId) || !VALID_OPTION_ID_RE.test(optionId)) {
    return { ok: false, status: 400, error: 'Invalid poll or option identifier.' };
  }
  if (!validOptionIds.includes(optionId)) {
    return { ok: false, status: 400, error: 'Selected poll option is no longer valid.' };
  }

  const normalizedIp = normalizeClientIp(rawClientIp);
  if (!normalizedIp || normalizedIp === 'unknown') {
    return {
      ok: false,
      status: 400,
      error: 'Unable to verify your client IP address for 1-vote-per-IP enforcement.',
    };
  }

  const store = getStore();
  const secret = getEffectiveIpSecret(store);
  const ipHash = hashVoterIp(secret, pollId, normalizedIp);

  let record = store.polls[pollId];
  if (!record) {
    const initialCounts: Record<string, number> = {};
    for (const id of validOptionIds) {
      initialCounts[id] = 0;
    }
    record = {
      optionCounts: initialCounts,
      totalVotes: 0,
      votesByIpHash: {},
      updatedAt: new Date().toISOString(),
    };
    store.polls[pollId] = record;
  } else {
    for (const id of validOptionIds) {
      if (typeof record.optionCounts[id] !== 'number') {
        record.optionCounts[id] = 0;
      }
    }
  }

  const existingOptionId = record.votesByIpHash[ipHash];
  let changed = false;

  if (!existingOptionId) {
    record.votesByIpHash[ipHash] = optionId;
    record.optionCounts[optionId] = (record.optionCounts[optionId] ?? 0) + 1;
  } else if (existingOptionId === optionId) {
    return {
      ok: false,
      status: 409,
      error: 'Only 1 vote per IP address is allowed — you already voted for this option.',
    };
  } else if (!allowChangeVote) {
    return {
      ok: false,
      status: 409,
      error: 'Only 1 vote per IP address is allowed on this poll.',
    };
  } else {
    if (typeof record.optionCounts[existingOptionId] === 'number' && record.optionCounts[existingOptionId] > 0) {
      record.optionCounts[existingOptionId] -= 1;
    }
    record.votesByIpHash[ipHash] = optionId;
    record.optionCounts[optionId] = (record.optionCounts[optionId] ?? 0) + 1;
    changed = true;
  }

  record.totalVotes = validOptionIds.reduce(
    (sum, id) => sum + Math.max(0, Math.floor(record.optionCounts[id] ?? 0)),
    0
  );
  record.updatedAt = new Date().toISOString();

  persistStore(store);

  return {
    ok: true,
    changed,
    pollId,
    myVoteOptionId: optionId,
    optionCounts: { ...record.optionCounts },
    totalVotes: record.totalVotes,
  };
}

export function resetPollVotesInStore(pollId: string): void {
  if (!VALID_ID_RE.test(pollId)) return;
  const store = getStore();
  if (store.polls[pollId]) {
    delete store.polls[pollId];
    persistStore(store);
  }
}
