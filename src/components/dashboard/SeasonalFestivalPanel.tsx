import React from 'react';
import {
  CalendarClock,
  CloudRain,
  Eye,
  Flame,
  Layers,
  Megaphone,
  RotateCcw,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  DEFAULT_FESTIVAL_CONFIG,
  DEFAULT_SMP_CONFIG,
  THEME_PRESETS,
  type FestivalCornerStyle,
  type FestivalGarlandStyle,
  type FestivalParticleStyle,
  type FestivalThemeMode,
  type SeasonalFestivalConfig,
  type SeasonalScheduleMode,
  type SiteCustomization,
  type WeatherAnimationMode,
  type WeatherIntensity,
  type WeatherWindStrength,
} from '../../types';
import {
  CORNER_STYLE_OPTIONS,
  FESTIVAL_THEME_OPTIONS,
  GARLAND_STYLE_OPTIONS,
  PARTICLE_STYLE_OPTIONS,
  WEATHER_MODE_OPTIONS,
  getSeasonalScheduleStatus,
  resolveEffectiveWeatherMode,
  resolveFestivalConfig,
  shouldRenderWeatherOverlay,
} from '../../utils/festivalUtils';
import { fromDatetimeLocalValue, toDatetimeLocalValue } from '../../utils/smpFeatures';
import { FestivalDecorations } from '../FestivalDecorations';
import { WeatherAnimationOverlay } from '../WeatherAnimationOverlay';

interface SeasonalFestivalPanelProps {
  draft: SiteCustomization;
  channelName: string;
  onUpdateDraft: (updater: (prev: SiteCustomization) => SiteCustomization) => void;
  onApplyThemePreset: (preset: (typeof THEME_PRESETS)[number]) => void;
  showInlinePreview?: boolean;
  onShowMainPreview?: () => void;
  inputClass: string;
  labelClass: string;
  cardClass: string;
  headingClass: string;
}

const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

