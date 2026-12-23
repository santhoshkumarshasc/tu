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
  setCampaignOptionCounts,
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

test('setCampaignOptionCounts updates custom totals cleanly without mutating real voters and clears on reset', () => {
  const storePath = createTempStorePath();
  setVotingStorePathForTests(storePath);
  try {
    upsertCachedCampaignMeta({
      id: 'custom-counts',
      title: 'Custom Vote Counts',
      status: 'active',
      loginMode: 'both',
      allowChangeVote: true,
      closesAtMs: null,
      optionIds: ['alpha', 'beta'],
      updatedAt: new Date().toISOString(),
    });

    castVerifiedVote({
      campaignId: 'custom-counts',
      voterKey: 'discord:10',
      provider: 'discord',
      displayName: 'RealVoter',
      optionId: 'alpha',
      validOptionIds: ['alpha', 'beta'],
      loginMode: 'both',
      allowChangeVote: true,
      status: 'active',
      closesAtMs: null,
    });

    const adjusted = setCampaignOptionCounts({
      campaignId: 'custom-counts',
      targetCounts: { alpha: 15, beta: 7 },
      validOptionIds: ['alpha', 'beta'],
    });
    assert.equal(adjusted.ok, true);
    if (adjusted.ok) {
      assert.equal(adjusted.optionCounts.alpha, 15);
      assert.equal(adjusted.optionCounts.beta, 7);
      assert.equal(adjusted.totalVotes, 22);
    }

    // Real voter list stays untouched
    assert.equal(listCampaignVoters('custom-counts').length, 1);

    // Subsequent real vote adds on top of custom offset cleanly
    const secondVote = castVerifiedVote({
      campaignId: 'custom-counts',
      voterKey: 'google:20',
      provider: 'google',
      displayName: 'RealVoter2',
      optionId: 'beta',
      validOptionIds: ['alpha', 'beta'],
      loginMode: 'both',
      allowChangeVote: true,
      status: 'active',
      closesAtMs: null,
    });
    assert.equal(secondVote.ok, true);
    if (secondVote.ok) {
      assert.equal(secondVote.optionCounts.alpha, 15);
      assert.equal(secondVote.optionCounts.beta, 8);
      assert.equal(secondVote.totalVotes, 23);
    }

    // Rejects invalid option ID
    const invalidOpt = setCampaignOptionCounts({
      campaignId: 'custom-counts',
      targetCounts: { unknown: 5 },
      validOptionIds: ['alpha', 'beta'],
    });
    assert.equal(invalidOpt.ok, false);

    // Lowering below real count sets displayed count to 0; next new vote MUST continue from 0 -> 1
    const lowered = setCampaignOptionCounts({
      campaignId: 'custom-counts',
      targetCounts: { alpha: 0, beta: 0 },
      validOptionIds: ['alpha', 'beta'],
    });
    assert.equal(lowered.ok, true);
    if (lowered.ok) {
      assert.equal(lowered.totalVotes, 0);
    }

    // Existing voter switching away keeps floor at 0 while incrementing target option to 1
    const switchedAfterLower = castVerifiedVote({
      campaignId: 'custom-counts',
      voterKey: 'discord:10',
      provider: 'discord',
      displayName: 'RealVoter',
      optionId: 'beta',
      validOptionIds: ['alpha', 'beta'],
      loginMode: 'both',
      allowChangeVote: true,
      status: 'active',
      closesAtMs: null,
    });
    assert.equal(switchedAfterLower.ok, true);
    if (switchedAfterLower.ok) {
      assert.equal(switchedAfterLower.optionCounts.alpha, 0);
      assert.equal(switchedAfterLower.optionCounts.beta, 1);
      assert.equal(switchedAfterLower.totalVotes, 1);
    }

    // Brand new voter for alpha continues directly from 0 -> 1 (not swallowed by negative offset)
    const freshAlphaVote = castVerifiedVote({
      campaignId: 'custom-counts',
      voterKey: 'discord:30',
      provider: 'discord',
      displayName: 'NewVoter',
      optionId: 'alpha',
      validOptionIds: ['alpha', 'beta'],
      loginMode: 'both',
      allowChangeVote: true,
      status: 'active',
      closesAtMs: null,
    });
    assert.equal(freshAlphaVote.ok, true);
    if (freshAlphaVote.ok) {
      assert.equal(freshAlphaVote.optionCounts.alpha, 1);
      assert.equal(freshAlphaVote.optionCounts.beta, 1);
      assert.equal(freshAlphaVote.totalVotes, 2);
    }

    resetCampaignVotes('custom-counts');
    const afterReset = getVotingStateSnapshot(['custom-counts'], []);
    assert.equal(afterReset.tallies['custom-counts']?.totalVotes, 0);
    assert.equal(afterReset.tallies['custom-counts']?.optionCounts.alpha, 0);
    assert.equal(afterReset.tallies['custom-counts']?.optionCounts.beta, 0);
  } finally {
    setVotingStorePathForTests(null);
    fs.rmSync(path.dirname(storePath), { recursive: true, force: true });
  }
});

