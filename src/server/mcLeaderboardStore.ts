import fs from 'fs';
import path from 'path';
import type { LeaderboardCategory, LeaderboardEntry } from '../types.js';

export interface SyncedLeaderboardStoreData {
  seasonLabel: string;
  serverName: string;
  syncedAt: string | null;
  entries: LeaderboardEntry[];
  uniquePlayers: number;
  categoryCounts: Record<LeaderboardCategory, number>;
}

export interface UpsertLeaderboardResult {
  entries: LeaderboardEntry[];
  updatedCount: number;
  uniquePlayers: number;
  categoryCounts: Record<LeaderboardCategory, number>;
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
}

const DEFAULT_UNITS: Record<LeaderboardCategory, string> = {
  Balance: 'coins',
  Playtime: 'hrs',
  Kills: 'kills',
  Builds: 'builds',
  Events: 'wins',
};

function summarizeLeaderboardEntries(entries: LeaderboardEntry[]): {
  uniquePlayers: number;
  categoryCounts: Record<LeaderboardCategory, number>;
} {
  const players = new Set<string>();
  const categoryCounts: Record<LeaderboardCategory, number> = {
    Balance: 0,
    Playtime: 0,
    Kills: 0,
    Builds: 0,
    Events: 0,
  };
  for (const entry of entries) {
    const cleanIgn = entry.ign.trim().toLowerCase();
    if (cleanIgn) players.add(cleanIgn);
    if (entry.category in categoryCounts) {
      categoryCounts[entry.category] += 1;
    }
  }
  return {
    uniquePlayers: players.size,
    categoryCounts,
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
  };
}

export function normalizeLeaderboardCategory(raw: unknown): LeaderboardCategory | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toLowerCase();
  if (!clean) return null;
  if (clean === 'balance' || clean === 'bal' || clean === 'money' || clean === 'coins' || clean === 'eco' || clean === 'economy') {
    return 'Balance';
  }
  if (clean === 'playtime' || clean === 'time' || clean === 'hours' || clean === 'played' || clean === 'online') {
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

function sanitizeIgn(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, 32);
}

function sanitizeOptionalText(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().slice(0, maxLen);
  return cleaned || undefined;
}

function toFiniteNonNegative(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return Math.round(raw * 10) / 10;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Number(raw.trim());
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.round(parsed * 10) / 10;
    }
  }
  return null;
}

function makeSyncedEntryId(ign: string, category: LeaderboardCategory): string {
  const safeIgn = ign.toLowerCase().replace(/[^a-z0-9_.-]/g, '_');
  return `mc_${category.toLowerCase()}_${safeIgn}`;
}

