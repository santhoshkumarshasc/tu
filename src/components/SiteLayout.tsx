import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Menu, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { DEFAULT_SMP_CONFIG, type RecruitmentConfig } from '../types';
import { BrandLogo } from './BrandLogo';
import { FestivalDecorations } from './FestivalDecorations';
import { WeatherAnimationOverlay } from './WeatherAnimationOverlay';
import { resolveFestivalConfig, shouldRenderWeatherOverlay } from '../utils/festivalUtils';
import { useTuPublicConfig } from '../hooks/useTuPublicConfig';

export type PublicPage =
  | 'home'
  | 'smp'
  | 'leaderboard'
  | 'team'
  | 'about'
  | 'requirements'
  | 'verify'
  | 'vote'
  | 'store'
  | 'id'
  | 'card';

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
  const [festivalNowMs, setFestivalNowMs] = useState(() => Date.now());
  const pubCfg = useTuPublicConfig();

  const custom = config.siteCustomization;
  const smp = { ...DEFAULT_SMP_CONFIG, ...(custom.smpConfig || {}) };
  const resolvedFestival = resolveFestivalConfig(custom);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [activePage]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    const mql = window.matchMedia('(min-width: 1024px)');
    const handleResizeMatch = (e: MediaQueryListEvent) => {
      if (e.matches) setMobileNavOpen(false);
    };
    if (mql.matches) {
      setMobileNavOpen(false);
    }
    window.addEventListener('keydown', handleKeyDown);
    mql.addEventListener('change', handleResizeMatch);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      mql.removeEventListener('change', handleResizeMatch);
    };
  }, [mobileNavOpen]);

  useEffect(() => {
    if (!resolvedFestival.enabled || resolvedFestival.scheduleMode !== 'scheduled') return;
    const timer = window.setInterval(() => {
      setFestivalNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [
    resolvedFestival.enabled,
    resolvedFestival.scheduleMode,
    resolvedFestival.activeStartIso,
    resolvedFestival.activeEndIso,
  ]);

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
  const showVerifyNav = custom.showVerifyNav === true;
  const showVoteNav = custom.showVoteNav !== false;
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
            className="group inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 admin-panel-enter"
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
          <nav className="hidden lg:flex items-center gap-5 xl:gap-7 text-xs font-bold admin-panel-enter">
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
            {showVerifyNav && (
              <button
                type="button"
                onClick={() => handleNav('verify')}
                className={navLinkClass('verify')}
              >
                {custom.navVerifyLabel || 'VERIFY'}
              </button>
            )}
            {showVoteNav && (
              <button
                type="button"
                onClick={() => handleNav('vote')}
                className={navLinkClass('vote')}
              >
                {custom.navVoteLabel || 'VOTE'}
              </button>
            )}
            {pubCfg.showStoreNav && (
              <button type="button" onClick={() => handleNav('store')} className={navLinkClass('store')}>
                STORE
              </button>
            )}
            {pubCfg.showCardNav && (
              <button type="button" onClick={() => handleNav('card')} className={navLinkClass('card')}>
                CARD
              </button>
            )}
            {pubCfg.showIdNav && (
              <button type="button" onClick={() => handleNav('id')} className={navLinkClass('id')}>
                ID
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
                className="hidden sm:inline-flex relative overflow-hidden admin-sheen admin-panel-enter cursor-pointer items-center gap-2 px-5 py-2.5 rounded-full bg-white site-ink-text text-xs font-extrabold uppercase tracking-wider shadow-[0_6px_18px_rgba(0,0,0,0.2)] hover:-translate-y-0.5 hover:opacity-95 transition-all whitespace-nowrap shrink-0"
              >
                {custom.headerCtaLabel || 'JOIN SMP'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileNavOpen((o) => !o)}
              aria-label={mobileNavOpen ? 'Close Menu' : 'Open Menu'}
              aria-expanded={mobileNavOpen}
              aria-controls="mobile-nav-menu"
              className="lg:hidden cursor-pointer p-2 rounded-xl bg-white/10 hover:bg-white/15 text-white transition-colors"
            >
              {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Floating Overlay Drawer (overlays content without pushing layout) */}
        {mobileNavOpen && (
          <nav
            id="mobile-nav-menu"
            aria-label="Mobile Navigation"
            className="lg:hidden absolute inset-x-0 top-full z-40 site-footer-bg border-t border-white/10 py-4 shadow-[0_20px_48px_rgba(0,0,0,0.45)] max-h-[calc(100vh-76px)] overflow-y-auto overscroll-contain site-on-dark-text admin-panel-enter"
          >
            <div className="site-container flex flex-col items-center gap-1.5 text-sm font-bold uppercase tracking-wider text-center">
              <button
                type="button"
                onClick={() => handleNav('home')}
                className={`w-full text-center py-2.5 uppercase cursor-pointer hover:opacity-80 transition-opacity ${activePage === 'home' ? 'site-on-dark-accent' : ''}`}
              >
                {custom.navHomeLabel || 'HOME'}
              </button>
              {showSmpNav && (
                <button
                  type="button"
                  onClick={() => handleNav('smp')}
                  className={`w-full text-center py-2.5 uppercase cursor-pointer hover:opacity-80 transition-opacity ${activePage === 'smp' ? 'site-on-dark-accent' : ''}`}
                >
                  {custom.navSmpLabel || 'SMP HUB'}
                </button>
              )}
              {showLeaderboardNav && (
                <button
                  type="button"
                  onClick={() => handleNav('leaderboard')}
                  className={`w-full text-center py-2.5 uppercase cursor-pointer hover:opacity-80 transition-opacity ${activePage === 'leaderboard' ? 'site-on-dark-accent' : ''}`}
                >
                  {custom.navLeaderboardLabel || 'LEADERBOARD'}
                </button>
              )}
              {showTeamNav && (
                <button
                  type="button"
                  onClick={() => handleNav('team')}
                  className={`w-full text-center py-2.5 uppercase cursor-pointer hover:opacity-80 transition-opacity ${activePage === 'team' ? 'site-on-dark-accent' : ''}`}
                >
                  {custom.navTeamLabel || 'TEAM'}
                </button>
              )}
              {showAboutNav && (
                <button
                  type="button"
                  onClick={() => handleNav('about')}
                  className={`w-full text-center py-2.5 uppercase cursor-pointer hover:opacity-80 transition-opacity ${activePage === 'about' ? 'site-on-dark-accent' : ''}`}
                >
                  {custom.navAboutLabel || 'ABOUT'}
                </button>
              )}
              {showRulesNav && (
                <button
                  type="button"
                  onClick={() => handleNav('requirements')}
                  className={`w-full text-center py-2.5 uppercase cursor-pointer hover:opacity-80 transition-opacity ${activePage === 'requirements' ? 'site-on-dark-accent' : ''}`}
                >
                  {custom.navRequirementsLabel || 'RULES'}
                </button>
              )}
              {showVerifyNav && (
                <button
                  type="button"
                  onClick={() => handleNav('verify')}
                  className={`w-full text-center py-2.5 uppercase cursor-pointer hover:opacity-80 transition-opacity ${activePage === 'verify' ? 'site-on-dark-accent' : ''}`}
                >
                  {custom.navVerifyLabel || 'VERIFY'}
                </button>
              )}
              {showVoteNav && (
                <button
                  type="button"
                  onClick={() => handleNav('vote')}
                  className={`w-full text-center py-2.5 uppercase cursor-pointer hover:opacity-80 transition-opacity ${activePage === 'vote' ? 'site-on-dark-accent' : ''}`}
                >
                  {custom.navVoteLabel || 'VOTE'}
                </button>
              )}
              {pubCfg.showStoreNav && (
                <button
                  type="button"
                  onClick={() => handleNav('store')}
                  className={`w-full text-center py-2.5 uppercase cursor-pointer hover:opacity-80 transition-opacity ${activePage === 'store' ? 'site-on-dark-accent' : ''}`}
                >
                  STORE
                </button>
              )}
              {pubCfg.showCardNav && (
                <button
                  type="button"
                  onClick={() => handleNav('card')}
                  className={`w-full text-center py-2.5 uppercase cursor-pointer hover:opacity-80 transition-opacity ${activePage === 'card' ? 'site-on-dark-accent' : ''}`}
                >
                  PLAYER CARD
                </button>
              )}
              {pubCfg.showIdNav && (
                <button
                  type="button"
                  onClick={() => handleNav('id')}
                  className={`w-full text-center py-2.5 uppercase cursor-pointer hover:opacity-80 transition-opacity ${activePage === 'id' ? 'site-on-dark-accent' : ''}`}
                >
                  ID VERIFY
                </button>
              )}
              {isAdmin && onOpenAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    onOpenAdmin();
                  }}
                  className="w-full text-center py-2.5 uppercase cursor-pointer text-amber-300 hover:opacity-85 transition-opacity"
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
                    className="w-full text-center py-2.5 uppercase cursor-pointer hover:opacity-80 transition-opacity"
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
                    className="w-full text-center py-2.5 uppercase cursor-pointer hover:opacity-80 transition-opacity"
                  >
                    SIGN IN WITH GOOGLE
                  </button>
                ))}
            </div>
          </nav>
        )}
      </header>

      {/* Mobile Nav Click-Outside Backdrop */}
      {mobileNavOpen && (
        <div
          aria-hidden="true"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden fixed inset-0 z-20 bg-black/45 backdrop-blur-[2px]"
        />
      )}

      {/* FESTIVAL GARLANDS, BANNER, 3D DECORATIONS & WEATHER OVERLAY */}
      {(() => {
        const weather = shouldRenderWeatherOverlay(resolvedFestival, false, festivalNowMs);
        return (
          <>
            <FestivalDecorations config={resolvedFestival} animated nowMs={festivalNowMs} />
            <WeatherAnimationOverlay
              mode={weather.mode}
              intensity={resolvedFestival.weatherIntensity}
              wind={resolvedFestival.weatherWind}
              opacity={resolvedFestival.weatherOpacity}
              showClouds={resolvedFestival.showWeatherClouds}
              showLightning={resolvedFestival.showLightningFlashes}
              enabled={weather.active}
              animated
            />
          </>
        );
      })()}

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
                    {smp.seasonName ? `${smp.seasonName} · ` : ''}Minecraft SMP
                  </p>
                </div>
              </div>
              <p className="text-xs sm:text-sm site-on-dark-muted leading-relaxed max-w-md">
                {resolveBrandTokens(custom.footerDescription, config.channelName)}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                {(smp.javaIp || smp.bedrockPort) && (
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
                        {smp.javaIp && <span>{smp.javaIp}</span>}
                        {smp.bedrockPort && (
                          <span className="site-on-dark-muted opacity-75 tabular-nums">
                            {smp.javaIp ? '· ' : ''}PE :{smp.bedrockPort}
                          </span>
                        )}
                      </>
                    )}
                  </button>
                )}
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
                  {showVerifyNav && (
                    <button
                      type="button"
                      onClick={() => handleNav('verify')}
                      className="cursor-pointer uppercase hover:text-white"
                    >
                      {custom.navVerifyLabel || 'VERIFY'}
                    </button>
                  )}
                  {showVoteNav && (
                    <button
                      type="button"
                      onClick={() => handleNav('vote')}
                      className="cursor-pointer uppercase hover:text-white"
                    >
                      {custom.navVoteLabel || 'VOTE'}
                    </button>
                  )}
                  {pubCfg.showStoreNav && (
                    <button
                      type="button"
                      onClick={() => handleNav('store')}
                      className="cursor-pointer uppercase hover:text-white"
                    >
                      STORE
                    </button>
                  )}
                  {pubCfg.showCardNav && (
                    <button
                      type="button"
                      onClick={() => handleNav('card')}
                      className="cursor-pointer uppercase hover:text-white"
                    >
                      CARD
                    </button>
                  )}
                  {pubCfg.showIdNav && (
                    <button
                      type="button"
                      onClick={() => handleNav('id')}
                      className="cursor-pointer uppercase hover:text-white"
                    >
                      ID VERIFY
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
              © {new Date().getFullYear()} {config.channelName ? `${config.channelName}. ` : ''}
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
