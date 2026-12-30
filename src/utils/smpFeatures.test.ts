import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLeaderboardSummaryStats,
  filterAndSortLeaderboard,
  formatCompactNumber,
  formatLeaderboardScore,
  getCountdownBreakdown,
  padCountdownUnit,
} from './smpFeatures';
import type { LeaderboardEntry } from '../types';

test('getCountdownBreakdown calculates days, hours, minutes, and seconds accurately', () => {
  const now = Date.parse('2026-12-20T12:00:00.000Z');
  const target = new Date(now + (2 * 86400 + 3 * 3600 + 4 * 60 + 5) * 1000).toISOString();
  const result = getCountdownBreakdown(target, now);

  assert.equal(result.isValid, true);
  assert.equal(result.isExpired, false);
  assert.equal(result.days, 2);
  assert.equal(result.hours, 3);
  assert.equal(result.minutes, 4);
  assert.equal(result.seconds, 5);
});

test('getCountdownBreakdown marks past and invalid timestamps as expired', () => {
  const now = Date.parse('2026-12-20T12:00:00.000Z');
  const past = getCountdownBreakdown('2026-12-19T12:00:00.000Z', now);
  assert.equal(past.isValid, true);
  assert.equal(past.isExpired, true);
  assert.equal(past.totalMs, 0);

  const invalid = getCountdownBreakdown('not-a-date', now);
  assert.equal(invalid.isValid, false);
  assert.equal(invalid.isExpired, true);
});

test('padCountdownUnit pads single digits to two characters', () => {
  assert.equal(padCountdownUnit(4), '04');
  assert.equal(padCountdownUnit(12), '12');
  assert.equal(padCountdownUnit(-3), '00');
});

test('filterAndSortLeaderboard filters by category and search query and sorts descending', () => {
  const sample: LeaderboardEntry[] = [
    { id: '1', ign: 'Alpha', category: 'Playtime', value: 42, unit: 'hrs', clan: 'Chola' },
    { id: '2', ign: 'Bravo', category: 'Kills', value: 18, unit: 'kills', clan: 'Pandya' },
    { id: '3', ign: 'Charlie', category: 'Playtime', value: 90, unit: 'hrs', clan: 'Chera' },
  ];

  const allSorted = filterAndSortLeaderboard(sample, 'All');
  assert.deepEqual(
    allSorted.map((e) => e.ign),
    ['Charlie', 'Alpha', 'Bravo']
  );

  const playtimeOnly = filterAndSortLeaderboard(sample, 'Playtime');
  assert.deepEqual(
    playtimeOnly.map((e) => e.ign),
    ['Charlie', 'Alpha']
  );

  const searchClan = filterAndSortLeaderboard(sample, 'All', 'pandya');
  assert.deepEqual(
    searchClan.map((e) => e.ign),
    ['Bravo']
  );
});

test('formatLeaderboardScore formats integers, decimals, and optional units', () => {
  assert.equal(formatLeaderboardScore(12500, 'coins'), '12,500 coins');
  assert.equal(formatLeaderboardScore(42.5, 'hrs'), '42.5 hrs');
  assert.equal(formatLeaderboardScore(0.02, 'hrs'), '0.02 hrs');
  assert.equal(formatLeaderboardScore(9, ''), '9');
});

test('formatCompactNumber formats low-level decimals, thousands, millions, and billions cleanly', () => {
  assert.equal(formatCompactNumber(0), '0');
  assert.equal(formatCompactNumber(0.02), '0.02');
  assert.equal(formatCompactNumber(850), '850');
  assert.equal(formatCompactNumber(1250), '1.3K');
  assert.equal(formatCompactNumber(121600), '122K');
  assert.equal(formatCompactNumber(989500000), '989.5M');
  assert.equal(formatCompactNumber(2230000000), '2.23B');
});

test('computeLeaderboardSummaryStats aggregates unique players and category totals', () => {
  const sample: LeaderboardEntry[] = [
    { id: '1', ign: 'AurexOG', category: 'Balance', value: 2500, unit: 'coins' },
    { id: '2', ign: 'aurexog', category: 'Playtime', value: 120, unit: 'hrs' },
    { id: '3', ign: 'Priyoo', category: 'Kills', value: 45, unit: 'kills' },
  ];

  const stats = computeLeaderboardSummaryStats(sample);
  assert.equal(stats.playersTracked, 2);
  assert.equal(stats.totalBalance, 2500);
  assert.equal(stats.totalPlaytimeHours, 120);
  assert.equal(stats.totalKills, 45);
});

test('filterAndSortLeaderboard resolves daily/weekly/monthly periodValues and detects Java/Bedrock', async () => {
  const { getAvailableLeaderboardCategories, inferMinecraftEdition } = await import('./smpFeatures');
  const sample: LeaderboardEntry[] = [
    {
      id: '1',
      ign: '.BedrockAce',
      category: 'Kills',
      value: 100,
      unit: 'kills',
      periodValues: { all: 100, monthly: 40, weekly: 15, daily: 12 },
    },
    {
      id: '2',
      ign: 'JavaPro',
      edition: 'java',
      category: 'Kills',
      value: 250,
      unit: 'kills',
      periodValues: { all: 250, monthly: 55, weekly: 20, daily: 4 },
    },
    {
      id: '3',
      ign: 'JavaPro',
      edition: 'java',
      category: 'MobKills',
      value: 80,
      unit: 'pts',
    },
  ];

  assert.equal(inferMinecraftEdition('.BedrockAce'), 'bedrock');
  assert.equal(inferMinecraftEdition('JavaPro', 'java'), 'java');

  assert.deepEqual(getAvailableLeaderboardCategories(sample), ['Kills', 'MobKills']);

  const dailyKills = filterAndSortLeaderboard(sample, 'Kills', '', 'daily');
  assert.deepEqual(
    dailyKills.map((e) => [e.ign, e.value, e.edition]),
    [
      ['.BedrockAce', 12, 'bedrock'],
      ['JavaPro', 4, 'java'],
    ]
  );

  const bedrockOnly = filterAndSortLeaderboard(sample, 'Kills', 'bedrock', 'all');
  assert.deepEqual(
    bedrockOnly.map((e) => e.ign),
    ['.BedrockAce']
  );
});

