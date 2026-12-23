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

export function canDeletePoll(poll: { protectedFromDelete?: boolean } | null | undefined): boolean {
  return poll?.protectedFromDelete === false;
}

export function reorderPollOptions<T>(options: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= options.length ||
    toIndex >= options.length
  ) {
    return options;
  }
  const next = [...options];
  const [moved] = next.splice(fromIndex, 1);
  if (moved === undefined) return options;
  next.splice(toIndex, 0, moved);
  return next;
}

export function formatPollCountdown(
  closesAtMs: number | null | undefined,
  nowMs = Date.now()
): { label: string; expired: boolean; urgent: boolean } {
  if (typeof closesAtMs !== 'number' || !Number.isFinite(closesAtMs)) {
    return { label: 'No Expiry · Saved', expired: false, urgent: false };
  }
  const diffMs = closesAtMs - nowMs;
  if (diffMs <= 0) {
    return { label: 'Ended · Saved', expired: true, urgent: false };
  }
  const totalMins = Math.max(1, Math.floor(diffMs / 60_000));
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;

  if (days > 0) {
    return {
      label: `Ends in ${days}d ${hours}h`,
      expired: false,
      urgent: days < 1,
    };
  }
  if (hours > 0) {
    return {
      label: `Ends in ${hours}h ${mins}m`,
      expired: false,
      urgent: hours < 6,
    };
  }
  return {
    label: `Ends in ${mins}m`,
    expired: false,
    urgent: true,
  };
}

export interface PollExportOption {
  id: string;
  label: string;
  emoji?: string;
}

export interface PollExportInput {
  id: string;
  customSlug?: string;
  category: string;
  question: string;
  description: string;
  status: string;
  totalVotes: number;
  optionCounts: Record<string, number>;
  options: PollExportOption[];
  protectedFromDelete?: boolean;
  archived?: boolean;
  closesAt: Date | null;
  tags?: string[];
  liveUpdateNote?: string;
  revision?: number;
  createdAt: Date | null;
  updatedAt: Date | null;
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const sanitized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(sanitized)) {
    return `"${sanitized.replace(/"/g, '""')}"`;
  }
  return sanitized;
}

export function buildPollResultsCsv(poll: PollExportInput): string {
  const lines: string[] = [
    ['Poll ID', 'Custom Link', 'Category', 'Status', 'Protected', 'Option', 'Votes', 'Percentage', 'Total Votes']
      .map(escapeCsvCell)
      .join(','),
  ];
  const total = Math.max(0, poll.totalVotes);
  for (const opt of poll.options) {
    const count = Math.max(0, Math.floor(Number(poll.optionCounts[opt.id] ?? 0) || 0));
    const pct = total > 0 ? Math.round((count / total) * 1000) / 10 : 0;
    const displayLabel = opt.emoji ? `${opt.emoji} ${opt.label}` : opt.label;
    lines.push(
      [
        poll.id,
        `/polls/${poll.customSlug?.trim() || poll.id}`,
        poll.category || 'Poll',
        poll.archived ? 'archived' : poll.status,
        poll.protectedFromDelete ? 'yes' : 'no',
        displayLabel,
        count,
        `${pct}%`,
        total,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\r\n');
}

export function buildPollBackupJson(polls: PollExportInput[]): string {
  const payload = {
    exportedAt: new Date().toISOString(),
    pollCount: polls.length,
    totalVotes: polls.reduce((sum, p) => sum + Math.max(0, p.totalVotes), 0),
    polls: polls.map((p) => ({
      id: p.id,
      customSlug: p.customSlug || '',
      category: p.category,
      question: p.question,
      description: p.description,
      status: p.status,
      archived: Boolean(p.archived),
      protectedFromDelete: Boolean(p.protectedFromDelete),
      tags: p.tags || [],
      liveUpdateNote: p.liveUpdateNote || '',
      revision: p.revision ?? 0,
      totalVotes: p.totalVotes,
      closesAt: p.closesAt ? p.closesAt.toISOString() : null,
      createdAt: p.createdAt ? p.createdAt.toISOString() : null,
      updatedAt: p.updatedAt ? p.updatedAt.toISOString() : null,
      options: p.options.map((o) => ({
        id: o.id,
        label: o.label,
        emoji: o.emoji || '',
        votes: Math.max(0, Math.floor(Number(p.optionCounts[o.id] ?? 0) || 0)),
        percentage:
          p.totalVotes > 0
            ? Math.round(
                ((Math.max(0, Math.floor(Number(p.optionCounts[o.id] ?? 0) || 0)) / p.totalVotes) *
                  1000)
              ) / 10
            : 0,
      })),
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function buildPollShareMessage(
  poll: Pick<PollExportInput, 'question' | 'options' | 'totalVotes' | 'liveUpdateNote'>,
  shareUrl: string
): string {
  const opts = poll.options
    .slice(0, 10)
    .map((o) => `• ${o.emoji ? `${o.emoji} ` : ''}${o.label}`)
    .join('\n');
  const note = poll.liveUpdateNote?.trim() ? `\nUpdate: ${poll.liveUpdateNote.trim()}` : '';
  return `📊 **${poll.question}**${note}\n\n${opts}\n\nVote now (${poll.totalVotes} vote${
    poll.totalVotes === 1 ? '' : 's'
  }): ${shareUrl}`;
}

export function findLeadingPollOption(
  options: PollExportOption[],
  optionCounts: Record<string, number>,
  totalVotes: number
): { optionId: string; label: string; count: number; pct: number } | null {
  if (totalVotes <= 0 || options.length === 0) return null;
  let best: { optionId: string; label: string; count: number; pct: number } | null = null;
  for (const opt of options) {
    const count = Math.max(0, Math.floor(Number(optionCounts[opt.id] ?? 0) || 0));
    if (!best || count > best.count) {
      best = {
        optionId: opt.id,
        label: opt.emoji ? `${opt.emoji} ${opt.label}` : opt.label,
        count,
        pct: Math.round((count / totalVotes) * 100),
      };
    }
  }
  return best && best.count > 0 ? best : null;
}


