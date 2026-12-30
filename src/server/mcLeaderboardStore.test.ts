import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import {
  clearSyncedLeaderboard,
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
const LEADERBOARD_BAK_FILE = `${LEADERBOARD_FILE}.bak`;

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
  const hadExistingBak = fs.existsSync(LEADERBOARD_BAK_FILE);
  const previousBakContent = hadExistingBak ? fs.readFileSync(LEADERBOARD_BAK_FILE, 'utf-8') : null;

  t.after(() => {
    clearSyncedLeaderboardForTests();
    if (hadExistingFile && previousContent !== null) {
      fs.writeFileSync(LEADERBOARD_FILE, previousContent, 'utf-8');
    } else if (fs.existsSync(LEADERBOARD_FILE)) {
      fs.unlinkSync(LEADERBOARD_FILE);
    }
    if (hadExistingBak && previousBakContent !== null) {
      fs.writeFileSync(LEADERBOARD_BAK_FILE, previousBakContent, 'utf-8');
    } else if (fs.existsSync(LEADERBOARD_BAK_FILE)) {
      fs.unlinkSync(LEADERBOARD_BAK_FILE);
    }
  });

  if (fs.existsSync(LEADERBOARD_BAK_FILE)) fs.unlinkSync(LEADERBOARD_BAK_FILE);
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

  const cleared = clearSyncedLeaderboard();
  assert.equal(cleared.clearedCount, 4);
  assert.equal(getSyncedLeaderboard().entries.length, 0);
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

test('upsertSyncedLeaderboard handles chunked multi-batch full server snapshots and categoryCounts', (t) => {
  const hadExistingFile = fs.existsSync(LEADERBOARD_FILE);
  const previousContent = hadExistingFile ? fs.readFileSync(LEADERBOARD_FILE, 'utf-8') : null;
  const hadExistingBak = fs.existsSync(LEADERBOARD_BAK_FILE);
  const previousBakContent = hadExistingBak ? fs.readFileSync(LEADERBOARD_BAK_FILE, 'utf-8') : null;

  t.after(() => {
    clearSyncedLeaderboardForTests();
    if (hadExistingFile && previousContent !== null) {
      fs.writeFileSync(LEADERBOARD_FILE, previousContent, 'utf-8');
    } else if (fs.existsSync(LEADERBOARD_FILE)) {
      fs.unlinkSync(LEADERBOARD_FILE);
    }
    if (hadExistingBak && previousBakContent !== null) {
      fs.writeFileSync(LEADERBOARD_BAK_FILE, previousBakContent, 'utf-8');
    } else if (fs.existsSync(LEADERBOARD_BAK_FILE)) {
      fs.unlinkSync(LEADERBOARD_BAK_FILE);
    }
  });

  if (fs.existsSync(LEADERBOARD_BAK_FILE)) fs.unlinkSync(LEADERBOARD_BAK_FILE);
  clearSyncedLeaderboardForTests();

  const batch0 = normalizeMinecraftLeaderboardPayload({
    mode: 'replace',
    replaceAll: true,
    batchIndex: 0,
    batchTotal: 2,
    serverName: 'Tamil Ulagam SMP',
    entries: [
      { ign: 'StarterOne', balance: 4500, playtimeHours: 12.5, kills: 6, builds: 310, events: 2 },
    ],
  });
  assert.equal(batch0.ok, true);
  if (!batch0.ok) return;
  upsertSyncedLeaderboard(batch0.data);

  // Even if batchIndex 1 passes replaceAll: true, backend keeps batch 0 entries intact
  const batch1 = normalizeMinecraftLeaderboardPayload({
    mode: 'replace',
    replaceAll: true,
    batchIndex: 1,
    batchTotal: 2,
    entries: [
      { ign: 'StarterTwo', balance: 8200, playtimeHours: 8.3, kills: 14, builds: 120, events: 1 },
    ],
  });
  assert.equal(batch1.ok, true);
  if (!batch1.ok) return;
  const saved = upsertSyncedLeaderboard(batch1.data);

  assert.equal(saved.uniquePlayers, 2);
  assert.equal(saved.entries.length, 10);
  assert.equal(saved.categoryCounts.Balance, 2);
  assert.equal(saved.categoryCounts.Playtime, 2);
  assert.equal(saved.categoryCounts.Kills, 2);
  assert.equal(saved.categoryCounts.Builds, 2);
  assert.equal(saved.categoryCounts.Events, 2);
  assert.equal(getSyncedLeaderboard().serverName, 'Tamil Ulagam SMP');
});

test('upsertSyncedLeaderboard infers java/bedrock editions, custom stats, and daily/weekly/monthly deltas', (t) => {
  const hadExistingFile = fs.existsSync(LEADERBOARD_FILE);
  const previousContent = hadExistingFile ? fs.readFileSync(LEADERBOARD_FILE, 'utf-8') : null;
  const hadExistingBak = fs.existsSync(LEADERBOARD_BAK_FILE);
  const previousBakContent = hadExistingBak ? fs.readFileSync(LEADERBOARD_BAK_FILE, 'utf-8') : null;

  t.after(() => {
    clearSyncedLeaderboardForTests();
    if (hadExistingFile && previousContent !== null) {
      fs.writeFileSync(LEADERBOARD_FILE, previousContent, 'utf-8');
    } else if (fs.existsSync(LEADERBOARD_FILE)) {
      fs.unlinkSync(LEADERBOARD_FILE);
    }
    if (hadExistingBak && previousBakContent !== null) {
      fs.writeFileSync(LEADERBOARD_BAK_FILE, previousBakContent, 'utf-8');
    } else if (fs.existsSync(LEADERBOARD_BAK_FILE)) {
      fs.unlinkSync(LEADERBOARD_BAK_FILE);
    }
  });

  if (fs.existsSync(LEADERBOARD_BAK_FILE)) fs.unlinkSync(LEADERBOARD_BAK_FILE);
  clearSyncedLeaderboardForTests();

  const initial = normalizeMinecraftLeaderboardPayload({
    entries: [
      {
        ign: '.BedrockHero',
        edition: 'bedrock',
        uuid: '00000000-0000-0009-0000-000000000001',
        kills: 10,
        stats: {
          MobKills: 20,
        },
      },
      {
        ign: 'JavaBuilder',
        kills: 5,
        stats: {
          MobKills: 40,
        },
      },
    ],
  });
  assert.equal(initial.ok, true);
  if (!initial.ok) return;
  upsertSyncedLeaderboard(initial.data);

  const update = normalizeMinecraftLeaderboardPayload({
    mode: 'merge',
    entries: [
      {
        ign: '.BedrockHero',
        kills: 17,
        stats: {
          MobKills: 35,
        },
      },
    ],
  });
  assert.equal(update.ok, true);
  if (!update.ok) return;
  const saved = upsertSyncedLeaderboard(update.data);

  assert.ok(saved.availableCategories.includes('Kills'));
  assert.ok(saved.availableCategories.includes('Mob Kills'));

  const bedrockKills = saved.entries.find(
    (e) => e.ign === '.BedrockHero' && e.category === 'Kills'
  );
  assert.ok(bedrockKills);
  assert.equal(bedrockKills.edition, 'bedrock');
  assert.equal(bedrockKills.value, 17);
  assert.equal(bedrockKills.periodValues?.all, 17);
  assert.equal(bedrockKills.periodValues?.daily, 7);
  assert.equal(bedrockKills.periodValues?.weekly, 7);
  assert.equal(bedrockKills.periodValues?.monthly, 7);

  const javaMobs = saved.entries.find(
    (e) => e.ign === 'JavaBuilder' && e.category === 'Mob Kills'
  );
  assert.ok(javaMobs);
  assert.equal(javaMobs.edition, 'java');
  assert.equal(javaMobs.value, 40);
});

test('normalizeMinecraftLeaderboardPayload preserves low-level starter stats (<3m ticks & fractional coins)', () => {
  const res = normalizeMinecraftLeaderboardPayload({
    mode: 'merge',
    entries: [
      {
        ign: 'StarterNewbie',
        playtimeTicks: 600, // 30 seconds -> 0.0083h -> floor 0.01 hrs
        playtimeHours: 0, // legacy 1-decimal field should NOT overwrite tick precision
        balance: 0.05,
        kills: 0,
        builds: 0,
      },
    ],
  });
  assert.equal(res.ok, true);
  if (!res.ok) return;

  const playEntry = res.data.entries.find((e) => e.category === 'Playtime');
  const balEntry = res.data.entries.find((e) => e.category === 'Balance');
  assert.ok(playEntry);
  assert.ok(balEntry);
  assert.equal(playEntry.value, 0.01);
  assert.equal(balEntry.value, 0.05);
});

