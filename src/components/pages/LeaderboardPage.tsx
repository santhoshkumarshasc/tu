import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Compass,
  Crown,
  Hammer,
  RefreshCw,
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
  type LeaderboardCategory,
  type LeaderboardEntry,
  type LeaderboardTimeframe,
  type RecruitmentConfig,
} from '../../types';
import { BrandLogo } from '../BrandLogo';
import type { PublicPage } from '../SiteLayout';
import {
  computeLeaderboardSummaryStats,
  filterAndSortLeaderboard,
  formatCompactNumber,
  formatLeaderboardScore,
  getAvailableLeaderboardCategories,
  getCountdownBreakdown,
  inferMinecraftEdition,
} from '../../utils/smpFeatures';
import { buildMinecraftSkinUrls } from '../../utils/minecraftSkin';
import { LaunchCountdown } from '../LaunchCountdown';
import { AnimatedLeaderboardValue } from '../AnimatedLeaderboardValue';

const DEFAULT_STEVE_HEAD_DATA_URI =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges">' +
      '<rect width="8" height="8" fill="#c59371"/>' +
      '<rect x="0" y="0" width="8" height="2" fill="#3a2717"/>' +
      '<rect x="0" y="2" width="1" height="1" fill="#3a2717"/>' +
      '<rect x="7" y="2" width="1" height="1" fill="#3a2717"/>' +
      '<rect x="1" y="4" width="1" height="1" fill="#ffffff"/>' +
      '<rect x="2" y="4" width="1" height="1" fill="#4f60e8"/>' +
      '<rect x="5" y="4" width="1" height="1" fill="#4f60e8"/>' +
      '<rect x="6" y="4" width="1" height="1" fill="#ffffff"/>' +
      '<rect x="3" y="5" width="2" height="1" fill="#a26c50"/>' +
      '<rect x="2" y="6" width="1" height="2" fill="#482917"/>' +
      '<rect x="5" y="6" width="1" height="2" fill="#482917"/>' +
      '<rect x="3" y="7" width="2" height="1" fill="#482917"/>' +
      '</svg>'
  );

function leaderboardEntryKey(entry: LeaderboardEntry): string {
  return `${entry.category}:${entry.ign.trim().toLowerCase()}`;
}

interface LeaderboardPageProps {
  config: RecruitmentConfig;
  onNavigate: (page: PublicPage, programId?: string) => void;
}

type LeaderboardTab = LeaderboardCategory | 'All';
type EditionFilter = 'all' | 'java' | 'bedrock';

const ROWS_PER_PAGE = 15;
const LIVE_POLL_INTERVAL_MS = 1000;
const STALE_THRESHOLD_MS = 5 * 60 * 1000;
const LEADERBOARD_CACHE_KEY = 'tu_leaderboard_snapshot_v2';

const TIMEFRAME_OPTIONS: ReadonlyArray<{ id: LeaderboardTimeframe; label: string }> = [
  { id: 'all', label: 'All-Time' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'daily', label: 'Daily' },
];

const EDITION_OPTIONS: ReadonlyArray<{ id: EditionFilter; label: string }> = [
  { id: 'all', label: 'All Editions' },
  { id: 'java', label: 'Java' },
  { id: 'bedrock', label: 'Bedrock' },
];

interface CachedLeaderboardSnapshot {
  entries: LeaderboardEntry[];
  availableCategories?: string[];
  syncedAt: string | null;
  seasonLabel: string | null;
  serverName: string | null;
}

function loadCachedLeaderboardSnapshot(): CachedLeaderboardSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      window.localStorage.getItem(LEADERBOARD_CACHE_KEY) ||
      window.localStorage.getItem('tu_leaderboard_snapshot_v1');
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
      availableCategories: Array.isArray(parsed.availableCategories)
        ? parsed.availableCategories.filter((c): c is string => typeof c === 'string')
        : undefined,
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
      availableCategories: snapshot.availableCategories,
      syncedAt: snapshot.syncedAt,
      seasonLabel: snapshot.seasonLabel,
      serverName: snapshot.serverName,
    };
    window.localStorage.setItem(LEADERBOARD_CACHE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore localStorage quota or privacy-mode errors
  }
}

