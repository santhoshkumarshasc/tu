import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  History,
  Link2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShoppingBag,
  Trash2,
  XCircle,
} from 'lucide-react';
import { auth } from '../../firebase';
import { TuConfigPanel } from './TuConfigPanel';

type RankIcon = 'tu:rank_1' | 'tu:rank_2' | 'tu:rank_3';

interface AdminRank {
  id: string;
  name: string;
  price: number;
  currency: string;
  perks: string[];
  icon: RankIcon;
  luckpermsGroup: string;
  prefix: string;
  sortOrder: number;
  active: boolean;
}

interface AdminOrder {
  id: string;
  minecraftUuid: string;
  username: string;
  rankId: string;
  luckpermsGroup: string;
  amount: number;
  currency: string;
  status: 'pending' | 'paid' | 'delivered' | 'failed' | 'revoked';
  paymentReviewStatus?: 'none' | 'awaiting_verification' | 'approved' | 'rejected';
  paymentProofRef?: string | null;
  payerNote?: string | null;
  paymentSubmittedAt?: string | null;
  paymentReviewReason?: string | null;
  failureCount: number;
  lastFailureReason: string | null;
  createdAt: string;
}

interface AuditLogEntry {
  id: string;
  actor: string;
  action: string;
  targetType: string;
  targetId: string;
  detail: string;
  createdAt: string;
}

interface SummaryPayload {
  pluginSigningConfigured: boolean;
  idPepperConfigured: boolean;
  checkoutConfigured: boolean;
  summary: {
    ranksCount: number;
    activeRanksCount: number;
    ordersCount: number;
    pendingOrdersCount: number;
    paidOrdersCount: number;
    failedOrdersCount: number;
    cardsCount: number;
    hasLiveSnapshot: boolean;
  };
}

const DISALLOWED_PREVIEW = new Set([
  'default',
  'admin',
  'administrator',
  'owner',
  'mod',
  'moderator',
  'helper',
  'staff',
  'dev',
  'developer',
  'builder',
  'op',
  'console',
  '*',
]);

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

