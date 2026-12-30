import type {
  LeaderboardCategory,
  LeaderboardEntry,
  LeaderboardTimeframe,
} from '../types';

export interface CountdownBreakdown {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalMs: number;
  isExpired: boolean;
  isValid: boolean;
}

export function getCountdownBreakdown(targetIso: string, nowMs: number = Date.now()): CountdownBreakdown {
  const parsed = Date.parse(targetIso);
  if (!targetIso || Number.isNaN(parsed)) {
    return {
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      totalMs: 0,
      isExpired: true,
      isValid: false,
    };
  }

  const diff = parsed - nowMs;
  if (diff <= 0) {
    return {
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      totalMs: 0,
      isExpired: true,
      isValid: true,
    };
  }

  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return {
    days,
    hours,
    minutes,
    seconds,
    totalMs: diff,
    isExpired: false,
    isValid: true,
  };
}

export function padCountdownUnit(value: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(2, '0');
}

export function toDatetimeLocalValue(iso: string): string {
  const parsed = Date.parse(iso);
  if (!iso || Number.isNaN(parsed)) return '';
  const date = new Date(parsed);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function fromDatetimeLocalValue(localValue: string): string {
  if (!localValue) return '';
  const parsed = new Date(localValue);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString();
}

export function inferMinecraftEdition(
  ign: string,
  explicitEdition?: 'java' | 'bedrock',
  uuid?: string
): 'java' | 'bedrock' {
  if (explicitEdition === 'bedrock' || explicitEdition === 'java') {
    return explicitEdition;
  }
  if (uuid && /^00000000-0000-/i.test(uuid.trim())) {
    return 'bedrock';
  }
  if ((ign || '').trim().startsWith('.')) {
    return 'bedrock';
  }
  return 'java';
}

export function stripBedrockPrefix(ign: string): string {
  return (ign || '').trim().replace(/^[.*]+/, '').trim();
}

export function resolveEntryValueForTimeframe(
  entry: LeaderboardEntry,
  timeframe: LeaderboardTimeframe = 'all'
): number {
  if (timeframe === 'all') {
    return entry.periodValues?.all !== undefined && Number.isFinite(entry.periodValues.all)
      ? Math.max(0, entry.periodValues.all)
      : Number.isFinite(entry.value)
      ? Math.max(0, entry.value)
      : 0;
  }
  const periodVal = entry.periodValues?.[timeframe];
  if (typeof periodVal === 'number' && Number.isFinite(periodVal)) {
    return Math.max(0, periodVal);
  }
  return 0;
}

const CANONICAL_ORDER = ['Balance', 'Playtime', 'Kills', 'Builds', 'Events'];

export function getAvailableLeaderboardCategories(
  entries: LeaderboardEntry[]
): LeaderboardCategory[] {
  const present = new Set<string>();
  for (const entry of entries) {
    if (entry.category && entry.category.trim()) {
      present.add(entry.category.trim());
    }
  }
  if (present.size === 0) {
    return [...CANONICAL_ORDER];
  }
  const canonical = CANONICAL_ORDER.filter((cat) => present.has(cat));
  const custom = Array.from(present)
    .filter((cat) => !CANONICAL_ORDER.includes(cat))
    .sort((a, b) => a.localeCompare(b));
  return [...canonical, ...custom];
}

export function filterAndSortLeaderboard(
  entries: LeaderboardEntry[],
  category: LeaderboardCategory | 'All',
  searchQuery = '',
  timeframe: LeaderboardTimeframe = 'all'
): LeaderboardEntry[] {
  const normalizedQuery = searchQuery.trim().toLowerCase();
  return [...entries]
    .filter((entry) => {
      if (category !== 'All' && entry.category !== category) return false;
      if (!normalizedQuery) return true;
      const edition = inferMinecraftEdition(entry.ign, entry.edition, entry.uuid);
      return (
        entry.ign.toLowerCase().includes(normalizedQuery) ||
        (entry.clan || '').toLowerCase().includes(normalizedQuery) ||
        (entry.badge || '').toLowerCase().includes(normalizedQuery) ||
        entry.category.toLowerCase().includes(normalizedQuery) ||
        edition.includes(normalizedQuery)
      );
    })
    .map((entry) => {
      const edition = inferMinecraftEdition(entry.ign, entry.edition, entry.uuid);
      const resolvedValue = resolveEntryValueForTimeframe(entry, timeframe);
      if (timeframe === 'all' && entry.edition === edition) {
        return entry;
      }
      return {
        ...entry,
        edition,
        value: resolvedValue,
      };
    })
    .sort((a, b) => {
      if (b.value !== a.value) return b.value - a.value;
      return a.ign.localeCompare(b.ign);
    });
}

export function formatLeaderboardScore(value: number, unit: string): string {
  const safeVal = Number.isFinite(value) ? value : 0;
  const maxDigits = Number.isInteger(safeVal) ? 0 : Math.abs(safeVal) < 10 ? 2 : 1;
  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: maxDigits,
  }).format(safeVal);
  const trimmedUnit = unit.trim();
  return trimmedUnit ? `${formatted} ${trimmedUnit}` : formatted;
}

export function formatCompactNumber(value: number): string {
  const safeVal = Number.isFinite(value) ? Math.max(0, value) : 0;
  if (safeVal >= 1_000_000_000) {
    return `${(safeVal / 1_000_000_000).toFixed(2).replace(/\.?0+$/, '')}B`;
  }
  if (safeVal >= 1_000_000) {
    return `${(safeVal / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  }
  if (safeVal >= 1_000) {
    return `${(safeVal / 1_000).toFixed(safeVal >= 100_000 ? 0 : 1).replace(/\.0$/, '')}K`;
  }
  const maxDigits = Number.isInteger(safeVal) ? 0 : safeVal < 10 ? 2 : 1;
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: maxDigits,
  }).format(safeVal);
}

export interface LeaderboardSummaryStats {
  playersTracked: number;
  totalBalance: number;
  totalPlaytimeHours: number;
  totalKills: number;
}

export function computeLeaderboardSummaryStats(
  entries: LeaderboardEntry[],
  timeframe: LeaderboardTimeframe = 'all'
): LeaderboardSummaryStats {
  const uniquePlayers = new Set<string>();
  let totalBalance = 0;
  let totalPlaytimeHours = 0;
  let totalKills = 0;

  for (const entry of entries) {
    const cleanIgn = (entry.ign || '').trim().toLowerCase();
    if (cleanIgn) uniquePlayers.add(cleanIgn);
    const val = resolveEntryValueForTimeframe(entry, timeframe);
    if (entry.category === 'Balance') totalBalance += val;
    else if (entry.category === 'Playtime') totalPlaytimeHours += val;
    else if (entry.category === 'Kills') totalKills += val;
  }

  return {
    playersTracked: uniquePlayers.size,
    totalBalance,
    totalPlaytimeHours,
    totalKills,
  };
}