function getCategoryMeta(cat: LeaderboardTab): {
  label: string;
  heading: string;
  icon: React.ComponentType<{ className?: string }>;
} {
  switch (cat) {
    case 'All':
      return { label: 'Overall', heading: 'Top overall players', icon: Trophy };
    case 'Balance':
      return { label: 'Balance', heading: 'Richest players', icon: Coins };
    case 'Playtime':
      return { label: 'Playtime', heading: 'Most active players', icon: Clock };
    case 'Kills':
      return { label: 'Kills', heading: 'Top PvP warriors', icon: Swords };
    case 'Builds':
      return { label: 'Builds', heading: 'Master builders', icon: Hammer };
    case 'Events':
      return { label: 'Events', heading: 'Event champions', icon: Sparkles };
    default:
      return {
        label: cat,
        heading: `Top ${cat} players`,
        icon: BarChart3,
      };
  }
}

function formatRelativeAge(iso: string | null, nowMs: number): string {
  if (!iso) return 'Never synced';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 3) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(parsed).toLocaleDateString();
}

const EditionBadge: React.FC<{
  edition: 'java' | 'bedrock';
  tone?: 'dark' | 'light';
}> = ({ edition, tone = 'light' }) => {
  if (tone === 'dark') {
    return (
      <span
        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-mono font-extrabold uppercase tracking-wider shrink-0 ${
          edition === 'bedrock'
            ? 'bg-sky-400/20 text-sky-200 border border-sky-300/35'
            : 'bg-emerald-400/20 text-emerald-200 border border-emerald-300/35'
        }`}
      >
        {edition === 'bedrock' ? 'BEDROCK' : 'JAVA'}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-mono font-extrabold uppercase tracking-wider shrink-0 ${
        edition === 'bedrock'
          ? 'bg-sky-100 text-sky-900 border border-sky-300'
          : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
      }`}
    >
      {edition === 'bedrock' ? 'BEDROCK' : 'JAVA'}
    </span>
  );
};

const PlayerHeadAvatar: React.FC<{
  ign: string;
  uuid?: string;
  edition?: 'java' | 'bedrock';
  sizeClass: string;
  borderClass: string;
}> = ({ ign, uuid, edition, sizeClass, borderClass }) => {
  const safeIgn = (ign || 'Player').trim();
  const resolvedEdition = inferMinecraftEdition(safeIgn, edition, uuid);
  const skin = useMemo(() => buildMinecraftSkinUrls(safeIgn, uuid), [safeIgn, uuid]);
  // Exclude external MHF_Steve URL from candidates so failures resolve locally to our offline-safe Steve SVG
  const candidates = useMemo(() => {
    const raw = skin.headUrls.filter((url) => !url.includes('MHF_Steve'));
    // For Bedrock players without a valid Java UUID, try stripped IGN once then fallback cleanly to default Steve head
    if (resolvedEdition === 'bedrock' && !skin.hasJavaUuid) {
      return raw.slice(0, 1);
    }
    return raw;
  }, [skin.headUrls, skin.hasJavaUuid, resolvedEdition]);

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setAttempt(0);
  }, [skin.skinKey, skin.cleanIgn, resolvedEdition]);

  const activeSrc = attempt < candidates.length ? candidates[attempt] : DEFAULT_STEVE_HEAD_DATA_URI;

  return (
    <div
      className={`${sizeClass} ${borderClass} overflow-hidden site-surface-bg flex items-center justify-center shrink-0 select-none`}
    >
      <img
        src={activeSrc}
        alt={`${safeIgn} Minecraft skin head`}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => {
          if (attempt < candidates.length) {
            setAttempt((prev) => prev + 1);
          }
        }}
        className="w-full h-full object-cover [image-rendering:pixelated]"
      />
    </div>
  );
};

interface PodiumCardProps {
  player: LeaderboardEntry;
  rank: 1 | 2 | 3;
  previousValue?: number;
}

