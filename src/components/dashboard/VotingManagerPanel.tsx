import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Loader2,
  Minus,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
  Users,
  Vote,
  X,
} from 'lucide-react';
import type {
  RecruitmentConfig,
  VotingCampaign,
  VotingCardLayout,
  VotingLoginMode,
  VotingOption,
  VotingStatus,
  VotingTally,
} from '../../types';
import {
  deleteVotingCampaign,
  fetchVotingCampaignVoters,
  fetchVotingState,
  resetVotingCampaignVotes,
  saveRecruitmentConfig,
  saveVotingCampaign,
  saveVotingCampaignOptionCounts,
  type VotingVoterRecord,
} from '../../services/firestoreService';
import { fromDatetimeLocalValue, toDatetimeLocalValue } from '../../utils/smpFeatures';
import { VotingCampaignCard } from '../VotingCampaignCard';

interface VotingManagerPanelProps {
  config: RecruitmentConfig;
  campaigns: VotingCampaign[];
}

const ACCENT_SWATCHES = ['#15803D', '#0F766E', '#5865F2', '#B45309', '#DC2626', '#111827'];
const OPTION_COLORS = ['#15803D', '#2563EB', '#D97706', '#DC2626', '#0F766E', '#7C3AED'];

interface CampaignDraft {
  id?: string;
  title: string;
  description: string;
  category: string;
  status: VotingStatus;
  loginMode: VotingLoginMode;
  allowChangeVote: boolean;
  showResultsBeforeVote: boolean;
  cardLayout: VotingCardLayout;
  accentColor: string;
  buttonLabel: string;
  bannerImageUrl: string;
  closesAtLocal: string;
  pinned: boolean;
  options: VotingOption[];
}

function createBlankDraft(): CampaignDraft {
  return {
    title: '',
    description: '',
    category: 'Community Vote',
    status: 'active',
    loginMode: 'both',
    allowChangeVote: true,
    showResultsBeforeVote: true,
    cardLayout: 'list',
    accentColor: '#15803D',
    buttonLabel: 'Cast Vote',
    bannerImageUrl: '',
    closesAtLocal: '',
    pinned: false,
    options: [
      { id: 'opt_1', label: 'Option 1', subtitle: '', color: '#15803D' },
      { id: 'opt_2', label: 'Option 2', subtitle: '', color: '#2563EB' },
    ],
  };
}

function campaignToDraft(campaign: VotingCampaign): CampaignDraft {
  return {
    id: campaign.id,
    title: campaign.title,
    description: campaign.description,
    category: campaign.category,
    status: campaign.status,
    loginMode: campaign.loginMode,
    allowChangeVote: campaign.allowChangeVote,
    showResultsBeforeVote: campaign.showResultsBeforeVote,
    cardLayout: campaign.cardLayout,
    accentColor: campaign.accentColor,
    buttonLabel: campaign.buttonLabel,
    bannerImageUrl: campaign.bannerImageUrl,
    closesAtLocal: campaign.closesAt ? toDatetimeLocalValue(campaign.closesAt.toISOString()) : '',
    pinned: campaign.pinned,
    options: campaign.options.map((o) => ({ ...o })),
  };
}

const inputCls =
  'w-full site-btn-radius border-2 border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#241A1F] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#15803D]';
const labelCls =
  'block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1';

