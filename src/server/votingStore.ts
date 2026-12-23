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

function recomputeCounts(votes: Record<string, StoredVoteBallot>, validOptionIds?: string[]): {
  optionCounts: Record<string, number>;
  totalVotes: number;
} {
  const optionCounts: Record<string, number> = {};
  if (validOptionIds) {
    for (const id of validOptionIds) {
      optionCounts[id] = 0;
    }
  }
  let totalVotes = 0;
  for (const ballot of Object.values(votes)) {
    if (!ballot || !ballot.optionId) continue;
    optionCounts[ballot.optionId] = (optionCounts[ballot.optionId] || 0) + 1;
    totalVotes += 1;
  }
  return { optionCounts, totalVotes };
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
      const { optionCounts, totalVotes } = recomputeCounts(
        existingCampaign.votes,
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

  existingCampaign.votes[params.voterKey] = ballot;
  const counts = recomputeCounts(existingCampaign.votes, params.validOptionIds);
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
      const counts = recomputeCounts(campaign.votes, meta?.optionIds);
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
    updatedAt: new Date().toISOString(),
  };
  persistStore(store);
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
