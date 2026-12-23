import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Download,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { auth } from '../../firebase';
import { downloadTextFile, formatBytes } from '../../utils/adminDataTools';

interface StoreHealthEntry {
  id: string;
  label: string;
  fileName: string;
  status: 'verified' | 'legacy' | 'backup_recovered' | 'corrupted' | 'empty';
  integrityOk: boolean;
  hasPrimary: boolean;
  hasBackup: boolean;
  sizeBytes: number;
  backupSizeBytes: number;
  permissionsMode: string;
  updatedAt: string | null;
  summary: string;
}

interface DataStoreHealthResponse {
  ok: boolean;
  stores: StoreHealthEntry[];
  summary: {
    totalStores: number;
    activeStores: number;
    verifiedCount: number;
    backupProtectedCount: number;
    corruptedCount: number;
    totalBytes: number;
  };
  supabaseConfigured?: boolean;
  supabaseCloudReady?: boolean;
  upgradedCount?: number;
  recoveredCount?: number;
  supabaseMirroredKeys?: string[];
  error?: string;
}

async function getAdminAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified administrator sign-in is required.');
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
  };
}

const STATUS_BADGE: Record<
  StoreHealthEntry['status'],
  { label: string; className: string }
> = {
  verified: {
    label: 'SHA-256 Verified',
    className:
      'bg-emerald-100 text-emerald-900 border-emerald-700/40 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-700',
  },
  backup_recovered: {
    label: 'Auto-Recovered',
    className:
      'bg-amber-100 text-amber-900 border-amber-700/40 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700',
  },
  legacy: {
    label: 'Legacy Format',
    className:
      'bg-sky-100 text-sky-900 border-sky-700/40 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-700',
  },
  corrupted: {
    label: 'Needs Repair',
    className:
      'bg-rose-100 text-rose-900 border-rose-700/40 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-700',
  },
  empty: {
    label: 'Standby',
    className:
      'bg-zinc-100 text-zinc-700 border-zinc-400/50 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-600',
  },
};

