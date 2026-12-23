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
