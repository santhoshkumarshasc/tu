import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  History,
  Image as ImageIcon,
  Link2,
  Lock,
  Minus,
  Palette,
  Pin,
  PinOff,
  Play,
  Plus,
  QrCode,
  RotateCcw,
  Save,
  Shield,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_POLL_DESIGN,
  POLL_DESIGN_PRESETS,
  type CommunityPoll,
  type PollAnimationSpeed,
  type PollBackgroundType,
  type PollButtonAnimation,
  type PollCardStyle,
  type PollDesignConfig,
  type PollOption,
  type PollOptionRadius,
  type PollPatternType,
  type PollResultsVisibility,
  type PollStatus,
  type PollTextTone,
} from '../../types';
import {
  adjustAdminPollOptionVotes,
  createCommunityPoll,
  deleteCommunityPoll,
  extendCommunityPollCloseTime,
  protectAllCommunityPolls,
  resetCommunityPollVotes,
  setCommunityPollStatus,
  toggleCommunityPollArchived,
  toggleCommunityPollDeleteProtection,
  toggleCommunityPollPinned,
  updateCommunityPoll,
} from '../../services/firestoreService';
import {
  applyPendingVoteDelta,
  buildPollBackupJson,
  buildPollResultsCsv,
  canDeletePoll,
  computePreviewPollTallies,
  findLeadingPollOption,
  formatPollCountdown,
  formatRelativeVoteTime,
  reorderPollOptions,
  sanitizeCustomVoteStep,
  type PollVoteActivityItem,
} from '../../utils/pollVoting';
import { normalizePollCustomSlug } from '../../validation/schemas';
import { EmojiPickerButton } from '../EmojiPickerButton';
import { ImageUploadField } from '../ImageUploadField';
import { PollCard } from '../PollCard';
import { PollDiscordAlertCard, announceNewPollToDiscord } from './PollDiscordAlertCard';
import { PollShareQrModal } from './PollShareQrModal';
import { SupabaseVoteDbCard } from './SupabaseVoteDbCard';

interface PollsManagerPanelProps {
  polls: CommunityPoll[];
  onPollVotesChanged?: () => void | Promise<void>;
}

interface PollDraftState {
  editingId: string | null;
  customSlug: string;
  category: string;
  question: string;
  description: string;
  actionLinkLabel: string;
  actionLinkUrl: string;
  options: PollOption[];
  status: PollStatus;
  pinned: boolean;
  allowChangeVote: boolean;
  resultsVisibility: PollResultsVisibility;
  closesAtLocal: string;
  protectedFromDelete: boolean;
  archived: boolean;
  liveUpdateNote: string;
  tagsInput: string;
  notifyDiscordOnUpdate: boolean;
  design: PollDesignConfig;
}

const POLL_TAG_SUGGESTIONS = ['Event', 'Update', 'SMP', 'Season 1', 'Giveaway', 'Rules'];

function parseTagsInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,#]+/)
        .map((t) => t.trim().slice(0, 24))
        .filter(Boolean)
    )
  ).slice(0, 6);
}

