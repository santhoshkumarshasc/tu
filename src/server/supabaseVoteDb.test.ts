import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateSupabaseVoteRows,
  checkSupabaseVoteDbHealth,
  isValidSupabaseUrl,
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
