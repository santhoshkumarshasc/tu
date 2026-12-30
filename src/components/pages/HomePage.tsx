import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  MapPin,
  MessageSquare,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  DEFAULT_LAUNCH_COUNTDOWN,
  DEFAULT_SMP_CONFIG,
  type RecruitmentConfig,
} from '../../types';
import { BrandLogo } from '../BrandLogo';
import { resolveBrandTokens, type PublicPage } from '../SiteLayout';
import { LaunchCountdown } from '../LaunchCountdown';
import { getSeasonalScheduleStatus, resolveFestivalConfig } from '../../utils/festivalUtils';
import { getCountdownBreakdown } from '../../utils/smpFeatures';
import { LiveServerStatusStrip } from '../LiveServerStatusStrip';

interface HomePageProps {
  config: RecruitmentConfig;
  onNavigate: (page: PublicPage, programId?: string) => void;
}

type RealmFilter = 'All' | 'Overworld' | 'Nether' | 'The End';

export const HomePage: React.FC<HomePageProps> = ({
  config,
  onNavigate,
}) => {
  const custom = config.siteCustomization;
  const smp = { ...DEFAULT_SMP_CONFIG, ...(custom.smpConfig || {}) };
  const launchCountdown = {
    ...DEFAULT_LAUNCH_COUNTDOWN,
    ...(custom.launchCountdown || {}),
  };
  const scenarios = custom.chatScenarios;
  const configuredWarps = custom.smpWarps || [];
  const [activeScenarioId, setActiveScenarioId] = useState<string>(scenarios[0]?.id || 'grief');
  const [realmFilter, setRealmFilter] = useState<RealmFilter>('All');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const festivalConfig = resolveFestivalConfig(custom);

  useEffect(() => {
    const needsCountdownAutoHide = Boolean(launchCountdown.enabled && launchCountdown.autoHide);
    const needsSeasonalTick = Boolean(
      festivalConfig.enabled && festivalConfig.scheduleMode === 'scheduled'
    );
    if (!needsCountdownAutoHide && !needsSeasonalTick) return;
    const intervalMs = needsCountdownAutoHide ? 1000 : 30_000;
    const timer = window.setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [
    launchCountdown.enabled,
    launchCountdown.autoHide,
    launchCountdown.targetIso,
    festivalConfig.enabled,
    festivalConfig.scheduleMode,
    festivalConfig.activeStartIso,
    festivalConfig.activeEndIso,
  ]);

  const countdownBreakdown = getCountdownBreakdown(launchCountdown.targetIso, nowMs);
  const showLaunchCountdown =
    launchCountdown.enabled && !(launchCountdown.autoHide && countdownBreakdown.isExpired);

  const activeScenario = scenarios.find((s) => s.id === activeScenarioId) || scenarios[0];
  const availableDimensions: RealmFilter[] = Array.from(
    new Set(['All', ...configuredWarps.map((w) => w.dimension)])
  ) as RealmFilter[];
  const filteredWarps =
    realmFilter === 'All'
      ? configuredWarps
      : configuredWarps.filter((warp) => warp.dimension.toLowerCase() === realmFilter.toLowerCase());

  const heroTitleText = resolveBrandTokens(
    custom.heroTitle || 'TAMIL ULAGAM',
    config.channelName
  ).toUpperCase();
  const titleWords = heroTitleText.split(/\s+/).filter(Boolean);
  const explicitLeft = custom.heroLeftText?.trim()
    ? resolveBrandTokens(custom.heroLeftText.trim(), config.channelName).toUpperCase()
    : '';
  const explicitRight = custom.heroRightText?.trim()
    ? resolveBrandTokens(custom.heroRightText.trim(), config.channelName).toUpperCase()
    : '';

  const hasExplicitSplit = Boolean(explicitLeft || explicitRight);
  const leftHeadline = hasExplicitSplit ? explicitLeft : titleWords[0] || heroTitleText;
  const rightHeadline = hasExplicitSplit
    ? explicitRight
    : titleWords.length > 1
    ? titleWords.slice(1).join(' ')
    : '';
  const heroEyebrowText = custom.heroEyebrow?.trim()
    ? resolveBrandTokens(custom.heroEyebrow.trim(), config.channelName)
    : '';
  const watermarkText = resolveBrandTokens(
    custom.heroWatermarkText?.trim() || config.channelName,
    config.channelName
  ).toUpperCase();
  const secondaryWarp = configuredWarps[1] || configuredWarps[0];
  const festivalSchedule = getSeasonalScheduleStatus(festivalConfig, nowMs);
  const heroSeasonBadgeText =
    festivalSchedule.isActive && festivalConfig.showHeroSeasonalBadge && festivalConfig.seasonBadge.trim()
      ? resolveBrandTokens(festivalConfig.seasonBadge.trim(), config.channelName)
      : '';

  const showHeroDock = custom.showHeroDock !== false;
  const showRealmsSection = custom.showRealmsSection !== false;
  const showShieldBanner = custom.showShieldBanner !== false;
  const dockTagline =
    custom.heroDockTagline?.trim() ||
    'Friendly Tamil survival built for crossplay adventure.';
  const realmsTitle = custom.realmsSectionTitle?.trim() || 'EXPLORE THE REALMS';
  const shieldTitle = custom.shieldBannerTitle?.trim() || 'FAIR & PROTECTED';
  const shieldPillars = Array.isArray(custom.shieldBannerPillars)
    ? custom.shieldBannerPillars
    : ['Land Claims', 'CoreProtect', 'Active Staff'];
  const promoTitle = custom.promoBannerTitle?.trim() || `${smp.seasonName} — READY`;
  const promoBody =
    custom.promoBannerBody?.trim() ||
    'Explore the Season 1 leaderboard, meet the moderators, or review the fair-play rules before diving into survival.';

  return (
    <div className="pb-14 sm:pb-20">
      {/* FULL-BLEED THEMEABLE HERO BAND */}
      <section className="relative site-hero-band text-white overflow-hidden">
        {/* Soft continuous breathing aura behind hero */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 hero-glow-breathe"
          style={{
            background:
              'radial-gradient(circle at 50% 42%, color-mix(in srgb, var(--hero-start, #86efac) 48%, transparent), transparent 65%)',
          }}
        />

        {/* Giant faint ghost watermark behind */}
        {watermarkText && (
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-16 sm:bottom-20 flex justify-center pointer-events-none select-none overflow-hidden"
          >
            <span className="font-poster font-extrabold uppercase text-[clamp(5.5rem,18vw,17rem)] leading-none tracking-tight text-white/[0.045] whitespace-nowrap">
              {watermarkText}
            </span>
          </div>
        )}

        <div className="site-container relative z-10 pt-2 sm:pt-4 pb-16 sm:pb-20">
          {/* Enlarged borderless Countdown Timer at top */}
          {showLaunchCountdown && (
            <div className="flex justify-center">
              <LaunchCountdown config={launchCountdown} variant="poster_back" tone="light" centered />
            </div>
          )}

          {heroSeasonBadgeText && (
            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
              className="mt-2.5 text-center text-[10px] sm:text-xs font-extrabold uppercase tracking-[0.24em] text-amber-300"
            >
              {heroSeasonBadgeText}
            </motion.p>
          )}

          {/* Layered Giant Editable Headline + Borderless Grounded Logo */}
          {custom.showMascot ? (
            <div className="relative mt-5 sm:mt-7 flex flex-col items-center justify-center min-h-[260px] sm:min-h-[330px] lg:min-h-[370px]">
              {/* Back layer: Eyebrow + Huge White Split/Centered Display Text */}
              <div className="absolute inset-x-0 top-0 z-10 flex flex-col items-center justify-center pointer-events-none select-none">
                {heroEyebrowText && (
                  <motion.p
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                    className="mb-1 sm:mb-1.5 text-center text-[11px] sm:text-xs font-extrabold uppercase tracking-[0.26em] site-on-dark-accent"
                  >
                    {heroEyebrowText}
                  </motion.p>
                )}
                <div className="w-full flex items-center justify-center gap-3 sm:gap-8 lg:gap-14 text-center px-2">
                  {leftHeadline && (
                    <motion.span
                      initial={{ opacity: 0, x: -24 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                      className="font-poster font-extrabold uppercase text-white leading-[0.82] tracking-tight text-[clamp(3.1rem,10.5vw,10rem)]"
                    >
                      {leftHeadline}
                    </motion.span>
                  )}
                  {rightHeadline && (
                    <motion.span
                      initial={{ opacity: 0, x: 24 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                      className="font-poster font-extrabold uppercase text-white leading-[0.82] tracking-tight text-[clamp(3.1rem,10.5vw,10rem)]"
                    >
                      {rightHeadline}
                    </motion.span>
                  )}
                </div>
              </div>

              {/* Front layer: Borderless Grounded Logo overlapping the headline with gentle live float */}
              <motion.div
                initial={{ opacity: 0, y: 18, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.45 }}
                className="relative z-20 flex flex-col items-center justify-end pt-14 sm:pt-16"
              >
                <BrandLogo
                  logoUrl={custom.mascotUrl || custom.logoUrl}
                  alt={`${config.channelName} Logo`}
                  floating
                  className="h-[245px] sm:h-[325px] md:h-[365px] lg:h-[405px] w-auto object-contain object-bottom -mb-14 sm:-mb-20 drop-shadow-[0_24px_34px_rgba(0,0,0,0.45)] select-none"
                />
              </motion.div>
            </div>
          ) : (
            <div className="mt-6 sm:mt-8 flex flex-col items-center justify-center text-center min-h-[150px] sm:min-h-[200px] px-2">
              {heroEyebrowText && (
                <motion.p
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                  className="mb-1.5 sm:mb-2 text-center text-[11px] sm:text-xs font-extrabold uppercase tracking-[0.26em] site-on-dark-accent"
                >
                  {heroEyebrowText}
                </motion.p>
              )}
              <div className="w-full flex flex-wrap items-center justify-center gap-x-4 gap-y-1 sm:gap-x-7 text-center">
                {leftHeadline && (
                  <motion.span
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.45 }}
                    className="font-poster font-extrabold uppercase text-white leading-[0.88] tracking-tight text-[clamp(3.2rem,10.5vw,9.5rem)]"
                  >
                    {leftHeadline}
                  </motion.span>
                )}
                {rightHeadline && (
                  <motion.span
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.45, delay: 0.08 }}
                    className="font-poster font-extrabold uppercase text-white leading-[0.88] tracking-tight text-[clamp(3.2rem,10.5vw,9.5rem)]"
                  >
                    {rightHeadline}
                  </motion.span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Organic Curved Notch transitioning smoothly to Page Background */}
        <div className="relative h-12 sm:h-16 w-full site-hero-band">
          <div className="absolute inset-x-0 bottom-0 h-full site-page-bg rounded-t-[44px] sm:rounded-t-[64px] max-w-[92%] sm:max-w-[540px] mx-auto" />
          <div className="absolute inset-x-0 bottom-0 h-3 site-page-bg" />
        </div>
      </section>

      {/* CENTERED HERO CTA & TAGLINE */}
      {showHeroDock && (
        <section className="site-container relative z-20 mt-4 sm:mt-6">
          <div className="max-w-2xl mx-auto text-center flex flex-col items-center space-y-4 px-2">
            <div className="mt-4 sm:mt-6 flex flex-wrap justify-center gap-3">
              <motion.button
                type="button"
                whileHover={{ y: -2, scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => onNavigate('smp')}
                className="relative overflow-hidden admin-sheen cursor-pointer inline-flex items-center gap-2 px-7 py-3 rounded-full site-deep-btn text-xs sm:text-sm font-extrabold uppercase tracking-wider site-shadow-card transition-all"
              >
                {custom.heroPrimaryCta || 'Explore SMP Hub'}
              </motion.button>
              <motion.button
                type="button"
                whileHover={{ y: -2, scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => onNavigate('leaderboard')}
                className="cursor-pointer inline-flex items-center gap-2 px-6 py-3 rounded-full bg-white site-ink-text border site-ink-soft-border text-xs sm:text-sm font-extrabold uppercase tracking-wider site-shadow-card hover:site-surface-bg transition-colors"
              >
                {custom.heroSecondaryCta || 'View Leaderboard'}
              </motion.button>
            </div>
            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.42, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
              className="font-body font-bold text-lg sm:text-2xl site-ink-text max-w-lg leading-snug"
            >
              {resolveBrandTokens(dockTagline, config.channelName)}
            </motion.p>
          </div>
        </section>
      )}

      {/* LIVE SERVER STATUS FROM GET /api/live (10s poll, Offline >30s, 2-1-3 top 3) */}
      <LiveServerStatusStrip
        onOpenLeaderboard={() => onNavigate('leaderboard')}
        onOpenStore={() => onNavigate('store')}
      />

      {/* THE LINEUP -> EXPLORE THE REALMS */}
      {showRealmsSection && (
        <section className="site-container mt-14 sm:mt-20 space-y-6">
          <div className="text-center space-y-4">
            <motion.h2
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
              className="font-poster text-4xl sm:text-5xl font-extrabold uppercase tracking-wide site-ink-text"
            >
              {resolveBrandTokens(realmsTitle, config.channelName)}
            </motion.h2>

            {availableDimensions.length > 1 && (
              <div className="flex flex-wrap justify-center items-center gap-2">
                {availableDimensions.map((tab) => {
                  const active = realmFilter === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setRealmFilter(tab)}
                      className={`cursor-pointer px-4 py-1.5 rounded-full text-xs font-extrabold uppercase tracking-wider transition-colors ${
                        active
                          ? 'site-header-bg text-white'
                          : 'bg-transparent border site-ink-soft-border site-ink-text hover:bg-white'
                      }`}
                    >
                      {tab === 'All' ? 'ALL REALMS' : tab.toUpperCase()}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {filteredWarps.length === 0 ? (
            <div className="bg-white rounded-3xl p-8 sm:p-10 site-shadow-card text-center space-y-3 max-w-2xl mx-auto">
              <MapPin className="w-8 h-8 mx-auto site-accent-text" />
              <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase site-ink-text">
                REALMS &amp; WARPS COMING SOON
              </h3>
              <p className="text-sm site-ink-muted leading-relaxed">
                Featured server locations are managed from the Admin Panel. Check the SMP Hub for
                connection details, survival commands, and portal tools.
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('smp')}
                  className="cursor-pointer inline-flex items-center gap-2 px-6 py-2.5 rounded-full site-deep-btn text-xs font-extrabold uppercase tracking-wider transition-all"
                >
                  Open SMP Hub <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {filteredWarps.map((warp, idx) => (
                <motion.button
                  key={warp.id}
                  type="button"
                  initial={{ opacity: 0, y: 18 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.12 }}
                  transition={{ duration: 0.36, delay: Math.min(idx * 0.06, 0.24) }}
                  whileHover={{ y: -4 }}
                  onClick={() => onNavigate('smp')}
                  className="cursor-pointer text-left bg-white rounded-2xl p-3 site-shadow-card transition-shadow hover:shadow-xl group flex flex-col"
                >
                  <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden site-surface-bg flex items-center justify-center">
                    {warp.imageUrl ? (
                      <img
                        src={warp.imageUrl}
                        alt={`${warp.name} — ${config.channelName}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition duration-300 group-hover:scale-[1.04]"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    ) : (
                      <MapPin className="w-9 h-9 site-accent-text opacity-60" />
                    )}
                    <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-400 text-[#1F1604] font-mono text-[11px] font-extrabold shadow-sm">
                      <MapPin className="w-3 h-3" />
                      {warp.command}
                    </span>
                  </div>

                  <div className="px-2 pt-4 pb-2 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="font-poster text-2xl font-extrabold uppercase site-ink-text">
                        {warp.name}
                      </h3>
                      <span className="text-[11px] font-bold uppercase tracking-wider site-accent-text shrink-0">
                        {warp.dimension}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm site-ink-muted mt-1.5 leading-relaxed">
                      {warp.summary}
                    </p>
                  </div>
                </motion.button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* FAIR & PROTECTED BANNER */}
      {showShieldBanner && (
        <section className="site-container mt-14 sm:mt-18">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.45 }}
            className="site-banner-bg text-white rounded-3xl p-5 sm:p-8 lg:p-10 shadow-[0_18px_40px_rgba(0,0,0,0.18)] grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-center"
          >
            <div className="lg:col-span-5">
              <div className="aspect-[16/10] w-full rounded-2xl overflow-hidden site-header-bg shadow-inner flex items-center justify-center">
                {secondaryWarp?.imageUrl ? (
                  <img
                    src={secondaryWarp.imageUrl}
                    alt={secondaryWarp.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 site-on-dark-muted p-6 text-center">
                    <ShieldCheck className="w-12 h-12 site-on-dark-accent" />
                    <p className="font-poster text-2xl font-extrabold uppercase tracking-wide text-white">
                      {config.channelName} Shield
                    </p>
                    <p className="text-xs site-on-dark-muted">
                      Rollbacks, claims &amp; active staff monitoring
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 space-y-5">
              <div>
                <motion.h2
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                  className="font-poster text-4xl sm:text-5xl font-extrabold uppercase leading-none text-white"
                >
                  {resolveBrandTokens(shieldTitle, config.channelName)}
                </motion.h2>
                <motion.p
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.15 }}
                  transition={{ duration: 0.42, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
                  className="text-sm sm:text-base site-on-dark-text opacity-90 mt-3 leading-relaxed max-w-xl"
                >
                  {resolveBrandTokens(custom.chatDemoDescription, config.channelName)}
                </motion.p>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-1 max-w-md">
                {shieldPillars.slice(0, 3).map((label, idx) => (
                  <div key={`${label}-${idx}`} className="text-center space-y-1.5">
                    {idx === 0 ? (
                      <Shield className="w-7 h-7 mx-auto site-on-dark-accent" />
                    ) : idx === 1 ? (
                      <ShieldCheck className="w-7 h-7 mx-auto site-on-dark-accent" />
                    ) : (
                      <Users className="w-7 h-7 mx-auto site-on-dark-accent" />
                    )}
                    <p className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider site-on-dark-text leading-tight">
                      {label}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        </section>
      )}

      {/* SOFT TINTED SUPPORT & COMMUNITY STRIP */}
      {custom.showChatDemoSection && activeScenario && (
        <section className="site-container mt-8 sm:mt-10">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.42 }}
            className="site-surface-bg rounded-3xl p-5 sm:p-8 site-shadow-card grid grid-cols-1 lg:grid-cols-12 gap-6 items-center"
          >
            <div className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {scenarios.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => setActiveScenarioId(sc.id)}
                    className={`cursor-pointer py-1.5 px-3.5 rounded-full text-xs font-bold transition-all whitespace-nowrap ${
                      activeScenario.id === sc.id
                        ? 'site-header-bg text-white scale-[1.03]'
                        : 'bg-white/80 site-ink-text hover:bg-white'
                    }`}
                  >
                    {sc.tab}
                  </button>
                ))}
              </div>

              <motion.div
                key={activeScenario.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22 }}
                className="bg-white rounded-2xl p-4 sm:p-5 space-y-2.5 text-sm shadow-[0_6px_18px_rgba(0,0,0,0.06)]"
              >
                <div>
                  <span className="font-bold site-accent-text">{activeScenario.viewer}:</span>{' '}
                  <span className="site-ink-text">{activeScenario.message}</span>
                </div>
                <div className="pt-2 border-t site-ink-soft-border flex items-center gap-2 site-accent-text font-bold text-xs sm:text-sm">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Staff Action: {activeScenario.modAction}</span>
                </div>
                <div className="site-page-bg rounded-xl px-3.5 py-2 site-ink-text flex items-center gap-2 text-xs sm:text-sm">
                  <MessageSquare className="w-4 h-4 shrink-0 site-accent-text" />
                  <span>{activeScenario.reply}</span>
                </div>
              </motion.div>
            </div>

            <div className="lg:col-span-5 text-center lg:text-left space-y-3">
              <motion.h2
                initial={{ opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                className="font-poster text-3xl sm:text-4xl font-extrabold uppercase leading-none site-ink-text"
              >
                {resolveBrandTokens(promoTitle, config.channelName)}
              </motion.h2>
              <motion.p
                initial={{ opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.42, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
                className="text-xs sm:text-sm site-ink-muted leading-relaxed"
              >
                {resolveBrandTokens(promoBody, config.channelName)}
              </motion.p>
              <div className="flex flex-wrap justify-center lg:justify-start gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('team')}
                  className="cursor-pointer inline-flex items-center gap-2 px-6 py-2.5 rounded-full site-deep-btn text-xs font-extrabold uppercase tracking-wider transition-all"
                >
                  Meet the Team <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('requirements')}
                  className="cursor-pointer inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white site-ink-text border site-ink-soft-border text-xs font-extrabold uppercase tracking-wider hover:site-surface-bg transition-colors"
                >
                  Server Rules
                </button>
              </div>
            </div>
          </motion.div>
        </section>
      )}
    </div>
  );
};