export const SeasonalFestivalPanel: React.FC<SeasonalFestivalPanelProps> = ({
  draft,
  channelName,
  onUpdateDraft,
  onApplyThemePreset,
  showInlinePreview = true,
  onShowMainPreview,
  inputClass,
  labelClass,
  cardClass,
  headingClass,
}) => {
  const festival = resolveFestivalConfig(draft);
  const scheduleStatus = getSeasonalScheduleStatus(festival);
  const weatherPreview = shouldRenderWeatherOverlay(festival, true);
  const effectiveWeather = resolveEffectiveWeatherMode(festival.weatherMode, festival.theme);
  const smp = { ...DEFAULT_SMP_CONFIG, ...(draft.smpConfig || {}) };
  const festivalPresets = THEME_PRESETS.filter((p) => p.isFestival);

  const patchFestival = (patch: Partial<SeasonalFestivalConfig>) => {
    onUpdateDraft((prev) => {
      const current = resolveFestivalConfig(prev);
      const next: SeasonalFestivalConfig = { ...current, ...patch };
      return {
        ...prev,
        festivalDecorationsEnabled: next.enabled,
        festivalTheme: next.theme,
        festivalBannerText: next.bannerText,
        festivalConfig: next,
      };
    });
  };

  const applyScheduleWindowDays = (days: number) => {
    const start = new Date();
    start.setSeconds(0, 0);
    const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
    end.setSeconds(0, 0);
    patchFestival({
      enabled: true,
      scheduleMode: 'scheduled',
      activeStartIso: start.toISOString(),
      activeEndIso: end.toISOString(),
    });
  };

  const resetFestivalDefaults = () => {
    onUpdateDraft((prev) => ({
      ...prev,
      festivalDecorationsEnabled: DEFAULT_FESTIVAL_CONFIG.enabled,
      festivalTheme: DEFAULT_FESTIVAL_CONFIG.theme,
      festivalBannerText: DEFAULT_FESTIVAL_CONFIG.bannerText,
      festivalConfig: { ...DEFAULT_FESTIVAL_CONFIG },
    }));
  };

  const statusBadgeClass =
    scheduleStatus.status === 'active'
      ? 'bg-emerald-100 text-emerald-800 border-emerald-400 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700'
      : scheduleStatus.status === 'scheduled'
      ? 'bg-amber-100 text-amber-800 border-amber-400 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700'
      : 'bg-zinc-100 text-zinc-700 border-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-600';

  return (
    <div className="space-y-6">
      {/* LIVE VISUAL PREVIEW + MASTER STATUS */}
      <div className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className={`${headingClass} flex items-center gap-2`}>
              <Sparkles className="w-6 h-6 site-accent-text shrink-0" />
              Festival Decorations &amp; Seasonal System
            </h3>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              Control animated 3D festival items (garlands, corner ornaments, floating particles, ribbon banner), weather effects, and seasonal schedules across the website.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-extrabold uppercase tracking-wider ${statusBadgeClass}`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  scheduleStatus.isActive ? 'bg-emerald-500' : 'bg-zinc-400'
                }`}
              />
              {scheduleStatus.label}
            </span>
            <button
              type="button"
              onClick={resetFestivalDefaults}
              className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase site-accent-text hover:underline"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset Festival Defaults
            </button>
          </div>
        </div>

        {/* Interactive Live 3D Preview Box (shown inline only when main Live Preview is collapsed) */}
        {showInlinePreview ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
                <Eye className="w-3.5 h-3.5" /> Live 3D Decoration Preview
              </span>
              <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                Updates in real time as you adjust items below
              </span>
            </div>

            <div
              className="relative rounded-2xl border-2 site-ink-border dark:border-zinc-600 overflow-hidden min-h-[210px] flex flex-col justify-between shadow-inner"
              style={{ backgroundColor: draft.headerBgColor || '#0B3B24' }}
            >
              <FestivalDecorations config={festival} previewMode animated />
              <WeatherAnimationOverlay
                mode={weatherPreview.mode}
                intensity={festival.weatherIntensity}
                wind={festival.weatherWind}
                opacity={festival.weatherOpacity}
                showClouds={festival.showWeatherClouds}
                showLightning={festival.showLightningFlashes}
                enabled={weatherPreview.active}
                contained
                animated
              />

              <div className="relative z-10 px-6 py-7 text-center text-white space-y-1.5 pointer-events-none">
                {festival.showHeroSeasonalBadge && festival.seasonBadge.trim() && (
                  <p className="text-[10px] font-extrabold uppercase tracking-[0.22em] text-amber-300">
                    {festival.seasonBadge.replace(/\{CHANNEL\}/gi, channelName)}
                  </p>
                )}
                <p className="font-poster text-2xl sm:text-3xl font-extrabold uppercase tracking-wide leading-none">
                  {channelName} · {smp.seasonName}
                </p>
                <p className="text-[11px] text-white/75 font-medium">
                  {!festival.enabled || festival.theme === 'none'
                    ? 'Festival decorations are currently turned off'
                    : `Theme: ${festival.theme.replace('_', ' ').toUpperCase()}`}
                  {weatherPreview.active ? ` · Weather: ${weatherPreview.mode.toUpperCase()}` : ''}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-dashed site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-4 py-2.5 text-xs">
            <span className="font-bold text-zinc-700 dark:text-zinc-300 inline-flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 site-accent-text" />
              Live 3D Preview is currently active in the Live Animated Preview panel above.
            </span>
            {onShowMainPreview && (
              <button
                type="button"
                onClick={onShowMainPreview}
                className="font-extrabold uppercase text-[11px] site-accent-text hover:underline"
              >
                Focus Top Preview
              </button>
            )}
          </div>
        )}

        {/* Master Toggle & Theme Picker */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          <div>
            <label className={labelClass}>Active Festival Style</label>
            <select
              value={festival.theme}
              onChange={(e) =>
                patchFestival({
                  theme: e.target.value as FestivalThemeMode,
                  enabled: e.target.value === 'none' ? false : true,
                })
              }
              className={inputClass}
            >
              {FESTIVAL_THEME_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label} — {opt.description}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col justify-end pb-1">
            <label className="inline-flex items-center gap-2.5 text-xs font-extrabold uppercase text-zinc-800 dark:text-zinc-200 cursor-pointer site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-4 py-3">
              <input
                type="checkbox"
                checked={festival.enabled}
                onChange={(e) => patchFestival({ enabled: e.target.checked })}
                className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
              />
              <span>Enable Festival &amp; Seasonal Decorations Site-Wide</span>
            </label>
          </div>
        </div>
      </div>

      {/* ONE-CLICK FESTIVAL THEME + PALETTE PRESETS */}
      <div className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className={`${headingClass} flex items-center gap-2`}>
              <Wand2 className="w-5 h-5 site-accent-text shrink-0" />
              One-Click Festival Theme &amp; Color Packs
            </h3>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              Click any festival pack to update both site colors and matching 3D decorations automatically, or customize individual items below.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {festivalPresets.map((preset) => {
            const active =
              festival.enabled &&
              festival.theme === preset.festivalTheme &&
              draft.headerBgColor?.toUpperCase() === preset.headerBgColor;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  onApplyThemePreset(preset);
                  if (preset.festivalTheme) {
                    patchFestival({
                      enabled: true,
                      theme: preset.festivalTheme,
                      garlandStyle: 'auto',
                      particleStyle: 'auto',
                      cornerLeftStyle: 'auto',
                      cornerRightStyle: 'auto',
                    });
                  }
                }}
                className={`text-left p-3.5 site-btn-radius border-2 transition-all space-y-2 ${
                  active
                    ? 'border-emerald-600 site-surface-bg dark:bg-[#0D262B] shadow-[0_3px_0_var(--ink-color)]'
                    : 'site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] hover:-translate-y-0.5'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-4 h-4 rounded-full border border-black/30"
                    style={{ backgroundColor: preset.headerBgColor }}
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
                <p className="text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-tight">
                  {preset.label}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* SEASONAL IDENTITY & AUTOMATED SCHEDULE WINDOW */}
      <div className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className={`${headingClass} flex items-center gap-2`}>
              <CalendarClock className="w-5 h-5 site-accent-text shrink-0" />
              Seasonal System &amp; Automation Schedule
            </h3>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              Manage your active SMP season labels and schedule festival decorations to appear automatically between start and end dates.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[3, 7, 14, 30].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => applyScheduleWindowDays(d)}
                className="px-2.5 py-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] text-[11px] font-extrabold uppercase text-zinc-800 dark:text-zinc-200 hover:opacity-85"
              >
                {d}d Window
              </button>
            ))}
            <button
              type="button"
              onClick={() =>
                patchFestival({
                  scheduleMode: 'always_on',
                  activeStartIso: '',
                  activeEndIso: '',
                })
              }
              className="px-2.5 py-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-[11px] font-extrabold uppercase text-zinc-700 dark:text-zinc-300 hover:opacity-85"
            >
              Clear Window
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className={labelClass}>Server Season Name</label>
            <input
              type="text"
              maxLength={80}
              value={smp.seasonName}
              onChange={(e) =>
                onUpdateDraft((prev) => ({
                  ...prev,
                  smpConfig: {
                    ...DEFAULT_SMP_CONFIG,
                    ...(prev.smpConfig || {}),
                    seasonName: e.target.value,
                  },
                }))
              }
              placeholder="Season 1 — Reborn"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Leaderboard Season Label</label>
            <input
              type="text"
              maxLength={80}
              value={draft.leaderboardSeasonLabel ?? ''}
              onChange={(e) =>
                onUpdateDraft((prev) => ({
                  ...prev,
                  leaderboardSeasonLabel: e.target.value,
                }))
              }
              placeholder="Season 1 — Reborn"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Home Hero Seasonal Event Label</label>
            <input
              type="text"
              maxLength={80}
              value={festival.seasonBadge}
              onChange={(e) => patchFestival({ seasonBadge: e.target.value })}
              placeholder="WINTER SURVIVAL EVENT · SEASON 1"
              className={inputClass}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t-2 border-zinc-900/10 dark:border-zinc-700">
          <div>
            <label className={labelClass}>Activation Schedule Mode</label>
            <select
              value={festival.scheduleMode}
              onChange={(e) =>
                patchFestival({ scheduleMode: e.target.value as SeasonalScheduleMode })
              }
              className={inputClass}
            >
              <option value="always_on">Always On (While Enabled)</option>
              <option value="manual">Manual Override (Ignore Dates)</option>
              <option value="scheduled">Scheduled Date &amp; Time Window</option>
            </select>
          </div>

          <div>
            <label className={labelClass}>Season / Festival Start</label>
            <input
              type="datetime-local"
              value={toDatetimeLocalValue(festival.activeStartIso)}
              disabled={festival.scheduleMode !== 'scheduled'}
              onChange={(e) => {
                const iso = fromDatetimeLocalValue(e.target.value);
                patchFestival({ activeStartIso: iso || '' });
              }}
              className={`${inputClass} disabled:opacity-50`}
            />
          </div>

          <div>
            <label className={labelClass}>Season / Festival End</label>
            <input
              type="datetime-local"
              value={toDatetimeLocalValue(festival.activeEndIso)}
              disabled={festival.scheduleMode !== 'scheduled'}
              onChange={(e) => {
                const iso = fromDatetimeLocalValue(e.target.value);
                patchFestival({ activeEndIso: iso || '' });
              }}
              className={`${inputClass} disabled:opacity-50`}
            />
          </div>
        </div>

        <div className="pt-2 flex flex-wrap gap-6">
          <label className="inline-flex items-center gap-2.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
            <input
              type="checkbox"
              checked={festival.showHeroSeasonalBadge}
              onChange={(e) => patchFestival({ showHeroSeasonalBadge: e.target.checked })}
              className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
            />
            Show Seasonal Event Label Above Home Hero Title
          </label>
        </div>
      </div>

      {/* FESTIVAL RIBBON BANNER CONFIG */}
      <div className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className={`${headingClass} flex items-center gap-2`}>
              <Megaphone className="w-5 h-5 site-accent-text shrink-0" />
              Festival Ribbon Banner
            </h3>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              Display a festive announcement ribbon above the 3D garland with custom colors and an optional link.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-extrabold uppercase text-zinc-800 dark:text-zinc-200 cursor-pointer">
            <input
              type="checkbox"
              checked={festival.showBanner}
              onChange={(e) => patchFestival({ showBanner: e.target.checked })}
              className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
            />
            Show Ribbon Banner
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className={labelClass}>Ribbon Banner Text</label>
            <input
              type="text"
              maxLength={160}
              value={festival.bannerText}
              onChange={(e) => patchFestival({ bannerText: e.target.value })}
              placeholder="Happy Holidays! Seasonal Survival Rewards Live"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Action Label (Optional)</label>
            <input
              type="text"
              maxLength={60}
              value={festival.bannerSubtext}
              onChange={(e) => patchFestival({ bannerSubtext: e.target.value })}
              placeholder="View SMP Events"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Action Link URL (Optional)</label>
            <input
              type="url"
              maxLength={300}
              value={festival.bannerLinkUrl}
              onChange={(e) => patchFestival({ bannerLinkUrl: e.target.value })}
              placeholder="https://..."
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Ribbon Bg Color</label>
              <div className="flex items-center gap-2">
                <label
                  className="w-9 h-9 site-btn-radius border-2 site-ink-border shrink-0 relative cursor-pointer overflow-hidden"
                  style={{
                    backgroundColor: HEX_COLOR_PATTERN.test(festival.bannerBgColor)
                      ? festival.bannerBgColor
                      : draft.primaryAccentColor,
                  }}
                >
                  <input
                    type="color"
                    value={
                      HEX_COLOR_PATTERN.test(festival.bannerBgColor)
                        ? festival.bannerBgColor
                        : draft.primaryAccentColor
                    }
                    onChange={(e) =>
                      patchFestival({ bannerBgColor: e.target.value.toUpperCase() })
                    }
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  />
                </label>
                <input
                  type="text"
                  maxLength={7}
                  value={festival.bannerBgColor}
                  placeholder="Theme Accent"
                  onChange={(e) =>
                    patchFestival({ bannerBgColor: e.target.value.toUpperCase() })
                  }
                  className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-2 font-mono text-xs font-bold text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>Ribbon Text Color</label>
              <div className="flex items-center gap-2">
                <label
                  className="w-9 h-9 site-btn-radius border-2 site-ink-border shrink-0 relative cursor-pointer overflow-hidden"
                  style={{
                    backgroundColor: HEX_COLOR_PATTERN.test(festival.bannerTextColor)
                      ? festival.bannerTextColor
                      : '#FFFFFF',
                  }}
                >
                  <input
                    type="color"
                    value={
                      HEX_COLOR_PATTERN.test(festival.bannerTextColor)
                        ? festival.bannerTextColor
                        : '#FFFFFF'
                    }
                    onChange={(e) =>
                      patchFestival({ bannerTextColor: e.target.value.toUpperCase() })
                    }
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  />
                </label>
                <input
                  type="text"
                  maxLength={7}
                  value={festival.bannerTextColor}
                  placeholder="#FFFFFF"
                  onChange={(e) =>
                    patchFestival({ bannerTextColor: e.target.value.toUpperCase() })
                  }
                  className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-2 font-mono text-xs font-bold text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* INDIVIDUAL 3D DECORATION ITEMS CONFIGURATION */}
      <div className={cardClass}>
        <div>
          <h3 className={`${headingClass} flex items-center gap-2`}>
            <Layers className="w-5 h-5 site-accent-text shrink-0" />
            All 3D Decoration Items Config
          </h3>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Configure animated 3D top garlands, corner ornaments, floating seasonal particles, and weather effects independently.
          </p>
        </div>

        {/* 1. Top Garland Module */}
        <div className="site-card-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-900 dark:text-zinc-100">
              1. Top 3D Garland Strip (Below Navbar)
            </span>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={festival.showTopGarland}
                onChange={(e) => patchFestival({ showTopGarland: e.target.checked })}
                className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
              />
              Enable Top Garland
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Garland 3D Item Type</label>
              <select
                value={festival.garlandStyle}
                disabled={!festival.showTopGarland}
                onChange={(e) =>
                  patchFestival({ garlandStyle: e.target.value as FestivalGarlandStyle })
                }
                className={`${inputClass} disabled:opacity-50`}
              >
                {GARLAND_STYLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                  Garland Opacity
                </label>
                <span className="font-mono text-xs font-bold site-accent-text">
                  {festival.garlandOpacity}%
                </span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                step={5}
                value={festival.garlandOpacity}
                disabled={!festival.showTopGarland}
                onChange={(e) => patchFestival({ garlandOpacity: Number(e.target.value) })}
                className="w-full accent-emerald-600 cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* 2. Corner 3D Ornaments */}
        <div className="site-card-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-900 dark:text-zinc-100 inline-flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 site-accent-text" />
              2. Corner 3D Modules (Bottom Left &amp; Right)
            </span>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={festival.showCornerOrnaments}
                onChange={(e) => patchFestival({ showCornerOrnaments: e.target.checked })}
                className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
              />
              Enable Corner Modules
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Bottom-Left 3D Item</label>
              <select
                value={festival.cornerLeftStyle}
                disabled={!festival.showCornerOrnaments}
                onChange={(e) =>
                  patchFestival({ cornerLeftStyle: e.target.value as FestivalCornerStyle })
                }
                className={`${inputClass} disabled:opacity-50`}
              >
                {CORNER_STYLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Bottom-Right 3D Item</label>
              <select
                value={festival.cornerRightStyle}
                disabled={!festival.showCornerOrnaments}
                onChange={(e) =>
                  patchFestival({ cornerRightStyle: e.target.value as FestivalCornerStyle })
                }
                className={`${inputClass} disabled:opacity-50`}
              >
                {CORNER_STYLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
            <input
              type="checkbox"
              checked={festival.cornerShowOnMobile}
              disabled={!festival.showCornerOrnaments}
              onChange={(e) => patchFestival({ cornerShowOnMobile: e.target.checked })}
              className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
            />
            Show Corner Modules on Small Mobile Screens
          </label>
        </div>

        {/* 3. Floating 3D Seasonal Particles */}
        <div className="site-card-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-900 dark:text-zinc-100 inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 site-accent-text" />
              3. Floating 3D Seasonal Particles
            </span>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={festival.showFloatingParticles}
                onChange={(e) => {
                  const checked = e.target.checked;
                  patchFestival({
                    showFloatingParticles: checked,
                    ...(checked && festival.particleCount <= 0 ? { particleCount: 14 } : {}),
                  });
                }}
                className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
              />
              Enable Floating Particles
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className={labelClass}>Particle 3D Style</label>
              <select
                value={festival.particleStyle}
                disabled={!festival.showFloatingParticles}
                onChange={(e) =>
                  patchFestival({ particleStyle: e.target.value as FestivalParticleStyle })
                }
                className={`${inputClass} disabled:opacity-50`}
              >
                {PARTICLE_STYLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Particle Speed</label>
              <select
                value={festival.particleSpeed}
                disabled={!festival.showFloatingParticles}
                onChange={(e) =>
                  patchFestival({
                    particleSpeed: e.target.value as SeasonalFestivalConfig['particleSpeed'],
                  })
                }
                className={`${inputClass} disabled:opacity-50`}
              >
                <option value="slow">Slow &amp; Gentle</option>
                <option value="normal">Normal Drift</option>
                <option value="fast">Lively &amp; Fast</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Particle Size</label>
              <select
                value={festival.particleSize}
                disabled={!festival.showFloatingParticles}
                onChange={(e) =>
                  patchFestival({
                    particleSize: e.target.value as SeasonalFestivalConfig['particleSize'],
                  })
                }
                className={`${inputClass} disabled:opacity-50`}
              >
                <option value="small">Small &amp; Subtle</option>
                <option value="medium">Medium</option>
                <option value="large">Large &amp; Prominent</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                  Particle Count
                </label>
                <span className="font-mono text-xs font-bold site-accent-text">
                  {festival.particleCount}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={32}
                step={2}
                value={festival.particleCount}
                disabled={!festival.showFloatingParticles}
                onChange={(e) => patchFestival({ particleCount: Number(e.target.value) })}
                className="w-full accent-emerald-600 cursor-pointer disabled:opacity-50"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                  Particle Opacity
                </label>
                <span className="font-mono text-xs font-bold site-accent-text">
                  {festival.particleOpacity}%
                </span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                step={5}
                value={festival.particleOpacity}
                disabled={!festival.showFloatingParticles}
                onChange={(e) => patchFestival({ particleOpacity: Number(e.target.value) })}
                className="w-full accent-emerald-600 cursor-pointer disabled:opacity-50"
              />
            </div>
          </div>
        </div>

        {/* 4. Site-Wide Weather Animation & Effects */}
        <div className="site-card-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-900 dark:text-zinc-100 inline-flex items-center gap-1.5">
              <CloudRain className="w-3.5 h-3.5 site-accent-text" />
              4. Site-Wide Weather Animation &amp; Effects
            </span>
            <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              {festival.weatherMode === 'auto'
                ? `Auto → ${effectiveWeather.toUpperCase()} (follows schedule)`
                : effectiveWeather === 'clear'
                ? 'Disabled (Clear Skies)'
                : `${effectiveWeather.toUpperCase()} active across all pages`}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Weather Mode</label>
              <select
                value={festival.weatherMode || 'clear'}
                onChange={(e) =>
                  patchFestival({ weatherMode: e.target.value as WeatherAnimationMode })
                }
                className={inputClass}
              >
                {WEATHER_MODE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass}>Weather Intensity</label>
              <select
                value={festival.weatherIntensity || 'moderate'}
                disabled={effectiveWeather === 'clear'}
                onChange={(e) =>
                  patchFestival({ weatherIntensity: e.target.value as WeatherIntensity })
                }
                className={`${inputClass} disabled:opacity-50`}
              >
                <option value="light">Light (Subtle particles)</option>
                <option value="moderate">Moderate (Balanced)</option>
                <option value="heavy">Heavy (Immersive &amp; dense)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelClass}>Wind Speed &amp; Drift</label>
              <select
                value={festival.weatherWind || 'breeze'}
                disabled={effectiveWeather === 'clear'}
                onChange={(e) =>
                  patchFestival({ weatherWind: e.target.value as WeatherWindStrength })
                }
                className={`${inputClass} disabled:opacity-50`}
              >
                <option value="calm">Calm (Straight drop)</option>
                <option value="breeze">Gentle Breeze (Natural drift)</option>
                <option value="gale">Strong Gale (Fast sideways drift)</option>
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                  Weather Opacity
                </label>
                <span className="font-mono text-xs font-bold site-accent-text">
                  {festival.weatherOpacity ?? 82}%
                </span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                step={5}
                value={festival.weatherOpacity ?? 82}
                disabled={effectiveWeather === 'clear'}
                onChange={(e) => patchFestival({ weatherOpacity: Number(e.target.value) })}
                className="w-full accent-emerald-600 cursor-pointer disabled:opacity-50"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-6 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(festival.showWeatherClouds)}
                disabled={effectiveWeather === 'clear'}
                onChange={(e) => patchFestival({ showWeatherClouds: e.target.checked })}
                className="w-4 h-4 accent-emerald-600 rounded cursor-pointer disabled:opacity-50"
              />
              Show Soft Drifting Cloud Layer
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(festival.showLightningFlashes)}
                disabled={effectiveWeather !== 'thunderstorm'}
                onChange={(e) => patchFestival({ showLightningFlashes: e.target.checked })}
                className="w-4 h-4 accent-emerald-600 rounded cursor-pointer disabled:opacity-50"
              />
              Show Lightning Sky Flashes (Thunderstorm Only)
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
