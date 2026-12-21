import React, { useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Loader2,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  ADMIN_PERMISSION_META,
  ADMIN_ROLE_PRESETS,
  DEFAULT_REVIEWER_PERMISSIONS,
  isBootstrappedAdminEmail,
  resolveAdminPermissions,
  type AdminPermissionKey,
  type AdminPermissions,
  type CustomAdminAccount,
} from '../../types';
import {
  createCustomAdminAccount,
  deleteCustomAdminAccount,
  updateCustomAdminAccount,
} from '../../services/firestoreService';
import { ConfirmDialog } from '../ConfirmDialog';

interface CustomAdminsCardProps {
  currentUser: User;
  customAdmins: CustomAdminAccount[];
}

const PermMatrix: React.FC<{
  value: AdminPermissions;
  onChange: (next: AdminPermissions) => void;
}> = ({ value, onChange }) => {
  const toggle = (key: AdminPermissionKey) => {
    const next = { ...value, [key]: !value[key] };
    if (!Object.values(next).some(Boolean)) return;
    onChange(next);
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
      {ADMIN_PERMISSION_META.map((meta) => {
        const active = Boolean(value[meta.key]);
        return (
          <label
            key={meta.key}
            className={`flex items-center gap-2 px-2.5 py-2 site-btn-radius border-2 cursor-pointer text-xs font-bold transition-colors ${
              active
                ? 'site-surface-bg dark:bg-[#2A1D24] site-ink-border dark:border-zinc-400'
                : 'bg-white dark:bg-[#1B1317] border-zinc-900/15 dark:border-zinc-700 opacity-75 hover:opacity-100'
            }`}
          >
            <input
              type="checkbox"
              checked={active}
              onChange={() => toggle(meta.key)}
              className="w-4 h-4 accent-emerald-600 shrink-0"
            />
            <span className="truncate">{meta.label}</span>
          </label>
        );
      })}
    </div>
  );
};

