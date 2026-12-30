import React, { useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  ExternalLink,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Swords,
} from 'lucide-react';
import type { RecruitmentConfig } from '../../types';
import { useTuPublicConfig } from '../../hooks/useTuPublicConfig';

interface VerifyStats {
  kills: number;
  deaths: number;
  kd: number;
  blocks: number;
  mobs: number;
  balance: number;
  lastSeen: string;
}

interface VerifyResponseValid {
  status: 'valid';
  id: string;
  uuid: string;
  name: string;
  rank: string;
  joined: string;
  playtime: string;
  discordLinked: boolean;
  supporter: boolean;
  updatedAt: string;
  stats: VerifyStats | null;
  warps: Array<{ name: string; visits: number }>;
  social: Array<{ platform: string; url: string }>;
}

type VerifyResponse = VerifyResponseValid | { status: 'revoked' } | { status: 'not_found' };

export const IdVerifyPage: React.FC<{ config: RecruitmentConfig }> = ({ config }) => {
  const pubCfg = useTuPublicConfig();
  const [cardId, setCardId] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<VerifyResponse | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const idTrim = cardId.trim();
    const codeTrim = code.trim();
    if (!idTrim || !codeTrim) {
      setErrorMsg('Enter both your Card ID and verification code.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setResult(null);

    try {
      const res = await fetch('/api/id/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: idTrim, code: codeTrim }),
      });

      if (res.status === 429) {
        setErrorMsg('Too many verification attempts. Please wait a minute and try again.');
        return;
      }

      const data = (await res.json()) as VerifyResponse & { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Verification service is currently unavailable.');
        return;
      }
      setResult(data);
    } catch {
      setErrorMsg('Network error while verifying card. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="site-container py-10 sm:py-16">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="tu-panel rounded-2xl overflow-hidden">
          <div className="tu-wood-bar px-5 sm:px-8 py-5 space-y-1">
            <p className="font-silkscreen text-[11px] text-[#FFC83C] uppercase">
              {config.channelName}
            </p>
            <h1 className="font-silkscreen text-2xl sm:text-3xl uppercase flex items-center gap-2.5">
              <ShieldCheck className="w-6 h-6 text-[#FFC83C]" />
              {pubCfg.idPageTitle}
            </h1>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="p-5 sm:p-8 space-y-4">
            <p className="text-xs sm:text-sm opacity-85">
              Enter your in-game Card ID and secret verification code to confirm authenticity. Codes
              are verified using constant-time HMAC-SHA256 checks and are never logged or stored in
              plaintext.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="tu-card-id" className="block text-xs font-bold uppercase">
                  Card ID
                </label>
                <input
                  id="tu-card-id"
                  type="text"
                  autoComplete="off"
                  value={cardId}
                  onChange={(e) => setCardId(e.target.value)}
                  placeholder="TU-0001"
                  className="w-full rounded-lg border-2 border-[#341E10] bg-white dark:bg-[#1A100A] px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#FFC83C]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="tu-card-code" className="block text-xs font-bold uppercase">
                  Verification Code
                </label>
                <input
                  id="tu-card-code"
                  type="password"
                  autoComplete="off"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Enter card code"
                  className="w-full rounded-lg border-2 border-[#341E10] bg-white dark:bg-[#1A100A] px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#FFC83C]"
                />
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-xl bg-amber-100 text-[#341E10] border-2 border-[#684022] p-3 text-xs font-bold flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="tu-gold-btn w-full cursor-pointer py-3 rounded-xl font-silkscreen text-xs sm:text-sm uppercase disabled:opacity-60 transition-transform"
            >
              {loading ? 'Verifying...' : 'Verify Card'}
            </button>
          </form>
        </div>

        {/* Result Views */}
        {result?.status === 'not_found' && (
          <div className="tu-panel rounded-2xl p-6 text-center space-y-2 border-red-700">
            <ShieldAlert className="w-8 h-8 mx-auto text-red-700 dark:text-red-400" />
            <p className="font-silkscreen text-base uppercase text-red-800 dark:text-red-300">
              Not Found
            </p>
            <p className="text-xs sm:text-sm opacity-85">
              No matching card ID and code combination was found. Check both values and try again.
            </p>
          </div>
        )}

        {result?.status === 'revoked' && (
          <div className="tu-panel rounded-2xl p-6 text-center space-y-2">
            <AlertTriangle className="w-8 h-8 mx-auto text-amber-700 dark:text-[#FFC83C]" />
            <p className="font-silkscreen text-base uppercase text-amber-800 dark:text-[#FFC83C]">
              Card Revoked
            </p>
            <p className="text-xs sm:text-sm opacity-85">
              This player ID card has been revoked by server staff and is no longer valid.
            </p>
          </div>
        )}

        {result?.status === 'valid' && (
          <div className="tu-panel rounded-2xl overflow-hidden">
            <div className="bg-[#15803D] text-white px-5 py-3 border-b-[3px] border-[#341E10] flex items-center justify-between gap-2">
              <span className="font-silkscreen text-xs sm:text-sm uppercase flex items-center gap-2">
                <BadgeCheck className="w-4 h-4" />
                Verified Player Card
              </span>
              <span className="font-mono text-xs">{result.id}</span>
            </div>

            <div className="p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center gap-4">
                <img
                  src={`https://mc-heads.net/avatar/${encodeURIComponent(result.uuid || result.name)}/96`}
                  alt={result.name}
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl border-[3px] border-[#341E10] bg-white"
                />
                <div className="space-y-1 min-w-0 flex-1">
                  <h2 className="font-silkscreen text-xl sm:text-2xl truncate">{result.name}</h2>
                  <p className="text-xs font-bold text-[#24386E] dark:text-[#FFC83C] uppercase">
                    Rank: {result.rank}
                  </p>
                  <p className="text-xs opacity-80">
                    Joined {result.joined} · Playtime {result.playtime}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {result.discordLinked && (
                      <span className="px-2 py-0.5 rounded bg-[#24386E] text-white text-[10px] font-bold uppercase">
                        Discord Linked
                      </span>
                    )}
                    {result.supporter && (
                      <span className="px-2 py-0.5 rounded bg-[#FFC83C] text-[#341E10] text-[10px] font-bold uppercase">
                        Supporter
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {result.stats ? (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 text-[#684022] dark:text-[#FFC83C]">
                    <Swords className="w-3.5 h-3.5" />
                    Player Stats
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {[
                      { label: 'Kills', value: result.stats.kills },
                      { label: 'Deaths', value: result.stats.deaths },
                      { label: 'K/D', value: result.stats.kd },
                      { label: 'Blocks', value: result.stats.blocks.toLocaleString() },
                      { label: 'Mobs', value: result.stats.mobs.toLocaleString() },
                      { label: 'Balance', value: result.stats.balance.toLocaleString() },
                    ].map((item) => (
                      <div
                        key={item.label}
                        className="rounded-lg bg-white/85 dark:bg-[#341E10]/70 border-2 border-[#341E10] px-3 py-2"
                      >
                        <p className="text-[10px] font-bold uppercase opacity-70">{item.label}</p>
                        <p className="font-silkscreen text-sm tabular-nums">{item.value}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="rounded-lg bg-white/60 dark:bg-[#341E10]/50 border-2 border-[#341E10]/30 p-3 text-xs font-semibold">
                  Stats are hidden by this player.
                </p>
              )}

              {result.warps.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 text-[#684022] dark:text-[#FFC83C]">
                    <MapPin className="w-3.5 h-3.5" />
                    Public Warps
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {result.warps.map((w, i) => (
                      <span
                        key={`${w.name}-${i}`}
                        className="px-2.5 py-1 rounded-lg bg-white/85 dark:bg-[#341E10] border-2 border-[#341E10] text-xs font-bold"
                      >
                        {w.name} <span className="font-mono opacity-70">({w.visits})</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {result.social.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {result.social.map((s, i) => (
                    <a
                      key={`${s.platform}-${i}`}
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#24386E] text-white text-xs font-bold hover:opacity-90"
                    >
                      {s.platform}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
