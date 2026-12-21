import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  Eye,
  Globe,
  Image as ImageIcon,
  Layout,
  MapPin,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Server,
  Timer,
  Trash2,
  Trophy,
  Type,
  Users,
  Youtube,
} from 'lucide-react';
import {
  DEFAULT_CHAT_SCENARIOS,
  DEFAULT_LAUNCH_COUNTDOWN,
  DEFAULT_PROCESS_STEPS,
  DEFAULT_RESPONSIBILITIES,
  DEFAULT_SITE_CUSTOMIZATION,
  DEFAULT_SMP_CONFIG,
  DEFAULT_TEAM_MEMBERS,
  LEADERBOARD_CATEGORIES,
  TEAM_ROLE_CATEGORIES,
  THEME_PRESETS,
  type CardRadiusOption,
  type ContainerWidthOption,
  type DisplayFontOption,
  type HeroLayoutOption,
  type LaunchCountdownConfig,
  type LeaderboardCategory,
  type LeaderboardEntry,
  type RecruitmentConfig,
  type SiteCustomization,
  type SmpEventItem,
  type SmpServerConfig,
  type SmpWarpItem,
  type TeamMember,
  type TeamRoleCategory,
} from '../../types';
import { saveRecruitmentConfig } from '../../services/firestoreService';
import {
  fromDatetimeLocalValue,
  toDatetimeLocalValue,
} from '../../utils/smpFeatures';
import retroMascotUrl from '../../assets/images/retro_studio_mascot_1796444311746.jpg';

interface SiteCustomizerPanelProps {
  config: RecruitmentConfig;
}

