import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  Download,
  Edit3,
  KeyRound,
  Link2,
  Loader2,
  MailPlus,
  MessageSquare,
  Plus,
  Save,
  Send,
  Shield,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  ADMIN_PERMISSION_META,
  ADMIN_ROLE_PRESETS,
  BOOTSTRAPPED_ADMIN_EMAILS,
  isBootstrappedAdminEmail,
  DEFAULT_ADMIN_INVITE_CONFIG,
  DEFAULT_REVIEWER_PERMISSIONS,
  resolveAdminPermissions,
  type ActivityReportEntry,
  type AdminInviteConfig,
  type AdminInviteRecord,
  type AdminPermissionKey,
  type AdminPermissions,
  type AdminRecord,
  type CustomAdminAccount,
  type DiscordNotificationConfig,
} from '../../types';
import {
  addDelegatedAdmin,
  clearActivityLogs,
  createAdminInvite,
  deleteActivityLogEntry,
  deleteAdminInvite,
  removeDelegatedAdmin,
  revokeAdminInvite,
  saveAdminInviteConfig,
  sendAdminInviteViaDiscordDm,
  updateDelegatedAdminMember,
  warmDiscordServerRelay,
} from '../../services/firestoreService';
import { ConfirmDialog } from '../ConfirmDialog';
import { CustomAdminsCard } from './CustomAdminsCard';

interface ActivityAndTeamPanelProps {
  currentUser: User;
  channelName: string;
  activityLogs: ActivityReportEntry[];
  admins: AdminRecord[];
  customAdmins?: CustomAdminAccount[];
  inviteConfig: AdminInviteConfig | null;
  adminInvites: AdminInviteRecord[];
  permissions?: AdminPermissions;
  discordConfig?: DiscordNotificationConfig | null;
  onOpenDiscordTab?: () => void;
}

const PermissionCheckGrid: React.FC<{
  value: AdminPermissions;
  onChange: (next: AdminPermissions) => void;
  compact?: boolean;
}> = ({ value, onChange, compact = false }) => {
  const toggleKey = (key: AdminPermissionKey) => {
    const next = { ...value, [key]: !value[key] };
    // Prevent accidentally unchecking the very last permission
    if (!Object.values(next).some(Boolean)) return;
    onChange(next);
  };

  return (
    <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2'} gap-2`}>
      {ADMIN_PERMISSION_META.map((meta) => {
        const active = Boolean(value[meta.key]);
        return (
          <label
            key={meta.key}
            className={`flex items-start gap-2.5 p-2.5 site-btn-radius border-2 cursor-pointer transition-colors ${
              active
                ? 'site-surface-bg dark:bg-[#2A1D24] site-ink-border dark:border-zinc-500'
                : 'bg-white dark:bg-[#1B1317] border-zinc-900/15 dark:border-zinc-700 opacity-80 hover:opacity-100'
            }`}
          >
            <input
              type="checkbox"
              checked={active}
              onChange={() => toggleKey(meta.key)}
              className="w-4 h-4 mt-0.5 accent-emerald-600 shrink-0"
            />
            <span className="min-w-0">
              <span className="block text-xs font-extrabold text-zinc-900 dark:text-zinc-100 leading-snug">
                {meta.label}
              </span>
              {!compact && (
                <span className="block text-[11px] text-zinc-600 dark:text-zinc-400 leading-tight mt-0.5">
                  {meta.description}
                </span>
              )}
            </span>
          </label>
        );
      })}
    </div>
  );
};

