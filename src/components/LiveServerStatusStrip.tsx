import React, { useEffect, useState } from 'react';
import { Activity, Crown, Heart, Server, Users } from 'lucide-react';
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
        if (active) setData(json);
      } catch {
        // Keep last known snapshot; staleness check flips UI to Offline after threshold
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

  // Top 3 ordered strictly 2 - 1 - 3
  const top3Ordered = [2, 1, 3].map((pos) => ({
    pos,
    entry: data?.top3?.find((entry) => entry.position === pos) || null,
  }));
  const hasTop3 = Boolean(data?.top3 && data.top3.length > 0);
  const supporters = data?.supporters || [];

  return (
    <section aria-label="Live Server Status" className="site-container mt-12 sm:mt-16">
      <div className="bg-white border site-ink-soft-border site-card-radius site-shadow-card overflow-hidden">
        {/* Website Theme Header Band */}
        <div className="site-header-bg text-white px-5 sm:px-7 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Server className="w-5 h-5 site-on-dark-accent" />
            <h2 className="font-poster text-xl sm:text-2xl font-extrabold uppercase tracking-wider">
              Live Server Status
            </h2>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider ${
                isLive ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/50' : 'bg-white/10 text-white/80 border border-white/20'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${isLive ? 'bg-emerald-400' : 'bg-zinc-400'}`}
              />
              {isLive ? 'Live' : 'Offline'}
            </span>
            {data?.updatedAt && (
              <span className="hidden sm:inline text-[11px] font-mono site-on-dark-muted tabular-nums">
                Updated{' '}
                {new Date(data.updatedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </span>
            )}
          </div>
        </div>

        <div className="p-5 sm:p-7 space-y-6">
          {/* Metrics Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            <div className="site-surface-bg border site-ink-soft-border rounded-2xl p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider site-ink-muted">
                <Users className="w-3.5 h-3.5 site-accent-text" />
                Players Online
              </div>
              <p className="mt-1 font-poster text-3xl sm:text-4xl font-extrabold tabular-nums site-ink-text leading-none">
                {loading ? '—' : isLive ? `${data?.online ?? 0}` : '0'}
                <span className="text-lg font-bold site-ink-muted">
                  /{data?.maxPlayers ?? 0}
                </span>
              </p>
            </div>

            <div className="site-surface-bg border site-ink-soft-border rounded-2xl p-4">
              <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider site-ink-muted">
                <Activity className="w-3.5 h-3.5 site-accent-text" />
                Server TPS
              </div>
              <p className="mt-1 font-poster text-3xl sm:text-4xl font-extrabold tabular-nums site-accent-text leading-none">
                {loading || !isLive || data?.tps == null ? '—' : data.tps.toFixed(1)}
              </p>
            </div>

            <div className="site-surface-bg border site-ink-soft-border rounded-2xl p-4 col-span-2 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider site-ink-muted">
                  <Heart className="w-3.5 h-3.5 site-accent-text" />
                  Supporters
                </div>
                <p className="mt-1 text-sm font-semibold site-ink-text">
                  {supporters.length > 0
                    ? `${supporters.length} active supporter${supporters.length === 1 ? '' : 's'}`
                    : 'No supporter snapshot synced yet'}
                </p>
              </div>
              {onOpenStore && pubCfg.storeEnabled && (
                <button
                  type="button"
                  onClick={onOpenStore}
                  className="site-deep-btn cursor-pointer px-5 py-2.5 rounded-full text-xs font-extrabold uppercase tracking-wider transition-all"
                >
                  Open Rank Store
                </button>
              )}
            </div>
          </div>

          {/* Top 3 Podium (2 - 1 - 3 order) */}
          {hasTop3 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-poster text-xl sm:text-2xl font-extrabold uppercase tracking-wide site-ink-text flex items-center gap-2">
                  <Crown className="w-5 h-5 text-amber-500" />
                  Top 3 Players
                </h3>
                {onOpenLeaderboard && (
                  <button
                    type="button"
                    onClick={onOpenLeaderboard}
                    className="cursor-pointer text-xs font-extrabold uppercase tracking-wider site-accent-text hover:underline"
                  >
                    Full Leaderboard →
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2.5 sm:gap-4 items-end">
                {top3Ordered.map(({ pos, entry }) => {
                  const isFirst = pos === 1;
                  const pedestalClass =
                    pos === 1
                      ? 'lb-pedestal-1 text-amber-950'
                      : pos === 2
                      ? 'lb-pedestal-2 site-ink-text'
                      : 'lb-pedestal-3 text-orange-950';
                  return (
                    <div
                      key={pos}
                      className={`rounded-2xl border site-ink-soft-border p-3 sm:p-4 text-center flex flex-col items-center justify-end ${pedestalClass} ${
                        isFirst ? 'min-h-[156px] sm:min-h-[180px]' : 'min-h-[126px] sm:min-h-[146px]'
                      }`}
                    >
                      <span className="text-[11px] font-extrabold uppercase tracking-widest opacity-80">
                        #{pos}
                      </span>
                      {entry ? (
                        <>
                          <img
                            src={mcHeadUrl(entry.uuid, entry.name)}
                            alt={entry.name}
                            className={`mt-1.5 rounded-xl border-2 border-black/15 bg-white shadow-sm ${
                              isFirst ? 'w-12 h-12 sm:w-14 sm:h-14' : 'w-9 h-9 sm:w-11 sm:h-11'
                            }`}
                            loading="lazy"
                          />
                          <p className="mt-1.5 font-extrabold text-xs sm:text-sm truncate max-w-full">
                            {entry.name}
                          </p>
                          {entry.value !== null && entry.value !== undefined && (
                            <p className="font-mono text-[11px] sm:text-xs font-semibold opacity-80 tabular-nums">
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
              <p className="text-[11px] font-extrabold uppercase tracking-wider site-ink-muted">
                Community Supporters
              </p>
              <div className="flex flex-wrap gap-2">
                {supporters.map((sup, idx) => (
                  <span
                    key={`${sup.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full site-surface-bg border site-ink-soft-border text-xs font-bold site-ink-text"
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
