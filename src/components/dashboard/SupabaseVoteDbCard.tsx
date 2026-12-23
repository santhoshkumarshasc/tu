import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Database, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { auth } from '../../firebase';

interface StoreHealthSummary {
  status: 'verified' | 'legacy' | 'backup_recovered' | 'corrupted' | 'empty';
  hasPrimary: boolean;
  hasBackup: boolean;
  sizeBytes: number;
  updatedAt: string | null;
}

interface PollStorageStatusView {
  storage: string;
  integrityOk: boolean;
  pollsCount: number;
  activeCount: number;
  closedCount: number;
  draftCount: number;
  archivedCount: number;
  protectedCount: number;
  totalVotes: number;
  recentEventsCount: number;
  pollsStore: StoreHealthSummary | null;
  votesStore: StoreHealthSummary | null;
  error?: string;
}

interface SupabaseVoteDbCardProps {
  onSynced?: () => void | Promise<void>;
}

export const SupabaseVoteDbCard: React.FC<SupabaseVoteDbCardProps> = ({ onSynced }) => {
  const [status, setStatus] = useState<PollStorageStatusView | null>(null);
  const [checking, setChecking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const checkStatus = useCallback(async () => {
    const caller = auth.currentUser;
    if (!caller) return;
    setChecking(true);
    setNotice(null);
    try {
      const token = await caller.getIdToken();
      const resp = await fetch('/api/admin/polls/storage-status', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await resp.json()) as PollStorageStatusView & { ok?: boolean };
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'Could not check server poll storage status.');
      }
      setStatus(json);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to check server poll storage status.',
      });
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkStatus();
  }, [checkStatus]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setNotice(null);
    try {
      await onSynced?.();
      await checkStatus();
      setNotice({
        type: 'ok',
        text: 'Live polls, vote tallies, and storage checksums refreshed.',
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Refresh failed.',
      });
    } finally {
      setRefreshing(false);
    }
  };

  const badgeLabel = !status
    ? 'Checking...'
    : status.integrityOk
      ? 'Healthy & Verified'
      : 'Check Integrity';

  const badgeClass =
    !status || status.integrityOk
      ? 'bg-emerald-100 dark:bg-emerald-950/60 border-emerald-400 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
      : 'bg-amber-100 dark:bg-amber-950/60 border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200';

  const backupSummary = status
    ? [
        status.pollsStore?.hasBackup ? 'polls backup OK' : 'polls backup pending',
        status.votesStore?.hasBackup ? 'votes backup OK' : 'votes ready',
      ].join(' · ')
    : '';

  return (
    <div
      data-testid="supabase-vote-db-card"
      className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-4 sm:p-5 shadow-[0_6px_0_var(--ink-color)] space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-emerald-700 border-2 site-ink-border flex items-center justify-center text-white shrink-0">
            <Database className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-poster text-lg sm:text-xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-none">
                Poll &amp; Vote Server Storage
              </h3>
              <span
                className={`inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full border ${badgeClass}`}
              >
                {status?.integrityOk ? <ShieldCheck className="w-3 h-3" /> : null}
                {badgeLabel}
              </span>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 truncate">
              {status
                ? `${status.pollsCount} poll${status.pollsCount === 1 ? '' : 's'} (${status.protectedCount} protected) · ${status.totalVotes.toLocaleString()} saved vote${status.totalVotes === 1 ? '' : 's'} · ${backupSummary}`
                : 'SHA-256 checksummed server storage with automatic shadow backups.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={checking}
            onClick={() => void checkStatus()}
            className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-[11px] font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-85 disabled:opacity-50"
          >
            {checking ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
            Check Status
          </button>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
            className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-[11px] font-extrabold uppercase text-white hover:opacity-90 disabled:opacity-40"
          >
            {refreshing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Database className="w-3 h-3" />}
            Refresh Polls
          </button>
        </div>
      </div>

      {status?.error && (
        <p className="text-xs font-semibold text-amber-900 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-lg px-3 py-2">
          {status.error}
        </p>
      )}

      {notice && (
        <div
          className={`rounded-lg border px-3 py-2 text-xs font-bold flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
              : 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : null}
          <span>{notice.text}</span>
        </div>
      )}
    </div>
  );
};