export const ServerDataStoreCard: React.FC = () => {
  const [data, setData] = useState<DataStoreHealthResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [verifying, setVerifying] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/datastore/health', { headers });
      const json = (await resp.json().catch(() => ({}))) as DataStoreHealthResponse;
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'Unable to load server data store health.');
      }
      setData(json);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to check server data store.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const handleVerifyAndBackup = async () => {
    setVerifying(true);
    setFeedback(null);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/datastore/verify-and-backup', {
        method: 'POST',
        headers,
      });
      const json = (await resp.json().catch(() => ({}))) as DataStoreHealthResponse;
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'Unable to verify server data stores.');
      }
      setData(json);
      const parts: string[] = [];
      if ((json.upgradedCount ?? 0) > 0) {
        parts.push(`upgraded ${json.upgradedCount} store(s) to SHA-256 envelopes`);
      } else {
        parts.push('verified all active stores and refreshed .bak shadow backups');
      }
      if ((json.recoveredCount ?? 0) > 0) {
        parts.push(`recovered ${json.recoveredCount} file(s) from backup`);
      }
      if (json.supabaseMirroredKeys && json.supabaseMirroredKeys.length > 0) {
        parts.push(`mirrored ${json.supabaseMirroredKeys.length} snapshots to Supabase`);
      }
      setFeedback({
        type: 'ok',
        text: `Data Store Check Complete: ${parts.join(', ')}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Verification failed.',
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleExportSnapshot = async () => {
    setExporting(true);
    setFeedback(null);
    try {
      const headers = await getAdminAuthHeaders();
      const resp = await fetch('/api/admin/datastore/export', { headers });
      const json = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        exportedAt?: string;
        sha256?: string;
        stores?: Record<string, unknown>;
      };
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'Unable to export server data snapshot.');
      }
      const dateStamp = new Date().toISOString().slice(0, 10);
      downloadTextFile(
        `tamil-ulagam-server-datastore-${dateStamp}.json`,
        JSON.stringify(
          {
            exportedAt: json.exportedAt,
            sha256: json.sha256,
            stores: json.stores,
          },
          null,
          2
        ),
        'application/json'
      );
      setFeedback({
        type: 'ok',
        text: 'Exported secret-redacted server datastore snapshot with SHA-256 digest.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Export failed.',
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 sm:p-6 shadow-[0_6px_0_var(--ink-color)] space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <HardDrive className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-none">
              Resilient Server Data Store
            </h3>
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1.5">
            Atomic disk writes with SHA-256 integrity verification, rolling <code className="font-mono">.bak</code> auto-recovery, strict <code className="font-mono">0600</code> permissions, and optional Supabase cloud snapshots.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 site-btn-radius border px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider ${
              data?.supabaseCloudReady
                ? 'bg-emerald-100 text-emerald-900 border-emerald-700/40 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-700'
                : 'bg-zinc-100 text-zinc-700 border-zinc-400/50 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-600'
            }`}
          >
            <Cloud className="w-3.5 h-3.5 shrink-0" />
            {data?.supabaseCloudReady ? 'Cloud Mirror Ready' : 'Local + .bak Active'}
          </span>

          <button
            type="button"
            onClick={() => void loadHealth()}
            disabled={loading || verifying}
            className="inline-flex items-center gap-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3 py-1.5 text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-90 disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            Refresh
          </button>
        </div>
      </div>

      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="site-surface-bg dark:bg-[#241A1F] site-btn-radius border border-zinc-900/15 dark:border-zinc-700 p-3">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Active Stores
            </div>
            <div className="font-mono text-lg font-extrabold text-zinc-900 dark:text-zinc-100 mt-0.5 tabular-nums">
              {data.summary.activeStores} / {data.summary.totalStores}
            </div>
          </div>
          <div className="site-surface-bg dark:bg-[#241A1F] site-btn-radius border border-zinc-900/15 dark:border-zinc-700 p-3">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              SHA-256 Verified
            </div>
            <div className="font-mono text-lg font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
              {data.summary.verifiedCount}
            </div>
          </div>
          <div className="site-surface-bg dark:bg-[#241A1F] site-btn-radius border border-zinc-900/15 dark:border-zinc-700 p-3">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              .bak Protected
            </div>
            <div className="font-mono text-lg font-extrabold text-zinc-900 dark:text-zinc-100 mt-0.5 tabular-nums">
              {data.summary.backupProtectedCount}
            </div>
          </div>
          <div className="site-surface-bg dark:bg-[#241A1F] site-btn-radius border border-zinc-900/15 dark:border-zinc-700 p-3">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Disk Footprint
            </div>
            <div className="font-mono text-lg font-extrabold text-zinc-900 dark:text-zinc-100 mt-0.5 tabular-nums">
              {formatBytes(data.summary.totalBytes)}
            </div>
          </div>
        </div>
      )}

      {data && (
        <div className="divide-y divide-zinc-900/10 dark:divide-zinc-800 border border-zinc-900/15 dark:border-zinc-700 site-btn-radius overflow-hidden">
          {data.stores.map((store) => {
            const badge = STATUS_BADGE[store.status];
            return (
              <div
                key={store.id}
                className="p-3 sm:px-4 site-surface-bg dark:bg-[#241A1F] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100">
                      {store.label}
                    </span>
                    <span className={`inline-flex items-center site-btn-radius border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${badge.className}`}>
                      {badge.label}
                    </span>
                    {store.hasBackup && (
                      <span className="text-[10px] font-mono font-bold text-zinc-500 dark:text-zinc-400">
                        .bak ({formatBytes(store.backupSizeBytes)})
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-mono">{store.fileName}</span>
                    <span>·</span>
                    <span>{store.summary}</span>
                  </div>
                </div>

                <div className="flex items-center gap-3 text-xs font-mono text-zinc-600 dark:text-zinc-400 shrink-0">
                  <span>{formatBytes(store.sizeBytes)}</span>
                  <span title="File permissions mode">{store.permissionsMode}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-start gap-2 site-btn-radius border-2 px-3.5 py-2.5 text-xs font-bold ${
            feedback.type === 'ok'
              ? 'border-emerald-700 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
              : 'border-rose-700 bg-rose-50 text-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void handleVerifyAndBackup()}
          disabled={verifying || loading}
          className="inline-flex items-center gap-2 site-btn-radius border-2 site-ink-border bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 text-xs font-extrabold uppercase tracking-wider shadow-[0_3px_0_var(--ink-color)] disabled:opacity-50"
        >
          {verifying ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <ShieldCheck className="w-4 h-4" />
          )}
          Verify &amp; Backup Stores
        </button>

        <button
          type="button"
          onClick={() => void handleExportSnapshot()}
          disabled={exporting || loading}
          className="inline-flex items-center gap-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] hover:opacity-90 text-zinc-900 dark:text-zinc-100 px-4 py-2 text-xs font-extrabold uppercase tracking-wider shadow-[0_3px_0_var(--ink-color)] disabled:opacity-50"
        >
          {exporting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Download className="w-4 h-4" />
          )}
          Export Server Snapshot
        </button>
      </div>
    </div>
  );
};
