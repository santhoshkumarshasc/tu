import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { onAuthStateChanged, signInWithPopup, type User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { auth, db, formatFirebaseAuthError, googleProvider, safeSignOut, testConnection } from './firebase';
import {
  DEFAULT_RECRUITMENT_CONFIG,
  type ActivityReportEntry,
  type AdminInviteConfig,
  type AdminInviteRecord,
  type AdminPermissions,
  type AdminRecord,
  type CustomAdminAccount,
  type DiscordNotificationConfig,
  type EmailDeliveryLog,
  type ModeratorApplication,
  type RecruitmentConfig,
  type VotingCampaign,
} from './types';
import {
  getAdminSessionInfo,
  loadCachedRecruitmentConfig,
  mapActivityLogDoc,
  mapAdminDoc,
  mapAdminInviteConfigDoc,
  mapAdminInviteDoc,
  mapApplicationDoc,
  mapCustomAdminDoc,
  mapDiscordConfigDoc,
  mapEmailLogDoc,
  mapRecruitmentConfigDoc,
  mapVotingCampaignDoc,
  recordCurrentGoogleLogin,
  saveCachedRecruitmentConfig,
} from './services/firestoreService';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SiteLayout, type PublicPage } from './components/SiteLayout';
import { DashboardWorkspace } from './components/DashboardWorkspace';
import { LegalAndNotFoundViews } from './components/LegalAndNotFoundViews';
import { HomePage } from './components/pages/HomePage';
import { SmpHubPage } from './components/pages/SmpHubPage';
import { LeaderboardPage } from './components/pages/LeaderboardPage';
import { TeamPage } from './components/pages/TeamPage';
import { AboutPage } from './components/pages/AboutPage';
import { RequirementsPage } from './components/pages/RequirementsPage';
import { VerifyPage } from './components/pages/VerifyPage';
import { VotePage } from './components/pages/VotePage';
import { StorePage } from './components/pages/StorePage';
import { PlayerCardPage } from './components/pages/PlayerCardPage';
import { PlayersDirectoryPage } from './components/pages/PlayersDirectoryPage';

type RouteView = PublicPage | 'player_card' | 'admin' | 'privacy' | 'terms' | 'not_found';

interface ParsedRoute {
  view: RouteView;
  inviteToken: string | null;
  playerName: string | null;
  adminTab: 'cards' | null;
}

const FONT_STACK_MAP: Record<string, string> = {
  'Barlow Condensed': '"Barlow Condensed", "Arial Narrow", sans-serif',
  Anton: '"Anton", Impact, sans-serif',
  'Bebas Neue': '"Bebas Neue", "Arial Narrow", sans-serif',
  'Archivo Black': '"Archivo Black", "Arial Black", sans-serif',
};

const CARD_RADIUS_MAP: Record<string, string> = {
  poster: '24px',
  sharp: '10px',
  soft: '32px',
};

const BTN_RADIUS_MAP: Record<string, string> = {
  poster: '12px',
  sharp: '6px',
  soft: '9999px',
};

const SHINE_SPEED_MAP: Record<string, string> = {
  slow: '4.8s',
  normal: '3.2s',
  fast: '1.9s',
};

