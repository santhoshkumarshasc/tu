import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCanonicalPayloadSha256,
  fromFirestoreValue,
  listStoreSnapshotsFromFirebaseFirestore,
  pushStoreSnapshotsToFirebaseFirestore,
  toFirestoreValue,
} from './firebaseStoreSync';

test('toFirestoreValue and fromFirestoreValue roundtrip native maps and arrays cleanly without JSON stringify', () => {
  const sample = {
    totalVotes: 19,
    ratio: 0.75,
    active: true,
    note: null,
    items: [
      { id: 'opt_1', label: 'Yes', votes: 12 },
      { id: 'opt_2', label: 'No', votes: 7 },
    ],
  };

  const encoded = toFirestoreValue(sample);
  assert.ok('mapValue' in encoded);
  const decoded = fromFirestoreValue(encoded);
  assert.deepEqual(decoded, sample);
});

test('pushStoreSnapshotsToFirebaseFirestore builds native commit writes with canonical SHA-256 checksums', async () => {
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    requests.push({
      url: String(input),
      body: JSON.parse(String(init?.body || '{}')) as Record<string, unknown>,
    });
    return new Response(JSON.stringify({ writeResults: [{}, {}] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const res = await pushStoreSnapshotsToFirebaseFirestore(
    {
      projectId: 'tamilulagamsmp27',
      databaseId: 'ai-studio-tu-9c19810a-1747-4242-b8c3-56520c2ec9b3',
      idToken: 'fake-admin-token',
      uid: 'admin_1',
      snapshots: [
        {
          storeId: 'poll-votes',
          recordCount: 15,
          payload: { totalVotes: 15, pollTallies: { poll_1: { totalVotes: 15 } } },
        },
      ],
      publicLeaderboard: {
        seasonLabel: 'Season 1',
        serverName: 'Tamil Ulagam SMP',
        syncedAt: '2026-12-23T04:00:00.000Z',
        uniquePlayers: 1,
        categoryCounts: { Balance: 1 },
        entries: [{ id: 'e1', category: 'Balance', ign: 'KarthikMC', value: 500 }],
      },
    },
    mockFetch
  );

  assert.equal(res.ok, true);
  assert.equal(res.syncedStores.length, 1);
  assert.match(res.syncedStores[0].sha256, /^[a-f0-9]{64}$/);
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /\/documents:commit$/);
  const writes = requests[0].body.writes as Array<{ update: { name: string } }>;
  assert.equal(writes.length, 2);
  assert.match(writes[0].update.name, /portal_store_snapshots\/poll-votes$/);
  assert.match(writes[1].update.name, /portal_public_cache\/leaderboard$/);
});

test('listStoreSnapshotsFromFirebaseFirestore verifies SHA-256 checksum integrity on returned docs', async () => {
  const payload = { users: [{ id: 'g_1', role: 'player' }] };
  const validSha = computeCanonicalPayloadSha256(payload);

  const mockFetch = (async () =>
    new Response(
      JSON.stringify({
        documents: [
          {
            fields: {
              storeId: { stringValue: 'login-users' },
              schemaVersion: { integerValue: '1' },
              sha256: { stringValue: validSha },
              byteSize: { integerValue: '42' },
              recordCount: { integerValue: '1' },
              source: { stringValue: 'server_resilient_store' },
              updatedBy: { stringValue: 'admin_1' },
              updatedAt: { timestampValue: '2026-12-23T04:00:00.000Z' },
              payload: toFirestoreValue(payload),
            },
          },
          {
            fields: {
              storeId: { stringValue: 'tampered-store' },
              schemaVersion: { integerValue: '1' },
              sha256: { stringValue: '0'.repeat(64) },
              byteSize: { integerValue: '20' },
              recordCount: { integerValue: '1' },
              source: { stringValue: 'server_resilient_store' },
              updatedBy: { stringValue: 'admin_1' },
              payload: toFirestoreValue({ hacked: true }),
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  const res = await listStoreSnapshotsFromFirebaseFirestore(
    {
      projectId: 'tamilulagamsmp27',
      databaseId: 'ai-studio-tu-9c19810a-1747-4242-b8c3-56520c2ec9b3',
      idToken: 'fake-token',
    },
    mockFetch
  );

  assert.equal(res.ok, true);
  assert.equal(res.snapshots.length, 2);
  assert.equal(res.snapshots[0].checksumValid, true);
  assert.equal(res.snapshots[1].checksumValid, false);
});
