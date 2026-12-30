import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BadgeCheck,
  Bell,
  CheckCircle2,
  ClipboardList,
  Database,
  ExternalLink,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Menu,
  Moon,
  Paintbrush,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sun,
  Users,
  Vote,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  ADMIN_PERMISSION_META,
  resolveAdminPermissions,
  type ActivityReportEntry,
  type AdminInviteConfig,
  type AdminInviteRecord,
  type AdminPermissions,
  type AdminRecord,
  type CustomAdminAccount,
  type DiscordBotGatewayState,
  type DiscordNotificationConfig,
  type EmailDeliveryLog,
  type ModeratorApplication,
  type RecruitmentConfig,
  type VotingCampaign,
} from '../types';
import {
  acceptAdminInvite,
  fetchAdminInviteForAcceptance,
  fetchDiscordBotGatewayStatus,
  syncVerifiedPlayersWithCloud,
} from '../services/firestoreService';
import { BrandLogo } from './BrandLogo';
import { SiteCustomizerPanel } from './dashboard/SiteCustomizerPanel';
import { DiscordNotificationsPanel } from './dashboard/DiscordNotificationsPanel';
import { ActivityAndTeamPanel } from './dashboard/ActivityAndTeamPanel';
import { AdvancedConfigPanel } from './dashboard/AdvancedConfigPanel';
import { QrAndVerifyPanel } from './dashboard/QrAndVerifyPanel';
import { LoginUsersPanel } from './dashboard/LoginUsersPanel';
import { VotingManagerPanel } from './dashboard/VotingManagerPanel';
import { TuStoreAdminPanel } from './dashboard/TuStoreAdminPanel';
import { AdminCardsPanel } from './dashboard/AdminCardsPanel';

export type AdminTab =
  | 'customizer'
  | 'store_ranks'
  | 'cards'
  | 'voting'
  | 'qr_verify'
  | 'login_users'
  | 'advanced'
  | 'discord'
  | 'activity';

interface DashboardWorkspaceProps {
  user: User | null;
  isAdmin: boolean;
  adminPermissions?: AdminPermissions | null;
  authReady: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onBackToWebsite: () => void;
  config: RecruitmentConfig;
  applications: ModeratorApplication[];
  emailLogs: EmailDeliveryLog[];
  activityLogs: ActivityReportEntry[];
  admins: AdminRecord[];
  customAdmins?: CustomAdminAccount[];
  discordConfig: DiscordNotificationConfig | null;
  inviteConfig: AdminInviteConfig | null;
  adminInvites: AdminInviteRecord[];
  votingCampaigns?: VotingCampaign[];
  inviteToken: string | null;
  initialTab?: AdminTab;
  onTabChange?: (tab: AdminTab) => void;
  onClearInviteToken: () => void;
  onAdminPromoted: () => Promise<void>;
}

const TAB_META: Record<
  AdminTab,
  { eyebrow: string; title: string; subtitle: string }