function triggerFileDownload(content: string, fileName: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const DEFAULT_OPTION_PALETTE = ['#22C55E', '#38BDF8', '#F59E0B', '#EC4899', '#A855F7', '#EF4444'];

function makeDefaultOption(index: number): PollOption {
  const safeIdx = Math.max(0, index);
  return {
    id: `opt_${Date.now().toString(36)}_${safeIdx + 1}`,
    label: safeIdx === 0 ? 'Option A' : safeIdx === 1 ? 'Option B' : `Option ${safeIdx + 1}`,
    subtitle: '',
    emoji: '',
    imageUrl: '',
    color: DEFAULT_OPTION_PALETTE[safeIdx % DEFAULT_OPTION_PALETTE.length],
  };
}

function toDatetimeLocalValue(date: Date | null): string {
  if (!date) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function createEmptyDraft(): PollDraftState {
  return {
    editingId: null,
    customSlug: '',
    category: 'Community Poll',
    question: '',
    description: '',
    actionLinkLabel: '',
    actionLinkUrl: '',
    options: [
      { id: 'opt_1', label: 'Yes, add it!', subtitle: 'Sounds awesome for Season 1', emoji: '🔥', imageUrl: '', color: '#22C55E' },
      { id: 'opt_2', label: 'Keep it classic', subtitle: 'Prefer current survival balance', emoji: '🛡️', imageUrl: '', color: '#38BDF8' },
    ],
    status: 'active',
    pinned: true,
    allowChangeVote: true,
    resultsVisibility: 'always',
    closesAtLocal: '',
    protectedFromDelete: true,
    archived: false,
    liveUpdateNote: '',
    tagsInput: '',
    notifyDiscordOnUpdate: false,
    design: { ...DEFAULT_POLL_DESIGN },
  };
}

const BUTTON_ANIMATION_OPTIONS: Array<{
  id: PollButtonAnimation;
  label: string;
  desc: string;
}> = [
  { id: 'sheen_sweep', label: 'Sheen Sweep', desc: 'Crisp shimmer light glide' },
  { id: 'pulse_glow', label: 'Neon Glow', desc: 'Soft pulsing color aura' },
  { id: 'slide_fill', label: 'Slide Fill', desc: 'Smooth hover bar sweep' },
  { id: 'bounce_pop', label: 'Bounce Pop', desc: 'Springy hover & tap pop' },
  { id: 'lift_3d', label: '3D Tactile', desc: 'Raised arcade push button' },
];

export const PollsManagerPanel: React.FC<PollsManagerPanelProps> = ({
  polls,
  onPollVotesChanged,
}) => {
  const [filterStatus, setFilterStatus] = useState<'all' | PollStatus | 'archived'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<PollDraftState>(createEmptyDraft);
  const [saving, setSaving] = useState(false);
  const [busyPollId, setBusyPollId] = useState<string | null>(null);
  const [protectingAll, setProtectingAll] = useState(false);
  const [expandedOptImageId, setExpandedOptImageId] = useState<string | null>(null);
  const [copiedPollKey, setCopiedPollKey] = useState<string | null>(null);
  const [shareModalPoll, setShareModalPoll] = useState<CommunityPoll | null>(null);
  const [activityOpenPollId, setActivityOpenPollId] = useState<string | null>(null);
  const [activityByPoll, setActivityByPoll] = useState<Record<string, PollVoteActivityItem[]>>({});
  const [activityLoadingPollId, setActivityLoadingPollId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    pollId: string;
    type: 'reset' | 'delete';
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [voteStepByPoll, setVoteStepByPoll] = useState<Record<string, string>>({});
  const [customStepOpenByPoll, setCustomStepOpenByPoll] = useState<Record<string, boolean>>({});
  const [pendingVoteDeltasByPoll, setPendingVoteDeltasByPoll] = useState<
    Record<string, Record<string, number>>
  >({});
  const [savingVotesPollId, setSavingVotesPollId] = useState<string | null>(null);

  const stageOptionVoteChange = (
    poll: CommunityPoll,
    opt: PollOption,
    direction: 1 | -1
  ) => {
    const step = sanitizeCustomVoteStep(voteStepByPoll[poll.id] ?? '1');
    const rawDelta = direction * step;
    const baseCount = poll.optionCounts[opt.id] ?? 0;

    setErrorMessage(null);
    setStatusMessage(null);
    setPendingVoteDeltasByPoll((prev) => {
      const currentPollPending = prev[poll.id] ?? {};
      const nextPollPending = applyPendingVoteDelta(currentPollPending, opt.id, rawDelta, baseCount);
      if (nextPollPending === currentPollPending) {
        return prev;
      }
      const next = { ...prev };
      if (Object.keys(nextPollPending).length === 0) {
        delete next[poll.id];
      } else {
        next[poll.id] = nextPollPending;
      }
      return next;
    });
  };

  const discardPendingVoteChanges = (pollId: string) => {
    setPendingVoteDeltasByPoll((prev) => {
      if (!(pollId in prev)) return prev;
      const next = { ...prev };
      delete next[pollId];
      return next;
    });
    setErrorMessage(null);
  };

  const handleSavePollVoteChanges = async (poll: CommunityPoll) => {
    const pollPending = pendingVoteDeltasByPoll[poll.id];
    if (!pollPending) return;
    const entries = Object.entries(pollPending).filter(([, delta]) => delta !== 0);
    if (entries.length === 0) return;

    setSavingVotesPollId(poll.id);
    setErrorMessage(null);
    setStatusMessage(null);

    const validOptionIds = poll.options.map((o) => o.id);
    const labelById = new Map(poll.options.map((o) => [o.id, o.label]));
    const appliedParts: string[] = [];
    const remainingPending: Record<string, number> = { ...pollPending };
    let firstError: string | null = null;
    let appliedAny = false;

    try {
      for (const [optId, delta] of entries) {
        try {
          const res = await adjustAdminPollOptionVotes(poll.id, optId, delta, validOptionIds);
          delete remainingPending[optId];
          appliedAny = true;
          const label = labelById.get(optId) || optId;
          if (res.appliedDelta > 0) {
            appliedParts.push(`+${res.appliedDelta} to "${label}"`);
          } else if (res.appliedDelta < 0) {
            appliedParts.push(`${res.appliedDelta} from "${label}"`);
          } else {
            appliedParts.push(`"${label}" already at 0`);
          }
        } catch (err) {
          if (!firstError) {
            firstError = err instanceof Error ? err.message : 'Unable to save vote changes.';
          }
        }
      }

      setPendingVoteDeltasByPoll((prev) => {
        const next = { ...prev };
        if (Object.keys(remainingPending).length === 0) {
          delete next[poll.id];
        } else {
          next[poll.id] = remainingPending;
        }
        return next;
      });

      if (appliedAny) {
        await onPollVotesChanged?.();
      }

      if (firstError) {
        setErrorMessage(
          appliedParts.length > 0
            ? `Saved ${appliedParts.join(', ')}, but remaining changes failed: ${firstError}`
            : firstError
        );
      } else if (appliedParts.length > 0) {
        setStatusMessage(`Saved vote changes: ${appliedParts.join(', ')}.`);
      }
    } finally {
      setSavingVotesPollId(null);
    }
  };

  const copyShareUrl = (slugOrId: string) => {
    const cleanKey = (slugOrId || '').trim();
    if (!cleanKey) return;
    const url = `${window.location.origin}/polls/${encodeURIComponent(cleanKey)}`;
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url).then(() => {
        setCopiedPollKey(cleanKey);
        window.setTimeout(() => setCopiedPollKey((prev) => (prev === cleanKey ? null : prev)), 1800);
      });
    }
  };

  const stats = useMemo(() => {
    let active = 0;
    let closed = 0;
    let draftCount = 0;
    let archivedCount = 0;
    let protectedCount = 0;
    let totalVotes = 0;
    for (const p of polls) {
      if (p.archived) archivedCount += 1;
      else if (p.status === 'active') active += 1;
      else if (p.status === 'closed') closed += 1;
      else draftCount += 1;
      if (p.protectedFromDelete !== false) protectedCount += 1;
      totalVotes += p.totalVotes;
    }
    return {
      total: polls.length,
      active,
      closed,
      draftCount,
      archivedCount,
      protectedCount,
      unprotectedCount: Math.max(0, polls.length - protectedCount),
      totalVotes,
    };
  }, [polls]);

  const filteredPolls = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return polls.filter((poll) => {
      if (filterStatus === 'archived') {
        if (!poll.archived) return false;
      } else if (filterStatus !== 'all') {
        if (poll.archived || poll.status !== filterStatus) return false;
      }
      if (!q) return true;
      return (
        poll.question.toLowerCase().includes(q) ||
        poll.category.toLowerCase().includes(q) ||
        (poll.tags || []).some((t) => t.toLowerCase().includes(q)) ||
        poll.options.some((o) => o.label.toLowerCase().includes(q))
      );
    });
  }, [polls, filterStatus, searchTerm]);

  const previewPoll: CommunityPoll = useMemo(() => {
    const existing = draft.editingId ? polls.find((p) => p.id === draft.editingId) : null;
    const optionCounts: Record<string, number> = {};
    let totalVotes = 0;
    for (const opt of draft.options) {
      const val = existing ? existing.optionCounts[opt.id] ?? 0 : 0;
      optionCounts[opt.id] = val;
      totalVotes += val;
    }
    return {
      id: draft.editingId || 'preview_poll',
      customSlug: normalizePollCustomSlug(draft.customSlug),
      category: draft.category.trim() || 'Community Poll',
      question: draft.question.trim() || 'Which event should we host this weekend?',
      description:
        draft.description.trim() ||
        'Vote below — 1 vote per IP address. Results update in real time.',
      actionLinkLabel: draft.actionLinkLabel.trim(),
      actionLinkUrl: draft.actionLinkUrl.trim(),
      options: draft.options.map((o, idx) => ({
        ...o,
        label: o.label.trim() || `Option ${idx + 1}`,
      })),
      optionCounts,
      totalVotes,
      status: draft.status,
      pinned: draft.pinned,
      allowChangeVote: draft.allowChangeVote,
      resultsVisibility: draft.resultsVisibility,
      closesAt: draft.closesAtLocal ? new Date(draft.closesAtLocal) : null,
      protectedFromDelete: draft.protectedFromDelete,
      archived: draft.archived,
      liveUpdateNote: draft.liveUpdateNote.trim(),
      tags: parseTagsInput(draft.tagsInput),
      design: draft.design,
      createdBy: 'admin',
      updatedBy: 'admin',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }, [draft, polls]);

  const openNewEditor = () => {
    setDraft(createEmptyDraft());
    setErrorMessage(null);
    setStatusMessage(null);
    setEditorOpen(true);
  };

  const openEditEditor = (poll: CommunityPoll) => {
    setDraft({
      editingId: poll.id,
      customSlug: poll.customSlug || '',
      category: poll.category,
      question: poll.question,
      description: poll.description,
      actionLinkLabel: poll.actionLinkLabel || '',
      actionLinkUrl: poll.actionLinkUrl || '',
      options: poll.options.map((o) => ({
        ...o,
        subtitle: o.subtitle || '',
        emoji: o.emoji || '',
        imageUrl: o.imageUrl || '',
      })),
      status: poll.status,
      pinned: poll.pinned,
      allowChangeVote: poll.allowChangeVote,
      resultsVisibility: poll.resultsVisibility,
      closesAtLocal: toDatetimeLocalValue(poll.closesAt),
      protectedFromDelete: poll.protectedFromDelete !== false,
      archived: Boolean(poll.archived),
      liveUpdateNote: poll.liveUpdateNote || '',
      tagsInput: (poll.tags || []).join(', '),
      notifyDiscordOnUpdate: false,
      design: { ...DEFAULT_POLL_DESIGN, ...poll.design },
    });
    setExpandedOptImageId(null);
    setErrorMessage(null);
    setStatusMessage(null);
    setEditorOpen(true);
  };

  const duplicatePollToEditor = (poll: CommunityPoll) => {
    setDraft({
      editingId: null,
      customSlug: poll.customSlug ? `${poll.customSlug}-copy`.slice(0, 48) : '',
      category: poll.category,
      question: `${poll.question} (Copy)`.slice(0, 240),
      description: poll.description,
      actionLinkLabel: poll.actionLinkLabel || '',
      actionLinkUrl: poll.actionLinkUrl || '',
      options: poll.options.map((o, idx) => ({
        id: `opt_${Date.now().toString(36)}_${idx + 1}`,
        label: o.label,
        subtitle: o.subtitle || '',
        emoji: o.emoji || '',
        imageUrl: o.imageUrl || '',
        color: o.color,
      })),
      status: 'active',
      pinned: poll.pinned,
      allowChangeVote: poll.allowChangeVote,
      resultsVisibility: poll.resultsVisibility,
      closesAtLocal: '',
      protectedFromDelete: true,
      archived: false,
      liveUpdateNote: '',
      tagsInput: (poll.tags || []).join(', '),
      notifyDiscordOnUpdate: false,
      design: { ...DEFAULT_POLL_DESIGN, ...poll.design },
    });
    setExpandedOptImageId(null);
    setErrorMessage(null);
    setStatusMessage('Loaded a duplicate poll into the studio. Customize and click Publish Poll.');
    setEditorOpen(true);
  };

  const updateDesign = <K extends keyof PollDesignConfig>(key: K, value: PollDesignConfig[K]) => {
    setDraft((prev) => ({
      ...prev,
      design: { ...prev.design, [key]: value },
    }));
  };

  const updateOption = (index: number, patch: Partial<PollOption>) => {
    setDraft((prev) => ({
      ...prev,
      options: prev.options.map((opt, idx) => (idx === index ? { ...opt, ...patch } : opt)),
    }));
  };

  const moveOption = (fromIndex: number, toIndex: number) => {
    setDraft((prev) => ({
      ...prev,
      options: reorderPollOptions(prev.options, fromIndex, toIndex),
    }));
  };

  const addOption = () => {
    if (draft.options.length >= 10) return;
    setDraft((prev) => ({
      ...prev,
      options: [...prev.options, makeDefaultOption(prev.options.length)],
    }));
  };

  const removeOption = (index: number) => {
    if (draft.options.length <= 2) return;
    setDraft((prev) => ({
      ...prev,
      options: prev.options.filter((_, idx) => idx !== index),
    }));
  };

  const handleSavePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    setSaving(true);
    try {
      const closesAtDate = draft.closesAtLocal ? new Date(draft.closesAtLocal) : null;
      const validClosesAt =
        closesAtDate && !Number.isNaN(closesAtDate.getTime()) ? closesAtDate : null;

      const payload = {
        customSlug: normalizePollCustomSlug(draft.customSlug),
        category: draft.category,
        question: draft.question,
        description: draft.description,
        actionLinkLabel: draft.actionLinkLabel.trim(),
        actionLinkUrl: draft.actionLinkUrl.trim(),
        options: draft.options,
        status: draft.status,
        pinned: draft.pinned,
        allowChangeVote: draft.allowChangeVote,
        resultsVisibility: draft.resultsVisibility,
        closesAt: validClosesAt,
        protectedFromDelete: draft.protectedFromDelete,
        archived: draft.archived,
        liveUpdateNote: draft.liveUpdateNote.trim(),
        tags: parseTagsInput(draft.tagsInput),
        design: draft.design,
      };

      if (draft.editingId) {
        const res = await updateCommunityPoll(draft.editingId, payload);
        await onPollVotesChanged?.();
        if (draft.notifyDiscordOnUpdate && payload.status === 'active') {
          void announceNewPollToDiscord({
            pollId: draft.editingId,
            slug: payload.customSlug || undefined,
            question: payload.question.trim(),
            options: payload.options.map((o) => o.label.trim()).filter(Boolean),
            isUpdate: true,
            updateNote: payload.liveUpdateNote || undefined,
          });
        }
        setStatusMessage(
          `Updated live poll "${draft.question.trim()}" (rev ${res.revision}) · ${res.totalVotesPreserved.toLocaleString()} existing vote(s) preserved.`
        );
      } else {
        const created = await createCommunityPoll(payload);
        await onPollVotesChanged?.();
        if (payload.status === 'active') {
          void announceNewPollToDiscord({
            pollId: created.id,
            slug: payload.customSlug || undefined,
            question: payload.question.trim(),
            options: payload.options.map((o) => o.label.trim()).filter(Boolean),
          });
        }
        setStatusMessage(
          `Published new poll "${draft.question.trim()}"${
            payload.protectedFromDelete ? ' with Never Auto-Delete protection ON' : ''
          }.`
        );
      }
      setEditorOpen(false);
      setExpandedOptImageId(null);
      setDraft(createEmptyDraft());
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save poll.');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusToggle = async (poll: CommunityPoll, nextStatus: PollStatus) => {
    setBusyPollId(poll.id);
    setErrorMessage(null);
    try {
      await setCommunityPollStatus(poll.id, nextStatus);
      await onPollVotesChanged?.();
      setStatusMessage(`Marked "${poll.question}" as ${nextStatus}.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to update poll status.');
    } finally {
      setBusyPollId(null);
    }
  };

  const handlePinToggle = async (poll: CommunityPoll) => {
    setBusyPollId(poll.id);
    setErrorMessage(null);
    try {
      await toggleCommunityPollPinned(poll.id, !poll.pinned);
      await onPollVotesChanged?.();
      setStatusMessage(
        !poll.pinned
          ? `Pinned "${poll.question}" to the Homepage showcase.`
          : `Unpinned "${poll.question}" from the Homepage showcase.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to update pin status.');
    } finally {
      setBusyPollId(null);
    }
  };

  const handleProtectToggle = async (poll: CommunityPoll) => {
    const nextProtected = poll.protectedFromDelete !== true;
    setBusyPollId(poll.id);
    setErrorMessage(null);
    try {
      await toggleCommunityPollDeleteProtection(poll.id, nextProtected);
      await onPollVotesChanged?.();
      setStatusMessage(
        nextProtected
          ? `Locked Never Auto-Delete protection on "${poll.question}".`
          : `Unlocked delete protection on "${poll.question}". You can re-lock it anytime.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to update delete protection.');
    } finally {
      setBusyPollId(null);
    }
  };

  const handleProtectAllPolls = async () => {
    setProtectingAll(true);
    setErrorMessage(null);
    try {
      const count = await protectAllCommunityPolls(polls);
      await onPollVotesChanged?.();
      setStatusMessage(
        count > 0
          ? `Enabled Never Auto-Delete protection on ${count} poll${count === 1 ? '' : 's'}.`
          : 'All polls are already delete-protected.'
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to protect all polls.');
    } finally {
      setProtectingAll(false);
    }
  };

  const handleArchiveToggle = async (poll: CommunityPoll) => {
    const nextArchived = !poll.archived;
    setBusyPollId(poll.id);
    setErrorMessage(null);
    try {
      await toggleCommunityPollArchived(poll.id, nextArchived);
      await onPollVotesChanged?.();
      setStatusMessage(
        nextArchived
          ? `Archived "${poll.question}" safely — all votes and results are kept forever.`
          : `Restored "${poll.question}" from archive.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to update archive status.');
    } finally {
      setBusyPollId(null);
    }
  };

  const handleExtendDeadline = async (poll: CommunityPoll, hoursToAdd: number | null) => {
    setBusyPollId(poll.id);
    setErrorMessage(null);
    try {
      if (hoursToAdd === null) {
        await extendCommunityPollCloseTime(poll.id, null, true);
        await onPollVotesChanged?.();
        setStatusMessage(`Removed expiry from "${poll.question}" — it stays live until you close it.`);
      } else {
        const baseMs =
          poll.closesAt && poll.closesAt.getTime() > Date.now()
            ? poll.closesAt.getTime()
            : Date.now();
        const nextDate = new Date(baseMs + hoursToAdd * 3_600_000);
        await extendCommunityPollCloseTime(poll.id, nextDate, true);
        await onPollVotesChanged?.();
        setStatusMessage(
          `Extended "${poll.question}" by +${hoursToAdd >= 24 ? `${Math.round(hoursToAdd / 24)}d` : `${hoursToAdd}h`} (live & saved).`
        );
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to update poll deadline.');
    } finally {
      setBusyPollId(null);
    }
  };

  const handleExportPollCsv = (poll: CommunityPoll) => {
    const csv = buildPollResultsCsv(poll);
    const safeKey = (poll.customSlug?.trim() || poll.id).replace(/[^a-zA-Z0-9_-]/g, '_');
    triggerFileDownload(csv, `poll-${safeKey}-results.csv`, 'text/csv;charset=utf-8;');
    setStatusMessage(`Exported CSV results for "${poll.question}".`);
  };

  const handleExportAllJson = () => {
    if (polls.length === 0) return;
    const json = buildPollBackupJson(polls);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(json, `polls-backup-${stamp}.json`, 'application/json;charset=utf-8;');
    setStatusMessage(`Downloaded full backup JSON for ${polls.length} poll${polls.length === 1 ? '' : 's'}.`);
  };

  const handleToggleActivity = async (pollId: string) => {
    if (activityOpenPollId === pollId) {
      setActivityOpenPollId(null);
      return;
    }
    setActivityOpenPollId(pollId);
    setActivityLoadingPollId(pollId);
    try {
      const resp = await fetch(`/api/polls/votes?pollId=${encodeURIComponent(pollId)}&limit=25`, {
        cache: 'no-store',
      });
      if (resp.ok) {
        const data = (await resp.json()) as { votes?: PollVoteActivityItem[] };
        setActivityByPoll((prev) => ({
          ...prev,
          [pollId]: Array.isArray(data.votes) ? data.votes : [],
        }));
      }
    } catch {
      setActivityByPoll((prev) => ({ ...prev, [pollId]: prev[pollId] || [] }));
    } finally {
      setActivityLoadingPollId((prev) => (prev === pollId ? null : prev));
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmAction) return;
    const { pollId, type } = confirmAction;
    setBusyPollId(pollId);
    setConfirmAction(null);
    setErrorMessage(null);
    try {
      if (type === 'reset') {
        await resetCommunityPollVotes(pollId);
        discardPendingVoteChanges(pollId);
        await onPollVotesChanged?.();
        setStatusMessage('Cleared all votes and reset poll tallies to 0.');
      } else {
        await deleteCommunityPoll(pollId);
        discardPendingVoteChanges(pollId);
        await onPollVotesChanged?.();
        if (draft.editingId === pollId) {
          setEditorOpen(false);
          setDraft(createEmptyDraft());
        }
        setStatusMessage('Deleted poll permanently.');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : `Failed to ${type} poll.`);
    } finally {
      setBusyPollId(null);
    }
  };

  const cardClass =
    'bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 sm:p-6 shadow-[0_6px_0_var(--ink-color)] space-y-5';
  const inputClass =
    'w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-600';
  const labelClass =
    'block text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5';
  const headingClass =
    'font-poster text-2xl sm:text-3xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-none';

  return (
    <div className="space-y-6">
      {/* Top Toolbar & Summary Stats */}
      <div className={cardClass}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className={headingClass}>Community Poll Studio</h2>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1.5 flex flex-wrap items-center gap-2">
              <span className="font-mono tabular-nums">{stats.total} Total Polls</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-bold">
                {stats.active} Live
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{stats.closed} Closed</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{stats.archivedCount} Archived</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-bold">
                <ShieldCheck className="w-3.5 h-3.5" />
                {stats.protectedCount}/{stats.total} Protected
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums font-bold">
                {stats.totalVotes.toLocaleString()} Total Votes
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {stats.unprotectedCount > 0 && (
              <button
                type="button"
                disabled={protectingAll}
                onClick={() => void handleProtectAllPolls()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 site-btn-radius border-2 border-emerald-700 dark:border-emerald-500 bg-emerald-50 dark:bg-emerald-950/60 text-xs font-extrabold uppercase text-emerald-900 dark:text-emerald-200 hover:opacity-85 disabled:opacity-50 cursor-pointer"
                title="Lock Never Auto-Delete protection on all existing polls"
              >
                <ShieldCheck className="w-4 h-4" />
                {protectingAll ? 'Locking...' : `Protect All (${stats.unprotectedCount})`}
              </button>
            )}

            {polls.length > 0 && (
              <button
                type="button"
                onClick={handleExportAllJson}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-85 cursor-pointer"
                title="Download full JSON backup of all polls and results"
              >
                <Download className="w-4 h-4" />
                Backup JSON
              </button>
            )}

            {editorOpen ? (
              <button
                type="button"
                onClick={() => {
                  setEditorOpen(false);
                  setDraft(createEmptyDraft());
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-85"
              >
                <X className="w-4 h-4" />
                Close Studio
              </button>
            ) : (
              <button
                type="button"
                onClick={openNewEditor}
                className="inline-flex items-center gap-2 px-5 py-2.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 transition-transform"
              >
                <Plus className="w-4 h-4" />
                Create Custom Poll
              </button>
            )}
          </div>
        </div>
      </div>

      {statusMessage && (
        <div className="flex items-center gap-2.5 site-card-radius border-2 site-ink-border bg-emerald-50 dark:bg-emerald-950/60 px-4 py-3 text-xs sm:text-sm font-bold text-emerald-900 dark:text-emerald-200 shadow-[0_4px_0_var(--ink-color)]">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="site-card-radius border-2 site-ink-border bg-rose-50 dark:bg-rose-950/60 px-4 py-3 text-xs sm:text-sm font-bold text-rose-900 dark:text-rose-200 shadow-[0_4px_0_var(--ink-color)]">
          {errorMessage}
        </div>
      )}

      {/* SEPARATE POLL ALERT DISCORD CONFIG */}
      <PollDiscordAlertCard />

      {/* SUPABASE VOTING DATABASE STATUS & SYNC */}
      <SupabaseVoteDbCard onSynced={onPollVotesChanged} />

      {/* POLL CREATOR / CUSTOM DESIGN EDITOR + LIVE INTERACTIVE PREVIEW */}
      {editorOpen && (
        <form onSubmit={handleSavePoll} noValidate className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Studio Form */}
          <div className="lg:col-span-7 space-y-6">
            {/* 1. Question & Options */}
            <div className={cardClass}>
              <div className="flex items-center justify-between gap-2">
                <h3 className={headingClass}>
                  {draft.editingId ? 'Update Live Poll & Options' : '1. Poll Question & Options'}
                </h3>
                <span className="text-xs font-mono font-bold text-zinc-500 dark:text-zinc-400">
                  {draft.options.length}/10 Options
                </span>
              </div>

              {draft.editingId && (
                <div className="site-card-radius border-2 border-emerald-600/50 bg-emerald-50 dark:bg-emerald-950/40 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-emerald-900 dark:text-emerald-200">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      Live Update Mode · Existing Votes Preserved
                    </span>
                    <span className="font-mono text-xs font-bold text-emerald-800 dark:text-emerald-300">
                      {previewPoll.totalVotes.toLocaleString()} vote(s) safe
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-900/80 dark:text-emerald-200/80">
                    Edits push live to all viewers immediately. Reordering options or editing labels, images, design, and deadline keeps all votes intact.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center pt-1">
                    <div className="sm:col-span-8">
                      <input
                        type="text"
                        maxLength={160}
                        value={draft.liveUpdateNote}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, liveUpdateNote: e.target.value }))
                        }
                        placeholder="Optional update note shown on poll (e.g. Extended voting +24h)"
                        className="w-full site-btn-radius border border-emerald-600/40 bg-white dark:bg-[#1B1317] px-3 py-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500"
                      />
                    </div>
                    <label className="sm:col-span-4 inline-flex items-center gap-2 text-[11px] font-bold text-emerald-950 dark:text-emerald-100 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.notifyDiscordOnUpdate}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, notifyDiscordOnUpdate: e.target.checked }))
                        }
                        className="w-4 h-4 accent-emerald-600"
                      />
                      Announce update to Discord
                    </label>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>Category Label</label>
                  <input
                    type="text"
                    maxLength={40}
                    value={draft.category}
                    onChange={(e) => setDraft((p) => ({ ...p, category: e.target.value }))}
                    placeholder="e.g. Weekend Event"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Status</label>
                  <select
                    value={draft.status}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, status: e.target.value as PollStatus }))
                    }
                    className={inputClass}
                  >
                    <option value="active">Live / Active (Public)</option>
                    <option value="closed">Closed (Results Public)</option>
                    <option value="draft">Draft (Admin Only)</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                      Poll Question (Press Enter for next line)
                    </label>
                    <EmojiPickerButton
                      title="Add emoji to poll question"
                      onSelect={(emoji) =>
                        setDraft((p) => ({
                          ...p,
                          question: `${p.question}${p.question ? ' ' : ''}${emoji}`.slice(0, 240),
                        }))
                      }
                    />
                  </div>
                  <textarea
                    rows={2}
                    maxLength={240}
                    required
                    value={draft.question}
                    onChange={(e) => setDraft((p) => ({ ...p, question: e.target.value }))}
                    placeholder={'What should we add next\nin Tamil Ulagam SMP Season 1?'}
                    className={`${inputClass} resize-y leading-snug`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                      Description (Optional · Enter for next line)
                    </label>
                    <EmojiPickerButton
                      title="Add emoji to description"
                      onSelect={(emoji) =>
                        setDraft((p) => ({
                          ...p,
                          description: `${p.description}${p.description ? ' ' : ''}${emoji}`.slice(0, 600),
                        }))
                      }
                    />
                  </div>
                  <textarea
                    rows={3}
                    maxLength={600}
                    value={draft.description}
                    onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))}
                    placeholder={'Add context or rules for voters.\nPress Enter to move to a new line.'}
                    className={`${inputClass} resize-y leading-relaxed`}
                  />
                </div>

                {/* Custom Poll Link Slug & Optional Action Link */}
                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-zinc-900/15 dark:border-zinc-700">
                  <div className="sm:col-span-2 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 inline-flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5 site-accent-text" />
                        Custom Poll Link (Optional)
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            customSlug: normalizePollCustomSlug(p.question || p.category || 'community-poll'),
                          }))
                        }
                        className="text-[11px] font-bold site-accent-text hover:underline cursor-pointer"
                      >
                        Auto-generate from question
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 flex items-center site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] overflow-hidden">
                        <span className="px-3 py-2 text-xs font-mono font-bold text-zinc-500 dark:text-zinc-400 border-r border-zinc-900/15 dark:border-zinc-700 shrink-0">
                          /polls/
                        </span>
                        <input
                          type="text"
                          maxLength={48}
                          value={draft.customSlug}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              customSlug: e.target.value
                                .toLowerCase()
                                .replace(/[^a-z0-9-]/g, '-'),
                            }))
                          }
                          onBlur={() =>
                            setDraft((p) => ({
                              ...p,
                              customSlug: normalizePollCustomSlug(p.customSlug),
                            }))
                          }
                          placeholder="weekend-event-vote"
                          className="w-full bg-transparent px-3 py-2 text-xs font-mono font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none"
                        />
                      </div>
                      {(normalizePollCustomSlug(draft.customSlug) || draft.editingId) && (
                        <button
                          type="button"
                          onClick={() =>
                            copyShareUrl(normalizePollCustomSlug(draft.customSlug) || draft.editingId || '')
                          }
                          className="inline-flex items-center gap-1 px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[11px] font-extrabold uppercase text-zinc-800 dark:text-zinc-100 cursor-pointer shrink-0"
                        >
                          {copiedPollKey === (normalizePollCustomSlug(draft.customSlug) || draft.editingId) ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copy
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className={labelClass}>Custom Button Link Label (Optional)</label>
                    <input
                      type="text"
                      maxLength={40}
                      value={draft.actionLinkLabel}
                      onChange={(e) => setDraft((p) => ({ ...p, actionLinkLabel: e.target.value }))}
                      placeholder="e.g. Join Event Discord"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Custom Button Link URL (Optional)</label>
                    <input
                      type="text"
                      maxLength={300}
                      value={draft.actionLinkUrl}
                      onChange={(e) => setDraft((p) => ({ ...p, actionLinkUrl: e.target.value }))}
                      placeholder="https://... or /smp"
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>

              {/* Options List */}
              <div className="space-y-3 pt-2 border-t border-zinc-900/15 dark:border-zinc-700">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                    Voting Choices, Emojis &amp; Custom Images
                  </label>
                  <button
                    type="button"
                    disabled={draft.options.length >= 10}
                    onClick={addOption}
                    className="inline-flex items-center gap-1 px-3 py-1.5 site-btn-radius site-accent-bg border border-black/30 text-[11px] font-extrabold uppercase text-white disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Option
                  </button>
                </div>

                <div className="space-y-2.5">
                  {draft.options.map((opt, idx) => {
                    const imgOpen = expandedOptImageId === opt.id;
                    return (
                      <div
                        key={opt.id}
                        className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-3 space-y-2.5"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
                          <div className="sm:col-span-5 space-y-1">
                            <textarea
                              rows={1}
                              maxLength={140}
                              value={opt.label}
                              onChange={(e) => updateOption(idx, { label: e.target.value })}
                              placeholder={`Option ${idx + 1} label (Enter for new line)`}
                              className="w-full site-btn-radius border border-zinc-900/20 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-1.5 text-xs font-bold text-zinc-900 dark:text-zinc-100 resize-y leading-snug"
                            />
                          </div>
                          <div className="sm:col-span-4 space-y-1">
                            <textarea
                              rows={1}
                              maxLength={200}
                              value={opt.subtitle || ''}
                              onChange={(e) => updateOption(idx, { subtitle: e.target.value })}
                              placeholder="Subtitle (optional · Enter for new line)"
                              className="w-full site-btn-radius border border-zinc-900/20 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-1.5 text-xs text-zinc-800 dark:text-zinc-200 resize-y leading-snug"
                            />
                          </div>
                          <div className="sm:col-span-3 flex items-center justify-end gap-1.5 pt-0.5">
                            <EmojiPickerButton
                              mode="badge"
                              selectedEmoji={opt.emoji || ''}
                              title="Pick option emoji icon"
                              onSelect={(emoji) => updateOption(idx, { emoji })}
                              onClear={() => updateOption(idx, { emoji: '' })}
                              buttonClassName="w-8 h-8 site-btn-radius border border-zinc-900/25 dark:border-zinc-600 bg-white dark:bg-[#1B1317] flex items-center justify-center hover:opacity-85 cursor-pointer shrink-0"
                            />
                            <button
                              type="button"
                              onClick={() => setExpandedOptImageId(imgOpen ? null : opt.id)}
                              title="Upload or link custom option image"
                              className={`w-8 h-8 site-btn-radius border flex items-center justify-center cursor-pointer shrink-0 overflow-hidden ${
                                opt.imageUrl
                                  ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/60'
                                  : 'border-zinc-900/25 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-zinc-600 dark:text-zinc-300'
                              }`}
                            >
                              {opt.imageUrl ? (
                                <img
                                  src={opt.imageUrl}
                                  alt=""
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <ImageIcon className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <label
                              className="w-8 h-8 site-btn-radius border-2 site-ink-border shrink-0 cursor-pointer relative overflow-hidden"
                              style={{ backgroundColor: opt.color }}
                              title="Option accent color"
                            >
                              <input
                                type="color"
                                value={opt.color}
                                onChange={(e) =>
                                  updateOption(idx, { color: e.target.value.toUpperCase() })
                                }
                                className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                              />
                            </label>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveOption(idx, idx - 1)}
                              aria-label="Move option up"
                              title="Move option up (preserves votes)"
                              className="p-1.5 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-700 rounded disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === draft.options.length - 1}
                              onClick={() => moveOption(idx, idx + 1)}
                              aria-label="Move option down"
                              title="Move option down (preserves votes)"
                              className="p-1.5 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-700 rounded disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={draft.options.length <= 2}
                              onClick={() => removeOption(idx)}
                              aria-label="Remove option"
                              className="p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded disabled:opacity-30 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {imgOpen && (
                          <div className="pt-2 border-t border-zinc-900/10 dark:border-zinc-700">
                            <ImageUploadField
                              label={`Option ${idx + 1} Custom Image (Overrides Emoji Icon)`}
                              value={opt.imageUrl || ''}
                              onChange={(url) => updateOption(idx, { imageUrl: url })}
                              placeholder="https://... or upload small icon PNG/JPG/WEBP"
                              previewShape="square"
                              compact
                              compressOptions={{
                                maxWidth: 160,
                                maxHeight: 160,
                                quality: 0.72,
                                maxDataUrlLength: 42_000,
                              }}
                              localHintText="Auto-compressed icon stored directly on this option"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Voting Settings */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-zinc-900/15 dark:border-zinc-700">
                <div>
                  <label className={labelClass}>Results Visibility</label>
                  <select
                    value={draft.resultsVisibility}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        resultsVisibility: e.target.value as PollResultsVisibility,
                      }))
                    }
                    className={inputClass}
                  >
                    <option value="always">Always Show Live Percentages</option>
                    <option value="after_vote">Reveal Only After User Votes</option>
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Auto-Close Date/Time (Optional)</label>
                  <input
                    type="datetime-local"
                    value={draft.closesAtLocal}
                    onChange={(e) => setDraft((p) => ({ ...p, closesAtLocal: e.target.value }))}
                    className={inputClass}
                  />
                </div>
                <div className="sm:col-span-2 space-y-1.5">
                  <label className={labelClass}>Tags (Optional · comma-separated, up to 6)</label>
                  <input
                    type="text"
                    maxLength={140}
                    value={draft.tagsInput}
                    onChange={(e) => setDraft((p) => ({ ...p, tagsInput: e.target.value }))}
                    placeholder="e.g. Event, Season 1, SMP"
                    className={inputClass}
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    {POLL_TAG_SUGGESTIONS.map((tag) => {
                      const currentTags = parseTagsInput(draft.tagsInput);
                      const hasTag = currentTags.some((t) => t.toLowerCase() === tag.toLowerCase());
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            const nextTags = hasTag
                              ? currentTags.filter((t) => t.toLowerCase() !== tag.toLowerCase())
                              : [...currentTags, tag].slice(0, 6);
                            setDraft((p) => ({ ...p, tagsInput: nextTags.join(', ') }));
                          }}
                          className={`px-2 py-0.5 site-btn-radius border text-[10px] font-bold uppercase cursor-pointer ${
                            hasTag
                              ? 'site-accent-bg text-white border-black/30'
                              : 'border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-zinc-700 dark:text-zinc-300'
                          }`}
                        >
                          #{tag}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="sm:col-span-2 flex flex-wrap gap-x-6 gap-y-2.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-4 py-3">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.protectedFromDelete}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, protectedFromDelete: e.target.checked }))
                      }
                      className="w-4 h-4 accent-emerald-600"
                    />
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Never Auto-Delete (Lock against deletion)
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.pinned}
                      onChange={(e) => setDraft((p) => ({ ...p, pinned: e.target.checked }))}
                      className="w-4 h-4 accent-emerald-600"
                    />
                    Feature on Homepage Polls Section
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.allowChangeVote}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, allowChangeVote: e.target.checked }))
                      }
                      className="w-4 h-4 accent-emerald-600"
                    />
                    Allow Voters to Switch Choice
                  </label>
                </div>
              </div>
            </div>

            {/* 2. Custom Card Design & Presets */}
            <div className={cardClass}>
              <div>
                <h3 className={`${headingClass} inline-flex items-center gap-2`}>
                  <Palette className="w-6 h-6 site-accent-text" />
                  2. Custom Design &amp; Theme Presets
                </h3>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                  Apply a curated card preset or customize frame style, button corners, and contrast tone.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {POLL_DESIGN_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        design: {
                          ...preset.design,
                          bgImageUrl: prev.design.bgImageUrl,
                          bannerImageUrl: prev.design.bannerImageUrl || '',
                        },
                      }))
                    }
                    className="text-left p-3 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] hover:-translate-y-0.5 transition-transform space-y-1.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-4 h-4 rounded-full border border-black/25"
                        style={{ backgroundColor: preset.design.bgColor1 }}
                      />
                      <span
                        className="w-4 h-4 rounded-full border border-black/25"
                        style={{ backgroundColor: preset.design.bgColor2 }}
                      />
                      <span
                        className="w-4 h-4 rounded-full border border-black/25"
                        style={{ backgroundColor: preset.design.accentColor }}
                      />
                    </div>
                    <p className="text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100">
                      {preset.label}
                    </p>
                    <p className="text-[10px] text-zinc-500 dark:text-zinc-400 leading-tight">
                      {preset.subtitle}
                    </p>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-zinc-900/15 dark:border-zinc-700">
                <div>
                  <label className={labelClass}>Card Frame Style</label>
                  <select
                    value={draft.design.cardStyle}
                    onChange={(e) =>
                      updateDesign('cardStyle', e.target.value as PollCardStyle)
                    }
                    className={inputClass}
                  >
                    <option value="poster">Poster Frame</option>
                    <option value="glass">Frosted Glass</option>
                    <option value="neon_frame">Neon Glow Frame</option>
                    <option value="minimal">Clean Minimal</option>
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Option Button Shape</label>
                  <select
                    value={draft.design.optionRadius}
                    onChange={(e) =>
                      updateDesign('optionRadius', e.target.value as PollOptionRadius)
                    }
                    className={inputClass}
                  >
                    <option value="rounded">Rounded Cards</option>
                    <option value="pill">Pill Capsules</option>
                    <option value="sharp">Sharp Geometric</option>
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Text Contrast Tone</label>
                  <select
                    value={draft.design.textTone}
                    onChange={(e) =>
                      updateDesign('textTone', e.target.value as PollTextTone)
                    }
                    className={inputClass}
                  >
                    <option value="auto">Auto Detect</option>
                    <option value="light">Light / White Text</option>
                    <option value="dark">Dark / Ink Text</option>
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Card Accent Color</label>
                  <div className="flex items-center gap-2">
                    <label
                      className="w-10 h-10 site-btn-radius border-2 site-ink-border shrink-0 relative cursor-pointer overflow-hidden"
                      style={{ backgroundColor: draft.design.accentColor }}
                    >
                      <input
                        type="color"
                        value={draft.design.accentColor}
                        onChange={(e) =>
                          updateDesign('accentColor', e.target.value.toUpperCase())
                        }
                        className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                      />
                    </label>
                    <input
                      type="text"
                      maxLength={7}
                      value={draft.design.accentColor}
                      onChange={(e) => updateDesign('accentColor', e.target.value.toUpperCase())}
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* 3. Custom Background (bg) Studio */}
            <div className={cardClass}>
              <div>
                <h3 className={`${headingClass} inline-flex items-center gap-2`}>
                  <ImageIcon className="w-6 h-6 site-accent-text" />
                  3. Custom Background (BG)
                </h3>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                  Style the poll background with solid colors, gradients, aurora mesh, geometric patterns, or a custom uploaded image.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className={labelClass}>Background Type</label>
                  <select
                    value={draft.design.backgroundType}
                    onChange={(e) =>
                      updateDesign('backgroundType', e.target.value as PollBackgroundType)
                    }
                    className={inputClass}
                  >
                    <option value="gradient">Linear Gradient</option>
                    <option value="mesh">Aurora Mesh</option>
                    <option value="solid">Solid Color</option>
                    <option value="pattern">Pattern Surface</option>
                    <option value="image">Custom Image + Scrim</option>
                  </select>
                </div>

                <div>
                  <label className={labelClass}>Pattern Overlay</label>
                  <select
                    value={draft.design.bgPattern}
                    onChange={(e) =>
                      updateDesign('bgPattern', e.target.value as PollPatternType)
                    }
                    className={inputClass}
                  >
                    <option value="none">None</option>
                    <option value="grid">Minecraft Grid</option>
                    <option value="diagonal">Diagonal Stripes</option>
                    <option value="dots">Dotted Matrix</option>
                  </select>
                </div>

                <div>
                  <label className={labelClass}>BG Primary Color</label>
                  <div className="flex items-center gap-2">
                    <label
                      className="w-10 h-10 site-btn-radius border-2 site-ink-border shrink-0 relative cursor-pointer overflow-hidden"
                      style={{ backgroundColor: draft.design.bgColor1 }}
                    >
                      <input
                        type="color"
                        value={draft.design.bgColor1}
                        onChange={(e) => updateDesign('bgColor1', e.target.value.toUpperCase())}
                        className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                      />
                    </label>
                    <input
                      type="text"
                      maxLength={7}
                      value={draft.design.bgColor1}
                      onChange={(e) => updateDesign('bgColor1', e.target.value.toUpperCase())}
                      className={inputClass}
                    />
                  </div>
                </div>

                <div>
                  <label className={labelClass}>BG Secondary Color</label>
                  <div className="flex items-center gap-2">
                    <label
                      className="w-10 h-10 site-btn-radius border-2 site-ink-border shrink-0 relative cursor-pointer overflow-hidden"
                      style={{ backgroundColor: draft.design.bgColor2 }}
                    >
                      <input
                        type="color"
                        value={draft.design.bgColor2}
                        onChange={(e) => updateDesign('bgColor2', e.target.value.toUpperCase())}
                        className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                      />
                    </label>
                    <input
                      type="text"
                      maxLength={7}
                      value={draft.design.bgColor2}
                      onChange={(e) => updateDesign('bgColor2', e.target.value.toUpperCase())}
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-zinc-900/15 dark:border-zinc-700">
                <ImageUploadField
                  label="Custom Header / Banner Image (Optional — Displayed Above Question)"
                  value={draft.design.bannerImageUrl || ''}
                  onChange={(url) => updateDesign('bannerImageUrl', url)}
                  placeholder="https://... or upload PNG/JPG/WEBP banner"
                  previewShape="banner"
                  compact
                  compressOptions={{
                    maxWidth: 960,
                    maxHeight: 540,
                    quality: 0.76,
                    maxDataUrlLength: 150_000,
                  }}
                  localHintText="Displayed inside the poll card above the question"
                />
              </div>

              {draft.design.backgroundType === 'image' && (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pt-2 border-t border-zinc-900/15 dark:border-zinc-700 items-center">
                  <div className="sm:col-span-8">
                    <ImageUploadField
                      label="Custom Background Image (Upload File or Paste URL)"
                      value={draft.design.bgImageUrl}
                      onChange={(url) => updateDesign('bgImageUrl', url)}
                      placeholder="https://... or upload PNG/JPG/WEBP"
                      previewShape="banner"
                      compact
                      compressOptions={{
                        maxWidth: 960,
                        maxHeight: 600,
                        quality: 0.78,
                        maxDataUrlLength: 160_000,
                      }}
                      localHintText="Auto-compressed & stored directly with this poll card"
                    />
                  </div>
                  <div className="sm:col-span-4 space-y-2">
                    <label className={labelClass}>
                      Contrast Scrim ({draft.design.bgOverlayOpacity}%)
                    </label>
                    <input
                      type="range"
                      min={20}
                      max={90}
                      value={draft.design.bgOverlayOpacity}
                      onChange={(e) =>
                        updateDesign('bgOverlayOpacity', Number(e.target.value) || 55)
                      }
                      className="w-full accent-emerald-600"
                    />
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Keeps poll text crisp and readable over bright screenshots.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* 4. Button Animation Studio */}
            <div className={cardClass}>
              <div>
                <h3 className={`${headingClass} inline-flex items-center gap-2`}>
                  <Sparkles className="w-6 h-6 site-accent-text" />
                  4. Button Animation Studio
                </h3>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                  Pick how poll choice buttons animate and respond when players hover or cast votes.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {BUTTON_ANIMATION_OPTIONS.map((item) => {
                  const active = draft.design.buttonAnimation === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => updateDesign('buttonAnimation', item.id)}
                      className={`p-3 site-btn-radius border-2 text-left transition-all ${
                        active
                          ? 'site-accent-bg text-white site-ink-border shadow-[0_3px_0_var(--ink-color)] -translate-y-0.5'
                          : 'site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-zinc-900 dark:text-zinc-100 hover:-translate-y-0.5'
                      }`}
                    >
                      <p className="text-xs font-extrabold uppercase leading-tight">{item.label}</p>
                      <p
                        className={`text-[10px] mt-1 leading-snug ${
                          active ? 'text-white/85' : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        {item.desc}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-zinc-900/15 dark:border-zinc-700">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold uppercase text-zinc-700 dark:text-zinc-300">
                    Animation Speed:
                  </span>
                  {(['slow', 'normal', 'fast'] as PollAnimationSpeed[]).map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => updateDesign('animationSpeed', spd)}
                      className={`px-3 py-1.5 site-btn-radius border text-xs font-extrabold uppercase transition-colors ${
                        draft.design.animationSpeed === spd
                          ? 'site-accent-bg text-white border-black/30'
                          : 'border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-zinc-700 dark:text-zinc-200'
                      }`}
                    >
                      {spd}
                    </button>
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-6 py-2.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 transition-transform disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {saving
                    ? 'Saving Poll...'
                    : draft.editingId
                    ? 'Save Poll Changes'
                    : 'Publish Custom Poll'}
                </button>
              </div>
            </div>
          </div>

          {/* Right Live Interactive Preview */}
          <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-3">
            <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-4 shadow-[0_5px_0_var(--ink-color)] space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                <span className="inline-flex items-center gap-1.5 site-accent-text">
                  <Eye className="w-4 h-4" />
                  Live Interactive Preview
                </span>
                <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  {draft.design.cardStyle.replace('_', ' ')} · {draft.design.buttonAnimation.replace('_', ' ')}
                </span>
              </div>

              <PollCard poll={previewPoll} previewMode />
            </div>
          </div>
        </form>
      )}

      {/* Confirm Inline Reset/Delete Banner */}
      {confirmAction && (
        <div className="bg-amber-50 dark:bg-amber-950/50 border-2 site-ink-border site-card-radius p-4 flex flex-wrap items-center justify-between gap-3 shadow-[0_4px_0_var(--ink-color)]">
          <p className="text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-100">
            {confirmAction.type === 'reset'
              ? 'Reset all votes on this poll back to 0 and remove existing voter receipts?'
              : 'Permanently delete this poll and all recorded voter receipts?'}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmAction(null)}
              className="px-3.5 py-1.5 site-btn-radius border-2 site-ink-border bg-white text-xs font-extrabold uppercase text-zinc-900"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmAction()}
              className="px-4 py-1.5 site-btn-radius border-2 site-ink-border bg-rose-600 text-xs font-extrabold uppercase text-white"
            >
              {confirmAction.type === 'reset' ? 'Confirm Reset Votes' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      )}

      {/* EXISTING POLLS MANAGEMENT LIST */}
      <div className={cardClass}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(['all', 'active', 'closed', 'draft', 'archived'] as const).map((statusKey) => (
              <button
                key={statusKey}
                type="button"
                onClick={() => setFilterStatus(statusKey)}
                className={`px-3.5 py-1.5 site-btn-radius border-2 text-xs font-extrabold uppercase transition-colors cursor-pointer ${
                  filterStatus === statusKey
                    ? 'site-accent-bg text-white site-ink-border'
                    : 'border-transparent site-surface-bg dark:bg-[#241A1F] text-zinc-700 dark:text-zinc-300'
                }`}
              >
                {statusKey}
                {statusKey === 'archived' && stats.archivedCount > 0 ? ` (${stats.archivedCount})` : ''}
              </button>
            ))}
          </div>

          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search polls by question or category..."
            className="sm:w-72 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100"
          />
        </div>

        {filteredPolls.length === 0 ? (
          <div className="site-surface-bg dark:bg-[#241A1F] border-2 border-dashed site-ink-border dark:border-zinc-600 site-card-radius p-8 text-center space-y-3">
            <BarChart3 className="w-8 h-8 mx-auto site-accent-text" />
            <p className="font-poster text-2xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100">
              No Polls Found
            </p>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 max-w-md mx-auto">
              Create your first custom-designed community poll with custom backgrounds and button
              animations using the button above.
            </p>
            {!editorOpen && (
              <button
                type="button"
                onClick={openNewEditor}
                className="inline-flex items-center gap-2 px-5 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)]"
              >
                <Plus className="w-4 h-4" />
                Create First Poll
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {filteredPolls.map((poll) => {
              const isSavingVotes = savingVotesPollId === poll.id;
              const isBusy = busyPollId === poll.id || isSavingVotes;
              const pendingForPoll = pendingVoteDeltasByPoll[poll.id] ?? {};
              const previewTallies = computePreviewPollTallies(
                poll.options.map((o) => o.id),
                poll.optionCounts,
                pendingForPoll
              );
              const hasPendingVotes = previewTallies.changedOptionCount > 0;
              const isProtected = poll.protectedFromDelete !== false;
              const deleteAllowed = canDeletePoll(poll);
              const countdown = formatPollCountdown(poll.closesAt ? poll.closesAt.getTime() : null);
              const leadingOpt = findLeadingPollOption(
                poll.options,
                previewTallies.optionCounts,
                previewTallies.totalVotes
              );
              const activityOpen = activityOpenPollId === poll.id;
              const activityItems = activityByPoll[poll.id] || [];
              const activityLoading = activityLoadingPollId === poll.id;
              return (
                <div
                  key={poll.id}
                  className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-4 sm:p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-extrabold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="site-accent-text">{poll.category || 'Poll'}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            poll.archived
                              ? 'text-indigo-700 dark:text-indigo-300'
                              : poll.status === 'active'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : poll.status === 'closed'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-zinc-500'
                          }
                        >
                          {poll.archived ? 'archived' : poll.status}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`inline-flex items-center gap-1 ${
                            isProtected
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {isProtected ? (
                            <>
                              <ShieldCheck className="w-3 h-3" /> Protected
                            </>
                          ) : (
                            <>
                              <ShieldOff className="w-3 h-3" /> Unlocked
                            </>
                          )}
                        </span>
                        {poll.pinned && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                              <Pin className="w-3 h-3" /> Pinned
                            </span>
                          </>
                        )}
                      </div>
                      <span className="font-mono tabular-nums font-bold text-zinc-800 dark:text-zinc-200">
                        {hasPendingVotes ? (
                          <span>
                            {poll.totalVotes.toLocaleString()} →{' '}
                            <span className="text-emerald-700 dark:text-emerald-400">
                              {previewTallies.totalVotes.toLocaleString()}
                            </span>{' '}
                            votes
                          </span>
                        ) : (
                          `${poll.totalVotes.toLocaleString()} votes`
                        )}
                      </span>
                    </div>

                    <div>
                      <h4 className="font-poster text-xl sm:text-2xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-tight whitespace-pre-line break-words">
                        {poll.question}
                      </h4>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1.5 text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {countdown.label}
                        </span>
                        <span>·</span>
                        <span>
                          {poll.design.cardStyle} / {poll.design.buttonAnimation}
                        </span>
                        {poll.revision && poll.revision > 1 ? (
                          <>
                            <span>·</span>
                            <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                              rev {poll.revision}
                            </span>
                          </>
                        ) : null}
                        {leadingOpt && (
                          <>
                            <span>·</span>
                            <span className="text-zinc-800 dark:text-zinc-200 font-bold truncate max-w-[200px]">
                              Lead: {leadingOpt.label} ({leadingOpt.pct}%)
                            </span>
                          </>
                        )}
                      </div>
                      {poll.liveUpdateNote?.trim() && (
                        <p className="mt-1.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                          Note: {poll.liveUpdateNote.trim()}
                        </p>
                      )}
                      {poll.tags && poll.tags.length > 0 && (
                        <p className="mt-1 text-[10px] font-mono font-bold uppercase text-zinc-500 dark:text-zinc-400">
                          {poll.tags.map((t) => `#${t}`).join('  ·  ')}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2 mt-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-300">
                          <Link2 className="w-3 h-3" />
                          /polls/{poll.customSlug?.trim() || poll.id}
                        </span>
                        <button
                          type="button"
                          onClick={() => copyShareUrl(poll.customSlug?.trim() || poll.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[10px] font-extrabold uppercase text-zinc-700 dark:text-zinc-200 cursor-pointer"
                        >
                          {copiedPollKey === (poll.customSlug?.trim() || poll.id) ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              Copy Link
                            </>
                          )}
                        </button>
                        <a
                          href={`/polls/${encodeURIComponent(poll.customSlug?.trim() || poll.id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase site-accent-text hover:underline"
                        >
                          Open <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>

                    {/* Mini Option Counts + Custom Admin Vote Adjustment */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                          Option Tallies &amp; Manual Adjust
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCustomStepOpenByPoll((prev) => ({
                              ...prev,
                              [poll.id]: !prev[poll.id],
                            }))
                          }
                          aria-expanded={Boolean(customStepOpenByPoll[poll.id])}
                          className={`inline-flex items-center gap-1 px-2 py-1 site-btn-radius border text-[10px] font-extrabold uppercase cursor-pointer transition-colors ${
                            customStepOpenByPoll[poll.id]
                              ? 'site-accent-bg text-white site-ink-border'
                              : 'border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-zinc-700 dark:text-zinc-200 hover:opacity-85'
                          }`}
                        >
                          <SlidersHorizontal className="w-3 h-3" />
                          Custom Step: ±{sanitizeCustomVoteStep(voteStepByPoll[poll.id] ?? '1')}
                        </button>
                      </div>

                      {customStepOpenByPoll[poll.id] && (
                        <div className="bg-white dark:bg-[#1B1317] border border-zinc-300 dark:border-zinc-600 site-btn-radius p-2.5 flex flex-wrap items-center justify-between gap-2">
                          <label className="flex items-center gap-2 text-[11px] font-bold text-zinc-700 dark:text-zinc-200">
                            <span>Custom Votes:</span>
                            <input
                              type="number"
                              min={1}
                              max={1000}
                              value={voteStepByPoll[poll.id] ?? '1'}
                              onChange={(e) =>
                                setVoteStepByPoll((prev) => ({
                                  ...prev,
                                  [poll.id]: e.target.value,
                                }))
                              }
                              onBlur={() =>
                                setVoteStepByPoll((prev) => ({
                                  ...prev,
                                  [poll.id]: String(sanitizeCustomVoteStep(prev[poll.id] ?? '1')),
                                }))
                              }
                              aria-label={`Custom vote adjustment amount for ${poll.question}`}
                              className="w-20 site-btn-radius border border-zinc-300 dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-2 py-1 text-xs font-mono font-bold text-zinc-900 dark:text-zinc-100"
                            />
                          </label>
                          <div className="flex flex-wrap items-center gap-1">
                            {[1, 5, 10, 25, 50].map((presetVal) => {
                              const currentVal = sanitizeCustomVoteStep(voteStepByPoll[poll.id] ?? '1');
                              return (
                                <button
                                  key={presetVal}
                                  type="button"
                                  onClick={() =>
                                    setVoteStepByPoll((prev) => ({
                                      ...prev,
                                      [poll.id]: String(presetVal),
                                    }))
                                  }
                                  className={`px-2 py-1 site-btn-radius border text-[10px] font-mono font-bold cursor-pointer ${
                                    currentVal === presetVal
                                      ? 'site-accent-bg text-white border-black/30'
                                      : 'border-zinc-300 dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] text-zinc-700 dark:text-zinc-300 hover:opacity-85'
                                  }`}
                                >
                                  ±{presetVal}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="space-y-1.5">
                        {poll.options.map((opt) => {
                          const baseCnt = poll.optionCounts[opt.id] ?? 0;
                          const pendingDelta = pendingForPoll[opt.id] ?? 0;
                          const cnt = previewTallies.optionCounts[opt.id] ?? baseCnt;
                          const pct =
                            previewTallies.totalVotes > 0
                              ? Math.round((cnt / previewTallies.totalVotes) * 100)
                              : 0;
                          const step = sanitizeCustomVoteStep(voteStepByPoll[poll.id] ?? '1');
                          const rowLocked = isBusy || savingVotesPollId !== null;
                          return (
                            <div key={opt.id} className="space-y-1">
                              <div className="flex items-center justify-between gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200">
                                <span className="truncate flex items-center gap-1.5 min-w-0">
                                  {opt.imageUrl ? (
                                    <img
                                      src={opt.imageUrl}
                                      alt=""
                                      className="w-4 h-4 rounded object-cover shrink-0"
                                    />
                                  ) : opt.emoji ? (
                                    <span className="leading-none shrink-0">{opt.emoji}</span>
                                  ) : (
                                    <span
                                      className="w-2.5 h-2.5 rounded-full shrink-0"
                                      style={{ backgroundColor: opt.color }}
                                    />
                                  )}
                                  <span className="whitespace-pre-line break-words">{opt.label}</span>
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {pendingDelta !== 0 && (
                                    <span
                                      className={`font-mono text-[10px] font-extrabold px-1.5 py-0.5 rounded border ${
                                        pendingDelta > 0
                                          ? 'text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 dark:border-emerald-700'
                                          : 'text-rose-800 dark:text-rose-200 bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700'
                                      }`}
                                    >
                                      {pendingDelta > 0 ? `+${pendingDelta}` : pendingDelta}
                                    </span>
                                  )}
                                  <span className="font-mono tabular-nums">
                                    {cnt} ({pct}%)
                                  </span>
                                  <button
                                    type="button"
                                    disabled={rowLocked || cnt <= 0}
                                    onClick={() => stageOptionVoteChange(poll, opt, -1)}
                                    aria-label={`Decrease "${opt.label}" votes by ${step}`}
                                    title={`Stage -${step} vote${step === 1 ? '' : 's'} for "${opt.label}"`}
                                    className="inline-flex items-center justify-center gap-0.5 min-w-[28px] h-7 px-1.5 site-btn-radius border border-rose-300 dark:border-rose-700 bg-white dark:bg-[#1B1317] text-[10px] font-mono font-extrabold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-35 cursor-pointer"
                                  >
                                    <Minus className="w-3 h-3" />
                                    {step > 1 ? <span>{step}</span> : null}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={rowLocked || pendingDelta >= 1000}
                                    onClick={() => stageOptionVoteChange(poll, opt, 1)}
                                    aria-label={`Increase "${opt.label}" votes by ${step}`}
                                    title={`Stage +${step} vote${step === 1 ? '' : 's'} for "${opt.label}"`}
                                    className="inline-flex items-center justify-center gap-0.5 min-w-[28px] h-7 px-1.5 site-btn-radius border border-emerald-400 dark:border-emerald-700 bg-white dark:bg-[#1B1317] text-[10px] font-mono font-extrabold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 disabled:opacity-35 cursor-pointer"
                                  >
                                    <Plus className="w-3 h-3" />
                                    {step > 1 ? <span>{step}</span> : null}
                                  </button>
                                </div>
                              </div>
                              <div className="h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full transition-transform duration-300 origin-left"
                                  style={{
                                    width: '100%',
                                    transform: `scaleX(${pct / 100})`,
                                    backgroundColor: opt.color,
                                  }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {hasPendingVotes && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 mt-2 border-t border-dashed border-emerald-500/50 dark:border-emerald-600/50">
                          <span className="text-[11px] font-bold text-amber-800 dark:text-amber-200">
                            Unsaved vote changes ({previewTallies.changedOptionCount}{' '}
                            {previewTallies.changedOptionCount === 1 ? 'option' : 'options'}
                            {previewTallies.netDelta !== 0
                              ? ` · ${previewTallies.netDelta > 0 ? `+${previewTallies.netDelta}` : previewTallies.netDelta} net`
                              : ''}
                            )
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isSavingVotes}
                              onClick={() => discardPendingVoteChanges(poll.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[10px] font-extrabold uppercase text-zinc-700 dark:text-zinc-200 hover:opacity-85 disabled:opacity-40 cursor-pointer"
                            >
                              <X className="w-3 h-3" /> Discard
                            </button>
                            <button
                              type="button"
                              disabled={isSavingVotes}
                              onClick={() => void handleSavePollVoteChanges(poll)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-[10px] font-extrabold uppercase text-white shadow-[0_2px_0_var(--ink-color)] hover:-translate-y-0.5 transition-transform disabled:opacity-50 cursor-pointer"
                            >
                              <Save className="w-3.5 h-3.5" />
                              {isSavingVotes ? 'Saving...' : 'Save Votes'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Quick Live Poll Update & Protection Controls */}
                  <div className="space-y-2.5 pt-3 border-t border-zinc-900/10 dark:border-zinc-700">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openEditEditor(poll)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-[11px] font-extrabold uppercase text-white hover:opacity-90 disabled:opacity-40 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> {poll.status === 'active' ? 'Update Live' : 'Edit'}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleExtendDeadline(poll, 24)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[10px] font-extrabold uppercase text-zinc-800 dark:text-zinc-100 hover:opacity-85 disabled:opacity-40 cursor-pointer"
                        title="Extend closing deadline by +24 hours and keep live"
                      >
                        <Clock className="w-3 h-3" /> +24h
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleExtendDeadline(poll, 24 * 7)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[10px] font-extrabold uppercase text-zinc-800 dark:text-zinc-100 hover:opacity-85 disabled:opacity-40 cursor-pointer"
                        title="Extend closing deadline by +7 days and keep live"
                      >
                        +7d
                      </button>

                      {poll.closesAt && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleExtendDeadline(poll, null)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[10px] font-extrabold uppercase text-emerald-700 dark:text-emerald-300 hover:opacity-85 disabled:opacity-40 cursor-pointer"
                          title="Remove expiry date so this poll never closes automatically"
                        >
                          No Expiry
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handlePinToggle(poll)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[10px] font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-85 disabled:opacity-40 cursor-pointer"
                      >
                        {poll.pinned ? (
                          <>
                            <PinOff className="w-3.5 h-3.5" /> Unpin
                          </>
                        ) : (
                          <>
                            <Pin className="w-3.5 h-3.5" /> Pin
                          </>
                        )}
                      </button>

                      {poll.status === 'active' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleStatusToggle(poll, 'closed')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border border-amber-400/70 dark:border-amber-600 bg-white dark:bg-[#1B1317] text-[10px] font-extrabold uppercase text-amber-700 dark:text-amber-300 hover:opacity-85 disabled:opacity-40 cursor-pointer"
                        >
                          <Lock className="w-3.5 h-3.5" /> Close
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleStatusToggle(poll, 'active')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border border-emerald-500/70 dark:border-emerald-600 bg-white dark:bg-[#1B1317] text-[10px] font-extrabold uppercase text-emerald-700 dark:text-emerald-300 hover:opacity-85 disabled:opacity-40 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" /> Set Live
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShareModalPoll(poll)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[10px] font-extrabold uppercase text-zinc-800 dark:text-zinc-100 hover:opacity-85 cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5" /> QR &amp; Share
                      </button>

                      <button
                        type="button"
                        onClick={() => handleExportPollCsv(poll)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[10px] font-extrabold uppercase text-zinc-800 dark:text-zinc-100 hover:opacity-85 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" /> CSV
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleActivity(poll.id)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border text-[10px] font-extrabold uppercase cursor-pointer ${
                          activityOpen
                            ? 'site-accent-bg text-white site-ink-border'
                            : 'border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-zinc-800 dark:text-zinc-100 hover:opacity-85'
                        }`}
                      >
                        <History className="w-3.5 h-3.5" /> Activity
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => duplicatePollToEditor(poll)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[10px] font-extrabold uppercase text-zinc-700 dark:text-zinc-200 hover:opacity-85 disabled:opacity-40 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" /> Duplicate
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleArchiveToggle(poll)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[10px] font-extrabold uppercase text-indigo-700 dark:text-indigo-300 hover:opacity-85 disabled:opacity-40 cursor-pointer"
                        title="Archive without deleting any votes or results"
                      >
                        {poll.archived ? (
                          <>
                            <ArchiveRestore className="w-3.5 h-3.5" /> Restore
                          </>
                        ) : (
                          <>
                            <Archive className="w-3.5 h-3.5" /> Archive
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleProtectToggle(poll)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border text-[10px] font-extrabold uppercase hover:opacity-85 disabled:opacity-40 cursor-pointer ${
                          isProtected
                            ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200'
                            : 'border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
                        }`}
                        title={
                          isProtected
                            ? 'Click to unlock delete protection'
                            : 'Click to enable Never Auto-Delete lock'
                        }
                      >
                        {isProtected ? (
                          <>
                            <Shield className="w-3.5 h-3.5" /> Lock On
                          </>
                        ) : (
                          <>
                            <ShieldOff className="w-3.5 h-3.5" /> Lock Off
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy || poll.totalVotes === 0}
                        onClick={() => setConfirmAction({ pollId: poll.id, type: 'reset' })}
                        className="inline-flex items-center gap-1 px-2 py-1.5 site-btn-radius text-[10px] font-extrabold uppercase text-amber-700 dark:text-amber-400 hover:bg-amber-100/60 dark:hover:bg-amber-950/40 disabled:opacity-35 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Reset Votes
                      </button>

                      <button
                        type="button"
                        disabled={isBusy || !deleteAllowed}
                        onClick={() => setConfirmAction({ pollId: poll.id, type: 'delete' })}
                        title={
                          deleteAllowed
                            ? 'Delete this unlocked poll'
                            : 'Protected from deletion — click Lock On to unlock first'
                        }
                        className="inline-flex items-center gap-1 px-2 py-1.5 site-btn-radius text-[10px] font-extrabold uppercase text-rose-700 dark:text-rose-400 hover:bg-rose-100/60 dark:hover:bg-rose-950/40 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </button>
                    </div>

                    {activityOpen && (
                      <div className="bg-white dark:bg-[#1B1317] border border-zinc-300 dark:border-zinc-600 site-btn-radius p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[10px] font-extrabold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                          <span className="inline-flex items-center gap-1">
                            <History className="w-3 h-3 site-accent-text" />
                            Recent Vote Activity
                          </span>
                          <span className="font-mono">{activityItems.length} shown</span>
                        </div>
                        {activityLoading ? (
                          <p className="text-[11px] font-semibold text-zinc-500">Loading activity...</p>
                        ) : activityItems.length === 0 ? (
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            No recent individual vote events recorded yet.
                          </p>
                        ) : (
                          <div className="max-h-40 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800">
                            {activityItems.map((item) => {
                              const optLabel =
                                poll.options.find((o) => o.id === item.optionId)?.label ||
                                item.optionId;
                              return (
                                <div
                                  key={item.id}
                                  className="py-1.5 flex items-center justify-between gap-2 text-[11px]"
                                >
                                  <div className="min-w-0 truncate text-zinc-800 dark:text-zinc-200">
                                    <span className="font-bold">{item.voterLabel}</span>{' '}
                                    <span className="text-zinc-500">
                                      {item.action === 'switched' ? 'switched to' : 'voted for'}
                                    </span>{' '}
                                    <span className="font-bold site-accent-text">{optLabel}</span>
                                  </div>
                                  <span className="font-mono text-[10px] text-zinc-500 shrink-0">
                                    {formatRelativeVoteTime(item.votedAt)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <PollShareQrModal poll={shareModalPoll} onClose={() => setShareModalPoll(null)} />
    </div>
  );
};
