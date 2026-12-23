import assert from 'node:assert/strict';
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

test('new poll session starts at zero and prevents duplicate votes without cookies', () => {
  const store = createPollVoteStore({
    secretOverride: 'test-ephemeral-secret-key-123',
  });

  const started = store.startPollSession('poll_ephemeral_1', { reset: true });
  assert.deepEqual(started, { optionCounts: {}, totalVotes: 0 });

  const first = store.castPollVote({
    pollId: 'poll_ephemeral_1',
    optionId: 'opt_a',
    identity: { rawClientIp: '203.0.113.10' },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
    status: 'active',
  });
  assert.equal(first.ok, true);
  if (first.ok) {
    assert.equal(first.totalVotes, 1);
    assert.equal(first.optionCounts.opt_a, 1);
  }

  // Same IP -> BLOCKED
  const dupIp = store.castPollVote({
    pollId: 'poll_ephemeral_1',
    optionId: 'opt_b',
    identity: { rawClientIp: '203.0.113.10' },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
    status: 'active',
  });
  assert.equal(dupIp.ok, false);
  if (!dupIp.ok) assert.equal(dupIp.status, 409);

  // Same IPv6 /64 subnet -> BLOCKED
  const v6First = store.castPollVote({
    pollId: 'poll_ephemeral_1',
    optionId: 'opt_b',
    identity: { rawClientIp: '2001:db8:abcd:0001::11' },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
    status: 'active',
  });
  assert.equal(v6First.ok, true);

  const v6Dup = store.castPollVote({
    pollId: 'poll_ephemeral_1',
    optionId: 'opt_c',
    identity: { rawClientIp: '2001:db8:abcd:0001::9999' },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
    status: 'active',
  });
  assert.equal(v6Dup.ok, false);
  if (!v6Dup.ok) assert.equal(v6Dup.status, 409);

  // Signed-in UID across different IPs -> BLOCKED
  const uidVote = store.castPollVote({
    pollId: 'poll_ephemeral_1',
    optionId: 'opt_c',
    identity: { rawClientIp: '198.51.100.1', userUid: 'firebase_uid_123' },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
    status: 'active',
  });
  assert.equal(uidVote.ok, true);

  const uidDup = store.castPollVote({
    pollId: 'poll_ephemeral_1',
    optionId: 'opt_a',
    identity: { rawClientIp: '198.51.100.99', userUid: 'firebase_uid_123' },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
    status: 'active',
  });
  assert.equal(uidDup.ok, false);
  if (!uidDup.ok) assert.equal(uidDup.status, 409);

  // Bounded anonymous vote activity is recorded without PII (no raw IP or UID)
  const history = store.getRecentPollVotesSnapshot('poll_ephemeral_1', 50);
  assert.equal(history.length, 3);
  assert.equal(history[0].action, 'cast');
  assert.equal(JSON.stringify(history).includes('203.0.113.10'), false);
  assert.equal(JSON.stringify(history).includes('firebase_uid_123'), false);
});

test('switching vote with allowChangeVote updates single vote without increasing totalVotes', () => {
  const store = createPollVoteStore({
    secretOverride: 'test-ephemeral-switch-123',
  });

  const cast1 = store.castPollVote({
    pollId: 'poll_switch',
    optionId: 'opt_a',
    identity: { rawClientIp: '198.51.100.20' },
    validOptionIds: OPTIONS,
    allowChangeVote: true,
    status: 'active',
  });
  assert.equal(cast1.ok, true);

  const switched = store.castPollVote({
    pollId: 'poll_switch',
    optionId: 'opt_b',
    identity: { rawClientIp: '198.51.100.20' },
    validOptionIds: OPTIONS,
    allowChangeVote: true,
    status: 'active',
  });
  assert.equal(switched.ok, true);
  if (switched.ok) {
    assert.equal(switched.changed, true);
    assert.equal(switched.totalVotes, 1);
    assert.equal(switched.optionCounts.opt_a, 0);
    assert.equal(switched.optionCounts.opt_b, 1);
  }
});

