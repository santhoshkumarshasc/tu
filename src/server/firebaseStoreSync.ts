import crypto from 'crypto';
import { canonicalSerialize, estimateUtf8Bytes } from '../utils/firebaseStorageTools.js';

export type FirestoreRestValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

export interface FirebaseStoreSnapshotMeta {
  storeId: string;
  schemaVersion: number;
  sha256: string;
  byteSize: number;
  recordCount: number;
  source: 'server_resilient_store' | 'admin_manual_sync';
  updatedBy: string;
  updatedAt: string | null;
  checksumValid: boolean;
  payload: Record<string, unknown>;
}

export interface FirebasePublicLeaderboardCache {
  id: 'leaderboard';
  sha256: string;
  seasonLabel: string;
  serverName: string;
  syncedAt: string;
  uniquePlayers: number;
  categoryCounts: Record<string, number>;
  entries: Array<Record<string, unknown>>;
  checksumValid: boolean;
}

export function computeCanonicalPayloadSha256(payload: unknown): string {
  return crypto.createHash('sha256').update(canonicalSerialize(payload), 'utf8').digest('hex');
}

export function toFirestoreValue(value: unknown): FirestoreRestValue {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return { nullValue: null };
    if (Number.isInteger(value)) return { integerValue: String(value) };
    return { doubleValue: value };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (value instanceof Date) {
    return { timestampValue: value.toISOString() };
  }
  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value
          .filter((item) => item !== undefined && typeof item !== 'function')
          .map((item) => toFirestoreValue(item)),
      },
    };
  }
  if (typeof value === 'object') {
    const fields: Record<string, FirestoreRestValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined || typeof v === 'function') continue;
      fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

export function fromFirestoreValue(value: unknown): unknown {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) {
    const parsed = Number(v.integerValue);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if ('doubleValue' in v) {
    const parsed = Number(v.doubleValue);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if ('stringValue' in v) return typeof v.stringValue === 'string' ? v.stringValue : '';
  if ('timestampValue' in v) return typeof v.timestampValue === 'string' ? v.timestampValue : '';
  if ('arrayValue' in v) {
    const rawArr = (v.arrayValue as { values?: unknown[] } | undefined)?.values;
    return Array.isArray(rawArr) ? rawArr.map((item) => fromFirestoreValue(item)) : [];
  }
  if ('mapValue' in v) {
    const rawFields = (v.mapValue as { fields?: Record<string, unknown> } | undefined)?.fields;
    if (!rawFields || typeof rawFields !== 'object') return {};
    const out: Record<string, unknown> = {};
    for (const [k, inner] of Object.entries(rawFields)) {
      out[k] = fromFirestoreValue(inner);
    }
    return out;
  }
  return null;
}

function buildFirestoreCommitUrl(projectId: string, databaseId: string): string {
  const dbId = databaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(dbId)}/documents:commit`;
}

function buildCollectionUrl(projectId: string, databaseId: string, collectionName: string): string {
  const dbId = databaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/${encodeURIComponent(collectionName)}`;
}

