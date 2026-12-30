import React, { useCallback, useEffect, useState } from 'react';
import { Award, MapPin, Search, Swords, UserX } from 'lucide-react';
import type { RecruitmentConfig } from '../../types';
import { useTuPublicConfig } from '../../hooks/useTuPublicConfig';

interface PublicPlayerCardResponse {
  name: string;
  uuid: string;
  id: string;
  rank: string;
  joined: string;
  playtime: string;
  stats: { kills: number; deaths: number } | null;
  warps: Array<{ name: string; visits: number }>;
  discordLinked: boolean;
  supporter: boolean;
}

function parseHashUsername(): string {
  if (typeof window === 'undefined') return '';
  const hash = window.location.hash.replace(/^#/, '');
  const params = new URLSearchParams(hash);
  return (params.get('u') || '').trim();
}

export const PlayerCardPage: React.FC<{ config: RecruitmentConfig }> = ({ config }) => {
  const pubCfg = useTuPublicConfig();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [card, setCard] = useState<PublicPlayerCardResponse | null>(null);

  const lookupPlayer = useCallback(async (rawName: string, syncHash = true) => {
    const clean = rawName.trim();
    if (!clean) return;
    setLoading(true);
    setErrorMsg(null);
    setCard(null);

    if (syncHash && typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#u=${encodeURIComponent(clean)}`);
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
        setErrorMsg('No public player card found for that username.');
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
  }, []);

  useEffect(() => {
    const initial = parseHashUsername();
    if (initial) {
      setQuery(initial);
      void lookupPlayer(initial, false);
    }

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

  return (
    <div className="site-container py-10 sm:py-16">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="tu-panel rounded-2xl overflow-hidden">
          <div className="tu-wood-bar px-5 sm:px-8 py-5 space-y-1">
            <p className="font-silkscreen text-[11px] text-[#FFC83C] uppercase">
              {config.channelName}
            </p>
            <h1 className="font-silkscreen text-2xl sm:text-3xl uppercase">
              {pubCfg.cardPageTitle}
            </h1>
          </div>

          <form onSubmit={handleSubmit} className="p-5 sm:p-6 flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Minecraft username..."
              aria-label="Minecraft username"
              className="flex-1 min-w-0 rounded-lg border-2 border-[#341E10] bg-white dark:bg-[#1A100A] px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#FFC83C]"
            />
            <button
              type="submit"
              disabled={loading || !query.trim()}
              className="tu-blue-btn cursor-pointer px-5 py-2.5 rounded-lg font-silkscreen text-xs uppercase inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Search className="w-4 h-4" />
              {loading ? 'Loading...' : 'Find Card'}
            </button>
          </form>
        </div>

        {/* No sample card is rendered before a real search succeeds */}
        {errorMsg && (
          <div className="tu-panel rounded-2xl p-6 text-center space-y-2">
            <UserX className="w-8 h-8 mx-auto text-[#684022] dark:text-[#FFC83C]" />
            <p className="font-silkscreen text-sm uppercase">{errorMsg}</p>
            <p className="text-xs opacity-75">
              Hidden or revoked profiles are not publicly displayed.
            </p>
          </div>
        )}

        {card && (
          <article className="tu-panel rounded-2xl overflow-hidden">
            <div className="bg-[#24386E] text-white px-5 py-3 border-b-[3px] border-[#341E10] flex items-center justify-between gap-2">
              <span className="font-silkscreen text-xs uppercase flex items-center gap-2">
                <Award className="w-4 h-4 text-[#FFC83C]" />
                {config.channelName} Card
              </span>
              <span className="font-mono text-xs text-[#FFC83C]">{card.id}</span>
            </div>

            <div className="p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center gap-4">
                <img
                  src={`https://mc-heads.net/avatar/${encodeURIComponent(card.uuid || card.name)}/96`}
                  alt={card.name}
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl border-[3px] border-[#341E10] bg-white"
                />
                <div className="space-y-1 min-w-0 flex-1">
                  <h2 className="font-silkscreen text-xl sm:text-2xl truncate">{card.name}</h2>
                  <p className="text-xs font-bold uppercase text-[#684022] dark:text-[#FFC83C]">
                    {card.rank}
                  </p>
                  <p className="text-xs opacity-80">
                    Joined {card.joined} · Playtime {card.playtime}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {card.discordLinked && (
                      <span className="px-2 py-0.5 rounded bg-[#24386E] text-white text-[10px] font-bold uppercase">
                        Discord Linked
                      </span>
                    )}
                    {card.supporter && (
                      <span className="px-2 py-0.5 rounded bg-[#FFC83C] text-[#341E10] text-[10px] font-bold uppercase">
                        Supporter
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {card.stats ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-white/85 dark:bg-[#341E10]/70 border-2 border-[#341E10] p-3">
                    <p className="text-[10px] font-bold uppercase opacity-70 flex items-center gap-1">
                      <Swords className="w-3 h-3" /> Kills
                    </p>
                    <p className="font-silkscreen text-xl tabular-nums">{card.stats.kills}</p>
                  </div>
                  <div className="rounded-xl bg-white/85 dark:bg-[#341E10]/70 border-2 border-[#341E10] p-3">
                    <p className="text-[10px] font-bold uppercase opacity-70">Deaths</p>
                    <p className="font-silkscreen text-xl tabular-nums">{card.stats.deaths}</p>
                  </div>
                </div>
              ) : (
                <p className="rounded-lg bg-white/60 dark:bg-[#341E10]/50 border-2 border-[#341E10]/30 p-3 text-xs font-semibold">
                  Stats are hidden by this player.
                </p>
              )}

              {card.warps.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 text-[#684022] dark:text-[#FFC83C]">
                    <MapPin className="w-3.5 h-3.5" />
                    Public Warps
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {card.warps.map((w, idx) => (
                      <span
                        key={`${w.name}-${idx}`}
                        className="px-2.5 py-1 rounded-lg bg-white/85 dark:bg-[#341E10] border-2 border-[#341E10] text-xs font-bold"
                      >
                        {w.name} <span className="font-mono opacity-70">({w.visits})</span>
                      </span>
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