const PodiumCard: React.FC<PodiumCardProps> = ({ player, rank, previousValue }) => {
  const edition = inferMinecraftEdition(player.ign, player.edition, player.uuid);
  const styles =
    rank === 1
      ? {
          wrap: 'md:-mt-4 site-header-bg text-white shadow-[0_18px_40px_rgba(0,0,0,0.22)]',
          pedestal: 'lb-pedestal-1 h-20 sm:h-24 site-ink-text',
          avatarSize: 'w-16 h-16 sm:w-20 sm:h-20 rounded-2xl',
          avatarBorder: 'ring-2 ring-amber-300 bg-white shadow-md',
          minH: 'min-h-[285px] sm:min-h-[315px]',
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
            minH: 'min-h-[245px] sm:min-h-[268px]',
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
            minH: 'min-h-[228px] sm:min-h-[248px]',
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
          uuid={player.uuid}
          edition={edition}
          sizeClass={styles.avatarSize}
          borderClass={styles.avatarBorder}
        />
        <div className="space-y-1 max-w-full">
          <h3
            className={`font-poster font-extrabold uppercase ${styles.nameColor} text-xl sm:text-2xl tracking-wide leading-none truncate px-1`}
          >
            {player.ign}
          </h3>
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <EditionBadge edition={edition} tone={rank === 1 ? 'dark' : 'light'} />
            {player.clan && (
              <span className={`text-[10px] font-bold uppercase tracking-wider ${styles.subColor} truncate`}>
                {player.clan}
              </span>
            )}
          </div>
        </div>
        <div className="pt-1">
          <p
            className={`font-poster font-extrabold text-3xl sm:text-4xl leading-none ${styles.valColor} tabular-nums`}
          >
            <AnimatedLeaderboardValue
              key={leaderboardEntryKey(player)}
              value={player.value}
              previousValue={previousValue}
              formatter={formatCompactNumber}
              tone={rank === 1 ? 'light' : 'dark'}
              deltaPosition="top-right"
            />
          </p>
          <p
            className={`text-[10px] font-extrabold uppercase tracking-[0.16em] ${styles.unitColor} mt-1`}
          >
            {player.unit || player.category}
          </p>
        </div>
      </div>

      <div className={`${styles.pedestal} flex items-center justify-center select-none`}>
        <span className="font-poster text-4xl sm:text-5xl font-extrabold leading-none">{rank}</span>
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
  const [serverCategories, setServerCategories] = useState<string[]>(
    () => initialCache?.availableCategories || []
  );
  const [syncedAt, setSyncedAt] = useState<string | null>(() => initialCache?.syncedAt || null);
  const [syncedSeasonLabel, setSyncedSeasonLabel] = useState<string | null>(
    () => initialCache?.seasonLabel || null
  );
  const [syncedServerName, setSyncedServerName] = useState<string | null>(
    () => initialCache?.serverName || null
  );
  const [loading, setLoading] = useState<boolean>(() => !initialCache || initialCache.entries.length === 0);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastFetchedAtMs, setLastFetchedAtMs] = useState<number | null>(null);
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const lastSignatureRef = useRef<string>(
    initialCache
      ? `${initialCache.syncedAt || ''}|${initialCache.seasonLabel || ''}|${initialCache.serverName || ''}|${(initialCache.availableCategories || []).join(',')}|${initialCache.entries
          .map(
            (e) =>
              `${e.category}:${e.ign}:${e.value}:${e.edition || ''}:${e.unit || ''}:${e.periodValues ? `${e.periodValues.daily ?? ''}/${e.periodValues.weekly ?? ''}/${e.periodValues.monthly ?? ''}` : ''}`
          )
          .join(',')}`
      : ''
  );

  const loadSyncedLeaderboard = useCallback(async (forceManual = false) => {
    if (inFlightRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      if (mountedRef.current) {
        setIsOnline(false);
        setLoading(false);
      }
      return;
    }
    inFlightRef.current = true;
    try {
      const resp = await fetch('/api/public/leaderboard-cache', { cache: 'no-store' });
      if (!resp.ok) {
        if (mountedRef.current) {
          setSyncError(`Sync endpoint returned HTTP ${resp.status}.`);
        }
        return;
      }
      const data = (await resp.json()) as {
        ok?: boolean;
        source?: 'server_store' | 'firebase_cache' | 'empty';
        entries?: LeaderboardEntry[];
        availableCategories?: string[];
        syncedAt?: string | null;
        seasonLabel?: string | null;
        serverName?: string | null;
        error?: string;
      };
      if (!mountedRef.current) return;
      if (!data.ok) {
        setSyncError(data.error || 'Could not read leaderboard feed.');
        return;
      }

      setIsOnline(true);
      setSyncError(null);
      setLastFetchedAtMs(Date.now());

      const nextEntries = Array.isArray(data.entries) ? data.entries : [];
      if (nextEntries.length === 0 && data.source === 'empty') {
        if (forceManual) {
          setSyncedEntries([]);
        }
        return;
      }

      const nextSyncedAt = typeof data.syncedAt === 'string' ? data.syncedAt : null;
      const nextSeason =
        typeof data.seasonLabel === 'string' && data.seasonLabel ? data.seasonLabel : null;
      const nextServer =
        typeof data.serverName === 'string' && data.serverName ? data.serverName : null;
      const nextCategories = Array.isArray(data.availableCategories)
        ? data.availableCategories.filter((c): c is string => typeof c === 'string' && Boolean(c.trim()))
        : [];

      const signature = `${nextSyncedAt || ''}|${nextSeason || ''}|${nextServer || ''}|${nextCategories.join(',')}|${nextEntries
        .map(
          (e) =>
            `${e.category}:${e.ign}:${e.value}:${e.edition || ''}:${e.unit || ''}:${e.periodValues ? `${e.periodValues.daily ?? ''}/${e.periodValues.weekly ?? ''}/${e.periodValues.monthly ?? ''}` : ''}`
        )
        .join(',')}`;
      if (signature === lastSignatureRef.current && !forceManual) return;
      lastSignatureRef.current = signature;

      setSyncedEntries(nextEntries);
      setServerCategories(nextCategories);
      setSyncedAt(nextSyncedAt);
      setSyncedSeasonLabel(nextSeason);
      setSyncedServerName(nextServer);

      saveCachedLeaderboardSnapshot({
        entries: nextEntries,
        availableCategories: nextCategories,
        syncedAt: nextSyncedAt,
        seasonLabel: nextSeason,
        serverName: nextServer,
      });
    } catch {
      if (mountedRef.current) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setIsOnline(false);
        } else {
          setSyncError('Unable to reach leaderboard sync server.');
        }
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadSyncedLeaderboard();

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void loadSyncedLeaderboard();
      }
    }, LIVE_POLL_INTERVAL_MS);

    const ageTimer = window.setInterval(() => {
      if (mountedRef.current && document.visibilityState === 'visible') {
        setNowTickMs(Date.now());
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
        setNowTickMs(Date.now());
        void loadSyncedLeaderboard();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);

    return () => {
      mountedRef.current = false;
      window.clearInterval(pollTimer);
      window.clearInterval(ageTimer);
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

  const availableCategories = useMemo(() => {
    const derived = getAvailableLeaderboardCategories(entries);
    if (serverCategories.length === 0) return derived;
    const combined = new Set<string>([...derived, ...serverCategories]);
    return Array.from(combined);
  }, [entries, serverCategories]);

  const categoryTabs: LeaderboardTab[] = useMemo(
    () => [...availableCategories, 'All'],
    [availableCategories]
  );

  const [category, setCategory] = useState<LeaderboardTab>('Balance');
  const [timeframe, setTimeframe] = useState<LeaderboardTimeframe>('all');
  const [editionFilter, setEditionFilter] = useState<EditionFilter>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const searchRef = useRef<HTMLInputElement>(null);

  // Keep active category valid when plugin sends custom/different stats
  useEffect(() => {
    if (category !== 'All' && entries.length > 0 && !availableCategories.includes(category)) {
      setCategory(availableCategories[0] || 'All');
    }
  }, [entries.length, availableCategories, category]);

  useEffect(() => {
    setPage(1);
  }, [category, timeframe, editionFilter, search]);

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

  const ranked = useMemo(() => {
    const sorted = filterAndSortLeaderboard(entries, category, search, timeframe);
    if (editionFilter === 'all') return sorted;
    return sorted.filter(
      (item) => inferMinecraftEdition(item.ign, item.edition, item.uuid) === editionFilter
    );
  }, [entries, category, search, timeframe, editionFilter]);

  const previousEntryValuesRef = useRef<Map<string, number>>(new Map());
  useEffect(() => {
    const nextMap = new Map<string, number>();
    for (const entry of ranked) {
      nextMap.set(leaderboardEntryKey(entry), entry.value);
    }
    previousEntryValuesRef.current = nextMap;
  }, [ranked]);

  const summary = useMemo(
    () => computeLeaderboardSummaryStats(entries, timeframe),
    [entries, timeframe]
  );

  const seasonLabel =
    custom.leaderboardSeasonLabel || syncedSeasonLabel || smp.seasonName || 'Season 1 — Reborn';

  const showPodium = page === 1 && !search.trim() && ranked.length >= 3;
  const first = showPodium ? ranked[0] || null : null;
  const second = showPodium ? ranked[1] || null : null;
  const third = showPodium ? ranked[2] || null : null;
  const maxScore = ranked[0] && ranked[0].value > 0 ? ranked[0].value : 1;

  const tablePool = useMemo(() => (showPodium ? ranked.slice(3) : ranked), [showPodium, ranked]);
  const tableRankOffset = showPodium ? 3 : 0;
  const totalPages = Math.max(1, Math.ceil(tablePool.length / ROWS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const pageStartIndex = (safePage - 1) * ROWS_PER_PAGE;
  const paginatedRows = useMemo(
    () => tablePool.slice(pageStartIndex, pageStartIndex + ROWS_PER_PAGE),
    [tablePool, pageStartIndex]
  );

  const activeMeta = getCategoryMeta(category);
  const ActiveCategoryIcon = activeMeta.icon;

  const syncedAtMs = syncedAt ? Date.parse(syncedAt) : Number.NaN;
  const isStale =
    Number.isFinite(syncedAtMs) && nowTickMs - syncedAtMs > STALE_THRESHOLD_MS;
  const lastUpdatedLabel = syncedAt
    ? formatRelativeAge(syncedAt, nowTickMs)
    : lastFetchedAtMs
    ? 'Live poll ready'
    : 'Checking...';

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

  const pageNumbers = useMemo(() => {
    const pages: number[] = [];
    const maxButtons = 5;
    let start = Math.max(1, safePage - 2);
    const end = Math.min(totalPages, start + maxButtons - 1);
    start = Math.max(1, end - maxButtons + 1);
    for (let p = start; p <= end; p += 1) {
      pages.push(p);
    }
    return pages;
  }, [safePage, totalPages]);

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
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.16em] site-on-dark-accent"
              >
                <Trophy className="w-4 h-4 shrink-0" />
                <span>{seasonLabel} · Official Rankings</span>
              </motion.div>
              <motion.h1
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.42, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
                className="font-poster text-[clamp(2.1rem,4.6vw,3.9rem)] font-extrabold uppercase leading-none mt-2 text-white"
              >
                SMP LEADERBOARD
              </motion.h1>
              <motion.p
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.44, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
                className="text-sm sm:text-base site-on-dark-text mt-3 leading-relaxed"
              >
                Live Java &amp; Bedrock survival standings for {config.channelName} updated in
                real time from the Minecraft server plugin.
              </motion.p>
            </div>

            <div className="flex flex-wrap items-center gap-4 sm:gap-5 shrink-0">
              {countdown.enabled &&
                !(countdown.autoHide && getCountdownBreakdown(countdown.targetIso, nowTickMs).isExpired) && (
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

        {/* Timeframe + Edition + Search Control Bar */}
        <section className="bg-white border site-ink-soft-border rounded-2xl p-3 sm:p-3.5 shadow-[0_10px_28px_rgba(0,0,0,0.08)] space-y-2.5">
          <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
            {/* Timeframe Filters: Daily / Weekly / Monthly / All-Time */}
            <div
              className="flex flex-wrap items-center gap-1.5 shrink-0"
              role="group"
              aria-label="Leaderboard timeframe"
            >
              {TIMEFRAME_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTimeframe(opt.id)}
                  className={`cursor-pointer px-3.5 py-2 rounded-full text-xs font-extrabold uppercase tracking-wider transition-colors ${
                    timeframe === opt.id
                      ? 'site-header-bg text-white'
                      : 'site-page-bg hover:opacity-85 site-ink-text'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Edition Filter: All / Java / Bedrock */}
            <div
              className="flex items-center gap-1.5 shrink-0"
              role="group"
              aria-label="Minecraft edition"
            >
              {EDITION_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setEditionFilter(opt.id)}
                  className={`cursor-pointer px-3 py-2 rounded-full text-[11px] font-extrabold uppercase tracking-wider border transition-colors ${
                    editionFilter === opt.id
                      ? 'border-[var(--ink-color)] bg-[var(--ink-color)] text-white'
                      : 'site-ink-soft-border bg-white site-ink-text hover:site-surface-bg'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Player Search */}
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 site-accent-text absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchRef}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search player IGN, clan, or edition..."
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
          </div>
        </section>

        {/* Stat Category Pill Bar + Spotlight + Podium + Paginated Table */}
        <section className="space-y-6">
          <div className="relative flex flex-col items-center">
            <div className="relative z-10 inline-flex flex-wrap justify-center items-center gap-1.5 rounded-full border site-ink-soft-border bg-white p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
              {categoryTabs.map((tab) => {
                const meta = getCategoryMeta(tab);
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
                      active ? 'site-header-bg text-white' : 'site-ink-text hover:opacity-80'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{meta.label}</span>
                  </motion.button>
                );
              })}
            </div>

            {showPodium && (
              <div
                aria-hidden="true"
                className="hidden md:block lb-spotlight w-72 h-20 pointer-events-none"
              />
            )}
          </div>

          {/* Category Title, Live Sync Status, Last Updated & Stale Warning */}
          <div className={`flex flex-wrap items-center justify-between gap-2 relative z-10 ${showPodium ? 'md:-mt-12' : ''}`}>
            <div
              key={`${category}-${timeframe}-${editionFilter}`}
              className="inline-flex items-center gap-2.5 admin-panel-enter"
            >
              <span className="w-9 h-9 rounded-full bg-white shadow-sm flex items-center justify-center site-accent-text shrink-0">
                <ActiveCategoryIcon className="w-4 h-4" />
              </span>
              <div>
                <h2 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase site-ink-text tracking-wide leading-none">
                  {activeMeta.heading}
                </h2>
                <p className="text-[11px] font-bold uppercase tracking-wider site-ink-muted mt-0.5">
                  {TIMEFRAME_OPTIONS.find((t) => t.id === timeframe)?.label || 'All-Time'}
                  {editionFilter !== 'all' ? ` · ${editionFilter.toUpperCase()} ONLY` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              {!isOnline ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-300 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-amber-900">
                  <WifiOff className="w-3 h-3 shrink-0" />
                  Offline · Cached Data
                </span>
              ) : isStale ? (
                <span
                  title="Plugin updates have not been received for over 5 minutes"
                  className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-300 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-amber-900"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  Stale Data · {lastUpdatedLabel}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-emerald-800">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  {syncedAt
                    ? `Live Sync${syncedServerName ? ` · ${syncedServerName}` : ''} · Updated ${lastUpdatedLabel}`
                    : `Live Polling (1s) · ${lastUpdatedLabel}`}
                </span>
              )}

              <p className="text-xs font-extrabold uppercase tracking-wider site-ink-muted tabular-nums">
                {ranked.length} {ranked.length === 1 ? 'player' : 'players'} tracked
              </p>
            </div>
          </div>

          {/* Non-blocking sync warning banner when cached data is visible */}
          {syncError && entries.length > 0 && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-amber-900">
              <span className="inline-flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
                Live sync hiccup ({syncError}) — showing cached standings while retrying automatically.
              </span>
              <button
                type="button"
                onClick={() => void loadSyncedLeaderboard(true)}
                className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-amber-300 hover:bg-amber-100 text-[11px] font-extrabold uppercase"
              >
                <RefreshCw className="w-3 h-3" />
                Retry
              </button>
            </div>
          )}

          {/* Stale warning callout when plugin hasn't pushed in > 5 minutes */}
          {isStale && isOnline && entries.length > 0 && (
            <div className="rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-2.5 flex items-center gap-2.5 text-xs font-bold text-amber-900">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
              <span>
                Last plugin sync was <strong>{lastUpdatedLabel}</strong> (at{' '}
                {new Date(syncedAt!).toLocaleTimeString()}). Rankings may be outdated until the
                Minecraft server plugin pushes a fresh update.
              </span>
            </div>
          )}

          {/* Loading State (initial cold load with no cache) */}
          {loading && entries.length === 0 ? (
            <div className="space-y-4" aria-busy="true" aria-label="Loading leaderboard">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 max-w-4xl mx-auto">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="rounded-3xl bg-white border site-ink-soft-border p-6 h-64 animate-pulse flex flex-col items-center justify-center gap-3"
                  >
                    <div className="w-16 h-16 rounded-2xl site-surface-bg" />
                    <div className="h-5 w-28 rounded-full site-surface-bg" />
                    <div className="h-7 w-20 rounded-full site-surface-bg" />
                  </div>
                ))}
              </div>
              <div className="bg-white border site-ink-soft-border rounded-3xl p-4 space-y-3">
                {[0, 1, 2, 3, 4].map((row) => (
                  <div key={row} className="h-12 rounded-2xl site-surface-bg animate-pulse" />
                ))}
              </div>
            </div>
          ) : syncError && entries.length === 0 ? (
            /* Hard Error State (when initial fetch failed & no local cache exists) */
            <div className="bg-white border border-rose-300 rounded-3xl p-8 text-center shadow-[0_12px_30px_rgba(0,0,0,0.08)] space-y-3">
              <AlertTriangle className="w-10 h-10 text-rose-600 mx-auto" />
              <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase site-ink-text">
                COULD NOT LOAD LEADERBOARD
              </h3>
              <p className="text-sm site-ink-muted max-w-md mx-auto">
                {syncError} Live updates will resume automatically when the connection recovers.
              </p>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  void loadSyncedLeaderboard(true);
                }}
                className="cursor-pointer inline-flex items-center gap-2 px-5 py-2.5 rounded-full site-header-bg text-xs font-extrabold uppercase tracking-wider text-white hover:opacity-90"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Sync Now
              </button>
            </div>
          ) : ranked.length === 0 ? (
            /* Empty State / Pre-Launch Podium Showcase */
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
                    ? 'WAITING FOR FIRST PLUGIN SYNC'
                    : 'NO PLAYERS MATCH THIS FILTER'}
                </h3>
                <p className="text-sm site-ink-muted leading-relaxed">
                  {entries.length === 0
                    ? `Once players join ${config.channelName} and the Minecraft plugin pushes live stats, top Java and Bedrock players will appear here automatically.`
                    : 'Try resetting your timeframe, edition, or search query to view ranked players.'}
                </p>
                <div className="flex flex-wrap justify-center gap-3 pt-2">
                  {entries.length > 0 &&
                  (category !== 'All' || timeframe !== 'all' || editionFilter !== 'all' || search) ? (
                    <button
                      type="button"
                      onClick={() => {
                        setCategory(availableCategories[0] || 'All');
                        setTimeframe('all');
                        setEditionFilter('all');
                        setSearch('');
                      }}
                      className="cursor-pointer px-6 py-3 rounded-full site-header-bg text-xs font-extrabold uppercase tracking-wider text-white hover:opacity-90 transition-opacity"
                    >
                      Reset Filters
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
              {/* Stepped Top 3 Podium (2 | 1 | 3 on desktop, 1 -> 2 -> 3 on mobile) */}
              {showPodium && first && (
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

              {/* Paginated Leaderboard Table */}
              {tablePool.length > 0 && (
                <div className="bg-white border site-ink-soft-border rounded-3xl shadow-[0_12px_30px_rgba(0,0,0,0.08)] overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b site-ink-soft-border site-surface-bg text-[11px] font-extrabold uppercase tracking-[0.14em] site-ink-muted">
                          <th className="py-3.5 pl-4 pr-2 sm:pl-6 w-16">Rank</th>
                          <th className="py-3.5 px-2 w-14">Head</th>
                          <th className="py-3.5 px-3">Player</th>
                          <th className="hidden md:table-cell py-3.5 px-3 w-48 lg:w-64">Progress</th>
                          <th className="py-3.5 pl-2 pr-4 sm:pr-6 text-right">Score</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[color-mix(in_srgb,var(--ink-color)_10%,transparent)]">
                        {paginatedRows.map((player, index) => {
                          const rank = tableRankOffset + pageStartIndex + index + 1;
                          const edition = inferMinecraftEdition(player.ign, player.edition, player.uuid);
                          const pct = Math.max(
                            4,
                            Math.min(100, Math.round((player.value / maxScore) * 100))
                          );
                          const isTopTen = rank <= 10;

                          return (
                            <motion.tr
                              key={leaderboardEntryKey(player)}
                              initial={{ opacity: 0, x: -14 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{
                                duration: 0.28,
                                delay: Math.min(index, 8) * 0.03,
                                ease: 'easeOut',
                              }}
                              className="hover:bg-[color-mix(in_srgb,var(--surface-bg)_55%,transparent)] transition-colors"
                            >
                              <td className="py-3 pl-4 pr-2 sm:pl-6 whitespace-nowrap">
                                <span
                                  className={`w-9 h-9 rounded-xl inline-flex items-center justify-center font-poster text-sm font-extrabold tabular-nums ${
                                    rank === 1
                                      ? 'bg-amber-300 site-ink-text'
                                      : isTopTen
                                        ? 'bg-amber-100 site-ink-text'
                                        : 'site-surface-bg site-ink-text'
                                  }`}
                                >
                                  #{rank}
                                </span>
                              </td>

                              <td className="py-3 px-2 whitespace-nowrap">
                                <PlayerHeadAvatar
                                  ign={player.ign}
                                  uuid={player.uuid}
                                  edition={edition}
                                  sizeClass="w-9 h-9 sm:w-10 sm:h-10 rounded-xl"
                                  borderClass="ring-1 ring-[color-mix(in_srgb,var(--ink-color)_15%,transparent)]"
                                />
                              </td>

                              <td className="py-3 px-3 min-w-[140px] max-w-[240px]">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-sm sm:text-base site-ink-text truncate">
                                    {player.ign}
                                  </span>
                                  <EditionBadge edition={edition} tone="light" />
                                </div>
                                {(player.clan || player.badge || category === 'All') && (
                                  <p className="text-[10px] font-bold uppercase tracking-wider site-accent-text truncate mt-0.5">
                                    {player.clan || player.badge || player.category}
                                  </p>
                                )}
                              </td>

                              <td className="hidden md:table-cell py-3 px-3">
                                <div className="h-2.5 w-full rounded-full site-surface-bg overflow-hidden">
                                  <div
                                    style={{ width: `${pct}%` }}
                                    className={`h-full rounded-full transition-all duration-300 ${
                                      rank <= 3
                                        ? 'bg-gradient-to-r from-amber-500 to-amber-300'
                                        : 'site-progress-fill'
                                    }`}
                                  />
                                </div>
                              </td>

                              <td className="py-3 pl-2 pr-4 sm:pr-6 text-right whitespace-nowrap font-poster text-xl sm:text-2xl font-extrabold site-ink-text tabular-nums">
                                <AnimatedLeaderboardValue
                                  key={leaderboardEntryKey(player)}
                                  value={player.value}
                                  previousValue={previousEntryValuesRef.current.get(
                                    leaderboardEntryKey(player)
                                  )}
                                  formatter={(val) => formatLeaderboardScore(val, player.unit)}
                                  tone="dark"
                                  deltaPosition="left"
                                />
                              </td>
                            </motion.tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Pagination Footer */}
                  {totalPages > 1 && (
                    <div className="border-t site-ink-soft-border site-surface-bg px-4 py-3 sm:px-6 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs font-bold uppercase tracking-wider site-ink-muted tabular-nums">
                        Showing {tableRankOffset + pageStartIndex + 1}–
                        {tableRankOffset + pageStartIndex + paginatedRows.length} of {ranked.length}{' '}
                        players
                      </p>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safePage <= 1}
                          onClick={() => setPage((p) => Math.max(1, p - 1))}
                          className="cursor-pointer inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border site-ink-soft-border text-xs font-extrabold uppercase site-ink-text disabled:opacity-45 disabled:cursor-not-allowed hover:opacity-85"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          Prev
                        </button>

                        {pageNumbers.map((num) => (
                          <button
                            key={num}
                            type="button"
                            onClick={() => setPage(num)}
                            className={`cursor-pointer w-8 h-8 rounded-full text-xs font-extrabold tabular-nums transition-colors ${
                              safePage === num
                                ? 'site-header-bg text-white'
                                : 'bg-white border site-ink-soft-border site-ink-text hover:opacity-85'
                            }`}
                          >
                            {num}
                          </button>
                        ))}

                        <button
                          type="button"
                          disabled={safePage >= totalPages}
                          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                          className="cursor-pointer inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white border site-ink-soft-border text-xs font-extrabold uppercase site-ink-text disabled:opacity-45 disabled:cursor-not-allowed hover:opacity-85"
                        >
                          Next
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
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
              ? `Live Minecraft server stats last synced on ${new Date(syncedAt).toLocaleString()} and protected by server secret verification on ${config.channelName}. Any player using x-ray, dupes, or exploits is disqualified.`
              : `Rankings are protected by authenticated plugin sync on ${config.channelName}. Any player using x-ray, dupes, or exploits is disqualified from Season 1 standings.`}
          </span>
        </div>
      </div>
    </div>
  );
};
