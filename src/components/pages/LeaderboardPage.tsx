import React, { useEffect, useMemo, useRef, useState } from 'react';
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
} from 'lucide-react';
import {
  DEFAULT_LAUNCH_COUNTDOWN,
  DEFAULT_SMP_CONFIG,
  LEADERBOARD_CATEGORIES,
  type LeaderboardCategory,
  type LeaderboardEntry,
  type RecruitmentConfig,
} from '../../types';
import type { PublicPage } from '../SiteLayout';
import {
  computeLeaderboardSummaryStats,
  filterAndSortLeaderboard,
  formatCompactNumber,
  formatLeaderboardScore,
} from '../../utils/smpFeatures';
import { LaunchCountdown } from '../LaunchCountdown';

interface LeaderboardPageProps {
  config: RecruitmentConfig;
  onNavigate: (page: PublicPage, programId?: string) => void;
}

type LeaderboardTab = LeaderboardCategory | 'All';
type ViewTab = 'leaderboard' | 'all';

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
        <span className="font-poster font-extrabold text-[#052E16] text-base sm:text-lg">
          {initials}
        </span>
      )}
    </div>
  );
};

interface PodiumCardProps {
  player: LeaderboardEntry;
  rank: 1 | 2 | 3;
}

const PodiumCard: React.FC<PodiumCardProps> = ({ player, rank }) => {
  const styles =
    rank === 1
      ? {
          wrap: 'md:-mt-4 bg-[#0B3B24] text-white shadow-[0_18px_40px_rgba(5,46,22,0.22)]',
          pedestal: 'lb-pedestal-1 h-20 sm:h-24 text-[#052E16]',
          avatarSize: 'w-16 h-16 sm:w-20 sm:h-20 rounded-2xl',
          avatarBorder: 'ring-2 ring-amber-300 bg-white shadow-md',
          minH: 'min-h-[275px] sm:min-h-[305px]',
          nameColor: 'text-white',
          subColor: 'text-emerald-200/80',
          valColor: 'text-amber-300',
          unitColor: 'text-emerald-100/80',
        }
      : rank === 2
        ? {
            wrap: 'bg-white text-[#052E16] border border-[#0B3B24]/10 shadow-[0_12px_30px_rgba(5,46,22,0.08)]',
            pedestal: 'lb-pedestal-2 h-16 sm:h-20 text-[#052E16]',
            avatarSize: 'w-14 h-14 sm:w-16 sm:h-16 rounded-2xl',
            avatarBorder: 'ring-2 ring-slate-200 shadow-sm',
            minH: 'min-h-[240px] sm:min-h-[260px]',
            nameColor: 'text-[#052E16]',
            subColor: 'text-[#052E16]/65',
            valColor: 'text-[#052E16]',
            unitColor: 'text-[#052E16]/65',
          }
        : {
            wrap: 'bg-white text-[#052E16] border border-[#0B3B24]/10 shadow-[0_12px_30px_rgba(5,46,22,0.08)]',
            pedestal: 'lb-pedestal-3 h-14 sm:h-16 text-[#052E16]',
            avatarSize: 'w-14 h-14 sm:w-16 sm:h-16 rounded-2xl',
            avatarBorder: 'ring-2 ring-orange-200 shadow-sm',
            minH: 'min-h-[220px] sm:min-h-[240px]',
            nameColor: 'text-[#052E16]',
            subColor: 'text-[#052E16]/65',
            valColor: 'text-[#052E16]',
            unitColor: 'text-[#052E16]/65',
          };

  return (
    <div
      className={`relative rounded-3xl overflow-hidden flex flex-col justify-between transition-transform duration-200 hover:-translate-y-1 ${styles.wrap} ${styles.minH}`}
    >
      <div className="px-4 pt-6 pb-4 flex flex-col items-center text-center gap-2.5 flex-1 justify-center">
        {rank === 1 && (
          <Crown
            className="w-7 h-7 text-amber-300 fill-amber-400 -mb-1"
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
            {formatCompactNumber(player.value)}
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
  const entries = custom.leaderboardEntries || [];
  const seasonLabel = custom.leaderboardSeasonLabel || smp.seasonName || 'Season 1 — Reborn';

  const [category, setCategory] = useState<LeaderboardTab>('Balance');
  const [viewTab, setViewTab] = useState<ViewTab>('leaderboard');
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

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

  const activeMeta = CATEGORY_META[category];
  const ActiveCategoryIcon = activeMeta.icon;

  const statCards = [
    {
      label: 'PLAYERS TRACKED',
      value: formatCompactNumber(summary.playersTracked),
      icon: Users,
      iconBg: 'site-surface-bg site-accent-text',
    },
    {
      label: 'TOTAL BALANCE',
      value: formatCompactNumber(summary.totalBalance),
      icon: Coins,
      iconBg: 'bg-amber-100 text-amber-800',
    },
    {
      label: 'HOURS PLAYED',
      value: formatCompactNumber(summary.totalPlaytimeHours),
      icon: Clock,
      iconBg: 'bg-emerald-100 text-emerald-800',
    },
    {
      label: 'TOTAL KILLS',
      value: formatCompactNumber(summary.totalKills),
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
        <section className="bg-[#0B3B24] text-white rounded-3xl p-6 sm:p-10 shadow-[0_14px_34px_rgba(5,46,22,0.14)]">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.16em] text-green-300">
                <Trophy className="w-4 h-4 shrink-0" />
                <span>{seasonLabel} · Official Rankings</span>
              </div>
              <h1 className="font-poster text-[clamp(2.1rem,4.6vw,3.9rem)] font-extrabold uppercase leading-none mt-2 text-white">
                SMP LEADERBOARD
              </h1>
              <p className="text-sm sm:text-base text-emerald-50/85 mt-3 leading-relaxed">
                Track top survival legends across balance, playtime, PvP duels, builds, and events
                on {config.channelName}.
              </p>
            </div>

            {countdown.enabled && (
              <div className="shrink-0">
                <LaunchCountdown config={countdown} tone="light" centered={false} />
              </div>
            )}
          </div>
        </section>

        {/* Top 4 Stat Summary Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {statCards.map((stat) => {
            const Icon = stat.icon;
            return (
              <div
                key={stat.label}
                className="bg-white border border-[#0B3B24]/10 rounded-2xl shadow-[0_10px_28px_rgba(5,46,22,0.08)] px-3 py-3 sm:px-5 sm:py-4 flex items-center gap-2.5 sm:gap-4"
              >
                <div
                  className={`w-9 h-9 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0 ${stat.iconBg}`}
                >
                  <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <p className="font-poster font-extrabold text-2xl sm:text-3xl leading-none text-[#052E16] tabular-nums">
                    {stat.value}
                  </p>
                  <p className="text-[9px] sm:text-[11px] font-extrabold uppercase tracking-[0.06em] sm:tracking-[0.12em] text-[#052E16]/65 mt-1 leading-tight">
                    {stat.label}
                  </p>
                </div>
              </div>
            );
          })}
        </section>

        {/* Segmented View Toggle + Search Bar */}
        <section className="bg-white border border-[#0B3B24]/10 rounded-2xl p-2.5 sm:p-3 shadow-[0_10px_28px_rgba(5,46,22,0.08)] flex flex-col md:flex-row md:items-center gap-2.5">
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setViewTab('leaderboard')}
              className={`cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-extrabold uppercase tracking-wider transition-colors ${
                viewTab === 'leaderboard'
                  ? 'bg-[#0B3B24] text-white'
                  : 'bg-[#F0FDF4] hover:bg-[#DCFCE7] text-[#052E16]'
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
                  ? 'bg-[#0B3B24] text-white'
                  : 'bg-[#F0FDF4] hover:bg-[#DCFCE7] text-[#052E16]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              All players
            </button>
          </div>

          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-green-700 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search a player name..."
              aria-label="Search leaderboard players"
              className="w-full rounded-full bg-[#F0FDF4] border border-[#0B3B24]/15 pl-10 pr-10 py-2 text-sm text-[#052E16] placeholder:text-[#052E16]/50 focus:outline-none focus:ring-2 focus:ring-green-600"
            />
            <span
              aria-hidden="true"
              className="hidden sm:inline-flex items-center justify-center w-6 h-6 rounded-full border border-[#0B3B24]/20 bg-white text-[11px] font-mono font-bold text-[#052E16]/70 absolute right-2.5 top-1/2 -translate-y-1/2"
            >
              /
            </span>
          </div>
        </section>

        {/* Category Pill Bar + Spotlight + Podium + Ranked List */}
        <section className="space-y-6">
          <div className="relative flex flex-col items-center">
            <div className="relative z-10 inline-flex flex-wrap justify-center items-center gap-1.5 rounded-full border border-[#0B3B24]/10 bg-white p-1.5 shadow-[0_8px_24px_rgba(5,46,22,0.08)]">
              {categoryTabs.map((tab) => {
                const meta = CATEGORY_META[tab];
                const Icon = meta.icon;
                const active = category === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setCategory(tab)}
                    className={`cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-extrabold uppercase tracking-wider transition-colors ${
                      active
                        ? 'bg-[#0B3B24] text-white'
                        : 'text-[#052E16] hover:bg-[#DCFCE7]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{meta.label}</span>
                  </button>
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
              <span className="w-9 h-9 rounded-full bg-white shadow-sm flex items-center justify-center text-green-700 shrink-0">
                <ActiveCategoryIcon className="w-4 h-4" />
              </span>
              <h2 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase text-[#052E16] tracking-wide leading-none">
                {activeMeta.heading}
              </h2>
            </div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#052E16]/65 tabular-nums">
              {ranked.length} {ranked.length === 1 ? 'player' : 'players'} tracked
            </p>
          </div>

          {/* Empty State / Pre-Launch Podium Showcase */}
          {ranked.length === 0 ? (
            <div className="bg-white border border-[#0B3B24]/10 rounded-3xl p-6 sm:p-10 shadow-[0_12px_30px_rgba(5,46,22,0.08)] space-y-6">
              <div className="grid grid-cols-3 gap-3 sm:gap-5 items-end max-w-2xl mx-auto opacity-90 pointer-events-none select-none">
                <div className="rounded-2xl border border-[#0B3B24]/10 bg-[#F0FDF4] h-28 sm:h-36 flex flex-col justify-end overflow-hidden">
                  <div className="lb-pedestal-2 h-12 sm:h-14 flex items-center justify-center font-poster font-extrabold text-3xl text-[#052E16]">
                    2
                  </div>
                </div>
                <div className="rounded-2xl bg-[#0B3B24] h-36 sm:h-48 flex flex-col justify-between overflow-hidden shadow-md">
                  <div className="flex justify-center pt-4">
                    <Crown className="w-6 h-6 sm:w-7 sm:h-7 text-amber-300 fill-amber-400" />
                  </div>
                  <div className="lb-pedestal-1 h-14 sm:h-20 flex items-center justify-center font-poster font-extrabold text-4xl text-[#052E16]">
                    1
                  </div>
                </div>
                <div className="rounded-2xl border border-[#0B3B24]/10 bg-[#F0FDF4] h-24 sm:h-32 flex flex-col justify-end overflow-hidden">
                  <div className="lb-pedestal-3 h-11 sm:h-12 flex items-center justify-center font-poster font-extrabold text-3xl text-[#052E16]">
                    3
                  </div>
                </div>
              </div>

              <div className="text-center max-w-xl mx-auto space-y-2.5">
                <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-green-700">
                  {seasonLabel}
                </p>
                <h3 className="font-poster text-3xl sm:text-4xl font-extrabold uppercase text-[#052E16]">
                  {entries.length === 0
                    ? 'RANKINGS OPEN AT LAUNCH'
                    : 'NO PLAYERS MATCH THIS FILTER'}
                </h3>
                <p className="text-sm text-[#052E16]/75 leading-relaxed">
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
                      className="cursor-pointer px-6 py-3 rounded-full bg-[#0B3B24] text-xs font-extrabold uppercase tracking-wider text-white hover:bg-[#14532D] transition-colors"
                    >
                      Show All Players
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onNavigate('smp')}
                        className="cursor-pointer inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#0B3B24] text-xs font-extrabold uppercase tracking-wider text-white hover:bg-[#14532D] transition-colors"
                      >
                        <Compass className="w-4 h-4" />
                        Open SMP Hub
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('team')}
                        className="cursor-pointer inline-flex items-center gap-2 px-5 py-3 rounded-full bg-[#DCFCE7] text-xs font-extrabold uppercase tracking-wider text-[#0B3B24] hover:bg-green-200 transition-colors"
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
                  <div className="order-2 md:order-1">
                    {second ? (
                      <PodiumCard player={second} rank={2} />
                    ) : (
                      <div className="hidden md:block" />
                    )}
                  </div>
                  <div className="order-1 md:order-2">
                    <PodiumCard player={first} rank={1} />
                  </div>
                  <div className="order-3 md:order-3">
                    {third ? (
                      <PodiumCard player={third} rank={3} />
                    ) : (
                      <div className="hidden md:block" />
                    )}
                  </div>
                </div>
              )}

              {/* Ranked Progress Bar Rows */}
              {listEntries.length > 0 && (
                <div className="space-y-3 pt-1">
                  {listEntries.map((player, index) => {
                    const rank = listOffset + index + 1;
                    const pct = Math.max(
                      4,
                      Math.min(100, Math.round((player.value / maxScore) * 100))
                    );
                    const isTopTen = rank <= 10;
                    return (
                      <div
                        key={player.id}
                        className="rounded-2xl border border-[#0B3B24]/10 bg-white shadow-[0_8px_22px_rgba(5,46,22,0.06)] hover:-translate-y-0.5 transition-transform px-3.5 py-3 sm:px-5 sm:py-3.5 flex items-center gap-3 sm:gap-4"
                      >
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center font-poster text-sm font-extrabold tabular-nums shrink-0 ${
                            rank === 1
                              ? 'bg-amber-300 text-[#052E16]'
                              : isTopTen
                                ? 'bg-amber-100 text-[#052E16]'
                                : 'bg-[#DCFCE7] text-[#052E16]'
                          }`}
                        >
                          {rank}
                        </span>

                        <PlayerHeadAvatar
                          ign={player.ign}
                          sizeClass="w-9 h-9 sm:w-10 sm:h-10 rounded-xl"
                          borderClass="ring-1 ring-[#0B3B24]/15"
                        />

                        <div className="min-w-0 w-32 sm:w-44 shrink-0">
                          <p className="font-bold text-sm sm:text-base text-[#052E16] truncate">
                            {player.ign}
                          </p>
                          {(player.clan || player.badge || category === 'All') && (
                            <p className="text-[10px] font-bold uppercase tracking-wider text-green-700 truncate">
                              {player.clan || player.badge || player.category}
                            </p>
                          )}
                        </div>

                        <div className="hidden sm:block flex-1 h-2.5 rounded-full bg-[#DCFCE7] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              rank <= 3
                                ? 'bg-gradient-to-r from-amber-500 to-amber-300'
                                : 'bg-gradient-to-r from-green-800 to-green-400'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>

                        <span className="ml-auto font-poster text-xl sm:text-2xl font-extrabold text-[#052E16] tabular-nums whitespace-nowrap shrink-0">
                          {viewTab === 'all' && category === 'All'
                            ? formatLeaderboardScore(player.value, player.unit)
                            : formatCompactNumber(player.value)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>

        {/* Fair-Play Notice */}
        <div className="bg-[#DCFCE7] rounded-2xl p-4 sm:p-5 flex items-center gap-3 text-xs sm:text-sm text-[#052E16]/85">
          <ShieldCheck className="w-5 h-5 text-green-700 shrink-0" />
          <span>
            Rankings are verified and updated manually by {config.channelName} staff. Any player
            using x-ray, dupes, or exploits is disqualified from Season 1 standings.
          </span>
        </div>
      </div>
    </div>
  );
};
