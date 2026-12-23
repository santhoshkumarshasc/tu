import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  castVerifiedVote,
  getVotingStateSnapshot,
  listCampaignVoters,
  resetCampaignVotes,
  setVotingStorePathForTests,
  upsertCachedCampaignMeta,
} from './votingStore.js';

function createTempStorePath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tu-voting-test-'));
  return path.join(dir, 'voting-store.json');
}

test('castVerifiedVote accepts Discord and Google voters and prevents duplicate votes when locked', () => {
  const storePath = createTempStorePath();
  setVotingStorePathForTests(storePath);
  try {
    upsertCachedCampaignMeta({
      id: 'event-vote',
      title: 'Weekend Event',
      status: 'active',
      loginMode: 'both',
      allowChangeVote: false,
      closesAtMs: null,
      optionIds: ['pvp', 'build'],
      updatedAt: new Date().toISOString(),
    });

    const first = castVerifiedVote({
      campaignId: 'event-vote',
      voterKey: 'discord:123456',
      provider: 'discord',
      displayName: 'TamilPlayer',
      optionId: 'pvp',
      validOptionIds: ['pvp', 'build'],
      loginMode: 'both',
      allowChangeVote: false,
      status: 'active',
      closesAtMs: null,
    });
    assert.equal(first.ok, true);
    if (first.ok) {
      assert.equal(first.totalVotes, 1);
      assert.equal(first.optionCounts.pvp, 1);
    }

    const dup = castVerifiedVote({
      campaignId: 'event-vote',
      voterKey: 'discord:123456',
      provider: 'discord',
      displayName: 'TamilPlayer',
      optionId: 'build',
      validOptionIds: ['pvp', 'build'],
      loginMode: 'both',
      allowChangeVote: false,
      status: 'active',
      closesAtMs: null,
    });
    assert.equal(dup.ok, false);
    if (!dup.ok) assert.equal(dup.status, 409);

    const second = castVerifiedVote({
      campaignId: 'event-vote',
      voterKey: 'google:uid_abc',
      provider: 'google',
      displayName: 'GooglePlayer',
      optionId: 'build',
      validOptionIds: ['pvp', 'build'],
      loginMode: 'both',
      allowChangeVote: false,
      status: 'active',
      closesAtMs: null,
    });
    assert.equal(second.ok, true);
    if (second.ok) {
      assert.equal(second.totalVotes, 2);
      assert.equal(second.optionCounts.pvp, 1);
      assert.equal(second.optionCounts.build, 1);
    }

    const snap = getVotingStateSnapshot(['event-vote'], ['discord:123456']);
    assert.equal(snap.tallies['event-vote']?.totalVotes, 2);
    assert.equal(snap.myVotes['event-vote']?.optionId, 'pvp');
    assert.equal(listCampaignVoters('event-vote').length, 2);
  } finally {
    setVotingStorePathForTests(null);
    fs.rmSync(path.dirname(storePath), { recursive: true, force: true });
  }
});

test('castVerifiedVote enforces loginMode, deadline, invalid option, vote switching, and reset', () => {
  const storePath = createTempStorePath();
  setVotingStorePathForTests(storePath);
  try {
    const discordOnly = castVerifiedVote({
      campaignId: 'd-only',
      voterKey: 'google:uid_1',
      provider: 'google',
      displayName: 'GUser',
      optionId: 'a',
      validOptionIds: ['a', 'b'],
      loginMode: 'discord',
      allowChangeVote: true,
      status: 'active',
      closesAtMs: null,
    });
    assert.equal(discordOnly.ok, false);
    if (!discordOnly.ok) assert.equal(discordOnly.status, 403);

    const expired = castVerifiedVote({
      campaignId: 'exp',
      voterKey: 'discord:1',
      provider: 'discord',
      displayName: 'DUser',
      optionId: 'a',
      validOptionIds: ['a', 'b'],
      loginMode: 'both',
      allowChangeVote: true,
      status: 'active',
      closesAtMs: 1000,
      nowMs: 2000,
    });
    assert.equal(expired.ok, false);
    if (!expired.ok) assert.equal(expired.status, 400);

    const badOpt = castVerifiedVote({
      campaignId: 'switch',
      voterKey: 'discord:2',
      provider: 'discord',
      displayName: 'DUser2',
      optionId: 'fake',
      validOptionIds: ['a', 'b'],
      loginMode: 'both',
      allowChangeVote: true,
      status: 'active',
      closesAtMs: null,
    });
    assert.equal(badOpt.ok, false);

    const v1 = castVerifiedVote({
      campaignId: 'switch',
      voterKey: 'discord:2',
      provider: 'discord',
      displayName: 'DUser2',
      optionId: 'a',
      validOptionIds: ['a', 'b'],
      loginMode: 'both',
      allowChangeVote: true,
      status: 'active',
      closesAtMs: null,
    });
    assert.equal(v1.ok, true);

    const v2 = castVerifiedVote({
      campaignId: 'switch',
      voterKey: 'discord:2',
      provider: 'discord',
      displayName: 'DUser2',
      optionId: 'b',
      validOptionIds: ['a', 'b'],
      loginMode: 'both',
      allowChangeVote: true,
      status: 'active',
      closesAtMs: null,
    });
    assert.equal(v2.ok, true);
    if (v2.ok) {
      assert.equal(v2.changed, true);
      assert.equal(v2.totalVotes, 1);
      assert.equal(v2.optionCounts.a, 0);
      assert.equal(v2.optionCounts.b, 1);
    }

    resetCampaignVotes('switch');
    const afterReset = getVotingStateSnapshot(['switch'], ['discord:2']);
    assert.equal(afterReset.tallies.switch?.totalVotes, 0);
    assert.equal(afterReset.myVotes.switch, undefined);
  } finally {
    setVotingStorePathForTests(null);
    fs.rmSync(path.dirname(storePath), { recursive: true, force: true });
  }
});
