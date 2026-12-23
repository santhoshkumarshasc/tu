import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  Download,
  Globe,
  Image as ImageIcon,
  Layout,
  MapPin,
  Megaphone,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  Shield,
  ShieldAlert,
  Sparkles,
  Terminal,
  Timer,
  Trash2,
  Trophy,
  Type,
  Upload,
  Users,
} from 'lucide-react';
import { auth } from '../../firebase';
import {
  DEFAULT_CHAT_SCENARIOS,
  DEFAULT_LAUNCH_COUNTDOWN,
  DEFAULT_PROCESS_STEPS,
  DEFAULT_RESPONSIBILITIES,
  DEFAULT_SITE_CUSTOMIZATION,
  DEFAULT_SMP_COMMANDS,
  DEFAULT_SMP_CONFIG,
  DEFAULT_SMP_RULES,
  DEFAULT_TEAM_MEMBERS,
  LEADERBOARD_CATEGORIES,
  TEAM_ROLE_CATEGORIES,
  THEME_PRESETS,
  type CardRadiusOption,
  type ContainerWidthOption,
  type DisplayFontOption,
  type FestivalThemeMode,
  type HeroLayoutOption,
  type LaunchCountdownConfig,
  type LeaderboardCategory,
  type LeaderboardEntry,
  type RecruitmentConfig,
  type SiteCustomization,
  type SmpCommandItem,
  type SmpEventItem,
  type SmpRuleItem,
  type SmpServerConfig,
  type SmpWarpItem,
  type TeamImageAlign,
  type TeamImageSide,
  type TeamMember,
  type TeamRoleCategory,
  type TeamSocialLink,
} from '../../types';
import { saveRecruitmentConfig } from '../../services/firestoreService';
import {
  fromDatetimeLocalValue,
  toDatetimeLocalValue,
} from '../../utils/smpFeatures';
import { getFirstZodError, siteCustomizationSchema } from '../../validation/schemas';
import { ImageUploadField } from '../ImageUploadField';
import { AdminLiveSitePreview } from './AdminLiveSitePreview';
import { SeasonalFestivalPanel } from './SeasonalFestivalPanel';
import { resolveFestivalConfig } from '../../utils/festivalUtils';
import retroMascotUrl from '../../assets/images/retro_studio_mascot_1796444311746.jpg';

interface SiteCustomizerPanelProps {
  config: RecruitmentConfig;
}

type CustomizerSection =
  | 'theme'
  | 'seasonal'
  | 'branding'
  | 'smp'
  | 'leaderboard'
  | 'team'
  | 'pages'
  | 'footer';

const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

const BUNDLED_LOGOS: Array<{ label: string; url: string }> = [
  { label: 'Tamil Ulagam Reborn 2026', url: '/assets/aistudio/image_de800389.png' },
  { label: 'Tamil Ulagam Emblem', url: '/src/assets/images/tamil_ulagam_emblem_1797824317435.jpg' },
  { label: 'Crimson Badge', url: '/assets/aistudio/image_59f0ecd8.png' },
  { label: 'Studio Emblem', url: '/assets/aistudio/image_a1264385.png' },
];

const BUNDLED_MASCOTS: Array<{ label: string; url: string }> = [
  { label: 'Tamil Ulagam Reborn 2026', url: '/assets/aistudio/image_de800389.png' },
  { label: 'Temple Hero', url: '/src/assets/images/tamil_ulagam_hero_1797824317983.jpg' },
  { label: 'Poster Mascot', url: '/assets/aistudio/image_17334fcd.png' },
  { label: 'Retro Mascot', url: retroMascotUrl },
];