export const ActivityAndTeamPanel: React.FC<ActivityAndTeamPanelProps> = ({
  currentUser,
  channelName,
  activityLogs,
  admins,
  customAdmins = [],
  inviteConfig,
  adminInvites,
  permissions,
  discordConfig,
  onOpenDiscordTab,
}) => {
  const activePolicy = inviteConfig || { ...DEFAULT_ADMIN_INVITE_CONFIG, updatedAt: null };

  // Discord DM readiness check
  const [dmBotReady, setDmBotReady] = useState<boolean | null>(null);

  // Invite policy config state
  const [invitesEnabled, setInvitesEnabled] = useState(activePolicy.invitesEnabled);
  const [defaultRoleLabel, setDefaultRoleLabel] = useState(activePolicy.defaultRoleLabel);
  const [defaultExpiryHours, setDefaultExpiryHours] = useState(activePolicy.defaultExpiryHours);
  const [requireExactEmailMatch, setRequireExactEmailMatch] = useState(
    activePolicy.requireExactEmailMatch
  );
  const [customWelcomeNote, setCustomWelcomeNote] = useState(activePolicy.customWelcomeNote);
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Create invite state
  const [invitedEmail, setInvitedEmail] = useState('');
  const [inviteRoleLabel, setInviteRoleLabel] = useState(activePolicy.defaultRoleLabel);
  const [inviteExpiryHours, setInviteExpiryHours] = useState(activePolicy.defaultExpiryHours);
  const [inviteWelcomeNote, setInviteWelcomeNote] = useState(activePolicy.customWelcomeNote);
  const [targetDiscordUserId, setTargetDiscordUserId] = useState('');
  const [sendViaDiscordDm, setSendViaDiscordDm] = useState(true);
  const [invitePermissions, setInvitePermissions] = useState<AdminPermissions>({
    ...DEFAULT_REVIEWER_PERMISSIONS,
  });
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [lastCreatedLink, setLastCreatedLink] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Inline DM send/resend for existing pending invites
  const [dmComposerInviteId, setDmComposerInviteId] = useState<string | null>(null);
  const [dmComposerUserId, setDmComposerUserId] = useState('');
  const [sendingInlineDmId, setSendingInlineDmId] = useState<string | null>(null);

  // Direct UID grant state
  const [newUid, setNewUid] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [directRoleLabel, setDirectRoleLabel] = useState('Moderator Reviewer');
  const [directPermissions, setDirectPermissions] = useState<AdminPermissions>({
    ...DEFAULT_REVIEWER_PERMISSIONS,
  });
  const [savingAdmin, setSavingAdmin] = useState(false);

  // Inline edit permissions for existing team member
  const [editingMemberUid, setEditingMemberUid] = useState<string | null>(null);
  const [editMemberRoleLabel, setEditMemberRoleLabel] = useState('Moderator Reviewer');
  const [editMemberPermissions, setEditMemberPermissions] = useState<AdminPermissions>({
    ...DEFAULT_REVIEWER_PERMISSIONS,
  });
  const [savingMemberUid, setSavingMemberUid] = useState<string | null>(null);
  const [clearingActivityLogs, setClearingActivityLogs] = useState(false);
  const [deletingActivityLogId, setDeletingActivityLogId] = useState<string | null>(null);
  const [confirmClearActivityLogs, setConfirmClearActivityLogs] = useState(false);

  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void warmDiscordServerRelay().then((info) => {
      if (cancelled) return;
      if (info) {
        setDmBotReady(Boolean(info.dmBotConfigured));
      } else if (discordConfig) {
        setDmBotReady(Boolean(discordConfig.botToken?.trim()));
      } else {
        setDmBotReady(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [discordConfig]);

  const buildPolicyFingerprint = (cfg: {
    invitesEnabled: boolean;
    defaultRoleLabel: string;
    defaultExpiryHours: number;
    requireExactEmailMatch: boolean;
    customWelcomeNote: string;
  }) => JSON.stringify(cfg);

  const lastSyncedPolicyFpRef = useRef<string>(
    buildPolicyFingerprint({
      invitesEnabled: activePolicy.invitesEnabled,
      defaultRoleLabel: activePolicy.defaultRoleLabel,
      defaultExpiryHours: activePolicy.defaultExpiryHours,
      requireExactEmailMatch: activePolicy.requireExactEmailMatch,
      customWelcomeNote: activePolicy.customWelcomeNote,
    })
  );
  const policyDraftFpRef = useRef<string>(lastSyncedPolicyFpRef.current);
  policyDraftFpRef.current = buildPolicyFingerprint({
    invitesEnabled,
    defaultRoleLabel,
    defaultExpiryHours,
    requireExactEmailMatch,
    customWelcomeNote,
  });

  useEffect(() => {
    if (!inviteConfig) return;
    const nextFp = buildPolicyFingerprint({
      invitesEnabled: inviteConfig.invitesEnabled,
      defaultRoleLabel: inviteConfig.defaultRoleLabel,
      defaultExpiryHours: inviteConfig.defaultExpiryHours,
      requireExactEmailMatch: inviteConfig.requireExactEmailMatch,
      customWelcomeNote: inviteConfig.customWelcomeNote,
    });
    if (nextFp === lastSyncedPolicyFpRef.current) return;

    const currentDraftFp = policyDraftFpRef.current;
    if (currentDraftFp !== lastSyncedPolicyFpRef.current) {
      if (nextFp === currentDraftFp) {
        lastSyncedPolicyFpRef.current = nextFp;
      }
      return;
    }

    lastSyncedPolicyFpRef.current = nextFp;
    setInvitesEnabled(inviteConfig.invitesEnabled);
    setDefaultRoleLabel(inviteConfig.defaultRoleLabel);
    setDefaultExpiryHours(inviteConfig.defaultExpiryHours);
    setRequireExactEmailMatch(inviteConfig.requireExactEmailMatch);
    setCustomWelcomeNote(inviteConfig.customWelcomeNote);
    setInviteRoleLabel((prev) => prev || inviteConfig.defaultRoleLabel);
    setInviteExpiryHours((prev) => prev || inviteConfig.defaultExpiryHours);
    setInviteWelcomeNote((prev) => prev || inviteConfig.customWelcomeNote);
  }, [inviteConfig]);

  const handleSaveInvitePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setSavingPolicy(true);
    try {
      await saveAdminInviteConfig({
        invitesEnabled,
        defaultExpiryHours: Number(defaultExpiryHours) || 72,
        defaultRoleLabel,
        requireExactEmailMatch,
        customWelcomeNote,
      });
      lastSyncedPolicyFpRef.current = buildPolicyFingerprint({
        invitesEnabled,
        defaultRoleLabel,
        defaultExpiryHours: Number(defaultExpiryHours) || 72,
        requireExactEmailMatch,
        customWelcomeNote,
      });
      setBanner({ type: 'success', text: 'Admin invitation policy saved.' });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save invite policy.',
      });
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setCreatingInvite(true);
    try {
      const hasDiscordId = targetDiscordUserId.trim().length > 0;
      const created = await createAdminInvite({
        invitedEmail,
        roleLabel: inviteRoleLabel,
        expiryHours: Number(inviteExpiryHours) || 72,
        welcomeNote: inviteWelcomeNote,
        channelName,
        targetDiscordUserId: targetDiscordUserId.trim(),
        permissions: invitePermissions,
        sendViaDiscordDm: hasDiscordId && sendViaDiscordDm,
      });
      setLastCreatedLink(created.inviteUrl);
      setInvitedEmail('');
      setTargetDiscordUserId('');

      if (hasDiscordId && sendViaDiscordDm) {
        if (created.dmSent) {
          setBanner({
            type: 'success',
            text: 'Invite created and delivered directly via Discord DM! Copy fallback link below if needed.',
          });
        } else {
          setBanner({
            type: 'error',
            text: `Invite link was created, but Discord DM failed: ${
              created.dmError || 'Check DISCORD_BOT_TOKEN & Discord User ID.'
            } You can still copy or resend the link below.`,
          });
        }
      } else {
        setBanner({
          type: 'success',
          text: 'One-time permission-scoped admin invitation created. Copy link or send via Discord DM.',
        });
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to create admin invitation.',
      });
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleOpenDmComposer = (inv: AdminInviteRecord) => {
    if (dmComposerInviteId === inv.id) {
      setDmComposerInviteId(null);
      return;
    }
    setDmComposerInviteId(inv.id);
    setDmComposerUserId(inv.targetDiscordUserId || '');
  };

  const handleSendInlineDiscordDm = async (inv: AdminInviteRecord) => {
    setBanner(null);
    setSendingInlineDmId(inv.id);
    try {
      const res = await sendAdminInviteViaDiscordDm({
        inviteId: inv.id,
        recipientUserId: dmComposerUserId,
        channelName,
        updateInviteTarget: true,
      });
      setDmComposerInviteId(null);
      setBanner({ type: 'success', text: res.message });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to deliver invite via Discord DM.',
      });
    } finally {
      setSendingInlineDmId(null);
    }
  };

  const handleCopyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2200);
    } catch {
      setBanner({ type: 'error', text: 'Clipboard copy failed. Please copy the link manually.' });
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setSavingAdmin(true);
    try {
      await addDelegatedAdmin({
        userId: newUid,
        email: newEmail,
        roleLabel: directRoleLabel,
        permissions: directPermissions,
      });
      setNewUid('');
      setNewEmail('');
      setBanner({
        type: 'success',
        text: `Granted ${directRoleLabel} access with custom permissions.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to add team member.',
      });
    } finally {
      setSavingAdmin(false);
    }
  };

  const startEditingMember = (adm: AdminRecord) => {
    if (editingMemberUid === adm.userId) {
      setEditingMemberUid(null);
      return;
    }
    setEditingMemberUid(adm.userId);
    setEditMemberRoleLabel(adm.roleLabel || 'Moderator Reviewer');
    setEditMemberPermissions(resolveAdminPermissions(adm.permissions, true));
  };

  const handleSaveMemberPermissions = async (adm: AdminRecord) => {
    setBanner(null);
    setSavingMemberUid(adm.userId);
    try {
      await updateDelegatedAdminMember({
        userId: adm.userId,
        email: adm.email,
        roleLabel: editMemberRoleLabel,
        permissions: editMemberPermissions,
      });
      setEditingMemberUid(null);
      setBanner({
        type: 'success',
        text: `Updated managing team permissions for ${adm.email}.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update team permissions.',
      });
    } finally {
      setSavingMemberUid(null);
    }
  };

  const handleExportLogs = () => {
    const headers = ['ID', 'Category', 'Action', 'Target', 'Actor Email', 'Summary', 'Created At'];
    const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = activityLogs.map((l) =>
      [
        l.id,
        l.category,
        l.action,
        l.targetId,
        l.actorEmail,
        l.summary,
        l.createdAt ? l.createdAt.toISOString() : '',
      ]
        .map(esc)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `admin-activity-log-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteSingleActivityLog = async (entry: ActivityReportEntry) => {
    setBanner(null);
    setDeletingActivityLogId(entry.id);
    try {
      await deleteActivityLogEntry(entry.id);
      setBanner({ type: 'success', text: `Deleted log entry "${entry.action}".` });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete activity log entry.',
      });
    } finally {
      setDeletingActivityLogId(null);
    }
  };

  const handleConfirmClearActivityLogs = async () => {
    setConfirmClearActivityLogs(false);
    setBanner(null);
    setClearingActivityLogs(true);
    try {
      const count = await clearActivityLogs(activityLogs);
      setBanner({
        type: 'success',
        text: `Cleared ${count} admin activity audit log(s).`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to clear admin activity logs.',
      });
    } finally {
      setClearingActivityLogs(false);
    }
  };

  const getInviteUrl = (inviteId: string) =>
    `${window.location.origin}/admin?invite=${encodeURIComponent(inviteId)}`;

  const renderPermissionBadges = (perms?: AdminPermissions) => {
    const resolved = resolveAdminPermissions(perms, true);
    const granted = ADMIN_PERMISSION_META.filter((m) => resolved[m.key]);
    if (granted.length === ADMIN_PERMISSION_META.length) {
      return (
        <span className="inline-block px-2 py-0.5 site-btn-radius border border-emerald-600/60 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 text-[10px] font-extrabold uppercase">
          Full Co-Owner (7/7)
        </span>
      );
    }
    return (
      <div className="flex flex-wrap gap-1.5 mt-1.5">
        {granted.map((m) => (
          <span
            key={m.key}
            className="inline-block px-2 py-0.5 site-btn-radius border border-zinc-900/20 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[10px] font-bold text-zinc-800 dark:text-zinc-200"
          >
            {m.label}
          </span>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {banner && (
        <div
          className={`site-btn-radius border-2 px-4 py-3 text-xs sm:text-sm font-bold flex items-center justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-600 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-600 text-rose-900 dark:text-rose-200'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="underline text-xs shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Custom Admin Accounts (Email-Based Pre-Approval with Google Sign-In) */}
      <CustomAdminsCard currentUser={currentUser} customAdmins={customAdmins} />

      {/* Admin Invite Policy Configuration + Invite Managing Team (Email & Discord DM) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSaveInvitePolicy}
          noValidate
          className="lg:col-span-4 bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-6 shadow-[0_6px_0_var(--ink-color)] space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-900/15 dark:border-zinc-700">
            <h3 className="font-poster text-2xl font-extrabold uppercase flex items-center gap-2">
              <KeyRound className="w-5 h-5 site-accent-text shrink-0" />
              Invite Policy
            </h3>
            <label className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase cursor-pointer">
              <input
                type="checkbox"
                checked={invitesEnabled}
                onChange={(e) => setInvitesEnabled(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              {invitesEnabled ? 'Active' : 'Paused'}
            </label>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider mb-1">
              Default Invited Role Label
            </label>
            <input
              type="text"
              value={defaultRoleLabel}
              onChange={(e) => setDefaultRoleLabel(e.target.value)}
              placeholder="Moderator Reviewer"
              className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100"
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider mb-1">
              Default Invite Expiry (Hours · 1–720)
            </label>
            <input
              type="number"
              min={1}
              max={720}
              value={defaultExpiryHours}
              onChange={(e) => setDefaultExpiryHours(Number(e.target.value))}
              className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 font-mono text-sm text-zinc-900 dark:text-zinc-100"
            />
          </div>

          <label className="flex items-center gap-2 text-xs sm:text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={requireExactEmailMatch}
              onChange={(e) => setRequireExactEmailMatch(e.target.checked)}
              className="w-4 h-4 accent-emerald-600"
            />
            <span>Require verified Google account matching invited email</span>
          </label>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider mb-1">
              Default Welcome Message
            </label>
            <textarea
              rows={2}
              value={customWelcomeNote}
              onChange={(e) => setCustomWelcomeNote(e.target.value)}
              className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 text-xs sm:text-sm text-zinc-900 dark:text-zinc-100"
            />
          </div>

          <button
            type="submit"
            disabled={savingPolicy}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 disabled:opacity-50 transition-transform"
          >
            {savingPolicy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Invite Policy
          </button>
        </form>

        {/* Invite Managing Team via Google Email + Discord DM + Granular Permissions */}
        <div className="lg:col-span-8 bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-6 shadow-[0_6px_0_var(--ink-color)] space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase leading-none flex items-center gap-2">
                <MailPlus className="w-5 h-5 site-accent-text shrink-0" />
                Invite Managing Team (Email &amp; Discord DM)
              </h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                Create an email-locked invitation with specific workspace permissions and deliver it
                privately via Discord DM or copyable link.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 site-btn-radius border text-[11px] font-extrabold uppercase ${
                  dmBotReady
                    ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                    : 'border-amber-600 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                }`}
              >
                <Bell className="w-3 h-3" />
                {dmBotReady === null
                  ? 'Checking Discord Bot...'
                  : dmBotReady
                  ? 'Discord DM Bot Ready'
                  : 'Discord Bot Token Unset'}
              </span>
              {permissions?.manageDiscord && onOpenDiscordTab && (
                <button
                  type="button"
                  onClick={onOpenDiscordTab}
                  className="px-2.5 py-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-[11px] font-extrabold uppercase hover:opacity-90"
                >
                  Discord Config
                </button>
              )}
            </div>
          </div>

          <form onSubmit={handleCreateInvite} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-bold uppercase tracking-wider mb-1">
                  Teammate Google Email *
                </label>
                <input
                  type="email"
                  required
                  value={invitedEmail}
                  onChange={(e) => setInvitedEmail(e.target.value)}
                  placeholder="teammate@gmail.com"
                  className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-bold uppercase tracking-wider mb-1">
                  Role Label
                </label>
                <input
                  type="text"
                  value={inviteRoleLabel}
                  onChange={(e) => setInviteRoleLabel(e.target.value)}
                  placeholder="Moderator Reviewer"
                  className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-bold uppercase tracking-wider mb-1">
                  Expires (Hours)
                </label>
                <input
                  type="number"
                  min={1}
                  max={720}
                  required
                  value={inviteExpiryHours}
                  onChange={(e) => setInviteExpiryHours(Number(e.target.value))}
                  className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 font-mono text-sm text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>

            {/* Discord DM Target + Toggle */}
            <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-3.5 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                <div className="sm:col-span-6">
                  <label className="block text-[11px] font-bold uppercase tracking-wider mb-1">
                    Teammate Discord User ID (Optional for DM)
                  </label>
                  <input
                    type="text"
                    value={targetDiscordUserId}
                    onChange={(e) => setTargetDiscordUserId(e.target.value)}
                    placeholder="e.g. 123456789012345678"
                    className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-1.5 font-mono text-xs sm:text-sm text-zinc-900 dark:text-zinc-100"
                  />
                </div>
                <div className="sm:col-span-6 sm:pt-4">
                  <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sendViaDiscordDm}
                      onChange={(e) => setSendViaDiscordDm(e.target.checked)}
                      className="w-4 h-4 accent-emerald-600"
                    />
                    <MessageSquare className="w-3.5 h-3.5 site-accent-text shrink-0" />
                    <span>Also send private invite link directly via Discord DM</span>
                  </label>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Never sent to public channel webhooks. Bot must share a server with the user.
                  </p>
                </div>
              </div>
            </div>

            {/* Granular Permissions Selection */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-extrabold uppercase tracking-wider site-accent-text">
                  Specific Permissions Assigned Upon Acceptance
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ADMIN_ROLE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setInviteRoleLabel(preset.roleLabel);
                        setInvitePermissions({ ...preset.permissions });
                      }}
                      className="px-2.5 py-1 site-btn-radius border site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-[10px] font-extrabold uppercase hover:opacity-90"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <PermissionCheckGrid value={invitePermissions} onChange={setInvitePermissions} />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider mb-1">
                Personal Note (Shown on Invite &amp; Discord DM)
              </label>
              <input
                type="text"
                value={inviteWelcomeNote}
                onChange={(e) => setInviteWelcomeNote(e.target.value)}
                placeholder="Welcome to the channel managing team!"
                className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100"
              />
            </div>

            <button
              type="submit"
              disabled={creatingInvite || !invitesEnabled}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 disabled:opacity-50 transition-transform"
            >
              {creatingInvite ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : targetDiscordUserId.trim() && sendViaDiscordDm ? (
                <Send className="w-4 h-4" />
              ) : (
                <Link2 className="w-4 h-4" />
              )}
              {!invitesEnabled
                ? 'Invites Currently Paused'
                : targetDiscordUserId.trim() && sendViaDiscordDm
                ? 'Create Invite & Send Discord DM'
                : 'Generate Invite Link'}
            </button>
          </form>

          {lastCreatedLink && (
            <div className="site-surface-bg dark:bg-[#241A1F] border-2 border-emerald-600 site-btn-radius p-3.5 space-y-2">
              <p className="text-xs font-extrabold uppercase text-emerald-700 dark:text-emerald-400">
                Secure One-Time Invite Link:
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={lastCreatedLink}
                  className="flex-1 bg-white dark:bg-[#1B1317] border site-ink-border dark:border-zinc-600 rounded px-2.5 py-1.5 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => handleCopyText(lastCreatedLink, 'latest')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius site-accent-bg text-white text-xs font-bold uppercase whitespace-nowrap"
                >
                  {copiedId === 'latest' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedId === 'latest' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}

          {/* Active & Historical Invites */}
          {adminInvites.length > 0 && (
            <div className="divide-y divide-zinc-900/15 dark:divide-zinc-700 site-card-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] overflow-hidden">
              {adminInvites.map((inv) => {
                const isExpired =
                  inv.status === 'pending' && inv.expiresAt && inv.expiresAt.getTime() <= Date.now();
                const displayStatus = isExpired ? 'expired' : inv.status;
                const isDmOpen = dmComposerInviteId === inv.id;

                return (
                  <div key={inv.id} className="px-4 py-3 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-zinc-900 dark:text-zinc-100">
                            {inv.invitedEmail}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold site-accent-text">{inv.roleLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono uppercase font-bold">{displayStatus}</span>
                          {inv.targetDiscordUserId && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-[11px] text-indigo-700 dark:text-indigo-300">
                                Discord: {inv.targetDiscordUserId}
                              </span>
                            </>
                          )}
                        </div>
                        {renderPermissionBadges(inv.permissions)}
                        <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                          Expires: {inv.expiresAt ? inv.expiresAt.toLocaleString() : '—'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {displayStatus === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpenDmComposer(inv)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 site-btn-radius border-2 site-ink-border bg-[#5865F2] text-white font-extrabold uppercase"
                            >
                              <Send className="w-3 h-3" />
                              {inv.targetDiscordUserId ? 'Resend DM' : 'Discord DM'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyText(getInviteUrl(inv.id), inv.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 site-btn-radius border site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] font-bold uppercase"
                            >
                              {copiedId === inv.id ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              {copiedId === inv.id ? 'Copied' : 'Copy Link'}
                            </button>
                            <button
                              type="button"
                              onClick={() => revokeAdminInvite(inv)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 site-btn-radius border border-amber-600 bg-white dark:bg-[#1B1317] text-amber-700 dark:text-amber-400 font-bold uppercase"
                            >
                              <XCircle className="w-3 h-3" />
                              Revoke
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => deleteAdminInvite(inv.id, inv.invitedEmail)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 site-btn-radius border border-rose-600 bg-white dark:bg-[#1B1317] text-rose-700 dark:text-rose-400 font-bold uppercase"
                        >
                          <Trash2 className="w-3 h-3" />
                          Delete
                        </button>
                      </div>
                    </div>

                    {isDmOpen && displayStatus === 'pending' && (
                      <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-btn-radius p-3 flex flex-wrap items-center gap-2.5">
                        <input
                          type="text"
                          value={dmComposerUserId}
                          onChange={(e) => setDmComposerUserId(e.target.value)}
                          placeholder="Discord User ID (15–24 digits)"
                          className="flex-1 min-w-[200px] site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3 py-1.5 font-mono text-xs text-zinc-900 dark:text-zinc-100"
                        />
                        <button
                          type="button"
                          disabled={sendingInlineDmId === inv.id}
                          onClick={() => handleSendInlineDiscordDm(inv)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-white text-xs font-extrabold uppercase disabled:opacity-50"
                        >
                          {sendingInlineDmId === inv.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          Send Now
                        </button>
                        <button
                          type="button"
                          onClick={() => setDmComposerInviteId(null)}
                          className="p-1.5 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                          aria-label="Cancel DM composer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Managing Team Registry & Direct UID Access with Specific Permissions */}
      <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-6 shadow-[0_6px_0_var(--ink-color)] space-y-5">
        <div>
          <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-none flex items-center gap-2">
            <Shield className="w-5 h-5 site-accent-text shrink-0" />
            Managing Team Members &amp; Specific Permissions
          </h3>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Primary Owners:{' '}
            <strong className="font-mono">{BOOTSTRAPPED_ADMIN_EMAILS.join(' & ')}</strong>. Grant
            direct Firebase UID access or customize individual permissions for any team member below.
          </p>
        </div>

        <form
          onSubmit={handleAddAdmin}
          className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-4 space-y-3.5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <input
              type="text"
              required
              value={newUid}
              onChange={(e) => setNewUid(e.target.value)}
              placeholder="Teammate Firebase UID"
              className="sm:col-span-4 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3.5 py-2 text-sm font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="teammate@example.com"
              className="sm:col-span-4 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <input
              type="text"
              value={directRoleLabel}
              onChange={(e) => setDirectRoleLabel(e.target.value)}
              placeholder="Role Label"
              className="sm:col-span-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <button
              type="submit"
              disabled={savingAdmin}
              className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-white text-xs font-extrabold uppercase shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 transition-transform disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              Grant Access
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider site-accent-text">
              Direct Member Permissions
            </span>
            <div className="flex flex-wrap gap-1.5">
              {ADMIN_ROLE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setDirectRoleLabel(preset.roleLabel);
                    setDirectPermissions({ ...preset.permissions });
                  }}
                  className="px-2.5 py-1 site-btn-radius border site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[10px] font-extrabold uppercase hover:opacity-90"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <PermissionCheckGrid
            value={directPermissions}
            onChange={setDirectPermissions}
            compact
          />
        </form>

        {admins.length > 0 && (
          <div className="divide-y divide-zinc-900/15 dark:divide-zinc-700 site-card-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] overflow-hidden">
            {admins.map((adm) => {
              const isSelf = adm.userId === currentUser.uid;
              const isOwnerRecord = isBootstrappedAdminEmail(adm.email);
              const isEditing = editingMemberUid === adm.userId;

              return (
                <div key={adm.userId} className="px-4 py-3.5 space-y-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-bold text-zinc-900 dark:text-zinc-100">{adm.email}</p>
                        {adm.roleLabel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold site-accent-text">{adm.roleLabel}</span>
                          </>
                        )}
                        {isSelf && (
                          <span className="px-2 py-0.5 site-btn-radius border border-zinc-900/20 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[10px] font-bold uppercase">
                            Current Session
                          </span>
                        )}
                      </div>
                      <p className="font-mono text-zinc-600 dark:text-zinc-400 mt-0.5">
                        UID: {adm.userId}
                      </p>
                      {renderPermissionBadges(adm.permissions)}
                    </div>

                    {!isSelf && !isOwnerRecord && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditingMember(adm)}
                          className="inline-flex items-center gap-1 px-3 py-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-zinc-900 dark:text-zinc-100 font-extrabold uppercase hover:opacity-90"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          {isEditing ? 'Close' : 'Edit Permissions'}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeDelegatedAdmin(adm.userId, adm.email)}
                          className="inline-flex items-center gap-1 px-3 py-1 site-btn-radius border-2 border-rose-600 bg-white dark:bg-[#1B1317] text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 font-extrabold uppercase"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Revoke
                        </button>
                      </div>
                    )}
                  </div>

                  {isEditing && (
                    <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex-1 min-w-[200px]">
                          <label className="block text-[10px] font-bold uppercase tracking-wider mb-1">
                            Role Label
                          </label>
                          <input
                            type="text"
                            value={editMemberRoleLabel}
                            onChange={(e) => setEditMemberRoleLabel(e.target.value)}
                            className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3 py-1.5 text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100"
                          />
                        </div>
                        <div className="flex flex-wrap gap-1.5 pt-3">
                          {ADMIN_ROLE_PRESETS.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => {
                                setEditMemberRoleLabel(preset.roleLabel);
                                setEditMemberPermissions({ ...preset.permissions });
                              }}
                              className="px-2.5 py-1 site-btn-radius border site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] text-[10px] font-extrabold uppercase"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <PermissionCheckGrid
                        value={editMemberPermissions}
                        onChange={setEditMemberPermissions}
                      />

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setEditingMemberUid(null)}
                          className="px-3.5 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-bold uppercase"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={savingMemberUid === adm.userId}
                          onClick={() => handleSaveMemberPermissions(adm)}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-white text-xs font-extrabold uppercase disabled:opacity-50"
                        >
                          {savingMemberUid === adm.userId ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                          Save Permissions
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Admin Activity Audit Log with Export & Clear Option */}
      <div className="bg-white dark:bg-[#1B1317] border-[3px] site-ink-border dark:border-zinc-600 site-card-radius overflow-hidden shadow-[0_10px_0_var(--ink-color)]">
        <div className="px-6 py-4 border-b-2 site-ink-border dark:border-zinc-700 site-surface-bg dark:bg-[#241A1F] flex flex-wrap items-center justify-between gap-4">
          <h3 className="font-poster text-2xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100">
            Admin Activity Audit Log ({activityLogs.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={activityLogs.length === 0}
              onClick={handleExportLogs}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-90 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              disabled={activityLogs.length === 0 || clearingActivityLogs}
              onClick={() => setConfirmClearActivityLogs(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 site-btn-radius border-2 border-rose-600 bg-white dark:bg-[#1B1317] text-rose-700 dark:text-rose-400 text-xs font-extrabold uppercase hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50"
            >
              {clearingActivityLogs ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Trash2 className="w-3.5 h-3.5" />
              )}
              Clear Logs
            </button>
          </div>
        </div>

        {activityLogs.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-600 dark:text-zinc-400">
            No administrative actions logged yet.
          </div>
        ) : (
          <div className="divide-y divide-zinc-900/15 dark:divide-zinc-700">
            {activityLogs.map((entry) => (
              <div
                key={entry.id}
                className="px-6 py-4 flex flex-wrap items-start justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-white/5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs font-extrabold uppercase">
                    <span className="site-accent-text">{entry.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-zinc-900 dark:text-zinc-100">{entry.action}</span>
                  </div>
                  <p className="text-sm text-zinc-700 dark:text-zinc-300 mt-0.5">
                    {entry.summary}
                  </p>
                  <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400 mt-0.5">
                    By {entry.actorEmail}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono text-xs text-zinc-600 dark:text-zinc-400 tabular-nums whitespace-nowrap">
                    {entry.createdAt ? entry.createdAt.toLocaleString() : '—'}
                  </span>
                  <button
                    type="button"
                    disabled={deletingActivityLogId === entry.id}
                    onClick={() => handleDeleteSingleActivityLog(entry)}
                    title="Delete this log entry"
                    className="p-1.5 site-btn-radius border border-rose-600/60 bg-white dark:bg-[#1B1317] text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-50"
                  >
                    {deletingActivityLogId === entry.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmClearActivityLogs}
        variant="danger"
        title={`Clear All ${activityLogs.length} Admin Activity Logs?`}
        description="This permanently deletes all recorded admin activity audit log entries from Firestore."
        confirmLabel="Clear All Logs"
        onConfirm={handleConfirmClearActivityLogs}
        onCancel={() => setConfirmClearActivityLogs(false)}
      />
    </div>
  );
};
