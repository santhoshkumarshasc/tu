import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  Monitor,
  Pause,
  Play,
  Shield,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import {
  DEFAULT_LAUNCH_COUNTDOWN,
  DEFAULT_SMP_CONFIG,
  type SiteCustomization,
} from '../../types';
import { resolveFestivalConfig, shouldRenderWeatherOverlay } from '../../utils/festivalUtils';
import { getCountdownBreakdown, padCountdownUnit } from '../../utils/smpFeatures';
import { BrandLogo } from '../BrandLogo';
import { LiveSubDigitReel } from '../AnimatedLeaderboardValue';
import { FestivalDecorations } from '../FestivalDecorations';
import { WeatherAnimationOverlay } from '../WeatherAnimationOverlay';

type PreviewViewport = 'desktop' | 'mobile';
type PreviewFocus = 'hero' | 'festival' | 'cards';

interface AdminLiveSitePreviewProps {
  draft: SiteCustomization;
  channelName: string;
  channelTagline: string;
  isDirty: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
}

const FONT_STACK: Record<SiteCustomization['displayFont'], string> = {
  'Barlow Condensed': '"Barlow Condensed", sans-serif',
  Anton: '"Anton", sans-serif',
  'Bebas Neue': '"Bebas Neue", sans-serif',
  'Archivo Black': '"Archivo Black", sans-serif',
};

function interpolateChannel(text: string, channelName: string): string {
  return text.replace(/\{CHANNEL\}/gi, channelName);
}

