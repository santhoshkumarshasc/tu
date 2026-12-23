import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  CheckCircle2,
  CloudUpload,
  Database,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { RecruitmentConfig } from '../../types';
import {
  createCloudBackupSnapshot,
  deleteCloudBackupSnapshot,
  listCloudBackupSnapshots,
  listFirebaseStoreSnapshots,
  restoreCloudBackupSnapshot,
  syncServerStoresToFirebase,
  type CloudBackupRecord,
  type FirebasePublicLeaderboardCacheSummary,
  type FirebaseStoreSnapshotSummary,
} from '../../services/firestoreService';
import { formatFirestoreErrorMessage } from '../../firebase';
import { formatBytes } from '../../utils/adminDataTools';
import { buildBackupDiffSummary, MAX_FIRESTORE_SAFE_BYTES } from '../../utils/firebaseStorageTools';
import { ConfirmDialog } from '../ConfirmDialog';

interface FirebaseStorageVaultCardProps {
  config: RecruitmentConfig;
}

const STORE_LABELS: Record<string, string> = {
  'poll-votes': 'Poll Votes & Receipts',
  'login-users': 'Portal Login Users',
  'mc-leaderboard': 'Synced Leaderboard Stats',
  'verification-roster': 'Minecraft Verification Roster',
  'poll-alerts': 'Poll Discord Alert Config',
};

const KIND_LABELS: Record<CloudBackupRecord['kind'], { label: string; className: string }> = {
  manual: {
    label: 'Manual',
    className:
      'bg-emerald-100 text-emerald-900 border-emerald-700/40 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-700',
  },
  pre_restore: {
    label: 'Pre-Restore',
    className:
      'bg-amber-100 text-amber-900 border-amber-700/40 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700',
  },
  auto_checkpoint: {
    label: 'Auto',
    className:
      'bg-sky-100 text-sky-900 border-sky-700/40 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-700',
  },
};

