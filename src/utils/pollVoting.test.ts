import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLivePollTallyPatch,
  applyLivePollVoteActivityEvent,
  applyPendingVoteDelta,
  canSelectPollOption,
  computePreviewPollTallies,
  formatOptionVoteSummary,
  reconcilePendingOptionAfterSync,
  resolveNextPendingOption,
  sanitizeCustomVoteStep,
} from './pollVoting';

test('poll option selection requires confirmation and allows toggling pending selection', () => {
  assert.equal(
    canSelectPollOption({
      status: 'active',
      allowChangeVote: true,
      activeVoteId: null,
      optionId: 'opt_1',
      submittingOptionId: null,
    }),
    true
  );

  // Clicking stages pending choice rather than directly submitting
  const staged = resolveNextPendingOption(null, 'opt_1', null);
  assert.equal(staged, 'opt_1');

  // Clicking the same pending option clears confirmation bar
  const cancelled = resolveNextPendingOption(staged, 'opt_1', null);
  assert.equal(cancelled, null);

  // Clicking another option switches pending choice
  const switched = resolveNextPendingOption('opt_1', 'opt_2', null);
  assert.equal(switched, 'opt_2');

  // Clicking already confirmed live option does not re-stage
  const unchanged = resolveNextPendingOption(null, 'opt_1', 'opt_1', false);
  assert.equal(unchanged, null);
});

test('canSelectPollOption blocks closed, locked, or in-flight votes', () => {
  assert.equal(
    canSelectPollOption({
      status: 'closed',
      allowChangeVote: true,
      activeVoteId: null,
      optionId: 'opt_1',
      submittingOptionId: null,
    }),
    false
  );

  assert.equal(
    canSelectPollOption({
      status: 'active',
      closesAtMs: 1000,
      nowMs: 2000,
      allowChangeVote: true,
      activeVoteId: null,
      optionId: 'opt_1',
      submittingOptionId: null,
    }),
    false
  );

  assert.equal(
    canSelectPollOption({
      status: 'active',
      allowChangeVote: false,
      activeVoteId: 'opt_1',
      optionId: 'opt_2',
      submittingOptionId: null,
    }),
    false
  );

  assert.equal(
    canSelectPollOption({
      status: 'active',
      allowChangeVote: true,
      activeVoteId: null,
      optionId: 'opt_2',
      submittingOptionId: 'opt_1',
    }),
    false
  );
});

test('reconcilePendingOptionAfterSync clears stale pending state after close or live sync', () => {
  assert.equal(
    reconcilePendingOptionAfterSync('opt_1', {
      isClosed: true,
      allowChangeVote: true,
      activeVoteId: null,
      optionIds: ['opt_1', 'opt_2'],
    }),
    null
  );

  assert.equal(
    reconcilePendingOptionAfterSync('opt_2', {
      isClosed: false,
      allowChangeVote: true,
      activeVoteId: 'opt_2',
      optionIds: ['opt_1', 'opt_2'],
    }),
    null
  );

  assert.equal(
    reconcilePendingOptionAfterSync('opt_2', {
      isClosed: false,
      allowChangeVote: true,
      activeVoteId: 'opt_1',
      optionIds: ['opt_1', 'opt_2'],
    }),
    'opt_2'
  );
});

test('applyLivePollTallyPatch updates and resets live poll tallies immutably', () => {
  const initial = {
    poll_1: { optionCounts: { opt_1: 2, opt_2: 1 }, totalVotes: 3 },
  };
  const voted = applyLivePollTallyPatch(initial, {
    type: 'vote',
    pollId: 'poll_1',
    optionCounts: { opt_1: 3, opt_2: 1 },
    totalVotes: 4,
  });
  assert.equal(voted.poll_1.totalVotes, 4);
  assert.equal(voted.poll_1.optionCounts.opt_1, 3);
  assert.equal(initial.poll_1.totalVotes, 3);

  const reset = applyLivePollTallyPatch(voted, {
    type: 'reset',
    pollId: 'poll_1',
    optionCounts: {},
    totalVotes: 0,
  });
  assert.deepEqual(reset.poll_1, { optionCounts: {}, totalVotes: 0 });
});

test('formatOptionVoteSummary formats live vote counts and percentages cleanly', () => {
  assert.equal(formatOptionVoteSummary(0, 0), '0 votes · 0%');
  assert.equal(formatOptionVoteSummary(1, 25), '1 vote · 25%');
  assert.equal(formatOptionVoteSummary(12, 75), '12 votes · 75%');
  assert.equal(formatOptionVoteSummary(-3, 140), '0 votes · 100%');
});

test('applyLivePollVoteActivityEvent appends votes and clears entries on reset', () => {
  const afterCast = applyLivePollVoteActivityEvent([], {
    type: 'vote',
    pollId: 'poll_1',
    optionCounts: { opt_1: 1 },
    totalVotes: 1,
    voteEvent: {
      id: 've_1',
      pollId: 'poll_1',
      optionId: 'opt_1',
      action: 'cast',
      voterKind: 'web',
      voterLabel: 'Web Voter · #AAAA',
      votedAt: '2026-12-23T01:00:00.000Z',
    },
  });
  assert.equal(afterCast.length, 1);

  const afterReset = applyLivePollVoteActivityEvent(afterCast, {
    type: 'reset',
    pollId: 'poll_1',
    optionCounts: {},
    totalVotes: 0,
  });
  assert.equal(afterReset.length, 0);
});

test('sanitizeCustomVoteStep clamps custom vote step cleanly between 1 and 1000', () => {
  assert.equal(sanitizeCustomVoteStep('15'), 15);
  assert.equal(sanitizeCustomVoteStep(25.9), 25);
  assert.equal(sanitizeCustomVoteStep(0), 1);
  assert.equal(sanitizeCustomVoteStep(-12), 1);
  assert.equal(sanitizeCustomVoteStep('abc'), 1);
  assert.equal(sanitizeCustomVoteStep(9999), 1000);
});

test('applyPendingVoteDelta stages deltas, clamps at zero/max, and removes zero entries', () => {
  const afterInc = applyPendingVoteDelta({}, 'opt_1', 5, 2);
  assert.deepEqual(afterInc, { opt_1: 5 });

  // Decreasing below zero total clamps to -baseCount (-2)
  const clampedZero = applyPendingVoteDelta(afterInc, 'opt_1', -20, 2);
  assert.deepEqual(clampedZero, { opt_1: -2 });

  // Returning back to zero deletes the pending key
  const backToZero = applyPendingVoteDelta(clampedZero, 'opt_1', 2, 2);
  assert.deepEqual(backToZero, {});

  // Caps positive staged change at maxAbsDelta (1000)
  const cappedMax = applyPendingVoteDelta({ opt_1: 995 }, 'opt_1', 20, 10);
  assert.deepEqual(cappedMax, { opt_1: 1000 });
});

test('computePreviewPollTallies computes live preview totals and net delta accurately', () => {
  const preview = computePreviewPollTallies(
    ['opt_1', 'opt_2', 'opt_3'],
    { opt_1: 4, opt_2: 1, opt_3: 0 },
    { opt_1: 3, opt_2: -1 }
  );
  assert.deepEqual(preview.optionCounts, { opt_1: 7, opt_2: 0, opt_3: 0 });
  assert.equal(preview.totalVotes, 7);
  assert.equal(preview.netDelta, 2);
  assert.equal(preview.changedOptionCount, 2);
});

