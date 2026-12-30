import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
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
  Users,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  DEFAULT_SMP_COMMANDS,
  DEFAULT_SMP_CONFIG,
  type RecruitmentConfig,
  type SmpCommandItem,
  type SmpEventItem,
} from '../../types';
import { BrandLogo } from '../BrandLogo';
import { AnimatedLeaderboardValue } from '../AnimatedLeaderboardValue';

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
type JoinTab = 'java' | 'bedrock';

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

  const fetchStatus = useCallback(
    async (
      edition: 'java' | 'bedrock',
      options: { showSpinner?: boolean; signal?: AbortSignal } = {}
    ) => {
      const { showSpinner = true, signal } = options;
      const targetHost =
        (smp.statusQueryHost || '').trim() ||
        (edition === 'bedrock'
          ? [smp.bedrockIp, smp.bedrockPort].filter(Boolean).join(':')
          : smp.javaIp);
      if (!targetHost) return;
      if (showSpinner) {
        setStatusLoading(true);
      }
      try {
        const resp = await fetch(
          `/api/smp/status?address=${encodeURIComponent(targetHost)}&edition=${edition}`,
          { signal }
        );
        const data = (await resp.json()) as LiveStatusResponse;
        if (!signal?.aborted) {
          setStatusResult(data);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError' || signal?.aborted) {
          return;
        }
        setStatusResult({
          ok: false,
          error: 'Unable to reach the status endpoint right now. Please try again.',
        });
      } finally {
        if (showSpinner && !signal?.aborted) {
          setStatusLoading(false);
        }
      }
    },
    [smp.bedrockIp, smp.bedrockPort, smp.javaIp, smp.statusQueryHost]
  );

  const handleCheckStatus = (editionOverride?: 'java' | 'bedrock') => {
    const edition = editionOverride || statusEdition;
    setStatusEdition(edition);
    void fetchStatus(edition, { showSpinner: true });
  };

  useEffect(() => {
    const controller = new AbortController();
    void fetchStatus(statusEdition, { showSpinner: true, signal: controller.signal });

    const poll = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void fetchStatus(statusEdition, { showSpinner: false, signal: controller.signal });
    };

    const intervalId = window.setInterval(poll, 5000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchStatus(statusEdition, { showSpinner: false, signal: controller.signal });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      controller.abort();
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [fetchStatus, statusEdition]);

  const resolvedWarps = config.siteCustomization.smpWarps || [];
  const resolvedEvents = config.siteCustomization.smpEvents || [];
  const resolvedCommands = useMemo(
    () =>
      Array.isArray(config.siteCustomization.smpCommands)
        ? config.siteCustomization.smpCommands
        : DEFAULT_SMP_COMMANDS,
    [config.siteCustomization.smpCommands]
  );

  const filteredCommands = useMemo(() => {
    const q = cmdSearch.trim().toLowerCase();
    return resolvedCommands.filter((item) => {
      if (cmdCategory !== 'All' && item.category !== cmdCategory) return false;
      if (!q) return true;
      return (
        item.command.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [cmdCategory, cmdSearch, resolvedCommands]);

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
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
          className="relative overflow-hidden site-header-bg text-white rounded-3xl p-6 sm:p-10 shadow-[0_14px_34px_rgba(0,0,0,0.14)] flex flex-col md:flex-row md:items-center justify-between gap-8"
        >
          <div
            aria-hidden="true"
            className="hero-glow-breathe pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-emerald-400/20 blur-3xl"
          />
          <div className="relative z-10 max-w-3xl">
            <p className="text-xs font-extrabold uppercase tracking-[0.16em] site-on-dark-accent">
              {smp.seasonName} · {smp.version} · {smp.difficulty} Survival
            </p>
            <h1 className="font-poster text-balance mt-2 text-[clamp(2.25rem,4.8vw,4rem)] font-extrabold uppercase leading-none text-white">
              {config.channelName} SMP HUB
            </h1>
            <p className="mt-3 max-w-2xl text-sm sm:text-base leading-relaxed site-on-dark-text">
              Connect from Java or Bedrock (MCPE), explore server realms, search
              survival commands, calculate Nether portal links, and track weekly community events.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <motion.button
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={onNavigateLeaderboard}
                className="admin-sheen cursor-pointer inline-flex items-center gap-2 whitespace-nowrap bg-white rounded-full px-6 py-3 text-xs sm:text-sm font-extrabold uppercase tracking-wider site-ink-text hover:site-surface-bg transition-colors"
              >
                <span>View Leaderboard</span>
                <ArrowRight className="h-4 w-4" />
              </motion.button>
              <motion.button
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={onNavigateRules}
                className="cursor-pointer inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-white/30 bg-white/10 px-5 py-3 text-xs sm:text-sm font-extrabold uppercase tracking-wider text-white transition hover:bg-white/20"
              >
                <ShieldCheck className="h-4 w-4 site-on-dark-accent" />
                <span>Read Server Rules</span>
              </motion.button>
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

          <div className="relative z-10 shrink-0 self-center md:self-auto">
            <BrandLogo
              logoUrl={config.siteCustomization.logoUrl}
              alt={`${config.channelName} logo`}
              floating
              className="w-28 h-28 sm:w-36 sm:h-36 object-contain drop-shadow-[0_16px_30px_rgba(0,0,0,0.45)]"
            />
          </div>
        </motion.section>

        {/* Live Status Banner (Separate top card above IP section) */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
        >
          <div className="site-banner-bg text-white rounded-3xl p-5 sm:p-8 lg:p-10 shadow-[0_18px_40px_rgba(0,0,0,0.18)] grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-center">
            <div className="lg:col-span-5">
              <div className="aspect-[16/10] w-full rounded-2xl overflow-hidden site-header-bg shadow-inner flex flex-col items-center justify-center gap-2.5 p-6 text-center">
                <div className="relative inline-flex items-center justify-center">
                  <Activity className="w-12 h-12 site-on-dark-accent" />
                  <span
                    className={`absolute -top-0.5 -right-1 w-3 h-3 rounded-full ring-2 ring-black/25 ${
                      statusResult?.online ? 'bg-green-400 animate-pulse' : 'bg-zinc-400'
                    }`}
                    aria-hidden="true"
                  />
                </div>
                <p className="font-poster text-2xl sm:text-3xl font-extrabold uppercase tracking-wide text-white leading-none">
                  {!statusResult
                    ? 'CHECKING...'
                    : statusResult.online
                    ? `${config.channelName} ONLINE`
                    : `${config.channelName} OFFLINE`}
                </p>
                <p className="text-xs font-medium site-on-dark-muted tabular-nums inline-flex items-center justify-center flex-wrap gap-1">
                  {statusResult?.online ? (
                    <>
                      <AnimatedLeaderboardValue
                        value={statusResult.playersOnline ?? 0}
                        formatter={(v) => String(Math.round(v))}
                        tone="light"
                        showDelta={false}
                      />
                      <span>/</span>
                      <AnimatedLeaderboardValue
                        value={statusResult.playersMax ?? 0}
                        formatter={(v) => String(Math.round(v))}
                        tone="light"
                        showDelta={false}
                      />
                      <span>Online · {statusEdition.toUpperCase()}</span>
                    </>
                  ) : (
                    `${statusEdition.toUpperCase()} · ${smp.version}`
                  )}
                </p>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <h2 className="font-poster text-4xl sm:text-5xl font-extrabold uppercase leading-none text-white">
                  LIVE STATUS
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={statusLoading}
                    onClick={() => handleCheckStatus('java')}
                    className={`cursor-pointer rounded-full inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold uppercase tracking-wider transition-all disabled:opacity-60 ${
                      statusEdition === 'java'
                        ? 'bg-white site-ink-text shadow-sm'
                        : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        statusLoading && statusEdition === 'java' ? 'animate-spin' : ''
                      }`}
                    />
                    <span>Java</span>
                  </button>
                  <button
                    type="button"
                    disabled={statusLoading}
                    onClick={() => handleCheckStatus('bedrock')}
                    className={`cursor-pointer rounded-full inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold uppercase tracking-wider transition-all disabled:opacity-60 ${
                      statusEdition === 'bedrock'
                        ? 'bg-white site-ink-text shadow-sm'
                        : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        statusLoading && statusEdition === 'bedrock' ? 'animate-spin' : ''
                      }`}
                    />
                    <span>Bedrock</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-1 max-w-md">
                <div className="text-center space-y-1.5">
                  <Users className="w-7 h-7 mx-auto site-on-dark-accent" />
                  <p className="text-xs sm:text-sm font-extrabold uppercase text-white tabular-nums leading-tight flex items-center justify-center gap-0.5">
                    <AnimatedLeaderboardValue
                      value={statusResult?.online ? (statusResult.playersOnline ?? 0) : 0}
                      formatter={(v) => String(Math.round(v))}
                      tone="light"
                      showDelta={false}
                    />
                    <span>/</span>
                    <AnimatedLeaderboardValue
                      value={statusResult?.online ? (statusResult.playersMax ?? 0) : 0}
                      formatter={(v) => String(Math.round(v))}
                      tone="light"
                      showDelta={false}
                    />
                  </p>
                  <p className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider site-on-dark-muted leading-tight">
                    PLAYERS
                  </p>
                </div>

                <div className="text-center space-y-1.5">
                  {statusEdition === 'bedrock' ? (
                    <Smartphone className="w-7 h-7 mx-auto site-on-dark-accent" />
                  ) : (
                    <Server className="w-7 h-7 mx-auto site-on-dark-accent" />
                  )}
                  <p className="text-xs sm:text-sm font-extrabold uppercase text-white leading-tight">
                    {statusEdition.toUpperCase()}
                  </p>
                  <p className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider site-on-dark-muted leading-tight">
                    EDITION
                  </p>
                </div>

                <div className="text-center space-y-1.5">
                  <ShieldCheck className="w-7 h-7 mx-auto site-on-dark-accent" />
                  <p className="text-xs sm:text-sm font-extrabold uppercase text-white truncate px-1 leading-tight">
                    {statusResult?.version || smp.version}
                  </p>
                  <p className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider site-on-dark-muted leading-tight">
                    VERSION
                  </p>
                </div>
              </div>
            </div>
          </div>
        </motion.section>

        {/* Server Join IP Cards */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          className="rounded-3xl border site-ink-soft-border bg-white p-5 sm:p-8 shadow-[0_12px_30px_rgba(0,0,0,0.08)]"
        >
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {/* Java Join */}
            <div className="rounded-2xl site-page-bg p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-[0.1em] site-accent-text">
                  Java Edition (PC)
                </span>
                <Server className="h-4 w-4 site-accent-text" />
              </div>
              <div className="mt-2 font-mono text-lg font-bold site-ink-text tabular-nums break-all">
                {smp.javaIp}
              </div>
              <div className="mt-1 text-xs site-ink-muted tabular-nums">
                Port {smp.javaPort} · Version {smp.version}
              </div>
              <button
                type="button"
                onClick={() => handleCopy('java', `${smp.javaIp}`)}
                className="cursor-pointer rounded-full mt-4 inline-flex items-center gap-2 site-header-bg px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider text-white hover:opacity-90 transition-opacity"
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
            <div className="rounded-2xl site-page-bg p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-[0.1em] site-accent-text">
                  Bedrock / MCPE (Mobile)
                </span>
                <Smartphone className="h-4 w-4 site-accent-text" />
              </div>
              <div className="mt-2 font-mono text-lg font-bold site-ink-text tabular-nums break-all">
                {smp.bedrockIp}
              </div>
              <div className="mt-1 text-xs site-ink-muted tabular-nums">
                Port {smp.bedrockPort} · {smp.crossplayEnabled ? 'Crossplay Enabled' : 'Bedrock Only'}
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy('bedrock', smp.bedrockIp)}
                  className="cursor-pointer rounded-full inline-flex items-center gap-1.5 border site-ink-soft-border bg-white px-4 py-2 text-xs font-extrabold uppercase tracking-wider site-ink-text hover:site-surface-bg transition-colors"
                >
                  {copiedKey === 'bedrock' ? (
                    <Check className="h-3.5 w-3.5 site-accent-text" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedKey === 'bedrock' ? 'Copied' : 'Copy IP'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy('port', smp.bedrockPort)}
                  className="cursor-pointer rounded-full inline-flex items-center gap-1.5 border site-ink-soft-border bg-white px-4 py-2 text-xs font-extrabold uppercase tracking-wider site-ink-text hover:site-surface-bg transition-colors tabular-nums"
                >
                  {copiedKey === 'port' ? (
                    <Check className="h-3.5 w-3.5 site-accent-text" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedKey === 'port' ? 'Copied Port' : `Port ${smp.bedrockPort}`}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t site-ink-soft-border pt-4 text-xs font-bold site-ink-muted">
            <span>{smp.whitelistRequired ? 'Whitelist Required' : 'Open Entry'}</span>
            <span>·</span>
            <span>{smp.crossplayEnabled ? 'Java + Bedrock Crossplay' : 'Java Edition'}</span>
            <span>·</span>
            <span>{smp.voiceChatEnabled ? 'Simple Voice Chat Ready' : 'Text & Discord Voice'}</span>
            <span>·</span>
            <span className="tabular-nums">Market Coords: {smp.marketCoords}</span>
          </div>
        </motion.section>

        {/* Featured Realms & Warps */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.12em] site-accent-text">
                Explore the World
              </p>
              <h2 className="font-poster mt-1 text-3xl sm:text-4xl font-extrabold uppercase site-ink-text">
                FEATURED REALMS &amp; WARPS
              </h2>
            </div>
            <p className="max-w-md text-sm site-ink-muted">
              Configured directly from the Admin Panel under SMP Server settings.
            </p>
          </div>

          {resolvedWarps.length === 0 ? (
            <div className="rounded-3xl border site-ink-soft-border bg-white p-8 sm:p-10 text-center shadow-[0_12px_30px_rgba(0,0,0,0.08)] space-y-2.5">
              <MapPin className="w-8 h-8 mx-auto site-accent-text" />
              <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase site-ink-text">
                NO REALMS PUBLISHED YET
              </h3>
              <p className="text-sm site-ink-muted max-w-lg mx-auto">
                Admins can add featured realms, coordinates, warp commands, and showcase images in
                the Admin Panel under SMP Server.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {resolvedWarps.map((warp, idx) => (
                <motion.article
                  key={warp.id}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.12 }}
                  transition={{ duration: 0.38, delay: (idx % 3) * 0.07, ease: 'easeOut' }}
                  whileHover={{ y: -4 }}
                  className="rounded-2xl border site-ink-soft-border group flex flex-col overflow-hidden bg-white p-3 shadow-[0_12px_30px_rgba(0,0,0,0.08)]"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl site-surface-bg flex items-center justify-center">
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
                      <MapPin className="w-9 h-9 site-accent-text" />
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
                    <div className="text-[11px] font-extrabold uppercase tracking-[0.08em] site-accent-text">
                      {warp.dimension}
                    </div>
                    <h3 className="font-poster mt-0.5 text-2xl font-extrabold uppercase site-ink-text">
                      {warp.name}
                    </h3>
                    <p className="mt-1.5 flex-1 text-xs sm:text-sm leading-relaxed site-ink-muted">
                      {warp.summary}
                    </p>
                    {warp.coords && (
                      <div className="mt-4 flex items-center gap-1.5 border-t site-ink-soft-border pt-3 font-mono text-xs font-bold site-ink-text tabular-nums">
                        <MapPin className="h-3.5 w-3.5 site-accent-text shrink-0" />
                        <span>{warp.coords}</span>
                      </div>
                    )}
                  </div>
                </motion.article>
              ))}
            </div>
          )}
        </section>

        {/* Interactive Utility Tools: Portal Calculator & Claim Estimator */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Nether Portal Calculator */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.4, ease: 'easeOut' }}
            className="rounded-3xl border site-ink-soft-border bg-white p-6 shadow-[0_12px_30px_rgba(0,0,0,0.08)] lg:col-span-7 sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.12em] site-accent-text">
                  Survival Utility
                </p>
                <h2 className="font-poster mt-1 text-3xl font-extrabold uppercase site-ink-text">
                  NETHER PORTAL CALCULATOR
                </h2>
                <p className="mt-1 text-sm site-ink-muted">
                  Link base portals accurately using the 8:1 Overworld to Nether coordinate ratio.
                </p>
              </div>
              <Compass className="h-6 w-6 shrink-0 site-accent-text" />
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setPortalDirection('ow_to_nether')}
                className={`cursor-pointer rounded-full px-4 py-2 text-xs font-extrabold uppercase tracking-wider transition ${
                  portalDirection === 'ow_to_nether'
                    ? 'site-header-bg text-white'
                    : 'site-page-bg site-ink-text hover:opacity-85'
                }`}
              >
                Overworld → Nether
              </button>
              <button
                type="button"
                onClick={() => setPortalDirection('nether_to_ow')}
                className={`cursor-pointer rounded-full px-4 py-2 text-xs font-extrabold uppercase tracking-wider transition ${
                  portalDirection === 'nether_to_ow'
                    ? 'site-header-bg text-white'
                    : 'site-page-bg site-ink-text hover:opacity-85'
                }`}
              >
                Nether → Overworld
              </button>
            </div>

            <div className="mt-5 grid grid-cols-3 gap-3">
              <label className="block">
                <span className="text-xs font-extrabold uppercase tracking-wide site-ink-muted">X</span>
                <input
                  type="number"
                  value={coordX}
                  onChange={(e) => setCoordX(e.target.value)}
                  className="mt-1 w-full rounded-xl border site-ink-soft-border site-page-bg px-3 py-2.5 font-mono text-sm font-bold site-ink-text tabular-nums focus:outline-none focus:ring-2 focus:ring-[var(--brand-accent)]"
                />
              </label>
              <label className="block">
                <span className="text-xs font-extrabold uppercase tracking-wide site-ink-muted">Y</span>
                <input
                  type="number"
                  value={coordY}
                  onChange={(e) => setCoordY(e.target.value)}
                  className="mt-1 w-full rounded-xl border site-ink-soft-border site-page-bg px-3 py-2.5 font-mono text-sm font-bold site-ink-text tabular-nums focus:outline-none focus:ring-2 focus:ring-[var(--brand-accent)]"
                />
              </label>
              <label className="block">
                <span className="text-xs font-extrabold uppercase tracking-wide site-ink-muted">Z</span>
                <input
                  type="number"
                  value={coordZ}
                  onChange={(e) => setCoordZ(e.target.value)}
                  className="mt-1 w-full rounded-xl border site-ink-soft-border site-page-bg px-3 py-2.5 font-mono text-sm font-bold site-ink-text tabular-nums focus:outline-none focus:ring-2 focus:ring-[var(--brand-accent)]"
                />
              </label>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl site-surface-bg p-4">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wide site-accent-text">
                  {convertedPortal ? convertedPortal.label : 'Enter valid numbers'}
                </div>
                <div className="mt-1 font-mono text-xl font-bold site-ink-text tabular-nums">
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
                  className="cursor-pointer rounded-full inline-flex items-center gap-1.5 site-header-bg px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider text-white hover:opacity-90 transition-opacity"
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
          </motion.div>

          {/* Claim Blocks Estimator */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.4, delay: 0.08, ease: 'easeOut' }}
            className="rounded-3xl flex flex-col justify-between border site-ink-soft-border bg-white p-6 shadow-[0_12px_30px_rgba(0,0,0,0.08)] lg:col-span-5 sm:p-7"
          >
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.12em] site-accent-text">
                Land Protection Planner
              </p>
              <h2 className="font-poster mt-1 text-3xl font-extrabold uppercase site-ink-text">
                CLAIM BLOCKS ESTIMATOR
              </h2>
              <p className="mt-1 text-sm site-ink-muted">
                New players start with 100 blocks and earn ~100 extra claim blocks per active hour.
              </p>

              <div className="mt-6">
                <div className="flex items-center justify-between text-xs font-extrabold uppercase tracking-wide site-ink-text">
                  <span>Playtime Hours</span>
                  <span className="font-mono text-sm site-accent-text tabular-nums">
                    <AnimatedLeaderboardValue
                      value={playHours}
                      formatter={(v) => `${Math.round(v)} hrs`}
                      tone="dark"
                      showDelta={false}
                    />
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
                <div className="mt-1 flex justify-between text-[11px] font-mono site-ink-muted tabular-nums">
                  <span>0h</span>
                  <span>100h</span>
                  <span>200h</span>
                </div>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-3 rounded-2xl site-surface-bg p-4">
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wide site-ink-muted">
                  Total Claim Area
                </div>
                <div className="mt-1 font-mono text-2xl font-bold site-ink-text tabular-nums">
                  <AnimatedLeaderboardValue
                    value={claimEstimate.totalBlocks}
                    formatter={(v) => Math.round(v).toLocaleString()}
                    tone="dark"
                    showDelta={false}
                  />
                </div>
                <div className="text-xs site-ink-muted">blocks protected</div>
              </div>
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wide site-ink-muted">
                  Square Footprint
                </div>
                <div className="mt-1 font-mono text-2xl font-bold site-accent-text tabular-nums inline-flex items-center gap-1">
                  <AnimatedLeaderboardValue
                    value={claimEstimate.sideLength}
                    formatter={(v) => String(Math.round(v))}
                    tone="dark"
                    showDelta={false}
                  />
                  <span>×</span>
                  <AnimatedLeaderboardValue
                    value={claimEstimate.sideLength}
                    formatter={(v) => String(Math.round(v))}
                    tone="dark"
                    showDelta={false}
                  />
                </div>
                <div className="text-xs site-ink-muted">approx. base size</div>
              </div>
            </div>
          </motion.div>
        </section>

        {/* Command Reference */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.12em] site-accent-text">
                In-Game Cheat Sheet
              </p>
              <h2 className="font-poster mt-1 text-3xl sm:text-4xl font-extrabold uppercase site-ink-text">
                SMP COMMAND REFERENCE
              </h2>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 site-accent-text" />
              <input
                type="text"
                value={cmdSearch}
                onChange={(e) => setCmdSearch(e.target.value)}
                placeholder="Search commands..."
                className="w-full rounded-full border site-ink-soft-border bg-white py-2 pl-10 pr-4 text-sm font-medium site-ink-text placeholder:text-[color-mix(in_srgb,var(--ink-color)_50%,transparent)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-accent)] shadow-sm"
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
                    ? 'site-header-bg text-white'
                    : 'bg-white border site-ink-soft-border site-ink-text hover:opacity-85'
                }`}
              >
                {category}
              </button>
            ))}
          </div>

          <div className="rounded-3xl overflow-hidden border site-ink-soft-border bg-white shadow-[0_12px_30px_rgba(0,0,0,0.08)]">
            <div className="divide-y divide-[color-mix(in_srgb,var(--ink-color)_12%,transparent)]">
              {filteredCommands.length === 0 ? (
                <div className="p-8 text-center text-sm font-bold site-ink-muted">
                  No commands match your search. Try clearing the filter.
                </div>
              ) : (
                filteredCommands.map((item) => (
                  <div
                    key={item.command}
                    className="flex flex-col gap-3 px-5 py-4 transition hover:site-page-bg sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-1.5 font-mono text-sm font-bold site-accent-text">
                          <Terminal className="h-3.5 w-3.5 shrink-0" />
                          <span>{item.command}</span>
                        </span>
                        <span className="text-[11px] font-bold uppercase tracking-wide site-ink-muted">
                          {item.category}
                        </span>
                      </div>
                      <p className="mt-1 text-sm site-ink-muted">{item.description}</p>
                      {item.example && (
                        <p className="mt-0.5 font-mono text-xs site-ink-muted">
                          Example: {item.example}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy(`cmd-${item.command}`, item.example || item.command)}
                      className="cursor-pointer rounded-full inline-flex shrink-0 items-center gap-1.5 self-start site-page-bg px-4 py-1.5 text-xs font-extrabold uppercase tracking-wider site-ink-text hover:site-surface-bg transition-colors sm:self-center"
                    >
                      {copiedKey === `cmd-${item.command}` ? (
                        <>
                          <Check className="h-3.5 w-3.5 site-accent-text" />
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
              <p className="text-xs font-bold uppercase tracking-[0.12em] site-accent-text">
                Community Calendar
              </p>
              <h2 className="font-poster mt-1 text-3xl sm:text-4xl font-extrabold uppercase site-ink-text">
                WEEKLY SMP EVENTS
              </h2>
            </div>
            <p className="max-w-md text-sm site-ink-muted">
              Configured directly from the Admin Panel under SMP Server settings.
            </p>
          </div>

          {resolvedEvents.length === 0 ? (
            <div className="rounded-3xl border site-ink-soft-border bg-white p-8 sm:p-10 text-center shadow-[0_12px_30px_rgba(0,0,0,0.08)] space-y-2.5">
              <CalendarPlus className="w-8 h-8 mx-auto site-accent-text" />
              <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase site-ink-text">
                NO EVENTS SCHEDULED YET
              </h3>
              <p className="text-sm site-ink-muted max-w-lg mx-auto">
                Admins can add weekly SMP events, schedules, modes, rewards, and calendar invites
                in the Admin Panel under SMP Server.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
              {resolvedEvents.map((event, idx) => {
                const hasValidStart =
                  Boolean(event.startIso) && !Number.isNaN(Date.parse(event.startIso));
                return (
                  <motion.div
                    key={event.id}
                    initial={{ opacity: 0, y: 18 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.12 }}
                    transition={{ duration: 0.36, delay: (idx % 3) * 0.06, ease: 'easeOut' }}
                    whileHover={{ y: -3 }}
                    className="rounded-3xl flex flex-col justify-between border site-ink-soft-border bg-white p-6 shadow-[0_12px_30px_rgba(0,0,0,0.08)]"
                  >
                    <div>
                      <div className="text-xs font-extrabold uppercase tracking-wide site-accent-text">
                        {event.schedule}
                      </div>
                      <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase site-ink-text">
                        {event.title}
                      </h3>
                      {event.summary && (
                        <p className="mt-2 text-xs sm:text-sm leading-relaxed site-ink-muted">
                          {event.summary}
                        </p>
                      )}
                      {(event.mode || event.reward) && (
                        <div className="mt-4 space-y-1 border-t site-ink-soft-border pt-3 text-xs site-ink-muted">
                          {event.mode && (
                            <div>
                              <span className="font-bold site-ink-text">Mode:</span> {event.mode}
                            </div>
                          )}
                          {event.reward && (
                            <div>
                              <span className="font-bold site-ink-text">Reward:</span>{' '}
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
                        className="cursor-pointer rounded-full mt-5 inline-flex items-center justify-center gap-2 site-header-bg px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-white hover:opacity-90 transition-opacity"
                      >
                        <CalendarPlus className="h-4 w-4" />
                        <span>Add to Calendar (.ics)</span>
                      </button>
                    )}
                  </motion.div>
                );
              })}
            </div>
          )}
        </section>

        {/* How to Join Guide */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          className="rounded-3xl site-banner-bg p-6 text-white shadow-[0_18px_40px_rgba(0,0,0,0.18)] sm:p-9"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.12em] site-on-dark-accent">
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
              ].map((tab) => (
                <motion.button
                  key={tab.id}
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={() => setJoinTab(tab.id)}
                  className={`cursor-pointer rounded-full px-4 py-2 text-xs font-extrabold uppercase tracking-wider transition ${
                    joinTab === tab.id
                      ? 'bg-white site-ink-text'
                      : 'border border-white/30 bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  {tab.label}
                </motion.button>
              ))}
            </div>
          </div>

          <motion.div
            key={joinTab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="mt-7 grid grid-cols-1 gap-4 md:grid-cols-3"
          >
            {joinTab === 'java' && (
              <>
                <div className="rounded-2xl bg-white/10 p-5 text-white">
                  <div className="font-mono text-xs font-bold site-on-dark-accent">STEP 01</div>
                  <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase">Read Server Rules</h3>
                  <p className="mt-1.5 text-sm site-on-dark-text">
                    Review Tamil Ulagam fair-play guidelines and land-claim etiquette before entering survival.
                  </p>
                </div>
                <div className="rounded-2xl bg-white/10 p-5 text-white">
                  <div className="font-mono text-xs font-bold site-on-dark-accent">STEP 02</div>
                  <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase">
                    Launch MC {smp.version}
                  </h3>
                  <p className="mt-1.5 text-sm site-on-dark-text">
                    Open Multiplayer → Add Server, name it Tamil Ulagam, and paste{' '}
                    <span className="font-mono text-white font-bold">{smp.javaIp}</span>.
                  </p>
                </div>
                <div className="rounded-2xl bg-white/10 p-5 text-white">
                  <div className="font-mono text-xs font-bold site-on-dark-accent">STEP 03</div>
                  <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase">
                    Claim Starter Base
                  </h3>
                  <p className="mt-1.5 text-sm site-on-dark-text">
                    Grab starter supplies at spawn and use a Golden Shovel to protect your land.
                  </p>
                </div>
              </>
            )}

            {joinTab === 'bedrock' && (
              <>
                <div className="rounded-2xl bg-white/10 p-5 text-white">
                  <div className="font-mono text-xs font-bold site-on-dark-accent">STEP 01</div>
                  <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase">
                    Sign In with Xbox
                  </h3>
                  <p className="mt-1.5 text-sm site-on-dark-text">
                    Make sure Minecraft Bedrock (MCPE) is updated and signed in to your Xbox/Microsoft account.
                  </p>
                </div>
                <div className="rounded-2xl bg-white/10 p-5 text-white">
                  <div className="font-mono text-xs font-bold site-on-dark-accent">STEP 02</div>
                  <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase">
                    Add External Server
                  </h3>
                  <p className="mt-1.5 text-sm site-on-dark-text">
                    Go to Play → Servers → Add Server. Use IP{' '}
                    <span className="font-mono text-white font-bold">{smp.bedrockIp}</span> and Port{' '}
                    <span className="font-mono text-white font-bold tabular-nums">{smp.bedrockPort}</span>.
                  </p>
                </div>
                <div className="rounded-2xl bg-white/10 p-5 text-white">
                  <div className="font-mono text-xs font-bold site-on-dark-accent">STEP 03</div>
                  <h3 className="font-poster mt-2 text-2xl font-extrabold uppercase">Play Crossplay</h3>
                  <p className="mt-1.5 text-sm site-on-dark-text">
                    You enter the exact same world, economy, and clan system as PC Java players.
                  </p>
                </div>
              </>
            )}
          </motion.div>
        </motion.section>
      </div>
    </div>
  );
};
