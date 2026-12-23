import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createPollVoteStore, normalizeClientIp } from './pollVoteStore.js';

const OPTIONS = ['opt_a', 'opt_b', 'opt_c'];

test('normalizeClientIp unwraps IPv4-mapped IPv6 and collapses IPv6 to /64 prefix', () => {
  assert.equal(normalizeClientIp('::ffff:203.0.113.42'), '203.0.113.42');
  assert.equal(normalizeClientIp('::1'), '127.0.0.1');
  assert.equal(
    normalizeClientIp('2001:db8:85a3:0:1111:2222:3333:4444'),
    normalizeClientIp('2001:db8:85a3:0:aaaa:bbbb:cccc:dddd')
  );
  assert.notEqual(
    normalizeClientIp('2001:db8:85a3:0::1'),
    normalizeClientIp('2001:db8:85a3:1::1')
  );
});

test('blocks duplicate votes by IP, IPv6 /64 rotation, cookie across IPs, and UID across devices', () => {
  const store = createPollVoteStore({ persist: false, secretOverride: 'test-poll-secret-value-123456' });

  // First vote succeeds
  const v1 = store.castPollVote({
    pollId: 'poll_1',
    optionId: 'opt_a',
    identity: {
      rawClientIp: '2001:db8:1234:5678::1',
      voterToken: 'cookie_device_a_token_123456',
      userUid: 'firebase_uid_alice_001',
    },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
  });
  assert.equal(v1.ok, true);
  if (v1.ok) {
    assert.equal(v1.totalVotes, 1);
    assert.equal(v1.optionCounts.opt_a, 1);
  }

  // Same IPv6 /64 subnet with rotated address & cleared cookie (incognito) -> BLOCKED
  const dupIpv6 = store.castPollVote({
    pollId: 'poll_1',
    optionId: 'opt_a',
    identity: {
      rawClientIp: '2001:db8:1234:5678:dead:beef:cafe:1234',
      voterToken: 'cookie_incognito_token_999999',
    },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
  });
  assert.equal(dupIpv6.ok, false);
  if (!dupIpv6.ok) assert.equal(dupIpv6.status, 409);

  // Same cookie on completely different IP (Wi-Fi -> cellular) -> BLOCKED
  const dupCookie = store.castPollVote({
    pollId: 'poll_1',
    optionId: 'opt_b',
    identity: {
      rawClientIp: '198.51.100.88',
      voterToken: 'cookie_device_a_token_123456',
    },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
  });
  assert.equal(dupCookie.ok, false);
  if (!dupCookie.ok) assert.equal(dupCookie.status, 409);

  // Same Firebase UID on completely different device + IP -> BLOCKED
  const dupUid = store.castPollVote({
    pollId: 'poll_1',
    optionId: 'opt_c',
    identity: {
      rawClientIp: '192.0.2.77',
      voterToken: 'cookie_phone_b_token_654321',
      userUid: 'firebase_uid_alice_001',
    },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
  });
  assert.equal(dupUid.ok, false);
  if (!dupUid.ok) assert.equal(dupUid.status, 409);

  // Distinct voter succeeds -> totalVotes is 2 (never inflated by blocked attempts)
  const v2 = store.castPollVote({
    pollId: 'poll_1',
    optionId: 'opt_b',
    identity: {
      rawClientIp: '203.0.113.99',
      voterToken: 'cookie_bob_token_77777777',
    },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
  });
  assert.equal(v2.ok, true);
  if (v2.ok) {
    assert.equal(v2.totalVotes, 2);
    assert.equal(v2.optionCounts.opt_a, 1);
    assert.equal(v2.optionCounts.opt_b, 1);
  }
});

