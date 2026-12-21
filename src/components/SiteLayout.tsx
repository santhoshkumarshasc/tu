import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Menu, Pickaxe, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { DEFAULT_SMP_CONFIG, type RecruitmentConfig } from '../types';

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
  const [logoFailed, setLogoFailed] = useState(false);
  const [copiedIp, setCopiedIp] = useState(false);

  const custom = config.siteCustomization;
  const smp = { ...DEFAULT_SMP_CONFIG, ...(custom.smpConfig || {}) };

  useEffect(() => {
    setLogoFailed(false);
  }, [custom.logoUrl]);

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
        ? 'text-green-300 underline decoration-2'
        : 'text-emerald-50/85 hover:text-white hover:underline'
    }`;

  const showSmpNav = custom.showSmpNav !== false;
  const showLeaderboardNav = custom.showLeaderboardNav !== false;
  const showTeamNav = custom.showTeamNav !== false;
  const showAboutNav = custom.showAboutNav !== false;
  const showRulesNav = custom.showRulesNav !== false;
  const showSignInButton = custom.showSignInButton !== false;
  const showHeaderCta = custom.showHeaderCta !== false;
  const showFooterServerInfo = custom.showFooterServerInfo !== false;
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
            className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            {!logoFailed && custom.logoUrl ? (
              <img
                src={custom.logoUrl}
                alt={`${config.channelName} logo`}
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="w-10 h-10 sm:w-11 sm:h-11 object-contain shrink-0"
              />
            ) : (
              <span className="w-9 h-9 rounded-full bg-green-500/20 flex items-center justify-center text-green-300 shrink-0">
                <Pickaxe className="w-5 h-5" />
              </span>
            )}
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
                  className="cursor-pointer uppercase tracking-wider text-emerald-50/85 hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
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
                  className="cursor-pointer uppercase tracking-wider text-emerald-50/85 hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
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
                className="hidden sm:inline-flex cursor-pointer items-center gap-2 px-5 py-2.5 rounded-full bg-white site-ink-text text-xs font-extrabold uppercase tracking-wider shadow-[0_6px_18px_rgba(0,0,0,0.2)] hover:opacity-95 transition-opacity whitespace-nowrap shrink-0"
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
          <div className="lg:hidden site-footer-bg border-t border-white/10 py-4 text-emerald-50">
            <div className="site-container flex flex-col gap-3 text-sm font-bold uppercase tracking-wider">
              <button type="button" onClick={() => handleNav('home')} className="text-left py-1.5 uppercase hover:text-green-300">
                {custom.navHomeLabel || 'HOME'}
              </button>
              {showSmpNav && (
                <button type="button" onClick={() => handleNav('smp')} className="text-left py-1.5 uppercase text-green-300">
                  {custom.navSmpLabel || 'SMP HUB'}
                </button>
              )}
              {showLeaderboardNav && (
                <button type="button" onClick={() => handleNav('leaderboard')} className="text-left py-1.5 uppercase hover:text-green-300">
                  {custom.navLeaderboardLabel || 'LEADERBOARD'}
                </button>
              )}
              {showTeamNav && (
                <button type="button" onClick={() => handleNav('team')} className="text-left py-1.5 uppercase hover:text-green-300">
                  {custom.navTeamLabel || 'TEAM'}
                </button>
              )}
              {showAboutNav && (
                <button type="button" onClick={() => handleNav('about')} className="text-left py-1.5 uppercase hover:text-green-300">
                  {custom.navAboutLabel || 'ABOUT'}
                </button>
              )}
              {showRulesNav && (
                <button
                  type="button"
                  onClick={() => handleNav('requirements')}
                  className="text-left py-1.5 uppercase hover:text-green-300"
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
                    className="text-left py-1.5 uppercase hover:text-green-300"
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
                    className="text-left py-1.5 uppercase hover:text-green-300"
                  >
                    SIGN IN WITH GOOGLE
                  </button>
                ))}
            </div>
          </div>
        )}
      </header>

      {/* ACTIVE PAGE CONTENT */}
      <main className="flex-1">{children}</main>

      {/* GROUNDED DARK EDITORIAL FOOTER */}
      <footer className="site-footer-bg text-emerald-50 mt-auto">
        <div className="site-container pt-10 pb-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 pb-8 border-b border-white/10">
            <div className="md:col-span-5 space-y-4">
              <div className="flex items-center gap-3.5">
                <div className="w-14 h-14 sm:w-16 sm:h-16 shrink-0 flex items-center justify-center">
                  {!logoFailed && custom.logoUrl ? (
                    <img
                      src={custom.logoUrl}
                      alt={`${config.channelName} emblem`}
                      referrerPolicy="no-referrer"
                      onError={() => setLogoFailed(true)}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <Pickaxe className="w-7 h-7 text-green-400" />
                  )}
                </div>
                <div>
                  <p className="font-poster text-2xl font-extrabold uppercase tracking-wider text-white leading-none">
                    {config.channelName}
                  </p>
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-green-300 mt-1">
                    {smp.seasonName} · Minecraft SMP
                  </p>
                </div>
              </div>
              <p className="text-xs sm:text-sm text-emerald-100/70 leading-relaxed max-w-md">
                {resolveBrandTokens(custom.footerDescription, config.channelName)}
              </p>
              <button
                type="button"
                onClick={handleCopyFooterIp}
                className="inline-flex cursor-pointer items-center gap-2 px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-mono font-bold text-white transition-colors"
              >
                {copiedIp ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-green-300" />
                    <span>Copied {smp.javaIp}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-green-300" />
                    <span>{smp.javaIp}</span>
                    <span className="text-emerald-200/60 tabular-nums">· PE :{smp.bedrockPort}</span>
                  </>
                )}
              </button>
            </div>

            {showFooterServerInfo && (
              <div className="md:col-span-3 space-y-2.5 text-xs">
                <p className="font-extrabold uppercase tracking-[0.16em] text-white">Server Info</p>
                <div className="space-y-1.5 text-emerald-100/75 font-medium">
                  <p>Java: <span className="font-mono text-white">{smp.javaIp}</span></p>
                  <p>Bedrock: <span className="font-mono text-white">{smp.bedrockIp} :{smp.bedrockPort}</span></p>
                  <p>Version: <span className="text-white">{smp.version}</span></p>
                  <p>Difficulty: <span className="text-white">{smp.difficulty}</span></p>
                  {custom.footerContactEmail && (
                    <p>
                      Contact:{' '}
                      <a
                        href={`mailto:${custom.footerContactEmail}`}
                        className="text-white underline underline-offset-2"
                      >
                        {custom.footerContactEmail}
                      </a>
                    </p>
                  )}
                </div>
              </div>
            )}

            {showFooterExploreLinks && (
              <div className="md:col-span-4 space-y-3">
                <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-white">Explore</p>
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs font-bold uppercase tracking-wider text-emerald-100/80">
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

          <div className="pt-5 flex flex-wrap items-center justify-between gap-4 text-xs text-emerald-100/60">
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
