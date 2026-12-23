export type PollVoterKind = 'google' | 'discord' | 'web';

export interface PollVoteActivityItem {
  id: string;
  pollId: string;
  optionId: string;
  previousOptionId?: string;
  action: 'cast' | 'switched';
  voterKind: PollVoterKind;
  voterLabel: string;
  votedAt: string;
}

export interface PollTallySnapshotEntry {
  optionCounts: Record<string, number>;
  totalVotes: number;
}

export interface PollTallyUpdateEvent {
  type: 'vote' | 'reset';
  pollId: string;
  optionCounts: Record<string, number>;
  totalVotes: number;
  updatedAt?: string;
  voteEvent?: PollVoteActivityItem;
}

export function canSelectPollOption(params: {
  status: string;
  closesAtMs?: number | null;
  allowChangeVote: boolean;
  activeVoteId: string | null;
  optionId: string;
  submittingOptionId: string | null;
  previewMode?: boolean;
  nowMs?: number;
}): boolean {
  const {
    status,
    closesAtMs = null,
    allowChangeVote,
    activeVoteId,
    optionId,
    submittingOptionId,
    previewMode = false,
    nowMs = Date.now(),
  } = params;

  if (!optionId) return false;
  if (submittingOptionId !== null) return false;

  const isExpired = typeof closesAtMs === 'number' && Number.isFinite(closesAtMs) && closesAtMs <= nowMs;
  const isClosed = status !== 'active' || (!previewMode && isExpired);
  if (isClosed) return false;

  if (activeVoteId === optionId) {
    return previewMode ? true : false;
  }
  if (activeVoteId && !allowChangeVote) return false;
  return true;
}

export function resolveNextPendingOption(
  currentPendingId: string | null,
  clickedOptionId: string,
  activeVoteId: string | null,
  previewMode = false
): string | null {
  if (!clickedOptionId) return currentPendingId;
  if (!previewMode && activeVoteId === clickedOptionId) {
    return currentPendingId;
  }
  return currentPendingId === clickedOptionId ? null : clickedOptionId;
}

export function reconcilePendingOptionAfterSync(
  pendingOptionId: string | null,
  params: {
    isClosed: boolean;
    allowChangeVote: boolean;
    activeVoteId: string | null;
    optionIds: string[];
  }
): string | null {
  if (!pendingOptionId) return null;
  if (params.isClosed) return null;
  if (!params.optionIds.includes(pendingOptionId)) return null;
  if (params.activeVoteId && !params.allowChangeVote) return null;
  if (params.activeVoteId === pendingOptionId) return null;
  return pendingOptionId;
}

export function applyLivePollTallyPatch(
  prevTallies: Record<string, PollTallySnapshotEntry>,
  patch: PollTallyUpdateEvent
): Record<string, PollTallySnapshotEntry> {
  if (!patch || !patch.pollId) return prevTallies;
  if (patch.type === 'reset') {
    return {
      ...prevTallies,
      [patch.pollId]: {
        optionCounts: {},
        totalVotes: 0,
      },
    };
  }
  return {
    ...prevTallies,
    [patch.pollId]: {
      optionCounts: { ...(patch.optionCounts || {}) },
      totalVotes:
        typeof patch.totalVotes === 'number' && Number.isFinite(patch.totalVotes)
          ? Math.max(0, patch.totalVotes)
          : 0,
    },
  };
}

export function mergeLivePollVoteActivity(
  prev: PollVoteActivityItem[],
  incoming: PollVoteActivityItem[],
  limit = 100
): PollVoteActivityItem[] {
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit || 100)));
  const byId = new Map<string, PollVoteActivityItem>();
  for (const item of [...incoming, ...prev]) {
    if (!item || !item.id || !item.pollId || !item.optionId) continue;
    if (!byId.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => Date.parse(b.votedAt) - Date.parse(a.votedAt))
    .slice(0, safeLimit);
}

export function applyLivePollVoteActivityEvent(
  prev: PollVoteActivityItem[],
  event: PollTallyUpdateEvent,
  limit = 100
): PollVoteActivityItem[] {
  if (!event || !event.pollId) return prev;
  if (event.type === 'reset') {
    return prev.filter((item) => item.pollId !== event.pollId);
  }
  if (!event.voteEvent) return prev;
  return mergeLivePollVoteActivity(prev, [event.voteEvent], limit);
}

export function formatOptionVoteSummary(count: number, pct: number): string {
  const safeCount = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  const safePct = Math.min(100, Math.max(0, Math.round(Number.isFinite(pct) ? pct : 0)));
  return `${safeCount.toLocaleString()} ${safeCount === 1 ? 'vote' : 'votes'} · ${safePct}%`;
}

export function formatRelativeVoteTime(iso: string, nowMs = Date.now()): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Just now';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function sanitizeCustomVoteStep(rawValue: unknown): number {
  const num = typeof rawValue === 'number' ? rawValue : Number(String(rawValue ?? '').trim());
  if (!Number.isFinite(num)) return 1;
  const rounded = Math.floor(num);
  if (rounded < 1) return 1;
  if (rounded > 1000) return 1000;
  return rounded;
}

export function applyPendingVoteDelta(
  currentPending: Record<string, number>,
  optionId: string,
  rawDelta: number,
  baseCount: number,
  maxAbsDelta = 1000
): Record<string, number> {
  if (!optionId || !Number.isFinite(rawDelta) || rawDelta === 0) {
    return currentPending;
  }
  const safeBase = Math.max(0, Math.floor(Number.isFinite(baseCount) ? baseCount : 0));
  const safeMax = Math.max(1, Math.floor(Number.isFinite(maxAbsDelta) ? maxAbsDelta : 1000));
  const prevDelta = Math.trunc(currentPending[optionId] ?? 0);
  const candidate = prevDelta + Math.trunc(rawDelta);
  const clamped = Math.min(safeMax, Math.max(-safeMax, Math.max(-safeBase, candidate)));

  if (clamped === prevDelta) {
    return currentPending;
  }

  const next = { ...currentPending };
  if (clamped === 0) {
    delete next[optionId];
  } else {
    next[optionId] = clamped;
  }
  return next;
}

export function computePreviewPollTallies(
  optionIds: string[],
  baseOptionCounts: Record<string, number>,
  pendingDeltas: Record<string, number> = {}
): {
  optionCounts: Record<string, number>;
  totalVotes: number;
  netDelta: number;
  changedOptionCount: number;
} {
  const optionCounts: Record<string, number> = {};
  let totalVotes = 0;
  let netDelta = 0;
  let changedOptionCount = 0;

  for (const id of optionIds) {
    const base = Math.max(0, Math.floor(Number.isFinite(baseOptionCounts[id]) ? baseOptionCounts[id] : 0));
    const delta = Math.trunc(pendingDeltas[id] ?? 0);
    const preview = Math.max(0, base + delta);
    optionCounts[id] = preview;
    totalVotes += preview;
    if (delta !== 0) {
      netDelta += preview - base;
      changedOptionCount += 1;
    }
  }

  return {
    optionCounts,
    totalVotes,
    netDelta,
    changedOptionCount,
  };
}

