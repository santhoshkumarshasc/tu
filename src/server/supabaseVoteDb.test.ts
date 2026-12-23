import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  aggregateSupabaseVoteRows,
  checkSupabaseVoteDbHealth,
  deleteSupabasePollVoteIds,
  isValidSupabaseUrl,
  readSupabaseEnvFile,
  resolveSupabaseVoteDbConfig,
  upsertSupabasePollVote,
} from './supabaseVoteDb';

test('resolveSupabaseVoteDbConfig validates URL and prefers secret key over publishable key', () => {
  assert.equal(isValidSupabaseUrl('http://mjzwjpdijyovogpaucyn.supabase.co'), false);
  assert.equal(isValidSupabaseUrl('https://127.0.0.1'), false);
  assert.equal(isValidSupabaseUrl('https://evil.example.com'), false);
  assert.equal(isValidSupabaseUrl('https://mjzwjpdijyovogpaucyn.supabase.co'), true);

  const pubOnly = resolveSupabaseVoteDbConfig({
    NEXT_PUBLIC_SUPABASE_URL: 'https://mjzwjpdijyovogpaucyn.supabase.co/',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_testKeyValue123456',
  });
  assert.ok(pubOnly);
  assert.equal(pubOnly.url, 'https://mjzwjpdijyovogpaucyn.supabase.co');
  assert.equal(pubOnly.keyType, 'publishable');

  const withSecret = resolveSupabaseVoteDbConfig({
    SUPABASE_URL: 'https://mjzwjpdijyovogpaucyn.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_testKeyValue123456',
    SUPABASE_SECRET_KEY: 'sb_secret_testSecretValue123456',
  });
  assert.ok(withSecret);
  assert.equal(withSecret.keyType, 'secret');
});

test('aggregateSupabaseVoteRows tallies unique votes accurately per poll', () => {
  const tallies = aggregateSupabaseVoteRows([
    { poll_id: 'poll_1', vote_id: 'v_abcdef12', option_id: 'opt_1' },
    { poll_id: 'poll_1', vote_id: 'v_abcdef34', option_id: 'opt_1' },
    { poll_id: 'poll_1', vote_id: 'v_abcdef56', option_id: 'opt_2' },
    { poll_id: 'invalid poll id!', vote_id: 'v_abcdef99', option_id: 'opt_1' },
  ]);
  assert.deepEqual(tallies.poll_1, {
    optionCounts: { opt_1: 2, opt_2: 1 },
    totalVotes: 3,
  });
  assert.equal('invalid poll id!' in tallies, false);
});

test('checkSupabaseVoteDbHealth reports missing tables clearly without failing hard', async () => {
  const mockFetch = (async () =>
    new Response('{"code":"PGRST205","message":"Could not find the table"}', {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

  const health = await checkSupabaseVoteDbHealth(mockFetch, {
    SUPABASE_URL: 'https://mjzwjpdijyovogpaucyn.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_testKeyValue123456',
  });
  assert.equal(health.configured, true);
  assert.equal(health.reachable, true);
  assert.equal(health.tablesReady, false);
  assert.match(health.error || '', /voting_schema\.sql/i);
});

test('upsertSupabasePollVote posts vote, aliases, and history using apikey header', async () => {
  const calls: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method || 'GET',
      headers: (init?.headers as Record<string, string>) || {},
    });
    return new Response('', { status: 201 });
  }) as typeof fetch;

  const res = await upsertSupabasePollVote(
    {
      pollId: 'poll_1',
      voteId: 'v_1234567890ab',
      optionId: 'opt_1',
      identityKeys: [`ip:${'a'.repeat(64)}`],
      voteEvent: {
        id: 've_12345678',
        pollId: 'poll_1',
        optionId: 'opt_1',
        action: 'cast',
        voterKind: 'web',
        voterLabel: 'Web Voter · #AAAA',
        votedAt: '2026-12-23T02:30:00.000Z',
      },
    },
    mockFetch,
    {
      NEXT_PUBLIC_SUPABASE_URL: 'https://mjzwjpdijyovogpaucyn.supabase.co',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_testKeyValue123456',
    }
  );
  assert.equal(res.ok, true);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].headers.apikey, 'sb_publishable_testKeyValue123456');
  assert.match(calls[0].url, /\/rest\/v1\/poll_votes\?on_conflict=poll_id,vote_id$/);
  assert.match(calls[1].url, /\/rest\/v1\/poll_vote_aliases\?on_conflict=poll_id,identity_key$/);
  assert.match(calls[2].url, /\/rest\/v1\/poll_vote_history$/);
});

