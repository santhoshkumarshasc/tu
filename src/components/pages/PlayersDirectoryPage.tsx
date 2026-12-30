import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCw,
  Search,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import type { RecruitmentConfig } from '../../types';
import { useTuPublicConfig } from '../../hooks/useTuPublicConfig';
import type { PublicPlayerCardResponse } from './PlayerCardPage';

interface PlayersDirectoryResponse {
  ok: boolean;
  players: PublicPlayerCardResponse[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  ranks: string[];
  error?: string;
}

const PlayerAvatarTile: React.FC<{ uuid: string; name: string }> = ({ uuid, name }) => {
  const [failed, setFailed] = useState(false);
  return (
    <div className="relative w-20 h-20 rounded-lg overflow-hidden bg-slate-900 border border-[#FFC83C]/40">
      {!failed ? (
        <img
          src={`https://mc-heads.net/avatar/${encodeURIComponent(uuid || name)}/128`}
          alt={`${name} avatar`}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center font-silkscreen text-2xl text-[#FFC83C]">
          {(name[0] || 'P').toUpperCase()}
        </div>
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3"
      >
        {Array.from({ length: 9 }).map((_, idx) => (
          <div key={idx} className="border border-[#FFC83C]/10" />
        ))}
      </div>
    </div>
  );
};

interface PlayersDirectoryPageProps {
  config: RecruitmentConfig;
  onSelectPlayer: (name: string) => void;
}

export const PlayersDirectoryPage: React.FC<PlayersDirectoryPageProps> = ({
  config,
  onSelectPlayer,
}) => {
  const pubCfg = useTuPublicConfig();
  const [players, setPlayers] = useState<PublicPlayerCardResponse[]>([]);
  const [ranks, setRanks] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [rankFilter, setRankFilter] = useState('all');
  const [supporterFilter, setSupporterFilter] = useState<'all' | 'true' | 'false'>('all');

  const loadPlayers = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const qs = new URLSearchParams({
          page: String(page),
          limit: '24',
          q: query.trim(),
          rank: rankFilter,
          supporter: supporterFilter,
        });
        const res = await fetch(`/api/players?${qs.toString()}`, { cache: 'no-store' });
        if (res.status === 429) {
          setErrorMsg('Too many requests. Please wait a minute and refresh.');
          return;
        }
        const data = (await res.json().catch(() => ({}))) as PlayersDirectoryResponse;
        if (!res.ok) {
          setErrorMsg(data.error || 'Unable to load player ID cards right now.');
          return;
        }
        setErrorMsg(null);
        setPlayers(Array.isArray(data.players) ? data.players : []);
        setRanks(Array.isArray(data.ranks) ? data.ranks : []);
        setTotalPages(Math.max(1, data.totalPages || 1));
        setTotal(typeof data.total === 'number' ? data.total : 0);
      } catch {
        if (!silent) setErrorMsg('Network error while loading player ID cards.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [page, query, rankFilter, supporterFilter]
  );

  useEffect(() => {
    void loadPlayers(false);
  }, [loadPlayers]);

  // Background auto-sync refresh (keeps pace with 5s–10s live plugin pushes)
  useEffect(() => {
    const intervalMs = Math.max(5000, (pubCfg.livePollSeconds || 10) * 1000);
    const timer = window.setInterval(() => {
      void loadPlayers(true);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [loadPlayers, pubCfg.livePollSeconds]);

  const handleFilterChange = (nextQuery: string, nextRank: string, nextSupporter: 'all' | 'true' | 'false') => {
    setPage(1);
    setQuery(nextQuery);
    setRankFilter(nextRank);
    setSupporterFilter(nextSupporter);
  };

  return (
    <div className="site-container py-10 sm:py-14">
      <div className="space-y-6">
        {/* Directory Banner & Filter Controls */}
        <section className="rounded-2xl bg-[#0B1220] text-slate-100 border border-slate-700/80 shadow-xl overflow-hidden">
          <div className="bg-gradient-to-r from-[#24386E] via-[#1C2A54] to-[#341E10] px-5 sm:px-8 py-6 border-b border-slate-700/80 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-silkscreen text-[11px] text-[#FFC83C] uppercase tracking-wider">
                {config.channelName}
              </p>
              <h1 className="font-silkscreen text-2xl sm:text-3xl uppercase text-white mt-1">
                Player ID Cards
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 mt-1">
                Auto-synced in-game profiles across {total.toLocaleString()} public players.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadPlayers(false)}
              className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-600 text-xs font-silkscreen uppercase text-[#FFC83C] whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          <div className="p-5 sm:p-6 flex flex-col lg:flex-row gap-3">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => handleFilterChange(e.target.value, rankFilter, supporterFilter)}
                placeholder="Search player name, rank, or TU-000001..."
                aria-label="Search public player ID cards"
                className="w-full rounded-xl border border-slate-700 bg-slate-900/90 text-white placeholder:text-slate-500 pl-10 pr-4 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#FFC83C]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <select
                aria-label="Filter by Rank"
                value={rankFilter}
                onChange={(e) => handleFilterChange(query, e.target.value, supporterFilter)}
                className="rounded-xl border border-slate-700 bg-slate-900 text-slate-100 px-3.5 py-2.5 text-xs font-bold uppercase focus:outline-none focus:ring-2 focus:ring-[#FFC83C]"
              >
                <option value="all">All Ranks</option>
                {ranks.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>

              <div className="inline-flex rounded-xl bg-slate-900 p-1 border border-slate-700">
                {[
                  { id: 'all' as const, label: 'All' },
                  { id: 'true' as const, label: 'Supporters' },
                  { id: 'false' as const, label: 'Standard' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleFilterChange(query, rankFilter, tab.id)}
                    className={`cursor-pointer px-3 py-1.5 rounded-lg text-xs font-bold uppercase transition-colors whitespace-nowrap ${
                      supporterFilter === tab.id
                        ? 'bg-[#FFC83C] text-[#1A1008]'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Error Message */}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl bg-[#0B1220] border border-red-500/70 text-red-200 px-5 py-3.5 text-xs font-bold"
          >
            {errorMsg}
          </div>
        )}

        {/* Loading Skeletons */}
        {loading && (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div
                key={n}
                className="h-52 rounded-2xl bg-[#0B1220] border border-slate-800 animate-pulse p-5"
              />
            ))}
          </div>
        )}

        {/* Empty State */}
        {!loading && players.length === 0 && !errorMsg && (
          <div className="rounded-2xl bg-[#0B1220] text-slate-100 border border-slate-700/80 p-12 text-center space-y-2.5 shadow-xl">
            <UserX className="w-10 h-10 mx-auto text-[#FFC83C]" />
            <h2 className="font-silkscreen text-lg uppercase text-white">
              {total === 0 ? 'No Synced Player Cards Yet' : 'No Matching Player Cards'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 max-w-md mx-auto">
              Players automatically appear here as soon as TamilUlagamLive syncs their card, unless
              the player enabled profile privacy or the card was revoked.
            </p>
          </div>
        )}

        {/* Responsive Player Cards Grid */}
        {!loading && players.length > 0 && (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {players.map((card) => (
                <button
                  key={card.uuid}
                  type="button"
                  onClick={() => onSelectPlayer(card.name)}
                  className="cursor-pointer group text-left rounded-2xl bg-[#0B1220] hover:bg-[#101A2E] text-slate-100 border border-slate-700/90 hover:border-[#FFC83C]/80 shadow-lg transition-all overflow-hidden flex flex-col"
                >
                  {/* Top Bar */}
                  <div className="bg-gradient-to-r from-[#24386E] to-[#341E10] px-4 py-2.5 border-b border-slate-700/80 flex items-center justify-between gap-2">
                    <span className="font-silkscreen text-[11px] uppercase text-white truncate">
                      {card.name}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-[#FFC83C] tabular-nums shrink-0">
                      ID NO : {card.id}
                    </span>
                  </div>

                  {/* Body: 3x3 Avatar Frame + Key-Value Fields */}
                  <div className="p-4 flex items-center gap-4 flex-1">
                    <div className="shrink-0 p-1 rounded-xl bg-[#341E10] border-2 border-[#684022] group-hover:border-[#FFC83C] transition-colors">
                      <PlayerAvatarTile uuid={card.uuid} name={card.name} />
                    </div>

                    <div className="min-w-0 flex-1 space-y-1 font-mono text-xs">
                      <p className="truncate">
                        <span className="text-[#FFC83C] font-bold">name : </span>
                        <span className="text-white font-bold">{card.name}</span>
                      </p>
                      <p className="truncate">
                        <span className="text-[#FFC83C] font-bold">rank : </span>
                        <span className="text-slate-200">{card.rank}</span>
                      </p>
                      <p className="truncate">
                        <span className="text-[#FFC83C] font-bold">joined : </span>
                        <span className="text-slate-300">{card.joined}</span>
                      </p>
                      <p className="truncate flex items-center gap-1">
                        <span className="text-[#FFC83C] font-bold">playtime : </span>
                        <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="text-slate-300 tabular-nums">{card.playtime}</span>
                      </p>
                    </div>
                  </div>

                  {/* Footer Meta */}
                  <div className="px-4 py-2.5 bg-slate-950/60 border-t border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2.5 truncate">
                      {card.discordLinked && (
                        <span className="inline-flex items-center gap-1 text-indigo-300 font-bold">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Discord
                        </span>
                      )}
                      {card.supporter && (
                        <span className="inline-flex items-center gap-1 text-[#FFC83C] font-bold">
                          <Award className="w-3.5 h-3.5" />
                          Supporter
                        </span>
                      )}
                      {!card.discordLinked && !card.supporter && (
                        <span className="text-slate-400">Synced Member</span>
                      )}
                    </div>
                    <span className="font-silkscreen text-[10px] text-[#FFC83C] group-hover:translate-x-0.5 transition-transform shrink-0">
                      VIEW →
                    </span>
                  </div>
                </button>
              ))}
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between gap-4 pt-2">
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  Page {page} of {totalPages} ({total.toLocaleString()} players)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="cursor-pointer inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#0B1220] border border-slate-700 text-xs font-bold text-white hover:border-[#FFC83C] disabled:opacity-40"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="cursor-pointer inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#0B1220] border border-slate-700 text-xs font-bold text-white hover:border-[#FFC83C] disabled:opacity-40"
                  >
                    Next
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