test('switching vote with allowChangeVote moves single vote without increasing totalVotes', () => {
  const store = createPollVoteStore({ persist: false, secretOverride: 'test-poll-secret-value-123456' });

  const initial = store.castPollVote({
    pollId: 'poll_switch',
    optionId: 'opt_a',
    identity: { rawClientIp: '203.0.113.10', voterToken: 'cookie_switch_user_12345' },
    validOptionIds: OPTIONS,
    allowChangeVote: true,
  });
  assert.equal(initial.ok, true);
  if (initial.ok) {
    assert.equal(initial.totalVotes, 1);
    assert.equal(initial.optionCounts.opt_a, 1);
  }

  // Switch vote from a different IP using the same cookie -> updates old vote, totalVotes stays 1
  const switched = store.castPollVote({
    pollId: 'poll_switch',
    optionId: 'opt_c',
    identity: { rawClientIp: '198.51.100.20', voterToken: 'cookie_switch_user_12345' },
    validOptionIds: OPTIONS,
    allowChangeVote: true,
  });
  assert.equal(switched.ok, true);
  if (switched.ok) {
    assert.equal(switched.changed, true);
    assert.equal(switched.totalVotes, 1);
    assert.equal(switched.optionCounts.opt_a, 0);
    assert.equal(switched.optionCounts.opt_c, 1);
  }
});

