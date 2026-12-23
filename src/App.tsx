import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, type User } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  safeSignOut,
  testConnection,
} from './firebase';
import {
  isBootstrappedAdminEmail,
  DEFAULT_RECRUITMENT_CONFIG,
  resolveAdminPermissions,
  type ActivityReportEntry,
  type AdminInviteConfig,
  type AdminInviteRecord,
  type AdminPermissions,
  type AdminRecord,
  type CommunityPoll,
  type CustomAdminAccount,
  type DiscordNotificationConfig,
  type EmailDeliveryLog,
  type ModeratorApplication,
  type RecruitmentConfig,
} from './types';
import {
  castIpCommunityPollVote,
  fetchAdminPollsFromServer,
  fetchPublicPollsFromServer,
  fetchPublicPollState,
  getAdminSessionInfo,
  loadCachedRecruitmentConfig,
  mapActivityLogDoc,
  mapAdminDoc,
  mapAdminInviteConfigDoc,
  mapAdminInviteDoc,
  mapCustomAdminDoc,
  mapDiscordConfigDoc,
  mapRecruitmentConfigDoc,
  mergePollWithTallies,
  recordCurrentGoogleLogin,
  saveCachedRecruitmentConfig,
  subscribeToLivePollStream,
  warmDiscordServerRelay,
  type PollServerTally,
} from './services/firestoreService';
import { applyLivePollTallyPatch } from './utils/pollVoting';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SiteLayout, type PublicPage } from './components/SiteLayout';
import { HomePage } from './components/pages/HomePage';
import { SmpHubPage } from './components/pages/SmpHubPage';
import { LeaderboardPage } from './components/pages/LeaderboardPage';
import { PollsPage } from './components/pages/PollsPage';
import { TeamPage } from './components/pages/TeamPage';
import { AboutPage } from './components/pages/AboutPage';
import { RequirementsPage } from './components/pages/RequirementsPage';
import { VerifyPage } from './components/pages/VerifyPage';
import { DashboardWorkspace } from './components/DashboardWorkspace';
import { LegalAndNotFoundViews } from './components/LegalAndNotFoundViews';
import { installDevToolsGuard } from './utils/devToolsGuard';

type ViewMode = PublicPage | 'admin' | 'privacy' | 'terms' | 'not_found';

function getFocusedPollKeyFromPath(pathname: string): string | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const match = clean.match(/^\/(?:polls|poll|vote)\/([a-zA-Z0-9_-]{1,128})$/);
  return match?.[1] ? match[1].toLowerCase() : null;
}

function getInitialViewFromPath(pathname: string): ViewMode {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/home' || clean === '/apply' || clean === '/track') return 'home';
  if (clean === '/smp' || clean === '/hub' || clean === '/server') return 'smp';
  if (clean === '/leaderboard' || clean === '/rankings' || clean === '/top') return 'leaderboard';
  if (
    clean === '/polls' ||
    clean === '/poll' ||
    clean === '/vote' ||
    /^\/(?:polls|poll|vote)\/[a-zA-Z0-9_-]{1,128}$/.test(clean)
  ) {
    return 'polls';
  }
  if (clean === '/team' || clean === '/staff') return 'team';
  if (clean === '/about') return 'about';
  if (clean === '/requirements' || clean === '/rules') return 'requirements';
  if (clean === '/verify' || clean.startsWith('/verify/')) return 'verify';
  if (clean === '/admin' || clean === '/dashboard') return 'admin';
  if (clean === '/privacy') return 'privacy';
  if (clean === '/terms') return 'terms';
  return 'not_found';
}

