import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  Loader2,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  clearAdminLoginUsers,
  deleteAdminLoginUser,
  fetchAdminLoginUsers,
  type AdminLoginUserEntry,
  type AdminLoginUsersResponse,
} from '../../services/firestoreService';

type ProviderFilter = 'all' | 'google' | 'discord_oauth' | 'discord_lookup';

function escapeCsvCell(raw: string | number | null | undefined): string {
  const str = String(raw ?? '');
  const formulaSafe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

function formatProviderLabel(provider: AdminLoginUserEntry['provider']): string {
  switch (provider) {
    case 'google':
      return 'Google';
    case 'discord_oauth':
      return 'Discord OAuth';
    case 'discord_lookup':
      return 'Discord Server ID';
  }
}

export const LoginUsersPanel: React.FC<{ canClearAll?: boolean }> = ({ canClearAll = false }) => {
  const [data, setData] = useState<AdminLoginUsersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const loadLoginUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminLoginUsers();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load login users.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLoginUsers();
  }, [loadLoginUsers]);

  const filteredUsers = useMemo(() => {
    const users = data?.users || [];
    const q = searchTerm.trim().toLowerCase();
    return users.filter((u) => {
      if (providerFilter !== 'all' && u.provider !== providerFilter) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.providerUserId.toLowerCase().includes(q) ||
        (u.linkedMinecraftName || '').toLowerCase().includes(q) ||
        u.lastPath.toLowerCase().includes(q)
      );
    });
  }, [data, searchTerm, providerFilter]);

  const handleDeleteUser = async (user: AdminLoginUserEntry) => {
    setDeletingId(user.id);
    setError(null);
    setStatusMessage(null);
    try {
      await deleteAdminLoginUser(user.id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              users: prev.users.filter((u) => u.id !== user.id),
            }
          : prev
      );
      setStatusMessage(`Removed login record for ${user.displayName}.`);
      await loadLoginUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete login user record.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleClearAll = async () => {
    if (!confirmClearAll) {
      setConfirmClearAll(true);
      return;
    }
    setClearingAll(true);
    setError(null);
    setStatusMessage(null);
    try {
      const cleared = await clearAdminLoginUsers();
      setConfirmClearAll(false);
      setStatusMessage(`Cleared ${cleared} login user records.`);
      await loadLoginUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear login user history.');
    } finally {
      setClearingAll(false);
    }
  };

  const handleExportCsv = () => {
    const rows = filteredUsers;
    if (rows.length === 0) return;
    const headers = [
      'Display Name',
      'Username',
      'Provider',
      'Email',
      'Provider User ID',
      'Role',
      'Linked Minecraft IGN',
      'Edition',
      'Login Count',
      'First Login',
      'Last Login',
      'Last Page',
    ];
    const csvLines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((u) =>
        [
          u.displayName,
          u.username,
          formatProviderLabel(u.provider),
          u.email,
          u.providerUserId,
          u.role,
          u.linkedMinecraftName || '',
          u.linkedEdition || '',
          u.loginCount,
          u.firstLoginAt,
          u.lastLoginAt,
          u.lastPath,
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tamilulagam-login-users-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const counts = data?.counts || {
    total: 0,
    google: 0,
    discordOAuth: 0,
    discordLookup: 0,
    admins: 0,
    linkedMinecraft: 0,
  };

  const cardClass =
    'bg-white dark:bg-[#1B1317] border-[3px] site-ink-border dark:border-zinc-600 site-card-radius p-5 sm:p-6 shadow-[0_8px_0_var(--ink-color)]';

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className={cardClass}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.14em] site-accent-text">
              <Users className="w-4 h-4" />
              <span>Authenticated Accounts Directory</span>
            </div>
            <h2 className="font-poster text-3xl sm:text-4xl font-extrabold uppercase leading-none">
              LOGIN USER LIST
            </h2>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
              View every Google, Discord OAuth, and Discord Server Member user who signed into the portal, their login frequency, and linked Minecraft accounts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadLoginUsers()}
              disabled={loading}
              className="cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredUsers.length === 0}
              className="cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            {canClearAll && counts.total > 0 && (
              confirmClearAll ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={clearingAll}
                    onClick={() => void handleClearAll()}
                    className="cursor-pointer px-3 py-2 site-btn-radius bg-rose-600 hover:bg-rose-700 border-2 site-ink-border text-xs font-extrabold uppercase text-white"
                  >
                    {clearingAll ? 'Clearing...' : 'Confirm Clear All'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="cursor-pointer px-3 py-2 site-btn-radius border-2 site-ink-border text-xs font-bold uppercase"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 text-xs font-extrabold uppercase text-rose-700 dark:text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear List
                </button>
              )
            )}
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 rounded-2xl p-3">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Total Users
            </p>
            <p className="font-poster text-3xl font-extrabold mt-0.5 tabular-nums">{counts.total}</p>
          </div>
          <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 rounded-2xl p-3">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Google Sign-Ins
            </p>
            <p className="font-poster text-3xl font-extrabold mt-0.5 tabular-nums text-emerald-700 dark:text-emerald-400">
              {counts.google}
            </p>
          </div>
          <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 rounded-2xl p-3">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Discord Logins
            </p>
            <p className="font-poster text-3xl font-extrabold mt-0.5 tabular-nums text-indigo-600 dark:text-indigo-400">
              {counts.discordOAuth + counts.discordLookup}
            </p>
          </div>
          <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 rounded-2xl p-3">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Linked Minecraft
            </p>
            <p className="font-poster text-3xl font-extrabold mt-0.5 tabular-nums text-amber-600 dark:text-amber-400">
              {counts.linkedMinecraft}
            </p>
          </div>
          <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 rounded-2xl p-3 col-span-2 sm:col-span-1">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Admins &amp; Owner
            </p>
            <p className="font-poster text-3xl font-extrabold mt-0.5 tabular-nums">{counts.admins}</p>
          </div>
        </div>

        {/* Search + Filter */}
        <div className="mt-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search name, email, Discord ID, or Minecraft IGN..."
              className="w-full pl-10 pr-4 py-2.5 site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 rounded-xl text-sm font-semibold focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All (${counts.total})` },
                { id: 'google', label: `Google (${counts.google})` },
                { id: 'discord_oauth', label: `Discord OAuth (${counts.discordOAuth})` },
                { id: 'discord_lookup', label: `Server Lookup (${counts.discordLookup})` },
              ] as Array<{ id: ProviderFilter; label: string }>
            ).map((tab) => {
              const active = providerFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setProviderFilter(tab.id)}
                  className={`cursor-pointer px-3 py-1.5 site-btn-radius border-2 text-xs font-extrabold uppercase tracking-wider transition-colors ${
                    active
                      ? 'site-accent-bg site-ink-border text-white'
                      : 'bg-white dark:bg-[#241A1F] border-zinc-900/20 dark:border-zinc-600 text-zinc-700 dark:text-zinc-300'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {statusMessage && (
          <div className="mt-4 rounded-xl border-2 border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-xl border-2 border-rose-700 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs font-bold text-rose-800 dark:text-rose-200">
            {error}
          </div>
        )}
      </div>

      {/* Users Table / Cards */}
      <div className={cardClass}>
        {loading && !data ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-sm font-bold text-zinc-500">
            <Loader2 className="w-6 h-6 animate-spin site-accent-text" />
            <span>Loading login user history...</span>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <UserCheck className="w-8 h-8 mx-auto site-accent-text opacity-70" />
            <p className="font-poster text-2xl font-extrabold uppercase">No Matching Login Users</p>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
              {counts.total === 0
                ? 'Signed-in Google and Discord accounts will appear here automatically as players sign in.'
                : 'Try clearing your search term or switching the provider filter.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b-2 border-zinc-900/15 dark:border-zinc-700 text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  <th className="py-3 pr-4">User</th>
                  <th className="py-3 pr-4">Method</th>
                  <th className="py-3 pr-4">Email / Account ID</th>
                  <th className="py-3 pr-4">Minecraft Link</th>
                  <th className="py-3 pr-4">Role</th>
                  <th className="py-3 pr-4">Logins</th>
                  <th className="py-3 pr-4">Last Login</th>
                  <th className="py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-900/10 dark:divide-zinc-800 text-xs sm:text-sm">
                {filteredUsers.map((entry) => {
                  const isStaff = entry.role === 'owner' || entry.role === 'admin';
                  return (
                    <tr key={entry.id} className="hover:bg-zinc-50/70 dark:hover:bg-[#241A1F]/60">
                      <td className="py-3.5 pr-4">
                        <div className="flex items-center gap-3 min-w-[180px]">
                          {entry.avatarUrl ? (
                            <img
                              src={entry.avatarUrl}
                              alt={entry.displayName}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 rounded-full object-cover border-2 site-ink-border shrink-0 bg-zinc-200"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full site-accent-bg text-white flex items-center justify-center font-poster text-sm font-extrabold uppercase border-2 site-ink-border shrink-0">
                              {entry.displayName.slice(0, 2)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-extrabold truncate">{entry.displayName}</p>
                            <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                              {entry.username ? `@${entry.username}` : entry.providerUserId}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 pr-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider border ${
                            entry.provider === 'google'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-700'
                              : entry.provider === 'discord_oauth'
                              ? 'bg-indigo-50 text-indigo-800 border-indigo-300 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-700'
                              : 'bg-sky-50 text-sky-800 border-sky-300 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-700'
                          }`}
                        >
                          {formatProviderLabel(entry.provider)}
                        </span>
                      </td>

                      <td className="py-3.5 pr-4">
                        <div className="max-w-[220px] truncate font-mono text-xs text-zinc-700 dark:text-zinc-300">
                          {entry.email || entry.providerUserId}
                        </div>
                      </td>

                      <td className="py-3.5 pr-4 whitespace-nowrap">
                        {entry.linkedMinecraftName ? (
                          <div className="inline-flex items-center gap-2">
                            <img
                              src={`https://mc-heads.net/avatar/${encodeURIComponent(
                                entry.linkedMinecraftName
                              )}/24`}
                              alt={entry.linkedMinecraftName}
                              referrerPolicy="no-referrer"
                              className="w-5 h-5 rounded border border-zinc-900/20"
                            />
                            <span className="font-extrabold">{entry.linkedMinecraftName}</span>
                            {entry.linkedEdition && (
                              <span className="text-[10px] font-bold uppercase text-zinc-500">
                                ({entry.linkedEdition})
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-zinc-400">Not linked</span>
                        )}
                      </td>

                      <td className="py-3.5 pr-4 whitespace-nowrap">
                        {isStaff ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 text-[11px] font-extrabold uppercase">
                            {entry.role === 'owner' ? (
                              <ShieldCheck className="w-3 h-3" />
                            ) : (
                              <Shield className="w-3 h-3" />
                            )}
                            {entry.role}
                          </span>
                        ) : (
                          <span className="text-xs font-bold uppercase text-zinc-500 dark:text-zinc-400">
                            Player
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 pr-4 font-mono font-extrabold tabular-nums">
                        {entry.loginCount}×
                      </td>

                      <td className="py-3.5 pr-4 whitespace-nowrap">
                        <p className="text-xs font-bold">
                          {new Date(entry.lastLoginAt).toLocaleString()}
                        </p>
                        <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                          {entry.lastPath}
                        </p>
                      </td>

                      <td className="py-3.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={deletingId === entry.id}
                          onClick={() => void handleDeleteUser(entry)}
                          aria-label={`Remove ${entry.displayName}`}
                          className="cursor-pointer disabled:opacity-50 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-xs font-bold"
                        >
                          {deletingId === entry.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
