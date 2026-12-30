import fs from 'fs';
import path from 'path';
import type {
  LeaderboardCategory,
  LeaderboardEntry,
  LeaderboardTimeframe,
} from '../types.js';
import { readResilientJson, writeResilientJson } from './resilientStore.js';

export interface PeriodBaselineBucket {
  periodKey: string;
  values: Record<string, number>;
}

export interface PeriodBaselinesState {
  daily: PeriodBaselineBucket;
  weekly: PeriodBaselineBucket;
  monthly: PeriodBaselineBucket;
}

export interface SyncedLeaderboardStoreData {
  seasonLabel: string;
  serverName: string;
  syncedAt: string | null;
  entries: LeaderboardEntry[];
  uniquePlayers: number;
  categoryCounts: Record<string, number>;
  availableCategories: string[];
  periodBaselines?: PeriodBaselinesState;
}

export interface UpsertLeaderboardResult {
  entries: LeaderboardEntry[];
  updatedCount: number;
  uniquePlayers: number;
  categoryCounts: Record<string, number>;
  availableCategories: string[];
  categoriesUpdated: LeaderboardCategory[];
  seasonLabel: string;
  serverName: string;
  syncedAt: string;
}

const DATA_DIR = process.env.VERCEL
  ? path.resolve('/tmp', '.data')
  : path.resolve(process.cwd(), '.data');
const STORE_FILE = path.join(DATA_DIR, 'mc-leaderboard.json');
const MAX_SYNCED_ENTRIES = 5000;
const MAX_ENTRIES_PER_PAYLOAD = 1000;

declare global {
  var __tuMcLeaderboardStore: SyncedLeaderboardStoreData | undefined;
  var __tuMcLeaderboardStoreMtimeMs: number | undefined;
  var __tuMcLeaderboardRevision: number | undefined;
  var __tuMcLeaderboardClearedAtMs: number | undefined;
}

const CANONICAL_CATEGORIES: LeaderboardCategory[] = [
  'Balance',
  'Playtime',
  'Kills',
  'Builds',
  'Events',
];

const DEFAULT_UNITS: Record<string, string> = {
  Balance: 'coins',
  Playtime: 'hrs',
  Kills: 'kills',
  Builds: 'builds',
  Events: 'wins',
};

const RESERVED_ROW_KEYS = new Set([
  'ign',
  'minecraftname',
  'playername',
  'player',
  'username',
  'name',
  'uuid',
  'minecraftuuid',
  'edition',
  'platform',
  'clan',
  'badge',
  'unit',
  'period',
  'timeframe',
  'scope',
  'daily',
  'weekly',
  'monthly',
  'all',
  'alltime',
  'all_time',
  'periodvalues',
  'updatedat',
  'category',
  'type',
  'value',
  'score',
  'amount',
  'stat',
  'stats',
]);

