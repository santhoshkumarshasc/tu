import React, { useEffect, useState } from 'react';
import { CheckCircle2, Crown, ShieldCheck, ShoppingBag, Sparkles, UserCheck, AlertTriangle } from 'lucide-react';
import type { RecruitmentConfig } from '../../types';

interface StoreRank {
  id: string;
  name: string;
  price: number;
  currency: string;
  perks: string[];
  icon: 'tu:rank_1' | 'tu:rank_2' | 'tu:rank_3';
  luckpermsGroup: string;
  prefix: string;
  sortOrder: number;
  active: boolean;
}

interface CreatedOrderSummary {
  id: string;
  minecraftUuid: string;
  username: string;
  rankId: string;
  luckpermsGroup: string;
  amount: number;
  currency: string;
  status: string;
  createdAt: string;
}

const RANK_ICON_BADGE: Record<StoreRank['icon'], { label: string; bg: string }> = {
  'tu:rank_1': { label: 'I', bg: 'bg-[#24386E] text-white' },
  'tu:rank_2': { label: 'II', bg: 'bg-[#684022] text-[#FFC83C]' },
  'tu:rank_3': { label: 'III', bg: 'bg-[#FFC83C] text-[#341E10]' },
};

export const StorePage: React.FC<{ config: RecruitmentConfig }> = ({ config }) => {
  const [ranks, setRanks] = useState<StoreRank[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRankId, setSelectedRankId] = useState<string>('');
  const [username, setUsername] = useState('');
  const [playerCheck, setPlayerCheck] = useState<
    | { state: 'idle' }
    | { state: 'checking' }
    | { state: 'found'; username: string; uuid: string }
    | { state: 'not_found'; error: string }
  >({ state: 'idle' });
  const [submitting, setSubmitting] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<CreatedOrderSummary | null>(null);
  const [checkoutConfigured, setCheckoutConfigured] = useState(false);
  const [storeEnabled, setStoreEnabled] = useState(true);
  const [storePageTitle, setStorePageTitle] = useState('Cosmetic Rank Store');
  const [cosmeticNotice, setCosmeticNotice] = useState(
    'All ranks are strictly cosmetic (chat prefixes, supporter badge, and card flair). No gameplay advantages are sold. Prices are enforced strictly by the server.'
  );
  const [allowReserve, setAllowReserve] = useState(true);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const preselect = params.get('rank')?.trim().toLowerCase() || '';

    let cancelled = false;
    fetch('/api/store/ranks', { cache: 'no-store' })
      .then((res) => res.json())
      .then(
        (json: {
          ranks?: StoreRank[];
          checkoutConfigured?: boolean;
          storeEnabled?: boolean;
          storePageTitle?: string;
          cosmeticNoticeText?: string;
          allowOrdersWhenCheckoutPending?: boolean;
        }) => {
          if (cancelled) return;
          const list = Array.isArray(json.ranks) ? json.ranks : [];
          setRanks(list);
          setCheckoutConfigured(Boolean(json.checkoutConfigured));
          if (typeof json.storeEnabled === 'boolean') setStoreEnabled(json.storeEnabled);
          if (json.storePageTitle) setStorePageTitle(json.storePageTitle);
          if (json.cosmeticNoticeText) setCosmeticNotice(json.cosmeticNoticeText);
          if (typeof json.allowOrdersWhenCheckoutPending === 'boolean') {
            setAllowReserve(json.allowOrdersWhenCheckoutPending);
          }
          if (preselect && list.some((r) => r.id.toLowerCase() === preselect)) {
            const match = list.find((r) => r.id.toLowerCase() === preselect)!;
            setSelectedRankId(match.id);
          } else if (list.length > 0) {
            setSelectedRankId(list[0].id);
          }
        }
      )
      .catch(() => {
        if (!cancelled) setRanks([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedRank = ranks.find((r) => r.id === selectedRankId) || null;

  const handleCheckPlayer = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = username.trim();
    if (cleaned.length < 2) {
      setPlayerCheck({ state: 'not_found', error: 'Enter your Minecraft username.' });
      return;
    }
    setPlayerCheck({ state: 'checking' });
    setOrderError(null);
    try {
      const res = await fetch('/api/store/player-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleaned }),
      });
      const data = (await res.json()) as {
        found?: boolean;
        username?: string;
        uuid?: string;
        error?: string;
      };
      if (data.found && data.username && data.uuid) {
        setPlayerCheck({ state: 'found', username: data.username, uuid: data.uuid });
      } else {
        setPlayerCheck({
          state: 'not_found',
          error: data.error || 'Player not found in synced server cards.',
        });
      }
    } catch {
      setPlayerCheck({ state: 'not_found', error: 'Unable to check player right now.' });
    }
  };

  const handleCreateOrder = async () => {
    if (!selectedRank) return;
    setOrderError(null);
    setCreatedOrder(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/store/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          rankId: selectedRank.id,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        order?: CreatedOrderSummary;
        error?: string;
      };
      if (!res.ok || !data.order) {
        setOrderError(data.error || 'Could not start order.');
        return;
      }
      setCreatedOrder(data.order);
    } catch {
      setOrderError('Network error while creating your order.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="site-container py-10 sm:py-14 space-y-8">
      {/* Header Banner */}
      <div className="tu-panel rounded-2xl overflow-hidden">
        <div className="tu-wood-bar px-5 sm:px-8 py-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="font-silkscreen text-[11px] text-[#FFC83C] uppercase">
              {config.channelName}
            </p>
            <h1 className="font-silkscreen text-2xl sm:text-3xl tracking-wide uppercase">
              {storePageTitle}
            </h1>
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#24386E] border-2 border-[#341E10] text-white text-xs font-bold">
            <Sparkles className="w-4 h-4 text-[#FFC83C]" />
            Cosmetic Only — Fair Play
          </div>
        </div>
        <div className="px-5 sm:px-8 py-4 text-xs sm:text-sm font-medium flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#24386E] dark:text-[#FFC83C] shrink-0 mt-0.5" />
          <p>{cosmeticNotice}</p>
        </div>
      </div>

      {/* Rank Catalog */}
      {!storeEnabled ? (
        <div className="tu-panel rounded-2xl p-10 text-center space-y-2">
          <ShoppingBag className="w-8 h-8 mx-auto text-[#684022] dark:text-[#FFC83C]" />
          <p className="font-silkscreen text-base uppercase">Store Temporarily Paused</p>
          <p className="text-xs sm:text-sm opacity-80">
            Staff have paused the store from the Admin Panel. Please check back soon.
          </p>
        </div>
      ) : loading ? (
        <div className="tu-panel rounded-2xl p-10 text-center font-silkscreen text-sm">
          Loading ranks...
        </div>
      ) : ranks.length === 0 ? (
        <div className="tu-panel rounded-2xl p-10 text-center space-y-2">
          <ShoppingBag className="w-8 h-8 mx-auto text-[#684022] dark:text-[#FFC83C]" />
          <p className="font-silkscreen text-base uppercase">No Ranks Published Yet</p>
          <p className="text-xs sm:text-sm opacity-80">
            Staff can add cosmetic ranks from the Admin Dashboard under Store &amp; Ranks.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Rank Cards */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {ranks.map((rank) => {
              const selected = rank.id === selectedRankId;
              const badge = RANK_ICON_BADGE[rank.icon] || RANK_ICON_BADGE['tu:rank_1'];
              return (
                <button
                  key={rank.id}
                  type="button"
                  onClick={() => {
                    setSelectedRankId(rank.id);
                    setCreatedOrder(null);
                    setOrderError(null);
                  }}
                  className={`text-left cursor-pointer rounded-2xl p-5 border-[3px] transition-all flex flex-col justify-between gap-4 ${
                    selected
                      ? 'bg-white dark:bg-[#341E10] border-[#FFC83C] shadow-[0_6px_0_#341E10] -translate-y-0.5'
                      : 'tu-panel hover:-translate-y-0.5'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`inline-flex items-center justify-center w-10 h-10 rounded-xl border-2 border-[#341E10] font-silkscreen text-sm ${badge.bg}`}
                      >
                        {badge.label}
                      </span>
                      <span className="font-silkscreen text-lg text-[#24386E] dark:text-[#FFC83C] tabular-nums">
                        {rank.currency} {rank.price}
                      </span>
                    </div>
                    <div>
                      <h2 className="font-silkscreen text-lg uppercase">{rank.name}</h2>
                      {rank.prefix && (
                        <p className="mt-1 inline-block px-2 py-0.5 rounded bg-[#341E10] text-[#FFC83C] font-mono text-[11px]">
                          {rank.prefix}
                        </p>
                      )}
                    </div>
                    <ul className="space-y-1.5 text-xs font-medium">
                      {rank.perks.map((perk, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <Crown className="w-3.5 h-3.5 text-[#684022] dark:text-[#FFC83C] shrink-0 mt-0.5" />
                          <span>{perk}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div
                    className={`w-full text-center py-2 rounded-lg font-silkscreen text-xs uppercase border-2 border-[#341E10] ${
                      selected
                        ? 'bg-[#FFC83C] text-[#341E10]'
                        : 'bg-[#24386E] text-white'
                    }`}
                  >
                    {selected ? 'Selected' : 'Select Rank'}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Player Lookup & Order Summary */}
          <div className="lg:col-span-5 tu-panel rounded-2xl overflow-hidden">
            <div className="tu-wood-bar px-5 py-3.5">
              <h2 className="font-silkscreen text-sm uppercase">Order Summary</h2>
            </div>

            <div className="p-5 space-y-5">
              {selectedRank && (
                <div className="rounded-xl bg-white/85 dark:bg-[#341E10]/80 border-2 border-[#341E10] p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-bold uppercase opacity-70">Selected Rank</p>
                    <p className="font-silkscreen text-base uppercase">{selectedRank.name}</p>
                    <p className="text-[11px] font-mono opacity-75">
                      Group: {selectedRank.luckpermsGroup}
                    </p>
                  </div>
                  <p className="font-silkscreen text-xl text-[#24386E] dark:text-[#FFC83C] tabular-nums">
                    {selectedRank.currency} {selectedRank.price}
                  </p>
                </div>
              )}

              <form onSubmit={(e) => void handleCheckPlayer(e)} className="space-y-2.5">
                <label
                  htmlFor="store-mc-username"
                  className="block text-xs font-bold uppercase tracking-wider"
                >
                  Minecraft Username
                </label>
                <div className="flex gap-2">
                  <input
                    id="store-mc-username"
                    type="text"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      setPlayerCheck({ state: 'idle' });
                      setCreatedOrder(null);
                    }}
                    placeholder="e.g. TamilBuilder"
                    className="flex-1 min-w-0 rounded-lg border-2 border-[#341E10] bg-white dark:bg-[#1A100A] px-3 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#FFC83C]"
                  />
                  <button
                    type="submit"
                    disabled={playerCheck.state === 'checking'}
                    className="tu-blue-btn cursor-pointer px-4 py-2.5 rounded-lg font-silkscreen text-xs uppercase disabled:opacity-60"
                  >
                    Check
                  </button>
                </div>
                <p className="text-[11px] opacity-75">
                  Must match a player who has joined the SMP and synced a card.
                </p>
              </form>

              {playerCheck.state === 'found' && (
                <div className="rounded-xl bg-[#DCFCE7] text-[#052E16] border-2 border-[#052E16] p-3 flex items-center gap-3">
                  <img
                    src={`https://mc-heads.net/avatar/${encodeURIComponent(playerCheck.uuid)}/48`}
                    alt={playerCheck.username}
                    className="w-10 h-10 rounded-lg border-2 border-[#052E16]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold flex items-center gap-1.5">
                      <UserCheck className="w-4 h-4 text-[#15803D]" />
                      Player Found: {playerCheck.username}
                    </p>
                    <p className="text-[10px] font-mono truncate opacity-75">
                      {playerCheck.uuid}
                    </p>
                  </div>
                </div>
              )}

              {playerCheck.state === 'not_found' && (
                <div className="rounded-xl bg-amber-100 text-[#341E10] border-2 border-[#684022] p-3 text-xs font-semibold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#684022]" />
                  <span>{playerCheck.error}</span>
                </div>
              )}

              {!checkoutConfigured && (
                <div className="rounded-xl bg-[#24386E]/10 dark:bg-[#24386E]/40 border-2 border-[#24386E] p-3 text-xs leading-relaxed">
                  <strong>Payment Gateway Pending:</strong> You can validate your player and reserve
                  an order at the server price now. Online payment checkout and verified webhooks
                  will activate as soon as a payment provider is selected.
                </div>
              )}

              {orderError && (
                <p role="alert" className="text-xs font-bold text-red-700 dark:text-red-300">
                  {orderError}
                </p>
              )}

              <button
                type="button"
                disabled={
                  submitting ||
                  !selectedRank ||
                  playerCheck.state !== 'found' ||
                  (!checkoutConfigured && !allowReserve)
                }
                onClick={() => void handleCreateOrder()}
                className="tu-gold-btn w-full cursor-pointer py-3 rounded-xl font-silkscreen text-xs sm:text-sm uppercase disabled:opacity-50 disabled:cursor-not-allowed transition-transform"
              >
                {submitting
                  ? 'Creating Order...'
                  : !checkoutConfigured && !allowReserve
                  ? 'Checkout Disabled'
                  : 'Reserve Order'}
              </button>

              {createdOrder && (
                <div className="rounded-xl bg-white dark:bg-[#1A100A] border-2 border-[#15803D] p-4 space-y-1.5 text-xs">
                  <p className="font-silkscreen text-[#15803D] dark:text-[#4ADE80] flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    Order Reserved
                  </p>
                  <p className="font-mono">Order ID: {createdOrder.id}</p>
                  <p>
                    Player: <strong>{createdOrder.username}</strong>
                  </p>
                  <p>
                    Amount:{' '}
                    <strong>
                      {createdOrder.currency} {createdOrder.amount}
                    </strong>{' '}
                    (status: {createdOrder.status})
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
