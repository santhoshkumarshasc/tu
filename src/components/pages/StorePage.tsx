import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  ExternalLink,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  UserCheck,
  Wallet,
} from 'lucide-react';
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

interface GatewayConfig {
  displayName: string;
  upiId: string;
  payeeName: string;
  qrImageUrl: string;
  instructions: string;
  supportNote: string;
}

interface RemoteStoreMeta {
  storeUrl: string;
  checkoutUrl: string;
  storeName: string;
  promoCode: string;
  promoDiscountPercent: number;
  supportDiscordUrl: string;
  remoteRanksCount: number;
  lastSyncedAt: string;
}

interface ActiveOrderSummary {
  id: string;
  minecraftUuid?: string;
  username: string;
  rankId: string;
  luckpermsGroup?: string;
  amount: number;
  currency: string;
  status: string;
  paymentReviewStatus?: 'none' | 'awaiting_verification' | 'approved' | 'rejected';
  paymentProofRef?: string | null;
  paymentReviewReason?: string | null;
  createdAt: string;
}

const RANK_TIER_BADGE: Record<StoreRank['icon'], { label: string; style: string }> = {
  'tu:rank_1': { label: 'I', style: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
  'tu:rank_2': { label: 'II', style: 'bg-sky-100 text-sky-900 border-sky-300' },
  'tu:rank_3': { label: 'III', style: 'bg-amber-100 text-amber-900 border-amber-300' },
};

export const StorePage: React.FC<{ config: RecruitmentConfig }> = ({ config }) => {
  const [ranks, setRanks] = useState<StoreRank[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRankId, setSelectedRankId] = useState('');
  const [username, setUsername] = useState('');
  const [playerCheck, setPlayerCheck] = useState<
    | { state: 'idle' }
    | { state: 'checking' }
    | { state: 'found'; username: string; uuid: string }
    | { state: 'not_found'; error: string }
  >({ state: 'idle' });
  const [submitting, setSubmitting] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [activeOrder, setActiveOrder] = useState<ActiveOrderSummary | null>(null);

  // Store & own payment gateway state
  const [storeEnabled, setStoreEnabled] = useState(true);
  const [storePageTitle, setStorePageTitle] = useState('Cosmetic Rank Store');
  const [cosmeticNotice, setCosmeticNotice] = useState(
    'All ranks are strictly cosmetic (chat prefixes, supporter badge, and card flair). No gameplay advantages are sold. Prices are enforced strictly by the server.'
  );
  const [paymentProvider, setPaymentProvider] = useState<string>('tu_pay');
  const [checkoutConfigured, setCheckoutConfigured] = useState(false);
  const [allowReserve, setAllowReserve] = useState(true);
  const [externalCheckoutUrl, setExternalCheckoutUrl] = useState(
    'https://tamilulagamsmpranks.vercel.app/checkout'
  );
  const [remoteStore, setRemoteStore] = useState<RemoteStoreMeta | null>(null);
  const [gateway, setGateway] = useState<GatewayConfig>({
    displayName: 'Tamil Ulagam Direct Pay',
    upiId: '',
    payeeName: 'Tamil Ulagam SMP',
    qrImageUrl: '',
    instructions: '',
    supportNote: '',
  });

  // Payment proof submission state
  const [utrRef, setUtrRef] = useState('');
  const [payerNote, setPayerNote] = useState('');
  const [proofLoading, setProofLoading] = useState(false);
  const [proofError, setProofError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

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
          paymentProvider?: string;
          allowOrdersWhenCheckoutPending?: boolean;
          externalCheckoutUrl?: string;
          remoteStore?: RemoteStoreMeta | null;
          gateway?: GatewayConfig;
        }) => {
          if (cancelled) return;
          const list = Array.isArray(json.ranks) ? json.ranks : [];
          setRanks(list);
          setCheckoutConfigured(Boolean(json.checkoutConfigured));
          if (typeof json.storeEnabled === 'boolean') setStoreEnabled(json.storeEnabled);
          if (json.storePageTitle) setStorePageTitle(json.storePageTitle);
          if (json.cosmeticNoticeText) setCosmeticNotice(json.cosmeticNoticeText);
          if (json.paymentProvider) setPaymentProvider(json.paymentProvider);
          if (typeof json.allowOrdersWhenCheckoutPending === 'boolean') {
            setAllowReserve(json.allowOrdersWhenCheckoutPending);
          }
          if (typeof json.externalCheckoutUrl === 'string') {
            setExternalCheckoutUrl(json.externalCheckoutUrl);
          }
          if (json.remoteStore) setRemoteStore(json.remoteStore);
          if (json.gateway) setGateway(json.gateway);

          if (preselect && list.some((r) => r.id.toLowerCase() === preselect)) {
            setSelectedRankId(list.find((r) => r.id.toLowerCase() === preselect)!.id);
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

  // Poll active order status while pending/awaiting verification so approval shows automatically
  useEffect(() => {
    if (!activeOrder || activeOrder.status !== 'pending') return;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/store/orders/${encodeURIComponent(activeOrder.id)}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const latest = (await res.json()) as ActiveOrderSummary;
        setActiveOrder((prev) => (prev ? { ...prev, ...latest } : latest));
      } catch {
        // Ignore transient network failures
      }
    }, 8_000);
    return () => window.clearInterval(timer);
  }, [activeOrder]);

  const selectedRank = ranks.find((r) => r.id === selectedRankId) || null;

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(id);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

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
    setProofError(null);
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
        order?: ActiveOrderSummary;
        error?: string;
      };
      if (!res.ok || !data.order) {
        setOrderError(data.error || 'Could not start order.');
        return;
      }
      setActiveOrder({ ...data.order, paymentReviewStatus: 'none' });
      setUtrRef('');
      setPayerNote('');
    } catch {
      setOrderError('Network error while creating your order.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitPaymentProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder) return;
    setProofError(null);
    setProofLoading(true);
    try {
      const res = await fetch(
        `/api/store/orders/${encodeURIComponent(activeOrder.id)}/submit-payment`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transactionRef: utrRef.trim(),
            payerNote: payerNote.trim() || undefined,
          }),
        }
      );
      const data = (await res.json()) as {
        ok?: boolean;
        order?: Partial<ActiveOrderSummary>;
        error?: string;
      };
      if (!res.ok || !data.order) {
        setProofError(data.error || 'Could not submit payment reference.');
        return;
      }
      setActiveOrder((prev) => (prev ? { ...prev, ...data.order } : prev));
    } catch {
      setProofError('Network error submitting payment reference.');
    } finally {
      setProofLoading(false);
    }
  };

  const upiDeepLink =
    activeOrder && gateway.upiId
      ? `upi://pay?pa=${encodeURIComponent(gateway.upiId)}&pn=${encodeURIComponent(
          gateway.payeeName || config.channelName
        )}&am=${encodeURIComponent(activeOrder.amount.toFixed(2))}&cu=${encodeURIComponent(
          activeOrder.currency || 'INR'
        )}&tn=${encodeURIComponent(`${config.channelName} ${activeOrder.id}`)}`
      : '';

  const buildCheckoutHref = (extra?: {
    orderId?: string;
    rankId?: string;
    username?: string;
    amount?: number;
    currency?: string;
  }): string | null => {
    const raw = externalCheckoutUrl.trim();
    if (!raw) return null;
    try {
      const u = new URL(raw);
      if (u.protocol !== 'https:') return null;
      if (extra?.orderId) u.searchParams.set('orderId', extra.orderId);
      if (extra?.rankId) u.searchParams.set('rank', extra.rankId);
      if (extra?.username) u.searchParams.set('username', extra.username);
      if (typeof extra?.amount === 'number') u.searchParams.set('amount', String(extra.amount));
      if (extra?.currency) u.searchParams.set('currency', extra.currency);
      return u.toString();
    } catch {
      return null;
    }
  };

  const heroCheckoutHref = buildCheckoutHref();
  const selectedCheckoutHref = buildCheckoutHref({
    rankId: selectedRank?.id,
    username: playerCheck.state === 'found' ? playerCheck.username : username.trim() || undefined,
    amount: selectedRank?.price,
    currency: selectedRank?.currency,
  });
  const activeOrderCheckoutHref = activeOrder
    ? buildCheckoutHref({
        orderId: activeOrder.id,
        rankId: activeOrder.rankId,
        username: activeOrder.username,
        amount: activeOrder.amount,
        currency: activeOrder.currency,
      })
    : null;

  return (
    <div className="site-container py-10 sm:py-14 space-y-8">
      {/* Website Theme Hero Banner */}
      <section className="site-header-bg text-white site-card-radius site-shadow-card overflow-hidden">
        <div className="px-6 sm:px-9 py-7 sm:py-9 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-extrabold uppercase tracking-[0.2em] site-on-dark-accent">
              {config.channelName}
            </p>
            <h1 className="font-poster text-4xl sm:text-5xl font-extrabold uppercase tracking-wide leading-none">
              {storePageTitle}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 border border-white/20 text-xs font-bold uppercase tracking-wider">
              <Sparkles className="w-4 h-4 site-on-dark-accent" />
              Cosmetic Only · Fair Play
            </div>
            {heroCheckoutHref && (
              <a
                href={heroCheckoutHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-[#052E16] text-xs font-extrabold uppercase tracking-wider shadow hover:opacity-90 transition-opacity"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Ranks Checkout
              </a>
            )}
          </div>
        </div>
        <div className="bg-black/20 border-t border-white/10 px-6 sm:px-9 py-3.5 text-xs sm:text-sm site-on-dark-muted flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 site-on-dark-accent shrink-0 mt-0.5" />
          <p>{cosmeticNotice}</p>
        </div>
      </section>

      {remoteStore?.promoCode && (
        <div className="bg-white border-2 site-accent-border rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm site-ink-text">
            <span className="px-2.5 py-0.5 rounded-full site-accent-bg text-white text-[10px] font-extrabold uppercase tracking-wider">
              Live Promo
            </span>
            <span className="font-bold">
              Use code <code className="font-mono font-extrabold px-1.5 py-0.5 rounded site-surface-bg">{remoteStore.promoCode}</code>
              {remoteStore.promoDiscountPercent > 0 ? ` for ${remoteStore.promoDiscountPercent}% off` : ''} at checkout!
            </span>
          </div>
          <button
            type="button"
            onClick={() => void copyText('promo', remoteStore.promoCode)}
            className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border site-ink-soft-border text-xs font-extrabold uppercase"
          >
            {copiedKey === 'promo' ? (
              <Check className="w-3.5 h-3.5 text-emerald-700" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copiedKey === 'promo' ? 'Copied' : 'Copy Code'}
          </button>
        </div>
      )}

      {!storeEnabled ? (
        <div className="bg-white border site-ink-soft-border site-card-radius site-shadow-card p-10 text-center space-y-2">
          <ShoppingBag className="w-9 h-9 mx-auto site-accent-text" />
          <h2 className="font-poster text-2xl font-extrabold uppercase site-ink-text">
            Store Temporarily Paused
          </h2>
          <p className="text-sm site-ink-muted">
            Staff have paused the store from the Admin Panel. Please check back soon.
          </p>
        </div>
      ) : loading ? (
        <div className="bg-white border site-ink-soft-border site-card-radius p-10 text-center text-sm font-bold site-ink-muted">
          Loading cosmetic ranks...
        </div>
      ) : ranks.length === 0 ? (
        <div className="bg-white border site-ink-soft-border site-card-radius site-shadow-card p-10 text-center space-y-5">
          <ShoppingBag className="w-9 h-9 mx-auto site-accent-text" />
          <div className="space-y-1.5">
            <h2 className="font-poster text-3xl font-extrabold uppercase site-ink-text">
              {remoteStore?.storeName || 'Tamil Ulagam Rank Store'}
            </h2>
            <p className="text-sm site-ink-muted max-w-md mx-auto">
              Browse VIP, MVP, LEGEND, and ULAGAM+ ranks and complete checkout directly on the
              official rank store.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {heroCheckoutHref && (
              <a
                href={heroCheckoutHref}
                target="_blank"
                rel="noopener noreferrer"
                className="site-accent-bg text-white inline-flex items-center gap-2 px-6 py-3 rounded-full text-xs sm:text-sm font-extrabold uppercase tracking-wider shadow-md hover:opacity-95"
              >
                <ExternalLink className="w-4 h-4" />
                Checkout on Rank Store
              </a>
            )}
            <a
              href={`${remoteStore?.storeUrl || 'https://tamilulagamsmpranks.vercel.app'}/ranks`}
              target="_blank"
              rel="noopener noreferrer"
              className="site-deep-btn inline-flex items-center gap-2 px-6 py-3 rounded-full text-xs sm:text-sm font-extrabold uppercase tracking-wider"
            >
              Browse All Ranks
            </a>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Rank Catalog */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {ranks.map((rank) => {
              const selected = rank.id === selectedRankId;
              const badge = RANK_TIER_BADGE[rank.icon] || RANK_TIER_BADGE['tu:rank_1'];
              return (
                <button
                  key={rank.id}
                  type="button"
                  onClick={() => {
                    setSelectedRankId(rank.id);
                    setActiveOrder(null);
                    setOrderError(null);
                  }}
                  className={`text-left cursor-pointer rounded-3xl p-5 sm:p-6 border-2 transition-all flex flex-col justify-between gap-5 ${
                    selected
                      ? 'bg-white site-accent-border site-shadow-card -translate-y-0.5'
                      : 'bg-white/90 site-ink-soft-border hover:bg-white hover:-translate-y-0.5'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`inline-flex items-center justify-center w-10 h-10 rounded-xl border font-poster text-xl font-extrabold ${badge.style}`}
                      >
                        {badge.label}
                      </span>
                      <span className="font-poster text-3xl font-extrabold site-accent-text tabular-nums leading-none">
                        {rank.currency} {rank.price}
                      </span>
                    </div>
                    <div>
                      <h2 className="font-poster text-2xl font-extrabold uppercase site-ink-text tracking-wide">
                        {rank.name}
                      </h2>
                      {rank.prefix && (
                        <span className="mt-1 inline-block px-2.5 py-0.5 rounded-full site-surface-bg site-ink-text font-mono text-[11px] font-bold">
                          {rank.prefix}
                        </span>
                      )}
                    </div>
                    <ul className="space-y-1.5 text-xs sm:text-sm site-ink-muted">
                      {rank.perks.map((perk, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <Crown className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-1" />
                          <span>{perk}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div
                    className={`w-full text-center py-2.5 rounded-full text-xs font-extrabold uppercase tracking-wider transition-colors ${
                      selected
                        ? 'site-accent-bg text-white'
                        : 'site-surface-bg site-ink-text'
                    }`}
                  >
                    {selected ? 'Selected' : 'Select Rank'}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Order & Own Payment Gateway Checkout */}
          <div className="lg:col-span-5 bg-white border site-ink-soft-border site-card-radius site-shadow-card overflow-hidden">
            <div className="site-header-bg text-white px-6 py-4 flex items-center justify-between gap-2">
              <h2 className="font-poster text-xl font-extrabold uppercase tracking-wider flex items-center gap-2">
                <Wallet className="w-5 h-5 site-on-dark-accent" />
                {activeOrder ? gateway.displayName : 'Order Summary'}
              </h2>
              {activeOrder && (
                <span className="font-mono text-[11px] site-on-dark-muted">{activeOrder.id}</span>
              )}
            </div>

            <div className="p-6 space-y-5">
              {/* STEP 1: Select player & create server-priced order */}
              {!activeOrder ? (
                <>
                  {selectedRank && (
                    <div className="site-surface-bg border site-ink-soft-border rounded-2xl p-4 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-extrabold uppercase site-ink-muted">
                          Selected Rank
                        </p>
                        <p className="font-poster text-2xl font-extrabold uppercase site-ink-text">
                          {selectedRank.name}
                        </p>
                        <p className="text-[11px] font-mono site-ink-muted">
                          Group: {selectedRank.luckpermsGroup}
                        </p>
                      </div>
                      <p className="font-poster text-3xl font-extrabold site-accent-text tabular-nums">
                        {selectedRank.currency} {selectedRank.price}
                      </p>
                    </div>
                  )}

                  <form onSubmit={(e) => void handleCheckPlayer(e)} className="space-y-2">
                    <label
                      htmlFor="store-mc-username"
                      className="block text-xs font-extrabold uppercase tracking-wider site-ink-text"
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
                        }}
                        placeholder="e.g. TamilBuilder"
                        className="flex-1 min-w-0 rounded-xl border site-ink-soft-border bg-white px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                      <button
                        type="submit"
                        disabled={playerCheck.state === 'checking'}
                        className="site-deep-btn cursor-pointer px-4 py-2.5 rounded-xl text-xs font-extrabold uppercase tracking-wider disabled:opacity-60"
                      >
                        Verify
                      </button>
                    </div>
                    <p className="text-[11px] site-ink-muted">
                      Must match a player who has joined the SMP and synced a card.
                    </p>
                  </form>

                  {playerCheck.state === 'found' && (
                    <div className="rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-950 p-3 flex items-center gap-3">
                      <img
                        src={`https://mc-heads.net/avatar/${encodeURIComponent(playerCheck.uuid)}/48`}
                        alt={playerCheck.username}
                        className="w-10 h-10 rounded-xl border border-emerald-300"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-extrabold flex items-center gap-1.5">
                          <UserCheck className="w-4 h-4 text-emerald-700" />
                          Verified Player: {playerCheck.username}
                        </p>
                        <p className="text-[10px] font-mono truncate opacity-75">
                          {playerCheck.uuid}
                        </p>
                      </div>
                    </div>
                  )}

                  {playerCheck.state === 'not_found' && (
                    <div className="rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 p-3 text-xs font-semibold flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                      <span>{playerCheck.error}</span>
                    </div>
                  )}

                  {orderError && (
                    <p role="alert" className="text-xs font-bold text-red-700">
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
                    className="site-accent-bg text-white w-full cursor-pointer py-3.5 rounded-full text-xs sm:text-sm font-extrabold uppercase tracking-wider shadow-md hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  >
                    {submitting
                      ? 'Creating Order...'
                      : paymentProvider === 'tu_pay' && checkoutConfigured
                      ? `Proceed to ${gateway.displayName}`
                      : !checkoutConfigured && !allowReserve
                      ? 'Checkout Not Configured'
                      : 'Create Order'}
                  </button>

                  {selectedCheckoutHref && (
                    <a
                      href={selectedCheckoutHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="site-deep-btn w-full inline-flex items-center justify-center gap-2 py-3 rounded-full text-xs font-extrabold uppercase tracking-wider"
                    >
                      <ExternalLink className="w-4 h-4" />
                      Direct Ranks Checkout
                    </a>
                  )}
                </>
              ) : (
                /* STEP 2: Self-hosted Tamil Ulagam Direct Pay Checkout */
                <div className="space-y-4">
                  <div className="site-surface-bg border site-ink-soft-border rounded-2xl p-4 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-extrabold uppercase site-ink-muted">
                        Exact Amount Due
                      </p>
                      <p className="text-xs font-bold site-ink-text">
                        {activeOrder.username} · {activeOrder.rankId}
                      </p>
                    </div>
                    <p className="font-poster text-3xl font-extrabold site-accent-text tabular-nums">
                      {activeOrder.currency} {activeOrder.amount}
                    </p>
                  </div>

                  {/* Status Banners */}
                  {activeOrder.status === 'paid' || activeOrder.status === 'delivered' ? (
                    <div className="rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-950 p-4 space-y-1 text-xs">
                      <p className="font-extrabold flex items-center gap-1.5 text-sm">
                        <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                        Payment Verified ({activeOrder.status})
                      </p>
                      <p>
                        Your cosmetic rank is queued for automatic in-game delivery on{' '}
                        {config.channelName}.
                      </p>
                    </div>
                  ) : activeOrder.paymentReviewStatus === 'awaiting_verification' ? (
                    <div className="rounded-2xl bg-sky-50 border border-sky-300 text-sky-950 p-4 space-y-1.5 text-xs">
                      <p className="font-extrabold flex items-center gap-1.5 text-sm">
                        <Clock className="w-4 h-4 text-sky-700" />
                        Payment Submitted — Awaiting Verification
                      </p>
                      <p>
                        Reference ID:{' '}
                        <strong className="font-mono">{activeOrder.paymentProofRef}</strong>
                      </p>
                      <p className="opacity-80">
                        This page updates automatically once staff approve your payment.
                      </p>
                    </div>
                  ) : (
                    <>
                      {activeOrder.paymentReviewStatus === 'rejected' && (
                        <div className="rounded-2xl bg-red-50 border border-red-300 text-red-900 p-3 text-xs font-semibold">
                          Previous reference rejected: {activeOrder.paymentReviewReason}
                        </div>
                      )}

                      {activeOrderCheckoutHref && (
                        <a
                          href={activeOrderCheckoutHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="site-accent-bg text-white w-full inline-flex items-center justify-center gap-2 py-3 rounded-full text-xs sm:text-sm font-extrabold uppercase tracking-wider shadow hover:opacity-95"
                        >
                          <ExternalLink className="w-4 h-4" />
                          Pay at Ranks Checkout ({activeOrder.currency} {activeOrder.amount})
                        </a>
                      )}

                      {/* Direct Pay Details (QR + UPI ID + Deep Link) */}
                      {paymentProvider === 'tu_pay' && (gateway.upiId || gateway.qrImageUrl) ? (
                        <div className="rounded-2xl border site-ink-soft-border p-4 space-y-4">
                          {gateway.instructions && (
                            <p className="text-xs site-ink-muted leading-relaxed">
                              {gateway.instructions}
                            </p>
                          )}

                          {gateway.qrImageUrl && (
                            <div className="flex flex-col items-center gap-2">
                              <img
                                src={gateway.qrImageUrl}
                                alt="Payment QR Code"
                                className="w-44 h-44 object-contain rounded-2xl border site-ink-soft-border bg-white p-2"
                              />
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold site-ink-muted">
                                <QrCode className="w-3.5 h-3.5" />
                                Scan with GPay, PhonePe, Paytm, or any UPI app
                              </span>
                            </div>
                          )}

                          {gateway.upiId && (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2 rounded-xl site-surface-bg px-3 py-2 border site-ink-soft-border">
                                <div className="min-w-0">
                                  <p className="text-[10px] font-extrabold uppercase site-ink-muted">
                                    UPI ID ({gateway.payeeName})
                                  </p>
                                  <p className="text-xs font-mono font-bold truncate site-ink-text">
                                    {gateway.upiId}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void copyText('upi', gateway.upiId)}
                                  className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border site-ink-soft-border text-[11px] font-bold"
                                >
                                  {copiedKey === 'upi' ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                  {copiedKey === 'upi' ? 'Copied' : 'Copy'}
                                </button>
                              </div>

                              <a
                                href={upiDeepLink}
                                className="site-deep-btn w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-full text-xs font-extrabold uppercase tracking-wider"
                              >
                                <Smartphone className="w-4 h-4" />
                                Open UPI App ({activeOrder.currency} {activeOrder.amount})
                              </a>
                            </div>
                          )}
                        </div>
                      ) : !activeOrderCheckoutHref ? (
                        <div className="rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 p-3 text-xs">
                          Payment details are not set yet. Staff can add UPI ID, QR code, or a Ranks
                          Checkout URL in <strong>Admin Panel → Store &amp; Ranks → Configuration</strong>.
                        </div>
                      ) : null}

                      {/* Submit UTR / Transaction Reference Form */}
                      <form
                        onSubmit={(e) => void handleSubmitPaymentProof(e)}
                        className="space-y-3 pt-1"
                      >
                        <div>
                          <label
                            htmlFor="tu-utr-ref"
                            className="block text-xs font-extrabold uppercase tracking-wider site-ink-text mb-1"
                          >
                            UTR / Transaction Reference ID
                          </label>
                          <input
                            id="tu-utr-ref"
                            type="text"
                            required
                            value={utrRef}
                            onChange={(e) => setUtrRef(e.target.value)}
                            placeholder="e.g. 436129874512"
                            className="w-full rounded-xl border site-ink-soft-border bg-white px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="tu-payer-note"
                            className="block text-[11px] font-bold uppercase site-ink-muted mb-1"
                          >
                            Optional Note (App / Last 4 digits)
                          </label>
                          <input
                            id="tu-payer-note"
                            type="text"
                            value={payerNote}
                            onChange={(e) => setPayerNote(e.target.value)}
                            placeholder="Paid via GPay"
                            className="w-full rounded-xl border site-ink-soft-border bg-white px-3.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                        </div>

                        {proofError && (
                          <p role="alert" className="text-xs font-bold text-red-700">
                            {proofError}
                          </p>
                        )}

                        <button
                          type="submit"
                          disabled={proofLoading || utrRef.trim().length < 6}
                          className="site-accent-bg text-white w-full cursor-pointer py-3 rounded-full text-xs font-extrabold uppercase tracking-wider disabled:opacity-50"
                        >
                          {proofLoading ? 'Submitting...' : 'Submit Payment Proof'}
                        </button>
                      </form>
                    </>
                  )}

                  {gateway.supportNote && (
                    <p className="text-[11px] site-ink-muted text-center">{gateway.supportNote}</p>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setActiveOrder(null);
                      setProofError(null);
                    }}
                    className="w-full cursor-pointer text-xs font-bold uppercase site-ink-muted hover:site-ink-text"
                  >
                    ← Start Another Order
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