> = {
  customizer: {
    eyebrow: 'Live Brand, Countdown, Leaderboard & Team',
    title: 'PUBLIC SITE CUSTOMIZER',
    subtitle:
      'Customize light green theme colors, hero poster layout, Season 1 launch countdown, Leaderboard entries, Team members, and SMP details in real time.',
  },
  store_ranks: {
    eyebrow: 'Cosmetic Ranks, Orders & Audit Log',
    title: 'STORE & RANKS',
    subtitle:
      'Manage cosmetic ranks (refusing staff/default LuckPerms groups), inspect or requeue player orders, and review store audit history.',
  },
  cards: {
    eyebrow: 'TamilUlagamLive Auto-Synced Cards',
    title: 'ID CARDS MANAGER',
    subtitle:
      'Inspect all synced player ID cards (including hidden and revoked), review stats, warps, and social links, revoke/restore cards, and export CSV.',
  },
  voting: {
    eyebrow: 'Discord & Google Authenticated Voting',
    title: 'VOTING STUDIO',
    subtitle:
      'Create and customize community voting campaigns with login rules, colors, layouts, deadlines, live results, and voter participation logs.',
  },
  qr_verify: {
    eyebrow: 'QR Poster Studio & Minecraft Account Sync',
    title: 'QR GENERATOR & PLAYER VERIFY',
    subtitle:
      'Generate downloadable QR codes for social links or portal pages, toggle /verify navigation visibility, and manage Minecraft-Discord player links.',
  },
  login_users: {
    eyebrow: 'Google, Discord OAuth & Guild Accounts',
    title: 'LOGIN USER LIST',
    subtitle:
      'Inspect every Google and Discord user who logged into the website, review linked Minecraft IGNs, and export login records.',
  },
  advanced: {
    eyebrow: 'Schemas, Programs, Bulk Data & Backups',
    title: 'ADVANCED CONFIG CENTER',
    subtitle:
      'Manage availability & programs, edit raw Zod-validated JSON configs, import/export bulk CSV datasets, monitor storage footprint, and restore backups.',
  },
  discord: {
    eyebrow: 'Keep-Online Bot & Webhooks',
    title: 'DISCORD BOT & RELAY',
    subtitle:
      'Keep your Discord Bot online 24/7, configure channel webhooks, and manage live staff and applicant DM alerts in real time.',
  },
  activity: {
    eyebrow: 'Security & Governance',
    title: 'TEAM, INVITES & AUDIT LOG',
    subtitle:
      'Configure email-locked admin invitations, manage delegated staff permissions, and export administrative history.',
  },
};