export const TuStoreAdminPanel: React.FC = () => {
  const [subTab, setSubTab] = useState<'config' | 'ranks' | 'orders' | 'audit'>('config');
  const [summary, setSummary] = useState<SummaryPayload | null>(null);
  const [ranks, setRanks] = useState<AdminRank[]>([]);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatus, setOrderStatus] = useState('all');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [rejectingOrderId, setRejectingOrderId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [syncingRemote, setSyncingRemote] = useState(false);

  const copyValue = async (id: string, value: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
      } else {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  // Rank editor form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('99');
  const [currency, setCurrency] = useState('INR');
  const [icon, setIcon] = useState<RankIcon>('tu:rank_1');
  const [luckpermsGroup, setLuckpermsGroup] = useState('');
  const [prefix, setPrefix] = useState('');
  const [perksText, setPerksText] = useState('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sumRes, ranksRes, ordRes, audRes] = await Promise.all([
        adminFetch('/api/admin/tu/summary'),
        adminFetch('/api/admin/tu/ranks'),
        adminFetch(
          `/api/admin/tu/orders?q=${encodeURIComponent(orderSearch)}&status=${encodeURIComponent(orderStatus)}`
        ),
        adminFetch('/api/admin/tu/audit'),
      ]);
      if (sumRes.ok) setSummary((await sumRes.json()) as SummaryPayload);
      if (ranksRes.ok) {
        const d = (await ranksRes.json()) as { ranks?: AdminRank[] };
        setRanks(d.ranks || []);
      }
      if (ordRes.ok) {
        const d = (await ordRes.json()) as { orders?: AdminOrder[] };
        setOrders(d.orders || []);
      }
      if (audRes.ok) {
        const d = (await audRes.json()) as { logs?: AuditLogEntry[] };
        setAuditLogs(d.logs || []);
      }
    } catch {
      setNotice({ kind: 'err', text: 'Failed to load store admin data.' });
    } finally {
      setLoading(false);
    }
  }, [orderSearch, orderStatus]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setPrice('99');
    setCurrency('INR');
    setIcon('tu:rank_1');
    setLuckpermsGroup('');
    setPrefix('');
    setPerksText('');
    setActive(true);
  };

  const startEdit = (rank: AdminRank) => {
    setEditingId(rank.id);
    setName(rank.name);
    setPrice(String(rank.price));
    setCurrency(rank.currency);
    setIcon(rank.icon);
    setLuckpermsGroup(rank.luckpermsGroup);
    setPrefix(rank.prefix);
    setPerksText(rank.perks.join('\n'));
    setActive(rank.active);
    setNotice(null);
  };

  const handleSaveRank = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const groupClean = luckpermsGroup.trim().toLowerCase();
    if (!groupClean || DISALLOWED_PREVIEW.has(groupClean)) {
      setNotice({
        kind: 'err',
        text: `Group "${groupClean || 'empty'}" is refused. Use a cosmetic LuckPerms group only (not staff or default).`,
      });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        price: Number(price),
        currency: currency.trim().toUpperCase() || 'INR',
        icon,
        luckpermsGroup: groupClean,
        prefix: prefix.trim(),
        perks: perksText
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean),
        active,
      };
      const res = await adminFetch(
        editingId ? `/api/admin/tu/ranks/${encodeURIComponent(editingId)}` : '/api/admin/tu/ranks',
        {
          method: editingId ? 'PUT' : 'POST',
          body: JSON.stringify(payload),
        }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setNotice({ kind: 'err', text: data.error || 'Could not save rank.' });
        return;
      }
      setNotice({ kind: 'ok', text: editingId ? 'Rank updated.' : 'Rank created.' });
      resetForm();
      await loadAll();
    } catch {
      setNotice({ kind: 'err', text: 'Network error saving rank.' });
    } finally {
      setSaving(false);
    }
  };

  const handleMoveRank = async (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= ranks.length) return;
    const copy = [...ranks];
    const [moved] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, moved);
    const res = await adminFetch('/api/admin/tu/ranks/reorder', {
      method: 'POST',
      body: JSON.stringify({ orderedIds: copy.map((r) => r.id) }),
    });
    if (res.ok) {
      await loadAll();
    }
  };

  const handleToggleActive = async (rank: AdminRank) => {
    const res = await adminFetch(`/api/admin/tu/ranks/${encodeURIComponent(rank.id)}`, {
      method: 'PUT',
      body: JSON.stringify({ ...rank, active: !rank.active }),
    });
    if (res.ok) {
      await loadAll();
    }
  };

  const handleDeleteRank = async (rank: AdminRank) => {
    const res = await adminFetch(`/api/admin/tu/ranks/${encodeURIComponent(rank.id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      if (editingId === rank.id) resetForm();
      setNotice({ kind: 'ok', text: `Deleted rank "${rank.name}".` });
      await loadAll();
    }
  };

  const handleRevokeOrder = async (orderId: string) => {
    setBusyOrderId(orderId);
    try {
      const res = await adminFetch(`/api/admin/tu/orders/${encodeURIComponent(orderId)}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Revoked by admin' }),
      });
      if (res.ok) {
        setNotice({ kind: 'ok', text: `Order ${orderId} marked revoked.` });
        await loadAll();
      } else {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        setNotice({ kind: 'err', text: d.error || 'Could not revoke order.' });
      }
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleRequeueOrder = async (orderId: string) => {
    setBusyOrderId(orderId);
    try {
      const res = await adminFetch(`/api/admin/tu/orders/${encodeURIComponent(orderId)}/requeue`, {
        method: 'POST',
      });
      if (res.ok) {
        setNotice({ kind: 'ok', text: `Order ${orderId} requeued for plugin delivery.` });
        await loadAll();
      } else {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        setNotice({ kind: 'err', text: d.error || 'Could not requeue order.' });
      }
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleApprovePayment = async (orderId: string) => {
    setBusyOrderId(orderId);
    setNotice(null);
    try {
      const res = await adminFetch(
        `/api/admin/tu/orders/${encodeURIComponent(orderId)}/approve-payment`,
        { method: 'POST' }
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice({ kind: 'err', text: data.error || 'Could not approve payment.' });
        return;
      }
      setNotice({
        kind: 'ok',
        text: `Payment approved for ${orderId}. Order queued for automatic plugin delivery.`,
      });
      await loadAll();
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleRejectPayment = async (orderId: string) => {
    setBusyOrderId(orderId);
    setNotice(null);
    try {
      const res = await adminFetch(
        `/api/admin/tu/orders/${encodeURIComponent(orderId)}/reject-payment`,
        {
          method: 'POST',
          body: JSON.stringify({
            reason:
              rejectReason.trim() || 'Payment reference could not be verified. Please check your UTR and retry.',
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice({ kind: 'err', text: data.error || 'Could not reject payment.' });
        return;
      }
      setRejectingOrderId(null);
      setRejectReason('');
      setNotice({ kind: 'ok', text: `Payment proof rejected for ${orderId}. Buyer can resubmit.` });
      await loadAll();
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleSyncRemoteRanks = async () => {
    setSyncingRemote(true);
    setNotice(null);
    try {
      const res = await adminFetch('/api/admin/tu/sync-remote-ranks', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setNotice({ kind: 'err', text: data.error || 'Could not sync from tamilulagamsmpranks.vercel.app.' });
        return;
      }
      setNotice({
        kind: 'ok',
        text: data.message || 'Synced rank store data successfully.',
      });
      await loadAll();
    } catch {
      setNotice({ kind: 'err', text: 'Network error syncing remote rank store.' });
    } finally {
      setSyncingRemote(false);
    }
  };

  const awaitingReviewCount = orders.filter(
    (o) => o.status === 'pending' && o.paymentReviewStatus === 'awaiting_verification'
  ).length;

  return (
    <div className="space-y-6">
      {/* Compact Stats Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            label: 'Active Ranks',
            value: summary ? `${summary.summary.activeRanksCount}/${summary.summary.ranksCount}` : '—',
          },
          {
            label: 'Synced Cards',
            value: summary ? String(summary.summary.cardsCount) : '—',
          },
          {
            label: 'Paid Queue',
            value: summary ? String(summary.summary.paidOrdersCount) : '—',
          },
          {
            label: 'Failed Orders',
            value: summary ? String(summary.summary.failedOrdersCount) : '—',
          },
        ].map((item) => (
          <div
            key={item.label}
            className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 rounded-xl p-4"
          >
            <p className="text-[11px] font-bold uppercase opacity-70">{item.label}</p>
            <p className="font-poster text-2xl mt-1 tabular-nums tracking-wide">{item.value}</p>
          </div>
        ))}
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'config' as const, label: 'Configuration', icon: <Settings className="w-4 h-4" /> },
            { id: 'ranks' as const, label: 'Ranks', icon: <ShoppingBag className="w-4 h-4" /> },
            {
              id: 'orders' as const,
              label:
                awaitingReviewCount > 0 ? `Orders (${awaitingReviewCount} Review)` : 'Orders',
              icon: <Search className="w-4 h-4" />,
            },
            { id: 'audit' as const, label: 'Audit Log', icon: <History className="w-4 h-4" /> },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`cursor-pointer inline-flex items-center gap-2 px-4 py-2 rounded-lg border-2 text-xs font-bold uppercase transition-colors ${
                subTab === tab.id
                  ? 'site-accent-bg text-white site-ink-border'
                  : 'bg-white dark:bg-[#1B1317] site-ink-border dark:border-zinc-700 hover:opacity-90'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncingRemote}
            onClick={() => void handleSyncRemoteRanks()}
            className="site-deep-btn cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold uppercase disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingRemote ? 'animate-spin' : ''}`} />
            {syncingRemote ? 'Syncing...' : 'Sync Rank Store'}
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border-2 site-ink-border dark:border-zinc-700 bg-white dark:bg-[#1B1317] text-xs font-bold uppercase"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Reload
          </button>
        </div>
      </div>

      {notice && (
        <div
          role="alert"
          className={`rounded-xl border-2 px-4 py-3 text-xs font-bold ${
            notice.kind === 'ok'
              ? 'bg-[#DCFCE7] border-[#052E16] text-[#052E16]'
              : 'bg-red-100 border-red-800 text-red-900'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* ALL CONFIGURATION */}
      {subTab === 'config' && <TuConfigPanel onSaved={() => void loadAll()} />}

      {/* RANKS MANAGER */}
      {subTab === 'ranks' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => void handleSaveRank(e)}
            className="lg:col-span-5 bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 rounded-2xl p-5 space-y-4"
          >
            <h3 className="font-poster text-lg tracking-wide uppercase flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#15803D] dark:text-emerald-400" />
              {editingId ? 'Edit Cosmetic Rank' : 'Add Cosmetic Rank'}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold uppercase mb-1">Rank Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Supporter"
                  className="w-full rounded-lg border-2 border-zinc-400 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase mb-1">Price</label>
                <input
                  type="number"
                  required
                  min="0"
                  step="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="w-full rounded-lg border-2 border-zinc-400 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase mb-1">Currency</label>
                <input
                  type="text"
                  required
                  maxLength={8}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full rounded-lg border-2 border-zinc-400 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm font-mono uppercase"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase mb-1">Icon Key</label>
                <select
                  value={icon}
                  onChange={(e) => setIcon(e.target.value as RankIcon)}
                  className="w-full rounded-lg border-2 border-zinc-400 dark:border-zinc-600 bg-white dark:bg-[#271C21] px-3 py-2 text-sm font-mono"
                >
                  <option value="tu:rank_1">tu:rank_1</option>
                  <option value="tu:rank_2">tu:rank_2</option>
                  <option value="tu:rank_3">tu:rank_3</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase mb-1">
                  LuckPerms Group
                </label>
                <input
                  type="text"
                  required
                  value={luckpermsGroup}
                  onChange={(e) => setLuckpermsGroup(e.target.value)}
                  placeholder="supporter_1"
                  className="w-full rounded-lg border-2 border-zinc-400 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold uppercase mb-1">Chat Prefix</label>
                <input
                  type="text"
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                  placeholder="[SUPPORTER]"
                  className="w-full rounded-lg border-2 border-zinc-400 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold uppercase mb-1">
                  Cosmetic Perks (one per line)
                </label>
                <textarea
                  rows={4}
                  value={perksText}
                  onChange={(e) => setPerksText(e.target.value)}
                  placeholder={'Gold chat prefix\nSupporter badge on card'}
                  className="w-full rounded-lg border-2 border-zinc-400 dark:border-zinc-600 bg-transparent px-3 py-2 text-xs"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="rounded"
              />
              Visible in Store (Active)
            </label>

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={saving}
                className="site-deep-btn flex-1 cursor-pointer py-2.5 rounded-lg font-poster text-base tracking-wide uppercase disabled:opacity-60"
              >
                {saving ? 'Saving...' : editingId ? 'Update Rank' : 'Create Rank'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="cursor-pointer px-4 py-2.5 rounded-lg border-2 border-zinc-400 text-xs font-bold uppercase"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {ranks.length === 0 ? (
              <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 rounded-2xl p-8 text-center text-sm opacity-75">
                No cosmetic ranks configured yet. Use the form to create one.
              </div>
            ) : (
              ranks.map((rank, idx) => (
                <div
                  key={rank.id}
                  className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-poster text-lg tracking-wide uppercase">
                        {rank.name}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 text-[10px] font-mono">
                        {rank.icon}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          rank.active
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-zinc-200 text-zinc-700'
                        }`}
                      >
                        {rank.active ? 'Active' : 'Hidden'}
                      </span>
                    </div>
                    <p className="text-xs font-mono opacity-80">
                      {rank.currency} {rank.price} · group: {rank.luckpermsGroup} · order:{' '}
                      {rank.sortOrder}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      title="Move up"
                      onClick={() => void handleMoveRank(idx, -1)}
                      disabled={idx === 0}
                      className="cursor-pointer p-1.5 rounded border border-zinc-400 disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Move down"
                      onClick={() => void handleMoveRank(idx, 1)}
                      disabled={idx === ranks.length - 1}
                      className="cursor-pointer p-1.5 rounded border border-zinc-400 disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title={rank.active ? 'Hide rank' : 'Show rank'}
                      onClick={() => void handleToggleActive(rank)}
                      className="cursor-pointer p-1.5 rounded border border-zinc-400"
                    >
                      {rank.active ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      title="Copy direct store link"
                      onClick={() =>
                        void copyValue(
                          `rank:${rank.id}`,
                          `${window.location.origin}/store?rank=${encodeURIComponent(rank.id)}`
                        )
                      }
                      className="cursor-pointer inline-flex items-center gap-1 px-2 py-1.5 rounded border border-zinc-400 text-[10px] font-bold uppercase"
                    >
                      {copiedId === `rank:${rank.id}` ? (
                        <Check className="w-3 h-3 text-[#15803D]" />
                      ) : (
                        <Link2 className="w-3 h-3" />
                      )}
                      {copiedId === `rank:${rank.id}` ? 'Copied' : 'Link'}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEdit(rank)}
                      className="cursor-pointer px-2.5 py-1.5 rounded border border-zinc-400 text-[11px] font-bold uppercase"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      title="Delete rank"
                      onClick={() => void handleDeleteRank(rank)}
                      className="cursor-pointer p-1.5 rounded border border-red-400 text-red-700 dark:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ORDERS MANAGER */}
      {subTab === 'orders' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <input
              type="text"
              value={orderSearch}
              onChange={(e) => setOrderSearch(e.target.value)}
              placeholder="Search order ID, username, rank, or UTR..."
              className="flex-1 min-w-[200px] rounded-lg border-2 border-zinc-400 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-2 text-sm"
            />
            <select
              value={orderStatus}
              onChange={(e) => setOrderStatus(e.target.value)}
              className="rounded-lg border-2 border-zinc-400 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-2 text-sm"
            >
              <option value="all">All Statuses</option>
              <option value="awaiting_verification">Awaiting Review</option>
              <option value="pending">Pending</option>
              <option value="paid">Paid</option>
              <option value="delivered">Delivered</option>
              <option value="failed">Failed</option>
              <option value="revoked">Revoked</option>
            </select>
          </div>

          <div className="overflow-x-auto bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 rounded-2xl">
            <table className="w-full text-left text-xs">
              <thead className="border-b-2 border-zinc-300 dark:border-zinc-700 uppercase font-bold">
                <tr>
                  <th className="p-3">Order</th>
                  <th className="p-3">Player</th>
                  <th className="p-3">Rank</th>
                  <th className="p-3">Amount</th>
                  <th className="p-3">Payment Proof / UTR</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {orders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center opacity-70">
                      No matching orders found.
                    </td>
                  </tr>
                ) : (
                  orders.map((ord) => {
                    const isRejecting = rejectingOrderId === ord.id;
                    const busy = busyOrderId === ord.id;
                    return (
                      <React.Fragment key={ord.id}>
                        <tr className="border-b border-zinc-200 dark:border-zinc-800 last:border-0">
                          <td className="p-3 font-mono whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              <span>{ord.id}</span>
                              <button
                                type="button"
                                title="Copy Order ID"
                                onClick={() => void copyValue(`ord:${ord.id}`, ord.id)}
                                className="cursor-pointer opacity-60 hover:opacity-100"
                              >
                                {copiedId === `ord:${ord.id}` ? (
                                  <Check className="w-3 h-3 text-[#15803D]" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </span>
                          </td>
                          <td className="p-3 font-bold">{ord.username}</td>
                          <td className="p-3 font-mono">{ord.rankId}</td>
                          <td className="p-3 font-mono tabular-nums whitespace-nowrap">
                            {ord.currency} {ord.amount}
                          </td>
                          <td className="p-3">
                            {ord.paymentProofRef ? (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1.5 font-mono font-bold">
                                  <span>{ord.paymentProofRef}</span>
                                  <button
                                    type="button"
                                    title="Copy UTR / Transaction ID"
                                    onClick={() =>
                                      void copyValue(`utr:${ord.id}`, ord.paymentProofRef || '')
                                    }
                                    className="cursor-pointer opacity-60 hover:opacity-100"
                                  >
                                    {copiedId === `utr:${ord.id}` ? (
                                      <Check className="w-3 h-3 text-[#15803D]" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                </span>
                                {ord.payerNote && (
                                  <span className="text-[11px] opacity-70 block max-w-[200px] truncate">
                                    {ord.payerNote}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="opacity-45">—</span>
                            )}
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                                ord.status === 'delivered' || ord.status === 'paid'
                                  ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-300'
                                  : ord.status === 'failed' || ord.status === 'revoked'
                                    ? 'bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-300'
                                    : ord.paymentReviewStatus === 'awaiting_verification'
                                      ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-300'
                                      : 'bg-zinc-200 dark:bg-zinc-800'
                              }`}
                            >
                              {ord.paymentReviewStatus === 'awaiting_verification' &&
                              ord.status === 'pending'
                                ? 'Review Payment'
                                : ord.status}
                            </span>
                            {ord.paymentReviewStatus === 'rejected' &&
                              ord.status === 'pending' && (
                                <span className="ml-1.5 text-[10px] text-red-600 font-bold uppercase">
                                  Rejected
                                </span>
                              )}
                            {ord.failureCount > 0 && (
                              <span className="ml-1.5 text-[10px] text-red-600">
                                ({ord.failureCount}/5 fails)
                              </span>
                            )}
                          </td>
                          <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                            {ord.status === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleApprovePayment(ord.id)}
                                  className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#15803D] text-white text-[10px] font-bold uppercase disabled:opacity-50"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setRejectingOrderId(isRejecting ? null : ord.id);
                                    setRejectReason('');
                                  }}
                                  className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-600 text-amber-800 dark:text-amber-300 text-[10px] font-bold uppercase disabled:opacity-50"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            {ord.status === 'failed' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleRequeueOrder(ord.id)}
                                className="site-deep-btn cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded text-[10px] font-bold uppercase disabled:opacity-50"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Requeue
                              </button>
                            )}
                            {ord.status !== 'revoked' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleRevokeOrder(ord.id)}
                                className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-700 text-white text-[10px] font-bold uppercase disabled:opacity-50"
                              >
                                <XCircle className="w-3 h-3" />
                                Revoke
                              </button>
                            )}
                          </td>
                        </tr>
                        {isRejecting && (
                          <tr className="bg-amber-50/70 dark:bg-amber-950/20 border-b border-zinc-200 dark:border-zinc-800">
                            <td colSpan={7} className="p-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  maxLength={180}
                                  value={rejectReason}
                                  onChange={(e) => setRejectReason(e.target.value)}
                                  placeholder="Reason shown to buyer (e.g., UTR not found in statement)..."
                                  className="flex-1 min-w-[220px] rounded-lg border border-amber-500 bg-white dark:bg-[#1B1317] px-3 py-1.5 text-xs"
                                />
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleRejectPayment(ord.id)}
                                  className="cursor-pointer px-3 py-1.5 rounded-lg bg-red-700 text-white text-[11px] font-bold uppercase disabled:opacity-50"
                                >
                                  Confirm Reject
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRejectingOrderId(null);
                                    setRejectReason('');
                                  }}
                                  className="cursor-pointer px-3 py-1.5 rounded-lg border border-zinc-400 text-[11px] font-bold uppercase"
                                >
                                  Cancel
                                </button>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* AUDIT LOG */}
      {subTab === 'audit' && (
        <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 rounded-2xl overflow-hidden">
          {auditLogs.length === 0 ? (
            <p className="p-6 text-center text-xs opacity-70">No admin store actions recorded yet.</p>
          ) : (
            <ul className="divide-y divide-zinc-200 dark:divide-zinc-800 text-xs">
              {auditLogs.map((entry) => (
                <li key={entry.id} className="p-3.5 flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="font-bold">
                      <span className="font-mono text-[#15803D] dark:text-emerald-400">
                        {entry.action}
                      </span>{' '}
                      · {entry.actor}
                    </p>
                    <p className="opacity-80">{entry.detail}</p>
                  </div>
                  <span className="font-mono text-[10px] opacity-65 whitespace-nowrap">
                    {new Date(entry.createdAt).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