test('automatically destroys temporary vote data when poll closes or session TTL expires', () => {
  let fakeNow = 1_700_000_000_000;
  const store = createPollVoteStore({
    secretOverride: 'test-ephemeral-expiry-123',
    sessionTtlMs: 60_000,
    nowFn: () => fakeNow,
  });

  const closesAtMs = fakeNow + 10_000;
  const v1 = store.castPollVote({
    pollId: 'poll_expiring',
    optionId: 'opt_a',
    identity: { rawClientIp: '203.0.113.55' },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
    closesAtMs,
    status: 'active',
  });
  assert.equal(v1.ok, true);
  assert.equal(store.getAllTalliesSnapshot().poll_expiring?.totalVotes, 1);

  // Advance clock past closing time -> session auto-destroys!
  fakeNow += 15_000;
  const lateVote = store.castPollVote({
    pollId: 'poll_expiring',
    optionId: 'opt_b',
    identity: { rawClientIp: '203.0.113.56' },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
    closesAtMs,
    status: 'active',
  });
  assert.equal(lateVote.ok, false);
  assert.equal(store.getAllTalliesSnapshot().poll_expiring, undefined);

  // Closed poll status immediately wipes session too
  store.castPollVote({
    pollId: 'poll_stop',
    optionId: 'opt_a',
    identity: { rawClientIp: '203.0.113.70' },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
    status: 'active',
  });
  assert.equal(store.getAllTalliesSnapshot().poll_stop?.totalVotes, 1);
  store.endPollSession('poll_stop');
  assert.equal(store.getAllTalliesSnapshot().poll_stop, undefined);
});

test('resetPollVotesInStore removes all temporary votes and allows re-voting', () => {
  const store = createPollVoteStore({
    secretOverride: 'test-ephemeral-reset-123',
  });

  const v1 = store.castPollVote({
    pollId: 'poll_reset_1',
    optionId: 'opt_a',
    identity: { rawClientIp: '203.0.113.44' },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
    status: 'active',
  });
  assert.equal(v1.ok, true);

  store.resetPollVotesInStore('poll_reset_1');
  assert.equal(store.getAllTalliesSnapshot().poll_reset_1, undefined);

  const v2 = store.castPollVote({
    pollId: 'poll_reset_1',
    optionId: 'opt_b',
    identity: { rawClientIp: '203.0.113.44' },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
    status: 'active',
  });
  assert.equal(v2.ok, true);
  if (v2.ok) {
    assert.equal(v2.totalVotes, 1);
    assert.equal(v2.optionCounts.opt_b, 1);
  }
});

test('adjustPollOptionVotes updates temporary tallies in memory with zero floor', () => {
  const store = createPollVoteStore({
    secretOverride: 'test-ephemeral-adjust-123',
  });

  store.castPollVote({
    pollId: 'poll_adj',
    optionId: 'opt_a',
    identity: { rawClientIp: '203.0.113.10' },
    validOptionIds: OPTIONS,
    allowChangeVote: false,
    status: 'active',
  });

  const inc = store.adjustPollOptionVotes({
    pollId: 'poll_adj',
    optionId: 'opt_a',
    delta: 5,
    validOptionIds: OPTIONS,
  });
  assert.equal(inc.ok, true);
  if (inc.ok) {
    assert.equal(inc.optionCounts.opt_a, 6);
    assert.equal(inc.totalVotes, 6);
  }

  const dec = store.adjustPollOptionVotes({
    pollId: 'poll_adj',
    optionId: 'opt_a',
    delta: -10,
    validOptionIds: OPTIONS,
  });
  assert.equal(dec.ok, true);
  if (dec.ok) {
    assert.equal(dec.appliedDelta, -6);
    assert.equal(dec.optionCounts.opt_a, 0);
    assert.equal(dec.totalVotes, 0);
  }
});
