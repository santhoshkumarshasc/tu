import path from 'path';
import {
  getServerDataDir,
  readResilientJson,
  writeResilientJson,
} from './resilientStore.js';

export type ServerPollStatus = 'active' | 'closed' | 'draft';
export type ServerPollResultsVisibility = 'always' | 'after_vote';

export interface ServerPollOptionRecord {
  id: string;
  label: string;
  subtitle: string;
  emoji: string;
  imageUrl: string;
  color: string;
}

export interface ServerPollDesignRecord {
  cardStyle: 'poster' | 'glass' | 'neon_frame' | 'minimal';
  optionRadius: 'sharp' | 'rounded' | 'pill';
  backgroundType: 'solid' | 'gradient' | 'mesh' | 'pattern' | 'image';
  bgColor1: string;
  bgColor2: string;
  bgPattern: 'none' | 'grid' | 'diagonal' | 'dots';
  bgImageUrl: string;
  bannerImageUrl: string;
  bgOverlayOpacity: number;
  accentColor: string;
  textTone: 'auto' | 'light' | 'dark';
  buttonAnimation: 'sheen_sweep' | 'pulse_glow' | 'slide_fill' | 'bounce_pop' | 'lift_3d';
  animationSpeed: 'slow' | 'normal' | 'fast';
}

export interface ServerPollRecord {
  id: string;
  customSlug: string;
  category: string;
  question: string;
  description: string;
  actionLinkLabel: string;
  actionLinkUrl: string;
  options: ServerPollOptionRecord[];
  optionCounts: Record<string, number>;
  totalVotes: number;
  status: ServerPollStatus;
  pinned: boolean;
  allowChangeVote: boolean;
  resultsVisibility: ServerPollResultsVisibility;
  closesAt: string | null;
  protectedFromDelete: boolean;
  archived: boolean;
  liveUpdateNote: string;
  tags: string[];
  revision: number;
  design: ServerPollDesignRecord;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface PollConfigStreamEvent {
  type: 'polls_changed';
  action: 'created' | 'updated' | 'deleted' | 'protected_all' | 'seeded';
  pollId?: string;
  updatedAt: string;
}

interface PollConfigDiskState {
  version: 1;
  polls: Record<string, ServerPollRecord>;
}

const POLL_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

declare global {
  var __tuPollConfigState: PollConfigDiskState | undefined;
  var __tuPollConfigLoadedFromFile: string | undefined;
  var __tuPollConfigDirtyBlocked: boolean | undefined;
  var __tuPollConfigListeners: Set<(event: PollConfigStreamEvent) => void> | undefined;
}

export function getPollConfigStorePath(customDir?: string): string {
  const dir = customDir || getServerDataDir();
  return path.join(dir, 'polls.json');
}

function getListeners(): Set<(event: PollConfigStreamEvent) => void> {
  if (!globalThis.__tuPollConfigListeners) {
    globalThis.__tuPollConfigListeners = new Set();
  }
  return globalThis.__tuPollConfigListeners;
}

function emitPollConfigEvent(event: PollConfigStreamEvent): void {
  for (const listener of getListeners()) {
    try {
      listener(event);
    } catch {
      // Isolate failing listener
    }
  }
}

export function subscribeToPollConfigUpdates(
  listener: (event: PollConfigStreamEvent) => void
): () => void {
  const listeners = getListeners();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function sanitizeIso(val: unknown, fallback: string | null = null): string | null {
  if (typeof val === 'string' && val.trim()) {
    const ms = Date.parse(val);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Date(val).toISOString();
  }
  return fallback;
}

function makeEmptyCounts(options: ServerPollOptionRecord[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const opt of options) {
    counts[opt.id] = 0;
  }
  return counts;
}

function normalizeLoadedPoll(raw: unknown, keyId: string): ServerPollRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const id = typeof d.id === 'string' && POLL_ID_RE.test(d.id) ? d.id : keyId;
  if (!POLL_ID_RE.test(id)) return null;
  if (typeof d.question !== 'string' || !d.question.trim()) return null;

  const rawOptions = Array.isArray(d.options) ? d.options : [];
  const options: ServerPollOptionRecord[] = rawOptions
    .slice(0, 10)
    .map((o, idx) => {
      const item = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
      const optId =
        typeof item.id === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(item.id)
          ? item.id
          : `opt_${idx + 1}`;
      return {
        id: optId,
        label: String(item.label || `Option ${idx + 1}`).slice(0, 140),
        subtitle: String(item.subtitle || '').slice(0, 200),
        emoji: String(item.emoji || '').slice(0, 24),
        imageUrl: typeof item.imageUrl === 'string' ? item.imageUrl : '',
        color:
          typeof item.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.color)
            ? item.color.toUpperCase()
            : '#22C55E',
      };
    })
    .filter((o) => o.label.trim().length > 0);
  if (options.length < 2) return null;