function parseCurrentRoute(pathname: string, search: string): ParsedRoute {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search || '');
  const inviteToken = params.get('invite')?.trim() || null;

  if (cleanPath === '/') {
    return { view: inviteToken ? 'admin' : 'home', inviteToken, playerName: null, adminTab: null };
  }
  if (cleanPath === '/smp') return { view: 'smp', inviteToken, playerName: null, adminTab: null };
  if (cleanPath === '/leaderboard') return { view: 'leaderboard', inviteToken, playerName: null, adminTab: null };
  if (cleanPath === '/team') return { view: 'team', inviteToken, playerName: null, adminTab: null };
  if (cleanPath === '/about') return { view: 'about', inviteToken, playerName: null, adminTab: null };
  if (cleanPath === '/rules' || cleanPath === '/requirements') {
    return { view: 'requirements', inviteToken, playerName: null, adminTab: null };
  }
  if (cleanPath === '/verify') return { view: 'verify', inviteToken, playerName: null, adminTab: null };
  if (cleanPath === '/store') return { view: 'store', inviteToken, playerName: null, adminTab: null };
  if (cleanPath === '/card' || cleanPath === '/id' || cleanPath === '/players') {
    return { view: 'card', inviteToken, playerName: null, adminTab: null };
  }
  if (cleanPath.startsWith('/players/')) {
    const rawSegment = cleanPath.slice('/players/'.length).split('/')[0] || '';
    let decoded = rawSegment;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      decoded = rawSegment;
    }
    if (decoded.trim()) {
      return { view: 'player_card', inviteToken, playerName: decoded.trim(), adminTab: null };
    }
    return { view: 'card', inviteToken, playerName: null, adminTab: null };
  }
  if (cleanPath === '/vote' || cleanPath === '/voting') {
    return { view: 'vote', inviteToken, playerName: null, adminTab: null };
  }
  if (cleanPath === '/admin/cards') {
    return { view: 'admin', inviteToken, playerName: null, adminTab: 'cards' };
  }
  if (cleanPath === '/admin' || cleanPath === '/dashboard') {
    return { view: 'admin', inviteToken, playerName: null, adminTab: null };
  }
  if (cleanPath === '/privacy') return { view: 'privacy', inviteToken, playerName: null, adminTab: null };
  if (cleanPath === '/terms') return { view: 'terms', inviteToken, playerName: null, adminTab: null };
  return { view: 'not_found', inviteToken, playerName: null, adminTab: null };
}

function routeToPath(view: RouteView, playerName?: string | null, adminTab?: 'cards' | null): string {
  switch (view) {
    case 'home':
      return '/';
    case 'smp':
      return '/smp';
    case 'leaderboard':
      return '/leaderboard';
    case 'team':
      return '/team';
    case 'about':
      return '/about';
    case 'requirements':
      return '/rules';
    case 'verify':
      return '/verify';
    case 'store':
      return '/store';
    case 'card':
      return '/players';
    case 'player_card':
      return playerName ? `/players/${encodeURIComponent(playerName)}` : '/players';
    case 'vote':
      return '/vote';
    case 'admin':
      return adminTab === 'cards' ? '/admin/cards' : '/admin';
    case 'privacy':
      return '/privacy';
    case 'terms':
      return '/terms';
    default:
      return '/';
  }
}

function applySiteThemeVariables(config: RecruitmentConfig): void {
  if (typeof document === 'undefined') return;
  const custom = config.siteCustomization;
  const root = document.documentElement;
  root.style.setProperty('--brand-accent', custom.primaryAccentColor || '#15803D');
  root.style.setProperty('--hero-start', custom.heroStartColor || '#86EFAC');
  root.style.setProperty('--hero-end', custom.heroEndColor || '#4ADE80');
  root.style.setProperty('--page-bg', custom.pageBgColor || '#F0FDF4');
  root.style.setProperty('--surface-tint', custom.surfaceTintColor || '#DCFCE7');
  root.style.setProperty('--ink-color', custom.inkColor || '#052E16');
  root.style.setProperty('--header-bg', custom.headerBgColor || '#0B3B24');
  root.style.setProperty('--footer-bg', custom.footerBgColor || '#0B2217');
  root.style.setProperty('--site-width', `${custom.containerWidth || '90'}%`);
  root.style.setProperty('--card-radius', CARD_RADIUS_MAP[custom.cardRadius] || '24px');
  root.style.setProperty('--btn-radius', BTN_RADIUS_MAP[custom.cardRadius] || '12px');
  root.style.setProperty(
    '--font-poster',
    FONT_STACK_MAP[custom.displayFont] || FONT_STACK_MAP['Barlow Condensed']
  );
  root.style.setProperty(
    '--font-display',
    FONT_STACK_MAP[custom.displayFont] || FONT_STACK_MAP['Barlow Condensed']
  );
  root.style.setProperty(
    '--shine-duration',
    SHINE_SPEED_MAP[custom.buttonShineSpeed || 'normal'] || '3.2s'
  );
  if (custom.enableButtonShine === false) {
    root.classList.add('admin-shine-disabled');
  } else {
    root.classList.remove('admin-shine-disabled');
  }
}

