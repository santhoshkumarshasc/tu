import path from 'path';
import { getServerDataDir, readResilientJson, writeResilientJson } from './resilientStore.js';

export type VoteProvider = 'discord' | 'google';
export type VoteLoginMode = 'both' | 'discord' | 'google';
export type VoteCampaignStatus = 'active' | 'closed' | 'draft';

export interface StoredVoteBallot {
  optionId: string;
  provider: VoteProvider;
  displayName: string;
  votedAt: string;
}

export interface StoredCampaignVotes {
  optionCounts: Record<string, number>;
  totalVotes: number;
  votes: Record<string, StoredVoteBallot>;
  manualOffsets?: Record<string, number>;
  countsAuthoritative?: boolean;
  updatedAt: string;
}

export interface CachedVotingCampaignMeta {
  id: string;
  title: string;
  status: VoteCampaignStatus;
  loginMode: VoteLoginMode;
  allowChangeVote: boolean;
  closesAtMs: number | null;
  optionIds: string[];
  updatedAt: string;
}

interface VotingStoreFile {
  version: 1;
  campaigns: Record<string, StoredCampaignVotes>;
  campaignMeta: Record<string, CachedVotingCampaignMeta>;
}

const DEFAULT_STORE: VotingStoreFile = {
  version: 1,
  campaigns: {},
  campaignMeta: {},
};

let customStorePathForTests: string | null = null;
let cachedStore: VotingStoreFile | null = null;

function getStorePath(): string {
  return customStorePathForTests || path.join(getServerDataDir(), 'voting-store.json');
}

export function setVotingStorePathForTests(filePath: string | null): void {
  customStorePathForTests = filePath;
  cachedStore = null;
}

function loadStore(): VotingStoreFile {
  if (cachedStore) return cachedStore;
  const res = readResilientJson<Partial<VotingStoreFile>>(getStorePath());
  if (res.ok && res.data && typeof res.data === 'object') {
    cachedStore = {
      version: 1,
      campaigns:
        res.data.campaigns && typeof res.data.campaigns === 'object' ? res.data.campaigns : {},
      campaignMeta:
        res.data.campaignMeta && typeof res.data.campaignMeta === 'object'
          ? res.data.campaignMeta
          : {},
    };
    return cachedStore;
  }
  cachedStore = {
    version: 1,
    campaigns: {},
    campaignMeta: {},
  };
  return cachedStore;
}

function persistStore(store: VotingStoreFile): void {
  cachedStore = store;
  writeResilientJson(getStorePath(), store);
}

function recomputeCounts(
  votes: Record<string, StoredVoteBallot>,
  validOptionIds?: string[],
  manualOffsets?: Record<string, number>
): {
  optionCounts: Record<string, number>;
  totalVotes: number;
} {
  const realCounts: Record<string, number> = {};
  const optionIdSet = new Set<string>(validOptionIds || []);
  for (const ballot of Object.values(votes)) {
    if (!ballot || !ballot.optionId) continue;
    realCounts[ballot.optionId] = (realCounts[ballot.optionId] || 0) + 1;
    optionIdSet.add(ballot.optionId);
  }
  if (manualOffsets && typeof manualOffsets === 'object') {
    for (const key of Object.keys(manualOffsets)) {
      if (key) optionIdSet.add(key);
    }
  }

  const optionCounts: Record<string, number> = {};
  let totalVotes = 0;
  for (const id of optionIdSet) {
    const base = realCounts[id] || 0;
    const rawOffset = manualOffsets ? manualOffsets[id] : 0;
    const offset = typeof rawOffset === 'number' && Number.isFinite(rawOffset) ? Math.trunc(rawOffset) : 0;
    const finalCount = Math.max(0, base + offset);
    optionCounts[id] = finalCount;
    totalVotes += finalCount;
  }
  return { optionCounts, totalVotes };
}

