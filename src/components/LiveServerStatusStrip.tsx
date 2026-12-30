import React, { useEffect, useState } from 'react';
import { Crown, Heart, Server, Users, Activity } from 'lucide-react';
import { useTuPublicConfig } from '../hooks/useTuPublicConfig';

interface LiveTopEntry {
  position: number;
  name: string;
  uuid: string | null;
  value: string | number | null;
}

interface LiveSupporter {
  name: string;
  uuid: string | null;
}

interface LiveSnapshotResponse {
  sentAt: string | null;
  updatedAt: string | null;
  online: number;
  maxPlayers: number;
  tps: number | null;
  top3: LiveTopEntry[];
  supporters: LiveSupporter[];
}

function mcHeadUrl(uuidOrName: string | null, fallbackName: string): string {
  const id = encodeURIComponent((uuidOrName || fallbackName).trim() || 'Steve');
  return `https://mc-heads.net/avatar/${id}/64`;
}

export const LiveServerStatusStrip: React.FC<{
  onOpenLeaderboard?: () => void;
  onOpenStore?: () => void;
}> = ({ onOpenLeaderboard, onOpenStore }) => {
  const pubCfg = useTuPublicConfig();
  const [data, setData] = useState<LiveSnapshotResponse | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);

  const pollMs = Math.max(3, pubCfg.livePollSeconds || 10) * 1000;
  const staleMs = Math.max(10, pubCfg.liveStaleSeconds || 30) * 1000;

  useEffect(() => {
    if (!pubCfg.showLiveStripOnHome) return;
    let active = true;

    const fetchLive = async () => {
      try {
        const res = await fetch('/api/live', { cache: 'no-store' });
        if (!res.ok) return;
        const json = (await res.json()) as LiveSnapshotResponse;
        if (active) {
          setData(json);
        }
      } catch {
        // Leave last known snapshot; staleness check flips UI to Offline after threshold
      } finally {
        if (active) setLoading(false);
      }
    };

    void fetchLive();
    const poll = window.setInterval(() => void fetchLive(), pollMs);
    const tick = window.setInterval(() => setNowMs(Date.now()), 5_000);
    return () => {
      active = false;
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, [pollMs, pubCfg.showLiveStripOnHome]);

  if (!pubCfg.showLiveStripOnHome) {
    return null;
  }

  const updatedAtMs = data?.updatedAt ? Date.parse(data.updatedAt) : NaN;
  const isLive = Number.isFinite(updatedAtMs) && nowMs - updatedAtMs <= staleMs;

  // Order strictly 2 - 1 - 3 as requested
  const top3Ordered = [2, 1, 3].map((pos) => {
    const found = data?.top3?.find((entry) => entry.position === pos) || null;
    return { pos, entry: found };
  });
  const hasTop3 = Boolean(data?.top3 && data.top3.length > 0);
  const supporters = data?.supporters || [];

  return (
    <section
      aria-label="Live Server Status"
      className="site-container mt-10 sm:mt-14"
    >
      <div className="tu-panel rounded-2xl overflow-hidden">
        {/* Wood Header Bar */}
        <div className="tu-wood-bar px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Server className="w-4 h-4 text-[#FFC83C]" />
            <h2 className="font-silkscreen text-xs sm:text-sm tracking-wide uppercase">
              Live Server Status
            </h2>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-md border-2 border-[#341E10] text-xs font-silkscreen ${
                isLive
                  ? 'bg-[#15803D] text-white'
                  : 'bg-[#341E10] text-[#E0E4EC]'
              }`}
            >
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  isLive ? 'bg-[#4ADE80]' : 'bg-zinc-400'
                }`}
              />
              {isLive ? 'LIVE' : 'OFFLINE'}
            </span>
            {data?.updatedAt && (
              <span className="hidden sm:inline text-[11px] font-mono text-[#FFC83C]/90">
                Updated {new Date(data.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            )}
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-6">
          {/* Metrics Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            <div className="rounded-xl bg-white/80 dark:bg-[#341E10]/70 border-2 border-[#341E10] dark:border-[#FFC83C]/50 p-3 sm:p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#684022] dark:text-[#FFC83C]">
                <Users className="w-3.5 h-3.5" />
                Players Online
              </div>
              <p className="mt-1.5 font-silkscreen text-xl sm:text-2xl tabular-nums text-[#341E10] dark:text-white">
                {loading ? '—' : isLive ? `${data?.online ?? 0}` : '0'}
                <span className="text-xs sm:text-sm opacity-70">
                  /{data?.maxPlayers ?? 0}
                </span>
              </p>
            </div>

            <div className="rounded-xl bg-white/80 dark:bg-[#341E10]/70 border-2 border-[#341E10] dark:border-[#FFC83C]/50 p-3 sm:p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#684022] dark:text-[#FFC83C]">
                <Activity className="w-3.5 h-3.5" />
                Server TPS
              </div>
              <p className="mt-1.5 font-silkscreen text-xl sm:text-2xl tabular-nums text-[#24386E] dark:text-[#FFC83C]">
                {loading || !isLive || data?.tps == null ? '—' : data.tps.toFixed(1)}
              </p>
            </div>

            <div className="rounded-xl bg-white/80 dark:bg-[#341E10]/70 border-2 border-[#341E10] dark:border-[#FFC83C]/50 p-3 sm:p-4 col-span-2 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#684022] dark:text-[#FFC83C]">
                  <Heart className="w-3.5 h-3.5" />
                  Supporters
                </div>
                <p className="mt-1 text-xs sm:text-sm font-medium text-[#341E10]/85 dark:text-[#E0E4EC]/85">
                  {supporters.length > 0
                    ? `${supporters.length} active supporter${supporters.length === 1 ? '' : 's'}`
                    : 'No supporter snapshot received yet'}
                </p>
              </div>
              {onOpenStore && (
                <button
                  type="button"
                  onClick={onOpenStore}
                  className="tu-gold-btn cursor-pointer px-4 py-2 rounded-lg font-silkscreen text-[11px] uppercase transition-transform"
                >
                  Rank Store
                </button>
              )}
            </div>
          </div>

          {/* Top 3 Podium (Strict Order: 2 - 1 - 3) */}
          {hasTop3 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-silkscreen text-xs sm:text-sm uppercase text-[#684022] dark:text-[#FFC83C] flex items-center gap-2">
                  <Crown className="w-4 h-4" />
                  Top 3 Players
                </h3>
                {onOpenLeaderboard && (
                  <button
                    type="button"
                    onClick={onOpenLeaderboard}
                    className="cursor-pointer text-xs font-bold uppercase text-[#24386E] dark:text-[#FFC83C] hover:underline"
                  >
                    Full Leaderboard →
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 sm:gap-4 items-end">
                {top3Ordered.map(({ pos, entry }) => {
                  const isFirst = pos === 1;
                  const pedestalBg =
                    pos === 1
                      ? 'bg-[#FFC83C] text-[#341E10]'
                      : pos === 2
                      ? 'bg-white text-[#341E10]'
                      : 'bg-[#684022] text-[#FFF8EC]';
                  return (
                    <div
                      key={pos}
                      className={`rounded-xl border-2 border-[#341E10] dark:border-[#FFC83C]/60 p-2.5 sm:p-4 text-center flex flex-col items-center justify-end ${pedestalBg} ${
                        isFirst ? 'min-h-[152px] sm:min-h-[176px]' : 'min-h-[124px] sm:min-h-[144px]'
                      }`}
                    >
                      <span className="font-silkscreen text-[10px] sm:text-xs opacity-85">
                        #{pos}
                      </span>
                      {entry ? (
                        <>
                          <img
                            src={mcHeadUrl(entry.uuid, entry.name)}
                            alt={entry.name}
                            className={`mt-1.5 rounded-lg border-2 border-[#341E10] bg-black/10 ${
                              isFirst ? 'w-12 h-12 sm:w-14 sm:h-14' : 'w-9 h-9 sm:w-11 sm:h-11'
                            }`}
                            loading="lazy"
                          />
                          <p className="mt-1.5 font-bold text-[11px] sm:text-sm truncate max-w-full">
                            {entry.name}
                          </p>
                          {entry.value !== null && entry.value !== undefined && (
                            <p className="font-mono text-[10px] sm:text-xs opacity-85 tabular-nums">
                              {entry.value}
                            </p>
                          )}
                        </>
                      ) : (
                        <p className="mt-3 text-xs opacity-60">—</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Supporters Chips */}
          {supporters.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#684022] dark:text-[#FFC83C]">
                Community Supporters
              </p>
              <div className="flex flex-wrap gap-2">
                {supporters.map((sup, idx) => (
                  <span
                    key={`${sup.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/90 dark:bg-[#341E10] border-2 border-[#341E10] dark:border-[#FFC83C]/50 text-xs font-bold"
                  >
                    <img
                      src={mcHeadUrl(sup.uuid, sup.name)}
                      alt={sup.name}
                      className="w-4 h-4 rounded-sm"
                      loading="lazy"
                    />
                    {sup.name}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