  const designRaw = (d.design && typeof d.design === 'object' ? d.design : {}) as Record<
    string,
    unknown
  >;
  const design: ServerPollDesignRecord = {
    cardStyle:
      designRaw.cardStyle === 'glass' ||
      designRaw.cardStyle === 'neon_frame' ||
      designRaw.cardStyle === 'minimal'
        ? designRaw.cardStyle
        : 'poster',
    optionRadius:
      designRaw.optionRadius === 'sharp' || designRaw.optionRadius === 'pill'
        ? designRaw.optionRadius
        : 'rounded',
    backgroundType:
      designRaw.backgroundType === 'solid' ||
      designRaw.backgroundType === 'mesh' ||
      designRaw.backgroundType === 'pattern' ||
      designRaw.backgroundType === 'image'
        ? designRaw.backgroundType
        : 'gradient',
    bgColor1:
      typeof designRaw.bgColor1 === 'string' && /^#[0-9a-fA-F]{6}$/.test(designRaw.bgColor1)
        ? designRaw.bgColor1.toUpperCase()
        : '#111827',
    bgColor2:
      typeof designRaw.bgColor2 === 'string' && /^#[0-9a-fA-F]{6}$/.test(designRaw.bgColor2)
        ? designRaw.bgColor2.toUpperCase()
        : '#1F2937',
    bgPattern:
      designRaw.bgPattern === 'grid' ||
      designRaw.bgPattern === 'diagonal' ||
      designRaw.bgPattern === 'dots'
        ? designRaw.bgPattern
        : 'none',
    bgImageUrl: typeof designRaw.bgImageUrl === 'string' ? designRaw.bgImageUrl : '',
    bannerImageUrl: typeof designRaw.bannerImageUrl === 'string' ? designRaw.bannerImageUrl : '',
    bgOverlayOpacity:
      typeof designRaw.bgOverlayOpacity === 'number' && Number.isFinite(designRaw.bgOverlayOpacity)
        ? Math.min(90, Math.max(20, Math.round(designRaw.bgOverlayOpacity)))
        : 65,
    accentColor:
      typeof designRaw.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(designRaw.accentColor)
        ? designRaw.accentColor.toUpperCase()
        : '#22C55E',
    textTone:
      designRaw.textTone === 'light' || designRaw.textTone === 'dark' ? designRaw.textTone : 'auto',
    buttonAnimation:
      designRaw.buttonAnimation === 'pulse_glow' ||
      designRaw.buttonAnimation === 'slide_fill' ||
      designRaw.buttonAnimation === 'bounce_pop' ||
      designRaw.buttonAnimation === 'lift_3d'
        ? designRaw.buttonAnimation
        : 'sheen_sweep',
    animationSpeed:
      designRaw.animationSpeed === 'slow' || designRaw.animationSpeed === 'fast'
        ? designRaw.animationSpeed
        : 'normal',
  };

  const status: ServerPollStatus =
    d.status === 'closed' || d.status === 'draft' ? d.status : 'active';
  const nowIso = new Date().toISOString();

