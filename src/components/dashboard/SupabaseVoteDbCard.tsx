import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Database, Loader2, RefreshCw } from 'lucide-react';
import { auth } from '../../firebase';

interface SupabaseStatusView {
  configured: boolean;
  reachable: boolean;
  tablesReady: boolean;
  keyType: 'secret' | 'publishable' | 'unset';
  host: string;
  rowCount: number | null;
  localVoteCount: number;
  error?: string;
}

interface SupabaseVoteDbCardProps {
  onSynced?: () => void | Promise<void>;
}

export const SupabaseVoteDbCard: React.FC<SupabaseVoteDbCardProps> = ({ onSynced }) => {
  const [status, setStatus] = useState<SupabaseStatusView | null>(null);
  const [checking, setChecking] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const checkStatus = useCallback(async () => {
    const caller = auth.currentUser;
    if (!caller) return;
    setChecking(true);
    try {
      const token = await caller.getIdToken();
      const resp = await fetch('/api/admin/polls/supabase-status', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await resp.json()) as SupabaseStatusView & { ok?: boolean };
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'Could not check Supabase voting database status.');
      }
      setStatus(json);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to check Supabase status.',
      });
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void checkStatus();
  }, [checkStatus]);

  const handleSync = async () => {
    const caller = auth.currentUser;
    if (!caller) return;
    setSyncing(true);
    setNotice(null);
    try {
      const token = await caller.getIdToken();
      const resp = await fetch('/api/admin/polls/supabase-sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        addedVotes?: number;
        updatedVotes?: number;
        pushedVotes?: number;
        error?: string;
      };
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'Sync failed.');
      }
      setNotice({
        type: 'ok',
        text: `Synced! Pulled ${json.addedVotes ?? 0} new / ${json.updatedVotes ?? 0} updated, pushed ${json.pushedVotes ?? 0} vote(s) to Supabase.`,
      });
      await onSynced?.();
      await checkStatus();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Supabase sync failed.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const badgeLabel = !status
    ? 'Checking...'
    : !status.configured
      ? 'Not Configured'
      : status.tablesReady
        ? 'Connected & Ready'
        : status.reachable
          ? 'Schema Needed'
          : 'Unreachable';

  const badgeClass = status?.tablesReady
    ? 'bg-emerald-100 dark:bg-emerald-950/60 border-emerald-400 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
    : 'bg-amber-100 dark:bg-amber-950/60 border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200';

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
                Supabase Voting Database
              </h3>
              <span
                className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full border ${badgeClass}`}
              >
                {badgeLabel}
              </span>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1 truncate">
              {status?.host
                ? `${status.host} · ${
                    status.rowCount !== null
                      ? `${status.rowCount.toLocaleString()} Supabase votes`
                      : `${status.localVoteCount.toLocaleString()} local votes`
                  } · Key: ${status.keyType}`
                : 'Persistent PostgreSQL voting storage via Supabase REST API.'}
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
            disabled={syncing || !status?.tablesReady}
            onClick={() => void handleSync()}
            className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-[11px] font-extrabold uppercase text-white hover:opacity-90 disabled:opacity-40"
          >
            {syncing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Database className="w-3 h-3" />}
            Sync Votes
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