function loadStoreFromDisk(): SyncedLeaderboardStoreData {
  const fallback = createInitialStore();
  try {
    if (!fs.existsSync(STORE_FILE)) {
      return fallback;
    }
    const raw = fs.readFileSync(STORE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<SyncedLeaderboardStoreData>;
    const entries: LeaderboardEntry[] = Array.isArray(parsed.entries)
      ? parsed.entries
          .filter((item): item is LeaderboardEntry => {
            if (!item || typeof item !== 'object') return false;
            const cat = normalizeLeaderboardCategory(item.category);
            return (
              typeof item.ign === 'string' &&
              item.ign.trim().length >= 2 &&
              cat !== null &&
              typeof item.value === 'number' &&
              Number.isFinite(item.value)
            );
          })
          .map((item) => {
            const category = normalizeLeaderboardCategory(item.category) || 'Playtime';
            const ign = sanitizeIgn(item.ign);
            return {
              id: typeof item.id === 'string' && item.id ? item.id : makeSyncedEntryId(ign, category),
              ign,
              category,
              value: Math.max(0, Math.round(item.value * 10) / 10),
              unit: sanitizeOptionalText(item.unit, 20) || DEFAULT_UNITS[category],
              ...(sanitizeOptionalText(item.clan, 40) ? { clan: sanitizeOptionalText(item.clan, 40) } : {}),
              ...(sanitizeOptionalText(item.badge, 40) ? { badge: sanitizeOptionalText(item.badge, 40) } : {}),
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
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf-8');
    fs.renameSync(tmpFile, STORE_FILE);
    globalThis.__tuMcLeaderboardStoreMtimeMs = fs.statSync(STORE_FILE).mtimeMs;
  } catch {
    // non-fatal in ephemeral environments
  }
}

function extractEntriesFromRow(
  rawRow: Record<string, unknown>,
  defaultCategory: LeaderboardCategory | null,
  defaultUnit?: string
): LeaderboardEntry[] {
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

  const explicitCategory =
    normalizeLeaderboardCategory(rawRow.category) ??
    normalizeLeaderboardCategory(rawRow.type) ??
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
      DEFAULT_UNITS[explicitCategory];
    return [
      {
        id: makeSyncedEntryId(ign, explicitCategory),
        ign,
        category: explicitCategory,
        value: explicitValue,
        unit,
        ...(clan ? { clan } : {}),
        ...(badge ? { badge } : {}),
      },
    ];
  }

  // Wide player stats row: e.g. { ign, balance, playtimeHours, kills, builds, events }
  const out: LeaderboardEntry[] = [];

  const balVal =
    toFiniteNonNegative(rawRow.balance) ??
    toFiniteNonNegative(rawRow.coins) ??
    toFiniteNonNegative(rawRow.money);
  if (balVal !== null) {
    out.push({
      id: makeSyncedEntryId(ign, 'Balance'),
      ign,
      category: 'Balance',
      value: balVal,
      unit: sanitizeOptionalText(rawRow.balanceUnit, 20) || DEFAULT_UNITS.Balance,
      ...(clan ? { clan } : {}),
      ...(badge ? { badge } : {}),
    });
  }

  const playtimeHoursRaw =
    toFiniteNonNegative(rawRow.playtimeHours) ??
    toFiniteNonNegative(rawRow.playtimeHrs) ??
    toFiniteNonNegative(rawRow.hoursPlayed);
  const playtimeMinutesRaw = toFiniteNonNegative(rawRow.playtimeMinutes);
  const playtimeSecondsRaw =
    toFiniteNonNegative(rawRow.playtimeSeconds) ?? toFiniteNonNegative(rawRow.playtimeTicks);
  const playtimeGeneric = toFiniteNonNegative(rawRow.playtime);

  let playtimeHours: number | null = playtimeHoursRaw;
  if (playtimeHours === null && playtimeMinutesRaw !== null) {
    playtimeHours = Math.round((playtimeMinutesRaw / 60) * 10) / 10;
  } else if (playtimeHours === null && playtimeSecondsRaw !== null) {
    const isTicks = rawRow.playtimeSeconds === undefined && rawRow.playtimeTicks !== undefined;
    const seconds = isTicks ? playtimeSecondsRaw / 20 : playtimeSecondsRaw;
    playtimeHours = Math.round((seconds / 3600) * 10) / 10;
  } else if (playtimeHours === null && playtimeGeneric !== null) {
    playtimeHours = playtimeGeneric;
  }

  if (playtimeHours !== null) {
    out.push({
      id: makeSyncedEntryId(ign, 'Playtime'),
      ign,
      category: 'Playtime',
      value: playtimeHours,
      unit: sanitizeOptionalText(rawRow.playtimeUnit, 20) || DEFAULT_UNITS.Playtime,
      ...(clan ? { clan } : {}),
      ...(badge ? { badge } : {}),
    });
  }

  const killsVal =
    toFiniteNonNegative(rawRow.kills) ??
    toFiniteNonNegative(rawRow.playerKills) ??
    toFiniteNonNegative(rawRow.pvpKills);
  if (killsVal !== null) {
    out.push({
      id: makeSyncedEntryId(ign, 'Kills'),
      ign,
      category: 'Kills',
      value: killsVal,
      unit: sanitizeOptionalText(rawRow.killsUnit, 20) || DEFAULT_UNITS.Kills,
      ...(clan ? { clan } : {}),
      ...(badge ? { badge } : {}),
    });
  }

  const buildsVal =
    toFiniteNonNegative(rawRow.builds) ??
    toFiniteNonNegative(rawRow.buildsCount) ??
    toFiniteNonNegative(rawRow.blocksPlaced);
  if (buildsVal !== null) {
    out.push({
      id: makeSyncedEntryId(ign, 'Builds'),
      ign,
      category: 'Builds',
      value: buildsVal,
      unit: sanitizeOptionalText(rawRow.buildsUnit, 20) || DEFAULT_UNITS.Builds,
      ...(clan ? { clan } : {}),
      ...(badge ? { badge } : {}),
    });
  }

  const eventsVal =
    toFiniteNonNegative(rawRow.events) ??
    toFiniteNonNegative(rawRow.eventWins) ??
    toFiniteNonNegative(rawRow.wins);
  if (eventsVal !== null) {
    out.push({
      id: makeSyncedEntryId(ign, 'Events'),
      ign,
      category: 'Events',
      value: eventsVal,
      unit: sanitizeOptionalText(rawRow.eventsUnit, 20) || DEFAULT_UNITS.Events,
      ...(clan ? { clan } : {}),
      ...(badge ? { badge } : {}),
    });
  }

  return out;
}

export interface ParsedLeaderboardPayload {
  entries: LeaderboardEntry[];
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
    const entries: LeaderboardEntry[] = [];
    for (const item of rawBody.slice(0, MAX_ENTRIES_PER_PAYLOAD)) {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        entries.push(...extractEntriesFromRow(item as Record<string, unknown>, null));
      }
    }
    return {
      ok: true,
      data: {
        entries,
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
  const topCategory = normalizeLeaderboardCategory(obj.category);
  const topUnit = sanitizeOptionalText(obj.unit, 20);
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

  const collected: LeaderboardEntry[] = [];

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
          collected.push(...extractEntriesFromRow(item as Record<string, unknown>, topCategory, topUnit));
        }
      }
      break;
    }
  }

  if (obj.categories && typeof obj.categories === 'object' && !Array.isArray(obj.categories)) {
    foundContainer = true;
    const catMap = obj.categories as Record<string, unknown>;
    for (const [catKey, rawList] of Object.entries(catMap)) {
      const cat = normalizeLeaderboardCategory(catKey);
      if (!cat || !Array.isArray(rawList)) continue;
      for (const item of rawList.slice(0, MAX_ENTRIES_PER_PAYLOAD)) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          collected.push(...extractEntriesFromRow(item as Record<string, unknown>, cat));
        }
      }
    }
  }

  // Also allow a single player stat object directly at top level if it has an ign/player field
  if (!foundContainer) {
    const single = extractEntriesFromRow(obj, topCategory, topUnit);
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

  // Deduplicate within payload by (category, ign) keeping highest/latest value
  const deduped = new Map<string, LeaderboardEntry>();
  for (const entry of collected) {
    const key = `${entry.category}:${entry.ign.toLowerCase()}`;
    deduped.set(key, entry);
  }

  return {
    ok: true,
    data: {
      entries: Array.from(deduped.values()),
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

export function upsertSyncedLeaderboard(payload: ParsedLeaderboardPayload): UpsertLeaderboardResult {
  const store = getStore();
  const nowIso = new Date().toISOString();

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

  let nextEntries: LeaderboardEntry[];
  const isSubsequentBatch = payload.batchIndex !== undefined && payload.batchIndex > 0;

  if (payload.replaceAll && !isSubsequentBatch) {
    nextEntries = [...payload.entries];
  } else if (payload.mode === 'replace' && !isSubsequentBatch) {
    const untouched = store.entries.filter((item) => !touchedCategories.has(item.category));
    nextEntries = [...untouched, ...payload.entries];
  } else {
    const mergedMap = new Map<string, LeaderboardEntry>();
    for (const existing of store.entries) {
      mergedMap.set(`${existing.category}:${existing.ign.toLowerCase()}`, existing);
    }
    for (const incoming of payload.entries) {
      mergedMap.set(`${incoming.category}:${incoming.ign.toLowerCase()}`, incoming);
    }
    nextEntries = Array.from(mergedMap.values());
  }

  nextEntries.sort((a, b) => {
    if (b.value !== a.value) return b.value - a.value;
    return a.ign.localeCompare(b.ign);
  });

  store.entries = nextEntries.slice(0, MAX_SYNCED_ENTRIES);
  const summary = summarizeLeaderboardEntries(store.entries);
  store.uniquePlayers = summary.uniquePlayers;
  store.categoryCounts = summary.categoryCounts;
  store.syncedAt = nowIso;
  persistStore(store);

  return {
    entries: [...store.entries],
    updatedCount: payload.entries.length,
    uniquePlayers: summary.uniquePlayers,
    categoryCounts: summary.categoryCounts,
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
  };
}

export function clearSyncedLeaderboard(): { clearedCount: number } {
  const existing = getStore();
  const clearedCount = existing.entries.length;
  const fresh = createInitialStore();
  globalThis.__tuMcLeaderboardStore = fresh;
  persistStore(fresh);
  return { clearedCount };
}

export function clearSyncedLeaderboardForTests(): void {
  const fresh = createInitialStore();
  globalThis.__tuMcLeaderboardStore = fresh;
  persistStore(fresh);
}
