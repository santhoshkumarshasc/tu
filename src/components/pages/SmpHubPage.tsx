import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarPlus,
  Check,
  Compass,
  Copy,
  ExternalLink,
  MapPin,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Smartphone,
  Terminal,
} from 'lucide-react';
import {
  DEFAULT_SMP_COMMANDS,
  DEFAULT_SMP_CONFIG,
  type RecruitmentConfig,
  type SmpCommandItem,
  type SmpEventItem,
} from '../../types';

interface SmpHubPageProps {
  config: RecruitmentConfig;
  onNavigateLeaderboard: () => void;
  onNavigateRules: () => void;
}

interface LiveStatusResponse {
  ok: boolean;
  online?: boolean;
  host?: string;
  port?: number;
  edition?: 'java' | 'bedrock';
  playersOnline?: number;
  playersMax?: number;
  version?: string;
  software?: string;
  motd?: string;
  checkedAt?: string;
  error?: string;
}

type CommandCategory = 'All' | SmpCommandItem['category'];
type JoinTab = 'java' | 'bedrock' | 'pojav';

const COMMAND_CATEGORIES: CommandCategory[] = [
  'All',
  'Claims',
  'Economy',
  'Teams',
  'Warps',
  'Safety',
];

function formatIcsDate(iso: string): string {
  return iso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function downloadEventIcs(event: SmpEventItem, serverHost: string): void {
  const start = new Date(event.startIso);
  if (Number.isNaN(start.getTime())) return;
  const end = new Date(start.getTime() + event.durationHours * 3_600_000);
  const escapeIcs = (text: string) =>
    text.replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;').replace(/\n/g, '\\n');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Tamil Ulagam SMP//Events//EN',
    'BEGIN:VEVENT',
    `UID:${event.id}@tamilulagam.smp`,
    `DTSTAMP:${formatIcsDate(new Date().toISOString())}`,
    `DTSTART:${formatIcsDate(start.toISOString())}`,
    `DTEND:${formatIcsDate(end.toISOString())}`,
    `SUMMARY:${escapeIcs(`Tamil Ulagam SMP — ${event.title}`)}`,
    `DESCRIPTION:${escapeIcs(`${event.summary} Reward: ${event.reward}. Mode: ${event.mode}.`)}`,
    `LOCATION:${escapeIcs(serverHost)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([lines], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `tamil-ulagam-${event.id}.ics`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export const SmpHubPage: React.FC<SmpHubPageProps> = ({
  config,
  onNavigateLeaderboard,
  onNavigateRules,
}) => {
  const smp = { ...DEFAULT_SMP_CONFIG, ...(config.siteCustomization.smpConfig || {}) };
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Live Status Query state (real server check on demand)
  const [statusEdition, setStatusEdition] = useState<'java' | 'bedrock'>('java');
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusResult, setStatusResult] = useState<LiveStatusResponse | null>(null);

  // Command Reference filter & search
  const [cmdCategory, setCmdCategory] = useState<CommandCategory>('All');
  const [cmdSearch, setCmdSearch] = useState('');

  // Portal Coordinate Calculator
  const [portalDirection, setPortalDirection] = useState<'ow_to_nether' | 'nether_to_ow'>(
    'ow_to_nether'
  );
  const [coordX, setCoordX] = useState('0');
  const [coordY, setCoordY] = useState('72');
  const [coordZ, setCoordZ] = useState('0');

  // Claim Block Estimator
  const [playHours, setPlayHours] = useState(12);

  // Join Guide Tabs
  const [joinTab, setJoinTab] = useState<JoinTab>('java');

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  const handleCheckStatus = async (editionOverride?: 'java' | 'bedrock') => {
    const edition = editionOverride || statusEdition;
    setStatusEdition(edition);
    const targetHost =
      (smp.statusQueryHost || '').trim() ||
      (edition === 'bedrock' ? `${smp.bedrockIp}:${smp.bedrockPort}` : smp.javaIp);
    setStatusLoading(true);
    try {
      const resp = await fetch(
        `/api/smp/status?address=${encodeURIComponent(targetHost)}&edition=${edition}`
      );
      const data = (await resp.json()) as LiveStatusResponse;
      setStatusResult(data);
    } catch {
      setStatusResult({
        ok: false,
        error: 'Unable to reach the status endpoint right now. Please try again.',
      });
    } finally {
      setStatusLoading(false);
    }
  };

  const resolvedWarps = config.siteCustomization.smpWarps || [];
  const resolvedEvents = config.siteCustomization.smpEvents || [];

  const filteredCommands = useMemo(() => {
    const q = cmdSearch.trim().toLowerCase();
    return DEFAULT_SMP_COMMANDS.filter((item) => {
      if (cmdCategory !== 'All' && item.category !== cmdCategory) return false;
      if (!q) return true;
      return (
        item.command.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [cmdCategory, cmdSearch]);

  const convertedPortal = useMemo(() => {
    const x = Number(coordX);
    const y = Number(coordY);
    const z = Number(coordZ);
    const valid = Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);
    if (!valid) return null;
    if (portalDirection === 'ow_to_nether') {
      const nx = Math.round(x / 8);
      const ny = Math.min(120, Math.max(16, Math.round(y)));
      const nz = Math.round(z / 8);
      return { x: nx, y: ny, z: nz, label: 'Nether Portal Coords', target: 'Nether' };
    }
    const ox = Math.round(x * 8);
    const oy = Math.min(319, Math.max(-60, Math.round(y)));
    const oz = Math.round(z * 8);
    return { x: ox, y: oy, z: oz, label: 'Overworld Portal Coords', target: 'Overworld' };
  }, [coordX, coordY, coordZ, portalDirection]);

  const claimEstimate = useMemo(() => {
    const starter = 100;
    const accrued = Math.max(0, Math.round(playHours)) * 100;
    const totalBlocks = starter + accrued;
    const sideLength = Math.floor(Math.sqrt(totalBlocks));
    return { starter, accrued, totalBlocks, sideLength };
  }, [playHours]);

  const quickLinks = [
    { label: 'Live World Map', url: smp.worldMapUrl },
    { label: 'Vote for Rewards', url: smp.voteUrl },
    { label: 'Community Store', url: smp.storeUrl },
  ].filter((link) => Boolean(link.url && link.url.startsWith('http')));

  return (
    <div className="py-8 sm:py-12">
      <div className="site-container space-y-8 sm:space-y-10">
        {/* Editorial Deep Green Hero Banner */}
        <section className="bg-[#0B3B24] text-white rounded-3xl p-6 sm:p-10 shadow-[0_14px_34px_rgba(5,46,22,0.14)]">
          <div className="max-w-3xl">
            <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-green-300">
              {smp.seasonName} · {smp.version} · {smp.difficulty} Survival
            </p>
            <h1 className="font-poster text-balance mt-2 text-[clamp(2.25rem,4.8vw,4rem)] font-extrabold uppercase leading-none text-white">
              {config.channelName} SMP HUB
            </h1>
            <p className="mt-3 max-w-2xl text-sm sm:text-base leading-relaxed text-emerald-50/85">
              Connect from Java, Bedrock (MCPE), or PojavLauncher, explore server realms, search
              survival commands, calculate Nether portal links, and track weekly community events.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onNavigateLeaderboard}
                className="cursor-pointer inline-flex items-center gap-2 whitespace-nowrap bg-white rounded-full px-6 py-3 text-xs sm:text-sm font-extrabold uppercase tracking-wider text-[#0B3B24] hover:bg-green-50 transition-colors"
              >
                <span>View Leaderboard</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onNavigateRules}
                className="cursor-pointer inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-white/30 bg-white/10 px-5 py-3 text-xs sm:text-sm font-extrabold uppercase tracking-wider text-white transition hover:bg-white/20"
              >
                <ShieldCheck className="h-4 w-4 text-green-300" />
                <span>Read Server Rules</span>
              </button>
              {quickLinks.map((link) => (
                <a
                  key={link.label}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/25 bg-white/10 px-4 py-3 text-xs font-extrabold uppercase tracking-wider text-white transition hover:bg-white/20"
                >
                  <span>{link.label}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ))}
            </div>
          </div>
        </section>

        {/* Server Join & Real Status Lookup */}
        <section className="rounded-3xl border border-[#0B3B24]/10 bg-white p-5 sm:p-8 shadow-[0_12px_30px_rgba(5,46,22,0.08)]">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Java Join */}
            <div className="rounded-2xl bg-[#F0FDF4] p-5 lg:col-span-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-[0.1em] site-accent-text">
                  Java Edition (PC / Pojav)
                </span>
                <Server className="h-4 w-4 site-accent-text" />
              </div>
              <div className="mt-2 font-mono text-lg font-bold text-zinc-900 tabular-nums break-all">
                {smp.javaIp}
              </div>
              <div className="mt-1 text-xs text-zinc-600 tabular-nums">
                Port {smp.javaPort} · Version {smp.version}
              </div>
              <button
                type="button"
                onClick={() => handleCopy('java', `${smp.javaIp}`)}
                className="cursor-pointer rounded-full mt-4 inline-flex items-center gap-2 bg-[#0B3B24] px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider text-white hover:bg-[#14532D] transition-colors"
              >
                {copiedKey === 'java' ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Copied IP</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Java IP</span>
                  </>
                )}
              </button>
            </div>

            {/* Bedrock Join */}
            <div className="rounded-2xl bg-[#F0FDF4] p-5 lg:col-span-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-[0.1em] text-green-700">
                  Bedrock / MCPE (Mobile)
                </span>
                <Smartphone className="h-4 w-4 text-green-700" />
              </div>
              <div className="mt-2 font-mono text-lg font-bold text-[#052E16] tabular-nums break-all">
                {smp.bedrockIp}
              </div>
              <div className="mt-1 text-xs text-[#052E16]/70 tabular-nums">
                Port {smp.bedrockPort} · {smp.crossplayEnabled ? 'Crossplay Enabled' : 'Bedrock Only'}
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy('bedrock', smp.bedrockIp)}
                  className="cursor-pointer rounded-full inline-flex items-center gap-1.5 border border-[#0B3B24]/15 bg-white px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-[#052E16] hover:bg-[#DCFCE7] transition-colors"
                >
                  {copiedKey === 'bedrock' ? (
                    <Check className="h-3.5 w-3.5 text-green-700" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedKey === 'bedrock' ? 'Copied' : 'Copy IP'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy('port', smp.bedrockPort)}
                  className="cursor-pointer rounded-full inline-flex items-center gap-1.5 border border-[#0B3B24]/15 bg-white px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-[#052E16] hover:bg-[#DCFCE7] transition-colors tabular-nums"
                >
                  {copiedKey === 'port' ? (
                    <Check className="h-3.5 w-3.5 text-green-700" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedKey === 'port' ? 'Copied Port' : `Port ${smp.bedrockPort}`}</span>
                </button>
              </div>
            </div>

            {/* Real On-Demand Status Check */}
            <div className="flex flex-col justify-between rounded-2xl border border-[#0B3B24]/10 bg-white p-5 lg:col-span-4">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-[0.1em] text-green-700">
                  Live Server Check
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#052E16]/75">
                  Query <span className="font-mono font-bold text-[#052E16]">{smp.statusQueryHost || smp.javaIp}</span>{' '}
                  directly for live reachability and player count.
                </p>
                {statusResult && (
                  <div className="mt-3 rounded-xl bg-[#F0FDF4] p-3 text-xs">
                    {!statusResult.ok ? (
                      <p className="font-bold text-red-800">{statusResult.error}</p>
                    ) : statusResult.online ? (
                      <div className="space-y-1 text-[#052E16]">
                        <div className="font-extrabold text-green-800">
                          Online ·{' '}
                          <span className="tabular-nums">
                            {statusResult.playersOnline ?? 0}/{statusResult.playersMax ?? 0}
                          </span>{' '}
                          players
                        </div>
                        {statusResult.version && (
                          <div className="text-[#052E16]/75">Version: {statusResult.version}</div>
                        )}
                        {statusResult.motd && (
                          <div className="text-[#052E16]/75 line-clamp-2">{statusResult.motd}</div>
                        )}
                      </div>
                    ) : (
                      <div className="font-bold text-[#052E16]/75">
                        Server reported offline or unreachable for{' '}
                        <span className="font-mono">{statusResult.host}</span>.
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={statusLoading}
                  onClick={() => handleCheckStatus('java')}
                  className="cursor-pointer rounded-full inline-flex items-center gap-1.5 bg-[#0B3B24] px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-white hover:bg-[#14532D] disabled:opacity-60 transition-colors"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${statusLoading && statusEdition === 'java' ? 'animate-spin' : ''}`} />
                  <span>Check Java</span>
                </button>
                <button
                  type="button"
                  disabled={statusLoading}
                  onClick={() => handleCheckStatus('bedrock')}
                  className="cursor-pointer rounded-full inline-flex items-center gap-1.5 border border-[#0B3B24]/15 bg-[#F0FDF4] px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-[#052E16] hover:bg-[#DCFCE7] disabled:opacity-60 transition-colors"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${statusLoading && statusEdition === 'bedrock' ? 'animate-spin' : ''}`} />
                  <span>Check Bedrock</span>
                </button>
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#0B3B24]/10 pt-4 text-xs font-bold text-[#052E16]/70">
            <span>{smp.whitelistRequired ? 'Whitelist Required' : 'Open Entry'}</span>
            <span>·</span>
            <span>{smp.crossplayEnabled ? 'Java + Bedrock Crossplay' : 'Java Edition'}</span>
            <span>·</span>
            <span>{smp.voiceChatEnabled ? 'Simple Voice Chat Ready' : 'Text & Discord Voice'}</span>
            <span>·</span>
            <span className="tabular-nums">Market Coords: {smp.marketCoords}</span>
          </div>
        </section>

        {/* Featured Realms & Warps */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-green-700">
                Explore the World
              </p>
              <h2 className="font-poster mt-1 text-3xl sm:text-4xl font-extrabold uppercase text-[#052E16]">
                FEATURED REALMS &amp; WARPS
              </h2>
            </div>
            <p className="max-w-md text-sm text-[#052E16]/75">
              Configured directly from the Admin Panel under SMP Server settings.
            </p>
          </div>

          {resolvedWarps.length === 0 ? (
            <div className="rounded-3xl border border-[#0B3B24]/10 bg-white p-8 sm:p-10 text-center shadow-[0_12px_30px_rgba(5,46,22,0.08)] space-y-2.5">
              <MapPin className="w-8 h-8 mx-auto text-green-700" />
              <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase text-[#052E16]">
                NO REALMS PUBLISHED YET
              </h3>
              <p className="text-sm text-[#052E16]/70 max-w-lg mx-auto">
                Admins can add featured realms, coordinates, warp commands, and showcase images in
                the Admin Panel under SMP Server.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {resolvedWarps.map((warp) => (
                <article
                  key={warp.id}
                  className="rounded-2xl border border-[#0B3B24]/10 group flex flex-col overflow-hidden bg-white p-3 shadow-[0_12px_30px_rgba(5,46,22,0.08)] hover:-translate-y-0.5 transition-transform"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-[#DCFCE7] flex items-center justify-center">
                    {warp.imageUrl ? (
                      <img
                        src={warp.imageUrl}
                        alt={`${warp.name} — Tamil Ulagam SMP`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    ) : (
                      <MapPin className="w-9 h-9 text-green-700/60" />
                    )}
                    <button
                      type="button"
                      onClick={() => handleCopy(`warp-${warp.id}`, warp.command)}
                      className="cursor-pointer absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-amber-400 px-3 py-1 font-mono text-[11px] font-extrabold text-[#1F1604] shadow-sm hover:bg-amber-300 transition-colors"
                    >
                      {copiedKey === `warp-${warp.id}` ? (
                        <>
                          <Check className="h-3 w-3" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>{warp.command}</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="flex flex-1 flex-col px-2 pt-4 pb-2">
                    <div className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-green-700">
                      {warp.dimension}
                    </div>
                    <h3 className="font-poster mt-0.5 text-2xl font-extrabold uppercase text-[#052E16]">
                      {warp.name}
                    </h3>
                    <p className="mt-1.5 flex-1 text-xs sm:text-sm leading-relaxed text-[#052E16]/75">
                      {warp.summary}
                    </p>
                    {warp.coords && (
                      <div className="mt-4 flex items-center gap-1.5 border-t border-[#0B3B24]/10 pt-3 font-mono text-xs font-bold text-[#052E16] tabular-nums">
                        <MapPin className="h-3.5 w-3.5 text-green-700 shrink-0" />
                        <span>{warp.coords}</span>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Interactive Utility Tools: Portal Calculator & Claim Estimator */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Nether Portal Calculator */}
          <div className="rounded-3xl border border-[#0B3B24]/10 bg-white p-6 shadow-[0_12px_30px_rgba(5,46,22,0.08)] lg:col-span-7 sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-green-700">
                  Survival Utility
                </p>
                <h2 className="font-poster mt-1 text-3xl font-extrabold uppercase text-[#052E16]">
                  NETHER PORTAL CALCULATOR
                </h2>
                <p className="mt-1 text-sm text-[#052E16]/75">
                  Link base portals accurately using the 8:1 Overworld to Nether coordinate ratio.
                </p>
              </div>
              <Compass className="h-6 w-6 shrink-0 text-green-700" />
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPortalDirection('ow_to_nether')}
                className={`cursor-pointer rounded-full px-4 py-2 text-xs font-extrabold uppercase tracking-wider transition ${
                  portalDirection === 'ow_to_nether'
                    ? 'bg-[#0B3B24] text-white'
                    : 'bg-[#F0FDF4] text-[#052E16] hover:bg-[#DCFCE7]'
                }`}
              >
                Overworld → Nether
              </button>
              <button
                type="button"
                onClick={() => setPortalDirection('nether_to_ow')}
                className={`cursor-pointer rounded-full px-4 py-2 text-xs font-extrabold uppercase tracking-wider transition ${
                  portalDirection === 'nether_to_ow'
                    ? 'bg-[#0B3B24] text-white'
                    : 'bg-[#F0FDF4] text-[#052E16] hover:bg-[#DCFCE7]'
                }`}
              >
                Nether → Overworld
              </button>
            </div>

            <div className="mt-5 grid grid-cols-3 gap-3">
              <label className="block">
                <span className="text-xs font-extrabold uppercase tracking-wide text-[#052E16]/75">X</span>
                <input
                  type="number"
                  value={coordX}
                  onChange={(e) => setCoordX(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#0B3B24]/15 bg-[#F0FDF4] px-3 py-2.5 font-mono text-sm font-bold text-[#052E16] tabular-nums focus:outline-none focus:ring-2 focus:ring-green-600"
                />
              </label>
              <label className="block">
                <span className="text-xs font-extrabold uppercase tracking-wide text-[#052E16]/75">Y</span>
                <input
                  type="number"
                  value={coordY}
                  onChange={(e) => setCoordY(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#0B3B24]/15 bg-[#F0FDF4] px-3 py-2.5 font-mono text-sm font-bold text-[#052E16] tabular-nums focus:outline-none focus:ring-2 focus:ring-green-600"
                />
              </label>
              <label className="block">
                <span className="text-xs font-extrabold uppercase tracking-wide text-[#052E16]/75">Z</span>
                <input
                  type="number"
                  value={coordZ}
                  onChange={(e) => setCoordZ(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#0B3B24]/15 bg-[#F0FDF4] px-3 py-2.5 font-mono text-sm font-bold text-[#052E16] tabular-nums focus:outline-none focus:ring-2 focus:ring-green-600"
                />
              </label>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#DCFCE7] p-4">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wide text-green-800">
                  {convertedPortal ? convertedPortal.label : 'Enter valid numbers'}
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-[#052E16] tabular-nums">
                  {convertedPortal
                    ? `X: ${convertedPortal.x}  Y: ${convertedPortal.y}  Z: ${convertedPortal.z}`
                    : '—'}
                </div>
              </div>
              {convertedPortal && (
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      'portal-coords',
                      `${convertedPortal.x} ${convertedPortal.y} ${convertedPortal.z}`
                    )
                  }
                  className="cursor-pointer rounded-full inline-flex items-center gap-1.5 bg-[#0B3B24] px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider text-white hover:bg-[#14532D] transition-colors"
                >
                  {copiedKey === 'portal-coords' ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Coords</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Claim Blocks Estimator */}
          <div className="rounded-3xl flex flex-col justify-between border border-[#0B3B24]/10 bg-white p-6 shadow-[0_12px_30px_rgba(5,46,22,0.08)] lg:col-span-5 sm:p-7">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-green-700">
                Land Protection Planner
              </p>
              <h2 className="font-poster mt-1 text-3xl font-extrabold uppercase text-[#052E16]">
                CLAIM BLOCKS ESTIMATOR
              </h2>
              <p className="mt-1 text-sm text-[#052E16]/75">
                New players start with 100 blocks and earn ~100 extra claim blocks per active hour.
              </p>

              <div className="mt-6">
                <div className="flex items-center justify-between text-xs font-extrabold uppercase tracking-wide text-[#052E16]">
                  <span>Playtime Hours</span>
                  <span className="font-mono text-sm text-green-700 tabular-nums">
                    {playHours} hrs
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={200}
                  step={2}
                  value={playHours}
                  onChange={(e) => setPlayHours(Number(e.target.value))}
                  className="mt-3 w-full accent-green-700"
                />
                <div className="mt-1 flex justify-between text-[11px] font-mono text-[#052E16]/60 tabular-nums">
                  <span>0h</span>
                  <span>100h</span>
                  <span>200h</span>
                </div>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-3 rounded-2xl bg-[#DCFCE7] p-4">
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#052E16]/70">
                  Total Claim Area
                </div>
                <div className="mt-1 font-mono text-2xl font-bold text-[#052E16] tabular-nums">
                  {claimEstimate.totalBlocks.toLocaleString()}
                </div>
                <div className="text-xs text-[#052E16]/70">blocks protected</div>
              </div>
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#052E16]/70">
                  Square Footprint
                </div>
                <div className="mt-1 font-mono text-2xl font-bold text-green-800 tabular-nums">
                  {claimEstimate.sideLength} × {claimEstimate.sideLength}
                </div>
                <div className="text-xs text-[#052E16]/70">approx. base size</div>
              </div>
            </div>
          </div>
        </section>

        {/* Command Reference */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-green-700">
                In-Game Cheat Sheet
              </p>
              <h2 className="font-poster mt-1 text-3xl sm:text-4xl font-extrabold uppercase text-[#052E16]">
                SMP COMMAND REFERENCE
              </h2>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-green-700" />
              <input
                type="text"
                value={cmdSearch}
                onChange={(e) => setCmdSearch(e.target.value)}
                placeholder="Search commands..."
                className="w-full rounded-full border border-[#0B3B24]/15 bg-white py-2 pl-10 pr-4 text-sm font-medium text-[#052E16] placeholder:text-[#052E16]/50 focus:outline-none focus:ring-2 focus:ring-green-600 shadow-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {COMMAND_CATEGORIES.map((category) => (
              <button
                key={category}
                type="button"
                onClick={() => setCmdCategory(category)}
                className={`cursor-pointer rounded-full px-4 py-2 text-xs font-extrabold uppercase tracking-wider transition ${
                  cmdCategory === category
                    ? 'bg-[#0B3B24] text-white'
                    : 'bg-white border border-[#0B3B24]/15 text-[#052E16] hover:bg-[#DCFCE7]'
                }`}
              >
                {category}
              </button>
            ))}
          </div>

          <div className="rounded-3xl overflow-hidden border border-[#0B3B24]/10 bg-white shadow-[0_12px_30px_rgba(5,46,22,0.08)]">
            <div className="divide-y divide-[#0B3B24]/10">
              {filteredCommands.length === 0 ? (
                <div className="p-8 text-center text-sm font-bold text-[#052E16]/65">
                  No commands match your search. Try clearing the filter.
                </div>
              ) : (
                filteredCommands.map((item) => (
                  <div
                    key={item.command}
                    className="flex flex-col gap-3 px-5 py-4 transition hover:bg-[#F0FDF4] sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-1.5 font-mono text-sm font-bold text-green-700">
                          <Terminal className="h-3.5 w-3.5 shrink-0" />
                          <span>{item.command}</span>
                        </span>
                        <span className="text-[11px] font-bold uppercase tracking-wide text-[#052E16]/55">
                          {item.category}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-[#052E16]/85">{item.description}</p>
                      {item.example && (
                        <p className="mt-0.5 font-mono text-xs text-[#052E16]/55">
                          Example: {item.example}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(`cmd-${item.command}`, item.example || item.command)}
                      className="cursor-pointer rounded-full inline-flex shrink-0 items-center gap-1.5 self-start bg-[#F0FDF4] px-4 py-1.5 text-xs font-extrabold uppercase tracking-wider text-[#052E16] hover:bg-[#DCFCE7] transition-colors sm:self-center"
                    >
                      {copiedKey === `cmd-${item.command}` ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-green-700" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        {/* Weekly Events Schedule */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-green-700">
                Community Calendar
              </p>
              <h2 className="font-poster mt-1 text-3xl sm:text-4xl font-extrabold uppercase text-[#052E16]">
                WEEKLY SMP EVENTS
              </h2>
            </div>
            <p className="max-w-md text-sm text-[#052E16]/75">
              Configured directly from the Admin Panel under SMP Server settings.
            </p>
          </div>

          {resolvedEvents.length === 0 ? (
            <div className="rounded-3xl border border-[#0B3B24]/10 bg-white p-8 sm:p-10 text-center shadow-[0_12px_30px_rgba(5,46,22,0.08)] space-y-2.5">
              <CalendarPlus className="w-8 h-8 mx-auto text-green-700" />
              <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase text-[#052E16]">
                NO EVENTS SCHEDULED YET
              </h3>
              <p className="text-sm text-[#052E16]/70 max-w-lg mx-auto">
                Admins can add weekly SMP events, schedules, modes, rewards, and calendar invites
                in the Admin Panel under SMP Server.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              {resolvedEvents.map((event) => {
                const hasValidStart =
                  Boolean(event.startIso) && !Number.isNaN(Date.parse(event.startIso));
                return (
                  <div
                    key={event.id}
                    className="rounded-3xl flex flex-col justify-between border border-[#0B3B24]/10 bg-white p-6 shadow-[0_12px_30px_rgba(5,46,22,0.08)]"
                  >
                    <div>
                      <div className="text-xs font-extrabold uppercase tracking-wide text-green-700">
                        {event.schedule}
                      </div>
                      <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase text-[#052E16]">
                        {event.title}
                      </h3>
                      {event.summary && (
                        <p className="mt-2 text-xs sm:text-sm leading-relaxed text-[#052E16]/75">
                          {event.summary}
                        </p>
                      )}
                      {(event.mode || event.reward) && (
                        <div className="mt-4 space-y-1 border-t border-[#0B3B24]/10 pt-3 text-xs text-[#052E16]/75">
                          {event.mode && (
                            <div>
                              <span className="font-bold text-[#052E16]">Mode:</span> {event.mode}
                            </div>
                          )}
                          {event.reward && (
                            <div>
                              <span className="font-bold text-[#052E16]">Reward:</span>{' '}
                              {event.reward}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    {hasValidStart && (
                      <button
                        type="button"
                        onClick={() => downloadEventIcs(event, smp.javaIp)}
                        className="cursor-pointer rounded-full mt-5 inline-flex items-center justify-center gap-2 bg-[#0B3B24] px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-white hover:bg-[#14532D] transition-colors"
                      >
                        <CalendarPlus className="h-4 w-4" />
                        <span>Add to Calendar (.ics)</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* How to Join Guide */}
        <section className="rounded-3xl bg-[#14532D] p-6 text-white shadow-[0_18px_40px_rgba(5,46,22,0.18)] sm:p-9">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.12em] text-green-300">
                Crossplay Ready
              </p>
              <h2 className="font-poster mt-1 text-3xl sm:text-4xl font-extrabold uppercase text-white">
                HOW TO JOIN TAMIL ULAGAM
              </h2>
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                { id: 'java' as JoinTab, label: 'Java Edition' },
                { id: 'bedrock' as JoinTab, label: 'Bedrock / MCPE' },
                { id: 'pojav' as JoinTab, label: 'PojavLauncher' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setJoinTab(tab.id)}
                  className={`cursor-pointer rounded-full px-4 py-2 text-xs font-extrabold uppercase tracking-wider transition ${
                    joinTab === tab.id
                      ? 'bg-white text-[#0B3B24]'
                      : 'border border-white/30 bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-7 grid grid-cols-1 gap-4 md:grid-cols-3">
            {joinTab === 'java' && (
              <>
                <div className="rounded-2xl bg-white/10 p-5 text-white">
                  <div className="font-mono text-xs font-bold text-green-300">STEP 01</div>
                  <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase">Read Server Rules</h3>
                  <p className="mt-1.5 text-sm text-emerald-50/85">
                    Review Tamil Ulagam fair-play guidelines and land-claim etiquette before entering survival.
                  </p>
                </div>
                <div className="rounded-2xl bg-white/10 p-5 text-white">
                  <div className="font-mono text-xs font-bold text-green-300">STEP 02</div>
                  <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase">
                    Launch MC {smp.version}
                  </h3>
                  <p className="mt-1.5 text-sm text-emerald-50/85">
                    Open Multiplayer → Add Server, name it Tamil Ulagam, and paste{' '}
                    <span className="font-mono text-white font-bold">{smp.javaIp}</span>.
                  </p>
                </div>
                <div className="rounded-2xl bg-white/10 p-5 text-white">
                  <div className="font-mono text-xs font-bold text-green-300">STEP 03</div>
                  <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase">
                    Claim Starter Base
                  </h3>
                  <p className="mt-1.5 text-sm text-emerald-50/85">
                    Grab starter supplies at spawn and use a Golden Shovel to protect your land.
                  </p>
                </div>
              </>
            )}

            {joinTab === 'bedrock' && (
              <>
                <div className="rounded-2xl bg-white/10 p-5 text-white">
                  <div className="font-mono text-xs font-bold text-green-300">STEP 01</div>
                  <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase">
                    Sign In with Xbox
                  </h3>
                  <p className="mt-1.5 text-sm text-emerald-50/85">
                    Make sure Minecraft Bedrock (MCPE) is updated and signed in to your Xbox/Microsoft account.
                  </p>
                </div>
                <div className="rounded-2xl bg-white/10 p-5 text-white">
                  <div className="font-mono text-xs font-bold text-green-300">STEP 02</div>
                  <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase">
                    Add External Server
                  </h3>
                  <p className="mt-1.5 text-sm text-emerald-50/85">
                    Go to Play → Servers → Add Server. Use IP{' '}
                    <span className="font-mono text-white font-bold">{smp.bedrockIp}</span> and Port{' '}
                    <span className="font-mono text-white font-bold tabular-nums">{smp.bedrockPort}</span>.
                  </p>
                </div>
                <div className="rounded-2xl bg-white/10 p-5 text-white">
                  <div className="font-mono text-xs font-bold text-green-300">STEP 03</div>
                  <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase">Play Crossplay</h3>
                  <p className="mt-1.5 text-sm text-emerald-50/85">
                    You enter the exact same world, economy, and clan system as PC Java players.
                  </p>
                </div>
              </>
            )}

            {joinTab === 'pojav' && (
              <>
                <div className="rounded-2xl bg-white/10 p-5 text-white">
                  <div className="font-mono text-xs font-bold text-green-300">STEP 01</div>
                  <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase">
                    Set Performance Profile
                  </h3>
                  <p className="mt-1.5 text-sm text-emerald-50/85">
                    Select Java {smp.version} with Fabric/Sodium installed and allocate 2–3 GB RAM
                    for steady mobile FPS.
                  </p>
                </div>
                <div className="rounded-2xl bg-white/10 p-5 text-white">
                  <div className="font-mono text-xs font-bold text-green-300">STEP 02</div>
                  <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase">
                    Enter Java Address
                  </h3>
                  <p className="mt-1.5 text-sm text-emerald-50/85">
                    Connect using <span className="font-mono text-white font-bold">{smp.javaIp}</span>{' '}
                    on default port{' '}
                    <span className="font-mono text-white font-bold tabular-nums">{smp.javaPort}</span>.
                  </p>
                </div>
                <div className="rounded-2xl bg-white/10 p-5 text-white">
                  <div className="font-mono text-xs font-bold text-green-300">STEP 03</div>
                  <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase">
                    Keep Chunks Moderate
                  </h3>
                  <p className="mt-1.5 text-sm text-emerald-50/85">
                    6–8 chunks keeps spawn and community farms smooth on Android devices.
                  </p>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
