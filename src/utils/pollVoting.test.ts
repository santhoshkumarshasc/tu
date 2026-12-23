import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLivePollTallyPatch,
  canSelectPollOption,
  reconcilePendingOptionAfterSync,
  resolveNextPendingOption,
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
