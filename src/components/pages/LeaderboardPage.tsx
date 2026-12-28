import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Coins,
  Compass,
  Crown,
  Hammer,
  LayoutGrid,
  Search,
  ShieldCheck,
  Sparkles,
  Swords,
  Trophy,
  Users,
  WifiOff,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  DEFAULT_LAUNCH_COUNTDOWN,
  DEFAULT_SMP_CONFIG,
  LEADERBOARD_CATEGORIES,
  type LeaderboardCategory,
  type LeaderboardEntry,
  type RecruitmentConfig,
} from '../../types';
import { BrandLogo } from '../BrandLogo';
import type { PublicPage } from '../SiteLayout';
import {
  computeLeaderboardSummaryStats,
  filterAndSortLeaderboard,
  formatCompactNumber,
  formatLeaderboardScore,
} from '../../utils/smpFeatures';
import { LaunchCountdown } from '../LaunchCountdown';
import { AnimatedLeaderboardValue } from '../AnimatedLeaderboardValue';

function leaderboardEntryKey(entry: LeaderboardEntry): string {
  return `${entry.category}:${entry.ign.trim().toLowerCase()}`;
}

interface LeaderboardPageProps {
  config: RecruitmentConfig;
  onNavigate: (page: PublicPage, programId?: string) => void;
}

type LeaderboardTab = LeaderboardCategory | 'All';
type ViewTab = 'leaderboard' | 'all';
const INITIAL_VISIBLE_ROWS = 50;
const LOAD_MORE_STEP = 100;
const LEADERBOARD_CACHE_KEY = 'tu_leaderboard_snapshot_v1';

interface CachedLeaderboardSnapshot {
  entries: LeaderboardEntry[];
  syncedAt: string | null;
  seasonLabel: string | null;
  serverName: string | null;
}

function loadCachedLeaderboardSnapshot(): CachedLeaderboardSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LEADERBOARD_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedLeaderboardSnapshot>;
    if (!parsed || !Array.isArray(parsed.entries)) return null;
    const validEntries = parsed.entries.filter(
      (item): item is LeaderboardEntry =>
        Boolean(item) &&
        typeof item.ign === 'string' &&
        typeof item.category === 'string' &&
        typeof item.value === 'number' &&
        Number.isFinite(item.value)
    );
    return {
      entries: validEntries.slice(0, 1500),
      syncedAt: typeof parsed.syncedAt === 'string' ? parsed.syncedAt : null,
      seasonLabel: typeof parsed.seasonLabel === 'string' ? parsed.seasonLabel : null,
      serverName: typeof parsed.serverName === 'string' ? parsed.serverName : null,
    };
  } catch {
    return null;
  }
}

