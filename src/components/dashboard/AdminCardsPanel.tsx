import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  Copy,
  Download,
  ExternalLink,
  EyeOff,
  FileJson,
  ImageDown,
  MapPin,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Swords,
  UserX,
} from 'lucide-react';
import { auth } from '../../firebase';
import { downloadPlayerCardPng } from '../../utils/playerCardPng';

export interface AdminPlayerCard {
  uuid: string;
  cardId: string;
  id: string;
  name: string;
  rank: string;
  joined: string;
  playtime: string;
  discordLinked: boolean;
  supporter: boolean;
  stats: {
    kills: number;
    deaths: number;
    kd: number;
    blocks: number;
    mobs: number;
    balance: number;
    lastSeen: string;
  } | null;
  statsHidden: boolean;
  profileHidden: boolean;
  revoked: boolean;
  warps: Array<{ name: string; visits: number }>;
  social: Array<{ platform: string; url: string }>;
  updatedAt: string;
}

interface AdminCardsResponse {
  ok: boolean;
  cards: AdminPlayerCard[];
  totalCount: number;
  ranks: string[];
  error?: string;
}

async function adminFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = await auth.currentUser?.getIdToken().catch(() => undefined);
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(url, { ...init, headers, credentials: 'include' });
}

function escapeCsvCell(raw: unknown): string {
  let str = raw === null || raw === undefined ? '' : String(raw);
  // Neutralize spreadsheet formula injection characters
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatTimestamp(iso: string | undefined): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return new Date(ts).toLocaleString();
}