function PortalApp() {
  const initialRoute = useMemo(
    () =>
      typeof window === 'undefined'
        ? { view: 'home' as RouteView, inviteToken: null, playerName: null, adminTab: null }
        : parseCurrentRoute(window.location.pathname, window.location.search),
    []
  );

  const [route, setRoute] = useState<ParsedRoute>(initialRoute);
  const [config, setConfig] = useState<RecruitmentConfig>(
    () => loadCachedRecruitmentConfig() || { ...DEFAULT_RECRUITMENT_CONFIG, updatedAt: null }
  );

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminPermissions, setAdminPermissions] = useState<AdminPermissions | null>(null);
  const [darkMode, setDarkMode] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('tu_admin_dark_mode') === 'true';
    } catch {
      return false;
    }
  });

  // Admin workspace data
  const [applications, setApplications] = useState<ModeratorApplication[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailDeliveryLog[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityReportEntry[]>([]);
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [customAdmins, setCustomAdmins] = useState<CustomAdminAccount[]>([]);
  const [discordConfig, setDiscordConfig] = useState<DiscordNotificationConfig | null>(null);
  const [inviteConfig, setInviteConfig] = useState<AdminInviteConfig | null>(null);
  const [adminInvites, setAdminInvites] = useState<AdminInviteRecord[]>([]);
  const [publicVotingCampaigns, setPublicVotingCampaigns] = useState<VotingCampaign[]>([]);
  const [adminVotingCampaigns, setAdminVotingCampaigns] = useState<VotingCampaign[]>([]);
  const [votingLoading, setVotingLoading] = useState(true);

  const navigate = useCallback((view: RouteView, opts?: { playerName?: string; adminTab?: 'cards' | null }) => {
    const nextPlayer = opts?.playerName ?? null;
    const nextAdminTab = view === 'admin' ? (opts?.adminTab ?? null) : null;
    setRoute((prev) => ({
      view,
      inviteToken: view === 'admin' ? prev.inviteToken : null,
      playerName: nextPlayer,
      adminTab: nextAdminTab,
    }));
    if (typeof window !== 'undefined') {
      const nextPath = routeToPath(view, nextPlayer, nextAdminTab);
      if (window.location.pathname !== nextPath) {
        window.history.pushState({}, '', nextPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const handlePublicNavigate = useCallback(
    (page: PublicPage) => {
      navigate(page);
    },
    [navigate]
  );

  const handleNavigateToPlayer = useCallback(
    (name: string) => {
      navigate('player_card', { playerName: name });
    },
    [navigate]
  );

  // Listen to browser back/forward
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      setRoute(parseCurrentRoute(window.location.pathname, window.location.search));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Apply theme CSS custom properties whenever config changes
  useEffect(() => {
    applySiteThemeVariables(config);
  }, [config]);

  // Apply dark class only when inside admin panel and toggled on
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (route.view === 'admin' && darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [route.view, darkMode]);

  // Dynamically sync browser tab logo, page title, canonical URL, and SEO/social meta tags
  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const siteName = (config.channelName || 'Tamil Ulagam SMP').trim();
    const seoMap: Record<RouteView, { title: string; description: string; indexable: boolean }> = {
      home: {
        title: `${siteName} – Minecraft Java & Bedrock Community Hub`,
        description: `Join ${siteName} on Java and Bedrock! Check live server status, player leaderboards, claims & commands, world warps, rules, and community voting.`,
        indexable: true,
      },
      smp: {
        title: `SMP Hub & Join Guide – ${siteName}`,
        description: `Copy Java & Bedrock server IPs, explore claims and commands, check live server status, world warps, and the Nether coordinate calculator on ${siteName}.`,
        indexable: true,
      },
      leaderboard: {
        title: `Live Player Leaderboard – ${siteName}`,
        description: `View top ${siteName} players ranked by balance, builds, events, and clans. Track live seasonal SMP statistics across Java and Bedrock.`,
        indexable: true,
      },
      vote: {
        title: `Community Voting – ${siteName}`,
        description: `Sign in with Discord or Google to vote on upcoming features, events, and community polls for ${siteName}.`,
        indexable: true,
      },
      team: {
        title: `Staff & Community Team – ${siteName}`,
        description: `Meet the owners, admins, developers, and moderators who keep ${siteName} fair, safe, and active for every player.`,
        indexable: true,
      },
      about: {
        title: `About – ${siteName}`,
        description: `Learn about the ${siteName} community, our crossplay Java & Bedrock survival experience, and how to get started.`,
        indexable: true,
      },
      requirements: {
        title: `Server Rules & Guidelines – ${siteName}`,
        description: `Read the official rules, fair-play standards, and community guidelines for playing on ${siteName}.`,
        indexable: true,
      },
      verify: {
        title: `Player Verification – ${siteName}`,
        description: `Connect your Discord or Google account with your in-game Minecraft code to verify and publish your ${siteName} player profile.`,
        indexable: true,
      },
      store: {
        title: `Cosmetic Rank Store – ${siteName}`,
        description: `Browse cosmetic-only ranks and supporter badges for ${siteName}.`,
        indexable: true,
      },
      card: {
        title: `Player ID Cards – ${siteName}`,
        description: `Browse auto-synced public ${siteName} player ID cards, ranks, playtime, and public warps.`,
        indexable: true,
      },
      player_card: {
        title: `${route.playerName ? `${route.playerName} – ` : ''}Player Card – ${siteName}`,
        description: `View ${route.playerName || 'player'}'s public ${siteName} ID card, rank, stats, warps, and social links.`,
        indexable: true,
      },
      admin: {
        title: `Admin Dashboard – ${siteName}`,
        description: `Authorized management console for ${siteName}.`,
        indexable: false,
      },
      privacy: {
        title: `Privacy Policy – ${siteName}`,
        description: `Privacy policy explaining how ${siteName} handles player accounts, verification, and website data.`,
        indexable: true,
      },
      terms: {
        title: `Terms of Service – ${siteName}`,
        description: `Terms of service and acceptable use guidelines for ${siteName}.`,
        indexable: true,
      },
      not_found: {
        title: `Page Not Found – ${siteName}`,
        description: `The requested page could not be found on ${siteName}.`,
        indexable: false,
      },
    };

    const meta = seoMap[route.view] || seoMap.home;
    document.title = meta.title;

    const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
    const rawLogo = (config.siteCustomization.logoUrl || '').trim();
    const safeLogo =
      rawLogo && (rawLogo.startsWith('/assets/') || /^https:\/\//i.test(rawLogo))
        ? rawLogo
        : '/assets/aistudio/image_de800389.png';
    const absoluteLogoUrl = safeLogo.startsWith('http')
      ? safeLogo
      : `${window.location.origin}${safeLogo}`;

    const setMetaTag = (attr: 'name' | 'property', key: string, content: string) => {
      let el = document.head.querySelector(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    const setLinkTag = (rel: string, href: string, type?: string) => {
      let el = document.head.querySelector(`link[rel="${rel}"]`);
      if (!el) {
        el = document.createElement('link');
        el.setAttribute('rel', rel);
        document.head.appendChild(el);
      }
      el.setAttribute('href', href);
      if (type) el.setAttribute('type', type);
    };

    setMetaTag('name', 'description', meta.description);
    setMetaTag(
      'name',
      'robots',
      meta.indexable
        ? 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
        : 'noindex, nofollow'
    );
    setMetaTag('property', 'og:title', meta.title);
    setMetaTag('property', 'og:description', meta.description);
    setMetaTag('property', 'og:url', canonicalUrl);
    setMetaTag('property', 'og:site_name', siteName);
    setMetaTag('property', 'og:image', absoluteLogoUrl);
    setMetaTag('name', 'twitter:title', meta.title);
    setMetaTag('name', 'twitter:description', meta.description);
    setMetaTag('name', 'twitter:image', absoluteLogoUrl);
    setLinkTag('canonical', canonicalUrl);
    setLinkTag('icon', safeLogo, safeLogo.endsWith('.svg') ? 'image/svg+xml' : 'image/png');
    setLinkTag('shortcut icon', safeLogo, safeLogo.endsWith('.svg') ? 'image/svg+xml' : 'image/png');
    setLinkTag('apple-touch-icon', safeLogo);
  }, [route.view, config.channelName, config.siteCustomization.logoUrl]);

  const handleToggleDarkMode = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('tu_admin_dark_mode', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  // Startup connectivity check
  useEffect(() => {
    void testConnection();
  }, []);

  // Live Firestore subscription to recruitment_config/global
  useEffect(() => {
    const unsubscribe = onSnapshot(
      doc(db, 'recruitment_config', 'global'),
      (snap) => {
        if (!snap.exists()) return;
        const rawData = snap.data() as Record<string, unknown>;
        saveCachedRecruitmentConfig(rawData);
        setConfig(mapRecruitmentConfigDoc(rawData));
      },
      () => {
        // Keep cached or default config when offline or temporarily unreachable
      }
    );
    return () => unsubscribe();
  }, []);

  // Live Firestore subscription to active & closed voting campaigns
  useEffect(() => {
    const q = query(
      collection(db, 'voting_campaigns'),
      where('status', 'in', ['active', 'closed']),
      limit(50)
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        setPublicVotingCampaigns(
          snap.docs.map((d) => mapVotingCampaignDoc(d.data() as Record<string, unknown>, d.id))
        );
        setVotingLoading(false);
      },
      () => {
        setVotingLoading(false);
      }
    );
    return () => unsubscribe();
  }, []);

  // Firebase Auth readiness & admin check
  const refreshAdminSession = useCallback(async (currentUser: User | null) => {
    if (!currentUser) {
      setIsAdmin(false);
      setAdminPermissions(null);
      return;
    }
    const info = await getAdminSessionInfo(currentUser);
    setIsAdmin(info.isAdmin);
    setAdminPermissions(info.permissions);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(
      auth,
      (nextUser) => {
        setUser(nextUser);
        setAuthReady(true);
        void refreshAdminSession(nextUser);
        if (nextUser) {
          void recordCurrentGoogleLogin(
            typeof window !== 'undefined' ? window.location.pathname : '/'
          );
        }
      },
      () => {
        setUser(null);
        setIsAdmin(false);
        setAdminPermissions(null);
        setAuthReady(true);
      }
    );
    return () => unsubscribe();
  }, [refreshAdminSession]);

  // Admin Firestore subscriptions (attached only when verified admin opens admin workspace)
  useEffect(() => {
    if (!authReady || !user || !isAdmin || route.view !== 'admin') return;
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, 'applications'), orderBy('createdAt', 'desc'), limit(200)),
        (snap) => setApplications(snap.docs.map((d) => mapApplicationDoc(d.data()))),
        () => {}
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'email_logs'), orderBy('createdAt', 'desc'), limit(150)),
        (snap) => setEmailLogs(snap.docs.map((d) => mapEmailLogDoc(d.data()))),
        () => {}
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'activity_logs'), orderBy('createdAt', 'desc'), limit(150)),
        (snap) => setActivityLogs(snap.docs.map((d) => mapActivityLogDoc(d.data()))),
        () => {}
      )
    );
    unsubs.push(
      onSnapshot(
        collection(db, 'admins'),
        (snap) => setAdmins(snap.docs.map((d) => mapAdminDoc(d.data()))),
        () => {}
      )
    );
    unsubs.push(
      onSnapshot(
        collection(db, 'custom_admins'),
        (snap) => setCustomAdmins(snap.docs.map((d) => mapCustomAdminDoc(d.data()))),
        () => {}
      )
    );
    unsubs.push(
      onSnapshot(
        doc(db, 'admin_integrations', 'discord'),
        (snap) => {
          setDiscordConfig(snap.exists() ? mapDiscordConfigDoc(snap.data()) : null);
        },
        () => {}
      )
    );
    unsubs.push(
      onSnapshot(
        doc(db, 'admin_integrations', 'invite_config'),
        (snap) => {
          setInviteConfig(snap.exists() ? mapAdminInviteConfigDoc(snap.data()) : null);
        },
        () => {}
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'admin_invites'), orderBy('createdAt', 'desc'), limit(100)),
        (snap) => setAdminInvites(snap.docs.map((d) => mapAdminInviteDoc(d.data()))),
        () => {}
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'voting_campaigns'), limit(50)),
        (snap) =>
          setAdminVotingCampaigns(
            snap.docs
              .map((d) => mapVotingCampaignDoc(d.data() as Record<string, unknown>, d.id))
              .sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0))
          ),
        () => {}
      )
    );

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, user, isAdmin, route.view]);

  const [signInError, setSignInError] = useState<string | null>(null);

  const handleSignIn = useCallback(async () => {
    setSignInError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const friendly = formatFirebaseAuthError(err);
      if (friendly) {
        setSignInError(friendly);
      }
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    await safeSignOut();
  }, []);

  const signInErrorBanner = signInError ? (
    <div
      role="alert"
      className="fixed bottom-4 inset-x-4 sm:left-auto sm:right-4 sm:max-w-md z-50 rounded-xl border border-amber-400/60 bg-zinc-950/95 text-white px-4 py-3 shadow-2xl flex items-start gap-3"
    >
      <p className="text-xs leading-relaxed text-amber-100 flex-1">{signInError}</p>
      <button
        type="button"
        aria-label="Dismiss sign-in error"
        onClick={() => setSignInError(null)}
        className="cursor-pointer text-xs font-bold uppercase text-amber-300 hover:text-white shrink-0"
      >
        Close
      </button>
    </div>
  ) : null;

  if (route.view === 'admin') {
    return (
      <>
        <DashboardWorkspace
          user={user}
          isAdmin={isAdmin}
          adminPermissions={adminPermissions}
          authReady={authReady}
          darkMode={darkMode}
          onToggleDarkMode={handleToggleDarkMode}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onBackToWebsite={() => navigate('home')}
          config={config}
          applications={applications}
          emailLogs={emailLogs}
          activityLogs={activityLogs}
          admins={admins}
          customAdmins={customAdmins}
          discordConfig={discordConfig}
          inviteConfig={inviteConfig}
          adminInvites={adminInvites}
          votingCampaigns={adminVotingCampaigns}
          inviteToken={route.inviteToken}
          initialTab={route.adminTab === 'cards' ? 'cards' : undefined}
          onTabChange={(tab) => {
            if (typeof window === 'undefined') return;
            const target = tab === 'cards' ? '/admin/cards' : '/admin';
            if (window.location.pathname !== target) {
              window.history.pushState({}, '', target);
            }
          }}
          onClearInviteToken={() => setRoute((prev) => ({ ...prev, inviteToken: null }))}
          onAdminPromoted={() => refreshAdminSession(auth.currentUser)}
        />
        {signInErrorBanner}
      </>
    );
  }

  if (route.view === 'privacy' || route.view === 'terms' || route.view === 'not_found') {
    return (
      <LegalAndNotFoundViews
        page={route.view}
        channelName={config.channelName}
        logoUrl={config.siteCustomization.logoUrl}
        onBackHome={() => navigate('home')}
      />
    );
  }

  const activePage: PublicPage =
    route.view === 'player_card' ? 'card' : route.view;

  return (
    <SiteLayout
      activePage={activePage}
      config={config}
      user={user}
      isAdmin={isAdmin}
      onNavigate={handlePublicNavigate}
      onOpenAdmin={() => navigate('admin')}
      onSignIn={handleSignIn}
      onSignOut={handleSignOut}
      onOpenLegal={(page) => navigate(page)}
    >
      {activePage === 'home' && (
        <HomePage
          config={config}
          onNavigate={handlePublicNavigate}
        />
      )}
      {activePage === 'smp' && (
        <SmpHubPage
          config={config}
          onNavigateLeaderboard={() => navigate('leaderboard')}
          onNavigateRules={() => navigate('requirements')}
        />
      )}
      {activePage === 'leaderboard' && (
        <LeaderboardPage config={config} onNavigate={handlePublicNavigate} />
      )}
      {activePage === 'team' && (
        <TeamPage config={config} onNavigate={handlePublicNavigate} />
      )}
      {activePage === 'about' && (
        <AboutPage config={config} onNavigate={handlePublicNavigate} />
      )}
      {activePage === 'requirements' && (
        <RequirementsPage config={config} onNavigate={handlePublicNavigate} />
      )}
      {activePage === 'verify' && <VerifyPage config={config} />}
      {activePage === 'store' && <StorePage config={config} />}
      {route.view === 'card' && (
        <PlayersDirectoryPage
          config={config}
          onSelectPlayer={handleNavigateToPlayer}
        />
      )}
      {route.view === 'player_card' && (
        <PlayerCardPage
          config={config}
          initialPlayerName={route.playerName || ''}
          onNavigateToPlayer={handleNavigateToPlayer}
          onBackToDirectory={() => navigate('card')}
        />
      )}
      {activePage === 'vote' && (
        <VotePage
          config={config}
          campaigns={publicVotingCampaigns}
          campaignsLoading={votingLoading}
          user={user}
        />
      )}
      {signInErrorBanner}
    </SiteLayout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <PortalApp />
      </MotionConfig>
    </ErrorBoundary>
  );
}