function getPathForView(view: ViewMode): string {
  switch (view) {
    case 'home':
      return '/';
    case 'smp':
      return '/smp';
    case 'leaderboard':
      return '/leaderboard';
    case 'polls':
      return '/polls';
    case 'team':
      return '/team';
    case 'about':
      return '/about';
    case 'requirements':
      return '/requirements';
    case 'verify':
      return '/verify';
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

interface PageSeoMetadata {
  title: string;
  description: string;
  canonicalUrl: string;
  robots: 'index, follow' | 'noindex, nofollow';
}

function upsertMetaTag(
  attribute: 'name' | 'property',
  key: string,
  content: string
): void {
  let tag = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attribute, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}

function upsertCanonicalLink(href: string): void {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function upsertJsonLdScript(payload: Record<string, unknown>): void {
  let script = document.head.querySelector<HTMLScriptElement>(
    'script#app-structured-data[type="application/ld+json"]'
  );
  if (!script) {
    script = document.createElement('script');
    script.id = 'app-structured-data';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(payload);
}

function buildViewSeoMetadata(
  view: ViewMode,
  channelName: string
): PageSeoMetadata {
  const origin = window.location.origin;
  const basePath = view === 'not_found' ? window.location.pathname || '/' : getPathForView(view);
  const canonicalUrl = `${origin}${basePath}`;

  switch (view) {
    case 'smp':
      return {
        title: `SMP Hub, IP & Tools — ${channelName}`,
        description: `Connect to ${channelName} SMP on Java or Bedrock. Check live server status, browse commands, calculate Nether portal coordinates, and view weekly events.`,
        canonicalUrl,
        robots: 'index, follow',
      };
    case 'leaderboard':
      return {
        title: `Season 1 Leaderboard — ${channelName} SMP`,
        description: `Explore Season 1 player rankings across playtime, economy, PvP duels, community builds, and weekend events on ${channelName} SMP.`,
        canonicalUrl,
        robots: 'index, follow',
      };
    case 'polls':
      return {
        title: `Community Polls & Live Voting — ${channelName} SMP`,
        description: `Vote on upcoming seasons, events, features, and community decisions across ${channelName} SMP live animated polls.`,
        canonicalUrl,
        robots: 'index, follow',
      };
    case 'team':
      return {
        title: `Meet the Team — ${channelName} SMP`,
        description: `Meet the owners, admins, moderators, builders, and helpers keeping ${channelName} SMP safe and welcoming.`,
        canonicalUrl,
        robots: 'index, follow',
      };
    case 'about':
      return {
        title: `About ${channelName} SMP — Features & Community`,
        description: `Learn about ${channelName} SMP crossplay survival, land claims, player economy, clans, and community safety.`,
        canonicalUrl,
        robots: 'index, follow',
      };
    case 'requirements':
      return {
        title: `Server Rules & Joining Guide — ${channelName}`,
        description: `Review ${channelName} SMP rules, punishment matrix, and the 4-step joining guide for Season 1.`,
        canonicalUrl,
        robots: 'index, follow',
      };
    case 'verify':
      return {
        title: `Player Verification & Profiles — ${channelName} SMP`,
        description: `Connect your Discord account with your in-game Minecraft verification code to link accounts and publish your ${channelName} SMP profile.`,
        canonicalUrl,
        robots: 'index, follow',
      };
    case 'privacy':
      return {
        title: `Privacy Policy — ${channelName} SMP`,
        description: `Read how ${channelName} protects player privacy without ever requesting Minecraft, Microsoft, or Google passwords.`,
        canonicalUrl,
        robots: 'index, follow',
      };
    case 'terms':
      return {
        title: `Community Terms — ${channelName} SMP`,
        description: `Review the terms and fair-play guidelines for joining and participating in ${channelName} SMP.`,
        canonicalUrl,
        robots: 'index, follow',
      };
    case 'admin':
      return {
        title: `SMP Admin Workspace — ${channelName}`,
        description: `Administrator management console for ${channelName} SMP settings, launch countdown, leaderboard, team roster, and Discord relays.`,
        canonicalUrl,
        robots: 'noindex, nofollow',
      };
    case 'not_found':
      return {
        title: `Page Not Found — ${channelName}`,
        description: `The requested page could not be found on the ${channelName} SMP portal.`,
        canonicalUrl,
        robots: 'noindex, nofollow',
      };
    case 'home':
    default:
      return {
        title: `${channelName} SMP — Tamil Minecraft Survival Community`,
        description: `Explore ${channelName} SMP Season 1 on Java or Bedrock with realms, survival commands, portal calculators, leaderboard, team, and rules.`,
        canonicalUrl,
        robots: 'index, follow',
      };
  }
}

export function App() {
  const [inviteToken, setInviteToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('invite') || null;
  });
  const [view, setView] = useState<ViewMode>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('invite')) return 'admin';
    return getInitialViewFromPath(window.location.pathname);
  });
  const [focusedPollKey, setFocusedPollKey] = useState<string | null>(() =>
    getFocusedPollKeyFromPath(window.location.pathname)
  );
  const [darkMode, setDarkMode] = useState<boolean>(false);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminPermissions, setAdminPermissions] = useState<AdminPermissions | null>(null);
  const [adminSource, setAdminSource] = useState<'owner' | 'admins' | 'custom_admins' | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const adminViewedPublicRef = useRef(false);
  const lastDiscordWarmRef = useRef<number>(0);

  const [config, setConfig] = useState<RecruitmentConfig>(() => {
    const cached = loadCachedRecruitmentConfig();
    return cached || { ...DEFAULT_RECRUITMENT_CONFIG, updatedAt: null };
  });
  const [applications] = useState<ModeratorApplication[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailDeliveryLog[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityReportEntry[]>([]);
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [customAdmins, setCustomAdmins] = useState<CustomAdminAccount[]>([]);
  const [discordConfig, setDiscordConfig] = useState<DiscordNotificationConfig | null>(null);
  const [inviteConfig, setInviteConfig] = useState<AdminInviteConfig | null>(null);
  const [adminInvites, setAdminInvites] = useState<AdminInviteRecord[]>([]);
  const [publicPolls, setPublicPolls] = useState<CommunityPoll[]>([]);
  const [adminPolls, setAdminPolls] = useState<CommunityPoll[]>([]);
  const [pollTallies, setPollTallies] = useState<Record<string, PollServerTally>>({});
  const [userPollVotes, setUserPollVotes] = useState<Record<string, string>>({});

  // Apply live site customization tokens to document root
  useEffect(() => {
    const custom = config.siteCustomization;
    const root = document.documentElement;
    root.style.setProperty('--brand-accent', custom.primaryAccentColor || '#16A34A');
    root.style.setProperty('--hero-start', custom.heroStartColor || '#14532D');
    root.style.setProperty('--hero-end', custom.heroEndColor || '#0B3B24');
    root.style.setProperty('--page-bg', custom.pageBgColor || '#F0FDF4');
    root.style.setProperty('--surface-tint', custom.surfaceTintColor || '#DCFCE7');
    root.style.setProperty('--ink-color', custom.inkColor || '#052E16');
    root.style.setProperty('--header-bg', custom.headerBgColor || '#0B3B24');
    root.style.setProperty('--footer-bg', custom.footerBgColor || '#0B2217');
    root.style.setProperty(
      '--font-poster',
      `"${custom.displayFont}", -apple-system, BlinkMacSystemFont, sans-serif`
    );
    root.style.setProperty('--site-width', `${custom.containerWidth}%`);
    root.style.setProperty(
      '--card-radius',
      custom.cardRadius === 'sharp' ? '8px' : custom.cardRadius === 'soft' ? '32px' : '24px'
    );
    root.style.setProperty(
      '--btn-radius',
      custom.cardRadius === 'sharp' ? '4px' : custom.cardRadius === 'soft' ? '9999px' : '12px'
    );

    upsertMetaTag('name', 'theme-color', custom.headerBgColor || '#0B3B24');

    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (iconLink && custom.logoUrl) {
      iconLink.href = custom.logoUrl;
    }
  }, [config.siteCustomization]);

  // Dynamic SEO & OpenGraph meta tag manager per view
  useEffect(() => {
    const baseSeo = buildViewSeoMetadata(view, config.channelName);
    const activeFocusedPoll =
      view === 'polls' && focusedPollKey
        ? publicPolls.find(
            (p) =>
              (p.customSlug && p.customSlug.toLowerCase() === focusedPollKey) ||
              p.id.toLowerCase() === focusedPollKey
          )
        : null;
    const seo: PageSeoMetadata = activeFocusedPoll
      ? {
          title: `${activeFocusedPoll.question.replace(/\s+/g, ' ').slice(0, 70)} — ${config.channelName}`,
          description:
            activeFocusedPoll.description.replace(/\s+/g, ' ').slice(0, 155) || baseSeo.description,
          canonicalUrl: `${window.location.origin}/polls/${encodeURIComponent(
            activeFocusedPoll.customSlug?.trim() || activeFocusedPoll.id
          )}`,
          robots: 'index, follow',
        }
      : baseSeo;

    document.title = seo.title;
    upsertCanonicalLink(seo.canonicalUrl);
    upsertMetaTag('name', 'description', seo.description);
    upsertMetaTag('name', 'robots', seo.robots);
    upsertMetaTag('property', 'og:type', 'website');
    upsertMetaTag('property', 'og:site_name', config.channelName);
    upsertMetaTag('property', 'og:title', seo.title);
    upsertMetaTag('property', 'og:description', seo.description);
    upsertMetaTag('property', 'og:url', seo.canonicalUrl);

    const rawLogoUrl = config.siteCustomization.logoUrl?.trim();
    if (rawLogoUrl) {
      const absoluteLogoUrl = rawLogoUrl.startsWith('http')
        ? rawLogoUrl
        : `${window.location.origin}${rawLogoUrl.startsWith('/') ? '' : '/'}${rawLogoUrl}`;
      upsertMetaTag('property', 'og:image', absoluteLogoUrl);
      upsertMetaTag('name', 'twitter:image', absoluteLogoUrl);
    }

    upsertMetaTag('name', 'twitter:card', 'summary_large_image');
    upsertMetaTag('name', 'twitter:title', seo.title);
    upsertMetaTag('name', 'twitter:description', seo.description);

    upsertJsonLdScript({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: `${config.channelName} SMP`,
      url: seo.canonicalUrl,
      description: seo.description,
    });
  }, [view, config.channelName, config.siteCustomization.logoUrl, focusedPollKey, publicPolls]);

  // Sync dark mode class for Admin Panel
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  // Toggle button shine/sheen animation & speed across the entire website
  const enableButtonShine = config.siteCustomization.enableButtonShine !== false;
  const buttonShineSpeed = config.siteCustomization.buttonShineSpeed || 'normal';
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('admin-shine-disabled', !enableButtonShine);
    const duration =
      buttonShineSpeed === 'slow' ? '5.2s' : buttonShineSpeed === 'fast' ? '1.8s' : '3.2s';
    root.style.setProperty('--shine-duration', duration);
  }, [enableButtonShine, buttonShineSpeed]);

  // Block DevTools (F12, Ctrl+Shift+I/J/C, Ctrl+U/S) and right-click context menu
  const disableDevTools = config.siteCustomization.disableDevTools !== false;
  useEffect(() => {
    if (!disableDevTools) return;
    return installDevToolsGuard();
  }, [disableDevTools]);

  // Browser back/forward routing support
  useEffect(() => {
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      const inv = params.get('invite');
      setInviteToken(inv || null);
      if (inv) {
        setFocusedPollKey(null);
        setView('admin');
      } else {
        setFocusedPollKey(getFocusedPollKeyFromPath(window.location.pathname));
        setView(getInitialViewFromPath(window.location.pathname));
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Single real-time Firestore listener (cache-first + server sync, no duplicate startup read)
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'recruitment_config', 'global'),
      { includeMetadataChanges: true },
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          setConfig(mapRecruitmentConfigDoc(data));
          if (!snap.metadata.fromCache || snap.metadata.hasPendingWrites) {
            saveCachedRecruitmentConfig(data);
          }
        } else if (!snap.metadata.fromCache) {
          setConfig({ ...DEFAULT_RECRUITMENT_CONFIG, updatedAt: null });
        }
      },
      () => {
        void testConnection();
      }
    );
    return () => unsub();
  }, []);

  // Firebase Auth state + Admin verification + direct entry to Admin page for admin accounts
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (!firebaseUser) {
        adminViewedPublicRef.current = false;
        setIsAdmin(false);
        setAdminPermissions(null);
        setAdminSource(null);
        setEmailLogs([]);
        setActivityLogs([]);
        setAdmins([]);
        setCustomAdmins([]);
        setDiscordConfig(null);
        setInviteConfig(null);
        setAdminInvites([]);
        setAdminPolls([]);
        setAuthReady(true);
        return;
      }
      const session = await getAdminSessionInfo(firebaseUser);
      setIsAdmin(session.isAdmin);
      setAdminPermissions(session.permissions);
      setAdminSource(session.source || null);
      setAuthReady(true);

      const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
      if (session.isAdmin && !adminViewedPublicRef.current && currentPath === '/') {
        window.history.pushState({}, '', '/admin');
        setView('admin');
      }
    });
    return () => unsub();
  }, []);

  // Keep delegated or custom email-based admin's own permissions synced in real time
  const uid = user?.uid || null;
  const userEmail = user?.email || '';
  useEffect(() => {
    if (!authReady || !uid || !isAdmin) return;
    if (isBootstrappedAdminEmail(userEmail) || adminSource === 'owner') return;

    const normalizedEmail = userEmail.trim().toLowerCase();
    if (adminSource === 'custom_admins' && normalizedEmail) {
      const unsub = onSnapshot(
        doc(db, 'custom_admins', normalizedEmail),
        (snap) => {
          if (!snap.exists() || snap.data().status !== 'active') {
            setIsAdmin(false);
            setAdminPermissions(null);
            setAdminSource(null);
            return;
          }
          const data = snap.data();
          setAdminPermissions(
            resolveAdminPermissions(
              data.permissions as Partial<AdminPermissions> | undefined,
              true
            )
          );
        },
        () => {
          // Ignore transient permission errors during sign-out
        }
      );
      return () => unsub();
    }

    const unsub = onSnapshot(
      doc(db, 'admins', uid),
      (snap) => {
        if (!snap.exists()) {
          setIsAdmin(false);
          setAdminPermissions(null);
          setAdminSource(null);
          return;
        }
        const data = snap.data();
        setAdminPermissions(
          resolveAdminPermissions(
            data.permissions as Partial<AdminPermissions> | undefined,
            true
          )
        );
      },
      () => {
        // Ignore transient permission errors during sign-out
      }
    );
    return () => unsub();
  }, [authReady, uid, isAdmin, userEmail, adminSource]);

  // Permission-scoped admin live Firestore listeners
  useEffect(() => {
    if (!authReady || !uid || !isAdmin || !adminPermissions) return;

    const unsubs: Array<() => void> = [];
    const reportListenerError = (
      err: unknown,
      operation: OperationType,
      path: string
    ) => {
      try {
        handleFirestoreError(err, operation, path);
      } catch {
        // Logged by handleFirestoreError; avoid uncaught async throws from onSnapshot callbacks
      }
    };
    setEmailLogs([]);

    // Email logs listener omitted — application emails disabled

    if (adminPermissions.manageTeam) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'activity_logs'), orderBy('createdAt', 'desc'), limit(100)),
          (snap) => setActivityLogs(snap.docs.map((d) => mapActivityLogDoc(d.data()))),
          (err) => reportListenerError(err, OperationType.LIST, 'activity_logs')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'admins'), limit(50)),
          (snap) => setAdmins(snap.docs.map((d) => mapAdminDoc(d.data()))),
          (err) => reportListenerError(err, OperationType.LIST, 'admins')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'custom_admins'), limit(100)),
          (snap) => setCustomAdmins(snap.docs.map((d) => mapCustomAdminDoc(d.data()))),
          (err) => reportListenerError(err, OperationType.LIST, 'custom_admins')
        )
      );

      unsubs.push(
        onSnapshot(
          doc(db, 'admin_integrations', 'invite_config'),
          (snap) =>
            setInviteConfig(snap.exists() ? mapAdminInviteConfigDoc(snap.data()) : null),
          (err) => reportListenerError(err, OperationType.GET, 'admin_integrations/invite_config')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'admin_invites'), orderBy('createdAt', 'desc'), limit(50)),
          (snap) => setAdminInvites(snap.docs.map((d) => mapAdminInviteDoc(d.data()))),
          (err) => reportListenerError(err, OperationType.LIST, 'admin_invites')
        )
      );
    } else {
      setActivityLogs([]);
      setAdmins([]);
      setCustomAdmins([]);
      setInviteConfig(null);
      setAdminInvites([]);
    }

    if (adminPermissions.manageDiscord) {
      unsubs.push(
        onSnapshot(
          doc(db, 'admin_integrations', 'discord'),
          (snap) => {
            setDiscordConfig(snap.exists() ? mapDiscordConfigDoc(snap.data()) : null);
            const now = Date.now();
            if (
              (!snap.exists() || !snap.metadata.fromCache) &&
              now - lastDiscordWarmRef.current > 3000
            ) {
              lastDiscordWarmRef.current = now;
              void warmDiscordServerRelay();
            }
          },
          (err) => reportListenerError(err, OperationType.GET, 'admin_integrations/discord')
        )
      );
    } else {
      setDiscordConfig(null);
    }

    const canManagePolls = Boolean(adminPermissions.customizeSite || adminPermissions.managePrograms);
    if (canManagePolls) {
      void fetchAdminPollsFromServer().then((list) => {
        setAdminPolls(list);
      });
    } else {
      setAdminPolls([]);
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, uid, isAdmin, adminPermissions]);

  const canManageAdminPolls = Boolean(
    isAdmin && adminPermissions && (adminPermissions.customizeSite || adminPermissions.managePrograms)
  );
  const canManageAdminPollsRef = useRef(canManageAdminPolls);
  canManageAdminPollsRef.current = canManageAdminPolls;

  const refreshAllPolls = async () => {
    const publicList = await fetchPublicPollsFromServer();
    setPublicPolls(publicList);
    if (canManageAdminPollsRef.current) {
      const adminList = await fetchAdminPollsFromServer();
      setAdminPolls(adminList);
    }
  };

  // Load public Community Polls from backend server store
  useEffect(() => {
    let cancelled = false;
    void fetchPublicPollsFromServer().then((list) => {
      if (!cancelled) setPublicPolls(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Record website Google logins once per authenticated user session
  useEffect(() => {
    if (!authReady || !user?.uid) return;
    void recordCurrentGoogleLogin(window.location.pathname || '/');
  }, [authReady, user?.uid]);

  const refreshPollVoteState = async () => {
    const state = await fetchPublicPollState();
    setPollTallies(state.tallies);
    setUserPollVotes(state.myVotes);
  };

  const refreshPollsAndVotes = async () => {
    await Promise.all([refreshAllPolls(), refreshPollVoteState()]);
  };

  // Load current voter's receipts and server tallies for all community polls
  useEffect(() => {
    let cancelled = false;
    void fetchPublicPollState().then((state) => {
      if (cancelled) return;
      setPollTallies(state.tallies);
      setUserPollVotes(state.myVotes);
    });
    return () => {
      cancelled = true;
    };
  }, [publicPolls.length, adminPolls.length, user?.uid]);

  // Live Poll & Vote Sync via WebSocket (with SSE fallback) + reconnect / tab visibility resync
  useEffect(() => {
    const unsubscribeStream = subscribeToLivePollStream({
      onSnapshot: (tallies) => {
        setPollTallies(tallies);
      },
      onUpdate: (patch) => {
        setPollTallies((prev) => applyLivePollTallyPatch(prev, patch));
        if (patch.type === 'reset') {
          setUserPollVotes((prev) => {
            if (!(patch.pollId in prev)) return prev;
            const next = { ...prev };
            delete next[patch.pollId];
            return next;
          });
        }
      },
      onPollsChanged: () => {
        void refreshAllPolls();
        void refreshPollVoteState();
      },
      onReconnect: () => {
        void refreshAllPolls();
        void refreshPollVoteState();
      },
    });

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshAllPolls();
        void refreshPollVoteState();
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      unsubscribeStream();
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, []);

  const navigateTo = (nextView: ViewMode) => {
    setAuthError(null);
    setFocusedPollKey(null);
    const targetUrl = getPathForView(nextView);
    if (`${window.location.pathname}${window.location.search}` !== targetUrl) {
      window.history.pushState({}, '', targetUrl);
    }
    setView(nextView);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const formatGoogleAuthError = (err: unknown): string => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    const msg = err instanceof Error ? err.message : String(err || '');
    const combined = `${code} ${msg}`.toLowerCase();
    if (combined.includes('popup-closed-by-user')) {
      return 'Google Sign-In window was closed before completing sign-in. Click Sign In again when ready.';
    }
    if (combined.includes('cancelled-popup-request')) {
      return 'Another sign-in window is already open. Please finish or close it and try again.';
    }
    if (combined.includes('popup-blocked')) {
      return 'Your browser blocked the Google Sign-In popup. Please allow popups for this site or open the portal in a full browser tab.';
    }
    if (combined.includes('network-request-failed')) {
      return 'Network error while signing in with Google. Check your connection and try again.';
    }
    if (combined.includes('unauthorized-domain')) {
      return 'This website domain is not yet authorized in Firebase Authentication settings.';
    }
    if (combined.includes('user-disabled')) {
      return 'This Google account has been disabled in authentication settings.';
    }
    return msg || 'Google Sign-In failed. Please try again.';
  };

  const handleSignIn = async () => {
    setAuthError(null);
    adminViewedPublicRef.current = false;
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const session = await getAdminSessionInfo(cred.user);
      setIsAdmin(session.isAdmin);
      setAdminPermissions(session.permissions);
      if (session.isAdmin) {
        navigateTo('admin');
      }
    } catch (err) {
      setAuthError(formatGoogleAuthError(err));
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    adminViewedPublicRef.current = false;
    try {
      await safeSignOut();
    } catch (err) {
      setAuthError(formatGoogleAuthError(err));
    } finally {
      setUser(null);
      setIsAdmin(false);
      setAdminPermissions(null);
      setAdmins([]);
      setCustomAdmins([]);
      setAdminPolls([]);
      navigateTo('home');
    }
  };

  const mergedPublicPolls = publicPolls.map((p) => mergePollWithTallies(p, pollTallies[p.id]));
  const mergedAdminPolls = adminPolls.map((p) => mergePollWithTallies(p, pollTallies[p.id]));

  const inFlightPollVotesRef = useRef<Set<string>>(new Set());

  const handleVotePoll = async (pollId: string, optionId: string) => {
    if (inFlightPollVotesRef.current.has(pollId)) return;
    inFlightPollVotesRef.current.add(pollId);
    try {
      const result = await castIpCommunityPollVote(pollId, optionId);
      setUserPollVotes((prev) => ({ ...prev, [pollId]: result.myVoteOptionId }));
      setPollTallies((prev) => ({
        ...prev,
        [pollId]: {
          optionCounts: result.optionCounts,
          totalVotes: result.totalVotes,
        },
      }));
    } finally {
      inFlightPollVotesRef.current.delete(pollId);
    }
  };

  return (
    <ErrorBoundary>
      {authError && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm rounded-xl border-2 border-[#052E16] bg-[#DCFCE7] p-4 shadow-lg text-xs text-[#052E16] flex items-center justify-between gap-3">
          <span>{authError}</span>
          <button
            type="button"
            onClick={() => setAuthError(null)}
            className="font-bold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {view === 'privacy' || view === 'terms' || view === 'not_found' ? (
        <LegalAndNotFoundViews
          page={view}
          channelName={config.channelName}
          logoUrl={config.siteCustomization.logoUrl}
          onBackHome={() => navigateTo('home')}
        />
      ) : view === 'admin' ? (
        <DashboardWorkspace
          user={user}
          isAdmin={isAdmin}
          adminPermissions={adminPermissions}
          authReady={authReady}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onBackToWebsite={() => {
            adminViewedPublicRef.current = true;
            navigateTo('home');
          }}
          config={config}
          applications={applications}
          emailLogs={emailLogs}
          activityLogs={activityLogs}
          admins={admins}
          customAdmins={customAdmins}
          discordConfig={discordConfig}
          inviteConfig={inviteConfig}
          adminInvites={adminInvites}
          polls={mergedAdminPolls}
          onPollVotesChanged={refreshPollsAndVotes}
          inviteToken={inviteToken}
          onClearInviteToken={() => {
            setInviteToken(null);
            if (window.location.search.includes('invite=')) {
              window.history.replaceState({}, '', '/admin');
            }
          }}
          onAdminPromoted={async () => {
            const session = await getAdminSessionInfo(auth.currentUser);
            setIsAdmin(session.isAdmin);
            setAdminPermissions(session.permissions);
            setInviteToken(null);
            window.history.replaceState({}, '', '/admin');
            setView('admin');
          }}
        />
      ) : (
        <SiteLayout
          activePage={view}
          config={config}
          user={user}
          isAdmin={isAdmin}
          onNavigate={navigateTo}
          onOpenAdmin={() => navigateTo('admin')}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          onOpenLegal={(page) => navigateTo(page)}
        >
          {view === 'home' && (
            <HomePage
              config={config}
              polls={mergedPublicPolls}
              userVotes={userPollVotes}
              onVotePoll={handleVotePoll}
              onNavigate={navigateTo}
            />
          )}
          {view === 'smp' && (
            <SmpHubPage
              config={config}
              onNavigateLeaderboard={() => navigateTo('leaderboard')}
              onNavigateRules={() => navigateTo('requirements')}
            />
          )}
          {view === 'leaderboard' && (
            <LeaderboardPage config={config} onNavigate={navigateTo} />
          )}
          {view === 'polls' && (
            <PollsPage
              config={config}
              polls={mergedPublicPolls}
              userVotes={userPollVotes}
              onVote={handleVotePoll}
              onNavigate={navigateTo}
              focusedPollKey={focusedPollKey}
              onClearFocus={() => navigateTo('polls')}
            />
          )}
          {view === 'team' && <TeamPage config={config} onNavigate={navigateTo} />}
          {view === 'about' && <AboutPage config={config} onNavigate={navigateTo} />}
          {view === 'requirements' && (
            <RequirementsPage config={config} onNavigate={navigateTo} />
          )}
          {view === 'verify' && <VerifyPage config={config} />}
        </SiteLayout>
      )}
    </ErrorBoundary>
  );
}

export default App;