function saveCachedLeaderboardSnapshot(snapshot: CachedLeaderboardSnapshot): void {
  if (typeof window === 'undefined') return;
  try {
    const compact: CachedLeaderboardSnapshot = {
      entries: snapshot.entries.slice(0, 1500),
      syncedAt: snapshot.syncedAt,
      seasonLabel: snapshot.seasonLabel,
      serverName: snapshot.serverName,
    };
    window.localStorage.setItem(LEADERBOARD_CACHE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore localStorage quota or privacy-mode errors
  }
}

const CATEGORY_META: Record<
  LeaderboardTab,
  { label: string; heading: string; icon: React.ComponentType<{ className?: string }> }
> = {
  All: { label: 'Overall', heading: 'Top overall players', icon: Trophy },
  Balance: { label: 'Balance', heading: 'Richest players', icon: Coins },
  Playtime: { label: 'Playtime', heading: 'Most active players', icon: Clock },
  Kills: { label: 'Kills', heading: 'Top PvP warriors', icon: Swords },
  Builds: { label: 'Builds', heading: 'Master builders', icon: Hammer },
  Events: { label: 'Events', heading: 'Event champions', icon: Sparkles },
};

const PlayerHeadAvatar: React.FC<{
  ign: string;
  sizeClass: string;
  borderClass: string;
}> = ({ ign, sizeClass, borderClass }) => {
  const [failed, setFailed] = useState(false);
  const safeIgn = (ign || 'Player').trim();
  const initials = safeIgn.slice(0, 2).toUpperCase();

  useEffect(() => {
    setFailed(false);
  }, [safeIgn]);

  return (
    <div
      className={`${sizeClass} ${borderClass} overflow-hidden site-surface-bg flex items-center justify-center shrink-0 select-none`}
    >
      {!failed && /^[a-zA-Z0-9_]{2,16}$/.test(safeIgn) ? (
        <img
          src={`https://mc-heads.net/avatar/${encodeURIComponent(safeIgn)}/96`}
          alt={`${safeIgn} Minecraft skin head`}
          loading="lazy"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover [image-rendering:pixelated]"
        />
      ) : (
        <span className="font-poster font-extrabold site-ink-text text-base sm:text-lg">
          {initials}
        </span>
      )}
    </div>
  );
};

interface PodiumCardProps {
  player: LeaderboardEntry;
  rank: 1 | 2 | 3;
  previousValue?: number;
}

const PodiumCard: React.FC<PodiumCardProps> = ({ player, rank, previousValue }) => {
  const styles =
    rank === 1
      ? {
          wrap: 'md:-mt-4 site-header-bg text-white shadow-[0_18px_40px_rgba(0,0,0,0.22)]',
          pedestal: 'lb-pedestal-1 h-20 sm:h-24 site-ink-text',
          avatarSize: 'w-16 h-16 sm:w-20 sm:h-20 rounded-2xl',
          avatarBorder: 'ring-2 ring-amber-300 bg-white shadow-md',
          minH: 'min-h-[275px] sm:min-h-[305px]',
          nameColor: 'text-white',
          subColor: 'site-on-dark-muted',
          valColor: 'text-amber-300',
          unitColor: 'site-on-dark-muted',
        }
      : rank === 2
        ? {
            wrap: 'bg-white site-ink-text border site-ink-soft-border shadow-[0_12px_30px_rgba(0,0,0,0.08)]',
            pedestal: 'lb-pedestal-2 h-16 sm:h-20 site-ink-text',
            avatarSize: 'w-14 h-14 sm:w-16 sm:h-16 rounded-2xl',
            avatarBorder: 'ring-2 ring-slate-200 shadow-sm',
            minH: 'min-h-[240px] sm:min-h-[260px]',
            nameColor: 'site-ink-text',
            subColor: 'site-ink-muted',
            valColor: 'site-ink-text',
            unitColor: 'site-ink-muted',
          }
        : {
            wrap: 'bg-white site-ink-text border site-ink-soft-border shadow-[0_12px_30px_rgba(0,0,0,0.08)]',
            pedestal: 'lb-pedestal-3 h-14 sm:h-16 site-ink-text',
            avatarSize: 'w-14 h-14 sm:w-16 sm:h-16 rounded-2xl',
            avatarBorder: 'ring-2 ring-orange-200 shadow-sm',
            minH: 'min-h-[220px] sm:min-h-[240px]',
            nameColor: 'site-ink-text',
            subColor: 'site-ink-muted',
            valColor: 'site-ink-text',
            unitColor: 'site-ink-muted',
          };

  return (
    <div
      className={`relative rounded-3xl overflow-hidden flex flex-col justify-between transition-transform duration-200 hover:-translate-y-1 ${styles.wrap} ${styles.minH}`}
    >
      <div className="px-4 pt-6 pb-4 flex flex-col items-center text-center gap-2.5 flex-1 justify-center">
        {rank === 1 && (
          <Crown
            className="w-7 h-7 text-amber-300 fill-amber-400 -mb-1 admin-float-slow"
            aria-label="First place crown"
          />
        )}
        <PlayerHeadAvatar
          ign={player.ign}
          sizeClass={styles.avatarSize}
          borderClass={styles.avatarBorder}
        />
        <div className="space-y-0.5 max-w-full">
          <h3 className={`font-poster font-extrabold uppercase ${styles.nameColor} text-xl sm:text-2xl tracking-wide leading-none truncate px-1`}>
            {player.ign}
          </h3>
          {player.clan && (
            <p className={`text-[11px] font-bold uppercase tracking-wider ${styles.subColor} truncate`}>
              {player.clan}
            </p>
          )}
        </div>
        <div className="pt-1">
          <p className={`font-poster font-extrabold text-3xl sm:text-4xl leading-none ${styles.valColor} tabular-nums`}>
            <AnimatedLeaderboardValue
              key={leaderboardEntryKey(player)}
              value={player.value}
              previousValue={previousValue}
              formatter={formatCompactNumber}
              tone={rank === 1 ? 'light' : 'dark'}
              deltaPosition="top-right"
            />
          </p>
          <p className={`text-[10px] font-extrabold uppercase tracking-[0.16em] ${styles.unitColor} mt-1`}>
            {player.unit || player.category}
          </p>
        </div>
      </div>

      <div className={`${styles.pedestal} flex items-center justify-center select-none`}>
        <span className="font-poster text-4xl sm:text-5xl font-extrabold leading-none">
          {rank}
        </span>
      </div>
    </div>
  );
};

export const LeaderboardPage: React.FC<LeaderboardPageProps> = ({ config, onNavigate }) => {
  const custom = config.siteCustomization;
  const smp = { ...DEFAULT_SMP_CONFIG, ...(custom.smpConfig || {}) };
  const countdown = { ...DEFAULT_LAUNCH_COUNTDOWN, ...(custom.launchCountdown || {}) };
  const initialCache = useMemo(() => loadCachedLeaderboardSnapshot(), []);
  const [syncedEntries, setSyncedEntries] = useState<LeaderboardEntry[]>(
    () => initialCache?.entries || []
  );
  const [syncedAt, setSyncedAt] = useState<string | null>(() => initialCache?.syncedAt || null);
  const [syncedSeasonLabel, setSyncedSeasonLabel] = useState<string | null>(
    () => initialCache?.seasonLabel || null
  );
  const [syncedServerName, setSyncedServerName] = useState<string | null>(
    () => initialCache?.serverName || null
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const lastSignatureRef = useRef<string>(
    initialCache
      ? `${initialCache.syncedAt || ''}|${initialCache.seasonLabel || ''}|${initialCache.serverName || ''}|${initialCache.entries
          .map((e) => `${e.category}:${e.ign}:${e.value}:${e.unit || ''}`)
          .join(',')}`
      : ''
  );

  const loadSyncedLeaderboard = useCallback(async () => {
    if (inFlightRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      if (mountedRef.current) setIsOnline(false);
      return;
    }
    inFlightRef.current = true;
    try {
      const resp = await fetch('/api/public/leaderboard-cache', { cache: 'no-store' });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        ok?: boolean;
        source?: 'server_store' | 'firebase_cache' | 'empty';
        entries?: LeaderboardEntry[];
        syncedAt?: string | null;
        seasonLabel?: string | null;
        serverName?: string | null;
      };
      if (!mountedRef.current || !data.ok) return;
      setIsOnline(true);

      const nextEntries = Array.isArray(data.entries) ? data.entries : [];
      // Keep previously saved offline data intact if the server reports an empty cold-start store
      if (nextEntries.length === 0 && data.source === 'empty') {
        return;
      }

      const nextSyncedAt = typeof data.syncedAt === 'string' ? data.syncedAt : null;
      const nextSeason =
        typeof data.seasonLabel === 'string' && data.seasonLabel ? data.seasonLabel : null;
      const nextServer =
        typeof data.serverName === 'string' && data.serverName ? data.serverName : null;

      // Build lightweight fingerprint so unchanged 1s polls skip unnecessary React re-renders
      const signature = `${nextSyncedAt || ''}|${nextSeason || ''}|${nextServer || ''}|${nextEntries
        .map((e) => `${e.category}:${e.ign}:${e.value}:${e.unit || ''}`)
        .join(',')}`;
      if (signature === lastSignatureRef.current) return;
      lastSignatureRef.current = signature;

      setSyncedEntries(nextEntries);
      setSyncedAt(nextSyncedAt);
      setSyncedSeasonLabel(nextSeason);
      setSyncedServerName(nextServer);

      saveCachedLeaderboardSnapshot({
        entries: nextEntries,
        syncedAt: nextSyncedAt,
        seasonLabel: nextSeason,
        serverName: nextServer,
      });
    } catch {
      // Preserve last saved leaderboard data if offline or during transient network errors
      if (mountedRef.current && typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsOnline(false);
      }
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadSyncedLeaderboard();

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void loadSyncedLeaderboard();
      }
    }, 1000);

    const handleOnline = () => {
      if (mountedRef.current) setIsOnline(true);
      void loadSyncedLeaderboard();
    };
    const handleOffline = () => {
      if (mountedRef.current) setIsOnline(false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void loadSyncedLeaderboard();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);

    return () => {
      mountedRef.current = false;
      window.clearInterval(timer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleVisibility);
    };
  }, [loadSyncedLeaderboard]);

  const entries = useMemo(() => {
    const manual = custom.leaderboardEntries || [];
    if (syncedEntries.length === 0) return manual;
    const merged = new Map<string, LeaderboardEntry>();
    for (const item of manual) {
      const key = `${item.category}:${item.ign.trim().toLowerCase()}`;
      merged.set(key, item);
    }
    for (const synced of syncedEntries) {
      const key = `${synced.category}:${synced.ign.trim().toLowerCase()}`;
      const existing = merged.get(key);
      merged.set(
        key,
        existing
          ? {
              ...existing,
              ...synced,
              clan: synced.clan || existing.clan,
              badge: synced.badge || existing.badge,
            }
          : synced
      );
    }
    return Array.from(merged.values());
  }, [custom.leaderboardEntries, syncedEntries]);

  const previousEntryValuesRef = useRef<Map<string, number>>(new Map());
  useEffect(() => {
    const nextMap = new Map<string, number>();
    for (const entry of entries) {
      nextMap.set(leaderboardEntryKey(entry), entry.value);
    }
    previousEntryValuesRef.current = nextMap;
  }, [entries]);

  const seasonLabel =
    custom.leaderboardSeasonLabel || syncedSeasonLabel || smp.seasonName || 'Season 1 — Reborn';

  const [category, setCategory] = useState<LeaderboardTab>('Balance');
  const [viewTab, setViewTab] = useState<ViewTab>('leaderboard');
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_ROWS);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_ROWS);
  }, [category, viewTab, search]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (entries.length > 0 && category === 'Balance') {
      const hasBalance = entries.some((entry) => entry.category === 'Balance');
      if (!hasBalance) setCategory('All');
    }
  }, [entries, category]);

  const summary = useMemo(() => computeLeaderboardSummaryStats(entries), [entries]);

  const ranked = useMemo(
    () => filterAndSortLeaderboard(entries, category, search),
    [entries, category, search]
  );

  const first = ranked[0] || null;
  const second = ranked[1] || null;
  const third = ranked[2] || null;
  const maxScore = first && first.value > 0 ? first.value : 1;
  const listEntries = viewTab === 'leaderboard' ? ranked.slice(3) : ranked;
  const listOffset = viewTab === 'leaderboard' ? 3 : 0;
  const displayedRows = useMemo(
    () => listEntries.slice(0, visibleCount),
    [listEntries, visibleCount]
  );
  const remainingRows = Math.max(0, listEntries.length - displayedRows.length);

  const activeMeta = CATEGORY_META[category];
  const ActiveCategoryIcon = activeMeta.icon;

  const statCards = [
    {
      label: 'PLAYERS TRACKED',
      value: summary.playersTracked,
      icon: Users,
      iconBg: 'site-surface-bg site-accent-text',
    },
    {
      label: 'TOTAL BALANCE',
      value: summary.totalBalance,
      icon: Coins,
      iconBg: 'bg-amber-100 text-amber-800',
    },
    {
      label: 'HOURS PLAYED',
      value: summary.totalPlaytimeHours,
      icon: Clock,
      iconBg: 'site-surface-bg site-accent-text',
    },
    {
      label: 'TOTAL KILLS',
      value: summary.totalKills,
      icon: Swords,
      iconBg: 'bg-orange-100 text-orange-800',
    },
  ];

  const categoryTabs: LeaderboardTab[] = [
    'Balance',
    ...LEADERBOARD_CATEGORIES.filter((c) => c !== 'Balance'),
    'All',
  ];

  return (
    <div className="py-8 sm:py-12">
      <div className="site-container space-y-6 sm:space-y-8">
        {/* Editorial Deep Green Hero Banner */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
          className="relative overflow-hidden site-header-bg text-white rounded-3xl p-6 sm:p-10 shadow-[0_14px_34px_rgba(0,0,0,0.14)]"
        >
          <div
            aria-hidden="true"
            className="hero-glow-breathe pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-emerald-400/20 blur-3xl"
          />
          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.16em] site-on-dark-accent">
                <Trophy className="w-4 h-4 shrink-0" />
                <span>{seasonLabel} · Official Rankings</span>
              </div>
              <h1 className="font-poster text-[clamp(2.1rem,4.6vw,3.9rem)] font-extrabold uppercase leading-none mt-2 text-white">
                SMP LEADERBOARD
              </h1>
              <p className="text-sm sm:text-base site-on-dark-text mt-3 leading-relaxed">
                Track top survival legends across balance, playtime, PvP duels, builds, and events
                on {config.channelName}.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 sm:gap-5 shrink-0">
              {countdown.enabled && (
                <div className="shrink-0">
                  <LaunchCountdown config={countdown} tone="light" centered={false} />
                </div>
              )}
              <BrandLogo
                logoUrl={custom.logoUrl}
                alt={`${config.channelName} logo`}
                floating
                className="w-20 h-20 sm:w-28 sm:h-28 object-contain drop-shadow-[0_14px_26px_rgba(0,0,0,0.45)] shrink-0"
              />
            </div>
          </div>
        </motion.section>

        {/* Top 4 Stat Summary Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {statCards.map((stat, idx) => {
            const Icon = stat.icon;
            return (
              <motion.div
                key={stat.label}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.35, delay: idx * 0.06, ease: 'easeOut' }}
                whileHover={{ y: -3 }}
                className="bg-white border site-ink-soft-border rounded-2xl shadow-[0_10px_28px_rgba(0,0,0,0.08)] px-3 py-3 sm:px-5 sm:py-4 flex items-center gap-2.5 sm:gap-4"
              >
                <div
                  className={`w-9 h-9 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0 ${stat.iconBg}`}
                >
                  <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-poster font-extrabold text-2xl sm:text-3xl leading-none site-ink-text tabular-nums">
                    <AnimatedLeaderboardValue
                      value={stat.value}
                      formatter={formatCompactNumber}
                      tone="dark"
                      deltaPosition="top-right"
                    />
                  </p>
                  <p className="text-[9px] sm:text-[11px] font-extrabold uppercase tracking-[0.06em] sm:tracking-[0.12em] site-ink-muted mt-1 leading-tight">
                    {stat.label}
                  </p>
                </div>
              </motion.div>
            );
          })}
        </section>

        {/* Segmented View Toggle + Search Bar */}
        <section className="bg-white border site-ink-soft-border rounded-2xl p-2.5 sm:p-3 shadow-[0_10px_28px_rgba(0,0,0,0.08)] flex flex-col md:flex-row md:items-center gap-2.5">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewTab('leaderboard')}
              className={`cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-extrabold uppercase tracking-wider transition-colors ${
                viewTab === 'leaderboard'
                  ? 'site-header-bg text-white'
                  : 'site-page-bg hover:opacity-85 site-ink-text'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              Leaderboard
            </button>
            <button
              type="button"
              onClick={() => setViewTab('all')}
              className={`cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-extrabold uppercase tracking-wider transition-colors ${
                viewTab === 'all'
                  ? 'site-header-bg text-white'
                  : 'site-page-bg hover:opacity-85 site-ink-text'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              All players
            </button>
          </div>

          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 site-accent-text absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search a player name..."
              aria-label="Search leaderboard players"
              className="w-full rounded-full site-page-bg border site-ink-soft-border pl-10 pr-10 py-2 text-sm site-ink-text placeholder:opacity-55 focus:outline-none focus:ring-2 focus:ring-[var(--brand-accent)]"
            />
            <span
              aria-hidden="true"
              className="hidden sm:inline-flex items-center justify-center w-6 h-6 rounded-full border site-ink-soft-border bg-white text-[11px] font-mono font-bold site-ink-muted absolute right-2.5 top-1/2 -translate-y-1/2"
            >
              /
            </span>
          </div>
        </section>

        {/* Category Pill Bar + Spotlight + Podium + Ranked List */}
        <section className="space-y-6">
          <div className="relative flex flex-col items-center">
            <div className="relative z-10 inline-flex flex-wrap justify-center items-center gap-1.5 rounded-full border site-ink-soft-border bg-white p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
              {categoryTabs.map((tab) => {
                const meta = CATEGORY_META[tab];
                const Icon = meta.icon;
                const active = category === tab;
                return (
                  <motion.button
                    key={tab}
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => setCategory(tab)}
                    className={`cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-extrabold uppercase tracking-wider transition-colors ${
                      active
                        ? 'site-header-bg text-white'
                        : 'site-ink-text hover:opacity-80'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{meta.label}</span>
                  </motion.button>
                );
              })}
            </div>

            {viewTab === 'leaderboard' && (
              <div
                aria-hidden="true"
                className="hidden md:block lb-spotlight w-72 h-20 pointer-events-none"
              />
            )}
          </div>

          {/* Category Title & Player Count Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 md:-mt-12 relative z-10">
            <div className="inline-flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-full bg-white shadow-sm flex items-center justify-center site-accent-text shrink-0">
                <ActiveCategoryIcon className="w-4 h-4" />
              </span>
              <h2 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase site-ink-text tracking-wide leading-none">
                {activeMeta.heading}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              {!isOnline ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-amber-800">
                  <WifiOff className="w-3 h-3 shrink-0" />
                  Offline · Saved Data
                </span>
              ) : (
                syncedAt && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-emerald-800">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    Live MC Sync{syncedServerName ? ` · ${syncedServerName}` : ''}
                  </span>
                )
              )}
              <p className="text-xs font-extrabold uppercase tracking-wider site-ink-muted tabular-nums">
                {ranked.length} {ranked.length === 1 ? 'player' : 'players'} tracked
              </p>
            </div>
          </div>

          {/* Empty State / Pre-Launch Podium Showcase */}
          {ranked.length === 0 ? (
            <div className="bg-white border site-ink-soft-border rounded-3xl p-6 sm:p-10 shadow-[0_12px_30px_rgba(0,0,0,0.08)] space-y-6">
              <div className="grid grid-cols-3 gap-3 sm:gap-5 items-end max-w-2xl mx-auto opacity-90 pointer-events-none select-none">
                <div className="rounded-2xl border site-ink-soft-border site-page-bg h-28 sm:h-36 flex flex-col justify-end overflow-hidden">
                  <div className="lb-pedestal-2 h-12 sm:h-14 flex items-center justify-center font-poster font-extrabold text-3xl site-ink-text">
                    2
                  </div>
                </div>
                <div className="rounded-2xl site-header-bg h-36 sm:h-48 flex flex-col justify-between overflow-hidden shadow-md">
                  <div className="flex justify-center pt-4">
                    <Crown className="w-6 h-6 sm:w-7 sm:h-7 text-amber-300 fill-amber-400" />
                  </div>
                  <div className="lb-pedestal-1 h-14 sm:h-20 flex items-center justify-center font-poster font-extrabold text-4xl site-ink-text">
                    1
                  </div>
                </div>
                <div className="rounded-2xl border site-ink-soft-border site-page-bg h-24 sm:h-32 flex flex-col justify-end overflow-hidden">
                  <div className="lb-pedestal-3 h-11 sm:h-12 flex items-center justify-center font-poster font-extrabold text-3xl site-ink-text">
                    3
                  </div>
                </div>
              </div>

              <div className="text-center max-w-xl mx-auto space-y-2.5">
                <p className="text-xs font-extrabold uppercase tracking-[0.16em] site-accent-text">
                  {seasonLabel}
                </p>
                <h3 className="font-poster text-3xl sm:text-4xl font-extrabold uppercase site-ink-text">
                  {entries.length === 0
                    ? 'RANKINGS OPEN AT LAUNCH'
                    : 'NO PLAYERS MATCH THIS FILTER'}
                </h3>
                <p className="text-sm site-ink-muted leading-relaxed">
                  {entries.length === 0
                    ? `${config.channelName} starts fresh in Season 1. Once launch begins, admins will publish live player standings here for balance, playtime, PvP, builds, and events.`
                    : 'Try switching categories or clearing your search query to see ranked players.'}
                </p>
                <div className="flex flex-wrap justify-center gap-3 pt-2">
                  {entries.length > 0 && (category !== 'All' || search) ? (
                    <button
                      type="button"
                      onClick={() => {
                        setCategory('All');
                        setSearch('');
                      }}
                      className="cursor-pointer px-6 py-3 rounded-full site-header-bg text-xs font-extrabold uppercase tracking-wider text-white hover:opacity-90 transition-opacity"
                    >
                      Show All Players
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onNavigate('smp')}
                        className="cursor-pointer inline-flex items-center gap-2 px-6 py-3 rounded-full site-header-bg text-xs font-extrabold uppercase tracking-wider text-white hover:opacity-90 transition-opacity"
                      >
                        <Compass className="w-4 h-4" />
                        Open SMP Hub
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('team')}
                        className="cursor-pointer inline-flex items-center gap-2 px-5 py-3 rounded-full site-surface-bg text-xs font-extrabold uppercase tracking-wider site-ink-text hover:opacity-85 transition-opacity"
                      >
                        Meet the Team <ArrowRight className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Stepped Podium (2 | 1 | 3 on desktop, 1 -> 2 -> 3 on mobile) */}
              {viewTab === 'leaderboard' && first && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5 items-end max-w-4xl mx-auto pt-2 md:pt-4">
                  <motion.div
                    initial={{ opacity: 0, y: 24 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.15 }}
                    transition={{ duration: 0.4, delay: 0.08, ease: 'easeOut' }}
                    className="order-2 md:order-1"
                  >
                    {second ? (
                      <PodiumCard
                        player={second}
                        rank={2}
                        previousValue={previousEntryValuesRef.current.get(leaderboardEntryKey(second))}
                      />
                    ) : (
                      <div className="hidden md:block" />
                    )}
                  </motion.div>
                  <motion.div
                    initial={{ opacity: 0, y: 24 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.15 }}
                    transition={{ duration: 0.42, ease: 'easeOut' }}
                    className="order-1 md:order-2"
                  >
                    <PodiumCard
                      player={first}
                      rank={1}
                      previousValue={previousEntryValuesRef.current.get(leaderboardEntryKey(first))}
                    />
                  </motion.div>
                  <motion.div
                    initial={{ opacity: 0, y: 24 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.15 }}
                    transition={{ duration: 0.4, delay: 0.14, ease: 'easeOut' }}
                    className="order-3 md:order-3"
                  >
                    {third ? (
                      <PodiumCard
                        player={third}
                        rank={3}
                        previousValue={previousEntryValuesRef.current.get(leaderboardEntryKey(third))}
                      />
                    ) : (
                      <div className="hidden md:block" />
                    )}
                  </motion.div>
                </div>
              )}

              {/* Ranked Progress Bar Rows */}
              {displayedRows.length > 0 && (
                <div className="space-y-3 pt-1">
                  {displayedRows.map((player, index) => {
                    const rank = listOffset + index + 1;
                    const pct = Math.max(
                      4,
                      Math.min(100, Math.round((player.value / maxScore) * 100))
                    );
                    const isTopTen = rank <= 10;
                    return (
                      <motion.div
                        key={player.id}
                        initial={{ opacity: 0, x: -14 }}
                        whileInView={{ opacity: 1, x: 0 }}
                        viewport={{ once: true, amount: 0.1 }}
                        transition={{ duration: 0.3, delay: Math.min(index, 6) * 0.03, ease: 'easeOut' }}
                        whileHover={{ y: -2 }}
                        className="rounded-2xl border site-ink-soft-border bg-white shadow-[0_8px_22px_rgba(0,0,0,0.06)] px-3.5 py-3 sm:px-5 sm:py-3.5 flex items-center gap-3 sm:gap-4"
                      >
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center font-poster text-sm font-extrabold tabular-nums shrink-0 ${
                            rank === 1
                              ? 'bg-amber-300 site-ink-text'
                              : isTopTen
                                ? 'bg-amber-100 site-ink-text'
                                : 'site-surface-bg site-ink-text'
                          }`}
                        >
                          {rank}
                        </span>

                        <PlayerHeadAvatar
                          ign={player.ign}
                          sizeClass="w-9 h-9 sm:w-10 sm:h-10 rounded-xl"
                          borderClass="ring-1 ring-[color-mix(in_srgb,var(--ink-color)_15%,transparent)]"
                        />

                        <div className="min-w-0 w-32 sm:w-44 shrink-0">
                          <p className="font-bold text-sm sm:text-base site-ink-text truncate">
                            {player.ign}
                          </p>
                          {(player.clan || player.badge || category === 'All') && (
                            <p className="text-[10px] font-bold uppercase tracking-wider site-accent-text truncate">
                              {player.clan || player.badge || player.category}
                            </p>
                          )}
                        </div>

                        <div className="hidden sm:block flex-1 h-2.5 rounded-full site-surface-bg overflow-hidden">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${pct}%` }}
                            transition={{ duration: 0.55, ease: 'easeOut' }}
                            className={`h-full rounded-full ${
                              rank <= 3
                                ? 'bg-gradient-to-r from-amber-500 to-amber-300'
                                : 'site-progress-fill'
                            }`}
                          />
                        </div>

                        <span className="ml-auto font-poster text-xl sm:text-2xl font-extrabold site-ink-text tabular-nums whitespace-nowrap shrink-0">
                          <AnimatedLeaderboardValue
                            key={leaderboardEntryKey(player)}
                            value={player.value}
                            previousValue={previousEntryValuesRef.current.get(leaderboardEntryKey(player))}
                            formatter={
                              viewTab === 'all' && category === 'All'
                                ? (val) => formatLeaderboardScore(val, player.unit)
                                : formatCompactNumber
                            }
                            tone="dark"
                            deltaPosition="left"
                          />
                        </span>
                      </motion.div>
                    );
                  })}

                  {listEntries.length > INITIAL_VISIBLE_ROWS && (
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 px-1">
                      <p className="text-xs font-bold uppercase tracking-wider site-ink-muted tabular-nums">
                        Showing {displayedRows.length} of {listEntries.length} ranked entries
                      </p>
                      <div className="flex items-center gap-2">
                        {remainingRows > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => setVisibleCount((prev) => prev + LOAD_MORE_STEP)}
                              className="cursor-pointer px-4 py-2 rounded-full site-header-bg text-xs font-extrabold uppercase tracking-wider text-white hover:opacity-90 transition-opacity"
                            >
                              Show +{Math.min(LOAD_MORE_STEP, remainingRows)} More
                            </button>
                            {remainingRows > LOAD_MORE_STEP && (
                              <button
                                type="button"
                                onClick={() => setVisibleCount(listEntries.length)}
                                className="cursor-pointer px-4 py-2 rounded-full bg-white border site-ink-soft-border text-xs font-extrabold uppercase tracking-wider site-ink-text hover:opacity-85 transition-opacity"
                              >
                                Show All ({listEntries.length})
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        {/* Fair-Play Notice */}
        <div className="site-surface-bg rounded-2xl p-4 sm:p-5 flex items-center gap-3 text-xs sm:text-sm site-ink-text">
          <ShieldCheck className="w-5 h-5 site-accent-text shrink-0" />
          <span>
            {syncedAt
              ? `Live Minecraft server stats synced on ${new Date(syncedAt).toLocaleString()} and verified by ${config.channelName} staff. Any player using x-ray, dupes, or exploits is disqualified from Season 1 standings.`
              : `Rankings are verified and updated manually by ${config.channelName} staff. Any player using x-ray, dupes, or exploits is disqualified from Season 1 standings.`}
          </span>
        </div>
      </div>
    </div>
  );
};