export const AdminLiveSitePreview: React.FC<AdminLiveSitePreviewProps> = ({
  draft,
  channelName,
  channelTagline,
  isDirty,
  expanded,
  onToggleExpanded,
}) => {
  const [viewport, setViewport] = useState<PreviewViewport>('desktop');
  const [focus, setFocus] = useState<PreviewFocus>('hero');
  const [animated, setAnimated] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!expanded || !animated) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [expanded, animated]);

  const festival = useMemo(() => resolveFestivalConfig(draft), [draft]);
  const weatherPreview = useMemo(() => shouldRenderWeatherOverlay(festival, true), [festival]);
  const smp = useMemo(
    () => ({ ...DEFAULT_SMP_CONFIG, ...(draft.smpConfig || {}) }),
    [draft.smpConfig]
  );
  const countdown = useMemo(
    () => ({ ...DEFAULT_LAUNCH_COUNTDOWN, ...(draft.launchCountdown || {}) }),
    [draft.launchCountdown]
  );
  const countdownBreakdown = useMemo(
    () => getCountdownBreakdown(countdown.targetIso, nowMs),
    [countdown.targetIso, nowMs]
  );

  const cardRadiusPx =
    draft.cardRadius === 'sharp' ? 6 : draft.cardRadius === 'soft' ? 28 : 18;
  const btnRadiusPx =
    draft.cardRadius === 'sharp' ? 4 : draft.cardRadius === 'soft' ? 999 : 10;

  const fontFamily = FONT_STACK[draft.displayFont] || FONT_STACK['Barlow Condensed'];

  const rawHeroWords = (draft.heroTitle || channelName).trim().split(/\s+/);
  const midIdx = Math.ceil(rawHeroWords.length / 2);
  const leftHeadline =
    draft.heroLeftText?.trim() || rawHeroWords.slice(0, midIdx).join(' ') || 'TAMIL';
  const rightHeadline =
    draft.heroRightText?.trim() || rawHeroWords.slice(midIdx).join(' ') || 'ULAGAM';
  const watermark = (draft.heroWatermarkText?.trim() || channelName).toUpperCase();

  const headerBg = draft.headerBgColor || '#0B3B24';
  const footerBg = draft.footerBgColor || '#0B2217';
  const accent = draft.primaryAccentColor || '#15803D';
  const heroStart = draft.heroStartColor || '#86EFAC';
  const heroEnd = draft.heroEndColor || '#4ADE80';
  const pageBg = draft.pageBgColor || '#F0FDF4';
  const surfaceBg = draft.surfaceTintColor || '#DCFCE7';
  const ink = draft.inkColor || '#052E16';

  return (
    <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius shadow-[0_6px_0_var(--ink-color)] overflow-hidden transition-all duration-300">
      {/* Toolbar Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b-2 border-zinc-900/10 dark:border-zinc-700/70 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 site-btn-radius site-surface-bg dark:bg-[#241A1F] border border-zinc-900/20 dark:border-zinc-600 text-[11px] font-extrabold uppercase tracking-wider text-zinc-900 dark:text-zinc-100">
            <Eye className="w-3.5 h-3.5 site-accent-text" />
            Live Animated Preview
          </span>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${
              isDirty
                ? 'bg-amber-100 text-amber-800 border-amber-400 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700'
                : 'bg-emerald-100 text-emerald-800 border-emerald-400 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700'
            }`}
          >
            {isDirty ? 'Draft Preview' : 'Published View'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {expanded && (
            <>
              {/* Scene Focus Switch */}
              <div className="inline-flex rounded-lg border-2 site-ink-border dark:border-zinc-600 overflow-hidden bg-zinc-100 dark:bg-[#241A1F]">
                {(
                  [
                    ['hero', 'Hero & Site'],
                    ['festival', '3D Festival'],
                    ['cards', 'Cards & Theme'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFocus(id)}
                    className={`px-2.5 py-1 text-[10px] font-extrabold uppercase transition-colors ${
                      focus === id
                        ? 'site-accent-bg text-white'
                        : 'text-zinc-700 dark:text-zinc-300 hover:bg-white/60 dark:hover:bg-white/5'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Viewport Switch */}
              <div className="inline-flex rounded-lg border-2 site-ink-border dark:border-zinc-600 overflow-hidden bg-zinc-100 dark:bg-[#241A1F]">
                <button
                  type="button"
                  onClick={() => setViewport('desktop')}
                  aria-label="Desktop Preview"
                  className={`px-2 py-1 inline-flex items-center gap-1 text-[10px] font-extrabold uppercase transition-colors ${
                    viewport === 'desktop'
                      ? 'site-accent-bg text-white'
                      : 'text-zinc-700 dark:text-zinc-300'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewport('mobile')}
                  aria-label="Mobile Preview"
                  className={`px-2 py-1 inline-flex items-center gap-1 text-[10px] font-extrabold uppercase transition-colors ${
                    viewport === 'mobile'
                      ? 'site-accent-bg text-white'
                      : 'text-zinc-700 dark:text-zinc-300'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Mobile</span>
                </button>
              </div>

              {/* Play / Pause Animation Switch */}
              <button
                type="button"
                onClick={() => setAnimated((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-[10px] font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-85 transition-opacity"
              >
                {animated ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                {animated ? 'Pause Anim' : 'Play Anim'}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onToggleExpanded}
            className="inline-flex items-center gap-1 px-3 py-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] text-[10px] font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-85 transition-opacity"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" /> Hide Preview
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" /> Show Live Preview
              </>
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Animated Preview Frame */}
      {expanded && (
        <div className="p-3 sm:p-4 bg-zinc-950/5 dark:bg-black/25 admin-panel-enter">
          <div
            className={`transition-all duration-300 mx-auto rounded-2xl border-[3px] overflow-hidden shadow-xl relative ${
              viewport === 'mobile' ? 'max-w-[380px]' : 'w-full'
            } ${animated && draft.enableButtonShine !== false ? 'admin-shine-force' : ''}`}
            style={{ borderColor: ink, backgroundColor: pageBg }}
          >
            {/* Miniature Site Header Navbar */}
            <div
              className="px-3.5 py-2.5 flex items-center justify-between gap-3 border-b-2 text-white relative z-20"
              style={{ backgroundColor: headerBg, borderColor: ink }}
            >
              <div className="flex items-center gap-2 min-w-0">
                <BrandLogo
                  logoUrl={draft.logoUrl}
                  alt={channelName}
                  className="w-7 h-7 object-contain shrink-0"
                />
                <div className="truncate">
                  <p
                    className="font-extrabold uppercase tracking-wide text-sm leading-none truncate"
                    style={{ fontFamily }}
                  >
                    {channelName}
                  </p>
                  <p className="text-[9px] text-white/70 truncate">{smp.seasonName}</p>
                </div>
              </div>

              {viewport === 'desktop' && (
                <div className="hidden md:flex items-center gap-3 text-[10px] font-bold uppercase tracking-wider text-white/85">
                  <span>{draft.navHomeLabel || 'Home'}</span>
                  <span>{draft.navSmpLabel || 'SMP Hub'}</span>
                  <span>{draft.navRequirementsLabel || 'Rules'}</span>
                  <span>{draft.navLeaderboardLabel || 'Leaderboard'}</span>
                </div>
              )}

              <span
                className={`relative overflow-hidden px-2.5 py-1 text-[10px] font-extrabold uppercase text-white border border-black/30 shrink-0 ${
                  animated && draft.enableButtonShine !== false ? 'admin-sheen' : ''
                }`}
                style={
                  {
                    backgroundColor: accent,
                    borderRadius: `${btnRadiusPx}px`,
                    '--shine-duration':
                      draft.buttonShineSpeed === 'slow'
                        ? '5.2s'
                        : draft.buttonShineSpeed === 'fast'
                        ? '1.8s'
                        : '3.2s',
                  } as React.CSSProperties
                }
              >
                {interpolateChannel(draft.navTrackLabel || 'Track Status', channelName)}
              </span>
            </div>

            {/* Hero + Interactive 3D Festival Stage */}
            <div
              className="relative overflow-hidden text-white"
              style={{
                backgroundColor: headerBg,
                backgroundImage: `linear-gradient(180deg, ${headerBg} 0%, color-mix(in srgb, ${headerBg} 82%, ${heroEnd} 18%) 100%)`,
                minHeight: focus === 'festival' ? '265px' : '235px',
              }}
            >
              {/* Subtle Breathing Radial Hero Glow */}
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 ${
                  animated ? 'hero-glow-breathe' : 'opacity-25'
                }`}
                style={{
                  background: `radial-gradient(circle at 50% 30%, ${heroStart}, transparent 68%)`,
                }}
              />

              {/* Watermark Text */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.06] select-none overflow-hidden"
              >
                <span
                  className="text-5xl sm:text-7xl font-extrabold uppercase tracking-wider whitespace-nowrap"
                  style={{ fontFamily }}
                >
                  {watermark}
                </span>
              </div>

              {/* Real Three.js 3D Festival Overlay + Contained Weather Preview */}
              <FestivalDecorations config={festival} previewMode animated={animated} />
              <WeatherAnimationOverlay
                mode={weatherPreview.mode}
                intensity={festival.weatherIntensity}
                wind={festival.weatherWind}
                opacity={festival.weatherOpacity}
                showClouds={festival.showWeatherClouds}
                showLightning={festival.showLightningFlashes}
                enabled={weatherPreview.active}
                contained
                animated={animated}
              />

              {/* Hero Content */}
              {focus === 'festival' ? (
                <div className="relative z-10 px-6 py-16 text-center space-y-2 pointer-events-none">
                  {festival.showHeroSeasonalBadge && festival.seasonBadge.trim() && (
                    <p className="text-[10px] font-extrabold uppercase tracking-[0.22em] text-amber-300">
                      {interpolateChannel(festival.seasonBadge, channelName)}
                    </p>
                  )}
                  <h4
                    className="text-3xl sm:text-4xl font-extrabold uppercase tracking-wide leading-none"
                    style={{ fontFamily }}
                  >
                    {channelName} · 3D Festival Stage
                  </h4>
                  <p className="text-xs text-white/80 max-w-md mx-auto">
                    {festival.enabled && festival.theme !== 'none'
                      ? `Theme: ${festival.theme.replace('_', ' ').toUpperCase()}`
                      : 'Festival decorations are currently turned off — configure them in Seasons & Festivals.'}
                    {weatherPreview.active ? ` · Weather: ${weatherPreview.mode.toUpperCase()}` : ''}
                  </p>
                </div>
              ) : (
                <div
                  className={`relative z-10 px-5 sm:px-7 py-7 sm:py-8 flex flex-col ${
                    draft.heroLayout === 'centered'
                      ? 'items-center text-center'
                      : draft.heroLayout === 'text_right'
                      ? 'sm:flex-row-reverse items-center justify-between gap-5 text-left'
                      : 'sm:flex-row items-center justify-between gap-5 text-left'
                  }`}
                >
                  <div className="space-y-2.5 max-w-md">
                    {festival.enabled &&
                      festival.theme !== 'none' &&
                      festival.showHeroSeasonalBadge &&
                      festival.seasonBadge.trim() && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-[10px] font-extrabold uppercase tracking-wider text-amber-200">
                          <Sparkles className="w-3 h-3" />
                          {interpolateChannel(festival.seasonBadge, channelName)}
                        </span>
                      )}

                    {draft.heroEyebrow.trim() && (
                      <div className="space-y-0.5">
                        <p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-white/75">
                          {interpolateChannel(draft.heroEyebrow, channelName)}
                        </p>
                        <h4
                          className="text-3xl sm:text-4xl font-extrabold uppercase tracking-wide leading-[0.95]"
                          style={{ fontFamily }}
                        >
                          <span>{leftHeadline} </span>
                          <span style={{ color: heroStart }}>{rightHeadline}</span>
                        </h4>
                      </div>
                    )}
                    {!draft.heroEyebrow.trim() && (
                      <h4
                        className="text-3xl sm:text-4xl font-extrabold uppercase tracking-wide leading-[0.95]"
                        style={{ fontFamily }}
                      >
                        <span>{leftHeadline} </span>
                        <span style={{ color: heroStart }}>{rightHeadline}</span>
                      </h4>
                    )}

                    <p className="text-xs text-white/80 line-clamp-2">{channelTagline}</p>

                    {/* CTA Buttons + Server IP Chip */}
                    <div
                      className={`flex flex-wrap items-center gap-2 pt-1 ${
                        draft.heroLayout === 'centered' ? 'justify-center' : ''
                      }`}
                    >
                      <span
                        className={`relative overflow-hidden px-3 py-1.5 text-[10px] font-extrabold uppercase text-white border border-black/30 shadow-sm ${
                          animated && draft.enableButtonShine !== false ? 'admin-sheen' : ''
                        }`}
                        style={
                          {
                            backgroundColor: accent,
                            borderRadius: `${btnRadiusPx}px`,
                            '--shine-duration':
                              draft.buttonShineSpeed === 'slow'
                                ? '5.2s'
                                : draft.buttonShineSpeed === 'fast'
                                ? '1.8s'
                                : '3.2s',
                          } as React.CSSProperties
                        }
                      >
                        {interpolateChannel(draft.heroPrimaryCta, channelName)}
                      </span>
                      <span
                        className="px-3 py-1.5 text-[10px] font-extrabold uppercase text-white bg-white/15 border border-white/25"
                        style={{ borderRadius: `${btnRadiusPx}px` }}
                      >
                        {interpolateChannel(draft.heroSecondaryCta, channelName)}
                      </span>
                      <span className="px-2.5 py-1.5 rounded-lg bg-black/35 border border-white/15 font-mono text-[10px] font-bold text-emerald-300">
                        {smp.javaIp}
                      </span>
                    </div>

                    {countdown.enabled && !(countdown.autoHide && countdownBreakdown.isExpired) && (
                      <div className="inline-flex flex-wrap items-center gap-2 px-2.5 py-1 rounded-lg bg-black/30 border border-white/15 text-[10px] font-bold text-amber-200">
                        <span>{countdown.label || 'Season Launch'}:</span>
                        {countdownBreakdown.isExpired ? (
                          <span className="font-mono text-white tabular-nums">
                            {countdown.liveMessage || 'LIVE NOW!'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-mono text-white tabular-nums">
                            {[
                              { k: 'd', v: padCountdownUnit(countdownBreakdown.days) },
                              { k: 'h', v: padCountdownUnit(countdownBreakdown.hours) },
                              { k: 'm', v: padCountdownUnit(countdownBreakdown.minutes) },
                              { k: 's', v: padCountdownUnit(countdownBreakdown.seconds) },
                            ].map((u, idx) => (
                              <span key={u.k} className="inline-flex items-center">
                                {idx > 0 && <span className="opacity-60 mr-1">:</span>}
                                <span className="inline-flex items-center">
                                  {u.v.split('').map((ch, cIdx) => (
                                    <LiveSubDigitReel
                                      key={`${u.k}-${u.v.length - cIdx}`}
                                      digit={Number(ch)}
                                      direction="down"
                                      staggerMs={0}
                                      animated={animated}
                                    />
                                  ))}
                                </span>
                                <span className="text-amber-200/90 ml-0.5">{u.k}</span>
                              </span>
                            ))}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Hero Mascot Preview (Shown across centered, left, and right layouts when showMascot is true) */}
                  {draft.showMascot && (
                    <div className="shrink-0">
                      <BrandLogo
                        logoUrl={draft.mascotUrl || draft.logoUrl}
                        alt="Hero Mascot Preview"
                        floating={animated}
                        className="w-24 h-24 sm:w-32 sm:h-32 object-contain drop-shadow-[0_10px_20px_rgba(0,0,0,0.45)]"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Miniature Page Canvas + Sample Card + Footer */}
            {focus !== 'festival' && (
              <div
                className="p-4 sm:p-5 space-y-3"
                style={{
                  backgroundColor: pageBg,
                  color: ink,
                  backgroundImage: draft.showBackgroundGrid
                    ? `linear-gradient(to right, color-mix(in srgb, ${ink} 7%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in srgb, ${ink} 7%, transparent) 1px, transparent 1px)`
                    : 'none',
                  backgroundSize: '24px 24px',
                }}
              >
                <div
                  className="p-3.5 border-2 flex flex-wrap items-center justify-between gap-3 transition-transform duration-300 hover:-translate-y-0.5"
                  style={{
                    backgroundColor: surfaceBg,
                    borderColor: ink,
                    borderRadius: `${cardRadiusPx}px`,
                    boxShadow: `0 4px 0 ${ink}`,
                  }}
                >
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-8 h-8 flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: accent, borderRadius: `${btnRadiusPx}px` }}
                    >
                      <Shield className="w-4 h-4" />
                    </div>
                    <div>
                      <p
                        className="text-sm font-extrabold uppercase leading-none"
                        style={{ fontFamily }}
                      >
                        {draft.shieldBannerTitle || 'Fair & Protected'}
                      </p>
                      <p className="text-[11px] opacity-80 line-clamp-1">
                        {interpolateChannel(
                          draft.promoBannerBody || 'Staff monitored SMP community',
                          channelName
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(draft.shieldBannerPillars || ['Fair Play', 'Land Claims', 'Active Staff'])
                      .slice(0, 3)
                      .map((p, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 text-[9px] font-extrabold uppercase border bg-white/80"
                          style={{ borderColor: ink, borderRadius: `${btnRadiusPx}px` }}
                        >
                          {p}
                        </span>
                      ))}
                  </div>
                </div>
              </div>
            )}

            {/* Miniature Footer */}
            <div
              className="px-4 py-2.5 border-t-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-white/80 font-medium"
              style={{ backgroundColor: footerBg, borderColor: ink }}
            >
              <span>
                © {new Date().getFullYear()} {channelName} ·{' '}
                {interpolateChannel(draft.footerCopyright || 'All rights reserved', channelName)}
              </span>
              <span className="font-mono text-white/60">
                {viewport.toUpperCase()} PREVIEW
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
