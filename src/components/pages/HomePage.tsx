import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Check,
  Copy,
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
import { resolveBrandTokens, type PublicPage } from '../SiteLayout';
import { LaunchCountdown } from '../LaunchCountdown';

interface HomePageProps {
  config: RecruitmentConfig;
  onNavigate: (page: PublicPage, programId?: string) => void;
}

type RealmFilter = 'All' | 'Overworld' | 'Nether' | 'The End';

export const HomePage: React.FC<HomePageProps> = ({ config, onNavigate }) => {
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
  const [mascotFailed, setMascotFailed] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    setMascotFailed(false);
  }, [custom.mascotUrl]);

  const activeScenario = scenarios.find((s) => s.id === activeScenarioId) || scenarios[0];
  const availableDimensions: RealmFilter[] = Array.from(
    new Set(['All', ...configuredWarps.map((w) => w.dimension)])
  ) as RealmFilter[];
  const filteredWarps =
    realmFilter === 'All'
      ? configuredWarps
      : configuredWarps.filter((warp) => warp.dimension.toLowerCase() === realmFilter.toLowerCase());

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const heroTitleText = resolveBrandTokens(
    custom.heroTitle || 'TAMIL ULAGAM',
    config.channelName
  ).toUpperCase();
  const titleWords = heroTitleText.split(/\s+/).filter(Boolean);
  const leftHeadline = titleWords[0] || 'TAMIL';
  const rightHeadline =
    titleWords[0] === 'TAMIL' && titleWords[1] === 'ULAGAM'
      ? 'ULAGAM'
      : titleWords.slice(1).join(' ') || 'ULAGAM';
  const featureWarp = configuredWarps[0];
  const secondaryWarp = configuredWarps[1] || configuredWarps[0];

  const showHeroDock = custom.showHeroDock !== false;
  const showRealmsSection = custom.showRealmsSection !== false;
  const showShieldBanner = custom.showShieldBanner !== false;
  const leftCallout = custom.heroCalloutLeft?.trim() || 'Java & Bedrock Crossplay';
  const rightCallout =
    custom.heroCalloutRight?.trim() || `${smp.seasonName} · ${smp.version}`;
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
        {/* Giant faint ghost watermark behind */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-16 sm:bottom-20 flex justify-center pointer-events-none select-none overflow-hidden"
        >
          <span className="font-poster font-extrabold uppercase text-[clamp(5.5rem,18vw,17rem)] leading-none tracking-tight text-white/[0.04] whitespace-nowrap">
            {config.channelName.toUpperCase()}
          </span>
        </div>

        <div className="site-container relative z-10 pt-2 sm:pt-4 pb-16 sm:pb-20">
          {/* Enlarged borderless Countdown Timer at top */}
          <div className="flex justify-center">
            <LaunchCountdown config={launchCountdown} variant="poster_back" tone="light" centered />
          </div>

          {/* Layered Giant Split Headline + Borderless Grounded Logo + Pointer Callouts */}
          <div className="relative mt-4 sm:mt-6 flex flex-col items-center justify-center min-h-[250px] sm:min-h-[320px] lg:min-h-[360px]">
            {/* Back layer: Huge White Split Display Text */}
            <div className="absolute inset-x-0 top-1 sm:top-4 z-10 flex items-center justify-center pointer-events-none select-none">
              <div className="w-full flex items-center justify-center gap-3 sm:gap-8 lg:gap-14 text-center">
                <span className="font-poster font-extrabold uppercase text-white leading-[0.82] tracking-tight text-[clamp(3.3rem,11vw,10.5rem)]">
                  {leftHeadline}
                </span>
                <span className="font-poster font-extrabold uppercase text-white leading-[0.82] tracking-tight text-[clamp(3.3rem,11vw,10.5rem)]">
                  {rightHeadline}
                </span>
              </div>
            </div>

            {/* Left editorial pointer callout */}
            <div className="hidden lg:flex items-center gap-3 absolute left-6 xl:left-16 top-[56%] z-30 pointer-events-none">
              <span className="text-xs font-medium tracking-wide text-emerald-50/90 whitespace-nowrap">
                {leftCallout}
              </span>
              <span className="w-16 xl:w-24 h-px bg-white/60" />
              <span className="w-3.5 h-3.5 rounded-full border-2 border-white flex items-center justify-center">
                <span className="w-1.5 h-1.5 rounded-full bg-green-300" />
              </span>
            </div>

            {/* Right editorial pointer callout */}
            <div className="hidden lg:flex items-center gap-3 absolute right-6 xl:right-16 top-[60%] z-30 pointer-events-none">
              <span className="w-3.5 h-3.5 rounded-full border-2 border-white flex items-center justify-center">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-300" />
              </span>
              <span className="w-16 xl:w-24 h-px bg-white/60" />
              <span className="text-xs font-medium tracking-wide text-emerald-50/90 whitespace-nowrap">
                {rightCallout}
              </span>
            </div>

            {/* Front layer: Borderless Grounded Logo overlapping the headline */}
            {custom.showMascot && (
              <motion.div
                initial={{ opacity: 0, y: 18, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.45 }}
                className="relative z-20 flex flex-col items-center justify-end pt-10 sm:pt-12"
              >
                {!mascotFailed && custom.mascotUrl ? (
                  <img
                    src={custom.mascotUrl}
                    alt={`${config.channelName} Logo`}
                    referrerPolicy="no-referrer"
                    onError={() => setMascotFailed(true)}
                    className="h-[245px] sm:h-[325px] md:h-[365px] lg:h-[405px] w-auto object-contain object-bottom -mb-14 sm:-mb-20 drop-shadow-[0_24px_34px_rgba(0,0,0,0.45)] select-none"
                  />
                ) : (
                  <div className="h-56 w-56 rounded-3xl site-accent-bg flex items-center justify-center text-white font-poster text-3xl uppercase">
                    {config.channelName}
                  </div>
                )}
              </motion.div>
            )}
          </div>
        </div>

        {/* Bottom Organic Curved Notch transitioning smoothly to Page Background */}
        <div className="relative h-12 sm:h-16 w-full site-hero-band">
          <div className="absolute inset-x-0 bottom-0 h-full site-page-bg rounded-t-[44px] sm:rounded-t-[64px] max-w-[92%] sm:max-w-[540px] mx-auto" />
          <div className="absolute inset-x-0 bottom-0 h-3 site-page-bg" />
        </div>
      </section>

      {/* FLOATING 3-PART HERO DOCK (Left Card · Center Arch CTA · Right Stat Card) */}
      {showHeroDock && (
      <section className="site-container relative z-20 -mt-14 sm:-mt-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Floating White Quick-Join Card */}
          <div className="lg:col-span-3 flex justify-center lg:justify-start">
            <button
              type="button"
              onClick={() => handleCopy('java', smp.javaIp)}
              className="cursor-pointer w-full max-w-[260px] bg-white rounded-2xl p-3 shadow-[0_14px_34px_rgba(5,46,22,0.12)] hover:-translate-y-0.5 transition-transform text-left space-y-2.5"
            >
              <div className="aspect-[16/10] w-full rounded-xl overflow-hidden bg-[#DCFCE7] flex items-center justify-center">
                {featureWarp?.imageUrl ? (
                  <img
                    src={featureWarp.imageUrl}
                    alt={featureWarp.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1 text-[#0B3B24]">
                    <ShieldCheck className="w-7 h-7 text-green-700" />
                    <span className="font-poster text-lg font-extrabold uppercase tracking-wider">
                      {smp.seasonName}
                    </span>
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 px-1 pb-0.5">
                <div className="min-w-0">
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#0B3B24] underline underline-offset-4">
                    {copiedKey === 'java' ? 'IP COPIED!' : 'COPY JAVA IP'}
                  </p>
                  <p className="font-mono text-xs text-[#052E16]/75 truncate mt-0.5">
                    {smp.javaIp}
                  </p>
                </div>
                {copiedKey === 'java' ? (
                  <Check className="w-4 h-4 text-green-600 shrink-0" />
                ) : (
                  <Copy className="w-4 h-4 text-[#0B3B24]/60 shrink-0" />
                )}
              </div>
            </button>
          </div>

          {/* Center Arch Primary CTA + Tagline */}
          <div className="lg:col-span-6 text-center flex flex-col items-center pt-1 sm:pt-3 space-y-3.5 px-2">
            <div className="flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('smp')}
                className="cursor-pointer inline-flex items-center gap-2 px-7 py-3 rounded-full site-header-bg text-white text-xs sm:text-sm font-extrabold uppercase tracking-wider shadow-[0_8px_22px_rgba(5,46,22,0.22)] hover:opacity-90 transition-opacity"
              >
                {custom.heroPrimaryCta || 'Explore SMP Hub'}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('leaderboard')}
                className="cursor-pointer inline-flex items-center gap-2 px-6 py-3 rounded-full bg-white site-ink-text border border-[#0B3B24]/20 text-xs sm:text-sm font-extrabold uppercase tracking-wider shadow-[0_6px_16px_rgba(5,46,22,0.08)] hover:site-surface-bg transition-colors"
              >
                {custom.heroSecondaryCta || 'Leaderboard'}
              </button>
            </div>
            <p className="font-body font-bold text-lg sm:text-2xl site-ink-text max-w-md leading-snug">
              {resolveBrandTokens(dockTagline, config.channelName)}
            </p>
          </div>

          {/* Right Floating Dark Info Card */}
          <div className="lg:col-span-3 flex justify-center lg:justify-end">
            <button
              type="button"
              onClick={() => handleCopy('bedrock', `${smp.bedrockIp}:${smp.bedrockPort}`)}
              className="cursor-pointer w-full max-w-[260px] bg-[#0B2217] text-white rounded-2xl p-5 shadow-[0_14px_34px_rgba(5,46,22,0.2)] hover:-translate-y-0.5 transition-transform text-center space-y-2"
            >
              <p className="font-poster text-4xl font-extrabold uppercase leading-none text-white tracking-wide">
                {smp.version.replace(/[^0-9.]/g, '') || '1.21.4'}
              </p>
              <p className="text-xs font-medium text-emerald-100/80">
                {copiedKey === 'bedrock' ? 'Bedrock IP copied!' : 'Java · Bedrock Ready'}
              </p>
              <p className="font-mono text-[11px] text-green-300 pt-1">
                PE :{smp.bedrockPort}
              </p>
              {configuredWarps.length > 0 && (
                <div className="flex justify-center -space-x-2 pt-1.5">
                  {configuredWarps.slice(0, 4).map((warp) => (
                    <img
                      key={warp.id}
                      src={warp.imageUrl}
                      alt=""
                      aria-hidden="true"
                      className="w-8 h-8 rounded-full object-cover ring-2 ring-[#0B2217] bg-green-900"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  ))}
                </div>
              )}
            </button>
          </div>
        </div>
      </section>
      )}

      {/* THE LINEUP -> EXPLORE THE REALMS */}
      {showRealmsSection && (
      <section className="site-container mt-14 sm:mt-20 space-y-6">
        <div className="text-center space-y-4">
          <h2 className="font-poster text-4xl sm:text-5xl font-extrabold uppercase tracking-wide site-ink-text">
            {resolveBrandTokens(realmsTitle, config.channelName)}
          </h2>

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
                        ? 'bg-[#0B3B24] text-white'
                        : 'bg-transparent border border-[#0B3B24]/25 text-[#052E16] hover:bg-white'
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
          <div className="bg-white rounded-3xl p-8 sm:p-10 shadow-[0_12px_30px_rgba(5,46,22,0.08)] text-center space-y-3 max-w-2xl mx-auto">
            <MapPin className="w-8 h-8 mx-auto text-green-700" />
            <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase text-[#052E16]">
              REALMS &amp; WARPS COMING SOON
            </h3>
            <p className="text-sm text-[#052E16]/75 leading-relaxed">
              Featured server locations are managed from the Admin Panel. Check the SMP Hub for
              connection details, survival commands, and portal tools.
            </p>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => onNavigate('smp')}
                className="cursor-pointer inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#0B3B24] text-white text-xs font-extrabold uppercase tracking-wider hover:bg-[#14532D] transition-colors"
              >
                Open SMP Hub <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {filteredWarps.map((warp) => (
              <button
                key={warp.id}
                type="button"
                onClick={() => onNavigate('smp')}
                className="cursor-pointer text-left bg-white rounded-2xl p-3 shadow-[0_12px_30px_rgba(5,46,22,0.08)] hover:-translate-y-1 transition-transform group flex flex-col"
              >
                <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-[#DCFCE7] flex items-center justify-center">
                  {warp.imageUrl ? (
                    <img
                      src={warp.imageUrl}
                      alt={`${warp.name} — Tamil Ulagam SMP`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition duration-300 group-hover:scale-[1.04]"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  ) : (
                    <MapPin className="w-9 h-9 text-green-700/60" />
                  )}
                  <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-400 text-[#1F1604] font-mono text-[11px] font-extrabold shadow-sm">
                    <MapPin className="w-3 h-3" />
                    {warp.command}
                  </span>
                </div>

                <div className="px-2 pt-4 pb-2 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-poster text-2xl font-extrabold uppercase text-[#052E16]">
                      {warp.name}
                    </h3>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-green-700 shrink-0">
                      {warp.dimension}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-[#052E16]/70 mt-1.5 leading-relaxed">
                    {warp.summary}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
      )}

      {/* FAIR & PROTECTED BANNER */}
      {showShieldBanner && (
      <section className="site-container mt-14 sm:mt-18">
        <div className="site-banner-bg text-white rounded-3xl p-5 sm:p-8 lg:p-10 shadow-[0_18px_40px_rgba(5,46,22,0.18)] grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-center">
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
                <div className="flex flex-col items-center gap-2 text-emerald-200 p-6 text-center">
                  <ShieldCheck className="w-12 h-12 text-green-300" />
                  <p className="font-poster text-2xl font-extrabold uppercase tracking-wide text-white">
                    {config.channelName} Shield
                  </p>
                  <p className="text-xs text-emerald-100/75">
                    Rollbacks, claims &amp; active staff monitoring
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-5">
            <div>
              <h2 className="font-poster text-4xl sm:text-5xl font-extrabold uppercase leading-none text-white">
                {resolveBrandTokens(shieldTitle, config.channelName)}
              </h2>
              <p className="text-sm sm:text-base text-emerald-50/85 mt-3 leading-relaxed max-w-xl">
                {resolveBrandTokens(custom.chatDemoDescription, config.channelName)}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-4 pt-1 max-w-md">
              {shieldPillars.slice(0, 3).map((label, idx) => (
                <div key={`${label}-${idx}`} className="text-center space-y-1.5">
                  {idx === 0 ? (
                    <Shield className="w-7 h-7 mx-auto text-green-300" />
                  ) : idx === 1 ? (
                    <ShieldCheck className="w-7 h-7 mx-auto text-green-300" />
                  ) : (
                    <Users className="w-7 h-7 mx-auto text-green-300" />
                  )}
                  <p className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-emerald-50/90 leading-tight">
                    {label}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
      )}

      {/* SOFT TINTED SUPPORT & COMMUNITY STRIP */}
      {custom.showChatDemoSection && activeScenario && (
        <section className="site-container mt-8 sm:mt-10">
          <div className="site-surface-bg rounded-3xl p-5 sm:p-8 shadow-[0_10px_26px_rgba(5,46,22,0.08)] grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {scenarios.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => setActiveScenarioId(sc.id)}
                    className={`cursor-pointer py-1.5 px-3.5 rounded-full text-xs font-bold transition-colors whitespace-nowrap ${
                      activeScenario.id === sc.id
                        ? 'bg-[#0B3B24] text-white'
                        : 'bg-white/75 text-[#052E16] hover:bg-white'
                    }`}
                  >
                    {sc.tab}
                  </button>
                ))}
              </div>

              <div className="bg-white rounded-2xl p-4 sm:p-5 space-y-2.5 text-sm shadow-[0_6px_18px_rgba(5,46,22,0.06)]">
                <div>
                  <span className="font-bold text-green-800">{activeScenario.viewer}:</span>{' '}
                  <span className="text-[#052E16]">{activeScenario.message}</span>
                </div>
                <div className="pt-2 border-t border-[#052E16]/10 flex items-center gap-2 text-green-800 font-bold text-xs sm:text-sm">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Staff Action: {activeScenario.modAction}</span>
                </div>
                <div className="bg-[#F0FDF4] rounded-xl px-3.5 py-2 text-[#052E16] flex items-center gap-2 text-xs sm:text-sm">
                  <MessageSquare className="w-4 h-4 shrink-0 text-green-700" />
                  <span>{activeScenario.reply}</span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 text-center lg:text-left space-y-3">
              <h2 className="font-poster text-3xl sm:text-4xl font-extrabold uppercase leading-none site-ink-text">
                {resolveBrandTokens(promoTitle, config.channelName)}
              </h2>
              <p className="text-xs sm:text-sm site-ink-text opacity-80 leading-relaxed">
                {resolveBrandTokens(promoBody, config.channelName)}
              </p>
              <div className="flex flex-wrap justify-center lg:justify-start gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('team')}
                  className="cursor-pointer inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#0B3B24] text-white text-xs font-extrabold uppercase tracking-wider hover:bg-[#14532D] transition-colors"
                >
                  Meet the Team <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('requirements')}
                  className="cursor-pointer inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-[#0B3B24] text-xs font-extrabold uppercase tracking-wider hover:bg-green-50 transition-colors"
                >
                  Server Rules
                </button>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