function normalizeAuthoritativeCounts(
  rawCounts: Record<string, number> | undefined,
  validOptionIds?: string[]
): {
  optionCounts: Record<string, number>;
  totalVotes: number;
} {
  const optionCounts: Record<string, number> = {};
  if (validOptionIds) {
    for (const id of validOptionIds) {
      optionCounts[id] = 0;
    }
  }
  if (rawCounts && typeof rawCounts === 'object') {
    for (const [id, rawVal] of Object.entries(rawCounts)) {
      if (!id) continue;
      optionCounts[id] =
        typeof rawVal === 'number' && Number.isFinite(rawVal) ? Math.max(0, Math.floor(rawVal)) : 0;
    }
  }
  let totalVotes = 0;
  for (const val of Object.values(optionCounts)) {
    totalVotes += val;
  }
  return { optionCounts, totalVotes };
}

function getEffectiveCampaignCounts(
  campaign: StoredCampaignVotes,
  validOptionIds?: string[]
): {
  optionCounts: Record<string, number>;
  totalVotes: number;
} {
  if (campaign.countsAuthoritative) {
    return normalizeAuthoritativeCounts(campaign.optionCounts, validOptionIds);
  }
  return recomputeCounts(campaign.votes, validOptionIds, campaign.manualOffsets);
}

export function upsertCachedCampaignMeta(meta: CachedVotingCampaignMeta): void {
  const store = loadStore();
  store.campaignMeta[meta.id] = {
    ...meta,
    updatedAt: meta.updatedAt || new Date().toISOString(),
  };
  persistStore(store);
}

export function getCachedCampaignMeta(campaignId: string): CachedVotingCampaignMeta | null {
  const store = loadStore();
  return store.campaignMeta[campaignId] || null;
}

export function deleteCachedCampaignMeta(campaignId: string): void {
  const store = loadStore();
  if (store.campaignMeta[campaignId]) {
    delete store.campaignMeta[campaignId];
    persistStore(store);
  }
}

export function isCampaignOpen(params: {
  status: VoteCampaignStatus;
  closesAtMs: number | null;
  nowMs?: number;
}): boolean {
  if (params.status !== 'active') return false;
  if (params.closesAtMs !== null && Number.isFinite(params.closesAtMs)) {
    const now = params.nowMs ?? Date.now();
    if (now >= params.closesAtMs) return false;
  }
  return true;
}

