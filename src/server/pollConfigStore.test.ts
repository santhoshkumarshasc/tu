import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  createPollInStore,
  deletePollFromStore,
  getPollFromStore,
  listAllPollsFromStore,
  listPublicPollsFromStore,
  patchPollInStore,
  protectAllPollsInStore,
  resetPollConfigMemoryCacheForTests,
  seedPollIntoStoreIfMissing,
  updatePollInStore,
} from './pollConfigStore.js';
import { createPollVoteStore } from './pollVoteStore.js';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'tu-poll-store-test-'));
}

const sampleDesign = {
  cardStyle: 'neon_frame' as const,
  optionRadius: 'rounded' as const,
  backgroundType: 'solid' as const,
  bgColor1: '#111827',
  bgColor2: '#B45309',
  bgPattern: 'diagonal' as const,
  bgImageUrl: '',
  bannerImageUrl: '',
  bgOverlayOpacity: 65,
  accentColor: '#F59E0B',
  textTone: 'light' as const,
  buttonAnimation: 'sheen_sweep' as const,
  animationSpeed: 'slow' as const,
};

test('pollConfigStore persists creates, updates, patches, and delete protection across reloads', () => {
  const dir = makeTempDir();
  const filePath = path.join(dir, 'polls.json');
  resetPollConfigMemoryCacheForTests();

  const created = createPollInStore(
    {
      id: 'poll_alpha',
      customSlug: 'landclaim',
      category: 'Community Poll',
      question: 'Enable Land Claim?',
      description: 'Vote now',
      actionLinkLabel: '',
      actionLinkUrl: '',
      options: [
        { id: 'opt_1', label: 'No', subtitle: '', emoji: '', imageUrl: '', color: '#EF4444' },
        { id: 'opt_2', label: 'Yes', subtitle: '', emoji: '', imageUrl: '', color: '#22C55E' },
      ],
      status: 'active',
      pinned: true,
      allowChangeVote: true,
      resultsVisibility: 'always',
      closesAt: null,
      protectedFromDelete: true,
      archived: false,
      liveUpdateNote: '',
      tags: ['SMP'],
      design: sampleDesign,
      createdBy: 'admin_1',
      updatedBy: 'admin_1',
    },
    filePath
  );
  assert.equal(created.ok, true);
  assert.equal(fs.existsSync(filePath), true);
  assert.equal(fs.existsSync(`${filePath}.bak`), true);

  // Duplicate slug blocked
  const dup = createPollInStore(
    {
      id: 'poll_beta',
      customSlug: 'landclaim',
      category: 'Community Poll',
      question: 'Another poll?',
      description: '',
      actionLinkLabel: '',
      actionLinkUrl: '',
      options: [
        { id: 'opt_1', label: 'A', subtitle: '', emoji: '', imageUrl: '', color: '#22C55E' },
        { id: 'opt_2', label: 'B', subtitle: '', emoji: '', imageUrl: '', color: '#3B82F6' },
      ],
      status: 'draft',
      pinned: false,
      allowChangeVote: false,
      resultsVisibility: 'always',
      closesAt: null,
      protectedFromDelete: true,
      archived: false,
      liveUpdateNote: '',
      tags: [],
      design: sampleDesign,
      createdBy: 'admin_1',
      updatedBy: 'admin_1',
    },
    filePath
  );
  assert.equal(dup.ok, false);

  // Update increments revision
  const updated = updatePollInStore(
    'poll_alpha',
    {
      customSlug: 'landclaim',
      category: 'Community Poll',
      question: 'Enable Land Claim Season 2?',
      description: 'Updated description',
      actionLinkLabel: '',
      actionLinkUrl: '',
      options: [
        { id: 'opt_1', label: 'No', subtitle: '', emoji: '', imageUrl: '', color: '#EF4444' },
        { id: 'opt_2', label: 'Yes', subtitle: '', emoji: '', imageUrl: '', color: '#22C55E' },
      ],
      status: 'active',
      pinned: true,
      allowChangeVote: true,
      resultsVisibility: 'always',
      closesAt: null,
      protectedFromDelete: true,
      archived: false,
      liveUpdateNote: 'Updated wording',
      tags: ['SMP', 'Season 2'],
      design: sampleDesign,
      updatedBy: 'admin_1',
    },
    'admin_1',
    filePath
  );
  assert.equal(updated.ok, true);
  if (updated.ok) {
    assert.equal(updated.poll.revision, 2);
  }

  // Delete blocked while protected
  const blockedDelete = deletePollFromStore('poll_alpha', filePath);
  assert.equal(blockedDelete.ok, false);

  // Simulate restart (clear in-memory cache)
  resetPollConfigMemoryCacheForTests();
  const bySlug = getPollFromStore('landclaim', filePath);
  assert.ok(bySlug);
  assert.equal(bySlug.question, 'Enable Land Claim Season 2?');
  assert.equal(bySlug.revision, 2);
  assert.equal(listAllPollsFromStore(filePath).length, 1);
  assert.equal(listPublicPollsFromStore(filePath).length, 1);

  // Unlock and delete
  patchPollInStore('poll_alpha', { protectedFromDelete: false }, 'admin_1', filePath);
  assert.equal(protectAllPollsInStore('admin_1', filePath), 1);
  assert.equal(deletePollFromStore('poll_alpha', filePath).ok, false);
  patchPollInStore('poll_alpha', { protectedFromDelete: false }, 'admin_1', filePath);
  assert.equal(deletePollFromStore('poll_alpha', filePath).ok, true);
  assert.equal(listAllPollsFromStore(filePath).length, 0);

  // Seed helper restores missing poll cleanly without overwriting existing
  assert.equal(
    seedPollIntoStoreIfMissing(
      {
        id: 'poll_seed',
        question: 'Seeded Poll?',
        options: [
          { id: 'opt_1', label: 'Yes', color: '#22C55E' },
          { id: 'opt_2', label: 'No', color: '#EF4444' },
        ],
        status: 'active',
        design: sampleDesign,
      },
      'poll_seed',
      filePath
    ),
    true
  );
  assert.equal(
    seedPollIntoStoreIfMissing({ id: 'poll_seed', question: 'Overwrite?' }, 'poll_seed', filePath),
    false
  );
  assert.equal(getPollFromStore('poll_seed', filePath)?.question, 'Seeded Poll?');

  fs.rmSync(dir, { recursive: true, force: true });
});

