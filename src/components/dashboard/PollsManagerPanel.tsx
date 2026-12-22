import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  Image as ImageIcon,
  Layers,
  Lock,
  Palette,
  Pin,
  PinOff,
  Play,
  Plus,
  RotateCcw,
  Save,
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
  createCommunityPoll,
  deleteCommunityPoll,
  resetCommunityPollVotes,
  setCommunityPollStatus,
  toggleCommunityPollPinned,
  updateCommunityPoll,
} from '../../services/firestoreService';
import { ImageUploadField } from '../ImageUploadField';
import { PollCard } from '../PollCard';

interface PollsManagerPanelProps {
  polls: CommunityPoll[];
  onPollVotesChanged?: () => void | Promise<void>;
}

interface PollDraftState {
  editingId: string | null;
  category: string;
  question: string;
  description: string;
  options: PollOption[];
  status: PollStatus;
  pinned: boolean;
  allowChangeVote: boolean;
  resultsVisibility: PollResultsVisibility;
  closesAtLocal: string;
  design: PollDesignConfig;
}

const DEFAULT_OPTION_PALETTE = ['#22C55E', '#38BDF8', '#F59E0B', '#EC4899', '#A855F7', '#EF4444'];

function makeDefaultOption(index: number): PollOption {
  const safeIdx = Math.max(0, index);
  return {
    id: `opt_${Date.now().toString(36)}_${safeIdx + 1}`,
    label: safeIdx === 0 ? 'Option A' : safeIdx === 1 ? 'Option B' : `Option ${safeIdx + 1}`,
    subtitle: '',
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
    category: 'Community Poll',
    question: '',
    description: '',
    options: [
      { id: 'opt_1', label: 'Yes, add it!', subtitle: 'Sounds awesome for Season 1', color: '#22C55E' },
      { id: 'opt_2', label: 'Keep it classic', subtitle: 'Prefer current survival balance', color: '#38BDF8' },
    ],
    status: 'active',
    pinned: true,
    allowChangeVote: true,
    resultsVisibility: 'always',
    closesAtLocal: '',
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
  const [filterStatus, setFilterStatus] = useState<'all' | PollStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<PollDraftState>(createEmptyDraft);
  const [saving, setSaving] = useState(false);
  const [busyPollId, setBusyPollId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    pollId: string;
    type: 'reset' | 'delete';
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const stats = useMemo(() => {
    let active = 0;
    let closed = 0;
    let draftCount = 0;
    let totalVotes = 0;
    for (const p of polls) {
      if (p.status === 'active') active += 1;
      else if (p.status === 'closed') closed += 1;
      else draftCount += 1;
      totalVotes += p.totalVotes;
    }
    return { total: polls.length, active, closed, draftCount, totalVotes };
  }, [polls]);

  const filteredPolls = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return polls.filter((poll) => {
      if (filterStatus !== 'all' && poll.status !== filterStatus) return false;
      if (!q) return true;
      return (
        poll.question.toLowerCase().includes(q) ||
        poll.category.toLowerCase().includes(q) ||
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
      category: draft.category.trim() || 'Community Poll',
      question: draft.question.trim() || 'Which event should we host this weekend?',
      description:
        draft.description.trim() ||
        'Vote below — 1 vote per IP address. Results update in real time.',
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
      category: poll.category,
      question: poll.question,
      description: poll.description,
      options: poll.options.map((o) => ({ ...o, subtitle: o.subtitle || '' })),
      status: poll.status,
      pinned: poll.pinned,
      allowChangeVote: poll.allowChangeVote,
      resultsVisibility: poll.resultsVisibility,
      closesAtLocal: toDatetimeLocalValue(poll.closesAt),
      design: { ...poll.design },
    });
    setErrorMessage(null);
    setStatusMessage(null);
    setEditorOpen(true);
  };

  const duplicatePollToEditor = (poll: CommunityPoll) => {
    setDraft({
      editingId: null,
      category: poll.category,
      question: `${poll.question} (Copy)`.slice(0, 160),
      description: poll.description,
      options: poll.options.map((o, idx) => ({
        id: `opt_${Date.now().toString(36)}_${idx + 1}`,
        label: o.label,
        subtitle: o.subtitle || '',
        color: o.color,
      })),
      status: 'active',
      pinned: poll.pinned,
      allowChangeVote: poll.allowChangeVote,
      resultsVisibility: poll.resultsVisibility,
      closesAtLocal: '',
      design: { ...poll.design },
    });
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

  const addOption = () => {
    if (draft.options.length >= 6) return;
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
        category: draft.category,
        question: draft.question,
        description: draft.description,
        options: draft.options,
        status: draft.status,
        pinned: draft.pinned,
        allowChangeVote: draft.allowChangeVote,
        resultsVisibility: draft.resultsVisibility,
        closesAt: validClosesAt,
        design: draft.design,
      };

      if (draft.editingId) {
        await updateCommunityPoll(draft.editingId, payload);
        setStatusMessage(`Updated poll "${draft.question.trim()}".`);
      } else {
        await createCommunityPoll(payload);
        setStatusMessage(`Published new poll "${draft.question.trim()}" to the public portal.`);
      }
      setEditorOpen(false);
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

  const handleConfirmAction = async () => {
    if (!confirmAction) return;
    const { pollId, type } = confirmAction;
    setBusyPollId(pollId);
    setConfirmAction(null);
    setErrorMessage(null);
    try {
      if (type === 'reset') {
        await resetCommunityPollVotes(pollId);
        await onPollVotesChanged?.();
        setStatusMessage('Cleared all votes and reset poll tallies to 0.');
      } else {
        await deleteCommunityPoll(pollId);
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
              <span className="font-mono tabular-nums">{stats.draftCount} Draft</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums font-bold">
                {stats.totalVotes.toLocaleString()} Total Votes
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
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

      {/* POLL CREATOR / CUSTOM DESIGN EDITOR + LIVE INTERACTIVE PREVIEW */}
      {editorOpen && (
        <form onSubmit={handleSavePoll} noValidate className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Studio Form */}
          <div className="lg:col-span-7 space-y-6">
            {/* 1. Question & Options */}
            <div className={cardClass}>
              <div className="flex items-center justify-between gap-2">
                <h3 className={headingClass}>
                  {draft.editingId ? 'Edit Poll & Options' : '1. Poll Question & Options'}
                </h3>
                <span className="text-xs font-mono font-bold text-zinc-500 dark:text-zinc-400">
                  {draft.options.length}/6 Options
                </span>
              </div>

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
                  <label className={labelClass}>Poll Question</label>
                  <input
                    type="text"
                    maxLength={160}
                    required
                    value={draft.question}
                    onChange={(e) => setDraft((p) => ({ ...p, question: e.target.value }))}
                    placeholder="What should we add next in Tamil Ulagam SMP Season 1?"
                    className={inputClass}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelClass}>Description (Optional)</label>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={draft.description}
                    onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))}
                    placeholder="Add context or rules for voters."
                    className={inputClass}
                  />
                </div>
              </div>

              {/* Options List */}
              <div className="space-y-3 pt-2 border-t border-zinc-900/15 dark:border-zinc-700">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                    Voting Choices &amp; Colors
                  </label>
                  <button
                    type="button"
                    disabled={draft.options.length >= 6}
                    onClick={addOption}
                    className="inline-flex items-center gap-1 px-3 py-1.5 site-btn-radius site-accent-bg border border-black/30 text-[11px] font-extrabold uppercase text-white disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Option
                  </button>
                </div>

                <div className="space-y-2.5">
                  {draft.options.map((opt, idx) => (
                    <div
                      key={opt.id}
                      className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
                    >
                      <div className="sm:col-span-5">
                        <input
                          type="text"
                          maxLength={100}
                          value={opt.label}
                          onChange={(e) => updateOption(idx, { label: e.target.value })}
                          placeholder={`Option ${idx + 1} label`}
                          className="w-full site-btn-radius border border-zinc-900/20 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-1.5 text-xs font-bold text-zinc-900 dark:text-zinc-100"
                        />
                      </div>
                      <div className="sm:col-span-5">
                        <input
                          type="text"
                          maxLength={120}
                          value={opt.subtitle || ''}
                          onChange={(e) => updateOption(idx, { subtitle: e.target.value })}
                          placeholder="Short subtitle (optional)"
                          className="w-full site-btn-radius border border-zinc-900/20 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-1.5 text-xs text-zinc-800 dark:text-zinc-200"
                        />
                      </div>
                      <div className="sm:col-span-2 flex items-center justify-end gap-2">
                        <label
                          className="w-8 h-8 site-btn-radius border-2 site-ink-border shrink-0 cursor-pointer relative overflow-hidden"
                          style={{ backgroundColor: opt.color }}
                          title="Option accent color"
                        >
                          <input
                            type="color"
                            value={opt.color}
                            onChange={(e) => updateOption(idx, { color: e.target.value.toUpperCase() })}
                            className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                          />
                        </label>
                        <button
                          type="button"
                          disabled={draft.options.length <= 2}
                          onClick={() => removeOption(idx)}
                          aria-label="Remove option"
                          className="p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded disabled:opacity-30"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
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
                <div className="sm:col-span-2 flex flex-wrap gap-x-6 gap-y-2.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-4 py-3">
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
            {(['all', 'active', 'closed', 'draft'] as const).map((statusKey) => (
              <button
                key={statusKey}
                type="button"
                onClick={() => setFilterStatus(statusKey)}
                className={`px-3.5 py-1.5 site-btn-radius border-2 text-xs font-extrabold uppercase transition-colors ${
                  filterStatus === statusKey
                    ? 'site-accent-bg text-white site-ink-border'
                    : 'border-transparent site-surface-bg dark:bg-[#241A1F] text-zinc-700 dark:text-zinc-300'
                }`}
              >
                {statusKey}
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
              const isBusy = busyPollId === poll.id;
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
                            poll.status === 'active'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : poll.status === 'closed'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-zinc-500'
                          }
                        >
                          {poll.status}
                        </span>
                        {poll.pinned && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300">
                              <Pin className="w-3 h-3" /> Pinned to Home
                            </span>
                          </>
                        )}
                      </div>
                      <span className="font-mono tabular-nums font-bold text-zinc-800 dark:text-zinc-200">
                        {poll.totalVotes.toLocaleString()} votes
                      </span>
                    </div>

                    <div>
                      <h4 className="font-poster text-xl sm:text-2xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-tight">
                        {poll.question}
                      </h4>
                      <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 mt-1">
                        Style: {poll.design.cardStyle} · BG: {poll.design.backgroundType} · Anim:{' '}
                        {poll.design.buttonAnimation}
                      </p>
                    </div>

                    {/* Mini Option Counts */}
                    <div className="space-y-1.5">
                      {poll.options.map((opt) => {
                        const cnt = poll.optionCounts[opt.id] ?? 0;
                        const pct =
                          poll.totalVotes > 0 ? Math.round((cnt / poll.totalVotes) * 100) : 0;
                        return (
                          <div key={opt.id} className="space-y-1">
                            <div className="flex items-center justify-between text-xs font-bold text-zinc-800 dark:text-zinc-200">
                              <span className="truncate flex items-center gap-1.5">
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: opt.color }}
                                />
                                {opt.label}
                              </span>
                              <span className="font-mono tabular-nums shrink-0 ml-2">
                                {cnt} ({pct}%)
                              </span>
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
                  </div>

                  {/* Quick Management Actions */}
                  <div className="pt-3 border-t border-zinc-900/10 dark:border-zinc-700 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openEditEditor(poll)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-500 bg-white dark:bg-[#1B1317] text-[11px] font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-85 disabled:opacity-40"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handlePinToggle(poll)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-500 bg-white dark:bg-[#1B1317] text-[11px] font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-85 disabled:opacity-40"
                    >
                      {poll.pinned ? (
                        <>
                          <PinOff className="w-3.5 h-3.5" /> Unpin
                        </>
                      ) : (
                        <>
                          <Pin className="w-3.5 h-3.5" /> Pin Home
                        </>
                      )}
                    </button>

                    {poll.status === 'active' ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleStatusToggle(poll, 'closed')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-500 bg-white dark:bg-[#1B1317] text-[11px] font-extrabold uppercase text-amber-700 dark:text-amber-300 hover:opacity-85 disabled:opacity-40"
                      >
                        <Lock className="w-3.5 h-3.5" /> Close
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleStatusToggle(poll, 'active')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-500 bg-white dark:bg-[#1B1317] text-[11px] font-extrabold uppercase text-emerald-700 dark:text-emerald-300 hover:opacity-85 disabled:opacity-40"
                      >
                        <Play className="w-3.5 h-3.5" /> Set Live
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => duplicatePollToEditor(poll)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[11px] font-extrabold uppercase text-zinc-700 dark:text-zinc-200 hover:opacity-85 disabled:opacity-40"
                    >
                      <Copy className="w-3.5 h-3.5" /> Duplicate
                    </button>

                    <button
                      type="button"
                      disabled={isBusy || poll.totalVotes === 0}
                      onClick={() => setConfirmAction({ pollId: poll.id, type: 'reset' })}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius text-[11px] font-extrabold uppercase text-amber-700 dark:text-amber-400 hover:bg-amber-100/60 dark:hover:bg-amber-950/40 disabled:opacity-35"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Reset Votes
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmAction({ pollId: poll.id, type: 'delete' })}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius text-[11px] font-extrabold uppercase text-rose-700 dark:text-rose-400 hover:bg-rose-100/60 dark:hover:bg-rose-950/40 disabled:opacity-35"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