export function getUtcPeriodKeys(now = new Date()): {
  dailyKey: string;
  weeklyKey: string;
  monthlyKey: string;
} {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const dailyKey = `${y}-${m}-${d}`;
  const monthlyKey = `${y}-${m}`;

  // ISO week calculation in UTC
  const utcDate = new Date(Date.UTC(y, now.getUTCMonth(), now.getUTCDate()));
  const dayNum = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utcDate.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  const weeklyKey = `${utcDate.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;

  return { dailyKey, weeklyKey, monthlyKey };
}

function createInitialBaselines(now = new Date()): PeriodBaselinesState {
  const keys = getUtcPeriodKeys(now);
  return {
    daily: { periodKey: keys.dailyKey, values: {} },
    weekly: { periodKey: keys.weeklyKey, values: {} },
    monthly: { periodKey: keys.monthlyKey, values: {} },
  };
}

function summarizeLeaderboardEntries(entries: LeaderboardEntry[]): {
  uniquePlayers: number;
  categoryCounts: Record<string, number>;
  availableCategories: string[];
} {
  const players = new Set<string>();
  const categoryCounts: Record<string, number> = {
    Balance: 0,
    Playtime: 0,
    Kills: 0,
    Builds: 0,
    Events: 0,
  };
  for (const entry of entries) {
    const cleanIgn = entry.ign.trim().toLowerCase();
    if (cleanIgn) players.add(cleanIgn);
    if (entry.category) {
      categoryCounts[entry.category] = (categoryCounts[entry.category] ?? 0) + 1;
    }
  }
  const extraCategories = Object.keys(categoryCounts)
    .filter((cat) => !CANONICAL_CATEGORIES.includes(cat) && categoryCounts[cat] > 0)
    .sort((a, b) => a.localeCompare(b));
  const activeCanonical = CANONICAL_CATEGORIES.filter((cat) => (categoryCounts[cat] ?? 0) > 0);
  const availableCategories =
    activeCanonical.length + extraCategories.length > 0
      ? [...activeCanonical, ...extraCategories]
      : [...CANONICAL_CATEGORIES];

  return {
    uniquePlayers: players.size,
    categoryCounts,
    availableCategories,
  };
}

function createInitialStore(): SyncedLeaderboardStoreData {
  return {
    seasonLabel: '',
    serverName: '',
    syncedAt: null,
    entries: [],
    uniquePlayers: 0,
    categoryCounts: {
      Balance: 0,
      Playtime: 0,
      Kills: 0,
      Builds: 0,
      Events: 0,
    },
    availableCategories: [...CANONICAL_CATEGORIES],
    periodBaselines: createInitialBaselines(),
  };
}

export function normalizeLeaderboardCategory(raw: unknown): LeaderboardCategory | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  if (!clean) return null;
  if (
    clean === 'balance' ||
    clean === 'bal' ||
    clean === 'money' ||
    clean === 'coins' ||
    clean === 'eco' ||
    clean === 'economy'
  ) {
    return 'Balance';
  }
  if (
    clean === 'playtime' ||
    clean === 'time' ||
    clean === 'hours' ||
    clean === 'played' ||
    clean === 'online'
  ) {
    return 'Playtime';
  }
  if (clean === 'kills' || clean === 'kill' || clean === 'pvp' || clean === 'player_kills') {
    return 'Kills';
  }
  if (clean === 'builds' || clean === 'build' || clean === 'blocks' || clean === 'claims') {
    return 'Builds';
  }
  if (clean === 'events' || clean === 'event' || clean === 'wins' || clean === 'event_wins') {
    return 'Events';
  }
  return null;
}

export function normalizeDynamicStatCategory(raw: unknown): LeaderboardCategory | null {
  const canonical = normalizeLeaderboardCategory(raw);
  if (canonical) return canonical;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 32) return null;
  const lower = trimmed.toLowerCase();
  if (RESERVED_ROW_KEYS.has(lower.replace(/[\s_-]+/g, ''))) return null;
  const words = trimmed
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return null;
  const formatted = words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ')
    .slice(0, 28);
  return formatted || null;
}

export function normalizeTimeframe(raw: unknown): LeaderboardTimeframe | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (clean === 'daily' || clean === 'day' || clean === 'today' || clean === '24h') return 'daily';
  if (clean === 'weekly' || clean === 'week' || clean === '7d') return 'weekly';
  if (clean === 'monthly' || clean === 'month' || clean === '30d') return 'monthly';
  if (clean === 'all' || clean === 'alltime' || clean === 'lifetime' || clean === 'total') {
    return 'all';
  }
  return null;
}

export function inferPlayerEdition(
  ign: string,
  rawEdition?: unknown,
  uuid?: string
): 'java' | 'bedrock' {
  if (typeof rawEdition === 'string') {
    const clean = rawEdition.trim().toLowerCase();
    if (clean === 'bedrock' || clean === 'pe' || clean === 'geyser' || clean === 'mcpe') {
      return 'bedrock';
    }
    if (clean === 'java' || clean === 'pc') {
      return 'java';
    }
  }
  if (uuid && /^00000000-0000-/i.test(uuid.trim())) {
    return 'bedrock';
  }
  if (ign.trim().startsWith('.')) {
    return 'bedrock';
  }
  return 'java';
}

function sanitizeIgn(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, 32);
}

function sanitizeOptionalText(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().slice(0, maxLen);
  return cleaned || undefined;
}

function roundStat(num: number): number {
  return Math.max(0, Math.round(num * 100) / 100);
}

function toRawFiniteNonNegative(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return raw;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Number(raw.trim());
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return null;
}

function toFiniteNonNegative(raw: unknown): number | null {
  const rawNum = toRawFiniteNonNegative(raw);
  return rawNum === null ? null : roundStat(rawNum);
}

function sanitizePeriodValues(
  raw: unknown
): Partial<Record<LeaderboardTimeframe, number>> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const out: Partial<Record<LeaderboardTimeframe, number>> = {};
  const d = toFiniteNonNegative(obj.daily);
  const w = toFiniteNonNegative(obj.weekly);
  const m = toFiniteNonNegative(obj.monthly);
  const a = toFiniteNonNegative(obj.all ?? obj.allTime);
  if (d !== null) out.daily = d;
  if (w !== null) out.weekly = w;
  if (m !== null) out.monthly = m;
  if (a !== null) out.all = a;
  return Object.keys(out).length > 0 ? out : undefined;
}

function makeSyncedEntryId(ign: string, category: LeaderboardCategory): string {
  const safeIgn = ign.toLowerCase().replace(/[^a-z0-9_.-]/g, '_');
  const safeCat = category.toLowerCase().replace(/[^a-z0-9_.-]/g, '_');
  return `mc_${safeCat}_${safeIgn}`;
}

function ensureFreshBaselines(existing?: PeriodBaselinesState): PeriodBaselinesState {
  const keys = getUtcPeriodKeys();
  const safeBucket = (
    prev: PeriodBaselineBucket | undefined,
    expectedKey: string
  ): PeriodBaselineBucket => {
    if (prev && prev.periodKey === expectedKey && prev.values && typeof prev.values === 'object') {
      return {
        periodKey: expectedKey,
        values: { ...prev.values },
      };
    }
    return { periodKey: expectedKey, values: {} };
  };
  return {
    daily: safeBucket(existing?.daily, keys.dailyKey),
    weekly: safeBucket(existing?.weekly, keys.weeklyKey),
    monthly: safeBucket(existing?.monthly, keys.monthlyKey),
  };
}

function loadStoreFromDisk(): SyncedLeaderboardStoreData {
  const fallback = createInitialStore();
  try {
    const readRes = readResilientJson<Partial<SyncedLeaderboardStoreData>>(STORE_FILE);
    if (!readRes.ok || !readRes.data) {
      return fallback;
    }
    const parsed = readRes.data;
    const entries: LeaderboardEntry[] = Array.isArray(parsed.entries)
      ? parsed.entries
          .filter((item): item is LeaderboardEntry => {
            if (!item || typeof item !== 'object') return false;
            const cat = normalizeDynamicStatCategory(item.category);
            return (
              typeof item.ign === 'string' &&
              item.ign.trim().length >= 2 &&
              cat !== null &&
              typeof item.value === 'number' &&
              Number.isFinite(item.value)
            );
          })
          .map((item) => {
            const category = normalizeDynamicStatCategory(item.category) || 'Playtime';
            const ign = sanitizeIgn(item.ign);
            const uuid = sanitizeOptionalText(item.uuid, 64);
            const edition = inferPlayerEdition(ign, item.edition, uuid);
            const pv = sanitizePeriodValues(item.periodValues);
            return {
              id: typeof item.id === 'string' && item.id ? item.id : makeSyncedEntryId(ign, category),
              ign,
              category,
              value: roundStat(item.value),
              unit: sanitizeOptionalText(item.unit, 20) || DEFAULT_UNITS[category] || '',
              edition,
              ...(uuid ? { uuid } : {}),
              ...(pv ? { periodValues: pv } : {}),
              ...(sanitizeOptionalText(item.updatedAt, 40)
                ? { updatedAt: sanitizeOptionalText(item.updatedAt, 40) }
                : {}),
              ...(sanitizeOptionalText(item.clan, 40)
                ? { clan: sanitizeOptionalText(item.clan, 40) }
                : {}),
              ...(sanitizeOptionalText(item.badge, 40)
                ? { badge: sanitizeOptionalText(item.badge, 40) }
                : {}),
            };
          })
          .slice(0, MAX_SYNCED_ENTRIES)
      : [];

    const summary = summarizeLeaderboardEntries(entries);
    return {
      seasonLabel: sanitizeOptionalText(parsed.seasonLabel, 64) || '',
      serverName: sanitizeOptionalText(parsed.serverName, 64) || '',
      syncedAt: typeof parsed.syncedAt === 'string' && parsed.syncedAt ? parsed.syncedAt : null,
      entries,
      uniquePlayers: summary.uniquePlayers,
      categoryCounts: summary.categoryCounts,
      availableCategories: summary.availableCategories,
      periodBaselines: ensureFreshBaselines(parsed.periodBaselines),
    };
  } catch {
    return fallback;
  }
}

function getStore(): SyncedLeaderboardStoreData {
  if (!globalThis.__tuMcLeaderboardStore) {
    globalThis.__tuMcLeaderboardStore = loadStoreFromDisk();
    try {
      globalThis.__tuMcLeaderboardStoreMtimeMs = fs.existsSync(STORE_FILE)
        ? fs.statSync(STORE_FILE).mtimeMs
        : 0;
    } catch {
      globalThis.__tuMcLeaderboardStoreMtimeMs = 0;
    }
    return globalThis.__tuMcLeaderboardStore;
  }

  try {
    if (fs.existsSync(STORE_FILE)) {
      const mtimeMs = fs.statSync(STORE_FILE).mtimeMs;
      if (mtimeMs > (globalThis.__tuMcLeaderboardStoreMtimeMs ?? 0)) {
        globalThis.__tuMcLeaderboardStore = loadStoreFromDisk();
        globalThis.__tuMcLeaderboardStoreMtimeMs = mtimeMs;
      }
    }
  } catch {
    // keep in-memory store
  }
  return globalThis.__tuMcLeaderboardStore;
}

function persistStore(store: SyncedLeaderboardStoreData): void {
  const nextMtime = writeResilientJson(STORE_FILE, store);
  if (nextMtime > 0) {
    globalThis.__tuMcLeaderboardStoreMtimeMs = nextMtime;
  }
}

interface ExtractedSyncedItem {
  entry: LeaderboardEntry;
  targetPeriod: LeaderboardTimeframe | null;
}

function buildEntryWithMeta(params: {
  ign: string;
  category: LeaderboardCategory;
  value: number;
  unit: string;
  edition: 'java' | 'bedrock';
  uuid?: string;
  clan?: string;
  badge?: string;
  periodValues?: Partial<Record<LeaderboardTimeframe, number>>;
  targetPeriod: LeaderboardTimeframe | null;
}): ExtractedSyncedItem {
  const periodValues: Partial<Record<LeaderboardTimeframe, number>> = {
    ...(params.periodValues || {}),
  };
  if (params.targetPeriod) {
    periodValues[params.targetPeriod] = params.value;
  } else if (periodValues.all === undefined) {
    periodValues.all = params.value;
  }

  return {
    targetPeriod: params.targetPeriod,
    entry: {
      id: makeSyncedEntryId(params.ign, params.category),
      ign: params.ign,
      category: params.category,
      value: params.value,
      unit: params.unit,
      edition: params.edition,
      ...(params.uuid ? { uuid: params.uuid } : {}),
      ...(Object.keys(periodValues).length > 0 ? { periodValues } : {}),
      ...(params.clan ? { clan: params.clan } : {}),
      ...(params.badge ? { badge: params.badge } : {}),
    },
  };
}

function extractEntriesFromRow(
  rawRow: Record<string, unknown>,
  defaultCategory: LeaderboardCategory | null,
  defaultUnit?: string,
  defaultPeriod: LeaderboardTimeframe | null = null,
  allowCustomCategory = false
): ExtractedSyncedItem[] {
  const ign =
    sanitizeIgn(rawRow.ign) ||
    sanitizeIgn(rawRow.minecraftName) ||
    sanitizeIgn(rawRow.playerName) ||
    sanitizeIgn(rawRow.player) ||
    sanitizeIgn(rawRow.username) ||
    sanitizeIgn(rawRow.name);

  if (!ign || ign.length < 2) return [];

  const clan = sanitizeOptionalText(rawRow.clan, 40);
  const badge = sanitizeOptionalText(rawRow.badge, 40);
  const uuid = sanitizeOptionalText(rawRow.uuid ?? rawRow.minecraftUuid, 64);
  const edition = inferPlayerEdition(ign, rawRow.edition ?? rawRow.platform, uuid);
  const rowPeriod = normalizeTimeframe(rawRow.period ?? rawRow.timeframe ?? rawRow.scope) ?? defaultPeriod;

  const rowPeriodValues = sanitizePeriodValues(rawRow.periodValues ?? {
    daily: rawRow.daily,
    weekly: rawRow.weekly,
    monthly: rawRow.monthly,
    all: rawRow.all ?? rawRow.allTime,
  });

  const explicitCategory =
    (allowCustomCategory
      ? normalizeDynamicStatCategory(rawRow.category) ?? normalizeDynamicStatCategory(rawRow.type)
      : normalizeLeaderboardCategory(rawRow.category) ?? normalizeLeaderboardCategory(rawRow.type)) ??
    defaultCategory;

  const explicitValue =
    toFiniteNonNegative(rawRow.value) ??
    toFiniteNonNegative(rawRow.score) ??
    toFiniteNonNegative(rawRow.amount) ??
    toFiniteNonNegative(rawRow.stat);

  if (explicitCategory && explicitValue !== null) {
    const unit =
      sanitizeOptionalText(rawRow.unit, 20) ||
      defaultUnit ||
      DEFAULT_UNITS[explicitCategory] ||
      '';
    return [
      buildEntryWithMeta({
        ign,
        category: explicitCategory,
        value: explicitValue,
        unit,
        edition,
        uuid,
        clan,
        badge,
        periodValues: rowPeriodValues,
        targetPeriod: rowPeriod,
      }),
    ];
  }

  // Wide player stats row: e.g. { ign, balance, playtimeHours, kills, builds, events, stats: { ... } }
  const out: ExtractedSyncedItem[] = [];

  const balVal =
    toFiniteNonNegative(rawRow.balance) ??
    toFiniteNonNegative(rawRow.coins) ??
    toFiniteNonNegative(rawRow.money);
  if (balVal !== null) {
    out.push(
      buildEntryWithMeta({
        ign,
        category: 'Balance',
        value: balVal,
        unit: sanitizeOptionalText(rawRow.balanceUnit, 20) || DEFAULT_UNITS.Balance,
        edition,
        uuid,
        clan,
        badge,
        periodValues: sanitizePeriodValues(rawRow.balancePeriods),
        targetPeriod: rowPeriod,
      })
    );
  }

  const playtimeHoursRaw =
    toFiniteNonNegative(rawRow.playtimeHours) ??
    toFiniteNonNegative(rawRow.playtimeHrs) ??
    toFiniteNonNegative(rawRow.hoursPlayed);
  const playtimeMinutesRaw = toRawFiniteNonNegative(rawRow.playtimeMinutes);
  const playtimeSecondsRaw = toRawFiniteNonNegative(rawRow.playtimeSeconds);
  const playtimeTicksRaw = toRawFiniteNonNegative(rawRow.playtimeTicks);
  const playtimeGeneric = toFiniteNonNegative(rawRow.playtime);

  let derivedHours: number | null = null;
  if (playtimeTicksRaw !== null) {
    const seconds = playtimeTicksRaw / 20;
    derivedHours = seconds > 0 ? Math.max(0.01, roundStat(seconds / 3600)) : 0;
  } else if (playtimeSecondsRaw !== null) {
    derivedHours = playtimeSecondsRaw > 0 ? Math.max(0.01, roundStat(playtimeSecondsRaw / 3600)) : 0;
  } else if (playtimeMinutesRaw !== null) {
    derivedHours = playtimeMinutesRaw > 0 ? Math.max(0.01, roundStat(playtimeMinutesRaw / 60)) : 0;
  }

  let playtimeHours: number | null = playtimeHoursRaw;
  if (
    derivedHours !== null &&
    (playtimeHours === null || (playtimeHours === 0 && derivedHours > 0))
  ) {
    playtimeHours = derivedHours;
  } else if (playtimeHours === null && playtimeGeneric !== null) {
    playtimeHours = playtimeGeneric;
  }

  if (playtimeHours !== null) {
    out.push(
      buildEntryWithMeta({
        ign,
        category: 'Playtime',
        value: playtimeHours,
        unit: sanitizeOptionalText(rawRow.playtimeUnit, 20) || DEFAULT_UNITS.Playtime,
        edition,
        uuid,
        clan,
        badge,
        periodValues: sanitizePeriodValues(rawRow.playtimePeriods),
        targetPeriod: rowPeriod,
      })
    );
  }

  const killsVal =
    toFiniteNonNegative(rawRow.kills) ??
    toFiniteNonNegative(rawRow.playerKills) ??
    toFiniteNonNegative(rawRow.pvpKills);
  if (killsVal !== null) {
    out.push(
      buildEntryWithMeta({
        ign,
        category: 'Kills',
        value: killsVal,
        unit: sanitizeOptionalText(rawRow.killsUnit, 20) || DEFAULT_UNITS.Kills,
        edition,
        uuid,
        clan,
        badge,
        periodValues: sanitizePeriodValues(rawRow.killsPeriods),
        targetPeriod: rowPeriod,
      })
    );
  }

  const buildsVal =
    toFiniteNonNegative(rawRow.builds) ??
    toFiniteNonNegative(rawRow.buildsCount) ??
    toFiniteNonNegative(rawRow.blocksPlaced);
  if (buildsVal !== null) {
    out.push(
      buildEntryWithMeta({
        ign,
        category: 'Builds',
        value: buildsVal,
        unit: sanitizeOptionalText(rawRow.buildsUnit, 20) || DEFAULT_UNITS.Builds,
        edition,
        uuid,
        clan,
        badge,
        periodValues: sanitizePeriodValues(rawRow.buildsPeriods),
        targetPeriod: rowPeriod,
      })
    );
  }

  const eventsVal =
    toFiniteNonNegative(rawRow.events) ??
    toFiniteNonNegative(rawRow.eventWins) ??
    toFiniteNonNegative(rawRow.wins);
  if (eventsVal !== null) {
    out.push(
      buildEntryWithMeta({
        ign,
        category: 'Events',
        value: eventsVal,
        unit: sanitizeOptionalText(rawRow.eventsUnit, 20) || DEFAULT_UNITS.Events,
        edition,
        uuid,
        clan,
        badge,
        periodValues: sanitizePeriodValues(rawRow.eventsPeriods),
        targetPeriod: rowPeriod,
      })
    );
  }

  // Optional extensible stats map sent by plugin: stats: { "Mob Kills": 24, "Votes": 8 }
  if (rawRow.stats && typeof rawRow.stats === 'object' && !Array.isArray(rawRow.stats)) {
    const statUnits =
      rawRow.statUnits && typeof rawRow.statUnits === 'object' && !Array.isArray(rawRow.statUnits)
        ? (rawRow.statUnits as Record<string, unknown>)
        : {};
    for (const [rawStatKey, rawStatVal] of Object.entries(rawRow.stats as Record<string, unknown>)) {
      const cat = normalizeDynamicStatCategory(rawStatKey);
      if (!cat) continue;
      if (out.some((item) => item.entry.category === cat)) continue;
      const numVal = toFiniteNonNegative(rawStatVal);
      if (numVal === null) continue;
      const unit =
        sanitizeOptionalText(statUnits[rawStatKey], 20) || DEFAULT_UNITS[cat] || '';
      out.push(
        buildEntryWithMeta({
          ign,
          category: cat,
          value: numVal,
          unit,
          edition,
          uuid,
          clan,
          badge,
          targetPeriod: rowPeriod,
        })
      );
    }
  }

  return out;
}

export interface ParsedLeaderboardPayload {
  entries: LeaderboardEntry[];
  targetPeriodByEntryKey?: Record<string, LeaderboardTimeframe>;
  mode: 'replace' | 'merge';
  replaceAll: boolean;
  batchIndex?: number;
  batchTotal?: number;
  seasonLabel?: string;
  serverName?: string;
  explicitTopCategory?: LeaderboardCategory | null;
}

export function normalizeMinecraftLeaderboardPayload(
  rawBody: unknown
): { ok: true; data: ParsedLeaderboardPayload } | { ok: false; error: string } {
  if (Array.isArray(rawBody)) {
    const items: ExtractedSyncedItem[] = [];
    for (const item of rawBody.slice(0, MAX_ENTRIES_PER_PAYLOAD)) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        items.push(...extractEntriesFromRow(item as Record<string, unknown>, null));
      }
    }
    const targetPeriodByEntryKey: Record<string, LeaderboardTimeframe> = {};
    for (const it of items) {
      if (it.targetPeriod) {
        targetPeriodByEntryKey[`${it.entry.category}:${it.entry.ign.toLowerCase()}`] =
          it.targetPeriod;
      }
    }
    return {
      ok: true,
      data: {
        entries: items.map((i) => i.entry),
        targetPeriodByEntryKey,
        mode: 'replace',
        replaceAll: false,
      },
    };
  }

  if (!rawBody || typeof rawBody !== 'object') {
    return {
      ok: false,
      error: 'Leaderboard payload must be a JSON object or array of player entries.',
    };
  }

  const obj = rawBody as Record<string, unknown>;
  const topCategory =
    normalizeLeaderboardCategory(obj.category) ??
    (obj.allowCustomCategory === true ? normalizeDynamicStatCategory(obj.category) : null);
  const topUnit = sanitizeOptionalText(obj.unit, 20);
  const topPeriod = normalizeTimeframe(obj.period ?? obj.timeframe ?? obj.scope);
  const seasonLabel = sanitizeOptionalText(obj.seasonLabel ?? obj.season, 64);
  const serverName = sanitizeOptionalText(obj.serverName ?? obj.server, 64);
  const modeRaw = typeof obj.mode === 'string' ? obj.mode.trim().toLowerCase() : '';
  const mode: 'replace' | 'merge' = modeRaw === 'merge' ? 'merge' : 'replace';
  const replaceAll = obj.replaceAll === true;
  const rawBatchIndex =
    typeof obj.batchIndex === 'number' && Number.isFinite(obj.batchIndex)
      ? Math.max(0, Math.floor(obj.batchIndex))
      : undefined;
  const rawBatchTotal =
    typeof obj.batchTotal === 'number' && Number.isFinite(obj.batchTotal)
      ? Math.max(1, Math.floor(obj.batchTotal))
      : undefined;

  const collected: ExtractedSyncedItem[] = [];

  const listCandidates = [
    obj.entries,
    obj.leaderboard,
    obj.stats,
    obj.players,
    obj.data,
    obj.rows,
  ];
  let foundContainer = false;

  for (const list of listCandidates) {
    if (Array.isArray(list)) {
      foundContainer = true;
      for (const item of list.slice(0, MAX_ENTRIES_PER_PAYLOAD)) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          collected.push(
            ...extractEntriesFromRow(
              item as Record<string, unknown>,
              topCategory,
              topUnit,
              topPeriod,
              false
            )
          );
        }
      }
      break;
    }
  }

  if (obj.categories && typeof obj.categories === 'object' && !Array.isArray(obj.categories)) {
    foundContainer = true;
    const catMap = obj.categories as Record<string, unknown>;
    for (const [catKey, rawList] of Object.entries(catMap)) {
      const cat = normalizeDynamicStatCategory(catKey);
      if (!cat || !Array.isArray(rawList)) continue;
      for (const item of rawList.slice(0, MAX_ENTRIES_PER_PAYLOAD)) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          collected.push(
            ...extractEntriesFromRow(
              item as Record<string, unknown>,
              cat,
              topUnit,
              topPeriod,
              true
            )
          );
        }
      }
    }
  }

  // Also allow a single player stat object directly at top level if it has an ign/player field
  if (!foundContainer) {
    const single = extractEntriesFromRow(obj, topCategory, topUnit, topPeriod, false);
    if (single.length > 0) {
      foundContainer = true;
      collected.push(...single);
    }
  }

  if (!foundContainer) {
    return {
      ok: false,
      error:
        'Provide an "entries", "leaderboard", "players", "stats", or "categories" collection in the request body.',
    };
  }

  // Deduplicate within payload by (category, ign) keeping latest value
  const deduped = new Map<string, LeaderboardEntry>();
  const targetPeriodByEntryKey: Record<string, LeaderboardTimeframe> = {};
  for (const item of collected) {
    const key = `${item.entry.category}:${item.entry.ign.toLowerCase()}`;
    deduped.set(key, item.entry);
    if (item.targetPeriod) {
      targetPeriodByEntryKey[key] = item.targetPeriod;
    }
  }

  return {
    ok: true,
    data: {
      entries: Array.from(deduped.values()),
      targetPeriodByEntryKey,
      mode,
      replaceAll,
      ...(rawBatchIndex !== undefined ? { batchIndex: rawBatchIndex } : {}),
      ...(rawBatchTotal !== undefined ? { batchTotal: rawBatchTotal } : {}),
      seasonLabel,
      serverName,
      explicitTopCategory: topCategory,
    },
  };
}

function mergeEntryPeriodValues(
  existing: LeaderboardEntry | undefined,
  incoming: LeaderboardEntry,
  targetPeriod: LeaderboardTimeframe | undefined,
  baselines: PeriodBaselinesState,
  nowIso: string
): LeaderboardEntry {
  const key = `${incoming.category}:${incoming.ign.toLowerCase()}`;
  const incomingPv = incoming.periodValues || {};
  const existingPv = existing?.periodValues || {};

  // Determine the All-Time cumulative value
  let allValue: number;
  if (targetPeriod && targetPeriod !== 'all') {
    allValue = incomingPv.all ?? existingPv.all ?? existing?.value ?? incoming.value;
  } else {
    allValue = incomingPv.all ?? incoming.value;
  }

  // Record initial period baseline if none recorded yet for current UTC day/week/month
  if (baselines.daily.values[key] === undefined) {
    baselines.daily.values[key] = existing?.value ?? allValue;
  }
  if (baselines.weekly.values[key] === undefined) {
    baselines.weekly.values[key] = existing?.value ?? allValue;
  }
  if (baselines.monthly.values[key] === undefined) {
    baselines.monthly.values[key] = existing?.value ?? allValue;
  }

  const dailyDelta = roundStat(Math.max(0, allValue - baselines.daily.values[key]));
  const weeklyDelta = roundStat(Math.max(0, allValue - baselines.weekly.values[key]));
  const monthlyDelta = roundStat(Math.max(0, allValue - baselines.monthly.values[key]));

  const nextPv: Partial<Record<LeaderboardTimeframe, number>> = {
    all: allValue,
    daily:
      incomingPv.daily !== undefined
        ? incomingPv.daily
        : dailyDelta > 0
        ? dailyDelta
        : existingPv.daily ?? 0,
    weekly:
      incomingPv.weekly !== undefined
        ? incomingPv.weekly
        : weeklyDelta > 0
        ? weeklyDelta
        : existingPv.weekly ?? 0,
    monthly:
      incomingPv.monthly !== undefined
        ? incomingPv.monthly
        : monthlyDelta > 0
        ? monthlyDelta
        : existingPv.monthly ?? 0,
  };

  return {
    ...incoming,
    value: roundStat(allValue),
    edition: incoming.edition || existing?.edition || inferPlayerEdition(incoming.ign, undefined, incoming.uuid || existing?.uuid),
    ...(incoming.uuid || existing?.uuid ? { uuid: incoming.uuid || existing?.uuid } : {}),
    periodValues: nextPv,
    updatedAt: nowIso,
  };
}

export function upsertSyncedLeaderboard(payload: ParsedLeaderboardPayload): UpsertLeaderboardResult {
  const store = getStore();
  const nowIso = new Date().toISOString();
  const baselines = ensureFreshBaselines(store.periodBaselines);

  if (payload.seasonLabel) {
    store.seasonLabel = payload.seasonLabel;
  }
  if (payload.serverName) {
    store.serverName = payload.serverName;
  }

  const touchedCategories = new Set<LeaderboardCategory>();
  for (const entry of payload.entries) {
    touchedCategories.add(entry.category);
  }
  if (payload.explicitTopCategory) {
    touchedCategories.add(payload.explicitTopCategory);
  }

  const existingMap = new Map<string, LeaderboardEntry>();
  for (const existing of store.entries) {
    existingMap.set(`${existing.category}:${existing.ign.toLowerCase()}`, existing);
  }

  let nextEntries: LeaderboardEntry[];
  const isSubsequentBatch = payload.batchIndex !== undefined && payload.batchIndex > 0;
  const targetPeriods = payload.targetPeriodByEntryKey || {};

  const applyPeriodMerge = (incoming: LeaderboardEntry) => {
    const key = `${incoming.category}:${incoming.ign.toLowerCase()}`;
    return mergeEntryPeriodValues(
      existingMap.get(key),
      incoming,
      targetPeriods[key],
      baselines,
      nowIso
    );
  };

  if (payload.replaceAll && !isSubsequentBatch) {
    nextEntries = payload.entries.map(applyPeriodMerge);
  } else if (payload.mode === 'replace' && !isSubsequentBatch) {
    const untouched = store.entries.filter((item) => !touchedCategories.has(item.category));
    nextEntries = [...untouched, ...payload.entries.map(applyPeriodMerge)];
  } else {
    const mergedMap = new Map<string, LeaderboardEntry>(existingMap);
    for (const incoming of payload.entries) {
      const key = `${incoming.category}:${incoming.ign.toLowerCase()}`;
      mergedMap.set(key, applyPeriodMerge(incoming));
    }
    nextEntries = Array.from(mergedMap.values());
  }

  nextEntries.sort((a, b) => {
    if (b.value !== a.value) return b.value - a.value;
    return a.ign.localeCompare(b.ign);
  });

  store.entries = nextEntries.slice(0, MAX_SYNCED_ENTRIES);
  store.periodBaselines = baselines;
  const summary = summarizeLeaderboardEntries(store.entries);
  store.uniquePlayers = summary.uniquePlayers;
  store.categoryCounts = summary.categoryCounts;
  store.availableCategories = summary.availableCategories;
  store.syncedAt = nowIso;
  globalThis.__tuMcLeaderboardRevision = (globalThis.__tuMcLeaderboardRevision || 0) + 1;
  persistStore(store);

  return {
    entries: [...store.entries],
    updatedCount: payload.entries.length,
    uniquePlayers: summary.uniquePlayers,
    categoryCounts: summary.categoryCounts,
    availableCategories: summary.availableCategories,
    categoriesUpdated: Array.from(touchedCategories),
    seasonLabel: store.seasonLabel,
    serverName: store.serverName,
    syncedAt: nowIso,
  };
}

export function getSyncedLeaderboard(): SyncedLeaderboardStoreData {
  const store = getStore();
  const summary = summarizeLeaderboardEntries(store.entries);
  return {
    seasonLabel: store.seasonLabel,
    serverName: store.serverName,
    syncedAt: store.syncedAt,
    entries: [...store.entries],
    uniquePlayers: summary.uniquePlayers,
    categoryCounts: summary.categoryCounts,
    availableCategories: summary.availableCategories,
  };
}

export function getSyncedLeaderboardCacheMeta(): { revision: number; clearedAtMs: number } {
  return {
    revision: globalThis.__tuMcLeaderboardRevision || 0,
    clearedAtMs: globalThis.__tuMcLeaderboardClearedAtMs || 0,
  };
}

export function clearSyncedLeaderboard(): { clearedCount: number } {
  const existing = getStore();
  const clearedCount = existing.entries.length;
  const fresh = createInitialStore();
  globalThis.__tuMcLeaderboardStore = fresh;
  globalThis.__tuMcLeaderboardRevision = (globalThis.__tuMcLeaderboardRevision || 0) + 1;
  globalThis.__tuMcLeaderboardClearedAtMs = Date.now();
  persistStore(fresh);
  return { clearedCount };
}

export function clearSyncedLeaderboardForTests(): void {
  const fresh = createInitialStore();
  globalThis.__tuMcLeaderboardStore = fresh;
  globalThis.__tuMcLeaderboardRevision = (globalThis.__tuMcLeaderboardRevision || 0) + 1;
  globalThis.__tuMcLeaderboardClearedAtMs = Date.now();
  persistStore(fresh);
}