export const SiteCustomizerPanel: React.FC<SiteCustomizerPanelProps> = ({ config }) => {
  const [section, setSection] = useState<CustomizerSection>('theme');
  const [livePreviewOpen, setLivePreviewOpen] = useState(true);
  const [channelName, setChannelName] = useState(config.channelName);
  const [channelTagline, setChannelTagline] = useState(config.channelTagline);
  const [draft, setDraft] = useState<SiteCustomization>(config.siteCustomization);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [livePluginEntries, setLivePluginEntries] = useState<LeaderboardEntry[]>([]);
  const [livePluginSyncedAt, setLivePluginSyncedAt] = useState<string | null>(null);
  const [livePluginLoading, setLivePluginLoading] = useState(false);
  const [clearingPluginCache, setClearingPluginCache] = useState(false);
  const [confirmClearPluginCache, setConfirmClearPluginCache] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  const loadLivePluginLeaderboard = async () => {
    setLivePluginLoading(true);
    try {
      const resp = await fetch('/api/leaderboard');
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        entries?: LeaderboardEntry[];
        syncedAt?: string | null;
      };
      if (Array.isArray(data.entries)) {
        setLivePluginEntries(data.entries);
      }
      setLivePluginSyncedAt(typeof data.syncedAt === 'string' ? data.syncedAt : null);
    } catch {
      // ignore transient network errors
    } finally {
      setLivePluginLoading(false);
    }
  };

  useEffect(() => {
    if (section === 'leaderboard') {
      void loadLivePluginLeaderboard();
    }
  }, [section]);

  const handleImportLivePluginLeaderboard = () => {
    if (livePluginEntries.length === 0) return;
    const mergedMap = new Map<string, LeaderboardEntry>();
    for (const entry of draft.leaderboardEntries || []) {
      mergedMap.set(`${entry.category}:${entry.ign.trim().toLowerCase()}`, entry);
    }
    for (const live of livePluginEntries) {
      const key = `${live.category}:${live.ign.trim().toLowerCase()}`;
      const existing = mergedMap.get(key);
      mergedMap.set(key, {
        ...live,
        clan: existing?.clan || live.clan || '',
        badge: existing?.badge || live.badge || '',
      });
    }
    const merged = Array.from(mergedMap.values()).sort((a, b) => b.value - a.value);
    updateField('leaderboardEntries', merged);
    setStatusMessage(
      `Imported ${livePluginEntries.length} live plugin stat entries into your leaderboard draft. Click "Save Site Settings" to publish to Firestore.`
    );
  };

  const handleClearLivePluginLeaderboard = async () => {
    if (!confirmClearPluginCache) {
      setConfirmClearPluginCache(true);
      return;
    }
    setClearingPluginCache(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        setErrorMessage('Sign in as an administrator to clear the live plugin leaderboard cache.');
        return;
      }
      const resp = await fetch('/api/admin/leaderboard', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await resp.json().catch(() => ({}))) as { error?: string; clearedCount?: number };
      if (!resp.ok) {
        setErrorMessage(data.error || 'Failed to clear live plugin leaderboard cache.');
        return;
      }
      setLivePluginEntries([]);
      setLivePluginSyncedAt(null);
      setConfirmClearPluginCache(false);
      setStatusMessage(`Cleared ${data.clearedCount ?? 0} cached plugin leaderboard entries.`);
    } catch {
      setErrorMessage('Network error while clearing live plugin leaderboard cache.');
    } finally {
      setClearingPluginCache(false);
    }
  };
  const buildConfigFingerprint = (
    name: string,
    tagline: string,
    custom: SiteCustomization
  ) => JSON.stringify({ channelName: name, channelTagline: tagline, siteCustomization: custom });

  const lastSyncedFingerprintRef = useRef<string>(
    buildConfigFingerprint(config.channelName, config.channelTagline, config.siteCustomization)
  );
  const draftFingerprintRef = useRef<string>(
    buildConfigFingerprint(channelName, channelTagline, draft)
  );
  draftFingerprintRef.current = buildConfigFingerprint(channelName, channelTagline, draft);

  useEffect(() => {
    const nextFingerprint = buildConfigFingerprint(
      config.channelName,
      config.channelTagline,
      config.siteCustomization
    );
    if (nextFingerprint === lastSyncedFingerprintRef.current) return;

    const currentDraftFingerprint = draftFingerprintRef.current;
    if (currentDraftFingerprint !== lastSyncedFingerprintRef.current) {
      // Echo of our own save or a concurrent edit while user has unsaved changes.
      if (nextFingerprint === currentDraftFingerprint) {
        lastSyncedFingerprintRef.current = nextFingerprint;
      }
      return;
    }

    lastSyncedFingerprintRef.current = nextFingerprint;
    setChannelName(config.channelName);
    setChannelTagline(config.channelTagline);
    setDraft(config.siteCustomization);
  }, [config]);

  const MAX_CUSTOMIZATION_BYTES = 900_000;
  const draftByteSize = useMemo(
    () => new Blob([JSON.stringify(draft)]).size,
    [draft]
  );

  const isDirty = useMemo(() => {
    return (
      channelName !== config.channelName ||
      channelTagline !== config.channelTagline ||
      JSON.stringify(draft) !== JSON.stringify(config.siteCustomization)
    );
  }, [channelName, channelTagline, draft, config]);

  const updateField = <K extends keyof SiteCustomization>(key: K, value: SiteCustomization[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const smpDraft: SmpServerConfig = {
    ...DEFAULT_SMP_CONFIG,
    ...(draft.smpConfig || {}),
  };

  const updateSmpField = <K extends keyof SmpServerConfig>(key: K, value: SmpServerConfig[K]) => {
    setDraft((prev) => ({
      ...prev,
      smpConfig: {
        ...DEFAULT_SMP_CONFIG,
        ...(prev.smpConfig || {}),
        [key]: value,
      },
    }));
  };

  const smpWarps: SmpWarpItem[] = draft.smpWarps || [];

  const addSmpWarp = () => {
    const nextWarp: SmpWarpItem = {
      id: `warp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: '',
      dimension: 'Overworld',
      coords: 'X: 0  Y: 70  Z: 0',
      command: '/warp ',
      summary: '',
      imageUrl: '',
    };
    updateField('smpWarps', [...smpWarps, nextWarp]);
  };

  const updateSmpWarp = (id: string, patch: Partial<SmpWarpItem>) => {
    updateField(
      'smpWarps',
      smpWarps.map((warp) => (warp.id === id ? { ...warp, ...patch } : warp))
    );
  };

  const removeSmpWarp = (id: string) => {
    updateField(
      'smpWarps',
      smpWarps.filter((warp) => warp.id !== id)
    );
  };

  const smpEvents: SmpEventItem[] = draft.smpEvents || [];

  const addSmpEvent = () => {
    const nextDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    nextDate.setSeconds(0, 0);
    const nextEvent: SmpEventItem = {
      id: `event_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: '',
      schedule: '',
      mode: '',
      reward: '',
      summary: '',
      startIso: nextDate.toISOString(),
      durationHours: 1.5,
    };
    updateField('smpEvents', [...smpEvents, nextEvent]);
  };

  const updateSmpEvent = (id: string, patch: Partial<SmpEventItem>) => {
    updateField(
      'smpEvents',
      smpEvents.map((event) => (event.id === id ? { ...event, ...patch } : event))
    );
  };

  const removeSmpEvent = (id: string) => {
    updateField(
      'smpEvents',
      smpEvents.filter((event) => event.id !== id)
    );
  };

  const countdownDraft: LaunchCountdownConfig = {
    ...DEFAULT_LAUNCH_COUNTDOWN,
    ...(draft.launchCountdown || {}),
  };

  const updateCountdownField = <K extends keyof LaunchCountdownConfig>(
    key: K,
    value: LaunchCountdownConfig[K]
  ) => {
    setDraft((prev) => ({
      ...prev,
      launchCountdown: {
        ...DEFAULT_LAUNCH_COUNTDOWN,
        ...(prev.launchCountdown || {}),
        [key]: value,
      },
    }));
  };

  const setCountdownOffsetDays = (days: number) => {
    const next = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    next.setSeconds(0, 0);
    updateCountdownField('targetIso', next.toISOString());
    updateCountdownField('enabled', true);
  };

  const leaderboardEntries: LeaderboardEntry[] = draft.leaderboardEntries || [];

  const addLeaderboardEntry = () => {
    const nextEntry: LeaderboardEntry = {
      id: `lb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ign: '',
      category: 'Playtime',
      value: 0,
      unit: 'hrs',
      clan: '',
      badge: '',
    };
    updateField('leaderboardEntries', [...leaderboardEntries, nextEntry]);
  };

  const updateLeaderboardEntry = (id: string, patch: Partial<LeaderboardEntry>) => {
    updateField(
      'leaderboardEntries',
      leaderboardEntries.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry))
    );
  };

  const removeLeaderboardEntry = (id: string) => {
    updateField(
      'leaderboardEntries',
      leaderboardEntries.filter((entry) => entry.id !== id)
    );
  };

  const teamMembers: TeamMember[] = draft.teamMembers || DEFAULT_TEAM_MEMBERS;

  const addTeamMember = () => {
    const nextMember: TeamMember = {
      id: `tm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: '',
      ign: '',
      role: 'SMP Moderator',
      category: 'Moderator',
      bio: '',
      avatarUrl: '',
      discordHandle: '',
      youtubeHandle: '',
      specialty: '',
    };
    updateField('teamMembers', [...teamMembers, nextMember]);
  };

  const updateTeamMember = (id: string, patch: Partial<TeamMember>) => {
    updateField(
      'teamMembers',
      teamMembers.map((member) => (member.id === id ? { ...member, ...patch } : member))
    );
  };

  const removeTeamMember = (id: string) => {
    updateField(
      'teamMembers',
      teamMembers.filter((member) => member.id !== id)
    );
  };

  const applyThemePreset = (preset: (typeof THEME_PRESETS)[number]) => {
    setDraft((prev) => {
      const currentFestival = resolveFestivalConfig(prev);
      return {
        ...prev,
        primaryAccentColor: preset.primaryAccentColor,
        heroStartColor: preset.heroStartColor,
        heroEndColor: preset.heroEndColor,
        pageBgColor: preset.pageBgColor,
        surfaceTintColor: preset.surfaceTintColor,
        inkColor: preset.inkColor,
        headerBgColor: preset.headerBgColor,
        footerBgColor: preset.footerBgColor,
        ...(preset.festivalTheme
          ? {
              festivalTheme: preset.festivalTheme,
              festivalDecorationsEnabled: true,
              festivalConfig: {
                ...currentFestival,
                enabled: true,
                theme: preset.festivalTheme,
              },
            }
          : {}),
      };
    });
    setStatusMessage(`Loaded "${preset.label}" full-site palette. Publish Changes when ready.`);
    setErrorMessage(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      if (draftByteSize > MAX_CUSTOMIZATION_BYTES) {
        throw new Error(
          'Your customization data (including uploaded local images) exceeds the 900 KB storage limit. Replace a few large images with URLs or smaller files and try again.'
        );
      }
      await saveRecruitmentConfig({
        channelName,
        channelTagline,
        availability: config.availability,
        availabilityBanner: config.availabilityBanner,
        requirements: config.requirements,
        questions: config.questions,
        siteCustomization: draft,
        programs: config.programs,
        scope: 'customization',
      });
      lastSyncedFingerprintRef.current = buildConfigFingerprint(
        channelName,
        channelTagline,
        draft
      );
      setStatusMessage('Site customization published and applied across all public pages.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save site customization.');
    } finally {
      setSaving(false);
    }
  };

  const smpCommands: SmpCommandItem[] = Array.isArray(draft.smpCommands)
    ? draft.smpCommands
    : DEFAULT_SMP_COMMANDS;

  const addSmpCommand = () => {
    const nextCmd: SmpCommandItem = {
      command: '/command',
      category: 'Warps',
      description: 'Describe what this command does for players.',
      example: '',
    };
    updateField('smpCommands', [...smpCommands, nextCmd]);
  };

  const updateSmpCommand = (idx: number, patch: Partial<SmpCommandItem>) => {
    updateField(
      'smpCommands',
      smpCommands.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const removeSmpCommand = (idx: number) => {
    updateField(
      'smpCommands',
      smpCommands.filter((_, i) => i !== idx)
    );
  };

  const smpRules: SmpRuleItem[] = Array.isArray(draft.smpRules)
    ? draft.smpRules
    : DEFAULT_SMP_RULES;

  const addSmpRule = () => {
    const nextRule: SmpRuleItem = {
      num: String(smpRules.length + 1).padStart(2, '0'),
      title: 'New Server Rule',
      detail: 'Explain the expected player behavior clearly.',
      penalty: 'Warning / Temp Mute',
    };
    updateField('smpRules', [...smpRules, nextRule]);
  };

  const updateSmpRule = (idx: number, patch: Partial<SmpRuleItem>) => {
    updateField(
      'smpRules',
      smpRules.map((item, i) => (i === idx ? { ...item, ...patch } : item))
    );
  };

  const removeSmpRule = (idx: number) => {
    updateField(
      'smpRules',
      smpRules.filter((_, i) => i !== idx)
    );
  };

  const shieldPillars: string[] = [
    draft.shieldBannerPillars?.[0] ?? 'Fair Play',
    draft.shieldBannerPillars?.[1] ?? 'Land Claims',
    draft.shieldBannerPillars?.[2] ?? 'Active Staff',
  ];

  const updateShieldPillar = (idx: number, value: string) => {
    const next = [...shieldPillars];
    next[idx] = value;
    updateField('shieldBannerPillars', next);
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      channelName,
      channelTagline,
      siteCustomization: draft,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tamil-ulagam-customization.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setStatusMessage('Exported current customization draft as tamil-ulagam-customization.json.');
    setErrorMessage(null);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1_000_000) {
      setErrorMessage('Import file is too large (max 1 MB).');
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const rawCustom =
        parsed && typeof parsed === 'object' && parsed.siteCustomization && typeof parsed.siteCustomization === 'object'
          ? (parsed.siteCustomization as Record<string, unknown>)
          : parsed;
      const mergedCandidate = {
        ...DEFAULT_SITE_CUSTOMIZATION,
        ...rawCustom,
      };
      const result = siteCustomizationSchema.safeParse(mergedCandidate);
      if (!result.success) {
        setErrorMessage(`Invalid customization JSON: ${getFirstZodError(result)}`);
        setStatusMessage(null);
        return;
      }
      if (typeof parsed.channelName === 'string') {
        setChannelName(parsed.channelName.trim().slice(0, 100));
      }
      if (typeof parsed.channelTagline === 'string') {
        setChannelTagline(parsed.channelTagline.trim().slice(0, 240));
      }
      setDraft(result.data as SiteCustomization);
      setStatusMessage(
        `Imported settings from ${file.name}. Click Publish Changes to go live.`
      );
      setErrorMessage(null);
    } catch {
      setErrorMessage('Unable to parse JSON file. Make sure it is a valid exported customization JSON.');
      setStatusMessage(null);
    }
  };

  const handleResetAll = () => {
    setDraft(DEFAULT_SITE_CUSTOMIZATION);
    setStatusMessage('Restored default Logo Emerald & Teal poster design in editor. Click Publish Changes to save.');
    setErrorMessage(null);
  };

  const subTabs: Array<{ id: CustomizerSection; label: string; icon: React.ReactNode }> = [
    { id: 'theme', label: 'Theme & Layout', icon: <Palette className="w-4 h-4 shrink-0" /> },
    { id: 'seasonal', label: 'Seasons & Festivals', icon: <Sparkles className="w-4 h-4 shrink-0" /> },
    { id: 'branding', label: 'Brand & Hero', icon: <ImageIcon className="w-4 h-4 shrink-0" /> },
    { id: 'smp', label: 'SMP & Countdown', icon: <Server className="w-4 h-4 shrink-0" /> },
    { id: 'leaderboard', label: 'Leaderboard', icon: <Trophy className="w-4 h-4 shrink-0" /> },
    { id: 'team', label: 'Team', icon: <Users className="w-4 h-4 shrink-0" /> },
    { id: 'pages', label: 'Pages & Content', icon: <Type className="w-4 h-4 shrink-0" /> },
    { id: 'footer', label: 'Footer & Links', icon: <Globe className="w-4 h-4 shrink-0" /> },
  ];

  const inputClass =
    'w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-600';
  const labelClass =
    'block text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5';
  const cardClass =
    'bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-6 shadow-[0_6px_0_var(--ink-color)] space-y-5';
  const headingClass =
    'font-poster text-2xl sm:text-3xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-none';

  return (
    <form onSubmit={handleSave} noValidate className="space-y-6">
      {/* Top Action Toolbar */}
      <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 shadow-[0_6px_0_var(--ink-color)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className={headingClass}>Public Website Customizer</h2>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1 flex flex-wrap items-center gap-2">
            <span>Edit colors, typography, hero layout, page copy, and footer links.</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                isDirty
                  ? 'font-extrabold uppercase text-amber-700 dark:text-amber-400'
                  : 'font-extrabold uppercase text-emerald-700 dark:text-emerald-400'
              }
            >
              {isDirty ? 'Unsaved draft changes' : 'Synced with live site'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportJson}
            className="hidden"
          />
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-85 transition-opacity whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-85 transition-opacity whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Import JSON
          </button>
          <button
            type="button"
            onClick={handleResetAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-90 transition-opacity whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-5 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-white text-xs font-extrabold uppercase shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 transition-transform disabled:opacity-50 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Publishing...' : 'Publish Changes'}
          </button>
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

      {/* Persistent Interactive Live Animated Site & 3D Preview */}
      <AdminLiveSitePreview
        draft={draft}
        channelName={channelName}
        channelTagline={channelTagline}
        isDirty={isDirty}
        expanded={livePreviewOpen}
        onToggleExpanded={() => setLivePreviewOpen((prev) => !prev)}
      />

      {/* Section Navigation */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2 site-card-radius bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 shadow-[0_5px_0_var(--ink-color)]">
        {subTabs.map((t) => {
          const active = section === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 site-btn-radius border-2 text-xs font-extrabold uppercase tracking-wide transition-all duration-200 whitespace-nowrap ${
                active
                  ? 'site-accent-bg text-white site-ink-border shadow-[0_2px_0_var(--ink-color)] -translate-y-0.5'
                  : 'border-transparent text-zinc-700 dark:text-zinc-300 hover:site-surface-bg dark:hover:bg-[#241A1F]'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: THEME & LAYOUT */}
      {section === 'theme' && (
        <div key="tab-theme" className="space-y-6 admin-panel-enter">
          <div className={cardClass}>
            <div>
              <h3 className={headingClass}>Color Palette Presets</h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                Pick a palette to retheme the entire website (header, hero, pages, cards, buttons, and footer) or fine-tune individual hex tokens below.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {THEME_PRESETS.map((preset) => {
                const isSelected =
                  draft.primaryAccentColor.toUpperCase() === preset.primaryAccentColor &&
                  draft.heroStartColor.toUpperCase() === preset.heroStartColor &&
                  draft.pageBgColor.toUpperCase() === preset.pageBgColor &&
                  (draft.headerBgColor || '#0B3B24').toUpperCase() === preset.headerBgColor;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyThemePreset(preset)}
                    className={`text-left p-3.5 site-btn-radius border-2 transition-all space-y-2.5 ${
                      isSelected
                        ? 'border-emerald-600 site-surface-bg dark:bg-[#0D262B] shadow-[0_3px_0_var(--ink-color)]'
                        : 'site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] hover:-translate-y-0.5'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-4 h-4 rounded-full border border-black/30"
                        style={{ backgroundColor: preset.heroStartColor }}
                      />
                      <span
                        className="w-4 h-4 rounded-full border border-black/30"
                        style={{ backgroundColor: preset.primaryAccentColor }}
                      />
                      <span
                        className="w-4 h-4 rounded-full border border-black/30"
                        style={{ backgroundColor: preset.pageBgColor }}
                      />
                    </div>
                    <p className="text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100 flex items-center justify-between gap-1.5">
                      <span>{preset.label}</span>
                      {preset.isFestival && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-400/25 text-amber-800 dark:text-amber-300 text-[9px] font-extrabold uppercase">
                          Festival
                        </span>
                      )}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-4 border-t-2 border-zinc-900/15 dark:border-zinc-700">
              {(
                [
                  ['primaryAccentColor', 'Primary Accent', 'Buttons, active links & highlights', '#16A34A'],
                  ['heroStartColor', 'Hero Gradient Top', 'Center glow of hero banner', '#14532D'],
                  ['heroEndColor', 'Hero Gradient Base', 'Outer edge of hero banner', '#0B3B24'],
                  ['headerBgColor', 'Header & Banner Deep', 'Top navbar & dark section banners', '#0B3B24'],
                  ['footerBgColor', 'Footer Background', 'Site-wide footer bar background', '#0B2217'],
                  ['pageBgColor', 'Page Canvas Background', 'Main background behind cards', '#F0FDF4'],
                  ['surfaceTintColor', 'Soft Card Tint', 'Secondary callout & form surface', '#DCFCE7'],
                  ['inkColor', 'Border & Ink Color', 'Card outlines & primary text', '#052E16'],
                ] as const
              ).map(([field, label, hint, fallbackHex]) => {
                const rawHex = draft[field] ?? fallbackHex;
                const pickerHex = HEX_COLOR_PATTERN.test(rawHex) ? rawHex : fallbackHex;
                return (
                  <div
                    key={field}
                    className="site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] p-3.5 space-y-2"
                  >
                    <div>
                      <label className="block text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100">
                        {label}
                      </label>
                      <p className="text-[11px] text-zinc-600 dark:text-zinc-400">{hint}</p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <label
                        className="w-9 h-9 site-btn-radius border-2 site-ink-border shrink-0 relative cursor-pointer overflow-hidden"
                        style={{ backgroundColor: pickerHex }}
                        aria-label={`Choose ${label}`}
                      >
                        <input
                          type="color"
                          value={pickerHex}
                          onChange={(e) => updateField(field, e.target.value.toUpperCase())}
                          className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                        />
                      </label>
                      <input
                        type="text"
                        maxLength={7}
                        value={rawHex}
                        placeholder={fallbackHex}
                        onChange={(e) => updateField(field, e.target.value.toUpperCase())}
                        className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-1.5 font-mono text-xs font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className={cardClass}>
            <h3 className={`${headingClass} flex items-center gap-2`}>
              <Layout className="w-5 h-5 site-accent-text shrink-0" />
              Typography, Width &amp; Geometry
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className={labelClass}>Display Heading Font</label>
                <select
                  value={draft.displayFont}
                  onChange={(e) => updateField('displayFont', e.target.value as DisplayFontOption)}
                  className={inputClass}
                >
                  <option value="Barlow Condensed">Barlow Condensed (Default)</option>
                  <option value="Anton">Anton (Bold Poster)</option>
                  <option value="Bebas Neue">Bebas Neue (Tall Condensed)</option>
                  <option value="Archivo Black">Archivo Black (Wide Impact)</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>Website Container Width</label>
                <select
                  value={draft.containerWidth}
                  onChange={(e) =>
                    updateField('containerWidth', e.target.value as ContainerWidthOption)
                  }
                  className={inputClass}
                >
                  <option value="85">85% Compact</option>
                  <option value="90">90% Standard (Default)</option>
                  <option value="95">95% Wide</option>
                  <option value="100">100% Full Bleed (max 1440px)</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>Card &amp; Button Corners</label>
                <select
                  value={draft.cardRadius}
                  onChange={(e) => updateField('cardRadius', e.target.value as CardRadiusOption)}
                  className={inputClass}
                >
                  <option value="poster">Rounded Poster (Default)</option>
                  <option value="sharp">Sharp Editorial</option>
                  <option value="soft">Soft Pill Corners</option>
                </select>
              </div>
            </div>

            <div className="pt-3 border-t-2 border-zinc-900/15 dark:border-zinc-700 grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
              <div>
                <label className={labelClass}>Shine Animation (Full Website)</label>
                <select
                  value={
                    draft.enableButtonShine === false
                      ? 'off'
                      : draft.buttonShineSpeed || 'normal'
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'off') {
                      updateField('enableButtonShine', false);
                    } else {
                      updateField('enableButtonShine', true);
                      updateField(
                        'buttonShineSpeed',
                        val as 'slow' | 'normal' | 'fast'
                      );
                    }
                  }}
                  className={inputClass}
                >
                  <option value="off">Off (No Shine Animation)</option>
                  <option value="slow">Slow &amp; Gentle (5.2s sweep)</option>
                  <option value="normal">Normal (3.2s sweep — Default)</option>
                  <option value="fast">Fast &amp; Energetic (1.8s sweep)</option>
                </select>
              </div>

              <div className="flex flex-wrap gap-5 pt-2 md:pt-5">
                <label className="inline-flex items-center gap-2.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.showBackgroundGrid}
                    onChange={(e) => updateField('showBackgroundGrid', e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                  />
                  Show Subtle Grid Background Pattern
                </label>
                <label className="inline-flex items-center gap-2.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.allowApplicantDm !== false}
                    onChange={(e) => updateField('allowApplicantDm', e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                  />
                  Allow Applicants to Use 1-on-1 Portal Direct Messages (DM)
                </label>
              </div>
            </div>
          </div>

          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className={`${headingClass} flex items-center gap-2`}>
                  <Sparkles className="w-5 h-5 site-accent-text shrink-0" />
                  Quick Festival Switch &amp; Site Protection
                </h3>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                  Quickly toggle festival decorations or right-click/DevTools blocking. Open Seasons &amp; Festivals for all item controls and scheduling.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSection('seasonal')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-white text-xs font-extrabold uppercase shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 transition-transform whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Configure All Seasonal Items
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Festival &amp; Seasonal Style</label>
                <select
                  value={resolveFestivalConfig(draft).theme}
                  onChange={(e) => {
                    const nextTheme = e.target.value as FestivalThemeMode;
                    setDraft((prev) => {
                      const current = resolveFestivalConfig(prev);
                      return {
                        ...prev,
                        festivalTheme: nextTheme,
                        festivalDecorationsEnabled: nextTheme === 'none' ? false : current.enabled,
                        festivalConfig: {
                          ...current,
                          theme: nextTheme,
                          enabled: nextTheme === 'none' ? false : current.enabled,
                        },
                      };
                    });
                  }}
                  className={inputClass}
                >
                  <option value="winter">Winter Holiday (Glass Baubles)</option>
                  <option value="monsoon">Monsoon Palette (Festoon &amp; Lanterns)</option>
                  <option value="pongal">Pongal Harvest (Marigold Chain &amp; Pongal Pots)</option>
                  <option value="diwali">Deepavali Glow (Lanterns &amp; Diya Lamps)</option>
                  <option value="new_year">New Year Celebration (Bunting &amp; Lanterns)</option>
                  <option value="spring">Puthandu Blossom (Marigold &amp; Kolam Bowls)</option>
                  <option value="summer">Summer Festoon (Warm String Bulbs)</option>
                  <option value="none">None (Standard Clean Look)</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Festival Ribbon Text (Optional)</label>
                <input
                  type="text"
                  maxLength={160}
                  value={resolveFestivalConfig(draft).bannerText}
                  onChange={(e) => {
                    const text = e.target.value;
                    setDraft((prev) => {
                      const current = resolveFestivalConfig(prev);
                      return {
                        ...prev,
                        festivalBannerText: text,
                        festivalConfig: {
                          ...current,
                          bannerText: text,
                        },
                      };
                    });
                  }}
                  placeholder="Happy Holidays! Seasonal Survival Rewards Live"
                  className={inputClass}
                />
              </div>
            </div>

            <div className="pt-3 border-t-2 border-zinc-900/15 dark:border-zinc-700 flex flex-wrap gap-6">
              <label className="inline-flex items-center gap-2.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={resolveFestivalConfig(draft).enabled}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setDraft((prev) => {
                      const current = resolveFestivalConfig(prev);
                      return {
                        ...prev,
                        festivalDecorationsEnabled: checked,
                        festivalConfig: {
                          ...current,
                          enabled: checked,
                        },
                      };
                    });
                  }}
                  className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                />
                Show Festival Garlands &amp; Corner Decorations
              </label>

              <label className="inline-flex items-center gap-2.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.disableDevTools !== false}
                  onChange={(e) => updateField('disableDevTools', e.target.checked)}
                  className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                />
                <span className="inline-flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 site-accent-text" />
                  Block DevTools Shortcuts (F12, Ctrl+Shift+I/J/C, Ctrl+U) &amp; Right-Click
                </span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* TAB: SEASONS & FESTIVALS */}
      {section === 'seasonal' && (
        <div key="tab-seasonal" className="admin-panel-enter">
          <SeasonalFestivalPanel
            draft={draft}
            channelName={channelName}
            onUpdateDraft={setDraft}
            onApplyThemePreset={applyThemePreset}
            showInlinePreview={!livePreviewOpen}
            onShowMainPreview={() => setLivePreviewOpen(true)}
            inputClass={inputClass}
            labelClass={labelClass}
            cardClass={cardClass}
            headingClass={headingClass}
          />
        </div>
      )}

      {/* TAB 2: BRANDING & HERO */}
      {section === 'branding' && (
        <div key="tab-branding" className="space-y-6 admin-panel-enter">
          <div className={cardClass}>
            <h3 className={headingClass}>Channel Identity, Logo &amp; Hero Mascot</h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className={labelClass}>Website / Channel Name</label>
                <input
                  type="text"
                  value={channelName}
                  onChange={(e) => setChannelName(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass}>Hero Layout Alignment</label>
                <select
                  value={draft.heroLayout}
                  onChange={(e) => updateField('heroLayout', e.target.value as HeroLayoutOption)}
                  className={inputClass}
                >
                  <option value="text_left">Text Left · Character Right (Default)</option>
                  <option value="text_right">Character Left · Text Right</option>
                  <option value="centered">Centered Text Only (Hide Character)</option>
                </select>
              </div>

              <div className="space-y-2">
                <ImageUploadField
                  label="Logo Image (Upload Local File or URL)"
                  value={draft.logoUrl}
                  onChange={(url) => updateField('logoUrl', url)}
                  placeholder="https://... or /assets/..."
                  previewShape="square"
                  compact
                  compressOptions={{ maxWidth: 256, maxHeight: 256, quality: 0.86, maxDataUrlLength: 85_000 }}
                  localHintText="Auto-optimized & saved directly with your published site settings"
                />
                <div className="flex flex-wrap gap-1.5">
                  {BUNDLED_LOGOS.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      onClick={() => updateField('logoUrl', preset.url)}
                      className="px-2.5 py-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-[11px] font-extrabold uppercase text-zinc-800 dark:text-zinc-200 hover:opacity-85"
                    >
                      Use {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <ImageUploadField
                  label="Hero Character / Mascot (Upload Local File or URL)"
                  value={draft.mascotUrl}
                  onChange={(url) => updateField('mascotUrl', url)}
                  placeholder="https://... or /assets/..."
                  previewShape="square"
                  compact
                  compressOptions={{ maxWidth: 640, maxHeight: 640, quality: 0.84, maxDataUrlLength: 140_000 }}
                  localHintText="Supports transparent PNG/WEBP · auto-optimized for publishing"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {BUNDLED_MASCOTS.map((preset) => (
                      <button
                        key={preset.url}
                        type="button"
                        onClick={() => updateField('mascotUrl', preset.url)}
                        className="px-2.5 py-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-[11px] font-extrabold uppercase text-zinc-800 dark:text-zinc-200 hover:opacity-85"
                      >
                        Use {preset.label}
                      </button>
                    ))}
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.showMascot}
                      onChange={(e) => updateField('showMascot', e.target.checked)}
                      className="w-4 h-4 accent-emerald-600"
                    />
                    Show Mascot
                  </label>
                </div>
              </div>
            </div>
          </div>

          <div className={cardClass}>
            <div>
              <h3 className={headingClass}>Hero Copy &amp; Navigation Labels</h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                Use <code className="font-mono font-bold site-accent-text">{'{CHANNEL}'}</code>{' '}
                anywhere to dynamically insert <strong>{channelName}</strong>.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Hero Eyebrow</label>
                <input
                  type="text"
                  value={draft.heroEyebrow}
                  onChange={(e) => updateField('heroEyebrow', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Hero Main Title (Auto-Split)</label>
                <input
                  type="text"
                  value={draft.heroTitle}
                  onChange={(e) => updateField('heroTitle', e.target.value)}
                  placeholder="TAMIL ULAGAM"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Hero Split Text — Left (Optional)</label>
                <input
                  type="text"
                  maxLength={40}
                  value={draft.heroLeftText || ''}
                  onChange={(e) => updateField('heroLeftText', e.target.value)}
                  placeholder="Leave blank to auto-split Hero Main Title"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Hero Split Text — Right (Optional)</label>
                <input
                  type="text"
                  maxLength={40}
                  value={draft.heroRightText || ''}
                  onChange={(e) => updateField('heroRightText', e.target.value)}
                  placeholder="Leave blank to auto-split Hero Main Title"
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>Hero Background Watermark (Optional)</label>
                <input
                  type="text"
                  maxLength={60}
                  value={draft.heroWatermarkText || ''}
                  onChange={(e) => updateField('heroWatermarkText', e.target.value)}
                  placeholder={`Defaults to ${channelName}`}
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>Hero Subtitle / Channel Tagline</label>
                <input
                  type="text"
                  value={channelTagline}
                  onChange={(e) => setChannelTagline(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Hero Primary Button</label>
                <input
                  type="text"
                  value={draft.heroPrimaryCta}
                  onChange={(e) => updateField('heroPrimaryCta', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Hero Secondary Button</label>
                <input
                  type="text"
                  value={draft.heroSecondaryCta}
                  onChange={(e) => updateField('heroSecondaryCta', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>Hero Tagline (Below Buttons)</label>
                <input
                  type="text"
                  value={draft.heroDockTagline || ''}
                  onChange={(e) => updateField('heroDockTagline', e.target.value)}
                  placeholder="Friendly Tamil survival built for crossplay adventure."
                  className={inputClass}
                />
              </div>
            </div>

            <div className="pt-4 border-t-2 border-zinc-900/15 dark:border-zinc-700 space-y-3">
              <p className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                Navigation Labels
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {(
                  [
                    ['navHomeLabel', 'Nav: Home', 'Home'],
                    ['navSmpLabel', 'Nav: SMP Hub', 'SMP'],
                    ['navLeaderboardLabel', 'Nav: Leaderboard', 'Leaderboard'],
                    ['navTeamLabel', 'Nav: Team', 'Team'],
                    ['navPollsLabel', 'Nav: Polls', 'Polls'],
                    ['navAboutLabel', 'Nav: About', 'About'],
                    ['navRequirementsLabel', 'Nav: Rules', 'Rules'],
                    ['navVerifyLabel', 'Nav: Verify', 'Verify'],
                    ['navTrackLabel', 'Nav: Track', 'Track'],
                    ['headerCtaLabel', 'Header CTA Button', 'Join SMP'],
                  ] as const
                ).map(([field, label, placeholder]) => (
                  <div key={field}>
                    <label className="block text-[11px] font-extrabold uppercase mb-1 text-zinc-700 dark:text-zinc-300">
                      {label}
                    </label>
                    <input
                      type="text"
                      value={draft[field] ?? ''}
                      placeholder={placeholder}
                      onChange={(e) => updateField(field, e.target.value)}
                      className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-2.5 py-2 text-xs font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                ))}
              </div>

              <p className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 pt-2">
                Navigation &amp; Header Visibility Toggles
              </p>
              <div className="flex flex-wrap gap-x-5 gap-y-2.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-4 py-3">
                {(
                  [
                    ['showSmpNav', 'Show SMP Hub'],
                    ['showLeaderboardNav', 'Show Leaderboard'],
                    ['showTeamNav', 'Show Team'],
                    ['showPollsNav', 'Show Polls'],
                    ['showAboutNav', 'Show About'],
                    ['showRulesNav', 'Show Rules'],
                    ['showSignInButton', 'Show Sign In Button'],
                    ['showHeaderCta', 'Show Header CTA Button'],
                  ] as const
                ).map(([field, label]) => (
                  <label
                    key={field}
                    className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={draft[field] !== false}
                      onChange={(e) => updateField(field, e.target.checked)}
                      className="w-4 h-4 accent-emerald-600"
                    />
                    {label}
                  </label>
                ))}
                <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.showVerifyNav === true}
                    onChange={(e) => updateField('showVerifyNav', e.target.checked)}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  Show /verify in Nav (always reachable via URL)
                </label>
              </div>
            </div>
          </div>

          {/* Site-Wide Announcement Bar */}
          <div className={cardClass}>
            <div>
              <h3 className={`${headingClass} inline-flex items-center gap-2`}>
                <Megaphone className="w-6 h-6 site-accent-text" />
                Site-Wide Announcement Bar
              </h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                Show a banner above the header for launch alerts, maintenance notices, or events.
              </p>
            </div>

            <label className="inline-flex items-center gap-2.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(draft.announcementEnabled)}
                onChange={(e) => updateField('announcementEnabled', e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              Enable Top Announcement Banner
            </label>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-3">
                <label className={labelClass}>Announcement Message</label>
                <input
                  type="text"
                  maxLength={200}
                  value={draft.announcementText || ''}
                  onChange={(e) => updateField('announcementText', e.target.value)}
                  placeholder="Season 1 Launch Event this Saturday at 7:30 PM IST!"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Link Label (Optional)</label>
                <input
                  type="text"
                  maxLength={40}
                  value={draft.announcementLinkLabel || ''}
                  onChange={(e) => updateField('announcementLinkLabel', e.target.value)}
                  placeholder="Join Discord"
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>Link URL (Optional, https://...)</label>
                <input
                  type="url"
                  value={draft.announcementLinkUrl || ''}
                  onChange={(e) => updateField('announcementLinkUrl', e.target.value)}
                  placeholder="https://discord.gg/..."
                  className={inputClass}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PAGES & CONTENT */}
      {section === 'pages' && (
        <div key="tab-pages" className="space-y-6 admin-panel-enter">
          {/* Homepage Section Toggles, Headings & Banners */}
          <div className={cardClass}>
            <div>
              <h3 className={headingClass}>Homepage Section Toggles &amp; Banners</h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                Show or hide major homepage sections and customize their titles, pillars, and promo copy.
              </p>
            </div>

            <div className="flex flex-wrap gap-x-6 gap-y-2.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-4 py-3">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showHeroDock !== false}
                  onChange={(e) => updateField('showHeroDock', e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                Show Hero Floating Dock
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showRealmsSection !== false}
                  onChange={(e) => updateField('showRealmsSection', e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                Show Featured Realms Section
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showShieldBanner !== false}
                  onChange={(e) => updateField('showShieldBanner', e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                Show Fair-Play Shield Banner
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showPollsSection !== false}
                  onChange={(e) => updateField('showPollsSection', e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                Show Community Polls Section
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Realms Section Title</label>
                <input
                  type="text"
                  value={draft.realmsSectionTitle || ''}
                  onChange={(e) => updateField('realmsSectionTitle', e.target.value)}
                  placeholder="FEATURED REALMS"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Community Polls Section Title</label>
                <input
                  type="text"
                  value={draft.pollsSectionTitle || ''}
                  onChange={(e) => updateField('pollsSectionTitle', e.target.value)}
                  placeholder="COMMUNITY POLLS"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Shield Banner Title</label>
                <input
                  type="text"
                  value={draft.shieldBannerTitle || ''}
                  onChange={(e) => updateField('shieldBannerTitle', e.target.value)}
                  placeholder="SAFE & FAIR SURVIVAL"
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
                {shieldPillars.map((pillar, idx) => (
                  <div key={idx}>
                    <label className={labelClass}>Shield Pillar #{idx + 1}</label>
                    <input
                      type="text"
                      maxLength={40}
                      value={pillar}
                      onChange={(e) => updateShieldPillar(idx, e.target.value)}
                      className={inputClass}
                    />
                  </div>
                ))}
              </div>
              <div>
                <label className={labelClass}>Bottom Promo Banner Title</label>
                <input
                  type="text"
                  value={draft.promoBannerTitle || ''}
                  onChange={(e) => updateField('promoBannerTitle', e.target.value)}
                  placeholder="READY TO BUILD YOUR LEGACY?"
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>Bottom Promo Banner Body</label>
                <textarea
                  rows={2}
                  value={draft.promoBannerBody || ''}
                  onChange={(e) => updateField('promoBannerBody', e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          {/* SMP Rules & Punishment Matrix */}
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className={`${headingClass} inline-flex items-center gap-2`}>
                  <ShieldAlert className="w-6 h-6 site-accent-text" />
                  SMP Rules &amp; Punishment Matrix
                </h3>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                  Edit the server rules and penalties displayed on the Rules page.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {smpRules.length > 0 && (
                  <button
                    type="button"
                    onClick={() => updateField('smpRules', [])}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase text-rose-700 dark:text-rose-400 hover:opacity-85"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Clear All (0)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => updateField('smpRules', DEFAULT_SMP_RULES)}
                  className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase site-accent-text hover:underline"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restore Defaults
                </button>
                {smpRules.length < 20 && (
                  <button
                    type="button"
                    onClick={addSmpRule}
                    className="inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)]"
                  >
                    <Plus className="w-4 h-4" /> Add Rule
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-3">
              {smpRules.map((rule, idx) => (
                <div
                  key={`${rule.num}-${idx}`}
                  className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-4 space-y-2.5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                    <input
                      type="text"
                      value={rule.num}
                      onChange={(e) => updateSmpRule(idx, { num: e.target.value })}
                      placeholder="01"
                      className="sm:col-span-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2 py-1.5 text-xs font-mono font-bold text-center text-zinc-900 dark:text-zinc-100"
                    />
                    <input
                      type="text"
                      value={rule.title}
                      onChange={(e) => updateSmpRule(idx, { title: e.target.value })}
                      placeholder="Rule title"
                      className="sm:col-span-6 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs font-bold text-zinc-900 dark:text-zinc-100"
                    />
                    <input
                      type="text"
                      value={rule.penalty}
                      onChange={(e) => updateSmpRule(idx, { penalty: e.target.value })}
                      placeholder="Penalty"
                      className="sm:col-span-4 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-400"
                    />
                    <button
                      type="button"
                      onClick={() => removeSmpRule(idx)}
                      aria-label="Remove rule"
                      className="sm:col-span-1 p-1.5 site-btn-radius text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 justify-self-end"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={rule.detail}
                    onChange={(e) => updateSmpRule(idx, { detail: e.target.value })}
                    placeholder="Detailed rule explanation"
                    className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs text-zinc-800 dark:text-zinc-200"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Homepage Sections & Chat Guard Demo */}
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className={headingClass}>Homepage Sections &amp; Livestream Chat Guard</h3>
              <div className="flex flex-wrap items-center gap-3">
                {draft.chatScenarios.length > 0 && (
                  <button
                    type="button"
                    onClick={() => updateField('chatScenarios', [])}
                    className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-rose-700 dark:text-rose-400 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Clear All (0)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => updateField('chatScenarios', DEFAULT_CHAT_SCENARIOS)}
                  className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase site-accent-text hover:underline"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restore Default Scenarios
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-6 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-4 py-3">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showDirectorySection}
                  onChange={(e) => updateField('showDirectorySection', e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                Show 4-Card Page Directory
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showChatDemoSection}
                  onChange={(e) => updateField('showChatDemoSection', e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                Show Interactive Livestream Chat Guard Demo
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Chat Demo Eyebrow</label>
                <input
                  type="text"
                  value={draft.chatDemoEyebrow}
                  onChange={(e) => updateField('chatDemoEyebrow', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Chat Demo Heading</label>
                <input
                  type="text"
                  value={draft.chatDemoTitle}
                  onChange={(e) => updateField('chatDemoTitle', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>Chat Demo Description</label>
                <textarea
                  rows={2}
                  value={draft.chatDemoDescription}
                  onChange={(e) => updateField('chatDemoDescription', e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="space-y-3 pt-3 border-t-2 border-zinc-900/15 dark:border-zinc-700">
              <p className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                Interactive Chat Guard Tabs ({draft.chatScenarios.length})
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {draft.chatScenarios.map((sc, idx) => (
                  <div
                    key={`${sc.id}-${idx}`}
                    className="site-card-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        value={sc.tab}
                        onChange={(e) =>
                          updateField(
                            'chatScenarios',
                            draft.chatScenarios.map((item, i) =>
                              i === idx ? { ...item, tab: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Tab label"
                        className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs font-extrabold text-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                    <input
                      type="text"
                      value={sc.viewer}
                      onChange={(e) =>
                        updateField(
                          'chatScenarios',
                          draft.chatScenarios.map((item, i) =>
                            i === idx ? { ...item, viewer: e.target.value } : item
                          )
                        )
                      }
                      placeholder="@viewer"
                      className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs font-mono text-zinc-900 dark:text-zinc-100"
                    />
                    <input
                      type="text"
                      value={sc.message}
                      onChange={(e) =>
                        updateField(
                          'chatScenarios',
                          draft.chatScenarios.map((item, i) =>
                            i === idx ? { ...item, message: e.target.value } : item
                          )
                        )
                      }
                      placeholder="Chat message"
                      className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                    />
                    <input
                      type="text"
                      value={sc.modAction}
                      onChange={(e) =>
                        updateField(
                          'chatScenarios',
                          draft.chatScenarios.map((item, i) =>
                            i === idx ? { ...item, modAction: e.target.value } : item
                          )
                        )
                      }
                      placeholder="Mod action"
                      className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                    />
                    <input
                      type="text"
                      value={sc.reply}
                      onChange={(e) =>
                        updateField(
                          'chatScenarios',
                          draft.chatScenarios.map((item, i) =>
                            i === idx ? { ...item, reply: e.target.value } : item
                          )
                        )
                      }
                      placeholder="Moderator reply"
                      className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* About Page Customization */}
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className={headingClass}>About Page &amp; Moderator Responsibilities</h3>
              <div className="flex flex-wrap items-center gap-3">
                {draft.aboutResponsibilities.length > 0 && (
                  <button
                    type="button"
                    onClick={() => updateField('aboutResponsibilities', [])}
                    className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-rose-700 dark:text-rose-400 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Clear All (0)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => updateField('aboutResponsibilities', DEFAULT_RESPONSIBILITIES)}
                  className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase site-accent-text hover:underline"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restore Default 6 Duties
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>About Eyebrow</label>
                <input
                  type="text"
                  value={draft.aboutEyebrow}
                  onChange={(e) => updateField('aboutEyebrow', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>About Page Heading</label>
                <input
                  type="text"
                  value={draft.aboutTitle}
                  onChange={(e) => updateField('aboutTitle', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>About Subtitle</label>
                <textarea
                  rows={2}
                  value={draft.aboutSubtitle}
                  onChange={(e) => updateField('aboutSubtitle', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Permission Notice Title</label>
                <input
                  type="text"
                  value={draft.aboutPermissionTitle}
                  onChange={(e) => updateField('aboutPermissionTitle', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>Permission Notice Copy</label>
                <textarea
                  rows={2}
                  value={draft.aboutPermissionBody}
                  onChange={(e) => updateField('aboutPermissionBody', e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="space-y-2.5 pt-3 border-t-2 border-zinc-900/15 dark:border-zinc-700">
              {draft.aboutResponsibilities.map((item, idx) => (
                <div
                  key={`${item.num}-${idx}`}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center site-card-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] p-3"
                >
                  <input
                    type="text"
                    value={item.num}
                    onChange={(e) =>
                      updateField(
                        'aboutResponsibilities',
                        draft.aboutResponsibilities.map((r, i) =>
                          i === idx ? { ...r, num: e.target.value } : r
                        )
                      )
                    }
                    className="sm:col-span-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2 py-1.5 text-xs font-mono font-bold text-center text-zinc-900 dark:text-zinc-100"
                  />
                  <input
                    type="text"
                    value={item.title}
                    onChange={(e) =>
                      updateField(
                        'aboutResponsibilities',
                        draft.aboutResponsibilities.map((r, i) =>
                          i === idx ? { ...r, title: e.target.value } : r
                        )
                      )
                    }
                    className="sm:col-span-4 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs font-bold text-zinc-900 dark:text-zinc-100"
                  />
                  <input
                    type="text"
                    value={item.detail}
                    onChange={(e) =>
                      updateField(
                        'aboutResponsibilities',
                        draft.aboutResponsibilities.map((r, i) =>
                          i === idx ? { ...r, detail: e.target.value } : r
                        )
                      )
                    }
                    className="sm:col-span-6 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs text-zinc-800 dark:text-zinc-200"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateField(
                        'aboutResponsibilities',
                        draft.aboutResponsibilities.filter((_, i) => i !== idx)
                      )
                    }
                    aria-label="Remove responsibility"
                    className="sm:col-span-1 p-1.5 site-btn-radius text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 justify-self-end"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              {draft.aboutResponsibilities.length < 12 && (
                <button
                  type="button"
                  onClick={() =>
                    updateField('aboutResponsibilities', [
                      ...draft.aboutResponsibilities,
                      {
                        num: String(draft.aboutResponsibilities.length + 1).padStart(2, '0'),
                        title: 'New Responsibility',
                        detail: 'Describe how moderators assist the community.',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-white text-xs font-extrabold uppercase shadow-[0_3px_0_var(--ink-color)]"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Responsibility
                </button>
              )}
            </div>
          </div>

          {/* Requirements, Process, Apply & Track Copy */}
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className={headingClass}>Requirements, Apply &amp; Track Page Copy</h3>
              <div className="flex flex-wrap items-center gap-3">
                {draft.processSteps.length > 0 && (
                  <button
                    type="button"
                    onClick={() => updateField('processSteps', [])}
                    className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-rose-700 dark:text-rose-400 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Clear Steps (0)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => updateField('processSteps', DEFAULT_PROCESS_STEPS)}
                  className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase site-accent-text hover:underline"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restore Default Steps
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Requirements Eyebrow</label>
                <input
                  type="text"
                  value={draft.requirementsEyebrow}
                  onChange={(e) => updateField('requirementsEyebrow', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Requirements Page Heading</label>
                <input
                  type="text"
                  value={draft.requirementsTitle}
                  onChange={(e) => updateField('requirementsTitle', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>Requirements Subtitle</label>
                <input
                  type="text"
                  value={draft.requirementsSubtitle}
                  onChange={(e) => updateField('requirementsSubtitle', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Process Section Heading</label>
                <input
                  type="text"
                  value={draft.processTitle}
                  onChange={(e) => updateField('processTitle', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Apply Page Heading</label>
                <input
                  type="text"
                  value={draft.applyTitle}
                  onChange={(e) => updateField('applyTitle', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>Apply Page Subtitle</label>
                <input
                  type="text"
                  value={draft.applySubtitle}
                  onChange={(e) => updateField('applySubtitle', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Track Page Heading</label>
                <input
                  type="text"
                  value={draft.trackTitle}
                  onChange={(e) => updateField('trackTitle', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Track Page Subtitle</label>
                <input
                  type="text"
                  value={draft.trackSubtitle}
                  onChange={(e) => updateField('trackSubtitle', e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t-2 border-zinc-900/15 dark:border-zinc-700">
              {draft.processSteps.map((step, idx) => (
                <div
                  key={`${step.num}-${idx}`}
                  className="site-card-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] p-3.5 space-y-2"
                >
                  <span className="font-mono text-[11px] font-extrabold uppercase site-accent-text">
                    Step {step.num}
                  </span>
                  <input
                    type="text"
                    value={step.label}
                    onChange={(e) =>
                      updateField(
                        'processSteps',
                        draft.processSteps.map((s, i) =>
                          i === idx ? { ...s, label: e.target.value } : s
                        )
                      )
                    }
                    className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs font-bold text-zinc-900 dark:text-zinc-100"
                  />
                  <input
                    type="text"
                    value={step.detail}
                    onChange={(e) =>
                      updateField(
                        'processSteps',
                        draft.processSteps.map((s, i) =>
                          i === idx ? { ...s, detail: e.target.value } : s
                        )
                      )
                    }
                    className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs text-zinc-800 dark:text-zinc-200"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB: SMP SERVER & LAUNCH COUNTDOWN CONFIG */}
      {section === 'smp' && (
        <div key="tab-smp" className="space-y-6 admin-panel-enter">
          {/* LAUNCH COUNTDOWN TIMER CONFIG */}
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className={`${headingClass} inline-flex items-center gap-2`}>
                  <Timer className="w-6 h-6 site-accent-text" />
                  Home Hero Launch Countdown Timer
                </h3>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                  Configure the live countdown displayed in the homepage hero and Leaderboard banner.
                </p>
              </div>
              <button
                type="button"
                onClick={() => updateField('launchCountdown', DEFAULT_LAUNCH_COUNTDOWN)}
                className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase site-accent-text hover:underline"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Timer
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <label className="inline-flex items-center gap-2.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={countdownDraft.enabled}
                  onChange={(e) => updateCountdownField('enabled', e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                Show Launch Countdown Timer in Home Hero
              </label>

              <div className="flex flex-wrap items-center gap-1.5">
                {[1, 3, 7, 14].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setCountdownOffsetDays(d)}
                    className="px-2.5 py-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] text-[11px] font-extrabold uppercase text-zinc-800 dark:text-zinc-200 hover:opacity-85"
                  >
                    +{d}d
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className={labelClass}>Countdown Label</label>
                <input
                  type="text"
                  value={countdownDraft.label}
                  onChange={(e) => updateCountdownField('label', e.target.value)}
                  placeholder="Season 1 Grand Launch Countdown"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Launch Date &amp; Time (Local)</label>
                <input
                  type="datetime-local"
                  value={toDatetimeLocalValue(countdownDraft.targetIso)}
                  onChange={(e) => {
                    const iso = fromDatetimeLocalValue(e.target.value);
                    if (iso) updateCountdownField('targetIso', iso);
                  }}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Live Message (After Timer Ends)</label>
                <input
                  type="text"
                  value={countdownDraft.liveMessage}
                  onChange={(e) => updateCountdownField('liveMessage', e.target.value)}
                  placeholder="Season 1 Is Now Live — Join Today!"
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          <div className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className={headingClass}>Tamil Ulagam SMP Server Details</h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                Configure Java/Bedrock server addresses, live status query host, season info,
                external links, and featured warp coordinates shown on the SMP Hub.
              </p>
            </div>
            <button
              type="button"
              onClick={() => updateField('smpConfig', DEFAULT_SMP_CONFIG)}
              className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase site-accent-text hover:underline"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Restore SMP Defaults
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className={labelClass}>Java Edition IP</label>
              <input
                type="text"
                value={smpDraft.javaIp}
                onChange={(e) => updateSmpField('javaIp', e.target.value)}
                placeholder="play.tamilulagam.in"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Java Port</label>
              <input
                type="text"
                value={smpDraft.javaPort}
                onChange={(e) => updateSmpField('javaPort', e.target.value)}
                placeholder="25565"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Minecraft Version</label>
              <input
                type="text"
                value={smpDraft.version}
                onChange={(e) => updateSmpField('version', e.target.value)}
                placeholder="1.21.4"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Bedrock / MCPE IP</label>
              <input
                type="text"
                value={smpDraft.bedrockIp}
                onChange={(e) => updateSmpField('bedrockIp', e.target.value)}
                placeholder="pe.tamilulagam.in"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Bedrock Port</label>
              <input
                type="text"
                value={smpDraft.bedrockPort}
                onChange={(e) => updateSmpField('bedrockPort', e.target.value)}
                placeholder="19132"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Season Name</label>
              <input
                type="text"
                value={smpDraft.seasonName}
                onChange={(e) => updateSmpField('seasonName', e.target.value)}
                placeholder="Season 1 — Reborn"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Difficulty</label>
              <select
                value={smpDraft.difficulty}
                onChange={(e) =>
                  updateSmpField('difficulty', e.target.value as SmpServerConfig['difficulty'])
                }
                className={inputClass}
              >
                <option value="Easy">Easy</option>
                <option value="Normal">Normal</option>
                <option value="Hard">Hard</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label className={labelClass}>Status Query Host (Public hostname/IP)</label>
              <input
                type="text"
                value={smpDraft.statusQueryHost}
                onChange={(e) => updateSmpField('statusQueryHost', e.target.value)}
                placeholder="play.tamilulagam.in"
                className={inputClass}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-6 pt-2">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={smpDraft.crossplayEnabled}
                onChange={(e) => updateSmpField('crossplayEnabled', e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              Crossplay Enabled (Java + Bedrock)
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={smpDraft.whitelistRequired}
                onChange={(e) => updateSmpField('whitelistRequired', e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              Whitelist Required
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={smpDraft.voiceChatEnabled}
                onChange={(e) => updateSmpField('voiceChatEnabled', e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              Simple Voice Chat Ready
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t-2 border-zinc-900/10 dark:border-zinc-700">
            <div>
              <label className={labelClass}>Live World Map URL (Optional)</label>
              <input
                type="url"
                value={smpDraft.worldMapUrl}
                onChange={(e) => updateSmpField('worldMapUrl', e.target.value)}
                placeholder="https://map.tamilulagam.in"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Vote URL (Optional)</label>
              <input
                type="url"
                value={smpDraft.voteUrl}
                onChange={(e) => updateSmpField('voteUrl', e.target.value)}
                placeholder="https://vote.tamilulagam.in"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Store URL (Optional)</label>
              <input
                type="url"
                value={smpDraft.storeUrl}
                onChange={(e) => updateSmpField('storeUrl', e.target.value)}
                placeholder="https://store.tamilulagam.in"
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t-2 border-zinc-900/10 dark:border-zinc-700">
            <div>
              <label className={labelClass}>Spawn Coordinates</label>
              <input
                type="text"
                value={smpDraft.spawnCoords}
                onChange={(e) => updateSmpField('spawnCoords', e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Market Coordinates</label>
              <input
                type="text"
                value={smpDraft.marketCoords}
                onChange={(e) => updateSmpField('marketCoords', e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Arena Coordinates</label>
              <input
                type="text"
                value={smpDraft.arenaCoords}
                onChange={(e) => updateSmpField('arenaCoords', e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Nether Hub Coordinates</label>
              <input
                type="text"
                value={smpDraft.netherHubCoords}
                onChange={(e) => updateSmpField('netherHubCoords', e.target.value)}
                className={inputClass}
              />
            </div>
          </div>
        </div>

        <div className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className={`${headingClass} inline-flex items-center gap-2`}>
                <MapPin className="w-6 h-6 site-accent-text" />
                Featured Realms &amp; Warps
              </h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                Add, edit, or remove realms, warps, coordinates, and showcase images displayed on
                the Homepage and SMP Hub.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {smpWarps.length > 0 && (
                <button
                  type="button"
                  onClick={() => updateField('smpWarps', [])}
                  className="inline-flex items-center gap-1.5 px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase text-zinc-800 dark:text-zinc-200 hover:opacity-85"
                >
                  Clear All
                </button>
              )}
              <button
                type="button"
                onClick={addSmpWarp}
                className="inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)]"
              >
                <Plus className="w-4 h-4" /> Add Realm / Warp
              </button>
            </div>
          </div>

          {smpWarps.length === 0 ? (
            <div className="site-surface-bg dark:bg-[#241A1F] border-2 border-dashed site-ink-border dark:border-zinc-600 site-card-radius p-6 text-center text-sm text-zinc-600 dark:text-zinc-300">
              No realms or warps configured yet. Click <strong>Add Realm / Warp</strong> to create
              your first location card for the Homepage and SMP Hub.
            </div>
          ) : (
            <div className="space-y-4">
              {smpWarps.map((warp, idx) => (
                <div
                  key={warp.id}
                  className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wider site-accent-text">
                      Realm #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeSmpWarp(warp.id)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 dark:text-rose-400 hover:underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="sm:col-span-2">
                      <label className={labelClass}>Realm / Warp Name</label>
                      <input
                        type="text"
                        value={warp.name}
                        onChange={(e) => updateSmpWarp(warp.id, { name: e.target.value })}
                        placeholder="e.g. Market Square"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Dimension</label>
                      <select
                        value={warp.dimension}
                        onChange={(e) =>
                          updateSmpWarp(warp.id, {
                            dimension: e.target.value as SmpWarpItem['dimension'],
                          })
                        }
                        className={inputClass}
                      >
                        <option value="Overworld">Overworld</option>
                        <option value="Nether">Nether</option>
                        <option value="The End">The End</option>
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>Warp Command</label>
                      <input
                        type="text"
                        value={warp.command}
                        onChange={(e) => updateSmpWarp(warp.id, { command: e.target.value })}
                        placeholder="/warp market"
                        className={inputClass}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={labelClass}>Coordinates</label>
                      <input
                        type="text"
                        value={warp.coords}
                        onChange={(e) => updateSmpWarp(warp.id, { coords: e.target.value })}
                        placeholder="X: 120  Y: 70  Z: -45"
                        className={inputClass}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <ImageUploadField
                        label="Realm Image (Upload Local File or URL)"
                        value={warp.imageUrl || ''}
                        onChange={(url) => updateSmpWarp(warp.id, { imageUrl: url })}
                        placeholder="https://... or /assets/..."
                        previewShape="banner"
                        compact
                        compressOptions={{ maxWidth: 720, maxHeight: 480, quality: 0.8, maxDataUrlLength: 110_000 }}
                        localHintText="Auto-optimized & saved directly with this realm card"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-4">
                      <label className={labelClass}>Description</label>
                      <textarea
                        rows={2}
                        value={warp.summary}
                        onChange={(e) => updateSmpWarp(warp.id, { summary: e.target.value })}
                        placeholder="Short description shown on the realm card."
                        className={inputClass}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className={`${headingClass} inline-flex items-center gap-2`}>
                <CalendarPlus className="w-6 h-6 site-accent-text" />
                Weekly SMP Events
              </h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                Add, edit, or remove community events displayed on the SMP Hub under Weekly SMP
                Events.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {smpEvents.length > 0 && (
                <button
                  type="button"
                  onClick={() => updateField('smpEvents', [])}
                  className="inline-flex items-center gap-1.5 px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase text-zinc-800 dark:text-zinc-200 hover:opacity-85"
                >
                  Clear All
                </button>
              )}
              <button
                type="button"
                onClick={addSmpEvent}
                className="inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)]"
              >
                <Plus className="w-4 h-4" /> Add Event
              </button>
            </div>
          </div>

          {smpEvents.length === 0 ? (
            <div className="site-surface-bg dark:bg-[#241A1F] border-2 border-dashed site-ink-border dark:border-zinc-600 site-card-radius p-6 text-center text-sm text-zinc-600 dark:text-zinc-300">
              No weekly events configured yet. Click <strong>Add Event</strong> to create your
              first community event card.
            </div>
          ) : (
            <div className="space-y-4">
              {smpEvents.map((event, idx) => (
                <div
                  key={event.id}
                  className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wider site-accent-text">
                      Event #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeSmpEvent(event.id)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 dark:text-rose-400 hover:underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="sm:col-span-2">
                      <label className={labelClass}>Event Title</label>
                      <input
                        type="text"
                        value={event.title}
                        onChange={(e) => updateSmpEvent(event.id, { title: e.target.value })}
                        placeholder="e.g. Weekend Build Challenge"
                        className={inputClass}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={labelClass}>Schedule Label</label>
                      <input
                        type="text"
                        value={event.schedule}
                        onChange={(e) => updateSmpEvent(event.id, { schedule: e.target.value })}
                        placeholder="e.g. Saturdays · 7:30 PM IST"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Mode</label>
                      <input
                        type="text"
                        value={event.mode}
                        onChange={(e) => updateSmpEvent(event.id, { mode: e.target.value })}
                        placeholder="e.g. Hard Survival Co-op"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Reward</label>
                      <input
                        type="text"
                        value={event.reward}
                        onChange={(e) => updateSmpEvent(event.id, { reward: e.target.value })}
                        placeholder="e.g. 5,000 Coins"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Start Date &amp; Time (Calendar)</label>
                      <input
                        type="datetime-local"
                        value={toDatetimeLocalValue(event.startIso)}
                        onChange={(e) =>
                          updateSmpEvent(event.id, {
                            startIso: e.target.value
                              ? fromDatetimeLocalValue(e.target.value)
                              : '',
                          })
                        }
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Duration (Hours)</label>
                      <input
                        type="number"
                        min={0}
                        max={168}
                        step={0.25}
                        value={event.durationHours}
                        onChange={(e) =>
                          updateSmpEvent(event.id, {
                            durationHours: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className={inputClass}
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-4">
                      <label className={labelClass}>Event Summary</label>
                      <textarea
                        rows={2}
                        value={event.summary}
                        onChange={(e) => updateSmpEvent(event.id, { summary: e.target.value })}
                        placeholder="Short description shown on the event card."
                        className={inputClass}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* SMP Commands Reference Manager */}
        <div className={cardClass}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className={`${headingClass} inline-flex items-center gap-2`}>
                <Terminal className="w-6 h-6 site-accent-text" />
                SMP Command Reference
              </h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                Customize commands shown in the searchable command guide on the SMP Hub page.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {smpCommands.length > 0 && (
                <button
                  type="button"
                  onClick={() => updateField('smpCommands', [])}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase text-rose-700 dark:text-rose-400 hover:opacity-85"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear All (0)
                </button>
              )}
              <button
                type="button"
                onClick={() => updateField('smpCommands', DEFAULT_SMP_COMMANDS)}
                className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase site-accent-text hover:underline"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Restore Defaults
              </button>
              {smpCommands.length < 40 && (
                <button
                  type="button"
                  onClick={addSmpCommand}
                  className="inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)]"
                >
                  <Plus className="w-4 h-4" /> Add Command
                </button>
              )}
            </div>
          </div>

          <div className="space-y-3">
            {smpCommands.map((cmd, idx) => (
              <div
                key={`${idx}-${cmd.category}`}
                className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-3.5 space-y-2.5"
              >
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                  <input
                    type="text"
                    value={cmd.command}
                    onChange={(e) => updateSmpCommand(idx, { command: e.target.value })}
                    placeholder="/sethome [name]"
                    className="sm:col-span-4 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs font-mono font-bold text-zinc-900 dark:text-zinc-100"
                  />
                  <select
                    value={cmd.category}
                    onChange={(e) =>
                      updateSmpCommand(idx, {
                        category: e.target.value as SmpCommandItem['category'],
                      })
                    }
                    className="sm:col-span-3 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs font-bold text-zinc-900 dark:text-zinc-100"
                  >
                    <option value="Claims">Claims</option>
                    <option value="Economy">Economy</option>
                    <option value="Teams">Teams</option>
                    <option value="Warps">Warps</option>
                    <option value="Safety">Safety</option>
                  </select>
                  <input
                    type="text"
                    value={cmd.example || ''}
                    onChange={(e) => updateSmpCommand(idx, { example: e.target.value })}
                    placeholder="Example: /sethome base"
                    className="sm:col-span-4 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs font-mono text-zinc-800 dark:text-zinc-200"
                  />
                  <button
                    type="button"
                    onClick={() => removeSmpCommand(idx)}
                    aria-label="Remove command"
                    className="sm:col-span-1 p-1.5 site-btn-radius text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 justify-self-end"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <input
                  type="text"
                  value={cmd.description}
                  onChange={(e) => updateSmpCommand(idx, { description: e.target.value })}
                  placeholder="Short description of what this command does"
                  className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs text-zinc-800 dark:text-zinc-200"
                />
              </div>
            ))}
          </div>
        </div>
        </div>
      )}

      {/* TAB: LEADERBOARD MANAGER */}
      {section === 'leaderboard' && (
        <div key="tab-leaderboard" className={`${cardClass} admin-panel-enter`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className={`${headingClass} inline-flex items-center gap-2`}>
                <Trophy className="w-6 h-6 site-accent-text" />
                SMP Leaderboard Manager
              </h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                Publish Season 1 player rankings shown on the public <code className="font-mono font-bold">/leaderboard</code> page.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {leaderboardEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => updateField('leaderboardEntries', [])}
                  className="inline-flex items-center gap-1.5 px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase text-zinc-800 dark:text-zinc-200 hover:opacity-85"
                >
                  Clear All
                </button>
              )}
              <button
                type="button"
                onClick={addLeaderboardEntry}
                className="inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)]"
              >
                <Plus className="w-4 h-4" /> Add Player
              </button>
            </div>
          </div>

          <div className="max-w-md">
            <label className={labelClass}>Season Heading Label</label>
            <input
              type="text"
              value={draft.leaderboardSeasonLabel || ''}
              onChange={(e) => updateField('leaderboardSeasonLabel', e.target.value)}
              placeholder="Season 1 — Reborn"
              className={inputClass}
            />
          </div>

          {/* LIVE PLUGIN LEADERBOARD FEED */}
          <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-poster text-xl font-extrabold uppercase site-ink-text dark:text-zinc-100">
                  Live Minecraft Plugin Feed
                </h4>
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  Automatically gathered from Paper plugin / Skript (<code className="font-mono font-bold">/verify leaderboard</code>): Playtime, Kills, Placed Blocks &amp; Vault Balance.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadLivePluginLeaderboard()}
                  disabled={livePluginLoading}
                  className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-xs font-extrabold uppercase"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${livePluginLoading ? 'animate-spin' : ''}`} />
                  Refresh Feed
                </button>
                {livePluginEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={handleImportLivePluginLeaderboard}
                    className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius bg-emerald-600 hover:bg-emerald-700 border-2 site-ink-border text-xs font-extrabold uppercase text-white"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Import {livePluginEntries.length} into Editor
                  </button>
                )}
                {livePluginEntries.length > 0 && (
                  confirmClearPluginCache ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={clearingPluginCache}
                        onClick={() => void handleClearLivePluginLeaderboard()}
                        className="cursor-pointer px-2.5 py-1.5 site-btn-radius bg-rose-600 hover:bg-rose-700 border-2 site-ink-border text-[11px] font-extrabold uppercase text-white"
                      >
                        {clearingPluginCache ? 'Clearing...' : 'Confirm Clear Cache'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearPluginCache(false)}
                        className="cursor-pointer px-2 py-1.5 site-btn-radius border-2 site-ink-border text-[11px] font-bold uppercase"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearPluginCache(true)}
                      className="cursor-pointer inline-flex items-center gap-1 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 text-xs font-extrabold uppercase text-rose-700 dark:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Clear Cache
                    </button>
                  )
                )}
              </div>
            </div>

            {livePluginEntries.length === 0 ? (
              <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                No plugin stats pushed yet. Run <code className="font-mono font-bold">/verify leaderboard</code> on your Paper server or wait for the 120s auto-sync.
              </p>
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                  <span>{livePluginEntries.length} live stat records</span>
                  {livePluginSyncedAt && (
                    <span>Last sync: {new Date(livePluginSyncedAt).toLocaleString()}</span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
                  {livePluginEntries.slice(0, 12).map((row) => (
                    <div
                      key={row.id}
                      className="flex items-center justify-between gap-2 bg-white dark:bg-[#1B1317] border border-zinc-900/15 dark:border-zinc-700 rounded-xl px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-extrabold truncate">{row.ign}</p>
                        <p className="text-[10px] font-bold uppercase tracking-wider site-accent-text">
                          {row.category}
                        </p>
                      </div>
                      <span className="font-mono font-extrabold shrink-0">
                        {row.value.toLocaleString()} {row.unit}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {leaderboardEntries.length === 0 ? (
            <div className="site-surface-bg dark:bg-[#241A1F] border-2 border-dashed site-ink-border dark:border-zinc-600 site-card-radius p-6 text-center text-sm text-zinc-600 dark:text-zinc-300">
              No player rankings published yet. Click <strong>Add Player</strong> once Season 1 begins to populate the leaderboard.
            </div>
          ) : (
            <div className="space-y-4">
              {leaderboardEntries.map((entry, idx) => (
                <div
                  key={entry.id}
                  className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wider site-accent-text">
                      Entry #{idx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeLeaderboardEntry(entry.id)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 dark:text-rose-400 hover:underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                    <div className="lg:col-span-2">
                      <label className={labelClass}>Player IGN</label>
                      <input
                        type="text"
                        value={entry.ign}
                        onChange={(e) => updateLeaderboardEntry(entry.id, { ign: e.target.value })}
                        placeholder="PlayerIGN"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Category</label>
                      <select
                        value={entry.category}
                        onChange={(e) =>
                          updateLeaderboardEntry(entry.id, {
                            category: e.target.value as LeaderboardCategory,
                          })
                        }
                        className={inputClass}
                      >
                        {LEADERBOARD_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>Score</label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={entry.value}
                        onChange={(e) =>
                          updateLeaderboardEntry(entry.id, {
                            value: Number(e.target.value) || 0,
                          })
                        }
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Unit</label>
                      <input
                        type="text"
                        value={entry.unit}
                        onChange={(e) => updateLeaderboardEntry(entry.id, { unit: e.target.value })}
                        placeholder="hrs / coins"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>Clan / Tag</label>
                      <input
                        type="text"
                        value={entry.clan || ''}
                        onChange={(e) => updateLeaderboardEntry(entry.id, { clan: e.target.value })}
                        placeholder="Optional"
                        className={inputClass}
                      />
                    </div>
                  </div>
                  <div className="max-w-xs">
                    <label className={labelClass}>Badge (Optional)</label>
                    <input
                      type="text"
                      value={entry.badge || ''}
                      onChange={(e) => updateLeaderboardEntry(entry.id, { badge: e.target.value })}
                      placeholder="e.g. Champion, Builder MVP"
                      className={inputClass}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: TEAM DIRECTORY MANAGER */}
      {section === 'team' && (
        <div key="tab-team" className={`${cardClass} admin-panel-enter`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className={`${headingClass} inline-flex items-center gap-2`}>
                <Users className="w-6 h-6 site-accent-text" />
                SMP Team Directory
              </h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                Manage founders, admins, moderators, builders, and helpers displayed on <code className="font-mono font-bold">/team</code>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {teamMembers.length > 0 && (
                <button
                  type="button"
                  onClick={() => updateField('teamMembers', [])}
                  className="inline-flex items-center gap-1.5 px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase text-rose-700 dark:text-rose-400 hover:opacity-85"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear All (0)
                </button>
              )}
              <button
                type="button"
                onClick={addTeamMember}
                className="inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)]"
              >
                <Plus className="w-4 h-4" /> Add Member
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {teamMembers.length === 0 ? (
              <div className="site-surface-bg dark:bg-[#241A1F] border-2 border-dashed site-ink-border dark:border-zinc-600 site-card-radius p-6 text-center text-sm text-zinc-600 dark:text-zinc-300">
                No team members configured (0). Click <strong>Add Member</strong> to add one.
              </div>
            ) : (
              teamMembers.map((member, idx) => (
              <div
                key={member.id}
                className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider site-accent-text">
                    Member #{idx + 1} · {member.category}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeTeamMember(member.id)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 dark:text-rose-400 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className={labelClass}>Display Name</label>
                    <input
                      type="text"
                      value={member.name}
                      onChange={(e) => updateTeamMember(member.id, { name: e.target.value })}
                      placeholder="Name"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Minecraft IGN</label>
                    <input
                      type="text"
                      value={member.ign}
                      onChange={(e) => updateTeamMember(member.id, { ign: e.target.value })}
                      placeholder="Exact IGN"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Role Title</label>
                    <input
                      type="text"
                      value={member.role}
                      onChange={(e) => updateTeamMember(member.id, { role: e.target.value })}
                      placeholder="e.g. Lead Moderator"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Category</label>
                    <select
                      value={member.category}
                      onChange={(e) =>
                        updateTeamMember(member.id, {
                          category: e.target.value as TeamRoleCategory,
                        })
                      }
                      className={inputClass}
                    >
                      {TEAM_ROLE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className={labelClass}>Bio</label>
                    <textarea
                      rows={2}
                      value={member.bio}
                      onChange={(e) => updateTeamMember(member.id, { bio: e.target.value })}
                      placeholder="Short intro about their SMP role..."
                      className={inputClass}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className={labelClass}>Specialty / Focus</label>
                      <input
                        type="text"
                        value={member.specialty || ''}
                        onChange={(e) => updateTeamMember(member.id, { specialty: e.target.value })}
                        placeholder="Events, Redstone, Claims"
                        className={inputClass}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <ImageUploadField
                        label="Character PNG / Avatar (Upload Local File or URL)"
                        value={member.avatarUrl}
                        onChange={(url) => updateTeamMember(member.id, { avatarUrl: url })}
                        placeholder="/assets/...png or drag & drop local file"
                        previewShape="square"
                        compact
                        compressOptions={{ maxWidth: 420, maxHeight: 420, quality: 0.82, maxDataUrlLength: 90_000 }}
                        localHintText="Transparent PNG/WEBP supported · pops above the banner top edge"
                      />
                    </div>
                    <div>
                      <label className={labelClass}>PNG Image Side</label>
                      <select
                        value={member.imageSide || 'auto'}
                        onChange={(e) =>
                          updateTeamMember(member.id, {
                            imageSide: e.target.value as TeamImageSide,
                          })
                        }
                        className={inputClass}
                      >
                        <option value="auto">Auto (Alternating)</option>
                        <option value="left">Left Side</option>
                        <option value="right">Right Side</option>
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>PNG Vertical Align</label>
                      <select
                        value={member.imageAlign || 'bottom'}
                        onChange={(e) =>
                          updateTeamMember(member.id, {
                            imageAlign: e.target.value as TeamImageAlign,
                          })
                        }
                        className={inputClass}
                      >
                        <option value="bottom">Bottom (Pop-out)</option>
                        <option value="center">Center</option>
                        <option value="top">Top</option>
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>Discord Handle</label>
                      <input
                        type="text"
                        value={member.discordHandle || ''}
                        onChange={(e) =>
                          updateTeamMember(member.id, { discordHandle: e.target.value })
                        }
                        placeholder="Optional"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className={labelClass}>YouTube Handle</label>
                      <input
                        type="text"
                        value={member.youtubeHandle || ''}
                        onChange={(e) =>
                          updateTeamMember(member.id, { youtubeHandle: e.target.value })
                        }
                        placeholder="@handle"
                        className={inputClass}
                      />
                    </div>
                  </div>
                </div>

                {/* Custom Social Media Links */}
                <div className="pt-3 border-t border-zinc-900/10 dark:border-zinc-700 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                      Custom Social Media Links ({(member.socialLinks || []).length}/10)
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['YouTube', 'Instagram', 'Discord', 'X / Twitter', 'Twitch'] as const).map(
                        (presetLabel) => (
                          <button
                            key={presetLabel}
                            type="button"
                            disabled={(member.socialLinks || []).length >= 10}
                            onClick={() => {
                              const next: TeamSocialLink = {
                                id: `soc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                                label: presetLabel,
                                url: 'https://',
                              };
                              updateTeamMember(member.id, {
                                socialLinks: [...(member.socialLinks || []), next],
                              });
                            }}
                            className="px-2 py-1 site-btn-radius border border-zinc-900/20 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[10px] font-extrabold uppercase text-zinc-800 dark:text-zinc-200 hover:opacity-85 disabled:opacity-40"
                          >
                            + {presetLabel}
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        disabled={(member.socialLinks || []).length >= 10}
                        onClick={() => {
                          const next: TeamSocialLink = {
                            id: `soc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                            label: '',
                            url: 'https://',
                          };
                          updateTeamMember(member.id, {
                            socialLinks: [...(member.socialLinks || []), next],
                          });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 site-btn-radius site-accent-bg text-[10px] font-extrabold uppercase text-white disabled:opacity-40"
                      >
                        <Plus className="w-3 h-3" /> Custom
                      </button>
                    </div>
                  </div>

                  {(member.socialLinks || []).length > 0 && (
                    <div className="space-y-2">
                      {(member.socialLinks || []).map((link) => (
                        <div
                          key={link.id}
                          className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                        >
                          <input
                            type="text"
                            maxLength={32}
                            value={link.label}
                            onChange={(e) =>
                              updateTeamMember(member.id, {
                                socialLinks: (member.socialLinks || []).map((item) =>
                                  item.id === link.id ? { ...item, label: e.target.value } : item
                                ),
                              })
                            }
                            placeholder="Label (e.g. Instagram)"
                            className="sm:col-span-4 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs font-bold text-zinc-900 dark:text-zinc-100"
                          />
                          <input
                            type="url"
                            value={link.url}
                            onChange={(e) =>
                              updateTeamMember(member.id, {
                                socialLinks: (member.socialLinks || []).map((item) =>
                                  item.id === link.id ? { ...item, url: e.target.value } : item
                                ),
                              })
                            }
                            placeholder="https://instagram.com/..."
                            className="sm:col-span-7 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1.5 text-xs font-mono text-zinc-800 dark:text-zinc-200"
                          />
                          <button
                            type="button"
                            aria-label="Remove social link"
                            onClick={() =>
                              updateTeamMember(member.id, {
                                socialLinks: (member.socialLinks || []).filter(
                                  (item) => item.id !== link.id
                                ),
                              })
                            }
                            className="sm:col-span-1 p-1.5 site-btn-radius text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 justify-self-end"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: FOOTER & LINKS */}
      {section === 'footer' && (
        <div key="tab-footer" className={`${cardClass} admin-panel-enter`}>
          <div>
            <h3 className={headingClass}>Footer Content &amp; Community Links</h3>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              Customize footer copy, legal links visibility, and official channel links.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className={labelClass}>Footer Description</label>
              <textarea
                rows={2}
                value={draft.footerDescription}
                onChange={(e) => updateField('footerDescription', e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Footer Copyright Suffix</label>
              <input
                type="text"
                value={draft.footerCopyright}
                onChange={(e) => updateField('footerCopyright', e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Footer Contact Email (Optional)</label>
              <input
                type="email"
                value={draft.footerContactEmail || ''}
                onChange={(e) => updateField('footerContactEmail', e.target.value)}
                placeholder="contact@tamilulagam.in"
                className={inputClass}
              />
            </div>

            <div className="md:col-span-2 flex flex-wrap gap-x-6 gap-y-2.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-4 py-3">
              <label className="inline-flex items-center gap-2.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showLegalLinks}
                  onChange={(e) => updateField('showLegalLinks', e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                Show Privacy Policy &amp; Terms Links
              </label>
              <label className="inline-flex items-center gap-2.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showFooterExploreLinks !== false}
                  onChange={(e) => updateField('showFooterExploreLinks', e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                Show Explore Links Column
              </label>
            </div>

            <div>
              <label className={labelClass}>YouTube Channel Link (Optional, https://...)</label>
              <input
                type="url"
                value={draft.youtubeChannelLink}
                onChange={(e) => updateField('youtubeChannelLink', e.target.value)}
                placeholder="https://www.youtube.com/@TamilUlagam"
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Community / Discord Invite Link (Optional, https://...)</label>
              <input
                type="url"
                value={draft.discordInviteLink}
                onChange={(e) => updateField('discordInviteLink', e.target.value)}
                placeholder="https://discord.gg/..."
                className={inputClass}
              />
            </div>
          </div>
        </div>
      )}

      {/* Bottom Publish Action */}
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-6 py-3 site-btn-radius site-accent-bg border-2 site-ink-border text-white text-xs sm:text-sm font-extrabold uppercase tracking-wide shadow-[0_4px_0_var(--ink-color)] hover:-translate-y-0.5 transition-transform disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Publishing Customization...' : 'Publish Full Website Customization'}
        </button>
      </div>
    </form>
  );
};
