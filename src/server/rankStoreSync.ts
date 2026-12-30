import type { TuRankIcon } from './tuPluginCrypto.js';
import { isDisallowedLuckPermsGroup } from './tuPluginCrypto.js';
import type { TuPluginStore } from './tuPluginStore.js';

export const REMOTE_RANK_STORE_ORIGIN = 'https://tamilulagamsmpranks.vercel.app';
export const REMOTE_RANK_STORE_CHECKOUT_URL = `${REMOTE_RANK_STORE_ORIGIN}/checkout`;
export const REMOTE_RANK_STORE_FIRESTORE_DOC_URL =
  'https://firestore.googleapis.com/v1/projects/tamilulagamsmp27/databases/ai-studio-rank-54c2b3ce-c76a-4d42-aebf-89bf84b836be/documents/recruitment_config/global';

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

function decodeFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val) return null;
  if (val.stringValue !== undefined) return val.stringValue;
  if (val.integerValue !== undefined) return Number(val.integerValue);
  if (val.doubleValue !== undefined) return Number(val.doubleValue);
  if (val.booleanValue !== undefined) return Boolean(val.booleanValue);
  if (val.arrayValue) {
    return (val.arrayValue.values || []).map((item) => decodeFirestoreValue(item));
  }
  if (val.mapValue) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

function currencyCodeFromSymbol(symbol: unknown): string {
  const s = String(symbol || '').trim();
  if (!s || s === '₹' || s.toUpperCase() === 'INR') return 'INR';
  if (s === '$' || s.toUpperCase() === 'USD') return 'USD';
  if (s === '€' || s.toUpperCase() === 'EUR') return 'EUR';
  if (s === '£' || s.toUpperCase() === 'GBP') return 'GBP';
  return /^[A-Za-z]{3,8}$/.test(s) ? s.toUpperCase() : 'INR';
}

function pickRankIcon(idx: number, rawIdOrName: string): TuRankIcon {
  const low = rawIdOrName.toLowerCase();
  if (low.includes('legend') || low.includes('ulagam') || low.includes('supreme')) {
    return 'tu:rank_3';
  }
  if (low.includes('mvp') || low.includes('hero') || low.includes('pro')) {
    return 'tu:rank_2';
  }
  if (idx % 3 === 1) return 'tu:rank_2';
  if (idx % 3 === 2) return 'tu:rank_3';
  return 'tu:rank_1';
}

export interface RemoteStoreMetadata {
  storeUrl: string;
  checkoutUrl: string;
  storeName: string;
  currency: string;
  promoCode: string;
  promoDiscountPercent: number;
  upiId: string;
  paymentInstructions: string;
  supportDiscordUrl: string;
  remoteUpdatedAt: string | null;
  remoteRanksCount: number;
  lastSyncedAt: string;
}

export interface RemoteRankItem {
  id: string;
  name: string;
  price: number;
  currency: string;
  perks: string[];
  icon: TuRankIcon;
  luckpermsGroup: string;
  prefix: string;
  sortOrder: number;
  active: boolean;
}

let cachedMeta: RemoteStoreMetadata | null = null;
let cachedAtMs = 0;
const REMOTE_CACHE_TTL_MS = 60_000;

export function getCachedRemoteStoreMeta(): RemoteStoreMetadata | null {
  return cachedMeta;
}