  return {
    id,
    customSlug: String(d.customSlug || '').trim().toLowerCase().slice(0, 48),
    category: String(d.category || 'Community Poll').slice(0, 40),
    question: d.question.slice(0, 240),
    description: String(d.description || '').slice(0, 600),
    actionLinkLabel: String(d.actionLinkLabel || '').slice(0, 40),
    actionLinkUrl: String(d.actionLinkUrl || '').slice(0, 300),
    options,
    optionCounts: makeEmptyCounts(options),
    totalVotes: 0,
    status,
    pinned: Boolean(d.pinned),
    allowChangeVote: d.allowChangeVote !== false,
    resultsVisibility: d.resultsVisibility === 'after_vote' ? 'after_vote' : 'always',
    closesAt: sanitizeIso(d.closesAt, null),
    protectedFromDelete: d.protectedFromDelete !== false,
    archived: Boolean(d.archived),
    liveUpdateNote: String(d.liveUpdateNote || '').slice(0, 160),
    tags: Array.isArray(d.tags)
      ? Array.from(
          new Set(d.tags.map((t) => String(t || '').trim().slice(0, 24)).filter(Boolean))
        ).slice(0, 6)
      : [],
    revision:
      typeof d.revision === 'number' && Number.isFinite(d.revision) && d.revision >= 0
        ? Math.floor(d.revision)
        : 1,
    design,
    createdBy: String(d.createdBy || '').slice(0, 128),
    updatedBy: String(d.updatedBy || '').slice(0, 128),
    createdAt: sanitizeIso(d.createdAt, nowIso) || nowIso,
    updatedAt: sanitizeIso(d.updatedAt, nowIso) || nowIso,
  };
}

function loadState(filePath: string = getPollConfigStorePath()): PollConfigDiskState {
  if (globalThis.__tuPollConfigState && globalThis.__tuPollConfigLoadedFromFile === filePath) {
    return globalThis.__tuPollConfigState;
  }

  const readRes = readResilientJson<PollConfigDiskState>(filePath);
  const polls: Record<string, ServerPollRecord> = {};
  if (readRes.ok && readRes.data && typeof readRes.data === 'object') {
    const rawPolls =
      readRes.data.polls && typeof readRes.data.polls === 'object' ? readRes.data.polls : {};
    for (const [id, entry] of Object.entries(rawPolls)) {
      const normalized = normalizeLoadedPoll(entry, id);
      if (normalized) polls[normalized.id] = normalized;
    }
    globalThis.__tuPollConfigDirtyBlocked = false;
  } else if (!readRes.integrityOk) {
    // Primary and backup both unreadable: refuse to overwrite disk with an empty store
    globalThis.__tuPollConfigDirtyBlocked = true;
  } else {
    globalThis.__tuPollConfigDirtyBlocked = false;
  }

  const state: PollConfigDiskState = { version: 1, polls };
  globalThis.__tuPollConfigState = state;
  globalThis.__tuPollConfigLoadedFromFile = filePath;
  return state;
}

function saveState(state: PollConfigDiskState, filePath: string = getPollConfigStorePath()): boolean {
  if (globalThis.__tuPollConfigDirtyBlocked) {
    return false;
  }
  const mtime = writeResilientJson(filePath, state);
  return mtime > 0;
}

export function resetPollConfigMemoryCacheForTests(): void {
  globalThis.__tuPollConfigState = undefined;
  globalThis.__tuPollConfigLoadedFromFile = undefined;
  globalThis.__tuPollConfigDirtyBlocked = false;
}

