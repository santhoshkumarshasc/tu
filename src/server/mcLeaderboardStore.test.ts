import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import {
  clearSyncedLeaderboardForTests,
  getSyncedLeaderboard,
  normalizeLeaderboardCategory,
  normalizeMinecraftLeaderboardPayload,
  upsertSyncedLeaderboard,
} from './mcLeaderboardStore.js';
import {
  resolveVerifyCodeSigningKey,
  signVerificationCodeToken,
  verifyVerificationCodeToken,
} from './oauthSessionCrypto.js';

const LEADERBOARD_FILE = path.resolve(process.cwd(), '.data', 'mc-leaderboard.json');

test('normalizeLeaderboardCategory maps common Minecraft stat aliases', () => {
  assert.equal(normalizeLeaderboardCategory('balance'), 'Balance');
  assert.equal(normalizeLeaderboardCategory('coins'), 'Balance');
  assert.equal(normalizeLeaderboardCategory('playtime'), 'Playtime');
  assert.equal(normalizeLeaderboardCategory('PLAYER_KILLS'), 'Kills');
  assert.equal(normalizeLeaderboardCategory('blocks'), 'Builds');
  assert.equal(normalizeLeaderboardCategory('event_wins'), 'Events');
  assert.equal(normalizeLeaderboardCategory('unknown_stat'), null);
});

test('normalizeMinecraftLeaderboardPayload parses wide player rows including ticks & kills', () => {
  const res = normalizeMinecraftLeaderboardPayload({
    mode: 'merge',
    seasonLabel: 'Season 2',
    entries: [
      {
        ign: 'KarthikMC',
        balance: 12500,
        playtimeTicks: 72000 * 14, // 14 hours
        kills: 9,
        clan: 'Madurai',
      },
      {
        ign: 'AnbuSMP',
        playtimeHours: 22.5,
        playerKills: 17,
      },
    ],
  });

  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.data.mode, 'merge');
  assert.equal(res.data.seasonLabel, 'Season 2');
  assert.equal(res.data.entries.length, 5);

  const karthikPlay = res.data.entries.find(
    (e) => e.ign === 'KarthikMC' && e.category === 'Playtime'
  );
  assert.ok(karthikPlay);
  assert.equal(karthikPlay.value, 14);
  assert.equal(karthikPlay.clan, 'Madurai');

  const anbuKills = res.data.entries.find((e) => e.ign === 'AnbuSMP' && e.category === 'Kills');
  assert.ok(anbuKills);
  assert.equal(anbuKills.value, 17);
});

test('normalizeMinecraftLeaderboardPayload parses categories map and rejects invalid bodies', () => {
  const bad = normalizeMinecraftLeaderboardPayload({ hello: 'world' });
  assert.equal(bad.ok, false);

  const good = normalizeMinecraftLeaderboardPayload({
    categories: {
      Balance: [{ player: 'Vetri', value: 9000 }],
      Builds: [{ username: 'Selva', score: 1500 }],
    },
  });
  assert.equal(good.ok, true);
  if (!good.ok) return;
  assert.equal(good.data.entries.length, 2);
  assert.equal(good.data.entries[0]?.category, 'Balance');
  assert.equal(good.data.entries[1]?.category, 'Builds');
});

test('upsertSyncedLeaderboard merges, replaces touched categories, and sorts descending', (t) => {
  const hadExistingFile = fs.existsSync(LEADERBOARD_FILE);
  const previousContent = hadExistingFile ? fs.readFileSync(LEADERBOARD_FILE, 'utf-8') : null;

  t.after(() => {
    clearSyncedLeaderboardForTests();
    if (hadExistingFile && previousContent !== null) {
      fs.writeFileSync(LEADERBOARD_FILE, previousContent, 'utf-8');
    } else if (fs.existsSync(LEADERBOARD_FILE)) {
      fs.unlinkSync(LEADERBOARD_FILE);
    }
  });

  clearSyncedLeaderboardForTests();

  const first = normalizeMinecraftLeaderboardPayload({
    entries: [
      { ign: 'PlayerA', balance: 500, kills: 3 },
      { ign: 'PlayerB', balance: 1200, kills: 8 },
    ],
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  upsertSyncedLeaderboard(first.data);

  const second = normalizeMinecraftLeaderboardPayload({
    mode: 'merge',
    entries: [{ ign: 'PlayerA', kills: 15 }],
  });
  assert.equal(second.ok, true);
  if (!second.ok) return;
  upsertSyncedLeaderboard(second.data);

  const snapshot = getSyncedLeaderboard();
  assert.ok(snapshot.syncedAt);
  const killsRows = snapshot.entries.filter((e) => e.category === 'Kills');
  assert.equal(killsRows.length, 2);
  assert.equal(killsRows[0]?.ign, 'PlayerA');
  assert.equal(killsRows[0]?.value, 15);
  assert.equal(killsRows[1]?.ign, 'PlayerB');

  // Balance rows should still remain untouched by Kills-only merge
  const balanceRows = snapshot.entries.filter((e) => e.category === 'Balance');
  assert.equal(balanceRows.length, 2);
  assert.equal(balanceRows[0]?.ign, 'PlayerB');
});

test('resolveVerifyCodeSigningKey keeps tokens verifiable using persisted pluginSecretFallback', () => {
  const cleanEnv: NodeJS.ProcessEnv = {};
  const secret = 'persisted-plugin-secret-value-12345';
  const keyA = resolveVerifyCodeSigningKey(cleanEnv, secret);
  const keyB = resolveVerifyCodeSigningKey(cleanEnv, secret);
  assert.equal(keyA.equals(keyB), true);

  const now = Date.now();
  const { token } = signVerificationCodeToken(
    {
      code: 'K7M9P2',
      minecraftName: 'KarthikMC',
      minecraftUuid: '11111111-1111-1111-1111-111111111111',
      edition: 'java',
      expiresAtMs: now + 60_000,
    },
    { key: keyA }
  );

  const check = verifyVerificationCodeToken(token, 'K7M9P2', { key: keyB, nowMs: now });
  assert.equal(check.ok, true);
  if (check.ok) {
    assert.equal(check.minecraftName, 'KarthikMC');
  }
});