export async function fetchRemoteRankStoreData(options?: {
  force?: boolean;
  docUrl?: string;
}): Promise<{
  ok: true;
  meta: RemoteStoreMetadata;
  ranks: RemoteRankItem[];
} | {
  ok: false;
  error: string;
}> {
  const now = Date.now();
  if (!options?.force && cachedMeta && now - cachedAtMs < REMOTE_CACHE_TTL_MS) {
    return { ok: true, meta: cachedMeta, ranks: [] };
  }

  const targetUrl = options?.docUrl || REMOTE_RANK_STORE_FIRESTORE_DOC_URL;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, error: `Remote rank store returned HTTP ${res.status}.` };
    }
    const json = (await res.json()) as {
      updateTime?: string;
      fields?: Record<string, FirestoreValue>;
    };

    const siteCustomization =
      (decodeFirestoreValue(json.fields?.siteCustomization) as Record<string, unknown> | null) ||
      {};
    const storeConfig =
      (siteCustomization.storeConfig as Record<string, unknown> | null) || {};
    const rawRanks = Array.isArray(siteCustomization.storeRanks)
      ? (siteCustomization.storeRanks as Array<Record<string, unknown>>)
      : [];

    const currency = currencyCodeFromSymbol(storeConfig.currencySymbol);
    const ranks: RemoteRankItem[] = [];

    for (let i = 0; i < rawRanks.length; i++) {
      const r = rawRanks[i];
      if (!r || typeof r !== 'object') continue;
      const name = String(r.name || r.title || '').trim();
      if (!name) continue;

      const rawId = String(r.id || name)
        .trim()
        .toLowerCase()
        .replace(/\+/g, '_plus')
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 36);
      if (!rawId) continue;

      const rawGroup = String(r.luckpermsGroup || rawId)
        .trim()
        .toLowerCase()
        .replace(/\+/g, '-plus')
        .replace(/[^a-z0-9._-]+/g, '-')
        .slice(0, 48);
      if (!rawGroup || isDisallowedLuckPermsGroup(rawGroup)) {
        // Never import staff or default LuckPerms groups automatically
        continue;
      }

      const rawPrice = Number(r.price);
      const price = Number.isFinite(rawPrice) && rawPrice >= 0 ? Math.round(rawPrice * 100) / 100 : 0;

      const perksSource = Array.isArray(r.perks)
        ? r.perks
        : Array.isArray(r.features)
          ? r.features
          : [];
      const perks = perksSource
        .map((p) => {
          if (typeof p === 'string') return p.trim();
          if (p && typeof p === 'object') {
            const o = p as Record<string, unknown>;
            return String(o.label || o.title || o.text || '').trim();
          }
          return '';
        })
        .filter(Boolean)
        .slice(0, 20);

      const prefix = String(r.chatPrefix || r.prefix || `[${name.toUpperCase()}]`).trim().slice(0, 64);
      const active = r.active !== false;
      const sortOrder =
        typeof r.sortOrder === 'number' && Number.isFinite(r.sortOrder)
          ? Math.round(r.sortOrder)
          : (i + 1) * 10;

      ranks.push({
        id: rawId,
        name: name.slice(0, 60),
        price,
        currency,
        perks,
        icon: pickRankIcon(i, `${rawId} ${name}`),
        luckpermsGroup: rawGroup,
        prefix,
        sortOrder,
        active,
      });
    }

    const meta: RemoteStoreMetadata = {
      storeUrl: REMOTE_RANK_STORE_ORIGIN,
      checkoutUrl: REMOTE_RANK_STORE_CHECKOUT_URL,
      storeName: String(storeConfig.storeName || 'Tamil Ulagam Rank Store').trim().slice(0, 80),
      currency,
      promoCode: String(storeConfig.promoCode || '').trim().toUpperCase().slice(0, 32),
      promoDiscountPercent:
        typeof storeConfig.promoDiscountPercent === 'number' &&
        Number.isFinite(storeConfig.promoDiscountPercent)
          ? Math.max(0, Math.min(90, storeConfig.promoDiscountPercent))
          : 0,
      upiId: String(storeConfig.upiId || '').trim().slice(0, 100),
      paymentInstructions: String(storeConfig.paymentInstructions || '').trim().slice(0, 500),
      supportDiscordUrl: String(storeConfig.supportDiscordUrl || '').trim().slice(0, 200),
      remoteUpdatedAt: typeof json.updateTime === 'string' ? json.updateTime : null,
      remoteRanksCount: ranks.length,
      lastSyncedAt: new Date().toISOString(),
    };

    cachedMeta = meta;
    cachedAtMs = now;
    return { ok: true, meta, ranks };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Remote rank store request timed out.'
        : 'Could not reach tamilulagamsmpranks.vercel.app.';
    return { ok: false, error: msg };
  } finally {
    clearTimeout(timeout);
  }
}

export async function syncRanksFromRemoteStore(
  store: TuPluginStore,
  actor: string
): Promise<
  | {
      ok: true;
      meta: RemoteStoreMetadata;
      syncedRanksCount: number;
      skippedCount: number;
      message: string;
    }
  | { ok: false; error: string }
> {
  const fetched = await fetchRemoteRankStoreData({ force: true });
  if (!fetched.ok) return fetched;

  let syncedRanksCount = 0;
  let skippedCount = 0;
  for (const r of fetched.ranks) {
    const res = store.upsertRank(
      {
        id: r.id,
        name: r.name,
        price: r.price,
        currency: r.currency,
        perks: r.perks,
        icon: r.icon,
        luckpermsGroup: r.luckpermsGroup,
        prefix: r.prefix,
        sortOrder: r.sortOrder,
        active: r.active,
      },
      actor
    );
    if (res.ok) syncedRanksCount += 1;
    else skippedCount += 1;
  }

  // Safely mirror non-secret public store settings from remote rank store
  const current = store.getSettings();
  const settingsPatch: Record<string, unknown> = {
    defaultCurrency: fetched.meta.currency || current.defaultCurrency,
    externalCheckoutUrl: current.externalCheckoutUrl || REMOTE_RANK_STORE_CHECKOUT_URL,
  };
  if (fetched.meta.upiId) {
    settingsPatch.gatewayUpiId = fetched.meta.upiId;
  }
  if (fetched.meta.paymentInstructions) {
    settingsPatch.gatewayInstructions = fetched.meta.paymentInstructions;
  }
  if (fetched.meta.storeName) {
    settingsPatch.gatewayDisplayName = fetched.meta.storeName;
  }
  store.updateAdminConfig({ settings: settingsPatch as Partial<typeof current> }, actor);

  const message =
    syncedRanksCount > 0
      ? `Synced ${syncedRanksCount} rank(s) and store settings from tamilulagamsmpranks.vercel.app.`
      : `Connected to tamilulagamsmpranks.vercel.app and synced store settings${
          fetched.meta.promoCode ? ` (Promo: ${fetched.meta.promoCode} ${fetched.meta.promoDiscountPercent}% off)` : ''
        }${fetched.meta.upiId ? ' + UPI ID' : ''}. No published ranks are in that store's catalog yet.`;

  return {
    ok: true,
    meta: fetched.meta,
    syncedRanksCount,
    skippedCount,
    message,
  };
}
