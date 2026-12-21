import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Menu, X, Sparkles, CloudRain, Snowflake, Settings, Power } from 'lucide-react';
import type { User } from 'firebase/auth';
import { DEFAULT_SMP_CONFIG, type RecruitmentConfig } from '../types';
import { BrandLogo } from './BrandLogo';
import { FestivalDecorations } from './FestivalDecorations';
import { WeatherAnimationOverlay } from './WeatherAnimationOverlay';
import { resolveFestivalConfig } from '../utils/festivalUtils';

export type PublicPage = 'home' | 'smp' | 'leaderboard' | 'team' | 'about' | 'requirements';

interface SiteLayoutProps {
  activePage: PublicPage;
  config: RecruitmentConfig;
  user: User | null;
  isAdmin?: boolean;
  onNavigate: (page: PublicPage, programId?: string) => void;
  onOpenAdmin?: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onOpenLegal: (page: 'privacy' | 'terms') => void;
  children: React.ReactNode;
}

export function resolveBrandTokens(text: string, channelName: string): string {
  return text.replace(/\{CHANNEL\}/gi, channelName);
}

export const SiteLayout: React.FC<SiteLayoutProps> = ({
  activePage,
  config,
  user,
  isAdmin = false,
  onNavigate,
  onOpenAdmin,
  onSignIn,
  onSignOut,
  onOpenLegal,
  children,
}) => {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [copiedIp, setCopiedIp] = useState(false);

  const [seasonalEnabled, setSeasonalEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('tu_global_seasonal_enabled');
    return saved !== null ? saved === 'true' : true;
  });

  const [weatherEnabled, setWeatherEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('tu_global_weather_enabled');
    return saved !== null ? saved === 'true' : true;
  });

  const [fxMenuOpen, setFxMenuOpen] = useState(false);

  const toggleSeasonal = () => {
    const next = !seasonalEnabled;
    setSeasonalEnabled(next);
    localStorage.setItem('tu_global_seasonal_enabled', String(next));
  };

  const toggleWeather = () => {
    const next = !weatherEnabled;
    setWeatherEnabled(next);
    localStorage.setItem('tu_global_weather_enabled', String(next));
  };

  const custom = config.siteCustomization;
  const smp = { ...DEFAULT_SMP_CONFIG, ...(custom.smpConfig || {}) };

  const handleNav = (page: PublicPage) => {
    setMobileNavOpen(false);
    onNavigate(page);
  };

  const handleCopyFooterIp = async () => {
    try {
      await navigator.clipboard.writeText(smp.javaIp);
      setCopiedIp(true);
      window.setTimeout(() => setCopiedIp(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const navLinkClass = (page: PublicPage) =>
    `cursor-pointer uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 underline-offset-4 ${
      activePage === page
        ? 'site-on-dark-accent underline decoration-2'
        : 'site-on-dark-text opacity-85 hover:opacity-100 hover:text-white hover:underline'
    }`;

  const showSmpNav = custom.showSmpNav !== false;
  const showLeaderboardNav = custom.showLeaderboardNav !== false;
  const showTeamNav = custom.showTeamNav !== false;
  const showAboutNav = custom.showAboutNav !== false;
  const showRulesNav = custom.showRulesNav !== false;
  const showSignInButton = custom.showSignInButton !== false;
  const showHeaderCta = custom.showHeaderCta !== false;
  const showFooterExploreLinks = custom.showFooterExploreLinks !== false;
  const announcementActive = Boolean(custom.announcementEnabled && custom.announcementText?.trim());

  return (
    <div
      className={`min-h-screen flex flex-col site-ink-text overflow-x-hidden ${
        custom.showBackgroundGrid ? 'bg-poster-grid' : 'bg-poster-solid'
      }`}
    >
      {/* OPTIONAL SITE-WIDE ANNOUNCEMENT BAR */}
      {announcementActive && (
        <div className="site-accent-bg text-white text-xs font-bold py-2 px-4 text-center">
          <div className="site-container flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <span>{resolveBrandTokens(custom.announcementText || '', config.channelName)}</span>
            {custom.announcementLinkUrl && (
              <a
                href={custom.announcementLinkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2 font-extrabold uppercase tracking-wider hover:opacity-90 whitespace-nowrap"
              >
                {custom.announcementLinkLabel?.trim() || 'Learn More'}
              </a>
            )}
          </div>
        </div>
      )}

      {/* SEAMLESS THEMEABLE EDITORIAL NAVIGATION BAR */}
      <header className="sticky top-0 z-30 site-header-bg text-white">
        <div className="site-container py-3.5 sm:py-4 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Borderless Logo + Uppercase Wordmark */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              handleNav('home');
            }}
            className="group inline-flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <BrandLogo
              logoUrl={custom.logoUrl}
              alt={`${config.channelName} logo`}
              className="w-10 h-10 sm:w-12 sm:h-12 object-contain shrink-0 transition-transform duration-300 group-hover:scale-105 drop-shadow-[0_4px_10px_rgba(0,0,0,0.3)]"
            />
            <span className="font-poster text-xl sm:text-2xl font-extrabold uppercase tracking-wider text-white">
              {config.channelName}
            </span>
          </a>

          {/* Zone 2: Single-Line Uppercase Links */}
          <nav className="hidden lg:flex items-center gap-5 xl:gap-7 text-xs font-bold">
            <button type="button" onClick={() => handleNav('home')} className={navLinkClass('home')}>
              {custom.navHomeLabel || 'HOME'}
            </button>
            {showSmpNav && (
              <button type="button" onClick={() => handleNav('smp')} className={navLinkClass('smp')}>
                {custom.navSmpLabel || 'SMP HUB'}
              </button>
            )}
            {showLeaderboardNav && (
              <button
                type="button"
                onClick={() => handleNav('leaderboard')}
                className={navLinkClass('leaderboard')}
              >
                {custom.navLeaderboardLabel || 'LEADERBOARD'}
              </button>
            )}
            {showTeamNav && (
              <button type="button" onClick={() => handleNav('team')} className={navLinkClass('team')}>
                {custom.navTeamLabel || 'TEAM'}
              </button>
            )}
            {showAboutNav && (
              <button type="button" onClick={() => handleNav('about')} className={navLinkClass('about')}>
                {custom.navAboutLabel || 'ABOUT'}
              </button>
            )}
            {showRulesNav && (
              <button
                type="button"
                onClick={() => handleNav('requirements')}
                className={navLinkClass('requirements')}
              >
                {custom.navRequirementsLabel || 'RULES'}
              </button>
            )}
            {isAdmin && onOpenAdmin && (
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenAdmin();
                }}
                className="cursor-pointer uppercase tracking-wider text-amber-300 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                ADMIN PANEL
              </button>
            )}
            {showSignInButton &&
              (user ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    void onSignOut();
                  }}
                  className="cursor-pointer uppercase tracking-wider site-on-dark-text opacity-85 hover:opacity-100 hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  SIGN OUT
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    void onSignIn();
                  }}
                  className="cursor-pointer uppercase tracking-wider site-on-dark-text opacity-85 hover:opacity-100 hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
                >
                  SIGN IN
                </button>
              ))}
          </nav>

          {/* Zone 3: Crisp White Pill CTA + Mobile Toggle */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            {showHeaderCta && (
              <button
                type="button"
                onClick={() => handleNav('smp')}
                className="hidden sm:inline-flex relative overflow-hidden admin-sheen cursor-pointer items-center gap-2 px-5 py-2.5 rounded-full bg-white site-ink-text text-xs font-extrabold uppercase tracking-wider shadow-[0_6px_18px_rgba(0,0,0,0.2)] hover:-translate-y-0.5 hover:opacity-95 transition-all whitespace-nowrap shrink-0"
              >
                {custom.headerCtaLabel || 'JOIN SMP'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileNavOpen((o) => !o)}
              aria-label="Toggle Menu"
              className="lg:hidden cursor-pointer p-2 rounded-xl bg-white/10 hover:bg-white/15 text-white transition-colors"
            >
              {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <div className="lg:hidden site-footer-bg border-t border-white/10 py-4 site-on-dark-text admin-panel-enter">
            <div className="site-container flex flex-col gap-3 text-sm font-bold uppercase tracking-wider">
              <button type="button" onClick={() => handleNav('home')} className="text-left py-1.5 uppercase hover:opacity-80">
                {custom.navHomeLabel || 'HOME'}
              </button>
              {showSmpNav && (
                <button type="button" onClick={() => handleNav('smp')} className="text-left py-1.5 uppercase site-on-dark-accent">
                  {custom.navSmpLabel || 'SMP HUB'}
                </button>
              )}
              {showLeaderboardNav && (
                <button type="button" onClick={() => handleNav('leaderboard')} className="text-left py-1.5 uppercase hover:opacity-80">
                  {custom.navLeaderboardLabel || 'LEADERBOARD'}
                </button>
              )}
              {showTeamNav && (
                <button type="button" onClick={() => handleNav('team')} className="text-left py-1.5 uppercase hover:opacity-80">
                  {custom.navTeamLabel || 'TEAM'}
                </button>
              )}
              {showAboutNav && (
                <button type="button" onClick={() => handleNav('about')} className="text-left py-1.5 uppercase hover:opacity-80">
                  {custom.navAboutLabel || 'ABOUT'}
                </button>
              )}
              {showRulesNav && (
                <button
                  type="button"
                  onClick={() => handleNav('requirements')}
                  className="text-left py-1.5 uppercase hover:opacity-80"
                >
                  {custom.navRequirementsLabel || 'RULES'}
                </button>
              )}
              {isAdmin && onOpenAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onOpenAdmin();
                  }}
                  className="text-left py-1.5 uppercase text-amber-300"
                >
                  ADMIN PANEL
                </button>
              )}
              {showSignInButton &&
                (user ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileNavOpen(false);
                      void onSignOut();
                    }}
                    className="text-left py-1.5 uppercase hover:opacity-80"
                  >
                    SIGN OUT ({user.email})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileNavOpen(false);
                      void onSignIn();
                    }}
                    className="text-left py-1.5 uppercase hover:opacity-80"
                  >
                    SIGN IN WITH GOOGLE
                  </button>
                ))}
            </div>
          </div>
        )}
      </header>

      {/* FESTIVAL GARLANDS, BANNER & AMBIENT DECORATIONS + WEATHER FX */}
      {(() => {
        const resolvedFestival = resolveFestivalConfig(custom);
        const effectiveFestival = {
          ...resolvedFestival,
          enabled: seasonalEnabled && resolvedFestival.enabled,
        };
        const effectiveWeather =
          weatherEnabled && resolvedFestival.enabled && resolvedFestival.weatherMode !== 'clear';
        return (
          <>
            <FestivalDecorations config={effectiveFestival} />
            <WeatherAnimationOverlay
              mode={resolvedFestival.weatherMode}
              intensity={resolvedFestival.weatherIntensity}
              wind={resolvedFestival.weatherWind}
              opacity={resolvedFestival.weatherOpacity}
              enabled={effectiveWeather}
            />
          </>
        );
      })()}

      {/* FLOATING WEBSITE-WIDE ANIMATION & FX TOGGLE WIDGET */}
      <div className="fixed bottom-4 left-4 z-40">
        {fxMenuOpen && (
          <div className="mb-2 w-64 site-card-radius border-2 site-ink-border bg-white dark:bg-[#1B1317] p-3.5 shadow-2xl space-y-3 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-700 pb-2">
              <span className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 text-zinc-900 dark:text-zinc-100">
                <Settings className="w-3.5 h-3.5 site-accent-text" /> Website FX Controls
              </span>
              <button
                type="button"
                onClick={() => setFxMenuOpen(false)}
                className="text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold flex items-center gap-1.5 text-zinc-800 dark:text-zinc-200">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" /> Seasonal Theme FX
                </span>
                <button
                  type="button"
                  onClick={toggleSeasonal}
                  className={`px-2.5 py-1 rounded-full font-extrabold uppercase tracking-wider text-[10px] transition-colors ${
                    seasonalEnabled
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  {seasonalEnabled ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="flex items-center justify-between">
                <span className="font-bold flex items-center gap-1.5 text-zinc-800 dark:text-zinc-200">
                  <CloudRain className="w-3.5 h-3.5 text-blue-500" /> Weather Particles
                </span>
                <button
                  type="button"
                  onClick={toggleWeather}
                  className={`px-2.5 py-1 rounded-full font-extrabold uppercase tracking-wider text-[10px] transition-colors ${
                    weatherEnabled
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  {weatherEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            <p className="text-[10px] text-zinc-500 dark:text-zinc-400 pt-1 border-t border-zinc-100 dark:border-zinc-800">
              Applies instantly across all pages of the Tamil Ulagam portal.
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={() => setFxMenuOpen(!fxMenuOpen)}
          title="Toggle Website Animations & Weather FX"
          className="group flex items-center gap-2 bg-[#0B3B24] hover:bg-[#15803D] text-white px-3.5 py-2.5 rounded-full shadow-lg border-2 border-white/20 transition-all duration-300 hover:scale-105"
        >
          <Sparkles className="w-4 h-4 text-amber-300 animate-spin-slow" />
          <span className="text-xs font-extrabold uppercase tracking-wider hidden sm:inline">
            FX: {seasonalEnabled && weatherEnabled ? 'All ON' : seasonalEnabled || weatherEnabled ? 'Custom' : 'Paused'}
          </span>
        </button>
      </div>

      {/* ACTIVE PAGE CONTENT WITH ROUTE ENTER ANIMATION */}
      <main key={activePage} className="flex-1 page-view-enter">
        {children}
      </main>

      {/* GROUNDED DARK EDITORIAL FOOTER */}
      <footer className="site-footer-bg site-on-dark-text mt-auto">
        <div className="site-container pt-10 pb-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 pb-8 border-b border-white/10">
            <div className={`${showFooterExploreLinks ? 'md:col-span-7' : 'md:col-span-12'} space-y-4`}>
              <div className="flex items-center gap-3.5">
                <div className="w-14 h-14 sm:w-16 sm:h-16 shrink-0 flex items-center justify-center">
                  <BrandLogo
                    logoUrl={custom.logoUrl}
                    alt={`${config.channelName} emblem`}
                    floating
                    className="w-full h-full object-contain drop-shadow-[0_6px_14px_rgba(0,0,0,0.35)]"
                  />
                </div>
                <div>
                  <p className="font-poster text-2xl font-extrabold uppercase tracking-wider text-white leading-none">
                    {config.channelName}
                  </p>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] site-on-dark-accent mt-1">
                    {smp.seasonName} · Minecraft SMP
                  </p>
                </div>
              </div>
              <p className="text-xs sm:text-sm site-on-dark-muted leading-relaxed max-w-md">
                {resolveBrandTokens(custom.footerDescription, config.channelName)}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleCopyFooterIp}
                  className="inline-flex cursor-pointer items-center gap-2 px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-mono font-bold text-white transition-colors"
                >
                  {copiedIp ? (
                    <>
                      <Check className="w-3.5 h-3.5 site-on-dark-accent" />
                      <span>Copied {smp.javaIp}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 site-on-dark-accent" />
                      <span>{smp.javaIp}</span>
                      <span className="site-on-dark-muted opacity-75 tabular-nums">· PE :{smp.bedrockPort}</span>
                    </>
                  )}
                </button>
                {custom.footerContactEmail && (
                  <a
                    href={`mailto:${custom.footerContactEmail}`}
                    className="text-xs font-medium text-white/90 hover:text-white underline underline-offset-2"
                  >
                    {custom.footerContactEmail}
                  </a>
                )}
              </div>
            </div>

            {showFooterExploreLinks && (
              <div className="md:col-span-5 space-y-3">
                <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-white">Explore</p>
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs font-bold uppercase tracking-wider site-on-dark-muted">
                  <button type="button" onClick={() => handleNav('home')} className="cursor-pointer uppercase hover:text-white">
                    {custom.navHomeLabel || 'HOME'}
                  </button>
                  {showSmpNav && (
                    <button type="button" onClick={() => handleNav('smp')} className="cursor-pointer uppercase hover:text-white">
                      {custom.navSmpLabel || 'SMP HUB'}
                    </button>
                  )}
                  {showLeaderboardNav && (
                    <button type="button" onClick={() => handleNav('leaderboard')} className="cursor-pointer uppercase hover:text-white">
                      {custom.navLeaderboardLabel || 'LEADERBOARD'}
                    </button>
                  )}
                  {showTeamNav && (
                    <button type="button" onClick={() => handleNav('team')} className="cursor-pointer uppercase hover:text-white">
                      {custom.navTeamLabel || 'TEAM'}
                    </button>
                  )}
                  {showAboutNav && (
                    <button type="button" onClick={() => handleNav('about')} className="cursor-pointer uppercase hover:text-white">
                      {custom.navAboutLabel || 'ABOUT'}
                    </button>
                  )}
                  {showRulesNav && (
                    <button
                      type="button"
                      onClick={() => handleNav('requirements')}
                      className="cursor-pointer uppercase hover:text-white"
                    >
                      {custom.navRequirementsLabel || 'RULES'}
                    </button>
                  )}
                </div>

                {(custom.youtubeChannelLink || custom.discordInviteLink) && (
                  <div className="flex flex-wrap gap-3 pt-1">
                    {custom.youtubeChannelLink && (
                      <a
                        href={custom.youtubeChannelLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 text-[11px] font-bold uppercase text-white transition-colors"
                      >
                        YOUTUBE <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {custom.discordInviteLink && (
                      <a
                        href={custom.discordInviteLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 text-[11px] font-bold uppercase text-white transition-colors"
                      >
                        COMMUNITY <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="pt-5 flex flex-wrap items-center justify-between gap-4 text-xs site-on-dark-muted opacity-80">
            <span>
              © {new Date().getFullYear()} {config.channelName}.{' '}
              {resolveBrandTokens(custom.footerCopyright, config.channelName)}
            </span>
            <div className="flex items-center gap-5">
              {custom.showLegalLinks && (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenLegal('privacy')}
                    className="cursor-pointer uppercase hover:text-white"
                  >
                    PRIVACY POLICY
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenLegal('terms')}
                    className="cursor-pointer uppercase hover:text-white"
                  >
                    TERMS
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