export const CustomAdminsCard: React.FC<CustomAdminsCardProps> = ({
  currentUser,
  customAdmins,
}) => {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [roleLabel, setRoleLabel] = useState('Custom Admin');
  const [status, setStatus] = useState<'active' | 'disabled'>('active');
  const [notes, setNotes] = useState('');
  const [perms, setPerms] = useState<AdminPermissions>({ ...DEFAULT_REVIEWER_PERMISSIONS });
  const [creating, setCreating] = useState(false);

  const [editingEmail, setEditingEmail] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    displayName: string;
    roleLabel: string;
    status: 'active' | 'disabled';
    notes: string;
    permissions: AdminPermissions;
  } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CustomAdminAccount | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setCreating(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      await createCustomAdminAccount({
        email: cleanEmail,
        displayName,
        roleLabel,
        status,
        notes,
        permissions: perms,
      });
      setEmail('');
      setDisplayName('');
      setNotes('');
      setStatus('active');
      setBanner({
        type: 'success',
        text: `Created custom admin account for ${cleanEmail}. They can sign in directly with Google to access the Admin Panel.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to create custom admin account.',
      });
    } finally {
      setCreating(false);
    }
  };

  const startEdit = (acc: CustomAdminAccount) => {
    if (editingEmail === acc.email) {
      setEditingEmail(null);
      setEditDraft(null);
      return;
    }
    setEditingEmail(acc.email);
    setEditDraft({
      displayName: acc.displayName,
      roleLabel: acc.roleLabel,
      status: acc.status,
      notes: acc.notes,
      permissions: resolveAdminPermissions(acc.permissions, true),
    });
  };

  const saveEdit = async (accEmail: string) => {
    if (!editDraft) return;
    setBanner(null);
    setSavingEdit(true);
    try {
      await updateCustomAdminAccount({
        email: accEmail,
        ...editDraft,
      });
      setEditingEmail(null);
      setEditDraft(null);
      setBanner({ type: 'success', text: `Updated custom admin account ${accEmail}.` });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update custom admin account.',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const toggleStatus = async (acc: CustomAdminAccount) => {
    setBanner(null);
    try {
      const nextStatus = acc.status === 'active' ? 'disabled' : 'active';
      await updateCustomAdminAccount({
        email: acc.email,
        displayName: acc.displayName,
        roleLabel: acc.roleLabel,
        status: nextStatus,
        notes: acc.notes,
        permissions: acc.permissions,
      });
      setBanner({
        type: 'success',
        text: `${acc.email} is now ${nextStatus}.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to change account status.',
      });
    }
  };

  const inputClass =
    'w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600';
  const labelClass =
    'block text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1';

  return (
    <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-6 shadow-[0_6px_0_var(--ink-color)] space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-none flex items-center gap-2">
            <UserPlus className="w-6 h-6 site-accent-text shrink-0" />
            Create Custom Admin Account
          </h3>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Pre-approve any Google account email with a custom name, role label, and exact permissions—no Firebase UID or expiring invite link required.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
          <ShieldCheck className="w-4 h-4" />
          Google Sign-In Verified
        </span>
      </div>

      {banner && (
        <div
          className={`site-btn-radius border-2 px-4 py-3 text-xs sm:text-sm font-bold flex items-center justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-600 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-600 text-rose-900 dark:text-rose-200'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {banner.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
            {banner.text}
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="underline text-xs shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <form
        onSubmit={handleCreate}
        className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-4 sm:p-5 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className={labelClass}>Google Email Address *</label>
            <input
              type="email"
              required
              maxLength={200}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="newadmin@gmail.com"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Display Name</label>
            <input
              type="text"
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Karthik"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Custom Role Label *</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={60}
              value={roleLabel}
              onChange={(e) => setRoleLabel(e.target.value)}
              placeholder="e.g. Head Moderator"
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Initial Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as 'active' | 'disabled')}
              className={inputClass}
            >
              <option value="active">Active (Ready to Sign In)</option>
              <option value="disabled">Disabled (Suspended)</option>
            </select>
          </div>
        </div>

        <div>
          <label className={labelClass}>Internal Notes (Optional)</label>
          <input
            type="text"
            maxLength={300}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Manages Season 1 events and website theme"
            className={inputClass}
          />
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-extrabold uppercase tracking-wider site-accent-text">
              Role Presets &amp; Granular Permissions
            </span>
            <div className="flex flex-wrap gap-1.5">
              {ADMIN_ROLE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setRoleLabel(preset.roleLabel);
                    setPerms({ ...preset.permissions });
                  }}
                  className="px-2.5 py-1 site-btn-radius border site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[10px] font-extrabold uppercase hover:opacity-85"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <PermMatrix value={perms} onChange={setPerms} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
            Accounts use verified Google Sign-In—no password is stored or exposed in the database.
          </p>
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-2 px-5 py-2.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 transition-transform disabled:opacity-50 whitespace-nowrap"
          >
            {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            {creating ? 'Creating Account...' : 'Create Admin Account'}
          </button>
        </div>
      </form>

      {/* Existing Custom Admin Accounts List */}
      <div className="space-y-2.5">
        <h4 className="text-xs font-extrabold uppercase tracking-wider text-zinc-600 dark:text-zinc-400">
          Custom Admin Accounts ({customAdmins.length})
        </h4>

        {customAdmins.length === 0 ? (
          <div className="site-surface-bg dark:bg-[#241A1F] border-2 border-dashed site-ink-border dark:border-zinc-600 site-card-radius p-5 text-center text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">
            No custom admin accounts created yet. Add an email above to grant instant Admin Panel access on Google Sign-In.
          </div>
        ) : (
          <div className="divide-y divide-zinc-900/15 dark:divide-zinc-700 site-card-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] overflow-hidden">
            {customAdmins.map((acc) => {
              const isSelf = (currentUser.email || '').toLowerCase() === acc.email;
              const isPrimaryOwner = isBootstrappedAdminEmail(acc.email);
              const isEditing = editingEmail === acc.email;
              const grantedCount = ADMIN_PERMISSION_META.filter(
                (m) => acc.permissions[m.key]
              ).length;

              return (
                <div key={acc.email} className="p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-zinc-900 dark:text-zinc-100">
                          {acc.displayName || acc.email}
                        </span>
                        <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                          {acc.email}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-extrabold uppercase site-accent-text">
                          {acc.roleLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-mono text-[11px] font-extrabold uppercase ${
                            acc.status === 'active'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {acc.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                        {grantedCount}/7 Permissions
                        {acc.notes ? ` · ${acc.notes}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isSelf && !isPrimaryOwner}
                        onClick={() => startEdit(acc)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] font-bold uppercase disabled:opacity-40"
                      >
                        <Edit3 className="w-3 h-3" />
                        {isEditing ? 'Close' : 'Edit'}
                      </button>
                      {!isSelf && !isPrimaryOwner && (
                        <>
                          <button
                            type="button"
                            onClick={() => toggleStatus(acc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border border-amber-600 bg-white dark:bg-[#1B1317] text-amber-700 dark:text-amber-400 font-bold uppercase"
                          >
                            {acc.status === 'active' ? (
                              <>
                                <UserX className="w-3 h-3" /> Disable
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3 h-3" /> Enable
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(acc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius border border-rose-600 bg-white dark:bg-[#1B1317] text-rose-700 dark:text-rose-400 font-bold uppercase"
                          >
                            <Trash2 className="w-3 h-3" />
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {isEditing && editDraft && (
                    <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-btn-radius p-4 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <input
                          type="text"
                          value={editDraft.displayName}
                          onChange={(e) =>
                            setEditDraft({ ...editDraft, displayName: e.target.value })
                          }
                          placeholder="Display Name"
                          className={inputClass}
                        />
                        <input
                          type="text"
                          value={editDraft.roleLabel}
                          onChange={(e) =>
                            setEditDraft({ ...editDraft, roleLabel: e.target.value })
                          }
                          placeholder="Role Label"
                          className={inputClass}
                        />
                        <select
                          value={editDraft.status}
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              status: e.target.value as 'active' | 'disabled',
                            })
                          }
                          className={inputClass}
                        >
                          <option value="active">Active</option>
                          <option value="disabled">Disabled</option>
                        </select>
                      </div>
                      <input
                        type="text"
                        value={editDraft.notes}
                        onChange={(e) => setEditDraft({ ...editDraft, notes: e.target.value })}
                        placeholder="Internal notes"
                        className={inputClass}
                      />
                      <PermMatrix
                        value={editDraft.permissions}
                        onChange={(permissions) => setEditDraft({ ...editDraft, permissions })}
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingEmail(null);
                            setEditDraft(null);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 site-btn-radius border site-ink-border dark:border-zinc-600 font-bold uppercase"
                        >
                          <X className="w-3.5 h-3.5" /> Cancel
                        </button>
                        <button
                          type="button"
                          disabled={savingEdit}
                          onClick={() => saveEdit(acc.email)}
                          className="inline-flex items-center gap-1.5 px-4 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-white font-extrabold uppercase disabled:opacity-50"
                        >
                          {savingEdit ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                          Save Changes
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

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Custom Admin Account?"
        description={`Remove Admin Panel access for ${deleteTarget?.email || ''}? They will immediately lose admin access on their next request.`}
        confirmLabel="Delete Account"
        variant="danger"
        loading={deleting}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            await deleteCustomAdminAccount(deleteTarget.email);
            setBanner({
              type: 'success',
              text: `Deleted custom admin account ${deleteTarget.email}.`,
            });
            setDeleteTarget(null);
          } catch (err) {
            setBanner({
              type: 'error',
              text: err instanceof Error ? err.message : 'Unable to delete account.',
            });
            setDeleteTarget(null);
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
};