type CustomizerSection = 'theme' | 'branding' | 'smp' | 'leaderboard' | 'team' | 'pages' | 'footer';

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
  const [channelName, setChannelName] = useState(config.channelName);
  const [channelTagline, setChannelTagline] = useState(config.channelTagline);
  const [draft, setDraft] = useState<SiteCustomization>(config.siteCustomization);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [previewLogoErr, setPreviewLogoErr] = useState(false);
  const [previewMascotErr, setPreviewMascotErr] = useState(false);

  useEffect(() => {
    setChannelName(config.channelName);
    setChannelTagline(config.channelTagline);
    setDraft(config.siteCustomization);
  }, [config]);

  useEffect(() => {
    setPreviewLogoErr(false);
  }, [draft.logoUrl]);

  useEffect(() => {
    setPreviewMascotErr(false);
  }, [draft.mascotUrl]);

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
    setDraft((prev) => ({
      ...prev,
      primaryAccentColor: preset.primaryAccentColor,
      heroStartColor: preset.heroStartColor,
      heroEndColor: preset.heroEndColor,
      pageBgColor: preset.pageBgColor,
      surfaceTintColor: preset.surfaceTintColor,
      inkColor: preset.inkColor,
    }));
    setStatusMessage(`Loaded "${preset.label}" palette. Publish Changes when ready.`);
    setErrorMessage(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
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
      setStatusMessage('Site customization published and applied across all public pages.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save site customization.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetAll = () => {
    setDraft(DEFAULT_SITE_CUSTOMIZATION);
    setStatusMessage('Restored default Logo Emerald & Teal poster design in editor. Click Publish Changes to save.');
    setErrorMessage(null);
  };

  const subTabs: Array<{ id: CustomizerSection; label: string; icon: React.ReactNode }> = [
    { id: 'theme', label: 'Theme & Layout', icon: <Palette className="w-4 h-4 shrink-0" /> },
    { id: 'branding', label: 'Brand & Hero', icon: <ImageIcon className="w-4 h-4 shrink-0" /> },
    { id: 'smp', label: 'SMP & Countdown', icon: <Server className="w-4 h-4 shrink-0" /> },
    { id: 'leaderboard', label: 'Leaderboard', icon: <Trophy className="w-4 h-4 shrink-0" /> },
    { id: 'team', label: 'Team', icon: <Users className="w-4 h-4 shrink-0" /> },
    { id: 'pages', label: 'Pages & Content', icon: <Type className="w-4 h-4 shrink-0" /> },
    { id: 'footer', label: 'Footer & Links', icon: <Globe className="w-4 h-4 shrink-0" /> },
  ];

  const previewCardRadius =
    draft.cardRadius === 'sharp' ? '8px' : draft.cardRadius === 'soft' ? '24px' : '16px';
  const previewBtnRadius =
    draft.cardRadius === 'sharp' ? '4px' : draft.cardRadius === 'soft' ? '9999px' : '10px';
  const previewHasMascot = draft.showMascot && draft.heroLayout !== 'centered';
  const previewMascotLeft = draft.heroLayout === 'text_right';
  const resolvedTitle = (draft.heroTitle || 'BECOME A YOUTUBE MODERATOR').replace(
    /\{CHANNEL\}/gi,
    channelName || 'Channel'
  );
  const resolvedEyebrow = (draft.heroEyebrow || 'WELCOME TO {CHANNEL}')
    .replace(/\{CHANNEL\}/gi, channelName || 'Channel')
    .toUpperCase();

  const inputClass =
    'w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-600';
  const labelClass =
    'block text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1.5';
  const cardClass =
    'bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-6 shadow-[0_6px_0_var(--ink-color)] space-y-5';
  const headingClass =
    'font-poster text-2xl sm:text-3xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-none';

  return (
    <form onSubmit={handleSave} className="space-y-6">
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

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleResetAll}
            className="inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-90 transition-opacity whitespace-nowrap"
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

      {/* Live Website Preview */}
      <div className="bg-white dark:bg-[#1B1317] border-[3px] site-ink-border dark:border-zinc-600 site-card-radius overflow-hidden shadow-[0_10px_0_var(--ink-color)]">
        <div className="px-5 py-3.5 border-b-2 site-ink-border dark:border-zinc-700 flex flex-wrap items-center justify-between gap-2 site-surface-bg dark:bg-[#241A1F]">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-zinc-900 dark:text-zinc-100">
            <Eye className="w-4 h-4 site-accent-text" />
            <span>Live Site Preview</span>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-mono font-bold text-zinc-600 dark:text-zinc-400 tabular-nums">
            <span>{draft.displayFont}</span>
            <span aria-hidden="true">·</span>
            <span>{draft.containerWidth}% width</span>
            <span aria-hidden="true">·</span>
            <span>{draft.cardRadius}</span>
          </div>
        </div>

        {/* Simulated Public Canvas */}
        <div
          className="p-4 sm:p-6 transition-colors"
          style={{
            backgroundColor: draft.pageBgColor,
            color: draft.inkColor,
          }}
        >
          <div
            className="mx-auto space-y-3 transition-all"
            style={{ width: `${Math.min(100, Number(draft.containerWidth))}%` }}
          >
            {/* Mini Header Bar */}
            <div
              className="bg-white/95 px-3.5 py-2 flex items-center justify-between gap-3 border-2"
              style={{ borderColor: draft.inkColor, borderRadius: previewBtnRadius }}
            >
              <div className="flex items-center gap-2 min-w-0">
                {!previewLogoErr && draft.logoUrl ? (
                  <img
                    src={draft.logoUrl}
                    alt="Preview logo"
                    referrerPolicy="no-referrer"
                    onError={() => setPreviewLogoErr(true)}
                    className="w-6 h-6 object-cover border shrink-0"
                    style={{
                      borderColor: draft.inkColor,
                      borderRadius: previewBtnRadius,
                      backgroundColor: draft.primaryAccentColor,
                    }}
                  />
                ) : (
                  <span
                    className="w-6 h-6 flex items-center justify-center text-white border shrink-0"
                    style={{
                      backgroundColor: draft.primaryAccentColor,
                      borderColor: draft.inkColor,
                      borderRadius: previewBtnRadius,
                    }}
                  >
                    <Youtube className="w-3.5 h-3.5" />
                  </span>
                )}
                <span
                  className="text-sm font-extrabold uppercase truncate"
                  style={{ fontFamily: `"${draft.displayFont}", sans-serif` }}
                >
                  {channelName || 'Channel Name'}
                </span>
              </div>
              <div className="hidden md:flex items-center gap-4 text-[11px] font-bold">
                <span style={{ color: draft.primaryAccentColor }}>{draft.navHomeLabel}</span>
                <span>{draft.navAboutLabel}</span>
                <span>{draft.navRequirementsLabel}</span>
                <span>{draft.navTrackLabel}</span>
              </div>
              <span
                className="px-2.5 py-1 text-[10px] font-extrabold uppercase text-white border shrink-0"
                style={{
                  backgroundColor: draft.primaryAccentColor,
                  borderColor: draft.inkColor,
                  borderRadius: previewBtnRadius,
                }}
              >
                {draft.headerCtaLabel}
              </span>
            </div>

            {/* Mini Hero Card */}
            <div
              className="relative overflow-hidden border-2 px-5 sm:px-7 pt-6 pb-6 text-white"
              style={{
                backgroundColor: draft.heroEndColor,
                backgroundImage: `radial-gradient(circle at 50% 45%, ${draft.heroStartColor} 0%, ${draft.heroEndColor} 100%)`,
                borderColor: draft.inkColor,
                borderRadius: previewCardRadius,
              }}
            >
              <div
                className={`relative z-10 ${
                  previewHasMascot
                    ? 'grid grid-cols-1 md:grid-cols-12 gap-4 items-center'
                    : 'max-w-xl mx-auto text-center py-2'
                }`}
              >
                <div
                  className={
                    previewHasMascot
                      ? `md:col-span-8 ${previewMascotLeft ? 'md:order-2' : 'md:order-1'}`
                      : ''
                  }
                >
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-red-100/90">
                    {resolvedEyebrow}
                  </p>
                  <h3
                    className="text-2xl sm:text-3xl font-extrabold uppercase leading-[0.95] mt-1 text-white"
                    style={{ fontFamily: `"${draft.displayFont}", sans-serif` }}
                  >
                    {resolvedTitle}
                  </h3>
                  <p className="text-xs text-red-100/85 mt-2 line-clamp-2">{channelTagline}</p>
                  <div
                    className={`mt-4 flex flex-wrap items-center gap-2 ${
                      !previewHasMascot ? 'justify-center' : ''
                    }`}
                  >
                    <span
                      className="px-3.5 py-1.5 text-[11px] font-extrabold uppercase bg-white border"
                      style={{
                        color: draft.primaryAccentColor,
                        borderColor: draft.inkColor,
                        borderRadius: previewBtnRadius,
                      }}
                    >
                      {draft.heroPrimaryCta}
                    </span>
                    <span
                      className="px-3.5 py-1.5 text-[11px] font-bold uppercase bg-black/25 border border-white/35 text-white"
                      style={{ borderRadius: previewBtnRadius }}
                    >
                      {draft.heroSecondaryCta}
                    </span>
                  </div>
                </div>

                {previewHasMascot && (
                  <div
                    className={`md:col-span-4 flex justify-center ${
                      previewMascotLeft ? 'md:order-1' : 'md:order-2'
                    }`}
                  >
                    {!previewMascotErr && draft.mascotUrl ? (
                      <img
                        src={draft.mascotUrl}
                        alt="Mascot preview"
                        referrerPolicy="no-referrer"
                        onError={() => setPreviewMascotErr(true)}
                        className="h-28 sm:h-32 w-auto object-contain drop-shadow"
                      />
                    ) : (
                      <div
                        className="h-28 w-24 border flex items-center justify-center text-xs font-bold uppercase"
                        style={{
                          backgroundColor: draft.primaryAccentColor,
                          borderColor: draft.inkColor,
                          borderRadius: previewCardRadius,
                        }}
                      >
                        Mascot
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Section Navigation */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-2 site-card-radius bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 shadow-[0_5px_0_var(--ink-color)]">
        {subTabs.map((t) => {
          const active = section === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`flex items-center justify-center gap-2 px-3 py-2.5 site-btn-radius border-2 text-xs font-extrabold uppercase tracking-wide transition-colors whitespace-nowrap ${
                active
                  ? 'site-accent-bg text-white site-ink-border shadow-[0_2px_0_var(--ink-color)]'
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
        <div className="space-y-6">
          <div className={cardClass}>
            <div>
              <h3 className={headingClass}>Color Palette Presets</h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                Pick a starting palette or customize individual hex tokens below.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {THEME_PRESETS.map((preset) => {
                const isSelected =
                  draft.primaryAccentColor.toUpperCase() === preset.primaryAccentColor &&
                  draft.heroStartColor.toUpperCase() === preset.heroStartColor &&
                  draft.pageBgColor.toUpperCase() === preset.pageBgColor;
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
                    <p className="text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100">
                      {preset.label}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-4 border-t-2 border-zinc-900/15 dark:border-zinc-700">
              {(
                [
                  ['primaryAccentColor', 'Primary Accent', 'Buttons, active links & highlights'],
                  ['heroStartColor', 'Hero Gradient Top', 'Center glow of hero banner'],
                  ['heroEndColor', 'Hero Gradient Base', 'Outer edge of hero banner'],
                  ['pageBgColor', 'Page Canvas Background', 'Main background behind cards'],
                  ['surfaceTintColor', 'Soft Card Tint', 'Secondary callout & form surface'],
                  ['inkColor', 'Border & Ink Color', 'Card outlines & primary text'],
                ] as const
              ).map(([field, label, hint]) => {
                const rawHex = draft[field];
                const pickerHex = HEX_COLOR_PATTERN.test(rawHex) ? rawHex : '#047857';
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

            <div className="pt-3 border-t-2 border-zinc-900/15 dark:border-zinc-700 flex flex-wrap gap-6">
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
      )}

      {/* TAB 2: BRANDING & HERO */}
      {section === 'branding' && (
        <div className="space-y-6">
          <div className={cardClass}>
            <h3 className={headingClass}>Channel Identity, Logo &amp; Hero Mascot</h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label className={labelClass}>Website / Channel Name</label>
                <input
                  type="text"
                  required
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
                <label className={labelClass}>Logo Image URL (https:// or /assets/...)</label>
                <div className="flex items-center gap-2.5">
                  <img
                    src={draft.logoUrl || DEFAULT_SITE_CUSTOMIZATION.logoUrl}
                    alt="Logo preview"
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 site-btn-radius border-2 site-ink-border object-contain shrink-0 bg-white p-0.5"
                  />
                  <input
                    type="text"
                    required
                    value={draft.logoUrl}
                    onChange={(e) => updateField('logoUrl', e.target.value)}
                    className="flex-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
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
                <label className={labelClass}>
                  Hero Character Image URL (https:// or /assets/...)
                </label>
                <div className="flex items-center gap-2.5">
                  <img
                    src={draft.mascotUrl || DEFAULT_SITE_CUSTOMIZATION.mascotUrl}
                    alt="Mascot preview"
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 site-btn-radius border-2 site-ink-border object-contain shrink-0 bg-[#06252B] p-0.5"
                  />
                  <input
                    type="text"
                    value={draft.mascotUrl}
                    onChange={(e) => updateField('mascotUrl', e.target.value)}
                    className="flex-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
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
                <label className={labelClass}>Hero Main Title</label>
                <input
                  type="text"
                  value={draft.heroTitle}
                  onChange={(e) => updateField('heroTitle', e.target.value)}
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
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 border-t-2 border-zinc-900/15 dark:border-zinc-700">
              {(
                [
                  ['navHomeLabel', 'Nav: Home'],
                  ['navAboutLabel', 'Nav: About'],
                  ['navRequirementsLabel', 'Nav: Requirements'],
                  ['navTrackLabel', 'Nav: Track'],
                  ['headerCtaLabel', 'Header CTA'],
                ] as const
              ).map(([field, label]) => (
                <div key={field}>
                  <label className="block text-[11px] font-extrabold uppercase mb-1 text-zinc-700 dark:text-zinc-300">
                    {label}
                  </label>
                  <input
                    type="text"
                    value={draft[field]}
                    onChange={(e) => updateField(field, e.target.value)}
                    className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-2.5 py-2 text-xs font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PAGES & CONTENT */}
      {section === 'pages' && (
        <div className="space-y-6">
          {/* Homepage Sections & Chat Guard Demo */}
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className={headingClass}>Homepage Sections &amp; Livestream Chat Guard</h3>
              <button
                type="button"
                onClick={() => updateField('chatScenarios', DEFAULT_CHAT_SCENARIOS)}
                className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase site-accent-text hover:underline"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Restore Default Scenarios
              </button>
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
              <button
                type="button"
                onClick={() => updateField('aboutResponsibilities', DEFAULT_RESPONSIBILITIES)}
                className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase site-accent-text hover:underline"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Restore Default 6 Duties
              </button>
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
                    disabled={draft.aboutResponsibilities.length <= 1}
                    onClick={() =>
                      updateField(
                        'aboutResponsibilities',
                        draft.aboutResponsibilities.filter((_, i) => i !== idx)
                      )
                    }
                    aria-label="Remove responsibility"
                    className="sm:col-span-1 p-1.5 site-btn-radius text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-40 justify-self-end"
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
              <button
                type="button"
                onClick={() => updateField('processSteps', DEFAULT_PROCESS_STEPS)}
                className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase site-accent-text hover:underline"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Restore Default Steps
              </button>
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
        <div className="space-y-6">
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
                      <label className={labelClass}>Image URL (Optional)</label>
                      <input
                        type="text"
                        value={warp.imageUrl || ''}
                        onChange={(e) => updateSmpWarp(warp.id, { imageUrl: e.target.value })}
                        placeholder="https://... or /assets/..."
                        className={inputClass}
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
                        min={0.25}
                        max={168}
                        step={0.25}
                        value={event.durationHours}
                        onChange={(e) =>
                          updateSmpEvent(event.id, {
                            durationHours: Math.max(0.25, Number(e.target.value) || 1),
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
        </div>
      )}

      {/* TAB: LEADERBOARD MANAGER */}
      {section === 'leaderboard' && (
        <div className={cardClass}>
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
        <div className={cardClass}>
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
            <button
              type="button"
              onClick={addTeamMember}
              className="inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)]"
            >
              <Plus className="w-4 h-4" /> Add Member
            </button>
          </div>

          <div className="space-y-4">
            {teamMembers.map((member, idx) => (
              <div
                key={member.id}
                className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider site-accent-text">
                    Member #{idx + 1} · {member.category}
                  </span>
                  {teamMembers.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeTeamMember(member.id)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 dark:text-rose-400 hover:underline"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Remove
                    </button>
                  )}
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
                    <div>
                      <label className={labelClass}>Character PNG / Avatar URL</label>
                      <input
                        type="text"
                        value={member.avatarUrl}
                        onChange={(e) => updateTeamMember(member.id, { avatarUrl: e.target.value })}
                        placeholder="/assets/...png (pops above top edge)"
                        className={inputClass}
                      />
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
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: FOOTER & LINKS */}
      {section === 'footer' && (
        <div className={cardClass}>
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

            <div className="flex items-end pb-2.5">
              <label className="inline-flex items-center gap-2.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showLegalLinks}
                  onChange={(e) => updateField('showLegalLinks', e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                Show Privacy Policy &amp; Terms Links in Footer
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