export const DashboardWorkspace: React.FC<DashboardWorkspaceProps> = ({
  user,
  isAdmin,
  adminPermissions = null,
  authReady,
  darkMode,
  onToggleDarkMode,
  onSignIn,
  onSignOut,
  onBackToWebsite,
  config,
  applications,
  emailLogs,
  activityLogs,
  admins,
  customAdmins = [],
  discordConfig,
  inviteConfig,
  adminInvites,
  votingCampaigns = [],
  inviteToken,
  initialTab,
  onTabChange,
  onClearInviteToken,
  onAdminPromoted,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>(initialTab || 'customizer');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  const selectTab = (tab: AdminTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    onTabChange?.(tab);
  };

  // Invite redemption states when !isAdmin && inviteToken
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteRecord, setInviteRecord] = useState<AdminInviteRecord | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [acceptingInvite, setAcceptingInvite] = useState(false);
  const [liveBotState, setLiveBotState] = useState<DiscordBotGatewayState | null>(null);

  const custom = config.siteCustomization;
  const permissions = resolveAdminPermissions(adminPermissions, true);

  useEffect(() => {
    if (!authReady || !user || !isAdmin || !permissions.manageDiscord) {
      setLiveBotState(null);
      return;
    }
    let mounted = true;
    const checkStatus = () => {
      void fetchDiscordBotGatewayStatus().then((state) => {
        if (mounted && state) setLiveBotState(state);
      });
    };
    checkStatus();
    const timer = window.setInterval(checkStatus, 15000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, [authReady, user, isAdmin, permissions.manageDiscord]);

  useEffect(() => {
    if (
      !authReady ||
      !user ||
      !isAdmin ||
      (!permissions.customizeSite && !permissions.manageDiscord && !permissions.manageTeam)
    ) {
      return;
    }
    void syncVerifiedPlayersWithCloud().catch(() => undefined);
  }, [
    authReady,
    user,
    isAdmin,
    permissions.customizeSite,
    permissions.manageDiscord,
    permissions.manageTeam,
  ]);

  useEffect(() => {
    if (!authReady || !user || isAdmin || !inviteToken) {
      setInviteRecord(null);
      setInviteError(null);
      return;
    }

    let cancelled = false;
    setInviteLoading(true);
    setInviteError(null);
    void fetchAdminInviteForAcceptance(inviteToken)
      .then((rec) => {
        if (cancelled) return;
        if (!rec) {
          setInviteError('This invitation link does not exist or has been deleted.');
          setInviteRecord(null);
        } else {
          setInviteRecord(rec);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setInviteError(err instanceof Error ? err.message : 'Unable to verify invitation.');
        setInviteRecord(null);
      })
      .finally(() => {
        if (!cancelled) setInviteLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user, isAdmin, inviteToken]);

  const allNavItems: Array<{
    id: AdminTab;
    label: string;
    count?: number;
    icon: React.ReactNode;
    allowed: boolean;
  }> = [
    {
      id: 'customizer',
      label: 'Site & SMP',
      icon: <Paintbrush className="w-4 h-4 shrink-0" />,
      allowed: permissions.customizeSite,
    },
    {
      id: 'store_ranks',
      label: 'Store & Ranks',
      icon: <ShoppingBag className="w-4 h-4 shrink-0" />,
      allowed: permissions.customizeSite || permissions.manageTeam || permissions.managePrograms,
    },
    {
      id: 'cards',
      label: 'ID Cards',
      icon: <BadgeCheck className="w-4 h-4 shrink-0" />,
      allowed: permissions.customizeSite || permissions.manageTeam || permissions.managePrograms,
    },
    {
      id: 'voting',
      label: 'Voting',
      count: votingCampaigns.length,
      icon: <Vote className="w-4 h-4 shrink-0" />,
      allowed: permissions.customizeSite || permissions.managePrograms,
    },
    {
      id: 'qr_verify',
      label: 'QR & Verify',
      icon: <QrCode className="w-4 h-4 shrink-0" />,
      allowed:
        permissions.customizeSite ||
        permissions.manageDiscord ||
        permissions.manageTeam,
    },
    {
      id: 'login_users',
      label: 'Login Users',
      icon: <Users className="w-4 h-4 shrink-0" />,
      allowed:
        permissions.manageTeam ||
        permissions.customizeSite ||
        permissions.manageDiscord,
    },
    {
      id: 'advanced',
      label: 'Advanced Config',
      icon: <Database className="w-4 h-4 shrink-0" />,
      allowed:
        permissions.customizeSite ||
        permissions.managePrograms ||
        permissions.manageTeam ||
        permissions.reviewApplications ||
        permissions.manageEmails,
    },
    {
      id: 'discord',
      label: 'Discord Bot',
      icon: <Bell className="w-4 h-4 shrink-0" />,
      allowed: permissions.manageDiscord,
    },
    {
      id: 'activity',
      label: 'Team & Invites',
      icon: <Activity className="w-4 h-4 shrink-0" />,
      allowed: permissions.manageTeam,
    },
  ];
  const navItems = allNavItems.filter((item) => item.allowed);

  useEffect(() => {
    if (!isAdmin || navItems.length === 0) return;
    if (!navItems.some((item) => item.id === activeTab)) {
      setActiveTab(navItems[0].id);
    }
  }, [isAdmin, activeTab, navItems]);

  const handleAcceptInvite = async () => {
    if (!inviteRecord) return;
    setInviteError(null);
    setAcceptingInvite(true);
    try {
      await acceptAdminInvite(inviteRecord);
      await onAdminPromoted();
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Failed to redeem invitation.');
    } finally {
      setAcceptingInvite(false);
    }
  };

  const shellCanvasClass = darkMode
    ? 'bg-[#120D10] text-zinc-100'
    : 'site-ink-text bg-poster-solid';

  // Admin Authentication Gate — styled identically to public Apply gate
  if (!authReady) {
    return (
      <div className={`min-h-screen ${shellCanvasClass} flex items-center justify-center p-6`}>
        <div className="bg-white dark:bg-[#1B1317] border-[3px] site-ink-border dark:border-zinc-600 site-card-radius p-8 sm:p-10 text-center shadow-[0_10px_0_var(--ink-color)] max-w-md w-full">
          <p className="font-poster text-3xl font-extrabold uppercase">
            Verifying Owner Session...
          </p>
          <p className="text-sm text-zinc-600 dark:text-zinc-300 mt-2">
            Checking Firebase authentication and channel owner permissions.
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className={`min-h-screen ${shellCanvasClass} py-10 px-4 flex items-center justify-center`}>
        <div className="max-w-3xl w-full space-y-6">
          <div className="bg-[#0B3B24] text-white rounded-3xl p-6 sm:p-8 shadow-[0_14px_34px_rgba(5,46,22,0.14)]">
            <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.16em] text-green-300">
              {inviteToken ? (
                <KeyRound className="w-4 h-4 shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              )}
              <span>
                {config.channelName} ·{' '}
                {inviteToken ? 'Admin Team Invitation' : 'Server Owner Portal'}
              </span>
            </div>
            <h1 className="font-poster text-[clamp(2rem,4.5vw,3.5rem)] font-extrabold uppercase leading-none mt-2 text-white">
              {inviteToken ? 'ACCEPT ADMIN INVITATION' : 'ADMIN WORKSPACE SIGN IN'}
            </h1>
          </div>

          <div className="bg-white dark:bg-[#1B1317] border-[3px] site-ink-border dark:border-zinc-600 site-card-radius p-6 sm:p-8 shadow-[0_10px_0_var(--ink-color)] grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            <div className="md:col-span-7 space-y-2.5">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] site-accent-text">
                <Lock className="w-4 h-4 shrink-0" />
                <span>{inviteToken ? 'Email-Matched Invite' : 'Restricted Owner Access'}</span>
              </div>
              <h2 className="font-poster text-3xl font-extrabold uppercase leading-none">
                {inviteToken ? 'SIGN IN WITH INVITED GOOGLE ACCOUNT' : 'VERIFY GOOGLE ACCOUNT'}
              </h2>
              <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                {inviteToken
                  ? `Sign in with the Google account matching your invitation email to join the ${config.channelName} admin workspace.`
                  : `Sign in with the verified owner Google account for ${config.channelName} to customize your portal, manage Season 1 leaderboard & team standings, and configure the launch countdown.`}
              </p>
            </div>

            <div className="md:col-span-5 site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 space-y-3">
              <button
                type="button"
                onClick={() => onSignIn()}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 site-btn-radius site-accent-bg border-2 site-ink-border text-xs sm:text-sm font-extrabold uppercase tracking-wide text-white shadow-[0_4px_0_var(--ink-color)] hover:-translate-y-0.5 transition-transform whitespace-nowrap"
              >
                <LogIn className="w-4 h-4" />
                Sign In with Google
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearInviteToken();
                  onBackToWebsite();
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 site-btn-radius bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 text-xs font-bold uppercase hover:opacity-90 transition-opacity whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Public Site
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!isAdmin && inviteToken) {
    const isExpired =
      inviteRecord?.expiresAt && inviteRecord.expiresAt.getTime() <= Date.now();
    const emailMatches =
      inviteRecord &&
      user.email &&
      inviteRecord.invitedEmail.toLowerCase() === user.email.toLowerCase();
    const canClaim =
      Boolean(inviteRecord) &&
      inviteRecord?.status === 'pending' &&
      !isExpired &&
      emailMatches;

    return (
      <div className={`min-h-screen ${shellCanvasClass} py-10 px-4 flex items-center justify-center`}>
        <div className="max-w-xl w-full bg-white dark:bg-[#1B1317] border-[3px] site-ink-border dark:border-zinc-600 site-card-radius p-6 sm:p-8 shadow-[0_10px_0_var(--ink-color)] space-y-5">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 site-btn-radius site-accent-bg border-2 site-ink-border flex items-center justify-center text-white shrink-0">
              <KeyRound className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.12em] site-accent-text">
                {config.channelName} · Admin Invitation
              </p>
              <h1 className="font-poster text-3xl font-extrabold uppercase leading-none">
                TEAM INVITE VERIFICATION
              </h1>
            </div>
          </div>

          {inviteLoading ? (
            <div className="py-6 flex items-center gap-3 text-sm font-bold">
              <Loader2 className="w-5 h-5 animate-spin site-accent-text" />
              Checking invitation credentials...
            </div>
          ) : inviteError ? (
            <div className="site-btn-radius bg-rose-50 dark:bg-rose-950/60 border-2 border-rose-600 p-4 text-xs sm:text-sm font-bold text-rose-900 dark:text-rose-200">
              {inviteError}
            </div>
          ) : inviteRecord ? (
            <div className="space-y-4">
              <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-btn-radius p-4 space-y-2 text-xs sm:text-sm">
                <p>
                  Role: <strong>{inviteRecord.roleLabel}</strong>
                </p>
                <p>
                  Invited Email: <strong className="font-mono">{inviteRecord.invitedEmail}</strong>
                </p>
                <p>
                  Invited By: <span className="font-mono">{inviteRecord.invitedByEmail || inviteRecord.invitedBy}</span>
                </p>
                <p>
                  Status:{' '}
                  <strong className="uppercase">
                    {isExpired ? 'Expired' : inviteRecord.status}
                  </strong>
                </p>
                {inviteRecord.welcomeNote && (
                  <p className="pt-2 border-t border-zinc-900/15 dark:border-zinc-700 italic text-zinc-700 dark:text-zinc-300">
                    “{inviteRecord.welcomeNote}”
                  </p>
                )}
                {inviteRecord.permissions && (
                  <div className="pt-2 border-t border-zinc-900/15 dark:border-zinc-700 space-y-1.5">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider site-accent-text">
                      Assigned Workspace Permissions
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {ADMIN_PERMISSION_META.filter(
                        (meta) => inviteRecord.permissions?.[meta.key]
                      ).map((meta) => (
                        <span
                          key={meta.key}
                          className="px-2 py-0.5 site-btn-radius border site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[11px] font-bold"
                        >
                          {meta.label}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {canClaim ? (
                <button
                  type="button"
                  disabled={acceptingInvite}
                  onClick={handleAcceptInvite}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 px-5 site-btn-radius site-accent-bg border-2 site-ink-border text-sm font-extrabold uppercase text-white shadow-[0_4px_0_var(--ink-color)] hover:-translate-y-0.5 disabled:opacity-50 transition-transform"
                >
                  {acceptingInvite ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  Accept Invitation &amp; Open Admin Panel
                </button>
              ) : (
                <p className="text-xs font-bold text-rose-700 dark:text-rose-400">
                  {isExpired
                    ? 'This invitation link has expired.'
                    : inviteRecord.status !== 'pending'
                    ? `This invitation is already ${inviteRecord.status}.`
                    : `Signed in as ${user.email}, which does not match ${inviteRecord.invitedEmail}.`}
                </p>
              )}
            </div>
          ) : null}

          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={() => onSignIn()}
              className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 site-btn-radius bg-white dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 text-xs font-extrabold uppercase"
            >
              Switch Google Account
            </button>
            <button
              type="button"
              onClick={() => {
                onClearInviteToken();
                onBackToWebsite();
              }}
              className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 site-btn-radius bg-white dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 text-xs font-bold uppercase"
            >
              Dismiss &amp; Return Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className={`min-h-screen ${shellCanvasClass} py-10 px-4 flex items-center justify-center`}>
        <div className="max-w-lg w-full bg-white dark:bg-[#1B1317] border-[3px] site-ink-border dark:border-zinc-600 site-card-radius p-8 shadow-[0_10px_0_var(--ink-color)] space-y-5">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 site-btn-radius site-accent-bg border-2 site-ink-border flex items-center justify-center text-white shrink-0">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.12em] site-accent-text">
                Unauthorized Account
              </p>
              <h1 className="font-poster text-3xl font-extrabold uppercase leading-none">
                ADMIN ACCESS REQUIRED
              </h1>
            </div>
          </div>

          <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
            Signed in as{' '}
            <strong className="font-mono text-zinc-900 dark:text-white">{user.email}</strong>. This
            Google account is not registered as the channel owner or an authorized reviewer.
          </p>

          <div className="flex flex-col sm:flex-row gap-3 pt-1">
            <button
              type="button"
              onClick={() => onSignIn()}
              className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)]"
            >
              Switch Account
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 site-btn-radius bg-white dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 text-xs font-bold uppercase"
            >
              Sign Out &amp; Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  const meta = TAB_META[activeTab];
  const grantedPermCount = ADMIN_PERMISSION_META.filter((m) => permissions[m.key]).length;

  const navLinkClass = (tab: AdminTab) =>
    `uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 underline-offset-4 ${
      activeTab === tab
        ? 'site-accent-text underline decoration-2'
        : 'hover:underline'
    }`;

  return (
    <div className={`min-h-screen flex flex-col overflow-x-hidden ${shellCanvasClass}`}>
      {/* TOP NAVIGATION BAR — Exact 3-Zone Contract matching Public Website */}
      <header className="sticky top-0 z-30 bg-[#F0FDF4]/95 dark:bg-[#1B1317]/95 backdrop-blur-xs border-b-2 site-ink-border dark:border-zinc-700">
        <div className="site-container py-3 sm:py-3.5 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand Wordmark + Custom Logo */}
          <a
            href="/admin"
            onClick={(e) => {
              e.preventDefault();
              if (navItems[0]) setActiveTab(navItems[0].id);
            }}
            className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <BrandLogo
              logoUrl={custom.logoUrl}
              alt={`${config.channelName} logo`}
              className="w-10 h-10 sm:w-11 sm:h-11 object-contain shrink-0"
            />
            <span className="font-poster text-xl sm:text-2xl font-extrabold uppercase tracking-wide">
              {config.channelName}
            </span>
          </a>

          {/* Zone 2: Single-Line Navigation Links */}
          <nav className="hidden lg:flex items-center gap-5 xl:gap-6 text-sm font-bold">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={navLinkClass(item.id)}
              >
                {item.label}
                {typeof item.count === 'number' && (
                  <span className="ml-1 font-mono text-xs opacity-70 tabular-nums">
                    ({item.count})
                  </span>
                )}
              </button>
            ))}
          </nav>

          {/* Zone 3: Primary Public Site Action + Mobile Hamburger */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={onBackToWebsite}
              className="hidden sm:inline-flex items-center gap-2 px-4 sm:px-5 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase tracking-wider text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 transition-transform whitespace-nowrap shrink-0"
            >
              View Public Site
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((o) => !o)}
              aria-label="Toggle Admin Menu"
              className="lg:hidden p-2 site-btn-radius site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden site-surface-bg dark:bg-[#1E1519] border-t-2 site-ink-border dark:border-zinc-700 py-4">
            <div className="site-container flex flex-col gap-3 text-sm font-bold">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  className={`text-left py-1.5 uppercase tracking-wider flex items-center justify-between ${
                    activeTab === item.id ? 'site-accent-text' : ''
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    {item.icon}
                    {item.label}
                  </span>
                  {typeof item.count === 'number' && (
                    <span className="font-mono text-xs tabular-nums opacity-75">{item.count}</span>
                  )}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onBackToWebsite();
                }}
                className="text-left py-1.5 site-accent-text inline-flex items-center gap-2"
              >
                <ExternalLink className="w-4 h-4" />
                View Public Site
              </button>
              <div className="pt-2 border-t border-zinc-900/15 dark:border-zinc-700 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  className="inline-flex items-center gap-2 text-xs font-bold py-1.5"
                >
                  {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  {darkMode ? 'Light Poster Theme' : 'Dark Poster Theme'}
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 text-xs font-bold site-accent-text py-1.5"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* MAIN CONTENT */}
      <main className="flex-1 py-6 sm:py-10">
        <div className="site-container space-y-6 sm:space-y-8">
          {/* Deep Forest Green Editorial Header */}
          <section className="bg-[#0B3B24] text-white rounded-3xl p-6 sm:p-9 shadow-[0_14px_34px_rgba(5,46,22,0.14)] flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex flex-wrap items-center gap-2 text-xs font-extrabold uppercase tracking-[0.16em] text-green-300">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Admin Panel · {meta.eyebrow}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono lowercase tracking-normal text-emerald-100/85">
                  {user.email}
                </span>
              </div>
              <h1 className="font-poster text-[clamp(2rem,4.2vw,3.5rem)] font-extrabold uppercase leading-none text-white">
                {meta.title}
              </h1>
              <p className="text-sm sm:text-base text-emerald-50/85 leading-relaxed">
                {meta.subtitle}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-3 shrink-0">
              <div className="flex flex-wrap items-center gap-4 text-xs font-extrabold uppercase tracking-wider text-emerald-100/85">
                {permissions.manageDiscord && liveBotState && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('discord')}
                    className="inline-flex items-center gap-1.5 hover:text-white transition-colors"
                    title="Open Discord Bot & Live Env controls"
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        liveBotState.connectionState === 'online'
                          ? 'bg-emerald-400'
                          : liveBotState.connectionState === 'connecting'
                          ? 'bg-amber-300 animate-pulse'
                          : liveBotState.connectionState === 'error'
                          ? 'bg-rose-400'
                          : 'bg-zinc-400'
                      }`}
                    />
                    <span>
                      Bot{' '}
                      {liveBotState.connectionState === 'online'
                        ? `Online${liveBotState.pingMs ? ` · ${liveBotState.pingMs}ms` : ''}`
                        : liveBotState.connectionState === 'connecting'
                        ? 'Reconnecting'
                        : liveBotState.connectionState === 'error'
                        ? 'Error'
                        : 'Offline'}
                    </span>
                  </button>
                )}
                {permissions.manageDiscord && liveBotState && <span aria-hidden="true">·</span>}
                <span className="font-mono tabular-nums">
                  {grantedPermCount}/7 Permissions
                </span>
                <span aria-hidden="true">·</span>
                <span>Season 1</span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius bg-white/75 border-2 border-[#052E16] text-xs font-bold uppercase text-[#052E16] hover:bg-white transition-colors whitespace-nowrap"
                >
                  {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  {darkMode ? 'Light Theme' : 'Dark Theme'}
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 transition-transform whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            </div>
          </section>

          {/* Active Workspace Panel */}
          {navItems.length === 0 ? (
            <div className="bg-white dark:bg-[#1B1317] border-[3px] site-ink-border dark:border-zinc-600 site-card-radius p-8 text-center shadow-[0_10px_0_var(--ink-color)] space-y-2">
              <p className="font-poster text-3xl font-extrabold uppercase">
                No Workspace Permissions Assigned
              </p>
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                Ask the channel owner to enable one or more team permissions for your account.
              </p>
            </div>
          ) : (
            <div key={activeTab} className="admin-panel-enter">
              {activeTab === 'customizer' && permissions.customizeSite && (
                <SiteCustomizerPanel config={config} />
              )}
              {activeTab === 'store_ranks' &&
                (permissions.customizeSite || permissions.manageTeam || permissions.managePrograms) && (
                  <TuStoreAdminPanel />
                )}
              {activeTab === 'cards' &&
                (permissions.customizeSite || permissions.manageTeam || permissions.managePrograms) && (
                  <AdminCardsPanel />
                )}
              {activeTab === 'voting' &&
                (permissions.customizeSite || permissions.managePrograms) && (
                  <VotingManagerPanel config={config} campaigns={votingCampaigns} />
                )}
              {activeTab === 'qr_verify' && (
                <QrAndVerifyPanel config={config} />
              )}
              {activeTab === 'login_users' && (
                <LoginUsersPanel canClearAll={permissions.manageTeam} />
              )}
              {activeTab === 'advanced' && (
                <AdvancedConfigPanel
                  config={config}
                  applications={applications}
                  emailLogs={emailLogs}
                  activityLogs={activityLogs}
                  discordConfig={discordConfig}
                  inviteConfig={inviteConfig}
                  permissions={permissions}
                />
              )}
              {activeTab === 'discord' && permissions.manageDiscord && (
                <DiscordNotificationsPanel
                  channelName={config.channelName}
                  discordConfig={discordConfig}
                />
              )}
              {activeTab === 'activity' && permissions.manageTeam && (
                <ActivityAndTeamPanel
                  currentUser={user}
                  channelName={config.channelName}
                  activityLogs={activityLogs}
                  admins={admins}
                  customAdmins={customAdmins}
                  inviteConfig={inviteConfig}
                  adminInvites={adminInvites}
                  permissions={permissions}
                  discordConfig={discordConfig}
                  onOpenDiscordTab={() => setActiveTab('discord')}
                />
              )}
            </div>
          )}
        </div>
      </main>

      {/* Consistent Minimal Footer */}
      <footer className="site-surface-bg dark:bg-[#1B1317] border-t-2 site-ink-border dark:border-zinc-700 py-5">
        <div className="site-container flex flex-wrap items-center justify-between gap-3 text-xs font-medium text-zinc-600 dark:text-zinc-400">
          <span>
            © {new Date().getFullYear()} {config.channelName} · Channel Owner Admin Portal
          </span>
          <button
            type="button"
            onClick={onBackToWebsite}
            className="font-bold site-accent-text hover:underline inline-flex items-center gap-1"
          >
            Return to Public Website <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </footer>
    </div>
  );
};