export async function pushStoreSnapshotsToFirebaseFirestore(
  params: {
    projectId: string;
    databaseId: string;
    idToken: string;
    uid: string;
    snapshots: Array<{
      storeId: string;
      recordCount: number;
      source?: 'server_resilient_store' | 'admin_manual_sync';
      payload: Record<string, unknown>;
    }>;
    publicLeaderboard?: {
      seasonLabel: string;
      serverName: string;
      syncedAt: string;
      uniquePlayers: number;
      categoryCounts: Record<string, number>;
      entries: Array<Record<string, unknown>>;
    } | null;
  },
  fetchImpl: typeof fetch = fetch
): Promise<{
  ok: boolean;
  syncedStores: Array<{ storeId: string; sha256: string; byteSize: number }>;
  error?: string;
}> {
  if (!params.projectId || !params.idToken || !params.uid) {
    return { ok: false, syncedStores: [], error: 'Missing Firebase project or admin credentials.' };
  }

  const dbId = params.databaseId || '(default)';
  const commitUrl = buildFirestoreCommitUrl(params.projectId, dbId);
  const writes: Array<Record<string, unknown>> = [];
  const syncedStores: Array<{ storeId: string; sha256: string; byteSize: number }> = [];

  for (const snap of params.snapshots) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(snap.storeId)) continue;
    const sha256 = computeCanonicalPayloadSha256(snap.payload);
    const byteSize = estimateUtf8Bytes(snap.payload);
    if (byteSize > 880_000) continue;

    const docPath = `projects/${params.projectId}/databases/${dbId}/documents/portal_store_snapshots/${snap.storeId}`;
    writes.push({
      update: {
        name: docPath,
        fields: {
          storeId: { stringValue: snap.storeId },
          schemaVersion: { integerValue: '1' },
          sha256: { stringValue: sha256 },
          byteSize: { integerValue: String(byteSize) },
          recordCount: { integerValue: String(Math.max(0, Math.floor(snap.recordCount))) },
          source: { stringValue: snap.source || 'server_resilient_store' },
          payload: toFirestoreValue(snap.payload),
          updatedBy: { stringValue: params.uid },
        },
      },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    });
    syncedStores.push({ storeId: snap.storeId, sha256, byteSize });
  }

  if (params.publicLeaderboard) {
    const lb = params.publicLeaderboard;
    const trimmedEntries = lb.entries.slice(0, 500);
    const lbDigest = computeCanonicalPayloadSha256({
      seasonLabel: lb.seasonLabel,
      serverName: lb.serverName,
      syncedAt: lb.syncedAt,
      uniquePlayers: lb.uniquePlayers,
      categoryCounts: lb.categoryCounts,
      entries: trimmedEntries,
    });
    const lbPath = `projects/${params.projectId}/databases/${dbId}/documents/portal_public_cache/leaderboard`;
    writes.push({
      update: {
        name: lbPath,
        fields: {
          id: { stringValue: 'leaderboard' },
          sha256: { stringValue: lbDigest },
          seasonLabel: { stringValue: lb.seasonLabel.slice(0, 64) },
          serverName: { stringValue: lb.serverName.slice(0, 80) },
          syncedAt: { stringValue: lb.syncedAt.slice(0, 40) },
          uniquePlayers: { integerValue: String(Math.max(0, Math.floor(lb.uniquePlayers))) },
          categoryCounts: toFirestoreValue(lb.categoryCounts),
          entries: toFirestoreValue(trimmedEntries),
          updatedBy: { stringValue: params.uid },
        },
      },
      updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
    });
  }

  if (writes.length === 0) {
    return { ok: true, syncedStores: [] };
  }

  try {
    const resp = await fetchImpl(commitUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.idToken}`,
      },
      body: JSON.stringify({ writes }),
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        syncedStores: [],
        error: `Firestore commit failed (${resp.status}): ${errText.slice(0, 180)}`,
      };
    }
    return { ok: true, syncedStores };
  } catch (err) {
    return {
      ok: false,
      syncedStores: [],
      error: err instanceof Error ? err.message : 'Unable to commit store snapshots to Firebase.',
    };
  }
}

export async function listStoreSnapshotsFromFirebaseFirestore(
  params: {
    projectId: string;
    databaseId: string;
    idToken: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<{
  ok: boolean;
  snapshots: FirebaseStoreSnapshotMeta[];
  error?: string;
}> {
  if (!params.projectId || !params.idToken) {
    return { ok: false, snapshots: [], error: 'Missing Firebase credentials.' };
  }
  try {
    const url = `${buildCollectionUrl(
      params.projectId,
      params.databaseId || '(default)',
      'portal_store_snapshots'
    )}?pageSize=25`;
    const resp = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${params.idToken}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!resp.ok) {
      return { ok: false, snapshots: [], error: `Firestore read failed (${resp.status})` };
    }
    const json = (await resp.json()) as {
      documents?: Array<{ fields?: Record<string, FirestoreRestValue> }>;
    };
    const snapshots: FirebaseStoreSnapshotMeta[] = [];
    for (const docItem of json.documents || []) {
      const f = docItem.fields;
      if (!f) continue;
      const storeId = String(fromFirestoreValue(f.storeId) || '');
      const sha256 = String(fromFirestoreValue(f.sha256) || '');
      const payloadRaw = fromFirestoreValue(f.payload);
      const payload =
        payloadRaw && typeof payloadRaw === 'object' && !Array.isArray(payloadRaw)
          ? (payloadRaw as Record<string, unknown>)
          : {};
      const actualSha = computeCanonicalPayloadSha256(payload);
      snapshots.push({
        storeId,
        schemaVersion: Number(fromFirestoreValue(f.schemaVersion) || 1),
        sha256,
        byteSize: Number(fromFirestoreValue(f.byteSize) || 0),
        recordCount: Number(fromFirestoreValue(f.recordCount) || 0),
        source:
          fromFirestoreValue(f.source) === 'admin_manual_sync'
            ? 'admin_manual_sync'
            : 'server_resilient_store',
        updatedBy: String(fromFirestoreValue(f.updatedBy) || ''),
        updatedAt: typeof fromFirestoreValue(f.updatedAt) === 'string'
          ? String(fromFirestoreValue(f.updatedAt))
          : null,
        checksumValid: Boolean(sha256 && sha256 === actualSha),
        payload,
      });
    }
    return { ok: true, snapshots };
  } catch (err) {
    return {
      ok: false,
      snapshots: [],
      error: err instanceof Error ? err.message : 'Unable to read Firebase store snapshots.',
    };
  }
}

export async function fetchStoreSnapshotFromFirebaseFirestore(
  params: {
    projectId: string;
    databaseId: string;
    idToken: string;
    storeId: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<{
  ok: boolean;
  exists: boolean;
  snapshot: FirebaseStoreSnapshotMeta | null;
  error?: string;
}> {
  if (!params.projectId || !params.idToken || !/^[a-zA-Z0-9_-]{1,64}$/.test(params.storeId)) {
    return { ok: false, exists: false, snapshot: null, error: 'Missing Firebase credentials or invalid store ID.' };
  }
  try {
    const dbId = params.databaseId || '(default)';
    const url = `${buildCollectionUrl(params.projectId, dbId, 'portal_store_snapshots')}/${encodeURIComponent(params.storeId)}`;
    const resp = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${params.idToken}` },
      signal: AbortSignal.timeout(6000),
    });
    if (resp.status === 404) {
      return { ok: true, exists: false, snapshot: null };
    }
    if (!resp.ok) {
      return { ok: false, exists: false, snapshot: null, error: `Firestore read failed (${resp.status})` };
    }
    const docItem = (await resp.json()) as { fields?: Record<string, FirestoreRestValue> };
    const f = docItem.fields;
    if (!f) {
      return { ok: true, exists: false, snapshot: null };
    }
    const storeId = String(fromFirestoreValue(f.storeId) || params.storeId);
    const sha256 = String(fromFirestoreValue(f.sha256) || '');
    const payloadRaw = fromFirestoreValue(f.payload);
    const payload =
      payloadRaw && typeof payloadRaw === 'object' && !Array.isArray(payloadRaw)
        ? (payloadRaw as Record<string, unknown>)
        : {};
    const actualSha = computeCanonicalPayloadSha256(payload);
    return {
      ok: true,
      exists: true,
      snapshot: {
        storeId,
        schemaVersion: Number(fromFirestoreValue(f.schemaVersion) || 1),
        sha256,
        byteSize: Number(fromFirestoreValue(f.byteSize) || 0),
        recordCount: Number(fromFirestoreValue(f.recordCount) || 0),
        source:
          fromFirestoreValue(f.source) === 'admin_manual_sync'
            ? 'admin_manual_sync'
            : 'server_resilient_store',
        updatedBy: String(fromFirestoreValue(f.updatedBy) || ''),
        updatedAt:
          typeof fromFirestoreValue(f.updatedAt) === 'string'
            ? String(fromFirestoreValue(f.updatedAt))
            : null,
        checksumValid: Boolean(sha256 && sha256 === actualSha),
        payload,
      },
    };
  } catch (err) {
    return {
      ok: false,
      exists: false,
      snapshot: null,
      error: err instanceof Error ? err.message : 'Unable to read Firebase store snapshot.',
    };
  }
}