export const AdminCardsPanel: React.FC = () => {
  const [cards, setCards] = useState<AdminPlayerCard[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [ranks, setRanks] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busyUuid, setBusyUuid] = useState<string | null>(null);
  const [busyPngUuid, setBusyPngUuid] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Search & filter state
  const [query, setQuery] = useState('');
  const [rankFilter, setRankFilter] = useState('all');
  const [supporterFilter, setSupporterFilter] = useState('all');
  const [discordFilter, setDiscordFilter] = useState('all');
  const [hiddenFilter, setHiddenFilter] = useState('all');
  const [revokedFilter, setRevokedFilter] = useState('all');

  const loadCards = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        q: query.trim(),
        rank: rankFilter,
        supporter: supporterFilter,
        discord: discordFilter,
        hidden: hiddenFilter,
        revoked: revokedFilter,
      });
      const res = await adminFetch(`/api/admin/tu/cards?${qs.toString()}`);
      const data = (await res.json().catch(() => ({}))) as AdminCardsResponse;
      if (!res.ok) {
        setNotice({ kind: 'err', text: data.error || 'Failed to load synced player ID cards.' });
        return;
      }
      setCards(Array.isArray(data.cards) ? data.cards : []);
      setTotalCount(typeof data.totalCount === 'number' ? data.totalCount : 0);
      setRanks(Array.isArray(data.ranks) ? data.ranks : []);
    } catch {
      setNotice({ kind: 'err', text: 'Network error while loading synced player ID cards.' });
    } finally {
      setLoading(false);
    }
  }, [query, rankFilter, supporterFilter, discordFilter, hiddenFilter, revokedFilter]);

  useEffect(() => {
    void loadCards();
  }, [loadCards]);

  const copyValue = async (key: string, val: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(val);
      } else {
        const ta = document.createElement('textarea');
        ta.value = val;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleToggleRevoke = async (card: AdminPlayerCard) => {
    setBusyUuid(card.uuid);
    setNotice(null);
    const endpoint = card.revoked
      ? `/api/admin/tu/cards/${encodeURIComponent(card.uuid)}/restore`
      : `/api/admin/tu/cards/${encodeURIComponent(card.uuid)}/revoke`;
    try {
      const res = await adminFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice({
          kind: 'err',
          text: data.error || `Could not ${card.revoked ? 'restore' : 'revoke'} card.`,
        });
        return;
      }
      setNotice({
        kind: 'ok',
        text: card.revoked
          ? `Restored ID card ${card.cardId} (${card.name}).`
          : `Revoked ID card ${card.cardId} (${card.name}). Public profile now returns 404.`,
      });
      await loadCards();
    } catch {
      setNotice({ kind: 'err', text: 'Network error updating card status.' });
    } finally {
      setBusyUuid(null);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Card ID',
      'Username',
      'UUID',
      'Rank',
      'Joined',
      'Playtime',
      'Discord Linked',
      'Supporter',
      'Profile Hidden',
      'Stats Hidden',
      'Revoked',
      'Kills',
      'Deaths',
      'K/D',
      'Blocks',
      'Mobs',
      'Balance',
      'Last Seen',
      'Warps',
      'Social Links',
      'Updated At',
    ];
    const rows = cards.map((c) => [
      c.cardId || c.id,
      c.name,
      c.uuid,
      c.rank,
      c.joined,
      c.playtime,
      c.discordLinked ? 'Yes' : 'No',
      c.supporter ? 'Yes' : 'No',
      c.profileHidden ? 'Yes' : 'No',
      c.statsHidden ? 'Yes' : 'No',
      c.revoked ? 'Yes' : 'No',
      c.stats ? c.stats.kills : '',
      c.stats ? c.stats.deaths : '',
      c.stats ? c.stats.kd : '',
      c.stats ? c.stats.blocks : '',
      c.stats ? c.stats.mobs : '',
      c.stats ? c.stats.balance : '',
      c.stats ? c.stats.lastSeen : '',
      c.warps.map((w) => `${w.name}(${w.visits})`).join('; '),
      c.social.map((s) => `${s.platform}:${s.url}`).join('; '),
      c.updatedAt,
    ]);
    const csvContent =
      [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n') + '\r\n';
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tamil-ulagam-player-cards-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      count: cards.length,
      cards: cards.map((c) => ({
        uuid: c.uuid,
        cardId: c.cardId || c.id,
        name: c.name,
        rank: c.rank,
        joined: c.joined,
        playtime: c.playtime,
        discordLinked: c.discordLinked,
        supporter: c.supporter,
        stats: c.stats,
        statsHidden: c.statsHidden,
        profileHidden: c.profileHidden,
        revoked: c.revoked,
        warps: c.warps,
        social: c.social,
        updatedAt: c.updatedAt,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tamil-ulagam-player-cards-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadPng = async (card: AdminPlayerCard) => {
    setBusyPngUuid(card.uuid);
    setNotice(null);
    try {
      const token = await auth.currentUser?.getIdToken().catch(() => undefined);
      const authHeaders: Record<string, string> | undefined = token
        ? { Authorization: `Bearer ${token}` }
        : undefined;
      await downloadPlayerCardPng(card, {
        serverTitle: 'TAMIL ULAGAM SMP',
        avatarEndpoint: `/api/admin/tu/cards/${encodeURIComponent(card.uuid)}/avatar`,
        authHeaders,
      });
    } catch {
      setNotice({
        kind: 'err',
        text: `Failed to export PNG image for ${card.name} (${card.cardId || card.id}).`,
      });
    } finally {
      setBusyPngUuid(null);
    }
  };

  const metrics = useMemo(() => {
    let publicActive = 0;
    let hiddenCount = 0;
    let revokedCount = 0;
    for (const c of cards) {
      if (c.revoked) revokedCount += 1;
      if (c.profileHidden) hiddenCount += 1;
      if (!c.revoked && !c.profileHidden) publicActive += 1;
    }
    return { publicActive, hiddenCount, revokedCount };
  }, [cards]);

  const resetFilters = () => {
    setQuery('');
    setRankFilter('all');
    setSupporterFilter('all');
    setDiscordFilter('all');
    setHiddenFilter('all');
    setRevokedFilter('all');
  };

  const hasActiveFilters =
    Boolean(query.trim()) ||
    rankFilter !== 'all' ||
    supporterFilter !== 'all' ||
    discordFilter !== 'all' ||
    hiddenFilter !== 'all' ||
    revokedFilter !== 'all';

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Total Synced Cards', value: String(totalCount) },
          { label: 'Publicly Visible', value: String(metrics.publicActive) },
          { label: 'Hidden Profiles', value: String(metrics.hiddenCount) },
          { label: 'Revoked Cards', value: String(metrics.revokedCount) },
        ].map((stat) => (
          <div
            key={stat.label}
            className="bg-white dark:bg-[#1B1317] border border-neutral-300 dark:border-zinc-700 rounded-xl p-4"
          >
            <p className="text-[11px] font-bold uppercase tracking-wider opacity-70">{stat.label}</p>
            <p className="font-poster text-2xl mt-1 tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      {/* Filter & Actions Toolbar */}
      <div className="bg-white dark:bg-[#1B1317] border border-neutral-300 dark:border-zinc-700 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search username, UUID, TU-xxxxxx, or rank..."
              aria-label="Search synced player cards"
              className="w-full rounded-lg border border-neutral-300 dark:border-zinc-700 bg-transparent pl-9 pr-3 py-2 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="cursor-pointer px-3 py-2 rounded-lg border border-neutral-300 dark:border-zinc-700 text-xs font-bold uppercase hover:bg-neutral-100 dark:hover:bg-zinc-800 whitespace-nowrap"
              >
                Clear Filters
              </button>
            )}
            <button
              type="button"
              disabled={cards.length === 0}
              onClick={handleExportCsv}
              className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-neutral-300 dark:border-zinc-700 text-xs font-bold uppercase hover:bg-neutral-100 dark:hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV ({cards.length})
            </button>
            <button
              type="button"
              disabled={cards.length === 0}
              onClick={handleExportJson}
              className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-neutral-300 dark:border-zinc-700 text-xs font-bold uppercase hover:bg-neutral-100 dark:hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
            >
              <FileJson className="w-3.5 h-3.5" />
              Export JSON ({cards.length})
            </button>
            <button
              type="button"
              onClick={() => void loadCards()}
              className="site-deep-btn cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold uppercase whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          <select
            aria-label="Filter by Rank"
            value={rankFilter}
            onChange={(e) => setRankFilter(e.target.value)}
            className="rounded-lg border border-neutral-300 dark:border-zinc-700 bg-white dark:bg-[#271C21] px-2.5 py-2 text-xs font-semibold"
          >
            <option value="all">All Ranks</option>
            {ranks.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by Supporter"
            value={supporterFilter}
            onChange={(e) => setSupporterFilter(e.target.value)}
            className="rounded-lg border border-neutral-300 dark:border-zinc-700 bg-white dark:bg-[#271C21] px-2.5 py-2 text-xs font-semibold"
          >
            <option value="all">All Supporter Status</option>
            <option value="true">Supporters Only</option>
            <option value="false">Non-Supporters</option>
          </select>

          <select
            aria-label="Filter by Discord Linked"
            value={discordFilter}
            onChange={(e) => setDiscordFilter(e.target.value)}
            className="rounded-lg border border-neutral-300 dark:border-zinc-700 bg-white dark:bg-[#271C21] px-2.5 py-2 text-xs font-semibold"
          >
            <option value="all">All Discord Links</option>
            <option value="true">Discord Linked</option>
            <option value="false">Not Linked</option>
          </select>

          <select
            aria-label="Filter by Visibility"
            value={hiddenFilter}
            onChange={(e) => setHiddenFilter(e.target.value)}
            className="rounded-lg border border-neutral-300 dark:border-zinc-700 bg-white dark:bg-[#271C21] px-2.5 py-2 text-xs font-semibold"
          >
            <option value="all">All Privacy States</option>
            <option value="visible">Public Profiles</option>
            <option value="profile_hidden">Profile Hidden</option>
            <option value="stats_hidden">Stats Hidden</option>
            <option value="any_hidden">Any Hidden Flag</option>
          </select>

          <select
            aria-label="Filter by Revoked Status"
            value={revokedFilter}
            onChange={(e) => setRevokedFilter(e.target.value)}
            className="rounded-lg border border-neutral-300 dark:border-zinc-700 bg-white dark:bg-[#271C21] px-2.5 py-2 text-xs font-semibold"
          >
            <option value="all">All Revoke States</option>
            <option value="false">Active Only</option>
            <option value="true">Revoked Only</option>
          </select>
        </div>
      </div>

      {notice && (
        <div
          role="alert"
          className={`rounded-xl border px-4 py-3 text-xs font-bold ${
            notice.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-700 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/40 border-red-700 text-red-900 dark:text-red-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Cards List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-36 rounded-2xl bg-white/70 dark:bg-[#1B1317]/70 border border-neutral-200 dark:border-zinc-800 animate-pulse"
            />
          ))}
        </div>
      ) : cards.length === 0 ? (
        <div className="bg-white dark:bg-[#1B1317] border border-neutral-300 dark:border-zinc-700 rounded-2xl p-10 text-center space-y-2">
          <UserX className="w-8 h-8 mx-auto opacity-50" />
          <p className="font-poster text-xl uppercase">
            {totalCount === 0 ? 'No Player ID Cards Synced Yet' : 'No Matching Player Cards'}
          </p>
          <p className="text-xs opacity-75 max-w-md mx-auto">
            {totalCount === 0
              ? 'TamilUlagamLive automatically pushes player ID cards to POST /api/plugin/cards on join, quit, profile edits, revoke/restore, and fast 5s periodic sync.'
              : 'Adjust or clear your active search filters to see other synced player cards.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {cards.map((card) => {
            const busy = busyUuid === card.uuid;
            const profilePath = `/players/${encodeURIComponent(card.name)}`;
            return (
              <article
                key={card.uuid}
                className={`bg-white dark:bg-[#1B1317] border rounded-2xl p-4 sm:p-5 space-y-4 ${
                  card.revoked
                    ? 'border-red-500/70 dark:border-red-700/70'
                    : 'border-neutral-300 dark:border-zinc-700'
                }`}
              >
                {/* Top Identity + Actions Row */}
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <img
                      src={`https://mc-heads.net/avatar/${encodeURIComponent(card.uuid || card.name)}/64`}
                      alt={card.name}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-xl border border-neutral-300 dark:border-zinc-700 bg-neutral-100 shrink-0"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-poster text-xl uppercase tracking-wide">
                          {card.name}
                        </h3>
                        <span className="px-2 py-0.5 rounded bg-neutral-900 text-amber-300 dark:bg-zinc-800 font-mono text-[11px] font-bold tabular-nums">
                          {card.cardId || card.id}
                        </span>
                        <span className="px-2 py-0.5 rounded border border-neutral-300 dark:border-zinc-600 text-[10px] font-bold uppercase">
                          {card.rank}
                        </span>
                        {card.supporter && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-300 text-[10px] font-bold uppercase">
                            <Award className="w-3 h-3" />
                            Supporter
                          </span>
                        )}
                        {card.discordLinked && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/40 text-indigo-900 dark:text-indigo-300 text-[10px] font-bold uppercase">
                            <ShieldCheck className="w-3 h-3" />
                            Discord
                          </span>
                        )}
                        {card.profileHidden && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-neutral-200 dark:bg-zinc-800 text-neutral-800 dark:text-zinc-200 text-[10px] font-bold uppercase">
                            <EyeOff className="w-3 h-3" />
                            Profile Hidden
                          </span>
                        )}
                        {card.statsHidden && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-neutral-200 dark:bg-zinc-800 text-neutral-800 dark:text-zinc-200 text-[10px] font-bold uppercase">
                            Stats Hidden
                          </span>
                        )}
                        {card.revoked && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-100 dark:bg-red-900/50 text-red-900 dark:text-red-200 text-[10px] font-bold uppercase">
                            <ShieldAlert className="w-3 h-3" />
                            Revoked
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] opacity-80 font-mono">
                        <span>UUID: {card.uuid}</span>
                        <span>Joined: {card.joined}</span>
                        <span>Playtime: {card.playtime}</span>
                        <span className="tabular-nums">Updated: {formatTimestamp(card.updatedAt)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyPngUuid === card.uuid}
                      onClick={() => void handleDownloadPng(card)}
                      className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#24386E] hover:bg-[#2d468a] text-white text-[11px] font-bold uppercase disabled:opacity-50 whitespace-nowrap"
                    >
                      <ImageDown className="w-3 h-3 text-[#FFC83C]" />
                      {busyPngUuid === card.uuid ? 'Saving...' : 'Download PNG'}
                    </button>

                    <button
                      type="button"
                      onClick={() => void copyValue(`id:${card.uuid}`, card.cardId || card.id)}
                      className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-zinc-700 text-[11px] font-bold uppercase hover:bg-neutral-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      {copiedKey === `id:${card.uuid}` ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {copiedKey === `id:${card.uuid}` ? 'Copied ID' : 'Copy ID'}
                    </button>

                    <button
                      type="button"
                      onClick={() => void copyValue(`uuid:${card.uuid}`, card.uuid)}
                      className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-zinc-700 text-[11px] font-bold uppercase hover:bg-neutral-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      {copiedKey === `uuid:${card.uuid}` ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {copiedKey === `uuid:${card.uuid}` ? 'Copied UUID' : 'Copy UUID'}
                    </button>

                    <a
                      href={profilePath}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={
                        card.profileHidden || card.revoked
                          ? 'Currently hidden/revoked publicly (opens 404 until visible/restored)'
                          : `Open ${profilePath}`
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-zinc-700 text-[11px] font-bold uppercase hover:bg-neutral-100 dark:hover:bg-zinc-800 whitespace-nowrap"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Public Profile
                    </a>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleRevoke(card)}
                      className={`cursor-pointer inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase disabled:opacity-50 whitespace-nowrap ${
                        card.revoked
                          ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                          : 'bg-red-700 text-white hover:bg-red-800'
                      }`}
                    >
                      {card.revoked ? (
                        <>
                          <RotateCcw className="w-3 h-3" />
                          Restore
                        </>
                      ) : (
                        <>
                          <ShieldAlert className="w-3 h-3" />
                          Revoke
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Full Stats Grid */}
                {card.stats ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-2 border-t border-neutral-200 dark:border-zinc-800">
                    {[
                      { label: 'Kills', val: card.stats.kills.toLocaleString() },
                      { label: 'Deaths', val: card.stats.deaths.toLocaleString() },
                      { label: 'K/D', val: card.stats.kd.toFixed(2) },
                      { label: 'Blocks', val: card.stats.blocks.toLocaleString() },
                      { label: 'Mobs', val: card.stats.mobs.toLocaleString() },
                      { label: 'Balance', val: card.stats.balance.toLocaleString() },
                      { label: 'Last Seen', val: card.stats.lastSeen ? formatTimestamp(card.stats.lastSeen) : '—' },
                    ].map((cell) => (
                      <div
                        key={cell.label}
                        className="rounded-lg bg-neutral-50 dark:bg-zinc-900/60 border border-neutral-200 dark:border-zinc-800 px-2.5 py-2"
                      >
                        <p className="text-[10px] font-bold uppercase opacity-65 flex items-center gap-1">
                          {cell.label === 'Kills' && <Swords className="w-2.5 h-2.5" />}
                          {cell.label}
                        </p>
                        <p className="font-mono text-xs font-bold tabular-nums mt-0.5 truncate" title={cell.val}>
                          {cell.val}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="pt-2 border-t border-neutral-200 dark:border-zinc-800 text-xs opacity-70 font-mono">
                    Stats payload: null (statsHidden: {card.statsHidden ? 'true' : 'false'})
                  </div>
                )}

                {/* Warps & Social Links */}
                {(card.warps.length > 0 || card.social.length > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-200 dark:border-zinc-800 text-xs">
                    {card.warps.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-bold uppercase opacity-65 inline-flex items-center gap-1 mr-1">
                          <MapPin className="w-3 h-3" /> Warps:
                        </span>
                        {card.warps.map((w, idx) => (
                          <span
                            key={`${w.name}-${idx}`}
                            className="px-2 py-0.5 rounded bg-neutral-100 dark:bg-zinc-800 font-mono text-[11px] tabular-nums"
                          >
                            {w.name} ({w.visits})
                          </span>
                        ))}
                      </div>
                    )}

                    {card.social.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-bold uppercase opacity-65 mr-1">
                          Social:
                        </span>
                        {card.social.map((s, idx) => (
                          <a
                            key={`${s.platform}-${idx}`}
                            href={s.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold hover:underline"
                          >
                            {s.platform}
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