export function castVerifiedVote(params: {
  campaignId: string;
  voterKey: string;
  provider: VoteProvider;
  displayName: string;
  optionId: string;
  validOptionIds: string[];
  loginMode: VoteLoginMode;
  allowChangeVote: boolean;
  status: VoteCampaignStatus;
  closesAtMs: number | null;
  nowMs?: number;
}):
  | {
      ok: true;
      changed: boolean;
      optionCounts: Record<string, number>;
      totalVotes: number;
      myVote: StoredVoteBallot;
    }
  | { ok: false; status: number; error: string } {
  const nowMs = params.nowMs ?? Date.now();

  if (params.loginMode === 'discord' && params.provider !== 'discord') {
    return {
      ok: false,
      status: 403,
      error: 'This vote requires signing in with Discord.',
    };
  }
  if (params.loginMode === 'google' && params.provider !== 'google') {
    return {
      ok: false,
      status: 403,
      error: 'This vote requires signing in with Google.',
    };
  }

  if (!isCampaignOpen({ status: params.status, closesAtMs: params.closesAtMs, nowMs })) {
    return {
      ok: false,
      status: 400,
      error: 'This voting campaign is closed and no longer accepts votes.',
    };
  }

  if (!params.validOptionIds.includes(params.optionId)) {
    return {
      ok: false,
      status: 400,
      error: 'Selected option is not valid for this vote.',
    };
  }

  const store = loadStore();
  const existingCampaign: StoredCampaignVotes = store.campaigns[params.campaignId] || {
    optionCounts: {},
    totalVotes: 0,
    votes: {},
    updatedAt: new Date(nowMs).toISOString(),
  };

  const previous = existingCampaign.votes[params.voterKey];
  if (previous) {
    if (previous.optionId === params.optionId) {
      const { optionCounts, totalVotes } = getEffectiveCampaignCounts(
        existingCampaign,
        params.validOptionIds
      );
      return {
        ok: true,
        changed: false,
        optionCounts,
        totalVotes,
        myVote: previous,
      };
    }
    if (!params.allowChangeVote) {
      return {
        ok: false,
        status: 409,
        error: 'You have already voted in this campaign. Changing votes is disabled.',
      };
    }
  }

  const safeName = (params.displayName || (params.provider === 'discord' ? 'Discord User' : 'Google User'))
    .trim()
    .slice(0, 80);

  const ballot: StoredVoteBallot = {
    optionId: params.optionId,
    provider: params.provider,
    displayName: safeName,
    votedAt: new Date(nowMs).toISOString(),
  };

  // Migrate legacy manualOffsets campaigns seamlessly so new votes continue directly from current count
  const hasLegacyOffsets =
    !existingCampaign.countsAuthoritative &&
    Boolean(existingCampaign.manualOffsets && Object.keys(existingCampaign.manualOffsets).length > 0);
  if (hasLegacyOffsets) {
    const seeded = recomputeCounts(
      existingCampaign.votes,
      params.validOptionIds,
      existingCampaign.manualOffsets
    );
    existingCampaign.optionCounts = seeded.optionCounts;
    existingCampaign.totalVotes = seeded.totalVotes;
    existingCampaign.manualOffsets = {};
    existingCampaign.countsAuthoritative = true;
  }

  let counts: { optionCounts: Record<string, number>; totalVotes: number };
  if (existingCampaign.countsAuthoritative) {
    const base = normalizeAuthoritativeCounts(existingCampaign.optionCounts, params.validOptionIds);
    const nextCounts = { ...base.optionCounts };
    if (previous && previous.optionId) {
      nextCounts[previous.optionId] = Math.max(0, (nextCounts[previous.optionId] || 0) - 1);
    }
    nextCounts[params.optionId] = Math.max(0, (nextCounts[params.optionId] || 0) + 1);
    counts = normalizeAuthoritativeCounts(nextCounts, params.validOptionIds);
    existingCampaign.votes[params.voterKey] = ballot;
  } else {
    existingCampaign.votes[params.voterKey] = ballot;
    counts = recomputeCounts(existingCampaign.votes, params.validOptionIds);
  }

  existingCampaign.optionCounts = counts.optionCounts;
  existingCampaign.totalVotes = counts.totalVotes;
  existingCampaign.updatedAt = ballot.votedAt;
  store.campaigns[params.campaignId] = existingCampaign;
  persistStore(store);

  return {
    ok: true,
    changed: Boolean(previous),
    optionCounts: counts.optionCounts,
    totalVotes: counts.totalVotes,
    myVote: ballot,
  };
}

export function getVotingStateSnapshot(
  campaignIds: string[],
  voterKeys: string[]
): {
  tallies: Record<string, { optionCounts: Record<string, number>; totalVotes: number }>;
  myVotes: Record<string, StoredVoteBallot>;
} {
  const store = loadStore();
  const ids =
    campaignIds.length > 0
      ? campaignIds
      : Array.from(new Set([...Object.keys(store.campaigns), ...Object.keys(store.campaignMeta)]));

  const tallies: Record<string, { optionCounts: Record<string, number>; totalVotes: number }> = {};
  const myVotes: Record<string, StoredVoteBallot> = {};

  for (const id of ids) {
    const campaign = store.campaigns[id];
    const meta = store.campaignMeta[id];
    if (campaign) {
      const counts = getEffectiveCampaignCounts(campaign, meta?.optionIds);
      tallies[id] = counts;
      for (const key of voterKeys) {
        if (campaign.votes[key]) {
          myVotes[id] = campaign.votes[key];
          break;
        }
      }
    } else {
      const counts: Record<string, number> = {};
      if (meta?.optionIds) {
        for (const optId of meta.optionIds) counts[optId] = 0;
      }
      tallies[id] = { optionCounts: counts, totalVotes: 0 };
    }
  }

  return { tallies, myVotes };
}

