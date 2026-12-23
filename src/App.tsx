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
import { auth, db, googleProvider, safeSignOut, testConnection } from './firebase';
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

type RouteView = PublicPage | 'admin' | 'privacy' | 'terms' | 'not_found';

interface ParsedRoute {
  view: RouteView;
  inviteToken: string | null;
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
    return { view: inviteToken ? 'admin' : 'home', inviteToken };
  }
  if (cleanPath === '/smp') return { view: 'smp', inviteToken };
  if (cleanPath === '/leaderboard') return { view: 'leaderboard', inviteToken };
  if (cleanPath === '/team') return { view: 'team', inviteToken };
  if (cleanPath === '/about') return { view: 'about', inviteToken };
  if (cleanPath === '/rules' || cleanPath === '/requirements') {
    return { view: 'requirements', inviteToken };
  }
  if (cleanPath === '/verify') return { view: 'verify', inviteToken };
  if (cleanPath === '/vote' || cleanPath === '/voting') return { view: 'vote', inviteToken };
  if (cleanPath === '/admin' || cleanPath === '/dashboard') {
    return { view: 'admin', inviteToken };
  }
  if (cleanPath === '/privacy') return { view: 'privacy', inviteToken };
  if (cleanPath === '/terms') return { view: 'terms', inviteToken };
  return { view: 'not_found', inviteToken };
}

function routeToPath(view: RouteView): string {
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
    case 'vote':
      return '/vote';
    case 'admin':
      return '/admin';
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
        ? { view: 'home' as RouteView, inviteToken: null }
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

  const navigate = useCallback((view: RouteView) => {
    setRoute((prev) => ({
      view,
      inviteToken: view === 'admin' ? prev.inviteToken : null,
    }));
    if (typeof window !== 'undefined') {
      const nextPath = routeToPath(view);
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

  const handleSignIn = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
  }, []);

  const handleSignOut = useCallback(async () => {
    await safeSignOut();
  }, []);

  if (route.view === 'admin') {
    return (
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
        onClearInviteToken={() => setRoute((prev) => ({ ...prev, inviteToken: null }))}
        onAdminPromoted={() => refreshAdminSession(auth.currentUser)}
      />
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

  const activePage: PublicPage = route.view;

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
      {activePage === 'vote' && (
        <VotePage
          config={config}
          campaigns={publicVotingCampaigns}
          campaignsLoading={votingLoading}
          user={user}
        />
      )}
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
