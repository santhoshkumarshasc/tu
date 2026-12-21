import type { LeaderboardCategory, LeaderboardEntry } from '../types';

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

export function filterAndSortLeaderboard(
  entries: LeaderboardEntry[],
  category: LeaderboardCategory | 'All',
  searchQuery = ''
): LeaderboardEntry[] {
  const normalizedQuery = searchQuery.trim().toLowerCase();
  return [...entries]
    .filter((entry) => {
      if (category !== 'All' && entry.category !== category) return false;
      if (!normalizedQuery) return true;
      return (
        entry.ign.toLowerCase().includes(normalizedQuery) ||
        (entry.clan || '').toLowerCase().includes(normalizedQuery) ||
        (entry.badge || '').toLowerCase().includes(normalizedQuery) ||
        entry.category.toLowerCase().includes(normalizedQuery)
      );
    })
    .sort((a, b) => {
      if (b.value !== a.value) return b.value - a.value;
      return a.ign.localeCompare(b.ign);
    });
}

export function formatLeaderboardScore(value: number, unit: string): string {
  const safeVal = Number.isFinite(value) ? value : 0;
  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: Number.isInteger(safeVal) ? 0 : 1,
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
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: Number.isInteger(safeVal) ? 0 : 1,
  }).format(safeVal);
}

export interface LeaderboardSummaryStats {
  playersTracked: number;
  totalBalance: number;
  totalPlaytimeHours: number;
  totalKills: number;
}

export function computeLeaderboardSummaryStats(
  entries: LeaderboardEntry[]
): LeaderboardSummaryStats {
  const uniquePlayers = new Set<string>();
  let totalBalance = 0;
  let totalPlaytimeHours = 0;
  let totalKills = 0;

  for (const entry of entries) {
    const cleanIgn = (entry.ign || '').trim().toLowerCase();
    if (cleanIgn) uniquePlayers.add(cleanIgn);
    const val = Number.isFinite(entry.value) ? Math.max(0, entry.value) : 0;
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

