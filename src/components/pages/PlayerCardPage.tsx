import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Box,
  Clock,
  Coins,
  ExternalLink,
  EyeOff,
  MapPin,
  Search,
  ShieldCheck,
  Skull,
  Swords,
  UserX,
} from 'lucide-react';
import type { RecruitmentConfig } from '../../types';
import { useTuPublicConfig } from '../../hooks/useTuPublicConfig';

export interface PublicPlayerCardStats {
  kills: number;
  deaths: number;
  kd: number;
  blocks: number;
  mobs: number;
  balance: number;
  lastSeen: string;
}

export interface PublicPlayerCardResponse {
  name: string;
  uuid: string;
  id: string;
  rank: string;
  joined: string;
  playtime: string;
  stats: PublicPlayerCardStats | null;
  warps: Array<{ name: string; visits: number }>;
  discordLinked: boolean;
  supporter: boolean;
  social: Array<{ platform: string; url: string }>;
}

function parseHashUsername(): string {
  if (typeof window === 'undefined') return '';
  const hash = window.location.hash.replace(/^#/, '');
  const params = new URLSearchParams(hash);
  return (params.get('u') || '').trim();
}

function isSafeHttpsUrl(rawUrl: string): boolean {
  try {
    return /^https:\/\//i.test(rawUrl) && new URL(rawUrl).protocol === 'https:';
  } catch {
    return false;
  }
}

function formatLastSeen(raw: string): string {
  if (!raw) return '—';
  const ts = Date.parse(raw);
  if (Number.isNaN(ts)) return raw;
  return new Date(ts).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

interface PlayerCardPageProps {
  config: RecruitmentConfig;
  initialPlayerName?: string;
  onNavigateToPlayer?: (name: string) => void;
}

export const PlayerCardPage: React.FC<PlayerCardPageProps> = ({
  config,
  initialPlayerName = '',
  onNavigateToPlayer,
}) => {
  const pubCfg = useTuPublicConfig();
  const [query, setQuery] = useState(initialPlayerName);
  const [loading, setLoading] = useState(Boolean(initialPlayerName));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [card, setCard] = useState<PublicPlayerCardResponse | null>(null);

  const lookupPlayer = useCallback(
    async (rawName: string, updateBrowserPath: boolean) => {
      const clean = rawName.trim();
      if (!clean) return;
      setLoading(true);
      setErrorMsg(null);
      setCard(null);

      if (updateBrowserPath) {
        if (onNavigateToPlayer) {
          onNavigateToPlayer(clean);
        } else if (typeof window !== 'undefined') {
          window.history.pushState({}, '', `/players/${encodeURIComponent(clean)}`);
        }
      }

      try {
        const res = await fetch(`/api/players/${encodeURIComponent(clean)}`, {
          cache: 'no-store',
        });
        if (res.status === 429) {
          setErrorMsg('Too many card lookups. Please wait a minute and try again.');
          return;
        }
        if (res.status === 404) {
          setErrorMsg('Player card not found.');
          return;
        }
        if (!res.ok) {
          setErrorMsg('Unable to load player card right now.');
          return;
        }
        const data = (await res.json()) as PublicPlayerCardResponse;
        setCard(data);
      } catch {
        setErrorMsg('Network error while looking up player card.');
      } finally {
        setLoading(false);
      }
    },
    [onNavigateToPlayer]
  );

  useEffect(() => {
    const trimmedRoute = initialPlayerName.trim();
    if (trimmedRoute) {
      setQuery(trimmedRoute);
      void lookupPlayer(trimmedRoute, false);
      return;
    }

    const fromHash = parseHashUsername();
    if (fromHash) {
      setQuery(fromHash);
      void lookupPlayer(fromHash, false);
    } else {
      setCard(null);
      setErrorMsg(null);
      setLoading(false);
    }
  }, [initialPlayerName, lookupPlayer]);

  useEffect(() => {
    const onHashChange = () => {
      const next = parseHashUsername();
      if (next) {
        setQuery(next);
        void lookupPlayer(next, false);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [lookupPlayer]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void lookupPlayer(query, true);
  };

  const safeSocials = (card?.social || []).filter((s) => isSafeHttpsUrl(s.url));

  return (
    <div className="site-container py-10 sm:py-16">
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Search Header */}
        <div className="rounded-2xl bg-[#0B1220] text-slate-100 border border-slate-700/80 shadow-xl overflow-hidden">
          <div className="bg-gradient-to-r from-[#1E140B] via-[#2C1B0E] to-[#111827] px-5 sm:px-8 py-5 border-b border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-silkscreen text-[11px] text-[#FFC83C] uppercase tracking-wider">
                {config.channelName}
              </p>
              <h1 className="font-silkscreen text-xl sm:text-2xl uppercase text-white mt-0.5">
                {pubCfg.cardPageTitle}
              </h1>
            </div>
            <span className="font-mono text-[11px] text-slate-400">
              Lookup by IGN or Card ID
            </span>
          </div>

          <form onSubmit={handleSubmit} className="p-5 sm:p-6 flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter Minecraft username or TU-000001..."
              aria-label="Minecraft username or Card ID"
              className="flex-1 min-w-0 rounded-xl border border-slate-700 bg-slate-900/90 text-white placeholder:text-slate-500 px-4 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#FFC83C]"
            />
            <button
              type="submit"
              disabled={loading || !query.trim()}
              className="cursor-pointer px-5 py-2.5 rounded-xl bg-[#FFC83C] hover:bg-[#ffd25d] text-[#1A1008] font-silkscreen text-xs uppercase inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              <Search className="w-4 h-4" />
              {loading ? 'Loading...' : 'View Card'}
            </button>
          </form>
        </div>

        {/* Loading Skeleton */}
        {loading && (
          <div className="rounded-2xl bg-[#0B1220] border border-slate-800 p-6 sm:p-8 space-y-5 animate-pulse">
            <div className="flex items-center gap-4">
              <div className="w-20 h-20 rounded-xl bg-slate-800" />
              <div className="space-y-2 flex-1">
                <div className="h-6 w-48 rounded bg-slate-800" />
                <div className="h-4 w-32 rounded bg-slate-800" />
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="h-16 rounded-xl bg-slate-800/80" />
              ))}
            </div>
          </div>
        )}

        {/* Unavailable / 404 State */}
        {!loading && errorMsg && (
          <div className="rounded-2xl bg-[#0B1220] text-slate-100 border border-slate-700/80 p-8 text-center space-y-2.5 shadow-xl">
            <UserX className="w-10 h-10 mx-auto text-[#FFC83C]" />
            <h2 className="font-silkscreen text-base sm:text-lg uppercase text-white">
              {errorMsg}
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 max-w-md mx-auto">
              Hidden profiles, revoked cards, and players who haven&apos;t synced yet are not publicly
              displayed.
            </p>
          </div>
        )}

        {/* Clean Dark-Themed Player ID Card */}
        {!loading && card && (
          <article className="rounded-2xl bg-[#0B1220] text-slate-100 border border-slate-700/90 shadow-2xl overflow-hidden">
            {/* Card Top Bar */}
            <div className="bg-gradient-to-r from-[#24386E] via-[#1C2A54] to-[#0F172A] px-5 sm:px-7 py-3.5 border-b border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
              <span className="font-silkscreen text-xs uppercase tracking-wider text-white flex items-center gap-2">
                <Award className="w-4 h-4 text-[#FFC83C]" />
                {config.channelName} Player ID
              </span>
              <span className="px-2.5 py-0.5 rounded-md bg-slate-950/70 border border-slate-700 font-mono text-xs font-bold text-[#FFC83C] tabular-nums">
                {card.id}
              </span>
            </div>

            <div className="p-5 sm:p-8 space-y-6">
              {/* Avatar & Primary Identity */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-5">
                <div className="shrink-0">
                  <img
                    src={`https://mc-heads.net/avatar/${encodeURIComponent(card.uuid || card.name)}/128`}
                    alt={`${card.name} Minecraft avatar`}
                    className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl border-2 border-[#FFC83C]/70 bg-slate-900 shadow-lg"
                  />
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="font-silkscreen text-2xl sm:text-3xl text-white truncate">
                      {card.name}
                    </h2>
                    <span className="px-2.5 py-1 rounded-lg bg-[#684022] border border-[#FFC83C]/40 text-[#FFC83C] text-[11px] font-bold uppercase tracking-wider">
                      {card.rank}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300 font-mono">
                    <span>Joined {card.joined}</span>
                    <span className="text-slate-600">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-[#FFC83C]" />
                      Playtime {card.playtime}
                    </span>
                  </div>

                  {(card.discordLinked || card.supporter) && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {card.discordLinked && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 text-[11px] font-bold uppercase">
                          <ShieldCheck className="w-3.5 h-3.5 text-indigo-300" />
                          Discord Linked
                        </span>
                      )}
                      {card.supporter && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FFC83C]/15 border border-[#FFC83C]/50 text-[#FFC83C] text-[11px] font-bold uppercase">
                          <Award className="w-3.5 h-3.5" />
                          Supporter
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Player Stats or Hidden State */}
              {card.stats ? (
                <div className="space-y-3">
                  <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400 flex items-center gap-1.5">
                    <Swords className="w-3.5 h-3.5 text-[#FFC83C]" />
                    Survival Statistics
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {[
                      { label: 'Kills', value: card.stats.kills.toLocaleString(), icon: Swords },
                      { label: 'Deaths', value: card.stats.deaths.toLocaleString(), icon: Skull },
                      { label: 'K/D Ratio', value: card.stats.kd.toFixed(2), icon: Swords },
                      { label: 'Blocks', value: card.stats.blocks.toLocaleString(), icon: Box },
                      { label: 'Mobs Slain', value: card.stats.mobs.toLocaleString(), icon: Swords },
                      { label: 'Balance', value: card.stats.balance.toLocaleString(), icon: Coins },
                    ].map((stat) => {
                      const Icon = stat.icon;
                      return (
                        <div
                          key={stat.label}
                          className="rounded-xl bg-slate-900/90 border border-slate-800 px-4 py-3"
                        >
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                            <Icon className="w-3 h-3 text-[#FFC83C]/80" />
                            {stat.label}
                          </p>
                          <p className="font-silkscreen text-lg sm:text-xl text-white tabular-nums mt-1">
                            {stat.value}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                  {card.stats.lastSeen && (
                    <p className="text-[11px] font-mono text-slate-400 text-right tabular-nums">
                      Last seen {formatLastSeen(card.stats.lastSeen)}
                    </p>
                  )}
                </div>
              ) : (
                <div className="rounded-xl bg-slate-900/80 border border-slate-800 px-4 py-3.5 flex items-center gap-2.5 text-xs text-slate-300">
                  <EyeOff className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className="font-semibold">Hidden by player</span>
                </div>
              )}

              {/* Public Player Warps */}
              {card.warps.length > 0 && (
                <div className="space-y-2.5 pt-2 border-t border-slate-800">
                  <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#FFC83C]" />
                    Public Player Warps
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {card.warps.map((w, idx) => (
                      <div
                        key={`${w.name}-${idx}`}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-xs font-bold text-slate-100 flex items-center gap-2"
                      >
                        <span>/pw {w.name}</span>
                        <span className="font-mono text-[11px] text-[#FFC83C] tabular-nums">
                          {w.visits.toLocaleString()} visits
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Social Links (HTTPS only) */}
              {safeSocials.length > 0 && (
                <div className="space-y-2.5 pt-2 border-t border-slate-800">
                  <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">
                    Social Links
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {safeSocials.map((s, idx) => (
                      <a
                        key={`${s.platform}-${idx}`}
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#24386E] hover:bg-[#2d468a] border border-blue-400/30 text-white text-xs font-bold transition-colors"
                      >
                        <span>{s.platform}</span>
                        <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </article>
        )}
      </div>
    </div>
  );
};