export function sortPollsForAdmin(polls: ServerPollRecord[]): ServerPollRecord[] {
  return [...polls].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function sortPollsForPublic(polls: ServerPollRecord[]): ServerPollRecord[] {
  return [...polls].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
}

export function listAllPollsFromStore(filePath?: string): ServerPollRecord[] {
  const state = loadState(filePath);
  return sortPollsForAdmin(Object.values(state.polls).map((p) => structuredClone(p)));
}

export function listPublicPollsFromStore(filePath?: string): ServerPollRecord[] {
  const state = loadState(filePath);
  return sortPollsForPublic(
    Object.values(state.polls)
      .filter((p) => p.status === 'active' || p.status === 'closed')
      .map((p) => structuredClone(p))
  );
}

export function getPollFromStore(
  idOrSlug: string,
  filePath?: string
): ServerPollRecord | null {
  const trimmed = idOrSlug.trim();
  if (!trimmed) return null;
  const state = loadState(filePath);
  if (state.polls[trimmed]) {
    return structuredClone(state.polls[trimmed]);
  }
  const lower = trimmed.toLowerCase();
  for (const poll of Object.values(state.polls)) {
    if (poll.customSlug && poll.customSlug.toLowerCase() === lower) {
      return structuredClone(poll);
    }
  }
  return null;
}

export function isCustomSlugTakenInStore(
  slug: string,
  excludePollId?: string,
  filePath?: string
): boolean {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return false;
  const state = loadState(filePath);
  for (const poll of Object.values(state.polls)) {
    if (excludePollId && poll.id === excludePollId) continue;
    if (poll.customSlug && poll.customSlug.toLowerCase() === normalized) return true;
  }
  return false;
}

export function createPollInStore(
  input: Omit<ServerPollRecord, 'optionCounts' | 'totalVotes' | 'revision' | 'createdAt' | 'updatedAt'> & {
    id: string;
  },
  filePath?: string
): { ok: true; poll: ServerPollRecord } | { ok: false; status: number; error: string } {
  if (!POLL_ID_RE.test(input.id)) {
    return { ok: false, status: 400, error: 'Invalid poll identifier.' };
  }
  const state = loadState(filePath);
  if (globalThis.__tuPollConfigDirtyBlocked) {
    return { ok: false, status: 500, error: 'Poll storage is temporarily locked for integrity recovery.' };
  }
  if (input.customSlug && isCustomSlugTakenInStore(input.customSlug, undefined, filePath)) {
    return {
      ok: false,
      status: 409,
      error: `Custom link "/polls/${input.customSlug}" is already used by another poll.`,
    };
  }
  const nowIso = new Date().toISOString();
  const record: ServerPollRecord = {
    ...structuredClone(input),
    customSlug: (input.customSlug || '').trim().toLowerCase().slice(0, 48),
    optionCounts: makeEmptyCounts(input.options),
    totalVotes: 0,
    protectedFromDelete: input.protectedFromDelete !== false,
    archived: Boolean(input.archived),
    revision: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  state.polls[record.id] = record;
  if (!saveState(state, filePath)) {
    delete state.polls[record.id];
    return { ok: false, status: 500, error: 'Failed to save poll to server storage.' };
  }
  emitPollConfigEvent({
    type: 'polls_changed',
    action: 'created',
    pollId: record.id,
    updatedAt: nowIso,
  });
  return { ok: true, poll: structuredClone(record) };
}

export function updatePollInStore(
  pollId: string,
  input: Omit<
    ServerPollRecord,
    'id' | 'optionCounts' | 'totalVotes' | 'revision' | 'createdBy' | 'createdAt' | 'updatedAt'
  >,
  updatedBy: string,
  filePath?: string
): { ok: true; poll: ServerPollRecord } | { ok: false; status: number; error: string } {
  const state = loadState(filePath);
  const existing = state.polls[pollId];
  if (!existing) {
    return { ok: false, status: 404, error: 'Poll no longer exists.' };
  }
  if (globalThis.__tuPollConfigDirtyBlocked) {
    return { ok: false, status: 500, error: 'Poll storage is temporarily locked for integrity recovery.' };
  }
  const nextSlug = (input.customSlug || '').trim().toLowerCase().slice(0, 48);
  if (nextSlug && isCustomSlugTakenInStore(nextSlug, pollId, filePath)) {
    return {
      ok: false,
      status: 409,
      error: `Custom link "/polls/${nextSlug}" is already used by another poll.`,
    };
  }
  const nowIso = new Date().toISOString();
  const nextProtected =
    typeof input.protectedFromDelete === 'boolean'
      ? input.protectedFromDelete
      : existing.protectedFromDelete !== false;

  const updated: ServerPollRecord = {
    ...structuredClone(input),
    id: pollId,
    customSlug: nextSlug,
    optionCounts: makeEmptyCounts(input.options),
    totalVotes: 0,
    protectedFromDelete: nextProtected,
    archived: Boolean(input.archived),
    revision: Math.max(0, Math.floor(existing.revision || 0)) + 1,
    createdBy: existing.createdBy,
    updatedBy: updatedBy.slice(0, 128),
    createdAt: existing.createdAt,
    updatedAt: nowIso,
  };

  state.polls[pollId] = updated;
  if (!saveState(state, filePath)) {
    state.polls[pollId] = existing;
    return { ok: false, status: 500, error: 'Failed to update poll in server storage.' };
  }
  emitPollConfigEvent({
    type: 'polls_changed',
    action: 'updated',
    pollId,
    updatedAt: nowIso,
  });
  return { ok: true, poll: structuredClone(updated) };
}

export function patchPollInStore(
  pollId: string,
  patch: Partial<
    Pick<
      ServerPollRecord,
      'status' | 'pinned' | 'protectedFromDelete' | 'archived' | 'closesAt'
    >
  >,
  updatedBy: string,
  filePath?: string
): { ok: true; poll: ServerPollRecord } | { ok: false; status: number; error: string } {
  const state = loadState(filePath);
  const existing = state.polls[pollId];
  if (!existing) {
    return { ok: false, status: 404, error: 'Poll no longer exists.' };
  }
  if (globalThis.__tuPollConfigDirtyBlocked) {
    return { ok: false, status: 500, error: 'Poll storage is temporarily locked for integrity recovery.' };
  }
  const nowIso = new Date().toISOString();
  const updated: ServerPollRecord = {
    ...existing,
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    ...(patch.pinned !== undefined ? { pinned: Boolean(patch.pinned) } : {}),
    ...(patch.protectedFromDelete !== undefined
      ? { protectedFromDelete: Boolean(patch.protectedFromDelete) }
      : {}),
    ...(patch.archived !== undefined ? { archived: Boolean(patch.archived) } : {}),
    ...(patch.closesAt !== undefined ? { closesAt: sanitizeIso(patch.closesAt, null) } : {}),
    updatedBy: updatedBy.slice(0, 128),
    updatedAt: nowIso,
  };
  state.polls[pollId] = updated;
  if (!saveState(state, filePath)) {
    state.polls[pollId] = existing;
    return { ok: false, status: 500, error: 'Failed to save poll changes.' };
  }
  emitPollConfigEvent({
    type: 'polls_changed',
    action: 'updated',
    pollId,
    updatedAt: nowIso,
  });
  return { ok: true, poll: structuredClone(updated) };
}

export function protectAllPollsInStore(updatedBy: string, filePath?: string): number {
  const state = loadState(filePath);
  if (globalThis.__tuPollConfigDirtyBlocked) return 0;
  let count = 0;
  const nowIso = new Date().toISOString();
  for (const poll of Object.values(state.polls)) {
    if (poll.protectedFromDelete !== true) {
      poll.protectedFromDelete = true;
      poll.updatedBy = updatedBy.slice(0, 128);
      poll.updatedAt = nowIso;
      count += 1;
    }
  }
  if (count > 0) {
    saveState(state, filePath);
    emitPollConfigEvent({
      type: 'polls_changed',
      action: 'protected_all',
      updatedAt: nowIso,
    });
  }
  return count;
}

export function deletePollFromStore(
  pollId: string,
  filePath?: string
): { ok: true; deletedId: string } | { ok: false; status: number; error: string } {
  const state = loadState(filePath);
  const existing = state.polls[pollId];
  if (!existing) {
    return { ok: false, status: 404, error: 'Poll not found.' };
  }
  if (existing.protectedFromDelete !== false) {
    return {
      ok: false,
      status: 403,
      error:
        'This poll is protected from deletion (Never Auto-Delete is ON). Unlock protection first before deleting.',
    };
  }
  if (globalThis.__tuPollConfigDirtyBlocked) {
    return { ok: false, status: 500, error: 'Poll storage is temporarily locked for integrity recovery.' };
  }
  delete state.polls[pollId];
  if (!saveState(state, filePath)) {
    state.polls[pollId] = existing;
    return { ok: false, status: 500, error: 'Failed to delete poll from server storage.' };
  }
  emitPollConfigEvent({
    type: 'polls_changed',
    action: 'deleted',
    pollId,
    updatedAt: new Date().toISOString(),
  });
  return { ok: true, deletedId: pollId };
}

export function seedPollIntoStoreIfMissing(rawPoll: unknown, pollId: string, filePath?: string): boolean {
  if (!POLL_ID_RE.test(pollId)) return false;
  const state = loadState(filePath);
  if (state.polls[pollId] || globalThis.__tuPollConfigDirtyBlocked) return false;
  const normalized = normalizeLoadedPoll(rawPoll, pollId);
  if (!normalized) return false;
  state.polls[normalized.id] = normalized;
  if (!saveState(state, filePath)) {
    delete state.polls[normalized.id];
    return false;
  }
  emitPollConfigEvent({
    type: 'polls_changed',
    action: 'seeded',
    pollId: normalized.id,
    updatedAt: new Date().toISOString(),
  });
  return true;
}