export function resetCampaignVotes(campaignId: string): void {
  const store = loadStore();
  const meta = store.campaignMeta[campaignId];
  const counts: Record<string, number> = {};
  if (meta?.optionIds) {
    for (const optId of meta.optionIds) counts[optId] = 0;
  }
  store.campaigns[campaignId] = {
    optionCounts: counts,
    totalVotes: 0,
    votes: {},
    manualOffsets: {},
    countsAuthoritative: false,
    updatedAt: new Date().toISOString(),
  };
  persistStore(store);
}

export function setCampaignOptionCounts(params: {
  campaignId: string;
  targetCounts: Record<string, number>;
  validOptionIds?: string[];
}):
  | {
      ok: true;
      campaignId: string;
      optionCounts: Record<string, number>;
      totalVotes: number;
    }
  | { ok: false; status: number; error: string } {
  const store = loadStore();
  const meta = store.campaignMeta[params.campaignId];
  const effectiveValidOptionIds =
    Array.isArray(params.validOptionIds) && params.validOptionIds.length > 0
      ? params.validOptionIds
      : meta?.optionIds && meta.optionIds.length > 0
      ? meta.optionIds
      : undefined;

  const entries = Object.entries(params.targetCounts || {});
  if (entries.length === 0) {
    return { ok: false, status: 400, error: 'Provide at least one option vote count to update.' };
  }

  const existingCampaign: StoredCampaignVotes = store.campaigns[params.campaignId] || {
    optionCounts: {},
    totalVotes: 0,
    votes: {},
    manualOffsets: {},
    countsAuthoritative: false,
    updatedAt: new Date().toISOString(),
  };

  const currentEffective = getEffectiveCampaignCounts(existingCampaign, effectiveValidOptionIds);
  const nextCounts: Record<string, number> = { ...currentEffective.optionCounts };

  for (const [optId, rawTarget] of entries) {
    if (!/^[a-zA-Z0-9_-]{1,40}$/.test(optId)) {
      return { ok: false, status: 400, error: `Invalid option identifier "${optId}".` };
    }
    if (effectiveValidOptionIds && !effectiveValidOptionIds.includes(optId)) {
      return { ok: false, status: 400, error: `Option "${optId}" does not belong to this campaign.` };
    }
    if (typeof rawTarget !== 'number' || !Number.isFinite(rawTarget)) {
      return { ok: false, status: 400, error: 'Vote counts must be valid numbers.' };
    }
    nextCounts[optId] = Math.min(100_000, Math.max(0, Math.floor(rawTarget)));
  }

  const counts = normalizeAuthoritativeCounts(nextCounts, effectiveValidOptionIds);
  existingCampaign.manualOffsets = {};
  existingCampaign.countsAuthoritative = true;
  existingCampaign.optionCounts = counts.optionCounts;
  existingCampaign.totalVotes = counts.totalVotes;
  existingCampaign.updatedAt = new Date().toISOString();
  store.campaigns[params.campaignId] = existingCampaign;
  persistStore(store);

  return {
    ok: true,
    campaignId: params.campaignId,
    optionCounts: counts.optionCounts,
    totalVotes: counts.totalVotes,
  };
}

export function listCampaignVoters(campaignId: string): Array<{
  provider: VoteProvider;
  displayName: string;
  optionId: string;
  votedAt: string;
}> {
  const store = loadStore();
  const campaign = store.campaigns[campaignId];
  if (!campaign) return [];
  return Object.values(campaign.votes)
    .map((ballot) => ({
      provider: ballot.provider,
      displayName: ballot.displayName,
      optionId: ballot.optionId,
      votedAt: ballot.votedAt,
    }))
    .sort((a, b) => Date.parse(b.votedAt) - Date.parse(a.votedAt))
    .slice(0, 200);
}

export function getVotingStoreSnapshotForExport() {
  const store = loadStore();
  return Object.entries(store.campaigns).map(([id, data]) => ({
    campaignId: id,
    totalVotes: data.totalVotes,
    optionCounts: data.optionCounts,
    updatedAt: data.updatedAt,
  }));
}