test('deleteSupabasePollVoteIds deletes vote and alias rows via PostgREST in batches', async () => {
  const calls: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method || 'GET',
      headers: (init?.headers as Record<string, string>) || {},
    });
    return new Response(null, { status: 204 });
  }) as typeof fetch;

  const res = await deleteSupabasePollVoteIds(
    'poll_1',
    ['v_adm_111122223333', 'v_adm_444455556666', 'invalid vote id'],
    mockFetch,
    {
      SUPABASE_URL: 'https://mjzwjpdijyovogpaucyn.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_testKeyValue123456',
    }
  );
  assert.equal(res.ok, true);
  assert.equal(res.deletedVotes, 2);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].method, 'DELETE');
  assert.match(calls[0].url, /\/rest\/v1\/poll_votes\?poll_id=eq\.poll_1&vote_id=/);
  assert.match(calls[1].url, /\/rest\/v1\/poll_vote_aliases\?poll_id=eq\.poll_1&vote_id=/);
});

test('readSupabaseEnvFile loads only Supabase keys from separate env file and lets process env override', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tu-sb-env-'));
  const envFile = path.join(tmpDir, '.env.supabase');
  fs.writeFileSync(
    envFile,
    [
      'SUPABASE_URL=https://mjzwjpdijyovogpaucyn.supabase.co',
      'SUPABASE_PUBLISHABLE_KEY=sb_publishable_fileKeyValue123456',
      'UNRELATED_SECRET=should_be_ignored',
    ].join('\n'),
    'utf-8'
  );

  try {
    const parsed = readSupabaseEnvFile(envFile);
    assert.equal(parsed.SUPABASE_URL, 'https://mjzwjpdijyovogpaucyn.supabase.co');
    assert.equal(parsed.SUPABASE_PUBLISHABLE_KEY, 'sb_publishable_fileKeyValue123456');
    assert.equal('UNRELATED_SECRET' in parsed, false);

    const resolvedFromFile = resolveSupabaseVoteDbConfig({}, envFile);
    assert.ok(resolvedFromFile);
    assert.equal(resolvedFromFile.keyType, 'publishable');
    assert.equal(resolvedFromFile.apiKey, 'sb_publishable_fileKeyValue123456');

    const overriddenByHost = resolveSupabaseVoteDbConfig(
      { SUPABASE_SECRET_KEY: 'sb_secret_hostOverride123456' },
      envFile
    );
    assert.ok(overriddenByHost);
    assert.equal(overriddenByHost.keyType, 'secret');
    assert.equal(overriddenByHost.apiKey, 'sb_secret_hostOverride123456');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('pushPortalStoreSnapshotToSupabase sends SHA-256 checksummed store snapshot to portal_store_snapshots', async () => {
  const { pushPortalStoreSnapshotToSupabase } = await import('./supabaseVoteDb');
  const calls: Array<{ url: string; body: string }> = [];
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), body: String(init?.body || '') });
    return new Response('', { status: 201 });
  }) as typeof fetch;

  const res = await pushPortalStoreSnapshotToSupabase(
    'mc-leaderboard',
    { uniquePlayers: 12 },
    mockFetch,
    {
      SUPABASE_URL: 'https://mjzwjpdijyovogpaucyn.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_testKeyValue123456',
    }
  );
  assert.equal(res.ok, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/rest\/v1\/portal_store_snapshots\?on_conflict=store_key$/);
  const parsedBody = JSON.parse(calls[0].body) as Array<{ store_key: string; sha256: string; payload: { uniquePlayers: number } }>;
  assert.equal(parsedBody[0].store_key, 'mc-leaderboard');
  assert.match(parsedBody[0].sha256, /^[a-f0-9]{64}$/);
  assert.equal(parsedBody[0].payload.uniquePlayers, 12);
});