export const FirebaseStorageVaultCard: React.FC<FirebaseStorageVaultCardProps> = ({ config }) => {
  const [snapshots, setSnapshots] = useState<FirebaseStoreSnapshotSummary[]>([]);
  const [publicLbCache, setPublicLbCache] = useState<FirebasePublicLeaderboardCacheSummary | null>(
    null
  );
  const [backups, setBackups] = useState<CloudBackupRecord[]>([]);
  const [dbLabel, setDbLabel] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [creatingBackup, setCreatingBackup] = useState<boolean>(false);
  const [restoring, setRestoring] = useState<boolean>(false);
  const [backupNote, setBackupNote] = useState<string>('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [selectedBackupId, setSelectedBackupId] = useState<string | null>(null);
  const [restoreSections, setRestoreSections] = useState({
    brand: true,
    smp: true,
    leaderboard: true,
    team: true,
    programs: true,
  });
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState<boolean>(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cloudMirrorRes, backupList] = await Promise.all([
        listFirebaseStoreSnapshots().catch(() => null),
        listCloudBackupSnapshots(25),
      ]);
      if (cloudMirrorRes) {
        setSnapshots(cloudMirrorRes.snapshots);
        setPublicLbCache(cloudMirrorRes.publicLeaderboardCache);
        setDbLabel(cloudMirrorRes.databaseId || cloudMirrorRes.projectId);
      }
      setBackups(backupList);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: formatFirestoreErrorMessage(err, 'Unable to load Firebase cloud storage vault.'),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectedBackup = useMemo(
    () => backups.find((b) => b.id === selectedBackupId) || null,
    [backups, selectedBackupId]
  );

  const selectedDiff = useMemo(() => {
    if (!selectedBackup) return null;
    return buildBackupDiffSummary(selectedBackup.configSnapshot, config);
  }, [selectedBackup, config]);

  const validChecksumCount = useMemo(
    () => snapshots.filter((s) => s.checksumValid).length,
    [snapshots]
  );

  const totalMirroredBytes = useMemo(
    () => snapshots.reduce((sum, s) => sum + (s.byteSize || 0), 0),
    [snapshots]
  );

  const handleSyncStores = async () => {
    setSyncing(true);
    setFeedback(null);
    try {
      const res = await syncServerStoresToFirebase();
      const parts = [`mirrored ${res.syncedStores.length} server store(s) to Firestore`];
      if (res.publicLeaderboardSynced) {
        parts.push('updated public leaderboard cloud cache');
      }
      setFeedback({
        type: 'ok',
        text: `Firebase Sync Complete: ${parts.join(' and ')}.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: formatFirestoreErrorMessage(err, 'Unable to mirror server stores to Firebase.'),
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleCreateBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingBackup(true);
    setFeedback(null);
    try {
      const created = await createCloudBackupSnapshot({
        config,
        note: backupNote || 'Manual cloud restore point',
        kind: 'manual',
      });
      setBackupNote('');
      setBackups((prev) => [created, ...prev]);
      setFeedback({
        type: 'ok',
        text: `Saved immutable Firebase restore point "${created.note}" (${formatBytes(created.byteSize)}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: formatFirestoreErrorMessage(err, 'Unable to save cloud backup snapshot.'),
      });
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!selectedBackup) return;
    const anySelected = Object.values(restoreSections).some(Boolean);
    if (!anySelected) {
      setConfirmRestoreOpen(false);
      setFeedback({ type: 'err', text: 'Select at least one section to restore.' });
      return;
    }
    setConfirmRestoreOpen(false);
    setRestoring(true);
    setFeedback(null);
    try {
      const res = await restoreCloudBackupSnapshot({
        backup: selectedBackup,
        currentConfig: config,
        sections: restoreSections,
      });
      setSelectedBackupId(null);
      setFeedback({
        type: 'ok',
        text: `Restored selected sections from "${selectedBackup.note}". Safety rollback saved (${res.checkpointId}).`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: formatFirestoreErrorMessage(err, 'Unable to restore cloud backup snapshot.'),
      });
    } finally {
      setRestoring(false);
    }
  };

  const handleDeleteBackup = async () => {
    if (!confirmDeleteId) return;
    const targetId = confirmDeleteId;
    setConfirmDeleteId(null);
    setFeedback(null);
    try {
      await deleteCloudBackupSnapshot(targetId);
      setBackups((prev) => prev.filter((b) => b.id !== targetId));
      if (selectedBackupId === targetId) setSelectedBackupId(null);
      setFeedback({ type: 'ok', text: 'Removed cloud backup snapshot from Firebase.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: formatFirestoreErrorMessage(err, 'Unable to delete cloud backup snapshot.'),
      });
    }
  };

  return (
    <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 sm:p-6 shadow-[0_6px_0_var(--ink-color)] space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Database className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
            <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-none">
              Firebase Cloud Storage Vault
            </h3>
          </div>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1.5">
            Native Firestore cloud mirroring with SHA-256 checksums, durable public leaderboard caching, and immutable restore points with automatic pre-restore checkpoints.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {dbLabel && (
            <span
              className="inline-flex items-center site-btn-radius border border-zinc-900/15 dark:border-zinc-700 site-surface-bg dark:bg-[#241A1F] px-2.5 py-1 text-[10px] font-mono font-bold text-zinc-600 dark:text-zinc-300 max-w-[200px] truncate"
              title={dbLabel}
            >
              {dbLabel}
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading || syncing}
            className="inline-flex items-center gap-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3 py-1.5 text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-90 disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void handleSyncStores()}
            disabled={syncing || loading}
            className="inline-flex items-center gap-1.5 site-btn-radius border-2 site-ink-border bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-wider shadow-[0_3px_0_var(--ink-color)] disabled:opacity-50"
          >
            {syncing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CloudUpload className="w-3.5 h-3.5" />
            )}
            Sync Stores to Firebase
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="site-surface-bg dark:bg-[#241A1F] site-btn-radius border border-zinc-900/15 dark:border-zinc-700 p-3">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Mirrored Stores
          </div>
          <div className="font-mono text-lg font-extrabold text-zinc-900 dark:text-zinc-100 mt-0.5 tabular-nums">
            {snapshots.length}
          </div>
        </div>
        <div className="site-surface-bg dark:bg-[#241A1F] site-btn-radius border border-zinc-900/15 dark:border-zinc-700 p-3">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Verified Checksums
          </div>
          <div className="font-mono text-lg font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums">
            {validChecksumCount} / {snapshots.length}
          </div>
        </div>
        <div className="site-surface-bg dark:bg-[#241A1F] site-btn-radius border border-zinc-900/15 dark:border-zinc-700 p-3">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Cloud Restore Points
          </div>
          <div className="font-mono text-lg font-extrabold text-zinc-900 dark:text-zinc-100 mt-0.5 tabular-nums">
            {backups.length}
          </div>
        </div>
        <div className="site-surface-bg dark:bg-[#241A1F] site-btn-radius border border-zinc-900/15 dark:border-zinc-700 p-3">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Leaderboard Cache
          </div>
          <div className="font-mono text-sm font-extrabold text-zinc-900 dark:text-zinc-100 mt-1 tabular-nums truncate">
            {publicLbCache
              ? `${publicLbCache.uniquePlayers} players · ${publicLbCache.checksumValid ? 'OK' : 'Check'}`
              : 'Not synced'}
          </div>
        </div>
      </div>

      {/* Mirrored Store Snapshots */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
            Firestore Store Mirrors ({formatBytes(totalMirroredBytes)} total)
          </h4>
          <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
            Limit: {Math.round(MAX_FIRESTORE_SAFE_BYTES / 1000)} KB / doc
          </span>
        </div>

        {snapshots.length === 0 ? (
          <div className="site-surface-bg dark:bg-[#241A1F] site-btn-radius border border-dashed border-zinc-900/20 dark:border-zinc-700 p-4 text-xs text-zinc-600 dark:text-zinc-400">
            No server stores have been mirrored to Firestore yet. Click <strong className="font-extrabold">Sync Stores to Firebase</strong> to push redacted snapshots of your poll tallies, login stats, leaderboard, verification roster, and alert settings.
          </div>
        ) : (
          <div className="divide-y divide-zinc-900/10 dark:divide-zinc-800 border border-zinc-900/15 dark:border-zinc-700 site-btn-radius overflow-hidden">
            {snapshots.map((snap) => (
              <div
                key={snap.storeId}
                className="p-3 sm:px-4 site-surface-bg dark:bg-[#241A1F] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100">
                      {STORE_LABELS[snap.storeId] || snap.storeId}
                    </span>
                    <span
                      className={`inline-flex items-center site-btn-radius border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                        snap.checksumValid
                          ? 'bg-emerald-100 text-emerald-900 border-emerald-700/40 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-700'
                          : 'bg-rose-100 text-rose-900 border-rose-700/40 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-700'
                      }`}
                    >
                      {snap.checksumValid ? 'SHA-256 Valid' : 'Checksum Mismatch'}
                    </span>
                  </div>
                  <div className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono">
                    <span>{snap.recordCount} rec</span>
                    <span>·</span>
                    <span>{formatBytes(snap.byteSize)}</span>
                    <span>·</span>
                    <span>{snap.sha256.slice(0, 10)}…</span>
                  </div>
                </div>
                <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 shrink-0">
                  {snap.updatedAt ? new Date(snap.updatedAt).toLocaleString() : '—'}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Immutable Cloud Restore Points */}
      <div className="space-y-3 pt-2 border-t border-zinc-900/10 dark:border-zinc-800">
        <div>
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
            Immutable Cloud Restore Points (portal_backups)
          </h4>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
            Save versioned snapshots of your live portal configuration directly in Firestore. Restoring always saves a pre-restore safety checkpoint first.
          </p>
        </div>

        <form onSubmit={(e) => void handleCreateBackup(e)} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={backupNote}
            onChange={(e) => setBackupNote(e.target.value)}
            maxLength={240}
            placeholder="Restore point note (e.g. Before Season 2 banner update)"
            aria-label="Cloud restore point note"
            className="flex-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 text-xs font-bold text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
          <button
            type="submit"
            disabled={creatingBackup}
            className="inline-flex items-center justify-center gap-2 site-btn-radius border-2 site-ink-border bg-amber-500 hover:bg-amber-400 text-zinc-950 px-4 py-2 text-xs font-extrabold uppercase tracking-wider shadow-[0_3px_0_var(--ink-color)] disabled:opacity-50 shrink-0"
          >
            {creatingBackup ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            Save Cloud Backup
          </button>
        </form>

        {backups.length === 0 ? (
          <div className="site-surface-bg dark:bg-[#241A1F] site-btn-radius border border-dashed border-zinc-900/20 dark:border-zinc-700 p-4 text-xs text-zinc-600 dark:text-zinc-400">
            No Firebase cloud restore points saved yet.
          </div>
        ) : (
          <div className="space-y-2">
            {backups.map((bkp) => {
              const kindBadge = KIND_LABELS[bkp.kind];
              const isSelected = selectedBackupId === bkp.id;
              return (
                <div
                  key={bkp.id}
                  className={`site-btn-radius border p-3.5 space-y-3 ${
                    isSelected
                      ? 'border-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/20'
                      : 'border-zinc-900/15 dark:border-zinc-700 site-surface-bg dark:bg-[#241A1F]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100 truncate">
                          {bkp.note}
                        </span>
                        <span
                          className={`inline-flex items-center site-btn-radius border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${kindBadge.className}`}
                        >
                          {kindBadge.label}
                        </span>
                        <span className="text-[10px] font-mono font-bold text-zinc-500 dark:text-zinc-400">
                          {bkp.checksumValid ? 'SHA-256 OK' : 'Check failed'}
                        </span>
                      </div>
                      <div className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono">
                        <span>{formatBytes(bkp.byteSize)}</span>
                        <span>·</span>
                        <span>{bkp.summary.leaderboardCount} leaderboard</span>
                        <span>·</span>
                        <span>{bkp.summary.teamCount} team</span>
                        <span>·</span>
                        <span>{bkp.summary.programsCount} programs</span>
                        <span>·</span>
                        <span>{bkp.createdAt ? bkp.createdAt.toLocaleString() : 'Just now'}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSelectedBackupId(isSelected ? null : bkp.id)}
                        className="inline-flex items-center gap-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-1.5 text-[11px] font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-90"
                      >
                        <ArchiveRestore className="w-3.5 h-3.5" />
                        {isSelected ? 'Close Preview' : 'Preview & Restore'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(bkp.id)}
                        aria-label={`Delete backup ${bkp.note}`}
                        className="inline-flex items-center justify-center site-btn-radius border border-rose-700/40 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-700 dark:text-rose-300 p-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isSelected && selectedDiff && (
                    <div className="border-t border-zinc-900/10 dark:border-zinc-700 pt-3 space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {selectedDiff.items.map((item) => (
                          <div
                            key={item.key}
                            className="bg-white dark:bg-[#1B1317] border border-zinc-900/15 dark:border-zinc-700 site-btn-radius px-2.5 py-2 text-xs"
                          >
                            <div className="font-bold text-zinc-600 dark:text-zinc-400">
                              {item.label}
                            </div>
                            <div className="font-mono font-extrabold text-zinc-900 dark:text-zinc-100 mt-0.5 tabular-nums">
                              {item.currentCount} → {item.backupCount}{' '}
                              {item.delta !== 0 && (
                                <span
                                  className={
                                    item.delta > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                                  }
                                >
                                  ({item.delta > 0 ? `+${item.delta}` : item.delta})
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs font-bold text-zinc-800 dark:text-zinc-200">
                        {(
                          [
                            ['brand', 'Brand & Theme'],
                            ['smp', 'SMP Hub Content'],
                            ['leaderboard', 'Leaderboard'],
                            ['team', 'Staff Team'],
                            ['programs', 'Programs & Rules'],
                          ] as const
                        ).map(([key, label]) => (
                          <label key={key} className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={restoreSections[key]}
                              onChange={(e) =>
                                setRestoreSections((prev) => ({
                                  ...prev,
                                  [key]: e.target.checked,
                                }))
                              }
                              className="w-3.5 h-3.5 accent-emerald-600"
                            />
                            {label}
                            {selectedDiff.changedSections.includes(key) && (
                              <span className="text-[10px] font-mono text-amber-700 dark:text-amber-400">
                                (changed)
                              </span>
                            )}
                          </label>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => setConfirmRestoreOpen(true)}
                        disabled={restoring || !selectedBackup?.checksumValid}
                        className="inline-flex items-center gap-2 site-btn-radius border-2 site-ink-border bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 text-xs font-extrabold uppercase tracking-wider shadow-[0_3px_0_var(--ink-color)] disabled:opacity-50"
                      >
                        {restoring ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <ArchiveRestore className="w-4 h-4" />
                        )}
                        Create Checkpoint &amp; Restore Selected
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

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

      <ConfirmDialog
        open={confirmRestoreOpen}
        title="Restore From Cloud Snapshot?"
        description="We will automatically save a pre-restore checkpoint of your live portal configuration before overwriting the selected sections."
        confirmLabel="Restore Selected"
        variant="primary"
        onConfirm={() => void handleConfirmRestore()}
        onCancel={() => setConfirmRestoreOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(confirmDeleteId)}
        title="Delete Cloud Backup Snapshot?"
        description="This permanently removes this restore point from Firebase Firestore. Live site data will not be affected."
        confirmLabel="Delete Snapshot"
        variant="danger"
        onConfirm={() => void handleDeleteBackup()}
        onCancel={() => setConfirmDeleteId(null)}
      />
    </div>
  );
};