export async function fetchPublicLeaderboardFromFirebaseFirestore(
  params: {
    projectId: string;
    databaseId: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<FirebasePublicLeaderboardCache | null> {
  if (!params.projectId) return null;
  try {
    const dbId = params.databaseId || '(default)';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      params.projectId
    )}/databases/${encodeURIComponent(dbId)}/documents/portal_public_cache/leaderboard`;
    const resp = await fetchImpl(url, { signal: AbortSignal.timeout(4000) });
    if (!resp.ok) return null;
    const json = (await resp.json()) as { fields?: Record<string, FirestoreRestValue> };
    const f = json.fields;
    if (!f) return null;

    const seasonLabel = String(fromFirestoreValue(f.seasonLabel) || 'Season 1');
    const serverName = String(fromFirestoreValue(f.serverName) || 'Tamil Ulagam SMP');
    const syncedAt = String(fromFirestoreValue(f.syncedAt) || '');
    const uniquePlayers = Number(fromFirestoreValue(f.uniquePlayers) || 0);
    const categoryCountsRaw = fromFirestoreValue(f.categoryCounts);
    const categoryCounts: Record<string, number> = {};
    if (categoryCountsRaw && typeof categoryCountsRaw === 'object') {
      for (const [k, v] of Object.entries(categoryCountsRaw as Record<string, unknown>)) {
        categoryCounts[k] = Number(v) || 0;
      }
    }
    const rawEntries = fromFirestoreValue(f.entries);
    const entries = Array.isArray(rawEntries)
      ? rawEntries.filter((e): e is Record<string, unknown> => Boolean(e && typeof e === 'object'))
      : [];
    const sha256 = String(fromFirestoreValue(f.sha256) || '');
    const expectedSha = computeCanonicalPayloadSha256({
      seasonLabel,
      serverName,
      syncedAt,
      uniquePlayers,
      categoryCounts,
      entries,
    });
    return {
      id: 'leaderboard',
      sha256,
      seasonLabel,
      serverName,
      syncedAt,
      uniquePlayers,
      categoryCounts,
      entries,
      checksumValid: sha256 === expectedSha,
    };
  } catch {
    return null;
  }
}