test('collapses duplicate legacy voteIds belonging to same voter and migrates votesByIpHash', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tu-poll-test-'));
  const filePath = path.join(tmpDir, 'poll-votes.json');
  const legacyIpHash = 'a'.repeat(64);
  fs.writeFileSync(
    filePath,
    JSON.stringify({
      ipHashSecret: 'b'.repeat(64),
      polls: {
        poll_legacy: {
          optionCounts: { opt_a: 999 }, // Intentionally drifted/corrupted count
          totalVotes: 999,
          votesByIpHash: { [legacyIpHash]: 'opt_a' },
          updatedAt: new Date().toISOString(),
        },
      },
    }),
    'utf-8'
  );

  try {
    const store = createPollVoteStore({
      storeFile: filePath,
      secretOverride: 'test-poll-secret-value-123456',
      persist: true,
    });
    const state = store.getPublicPollStateForVoter({ rawClientIp: '203.0.113.5' });
    // Recomputed from actual canonical vote record — drifted 999 is fixed to 1!
    assert.equal(state.tallies.poll_legacy.totalVotes, 1);
    assert.equal(state.tallies.poll_legacy.optionCounts.opt_a, 1);

    // Reset works cleanly
    store.resetPollVotesInStore('poll_legacy');
    const afterReset = store.getPublicPollStateForVoter({ rawClientIp: '203.0.113.5' });
    assert.equal(afterReset.tallies.poll_legacy, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('getAllTalliesSnapshot exposes tallies cleanly per poll store instance', () => {
  const store = createPollVoteStore({ persist: false, secretOverride: 'test-poll-stream-secret-123' });
  const empty = store.getAllTalliesSnapshot();
  assert.deepEqual(empty, {});

  const castRes = store.castPollVote({
    pollId: 'poll_live_1',
    optionId: 'opt_a',
    identity: { rawClientIp: '203.0.113.44', voterToken: 'live_stream_token_123456' },
    validOptionIds: OPTIONS,
    allowChangeVote: true,
  });
  assert.equal(castRes.ok, true);

  const snap = store.getAllTalliesSnapshot();
  assert.equal(snap.poll_live_1?.totalVotes, 1);
  assert.equal(snap.poll_live_1?.optionCounts.opt_a, 1);

  store.resetPollVotesInStore('poll_live_1');
  const afterReset = store.getAllTalliesSnapshot();
  assert.equal(afterReset.poll_live_1, undefined);
});

test('adjustPollOptionVotes increases and decreases option counts cleanly with alias cleanup and zero floor', () => {
  const store = createPollVoteStore({ persist: false, secretOverride: 'test-admin-adjust-secret-123' });

  // Organic vote on opt_a
  const organic = store.castPollVote({
    pollId: 'poll_admin_adj',
    optionId: 'opt_a',
    identity: { rawClientIp: '203.0.113.10', voterToken: 'organic_voter_token_123456' },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
  });
  assert.equal(organic.ok, true);

  // Admin increases opt_a by +5 and opt_b by +3
  const incA = store.adjustPollOptionVotes({
    pollId: 'poll_admin_adj',
    optionId: 'opt_a',
    delta: 5,
    validOptionIds: OPTIONS,
  });
  assert.equal(incA.ok, true);
  if (incA.ok) {
    assert.equal(incA.appliedDelta, 5);
    assert.equal(incA.addedVotes.length, 5);
    assert.equal(incA.optionCounts.opt_a, 6);
    assert.equal(incA.totalVotes, 6);
    assert.ok(incA.addedVotes.every((row) => /^v_adm_[a-f0-9]+$/.test(row.vote_id)));
  }

  const incB = store.adjustPollOptionVotes({
    pollId: 'poll_admin_adj',
    optionId: 'opt_b',
    delta: 3,
    validOptionIds: OPTIONS,
  });
  assert.equal(incB.ok, true);
  if (incB.ok) {
    assert.equal(incB.optionCounts.opt_b, 3);
    assert.equal(incB.totalVotes, 9);
  }

  // Decrease opt_a by -4 -> removes 4 admin votes first, keeping organic + 1 admin vote (= 2)
  const decPartial = store.adjustPollOptionVotes({
    pollId: 'poll_admin_adj',
    optionId: 'opt_a',
    delta: -4,
    validOptionIds: OPTIONS,
  });
  assert.equal(decPartial.ok, true);
  if (decPartial.ok) {
    assert.equal(decPartial.appliedDelta, -4);
    assert.equal(decPartial.removedVoteIds.length, 4);
    assert.ok(decPartial.removedVoteIds.every((id) => id.startsWith('v_adm_')));
    assert.equal(decPartial.optionCounts.opt_a, 2);
    assert.equal(decPartial.totalVotes, 5);
  }

  // Decrease opt_b by -10 -> clamps at available 3 votes (never goes negative)
  const decFloor = store.adjustPollOptionVotes({
    pollId: 'poll_admin_adj',
    optionId: 'opt_b',
    delta: -10,
    validOptionIds: OPTIONS,
  });
  assert.equal(decFloor.ok, true);
  if (decFloor.ok) {
    assert.equal(decFloor.appliedDelta, -3);
    assert.equal(decFloor.optionCounts.opt_b, 0);
    assert.equal(decFloor.totalVotes, 2);
  }

  // Invalid delta (0 or > 1000) rejected cleanly
  const badZero = store.adjustPollOptionVotes({
    pollId: 'poll_admin_adj',
    optionId: 'opt_a',
    delta: 0,
    validOptionIds: OPTIONS,
  });
  assert.equal(badZero.ok, false);
});

test('loadStoreFromFile never overwrites an unreadable existing poll-votes.json with an empty store', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tu-poll-preserve-'));
  const filePath = path.join(tmpDir, 'poll-votes.json');
  const rawCorrupt = '{"broken": ';
  try {
    fs.writeFileSync(filePath, rawCorrupt, 'utf-8');
    const store = createPollVoteStore({ storeFile: filePath, secretOverride: 'test-preserve-secret-123' });
    assert.deepEqual(store.getAllTalliesSnapshot(), {});
    assert.equal(fs.readFileSync(filePath, 'utf-8'), rawCorrupt);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('preserves valid voteHistory entries even when poll tally map is absent', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tu-poll-history-'));
  const filePath = path.join(tmpDir, 'poll-votes.json');
  try {
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        ipHashSecret: 'a'.repeat(64),
        polls: {},
        voteHistory: [
          {
            id: 've_hist_keep_1',
            pollId: 'poll_archived_1',
            optionId: 'opt_a',
            action: 'cast',
            voterKind: 'web',
            voterLabel: 'Web Voter · #BEEF',
            votedAt: '2026-12-23T01:00:00.000Z',
          },
        ],
      }),
      'utf-8'
    );
    const store = createPollVoteStore({ storeFile: filePath, secretOverride: 'test-history-secret-123' });
    const recent = store.getRecentPollVotesSnapshot('poll_archived_1', 10);
    assert.equal(recent.length, 1);
    assert.equal(recent[0].id, 've_hist_keep_1');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

