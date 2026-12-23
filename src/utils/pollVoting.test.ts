import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLivePollTallyPatch,
  applyLivePollVoteActivityEvent,
  applyPendingVoteDelta,
  buildPollBackupJson,
  buildPollResultsCsv,
  buildPollShareMessage,
  canDeletePoll,
  canSelectPollOption,
  computePreviewPollTallies,
  findLeadingPollOption,
  formatOptionVoteSummary,
  formatPollCountdown,
  reconcilePendingOptionAfterSync,
  reorderPollOptions,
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

test('canDeletePoll enforces fail-safe protectedFromDelete lock strictly', () => {
  assert.equal(canDeletePoll({ protectedFromDelete: true }), false);
  assert.equal(canDeletePoll({ protectedFromDelete: false }), true);
  assert.equal(canDeletePoll({}), false);
  assert.equal(canDeletePoll(null), false);
});

test('reorderPollOptions moves options immutably and ignores out-of-range indices', () => {
  const initial = [
    { id: 'opt_1', label: 'A' },
    { id: 'opt_2', label: 'B' },
    { id: 'opt_3', label: 'C' },
  ];
  const moved = reorderPollOptions(initial, 2, 0);
  assert.deepEqual(
    moved.map((o) => o.id),
    ['opt_3', 'opt_1', 'opt_2']
  );
  assert.deepEqual(
    initial.map((o) => o.id),
    ['opt_1', 'opt_2', 'opt_3']
  );
  assert.equal(reorderPollOptions(initial, 1, 1), initial);
  assert.equal(reorderPollOptions(initial, -1, 1), initial);
  assert.equal(reorderPollOptions(initial, 0, 5), initial);
});

test('formatPollCountdown handles no-expiry, ended, days, hours, and urgent minutes', () => {
  const now = 1_700_000_000_000;
  assert.deepEqual(formatPollCountdown(null, now), {
    label: 'No Expiry · Saved',
    expired: false,
    urgent: false,
  });
  assert.deepEqual(formatPollCountdown(now - 1000, now), {
    label: 'Ended · Saved',
    expired: true,
    urgent: false,
  });
  assert.deepEqual(formatPollCountdown(now + (2 * 24 + 5) * 3_600_000, now), {
    label: 'Ends in 2d 5h',
    expired: false,
    urgent: false,
  });
  assert.deepEqual(formatPollCountdown(now + (3 * 60 + 15) * 60_000, now), {
    label: 'Ends in 3h 15m',
    expired: false,
    urgent: true,
  });
  assert.deepEqual(formatPollCountdown(now + 20 * 60_000, now), {
    label: 'Ends in 20m',
    expired: false,
    urgent: true,
  });
});

test('buildPollResultsCsv neutralizes formula injection and escapes commas/quotes', () => {
  const csv = buildPollResultsCsv({
    id: 'poll_1',
    customSlug: 'test-poll',
    category: 'Events, "SMP"',
    question: '=SUM(A1:A2)',
    description: '',
    status: 'active',
    totalVotes: 4,
    optionCounts: { opt_1: 3, opt_2: 1 },
    options: [
      { id: 'opt_1', label: '=cmd|calc', emoji: '' },
      { id: 'opt_2', label: 'Build, Explore', emoji: '🧱' },
    ],
    protectedFromDelete: true,
    archived: false,
    closesAt: null,
    createdAt: null,
    updatedAt: null,
  });
  const rows = csv.split('\r\n');
  assert.equal(rows.length, 3);
  assert.ok(rows[1].includes("'=cmd|calc"));
  assert.ok(rows[1].includes('"Events, ""SMP"""'));
  assert.ok(rows[1].includes(',yes,'));
  assert.ok(rows[2].includes('"🧱 Build, Explore"'));
  assert.ok(rows[2].includes(',25%,4'));
});

test('buildPollBackupJson, buildPollShareMessage, and findLeadingPollOption compute expected outputs', () => {
  const poll = {
    id: 'poll_2',
    customSlug: 'weekend-event',
    category: 'Community',
    question: 'Next Weekend Event?',
    description: 'Pick one',
    status: 'active',
    totalVotes: 10,
    optionCounts: { opt_1: 2, opt_2: 8 },
    options: [
      { id: 'opt_1', label: 'PvP', emoji: '⚔️' },
      { id: 'opt_2', label: 'Build Battle', emoji: '🏗️' },
    ],
    protectedFromDelete: true,
    archived: false,
    tags: ['event'],
    liveUpdateNote: 'Added extra build time!',
    revision: 3,
    closesAt: new Date('2026-12-31T00:00:00.000Z'),
    createdAt: new Date('2026-12-20T00:00:00.000Z'),
    updatedAt: new Date('2026-12-23T00:00:00.000Z'),
  };

  const backup = JSON.parse(buildPollBackupJson([poll]));
  assert.equal(backup.pollCount, 1);
  assert.equal(backup.totalVotes, 10);
  assert.equal(backup.polls[0].protectedFromDelete, true);
  assert.equal(backup.polls[0].options[1].percentage, 80);

  const share = buildPollShareMessage(poll, 'https://example.com/polls/weekend-event');
  assert.ok(share.includes('Next Weekend Event?'));
  assert.ok(share.includes('Update: Added extra build time!'));
  assert.ok(share.includes('Vote now (10 votes): https://example.com/polls/weekend-event'));

  assert.deepEqual(findLeadingPollOption(poll.options, poll.optionCounts, poll.totalVotes), {
    optionId: 'opt_2',
    label: '🏗️ Build Battle',
    count: 8,
    pct: 80,
  });
  assert.equal(findLeadingPollOption(poll.options, {}, 0), null);
});