test('pollVoteStore persists votes, tallies, and duplicate checks across restarts when filePath is set', () => {
  const dir = makeTempDir();
  const filePath = path.join(dir, 'poll-votes.json');

  const store1 = createPollVoteStore({ filePath, persistToDisk: true });
  const v1 = store1.castPollVote({
    pollId: 'poll_persist',
    optionId: 'opt_1',
    identity: { rawClientIp: '203.0.113.10' },
    validOptionIds: ['opt_1', 'opt_2'],
    allowChangeVote: false,
    closesAtMs: null,
    status: 'active',
  });
  assert.equal(v1.ok, true);
  assert.equal(fs.existsSync(filePath), true);
  assert.equal(fs.existsSync(`${filePath}.bak`), true);

  // New instance simulates server restart
  const store2 = createPollVoteStore({ filePath, persistToDisk: true });
  const snap = store2.getAllTalliesSnapshot();
  assert.equal(snap.poll_persist.totalVotes, 1);
  assert.equal(snap.poll_persist.optionCounts.opt_1, 1);

  // Duplicate vote from same IP still blocked after restart
  const dup = store2.castPollVote({
    pollId: 'poll_persist',
    optionId: 'opt_2',
    identity: { rawClientIp: '203.0.113.10' },
    validOptionIds: ['opt_1', 'opt_2'],
    allowChangeVote: false,
    closesAtMs: null,
    status: 'active',
  });
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.status, 409);

  // Anonymous vote activity persists across restart without PII
  const history = store2.getRecentPollVotesSnapshot('poll_persist', 20);
  assert.equal(history.length, 1);
  assert.equal(history[0].optionId, 'opt_1');
  assert.equal(history[0].action, 'cast');
  assert.equal(JSON.stringify(history).includes('203.0.113.10'), false);

  // Closing/expiring poll rejects new votes while preserving saved vote tallies
  const closedReject = store2.castPollVote({
    pollId: 'poll_persist',
    optionId: 'opt_2',
    identity: { rawClientIp: '203.0.113.22' },
    validOptionIds: ['opt_1', 'opt_2'],
    allowChangeVote: false,
    closesAtMs: null,
    status: 'closed',
  });
  assert.equal(closedReject.ok, false);
  if (!closedReject.ok) assert.equal(closedReject.status, 400);
  assert.equal(store2.getAllTalliesSnapshot().poll_persist.totalVotes, 1);

  const expiredReject = store2.castPollVote({
    pollId: 'poll_persist',
    optionId: 'opt_2',
    identity: { rawClientIp: '203.0.113.23' },
    validOptionIds: ['opt_1', 'opt_2'],
    allowChangeVote: false,
    closesAtMs: Date.now() - 5_000,
    status: 'active',
  });
  assert.equal(expiredReject.ok, false);
  if (!expiredReject.ok) assert.equal(expiredReject.status, 400);
  assert.equal(store2.getAllTalliesSnapshot().poll_persist.totalVotes, 1);

  // Explicit endPollSession in persistent mode also preserves saved counts
  store2.endPollSession('poll_persist');
  assert.equal(store2.getAllTalliesSnapshot().poll_persist.totalVotes, 1);

  // Explicit reset clears both votes and anonymous activity history
  store2.resetPollVotesInStore('poll_persist');
  assert.equal(store2.getAllTalliesSnapshot().poll_persist, undefined);
  assert.equal(store2.getRecentPollVotesSnapshot('poll_persist', 20).length, 0);

  fs.rmSync(dir, { recursive: true, force: true });
});