export const VotingManagerPanel: React.FC<VotingManagerPanelProps> = ({
  config,
  campaigns,
}) => {
  const [tallies, setTallies] = useState<Record<string, VotingTally>>({});
  const [loadingTallies, setLoadingTallies] = useState(false);

  const [editing, setEditing] = useState<boolean>(false);
  const [draft, setDraft] = useState<CampaignDraft>(createBlankDraft());
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmResetId, setConfirmResetId] = useState<string | null>(null);
  const [expandedCountsId, setExpandedCountsId] = useState<string | null>(null);
  const [draftCountsByCampaign, setDraftCountsByCampaign] = useState<
    Record<string, Record<string, string>>
  >({});
  const [stepByCampaign, setStepByCampaign] = useState<Record<string, string>>({});
  const [savingCountsId, setSavingCountsId] = useState<string | null>(null);

  // Voter drawer modal state
  const [voterViewCampaign, setVoterViewCampaign] = useState<VotingCampaign | null>(null);
  const [voters, setVoters] = useState<VotingVoterRecord[]>([]);
  const [votersLoading, setVotersLoading] = useState(false);

  // Page settings state
  const custom = config.siteCustomization;
  const [showVoteNav, setShowVoteNav] = useState<boolean>(custom.showVoteNav !== false);
  const [navVoteLabel, setNavVoteLabel] = useState<string>(custom.navVoteLabel || 'Vote');
  const [votePageTitle, setVotePageTitle] = useState<string>(
    custom.votePageTitle || 'COMMUNITY VOTING'
  );
  const [votePageSubtitle, setVotePageSubtitle] = useState<string>(
    custom.votePageSubtitle ||
      'Sign in with Discord or Google to cast your vote on upcoming SMP features, events, and community decisions.'
  );
  const [savingPageSettings, setSavingPageSettings] = useState(false);

  useEffect(() => {
    setShowVoteNav(custom.showVoteNav !== false);
    setNavVoteLabel(custom.navVoteLabel || 'Vote');
    setVotePageTitle(custom.votePageTitle || 'COMMUNITY VOTING');
    setVotePageSubtitle(
      custom.votePageSubtitle ||
        'Sign in with Discord or Google to cast your vote on upcoming SMP features, events, and community decisions.'
    );
  }, [custom.showVoteNav, custom.navVoteLabel, custom.votePageTitle, custom.votePageSubtitle]);

  const campaignIdsKey = useMemo(
    () => campaigns.map((c) => c.id).sort().join(','),
    [campaigns]
  );

  const loadTallies = useCallback(async () => {
    setLoadingTallies(true);
    try {
      const ids = campaignIdsKey ? campaignIdsKey.split(',').filter(Boolean) : [];
      const state = await fetchVotingState(ids);
      setTallies(state.tallies);
    } catch {
      // Keep previous counts
    } finally {
      setLoadingTallies(false);
    }
  }, [campaignIdsKey]);

  useEffect(() => {
    void loadTallies();
  }, [loadTallies]);

  // Fast real-time sync via SSE stream + tab focus refresh
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let source: EventSource | null = null;
    if (typeof window.EventSource === 'function') {
      source = new EventSource('/api/voting/stream');
      source.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as {
            campaignId?: string;
            optionCounts?: Record<string, number>;
            totalVotes?: number;
          };
          if (!data || !data.campaignId || !data.optionCounts || typeof data.totalVotes !== 'number') {
            return;
          }
          setTallies((prev) => ({
            ...prev,
            [data.campaignId as string]: {
              optionCounts: data.optionCounts as Record<string, number>,
              totalVotes: Math.max(0, data.totalVotes as number),
            },
          }));
        } catch {
          // ignore malformed stream packet
        }
      };
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadTallies();
      }
    };
    window.addEventListener('focus', handleVisibility);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      source?.close();
      window.removeEventListener('focus', handleVisibility);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [loadTallies]);

  const totalVotesAll = useMemo(
    () => Object.values(tallies).reduce((sum, t) => sum + (t?.totalVotes || 0), 0),
    [tallies]
  );

  const activeCount = useMemo(
    () =>
      campaigns.filter(
        (c) =>
          c.status === 'active' &&
          (!c.closesAt || c.closesAt.getTime() > Date.now())
      ).length,
    [campaigns]
  );

  const previewCampaign: VotingCampaign = useMemo(() => {
    const closesIso = fromDatetimeLocalValue(draft.closesAtLocal);
    return {
      id: draft.id || 'preview',
      title: draft.title.trim() || 'Sample Community Vote Title',
      description:
        draft.description.trim() ||
        'Choose your favorite option below after signing in with Discord or Google.',
      category: draft.category.trim() || 'Community Vote',
      status: draft.status,
      loginMode: draft.loginMode,
      allowChangeVote: draft.allowChangeVote,
      showResultsBeforeVote: draft.showResultsBeforeVote,
      cardLayout: draft.cardLayout,
      accentColor: /^#[0-9A-Fa-f]{6}$/.test(draft.accentColor) ? draft.accentColor : '#15803D',
      buttonLabel: draft.buttonLabel.trim() || 'Cast Vote',
      bannerImageUrl: draft.bannerImageUrl.trim(),
      closesAt: closesIso ? new Date(closesIso) : null,
      pinned: draft.pinned,
      options: draft.options,
      createdBy: 'admin',
      updatedBy: 'admin',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }, [draft]);

  const handleSaveCampaign = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const closesIso = fromDatetimeLocalValue(draft.closesAtLocal);
      const closesAt = closesIso ? new Date(closesIso) : null;
      await saveVotingCampaign({
        id: draft.id,
        title: draft.title,
        description: draft.description,
        category: draft.category,
        status: draft.status,
        loginMode: draft.loginMode,
        allowChangeVote: draft.allowChangeVote,
        showResultsBeforeVote: draft.showResultsBeforeVote,
        cardLayout: draft.cardLayout,
        accentColor: draft.accentColor,
        buttonLabel: draft.buttonLabel,
        bannerImageUrl: draft.bannerImageUrl,
        closesAt,
        pinned: draft.pinned,
        options: draft.options,
      });
      setFeedback({
        type: 'ok',
        text: draft.id ? 'Voting campaign updated and synced live.' : 'New voting campaign published.',
      });
      setEditing(false);
      setDraft(createBlankDraft());
      void loadTallies();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save voting campaign.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSavePageSettings = async () => {
    setSavingPageSettings(true);
    setFeedback(null);
    try {
      await saveRecruitmentConfig({
        channelName: config.channelName,
        channelTagline: config.channelTagline,
        availability: config.availability,
        availabilityBanner: config.availabilityBanner,
        requirements: config.requirements,
        questions: config.questions,
        programs: config.programs,
        scope: 'customization',
        siteCustomization: {
          ...config.siteCustomization,
          showVoteNav,
          navVoteLabel: navVoteLabel.trim() || 'Vote',
          votePageTitle: votePageTitle.trim() || 'COMMUNITY VOTING',
          votePageSubtitle: votePageSubtitle.trim(),
        },
      });
      setFeedback({ type: 'ok', text: 'Vote page navigation and header settings saved.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save Vote page settings.',
      });
    } finally {
      setSavingPageSettings(false);
    }
  };

  const handleQuickToggleStatus = async (campaign: VotingCampaign) => {
    const nextStatus: VotingStatus = campaign.status === 'active' ? 'closed' : 'active';
    try {
      await saveVotingCampaign({
        ...campaign,
        status: nextStatus,
      });
      setFeedback({
        type: 'ok',
        text: `Set "${campaign.title}" to ${nextStatus}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update status.',
      });
    }
  };

  const handleQuickTogglePin = async (campaign: VotingCampaign) => {
    try {
      await saveVotingCampaign({
        ...campaign,
        pinned: !campaign.pinned,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to toggle featured pin.',
      });
    }
  };

  const handleDelete = async (campaignId: string) => {
    try {
      await deleteVotingCampaign(campaignId);
      setConfirmDeleteId(null);
      setFeedback({ type: 'ok', text: 'Voting campaign deleted.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete campaign.',
      });
    }
  };

  const handleReset = async (campaignId: string) => {
    try {
      await resetVotingCampaignVotes(campaignId);
      setConfirmResetId(null);
      setDraftCountsByCampaign((prev) => {
        if (!(campaignId in prev)) return prev;
        const next = { ...prev };
        delete next[campaignId];
        return next;
      });
      setFeedback({ type: 'ok', text: 'Cleared all votes for this campaign.' });
      void loadTallies();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to reset votes.',
      });
    }
  };

  const getStepForCampaign = (campaignId: string): number => {
    const raw = Number(String(stepByCampaign[campaignId] ?? '1').trim());
    if (!Number.isFinite(raw)) return 1;
    return Math.min(1000, Math.max(1, Math.floor(raw)));
  };

  const parseDraftCount = (rawValue: string | undefined, fallback: number): number => {
    if (rawValue === undefined || rawValue.trim() === '') return Math.max(0, Math.floor(fallback));
    const parsed = Number(rawValue.trim());
    if (!Number.isFinite(parsed)) return Math.max(0, Math.floor(fallback));
    return Math.min(100_000, Math.max(0, Math.floor(parsed)));
  };

  const updateDraftOptionCount = (
    campaign: VotingCampaign,
    optionId: string,
    rawNext: string
  ) => {
    const baseCounts = tallies[campaign.id]?.optionCounts || {};
    setDraftCountsByCampaign((prev) => {
      const existing = prev[campaign.id] || {};
      const nextCampaignDraft: Record<string, string> = {
        ...existing,
        [optionId]: rawNext.replace(/[^\d]/g, '').slice(0, 6),
      };
      const hasDiff = campaign.options.some((opt) => {
        const baseVal = Math.max(0, Math.floor(baseCounts[opt.id] ?? 0));
        const val = parseDraftCount(nextCampaignDraft[opt.id], baseVal);
        return val !== baseVal;
      });
      const next = { ...prev };
      if (!hasDiff) {
        delete next[campaign.id];
      } else {
        next[campaign.id] = nextCampaignDraft;
      }
      return next;
    });
  };

  const nudgeDraftOptionCount = (
    campaign: VotingCampaign,
    optionId: string,
    direction: 1 | -1
  ) => {
    const step = getStepForCampaign(campaign.id);
    const baseVal = Math.max(0, Math.floor(tallies[campaign.id]?.optionCounts?.[optionId] ?? 0));
    const currentRaw = draftCountsByCampaign[campaign.id]?.[optionId];
    const currentVal = parseDraftCount(currentRaw, baseVal);
    const targetVal = Math.min(100_000, Math.max(0, currentVal + direction * step));
    updateDraftOptionCount(campaign, optionId, String(targetVal));
  };

  const discardDraftCounts = (campaignId: string) => {
    setDraftCountsByCampaign((prev) => {
      if (!(campaignId in prev)) return prev;
      const next = { ...prev };
      delete next[campaignId];
      return next;
    });
  };

  const handleSaveCustomCounts = async (campaign: VotingCampaign) => {
    const campaignDraft = draftCountsByCampaign[campaign.id];
    if (!campaignDraft) return;
    const baseCounts = tallies[campaign.id]?.optionCounts || {};
    const payload: Record<string, number> = {};
    for (const opt of campaign.options) {
      const baseVal = Math.max(0, Math.floor(baseCounts[opt.id] ?? 0));
      payload[opt.id] = parseDraftCount(campaignDraft[opt.id], baseVal);
    }

    setSavingCountsId(campaign.id);
    setFeedback(null);
    try {
      const result = await saveVotingCampaignOptionCounts(
        campaign.id,
        payload,
        campaign.options.map((o) => o.id)
      );
      setTallies((prev) => ({
        ...prev,
        [campaign.id]: {
          optionCounts: result.optionCounts,
          totalVotes: result.totalVotes,
        },
      }));
      discardDraftCounts(campaign.id);
      setFeedback({
        type: 'ok',
        text: `Saved custom vote counts for "${campaign.title}" (${result.totalVotes} total votes).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save custom vote counts.',
      });
    } finally {
      setSavingCountsId(null);
    }
  };

  const handleOpenVoters = async (campaign: VotingCampaign) => {
    setVoterViewCampaign(campaign);
    setVotersLoading(true);
    setVoters([]);
    try {
      const list = await fetchVotingCampaignVoters(campaign.id);
      setVoters(list);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to load voters.',
      });
    } finally {
      setVotersLoading(false);
    }
  };

  const handleCopyShare = async (campaignId: string) => {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}/vote?id=${encodeURIComponent(campaignId)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(campaignId);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const addOption = () => {
    if (draft.options.length >= 10) return;
    const idx = draft.options.length + 1;
    setDraft((prev) => ({
      ...prev,
      options: [
        ...prev.options,
        {
          id: `opt_${Date.now().toString(36).slice(-4)}_${idx}`,
          label: `Option ${idx}`,
          subtitle: '',
          color: OPTION_COLORS[prev.options.length % OPTION_COLORS.length],
        },
      ],
    }));
  };

  const updateOption = (index: number, patch: Partial<VotingOption>) => {
    setDraft((prev) => ({
      ...prev,
      options: prev.options.map((opt, idx) => (idx === index ? { ...opt, ...patch } : opt)),
    }));
  };

  const removeOption = (index: number) => {
    if (draft.options.length <= 2) return;
    setDraft((prev) => ({
      ...prev,
      options: prev.options.filter((_, idx) => idx !== index),
    }));
  };

  return (
    <div className="space-y-6">
      {/* Top KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 site-card-radius p-5">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Total Campaigns</p>
          <p className="font-mono text-3xl font-extrabold text-zinc-900 dark:text-zinc-100 mt-1 tabular-nums">
            {campaigns.length}
          </p>
        </div>
        <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 site-card-radius p-5">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Open for Voting</p>
          <p className="font-mono text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
            {activeCount}
          </p>
        </div>
        <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 site-card-radius p-5">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Total Verified Votes</p>
          <p className="font-mono text-3xl font-extrabold text-zinc-900 dark:text-zinc-100 mt-1 tabular-nums">
            {totalVotesAll}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 site-btn-radius border-2 px-4 py-3 text-xs font-bold ${
            feedback.type === 'ok'
              ? 'border-emerald-700 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'border-rose-700 bg-rose-50 text-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {feedback.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
            {feedback.text}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="cursor-pointer opacity-70 hover:opacity-100"
            aria-label="Dismiss message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Vote Page Header & Nav Settings */}
      <section className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 site-card-radius p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-poster text-2xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100">
              Vote Page &amp; Navigation
            </h3>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Show or hide the /vote link in your header and customize the heading shown to voters.
            </p>
          </div>
          <button
            type="button"
            disabled={savingPageSettings}
            onClick={() => void handleSavePageSettings()}
            className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 site-btn-radius site-accent-bg text-white text-xs font-extrabold uppercase tracking-wider hover:opacity-95 disabled:opacity-50"
          >
            {savingPageSettings ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            Save Page Settings
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="flex items-center gap-3 pt-1">
            <input
              id="toggle-vote-nav"
              type="checkbox"
              checked={showVoteNav}
              onChange={(e) => setShowVoteNav(e.target.checked)}
              className="w-4 h-4 accent-[#15803D]"
            />
            <label htmlFor="toggle-vote-nav" className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
              Show Vote link in navbar
            </label>
          </div>
          <div>
            <label className={labelCls}>Navbar Label</label>
            <input
              type="text"
              value={navVoteLabel}
              maxLength={32}
              onChange={(e) => setNavVoteLabel(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Page Title</label>
            <input
              type="text"
              value={votePageTitle}
              maxLength={120}
              onChange={(e) => setVotePageTitle(e.target.value)}
              className={inputCls}
            />
          </div>
        </div>

        <div>
          <label className={labelCls}>Page Subtitle</label>
          <input
            type="text"
            value={votePageSubtitle}
            maxLength={360}
            onChange={(e) => setVotePageSubtitle(e.target.value)}
            className={inputCls}
          />
        </div>
      </section>

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-poster text-2xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100">
          {editing ? (draft.id ? 'Customize Campaign' : 'Create Voting Campaign') : 'Voting Campaigns'}
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadTallies()}
            disabled={loadingTallies}
            className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius border-2 border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#241A1F] text-xs font-bold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingTallies ? 'animate-spin' : ''}`} />
            Refresh Counts
          </button>
          {editing ? (
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setDraft(createBlankDraft());
              }}
              className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius border-2 border-zinc-300 dark:border-zinc-700 text-xs font-bold text-zinc-800 dark:text-zinc-200"
            >
              <X className="w-3.5 h-3.5" />
              Cancel
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraft(createBlankDraft());
                setEditing(true);
              }}
              className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg text-white text-xs font-extrabold uppercase tracking-wider hover:opacity-95"
            >
              <Plus className="w-4 h-4" />
              New Vote
            </button>
          )}
        </div>
      </div>

      {/* Editor + Live Preview */}
      {editing && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-7 bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 site-card-radius p-5 sm:p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className={labelCls}>Vote Question / Title</label>
                <input
                  type="text"
                  maxLength={160}
                  placeholder="Which weekend SMP event should we host?"
                  value={draft.title}
                  onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
                  className={inputCls}
                />
              </div>

              <div className="sm:col-span-2">
                <label className={labelCls}>Description</label>
                <textarea
                  rows={2}
                  maxLength={600}
                  placeholder="Optional context or rules for voters."
                  value={draft.description}
                  onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Category</label>
                <input
                  type="text"
                  maxLength={48}
                  value={draft.category}
                  onChange={(e) => setDraft((p) => ({ ...p, category: e.target.value }))}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Submit Button Label</label>
                <input
                  type="text"
                  maxLength={40}
                  value={draft.buttonLabel}
                  onChange={(e) => setDraft((p) => ({ ...p, buttonLabel: e.target.value }))}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>Required Voter Login</label>
                <select
                  value={draft.loginMode}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, loginMode: e.target.value as VotingLoginMode }))
                  }
                  className={inputCls}
                >
                  <option value="both">Discord or Google</option>
                  <option value="discord">Discord Only</option>
                  <option value="google">Google Only</option>
                </select>
              </div>

              <div>
                <label className={labelCls}>Status</label>
                <select
                  value={draft.status}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, status: e.target.value as VotingStatus }))
                  }
                  className={inputCls}
                >
                  <option value="active">Active (Open)</option>
                  <option value="closed">Closed (Results Only)</option>
                  <option value="draft">Draft (Admin Only)</option>
                </select>
              </div>

              <div>
                <label className={labelCls}>Card Layout</label>
                <select
                  value={draft.cardLayout}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, cardLayout: e.target.value as VotingCardLayout }))
                  }
                  className={inputCls}
                >
                  <option value="list">Stacked List</option>
                  <option value="grid">2-Column Grid</option>
                </select>
              </div>

              <div>
                <label className={labelCls}>Optional Deadline</label>
                <input
                  type="datetime-local"
                  value={draft.closesAtLocal}
                  onChange={(e) => setDraft((p) => ({ ...p, closesAtLocal: e.target.value }))}
                  className={inputCls}
                />
              </div>

              <div className="sm:col-span-2">
                <label className={labelCls}>Banner Image URL (optional https:// or /assets/)</label>
                <input
                  type="text"
                  maxLength={500}
                  placeholder="https://... or /assets/..."
                  value={draft.bannerImageUrl}
                  onChange={(e) => setDraft((p) => ({ ...p, bannerImageUrl: e.target.value }))}
                  className={inputCls}
                />
              </div>

              <div className="sm:col-span-2 space-y-2">
                <label className={labelCls}>Accent Color</label>
                <div className="flex flex-wrap items-center gap-2">
                  {ACCENT_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, accentColor: hex }))}
                      style={{ backgroundColor: hex }}
                      aria-label={`Set accent color ${hex}`}
                      className={`cursor-pointer w-8 h-8 rounded-full border-2 transition-transform ${
                        draft.accentColor.toUpperCase() === hex
                          ? 'border-zinc-900 dark:border-white scale-110'
                          : 'border-transparent'
                      }`}
                    />
                  ))}
                  <input
                    type="text"
                    value={draft.accentColor}
                    maxLength={7}
                    onChange={(e) => setDraft((p) => ({ ...p, accentColor: e.target.value }))}
                    className="w-28 site-btn-radius border-2 border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#241A1F] px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                  />
                </div>
              </div>
            </div>

            {/* Behavior Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <label className="flex items-center gap-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.allowChangeVote}
                  onChange={(e) => setDraft((p) => ({ ...p, allowChangeVote: e.target.checked }))}
                  className="w-4 h-4 accent-[#15803D]"
                />
                Allow vote changes
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showResultsBeforeVote}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, showResultsBeforeVote: e.target.checked }))
                  }
                  className="w-4 h-4 accent-[#15803D]"
                />
                Show results before vote
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.pinned}
                  onChange={(e) => setDraft((p) => ({ ...p, pinned: e.target.checked }))}
                  className="w-4 h-4 accent-[#15803D]"
                />
                Pin to top
              </label>
            </div>

            {/* Options */}
            <div className="space-y-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                  Options ({draft.options.length} / 10)
                </span>
                <button
                  type="button"
                  disabled={draft.options.length >= 10}
                  onClick={addOption}
                  className="cursor-pointer inline-flex items-center gap-1 px-3 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 text-xs font-bold text-zinc-800 dark:text-zinc-200 disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Option
                </button>
              </div>

              <div className="space-y-2.5">
                {draft.options.map((opt, idx) => (
                  <div
                    key={opt.id}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center pb-2.5 border-b border-zinc-100 dark:border-zinc-800 last:border-b-0"
                  >
                    <input
                      type="color"
                      value={/^#[0-9A-Fa-f]{6}$/.test(opt.color) ? opt.color : '#15803D'}
                      onChange={(e) => updateOption(idx, { color: e.target.value.toUpperCase() })}
                      aria-label={`Option ${idx + 1} color`}
                      className="sm:col-span-1 w-9 h-9 rounded cursor-pointer border border-zinc-300 dark:border-zinc-700 bg-transparent"
                    />
                    <input
                      type="text"
                      maxLength={120}
                      placeholder={`Option ${idx + 1} label`}
                      value={opt.label}
                      onChange={(e) => updateOption(idx, { label: e.target.value })}
                      className={`sm:col-span-5 ${inputCls}`}
                    />
                    <input
                      type="text"
                      maxLength={180}
                      placeholder="Short subtitle (optional)"
                      value={opt.subtitle || ''}
                      onChange={(e) => updateOption(idx, { subtitle: e.target.value })}
                      className={`sm:col-span-5 ${inputCls}`}
                    />
                    <button
                      type="button"
                      disabled={draft.options.length <= 2}
                      onClick={() => removeOption(idx)}
                      aria-label={`Remove option ${idx + 1}`}
                      className="sm:col-span-1 cursor-pointer p-2 text-zinc-500 hover:text-rose-600 disabled:opacity-30 justify-self-end"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveCampaign()}
                className="cursor-pointer inline-flex items-center gap-2 px-6 py-2.5 site-btn-radius site-accent-bg text-white text-xs font-extrabold uppercase tracking-wider hover:opacity-95 disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {draft.id ? 'Save Changes' : 'Publish Vote'}
              </button>
            </div>
          </div>

          <div className="xl:col-span-5 space-y-2">
            <p className="text-xs font-bold text-zinc-600 dark:text-zinc-400">Live Card Preview</p>
            <VotingCampaignCard
              campaign={previewCampaign}
              tally={
                draft.id && tallies[draft.id]
                  ? tallies[draft.id]
                  : {
                      optionCounts: Object.fromEntries(
                        draft.options.map((o, idx) => [o.id, (idx + 1) * 4])
                      ),
                      totalVotes: draft.options.reduce((s, _o, idx) => s + (idx + 1) * 4, 0),
                    }
              }
              discordConnected
              googleConnected
              isPreview
            />
          </div>
        </div>
      )}

      {/* Existing Campaigns List */}
      {!editing && (
        campaigns.length === 0 ? (
          <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 site-card-radius p-10 text-center space-y-3">
            <Vote className="w-8 h-8 mx-auto text-emerald-700 dark:text-emerald-400" />
            <p className="font-poster text-2xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100">
              No Voting Campaigns Created
            </p>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-md mx-auto">
              Create your first customizable vote and require voters to log in with Discord, Google, or either account.
            </p>
            <button
              type="button"
              onClick={() => {
                setDraft(createBlankDraft());
                setEditing(true);
              }}
              className="cursor-pointer inline-flex items-center gap-2 px-5 py-2.5 site-btn-radius site-accent-bg text-white text-xs font-extrabold uppercase tracking-wider"
            >
              <Plus className="w-4 h-4" /> Create First Vote
            </button>
          </div>
        ) : (
          <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 site-card-radius divide-y divide-zinc-200 dark:divide-zinc-800 overflow-hidden">
            {campaigns.map((c) => {
              const t = tallies[c.id];
              const baseCounts = t?.optionCounts || {};
              const count = t?.totalVotes ?? 0;
              const isCountsOpen = expandedCountsId === c.id;
              const campaignDraft = draftCountsByCampaign[c.id];
              const stepVal = getStepForCampaign(c.id);
              const isSavingThis = savingCountsId === c.id;

              const previewCounts: Record<string, number> = {};
              let previewTotal = 0;
              let changedOptions = 0;
              for (const opt of c.options) {
                const baseVal = Math.max(0, Math.floor(baseCounts[opt.id] ?? 0));
                const nextVal = campaignDraft
                  ? parseDraftCount(campaignDraft[opt.id], baseVal)
                  : baseVal;
                previewCounts[opt.id] = nextVal;
                previewTotal += nextVal;
                if (nextVal !== baseVal) changedOptions += 1;
              }
              const netDelta = previewTotal - count;
              const hasUnsavedCounts = changedOptions > 0;

              return (
                <div key={c.id} className="p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                        <span className="font-semibold" style={{ color: c.accentColor }}>
                          {c.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{c.status}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {c.loginMode === 'both'
                            ? 'Discord or Google'
                            : c.loginMode === 'discord'
                            ? 'Discord only'
                            : 'Google only'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums font-mono">
                          {hasUnsavedCounts ? (
                            <>
                              {count} →{' '}
                              <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                {previewTotal}
                              </span>{' '}
                              votes
                            </>
                          ) : (
                            `${count} votes`
                          )}
                        </span>
                        {c.pinned && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100">Pinned</span>
                          </>
                        )}
                      </div>
                      <h4 className="font-poster text-xl sm:text-2xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-tight">
                        {c.title}
                      </h4>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedCountsId(isCountsOpen ? null : c.id)}
                        aria-expanded={isCountsOpen}
                        className={`cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border text-xs font-bold ${
                          isCountsOpen || hasUnsavedCounts
                            ? 'border-emerald-700 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                            : 'border-zinc-300 dark:border-zinc-600 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        {hasUnsavedCounts ? `Counts (${changedOptions} unsaved)` : 'Counts'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDraft(campaignToDraft(c));
                          setEditing(true);
                        }}
                        className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 text-xs font-bold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleQuickToggleStatus(c)}
                        className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 text-xs font-bold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                      >
                        {c.status === 'active' ? 'Close' : 'Reopen'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleQuickTogglePin(c)}
                        className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 text-xs font-bold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                      >
                        <Pin className="w-3.5 h-3.5" /> {c.pinned ? 'Unpin' : 'Pin'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleOpenVoters(c)}
                        className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 text-xs font-bold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                      >
                        <Users className="w-3.5 h-3.5" /> Voters
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyShare(c.id)}
                        className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 text-xs font-bold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                      >
                        {copiedId === c.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedId === c.id ? 'Copied' : 'Link'}
                      </button>
                      {confirmResetId === c.id ? (
                        <button
                          type="button"
                          onClick={() => void handleReset(c.id)}
                          className="cursor-pointer px-3 py-1.5 site-btn-radius bg-amber-600 text-white text-xs font-bold"
                        >
                          Confirm Reset
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmResetId(c.id)}
                          className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 text-xs font-bold text-zinc-700 dark:text-zinc-300"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Reset
                        </button>
                      )}
                      {confirmDeleteId === c.id ? (
                        <button
                          type="button"
                          onClick={() => void handleDelete(c.id)}
                          className="cursor-pointer px-3 py-1.5 site-btn-radius bg-rose-600 text-white text-xs font-bold"
                        >
                          Confirm Delete
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(c.id)}
                          className="cursor-pointer p-1.5 text-zinc-500 hover:text-rose-600"
                          aria-label={`Delete ${c.title}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isCountsOpen && (
                    <div className="bg-zinc-50 dark:bg-[#241A1F] border border-zinc-200 dark:border-zinc-700 site-card-radius p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                          Custom Option Vote Counts
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                            Step:
                          </span>
                          {[1, 5, 10, 25, 50].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                setStepByCampaign((prev) => ({
                                  ...prev,
                                  [c.id]: String(preset),
                                }))
                              }
                              className={`cursor-pointer px-2 py-0.5 site-btn-radius border text-[11px] font-mono font-bold ${
                                stepVal === preset
                                  ? 'site-accent-bg text-white border-transparent'
                                  : 'border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-zinc-700 dark:text-zinc-300'
                              }`}
                            >
                              ±{preset}
                            </button>
                          ))}
                          <input
                            type="number"
                            min={1}
                            max={1000}
                            value={stepByCampaign[c.id] ?? '1'}
                            onChange={(e) =>
                              setStepByCampaign((prev) => ({
                                ...prev,
                                [c.id]: e.target.value,
                              }))
                            }
                            onBlur={() =>
                              setStepByCampaign((prev) => ({
                                ...prev,
                                [c.id]: String(getStepForCampaign(c.id)),
                              }))
                            }
                            aria-label={`Custom vote step for ${c.title}`}
                            className="w-16 site-btn-radius border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2 py-0.5 text-[11px] font-mono font-bold text-zinc-900 dark:text-zinc-100"
                          />
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        {c.options.map((opt) => {
                          const baseVal = Math.max(0, Math.floor(baseCounts[opt.id] ?? 0));
                          const val = previewCounts[opt.id] ?? baseVal;
                          const delta = val - baseVal;
                          const pct = previewTotal > 0 ? Math.round((val / previewTotal) * 100) : 0;
                          const inputValue =
                            campaignDraft?.[opt.id] !== undefined
                              ? campaignDraft[opt.id]
                              : String(val);

                          return (
                            <div key={opt.id} className="space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: opt.color }}
                                  />
                                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                    {opt.label}
                                  </span>
                                  <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums shrink-0">
                                    ({pct}%)
                                  </span>
                                  {delta !== 0 && (
                                    <span
                                      className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                                        delta > 0
                                          ? 'border-emerald-400 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200'
                                          : 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-700 dark:bg-rose-950/60 dark:text-rose-200'
                                      }`}
                                    >
                                      {delta > 0 ? `+${delta}` : delta}
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={isSavingThis || val <= 0}
                                    onClick={() => nudgeDraftOptionCount(c, opt.id, -1)}
                                    aria-label={`Decrease "${opt.label}" by ${stepVal}`}
                                    className="cursor-pointer inline-flex items-center justify-center gap-0.5 min-w-[28px] h-7 px-1.5 site-btn-radius border border-rose-300 dark:border-rose-700 bg-white dark:bg-[#1B1317] text-[11px] font-mono font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-35"
                                  >
                                    <Minus className="w-3 h-3" />
                                    {stepVal > 1 ? stepVal : null}
                                  </button>
                                  <input
                                    type="number"
                                    min={0}
                                    max={100000}
                                    disabled={isSavingThis}
                                    value={inputValue}
                                    onChange={(e) =>
                                      updateDraftOptionCount(c, opt.id, e.target.value)
                                    }
                                    aria-label={`Custom vote count for "${opt.label}"`}
                                    className="w-20 h-7 site-btn-radius border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2 text-center text-xs font-mono font-bold tabular-nums text-zinc-900 dark:text-zinc-100 disabled:opacity-50"
                                  />
                                  <button
                                    type="button"
                                    disabled={isSavingThis || val >= 100000}
                                    onClick={() => nudgeDraftOptionCount(c, opt.id, 1)}
                                    aria-label={`Increase "${opt.label}" by ${stepVal}`}
                                    className="cursor-pointer inline-flex items-center justify-center gap-0.5 min-w-[28px] h-7 px-1.5 site-btn-radius border border-emerald-400 dark:border-emerald-700 bg-white dark:bg-[#1B1317] text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 disabled:opacity-35"
                                  >
                                    <Plus className="w-3 h-3" />
                                    {stepVal > 1 ? stepVal : null}
                                  </button>
                                </div>
                              </div>

                              <div className="h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                                <div
                                  className="h-full rounded-full transition-transform duration-200 origin-left"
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

                      {hasUnsavedCounts && (
                        <div className="pt-2.5 border-t border-dashed border-emerald-600/40 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-amber-800 dark:text-amber-200">
                            Unsaved count changes ({changedOptions}{' '}
                            {changedOptions === 1 ? 'option' : 'options'}
                            {netDelta !== 0 ? ` · ${netDelta > 0 ? `+${netDelta}` : netDelta} net` : ''})
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isSavingThis}
                              onClick={() => discardDraftCounts(c.id)}
                              className="cursor-pointer inline-flex items-center gap-1 px-3 py-1.5 site-btn-radius border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[11px] font-bold text-zinc-700 dark:text-zinc-200 disabled:opacity-40"
                            >
                              <X className="w-3 h-3" /> Discard
                            </button>
                            <button
                              type="button"
                              disabled={isSavingThis}
                              onClick={() => void handleSaveCustomCounts(c)}
                              className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-1.5 site-btn-radius site-accent-bg text-white text-[11px] font-extrabold uppercase tracking-wider disabled:opacity-50"
                            >
                              {isSavingThis ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Save className="w-3.5 h-3.5" />
                              )}
                              {isSavingThis ? 'Saving...' : 'Save Counts'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}

      {/* Voters Drawer / Modal */}
      {voterViewCampaign && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 site-card-radius w-full max-w-xl max-h-[80vh] flex flex-col overflow-hidden">
            <div className="p-5 border-b border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-3">
              <div>
                <h4 className="font-poster text-2xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100">
                  Recent Voters
                </h4>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  {voterViewCampaign.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setVoterViewCampaign(null)}
                className="cursor-pointer p-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                aria-label="Close voters modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1">
              {votersLoading ? (
                <div className="py-10 flex items-center justify-center gap-2 text-sm text-zinc-500">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading voter list...
                </div>
              ) : voters.length === 0 ? (
                <p className="text-sm text-zinc-600 dark:text-zinc-400 text-center py-8">
                  No votes have been cast in this campaign yet.
                </p>
              ) : (
                <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {voters.map((v, idx) => {
                    const optLabel =
                      voterViewCampaign.options.find((o) => o.id === v.optionId)?.label || v.optionId;
                    return (
                      <div key={`${v.displayName}-${idx}`} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-zinc-900 dark:text-zinc-100 truncate">
                            {v.displayName}
                          </p>
                          <p className="text-zinc-500 dark:text-zinc-400">
                            {v.provider === 'discord' ? 'Discord' : 'Google'} · {new Date(v.votedAt).toLocaleString()}
                          </p>
                        </div>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                          {optLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
