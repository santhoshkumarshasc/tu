import crypto from 'crypto';
import path from 'path';
import { getServerDataDir, readResilientJson, writeResilientJson } from './resilientStore.js';
import {
  ALLOWED_RANK_ICONS,
  MAX_CACHED_NONCES,
  NONCE_TTL_MS,
  computeRanksETag,
  hashAdminPasswordScrypt,
  isDisallowedLuckPermsGroup,
  type TuRankIcon,
} from './tuPluginCrypto.js';

export type TuPaymentProvider =
  | 'tu_pay'
  | 'none'
  | 'razorpay'
  | 'stripe'
  | 'paypal'
  | 'cashfree'
  | 'custom_hmac';

export interface TuRuntimeSettings {
  storeEnabled: boolean;
  defaultCurrency: string;
  cosmeticNoticeText: string;
  paymentProvider: TuPaymentProvider;
  allowOrdersWhenCheckoutPending: boolean;
  gatewayDisplayName: string;
  gatewayUpiId: string;
  gatewayPayeeName: string;
  gatewayQrImageUrl: string;
  gatewayInstructions: string;
  gatewaySupportNote: string;
  externalCheckoutUrl: string;
  baseApiUrl: string;
  livePollSeconds: number;
  liveStaleSeconds: number;
  idVerifyRateLimitPerMin: number;
  playerCardRateLimitPerMin: number;
  maxFailureAttempts: number;
  storePageTitle: string;
  idPageTitle: string;
  cardPageTitle: string;
  showStoreNav: boolean;
  showCardNav: boolean;
  showIdNav: boolean;
  showLiveStripOnHome: boolean;
}

export interface TuStoredSecrets {
  pluginSigningSecret: string | null;
  idCodePepper: string | null;
  adminPasswordHash: string | null;
  adminSessionSecret: string | null;
  paymentWebhookSecret: string | null;
}

export interface TuSecretStatus {
  configured: boolean;
  source: 'admin_panel' | 'env' | 'unset';
  preview: string;
}

export interface TuPublicConfig {
  storeEnabled: boolean;
  defaultCurrency: string;
  cosmeticNoticeText: string;
  paymentProvider: TuPaymentProvider;
  checkoutConfigured: boolean;
  allowOrdersWhenCheckoutPending: boolean;
  gatewayDisplayName: string;
  gatewayUpiId: string;
  gatewayPayeeName: string;
  gatewayQrImageUrl: string;
  gatewayInstructions: string;
  gatewaySupportNote: string;
  externalCheckoutUrl: string;
  livePollSeconds: number;
  liveStaleSeconds: number;
  storePageTitle: string;
  idPageTitle: string;
  cardPageTitle: string;
  showStoreNav: boolean;
  showCardNav: boolean;
  showIdNav: boolean;
  showLiveStripOnHome: boolean;
}

export const DEFAULT_TU_RUNTIME_SETTINGS: TuRuntimeSettings = {
  storeEnabled: true,
  defaultCurrency: 'INR',
  cosmeticNoticeText:
    'All ranks are strictly cosmetic (chat prefixes, supporter badge, and card flair). No gameplay advantages are sold. Prices are enforced strictly by the server.',
  paymentProvider: 'tu_pay',
  allowOrdersWhenCheckoutPending: true,
  gatewayDisplayName: 'Tamil Ulagam Direct Pay',
  gatewayUpiId: '',
  gatewayPayeeName: 'Tamil Ulagam SMP',
  gatewayQrImageUrl: '',
  gatewayInstructions:
    'Scan the QR code or pay using the UPI ID with the exact amount shown. Enter your 12-digit UTR / Transaction ID below so staff can verify and activate your cosmetic rank.',
  gatewaySupportNote: 'Need help with a payment? Share your Order ID with staff on Discord.',
  externalCheckoutUrl: 'https://tamilulagamsmpranks.vercel.app/checkout',
  baseApiUrl: 'https://tamilulagamsmp.fun',
  livePollSeconds: 10,
  liveStaleSeconds: 30,
  idVerifyRateLimitPerMin: 15,
  playerCardRateLimitPerMin: 30,
  maxFailureAttempts: 5,
  storePageTitle: 'Cosmetic Rank Store',
  idPageTitle: 'Player ID Verification',
  cardPageTitle: 'Public Player Card',
  showStoreNav: true,
  showCardNav: true,
  showIdNav: false,
  showLiveStripOnHome: true,
};

export type TuOrderStatus = 'pending' | 'paid' | 'delivered' | 'failed' | 'revoked';
export type TuPaymentReviewStatus = 'none' | 'awaiting_verification' | 'approved' | 'rejected';

export interface TuRankRecord {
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
  deleted: boolean;
  updatedAt: string;
  createdAt: string;
}

export interface TuPluginRankDto {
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

export interface TuOrderRecord {
  id: string;
  minecraftUuid: string;
  username: string;
  rankId: string;
  luckpermsGroup: string;
  amount: number;
  currency: string;
  status: TuOrderStatus;
  providerRef: string | null;
  paymentReviewStatus?: TuPaymentReviewStatus;
  paymentProofRef?: string | null;
  payerNote?: string | null;
  paymentSubmittedAt?: string | null;
  paymentReviewReason?: string | null;
  webhookEvents: string[];
  failureCount: number;
  lastFailureReason: string | null;
  deliveredAt: string | null;
  revokedAt: string | null;
  revokedConfirmedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TuPluginOrderDto {
  id: string;
  minecraftUuid: string;
  username: string;
  rankId: string;
  luckpermsGroup: string;
  status: 'paid' | 'revoked';
}

export interface TuSnapshotTopEntry {
  position: number;
  name: string;
  uuid: string | null;
  value: string | number | null;
}

export interface TuSnapshotSupporter {
  name: string;
  uuid: string | null;
}

export interface TuLiveSnapshot {
  sentAt: string | null;
  updatedAt: string | null;
  online: number;
  maxPlayers: number;
  tps: number | null;
  top3: TuSnapshotTopEntry[];
  supporters: TuSnapshotSupporter[];
}

export interface TuCardStats {
  kills: number;
  deaths: number;
  kd: number;
  blocks: number;
  mobs: number;
  balance: number;
  lastSeen: string;
}

export interface TuCardWarp {
  name: string;
  visits: number;
}

export interface TuCardSocial {
  platform: string;
  url: string;
}

export interface TuPlayerCardRecord {
  uuid: string;
  name: string;
  id: string;
  rank: string;
  joined: string;
  playtime: string;
  discordLinked: boolean;
  supporter: boolean;
  stats: TuCardStats | null;
  statsHidden: boolean;
  profileHidden: boolean;
  revoked: boolean;
  warps: TuCardWarp[];
  social: TuCardSocial[];
  codeHash?: string | null;
  updatedAt: string;
}

export interface TuAdminCardDto {
  uuid: string;
  cardId: string;
  id: string;
  name: string;
  rank: string;
  joined: string;
  playtime: string;
  discordLinked: boolean;
  supporter: boolean;
  stats: TuCardStats | null;
  statsHidden: boolean;
  profileHidden: boolean;
  revoked: boolean;
  warps: TuCardWarp[];
  social: TuCardSocial[];
  updatedAt: string;
}

export interface TuAdminAuditEntry {
  id: string;
  actor: string;
  action: string;
  targetType: 'rank' | 'order' | 'auth' | 'webhook' | 'config' | 'card';
  targetId: string;
  detail: string;
  createdAt: string;
}

export interface TuPluginStoreData {
  version: 1;
  ranks: TuRankRecord[];
  orders: TuOrderRecord[];
  snapshot: TuLiveSnapshot | null;
  cards: TuPlayerCardRecord[];
  usedNonces: Record<string, number>;
  auditLogs: TuAdminAuditEntry[];
  settings: TuRuntimeSettings;
  secrets: TuStoredSecrets;
}

const DEFAULT_STORE_PATH = () => path.join(getServerDataDir(), 'tu-plugin-store.json');

function createEmptySecrets(): TuStoredSecrets {
  return {
    pluginSigningSecret: null,
    idCodePepper: null,
    adminPasswordHash: null,
    adminSessionSecret: null,
    paymentWebhookSecret: null,
  };
}

function createEmptyStore(): TuPluginStoreData {
  return {
    version: 1,
    ranks: [],
    orders: [],
    snapshot: null,
    cards: [],
    usedNonces: {},
    auditLogs: [],
    settings: { ...DEFAULT_TU_RUNTIME_SETTINGS },
    secrets: createEmptySecrets(),
  };
}

function maskPreview(val: string | null | undefined): string {
  if (!val) return '';
  const clean = val.trim();
  if (!clean) return '';
  if (clean.startsWith('scrypt$')) return 'scrypt$••••••••';
  if (clean.length <= 8) return '••••••••';
  return `••••••${clean.slice(-4)}`;
}

function sanitizeHttpsUrl(rawUrl: string): string | null {
  try {
    const trimmed = rawUrl.trim();
    if (!/^https:\/\//i.test(trimmed)) return null;
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString().slice(0, 300);
    }
    return null;
  } catch {
    return null;
  }
}

export class TuPluginStore {
  private readonly filePath: string;
  private data: TuPluginStoreData;
  private lastLocalSaveOk = true;

  constructor(customFilePath?: string) {
    this.filePath = customFilePath || DEFAULT_STORE_PATH();
    this.data = this.load();
  }

  wasLastSaveSuccessful(): boolean {
    return this.lastLocalSaveOk;
  }

  private load(): TuPluginStoreData {
    const result = readResilientJson<Partial<TuPluginStoreData>>(this.filePath);
    if (!result.ok || !result.data) {
      return createEmptyStore();
    }
    const raw = result.data;
    return {
      version: 1,
      ranks: Array.isArray(raw.ranks) ? raw.ranks : [],
      orders: Array.isArray(raw.orders) ? raw.orders : [],
      snapshot: raw.snapshot && typeof raw.snapshot === 'object' ? raw.snapshot : null,
      cards: Array.isArray(raw.cards) ? raw.cards : [],
      usedNonces: raw.usedNonces && typeof raw.usedNonces === 'object' ? raw.usedNonces : {},
      auditLogs: Array.isArray(raw.auditLogs) ? raw.auditLogs : [],
      settings: {
        ...DEFAULT_TU_RUNTIME_SETTINGS,
        ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}),
      },
      secrets: {
        ...createEmptySecrets(),
        ...(raw.secrets && typeof raw.secrets === 'object' ? raw.secrets : {}),
      },
    };
  }

  // ==================== ADMIN-MANAGED CONFIG & SECRETS ====================

  getSettings(): TuRuntimeSettings {
    return { ...DEFAULT_TU_RUNTIME_SETTINGS, ...this.data.settings };
  }

  getEffectivePluginSigningSecret(): string {
    const stored = (this.data.secrets.pluginSigningSecret || '').trim();
    if (stored) return stored;
    return (
      process.env.PLUGIN_SHARED_SECRET ||
      process.env.TU_PLUGIN_SIGNING_SECRET ||
      process.env.MINECRAFT_PLUGIN_SECRET ||
      ''
    ).trim();
  }

  getEffectiveIdCodePepper(): string {
    const stored = (this.data.secrets.idCodePepper || '').trim();
    if (stored) return stored;
    return (process.env.TU_ID_CODE_PEPPER || '').trim();
  }

  getEffectiveAdminPasswordHash(): string {
    const stored = (this.data.secrets.adminPasswordHash || '').trim();
    if (stored) return stored;
    return (process.env.TU_ADMIN_PASSWORD_HASH || '').trim();
  }

  getEffectiveAdminSessionSecret(): string {
    const stored = (this.data.secrets.adminSessionSecret || '').trim();
    if (stored) return stored;
    return (process.env.TU_ADMIN_SESSION_SECRET || '').trim();
  }

  getEffectivePaymentWebhookSecret(): string {
    const stored = (this.data.secrets.paymentWebhookSecret || '').trim();
    if (stored) return stored;
    return (process.env.TU_PAYMENT_WEBHOOK_SECRET || '').trim();
  }

  isCheckoutConfigured(): boolean {
    const s = this.getSettings();
    if (s.paymentProvider === 'tu_pay') {
      return Boolean(
        s.gatewayUpiId.trim() ||
          s.gatewayQrImageUrl.trim() ||
          s.externalCheckoutUrl.trim()
      );
    }
    return (
      s.paymentProvider !== 'none' &&
      this.getEffectivePaymentWebhookSecret().length >= 12
    );
  }

  getPublicConfig(): TuPublicConfig {
    const s = this.getSettings();
    return {
      storeEnabled: s.storeEnabled,
      defaultCurrency: s.defaultCurrency,
      cosmeticNoticeText: s.cosmeticNoticeText,
      paymentProvider: s.paymentProvider,
      checkoutConfigured: this.isCheckoutConfigured(),
      allowOrdersWhenCheckoutPending: s.allowOrdersWhenCheckoutPending,
      gatewayDisplayName: s.gatewayDisplayName,
      gatewayUpiId: s.gatewayUpiId,
      gatewayPayeeName: s.gatewayPayeeName,
      gatewayQrImageUrl: s.gatewayQrImageUrl,
      gatewayInstructions: s.gatewayInstructions,
      gatewaySupportNote: s.gatewaySupportNote,
      externalCheckoutUrl: s.externalCheckoutUrl,
      livePollSeconds: s.livePollSeconds,
      liveStaleSeconds: s.liveStaleSeconds,
      storePageTitle: s.storePageTitle,
      idPageTitle: s.idPageTitle,
      cardPageTitle: s.cardPageTitle,
      showStoreNav: s.showStoreNav,
      showCardNav: s.showCardNav,
      showIdNav: s.showIdNav,
      showLiveStripOnHome: s.showLiveStripOnHome,
    };
  }

  getAdminConfigView(): {
    settings: TuRuntimeSettings;
    checkoutConfigured: boolean;
    secrets: Record<keyof TuStoredSecrets, TuSecretStatus>;
  } {
    const buildStatus = (storedVal: string | null, envVal: string): TuSecretStatus => {
      if (storedVal && storedVal.trim()) {
        return { configured: true, source: 'admin_panel', preview: maskPreview(storedVal) };
      }
      if (envVal && envVal.trim()) {
        return { configured: true, source: 'env', preview: maskPreview(envVal) };
      }
      return { configured: false, source: 'unset', preview: '' };
    };

    return {
      settings: this.getSettings(),
      checkoutConfigured: this.isCheckoutConfigured(),
      secrets: {
        pluginSigningSecret: buildStatus(
          this.data.secrets.pluginSigningSecret,
          process.env.PLUGIN_SHARED_SECRET ||
            process.env.TU_PLUGIN_SIGNING_SECRET ||
            process.env.MINECRAFT_PLUGIN_SECRET ||
            ''
        ),
        idCodePepper: buildStatus(
          this.data.secrets.idCodePepper,
          process.env.TU_ID_CODE_PEPPER || ''
        ),
        adminPasswordHash: buildStatus(
          this.data.secrets.adminPasswordHash,
          process.env.TU_ADMIN_PASSWORD_HASH || ''
        ),
        adminSessionSecret: buildStatus(
          this.data.secrets.adminSessionSecret,
          process.env.TU_ADMIN_SESSION_SECRET || ''
        ),
        paymentWebhookSecret: buildStatus(
          this.data.secrets.paymentWebhookSecret,
          process.env.TU_PAYMENT_WEBHOOK_SECRET || ''
        ),
      },
    };
  }

  updateAdminConfig(
    input: {
      settings?: Partial<TuRuntimeSettings>;
      secrets?: Partial<{
        pluginSigningSecret: string;
        idCodePepper: string;
        adminPassword: string;
        adminSessionSecret: string;
        paymentWebhookSecret: string;
      }>;
    },
    actor: string
  ): ReturnType<TuPluginStore['getAdminConfigView']> {
    const changed: string[] = [];

    if (input.settings) {
      const next: TuRuntimeSettings = { ...this.getSettings() };
      for (const [k, v] of Object.entries(input.settings)) {
        if (v !== undefined && k in DEFAULT_TU_RUNTIME_SETTINGS) {
          const normalized =
            k === 'baseApiUrl' && typeof v === 'string'
              ? v.trim().replace(/\/+$/, '')
              : k === 'defaultCurrency' && typeof v === 'string'
                ? v.trim().toUpperCase()
                : v;
          (next as unknown as Record<string, unknown>)[k] = normalized;
          changed.push(k);
        }
      }
      this.data.settings = next;
    }

    if (input.secrets) {
      if (typeof input.secrets.pluginSigningSecret === 'string' && input.secrets.pluginSigningSecret.trim()) {
        this.data.secrets.pluginSigningSecret = input.secrets.pluginSigningSecret.trim();
        changed.push('pluginSigningSecret');
      }
      if (typeof input.secrets.idCodePepper === 'string' && input.secrets.idCodePepper.trim()) {
        this.data.secrets.idCodePepper = input.secrets.idCodePepper.trim();
        changed.push('idCodePepper');
      }
      if (typeof input.secrets.adminPassword === 'string' && input.secrets.adminPassword.trim()) {
        // Hash immediately with scrypt; plaintext password is never persisted or logged
        this.data.secrets.adminPasswordHash = hashAdminPasswordScrypt(input.secrets.adminPassword);
        changed.push('adminPasswordHash');
      }
      if (typeof input.secrets.adminSessionSecret === 'string' && input.secrets.adminSessionSecret.trim()) {
        this.data.secrets.adminSessionSecret = input.secrets.adminSessionSecret.trim();
        changed.push('adminSessionSecret');
      }
      if (typeof input.secrets.paymentWebhookSecret === 'string' && input.secrets.paymentWebhookSecret.trim()) {
        this.data.secrets.paymentWebhookSecret = input.secrets.paymentWebhookSecret.trim();
        changed.push('paymentWebhookSecret');
      }
    }

    if (changed.length > 0) {
      this.appendAudit({
        actor,
        action: 'config.update',
        targetType: 'config',
        targetId: 'global',
        detail: `Updated settings/keys: ${changed.join(', ')}`,
      });
    } else {
      this.save();
    }

    return this.getAdminConfigView();
  }

  generateAndStoreSecret(
    key: 'pluginSigningSecret' | 'idCodePepper' | 'adminSessionSecret' | 'paymentWebhookSecret',
    actor: string
  ): { secret: string; config: ReturnType<TuPluginStore['getAdminConfigView']> } {
    const generated = crypto.randomBytes(32).toString('hex');
    this.data.secrets[key] = generated;
    this.appendAudit({
      actor,
      action: 'config.generate_secret',
      targetType: 'config',
      targetId: key,
      detail: `Generated new random secret for ${key}`,
    });
    return { secret: generated, config: this.getAdminConfigView() };
  }

  clearStoredSecret(
    key: keyof TuStoredSecrets,
    actor: string
  ): ReturnType<TuPluginStore['getAdminConfigView']> {
    this.data.secrets[key] = null;
    this.appendAudit({
      actor,
      action: 'config.clear_secret',
      targetType: 'config',
      targetId: key,
      detail: `Cleared admin panel override for ${key}`,
    });
    return this.getAdminConfigView();
  }

  revealEffectiveSecret(
    key: 'pluginSigningSecret' | 'idCodePepper' | 'adminSessionSecret' | 'paymentWebhookSecret',
    actor: string
  ): string | null {
    const value =
      key === 'pluginSigningSecret'
        ? this.getEffectivePluginSigningSecret()
        : key === 'idCodePepper'
          ? this.getEffectiveIdCodePepper()
          : key === 'adminSessionSecret'
            ? this.getEffectiveAdminSessionSecret()
            : this.getEffectivePaymentWebhookSecret();
    const clean = value.trim();
    if (!clean) return null;
    this.appendAudit({
      actor,
      action: 'config.secret_revealed',
      targetType: 'config',
      targetId: key,
      detail: `Admin copied secret value for ${key}`,
    });
    return clean;
  }

  getCloudSyncPayload(): {
    settings: TuRuntimeSettings;
    ranks: TuRankRecord[];
  } {
    return {
      settings: this.getSettings(),
      ranks: this.data.ranks.filter((r) => !r.deleted),
    };
  }

  getStoredAdminPasswordHash(): string | null {
    const val = (this.data.secrets.adminPasswordHash || '').trim();
    return val || null;
  }

  hydrateFromCloudSnapshot(
    payload: { settings?: unknown; ranks?: unknown },
    options?: { overwriteLocalSettings?: boolean; overwriteLocalRanks?: boolean }
  ): boolean {
    let changed = false;
    if (payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)) {
      const rawSettings = payload.settings as Partial<TuRuntimeSettings>;
      const hasLocalCustomSettings =
        JSON.stringify(this.getSettings()) !== JSON.stringify(DEFAULT_TU_RUNTIME_SETTINGS);
      if (options?.overwriteLocalSettings || !hasLocalCustomSettings) {
        const next: TuRuntimeSettings = { ...DEFAULT_TU_RUNTIME_SETTINGS };
        for (const [k, v] of Object.entries(rawSettings)) {
          if (v !== undefined && k in DEFAULT_TU_RUNTIME_SETTINGS) {
            (next as unknown as Record<string, unknown>)[k] = v;
          }
        }
        if (JSON.stringify(next) !== JSON.stringify(this.getSettings())) {
          this.data.settings = next;
          changed = true;
        }
      }
    }
    if (Array.isArray(payload.ranks) && (options?.overwriteLocalRanks || this.data.ranks.length === 0)) {
      const validRanks = payload.ranks.filter(
        (r): r is TuRankRecord =>
          Boolean(r && typeof r === 'object' && typeof (r as TuRankRecord).id === 'string' && typeof (r as TuRankRecord).name === 'string')
      );
      if (validRanks.length > 0) {
        this.data.ranks = validRanks;
        changed = true;
      }
    }
    if (changed) {
      this.save();
    }
    return changed;
  }

  hydrateSecretsFromEnvStore(values: Partial<Record<string, string>>): boolean {
    const mapping: Array<[string, keyof TuStoredSecrets]> = [
      ['TU_PLUGIN_SIGNING_SECRET', 'pluginSigningSecret'],
      ['TU_ID_CODE_PEPPER', 'idCodePepper'],
      ['TU_ADMIN_PASSWORD_HASH', 'adminPasswordHash'],
      ['TU_ADMIN_SESSION_SECRET', 'adminSessionSecret'],
      ['TU_PAYMENT_WEBHOOK_SECRET', 'paymentWebhookSecret'],
    ];
    let changed = false;
    for (const [envKey, storeKey] of mapping) {
      const raw = values[envKey];
      if (typeof raw !== 'string' || !raw.trim()) continue;
      if (!this.data.secrets[storeKey]) {
        this.data.secrets[storeKey] = raw.trim();
        changed = true;
      }
    }
    if (changed) {
      this.save();
    }
    return changed;
  }

  private save(): void {
    this.pruneNonces(Date.now());
    const mtime = writeResilientJson(this.filePath, this.data);
    this.lastLocalSaveOk = mtime > 0;
  }

  private pruneNonces(nowMs: number): void {
    const cutoff = nowMs - NONCE_TTL_MS;
    const entries = Object.entries(this.data.usedNonces).filter(([, seenAt]) => seenAt >= cutoff);
    if (entries.length > MAX_CACHED_NONCES) {
      entries.sort((a, b) => b[1] - a[1]);
      entries.length = MAX_CACHED_NONCES;
    }
    const next: Record<string, number> = {};
    for (const [k, v] of entries) {
      next[k] = v;
    }
    this.data.usedNonces = next;
  }

  hasSeenNonce(nonce: string, nowMs: number = Date.now()): boolean {
    const key = nonce.trim().toLowerCase();
    const seenAt = this.data.usedNonces[key];
    if (typeof seenAt !== 'number') return false;
    if (seenAt < nowMs - NONCE_TTL_MS) {
      delete this.data.usedNonces[key];
      return false;
    }
    return true;
  }

  recordNonce(nonce: string, nowMs: number = Date.now()): void {
    this.data.usedNonces[nonce.trim().toLowerCase()] = nowMs;
    this.save();
  }

  appendAudit(entry: Omit<TuAdminAuditEntry, 'id' | 'createdAt'>): TuAdminAuditEntry {
    const full: TuAdminAuditEntry = {
      id: `aud_${crypto.randomBytes(8).toString('hex')}`,
      actor: entry.actor.slice(0, 120),
      action: entry.action.slice(0, 80),
      targetType: entry.targetType,
      targetId: entry.targetId.slice(0, 80),
      detail: entry.detail.slice(0, 320),
      createdAt: new Date().toISOString(),
    };
    this.data.auditLogs.unshift(full);
    if (this.data.auditLogs.length > 500) {
      this.data.auditLogs.length = 500;
    }
    this.save();
    return full;
  }

  listAuditLogs(limit = 100): TuAdminAuditEntry[] {
    return this.data.auditLogs.slice(0, Math.min(Math.max(1, limit), 300));
  }

  // ==================== RANKS ====================

  listPluginRanks(): { ranks: TuPluginRankDto[]; etag: string } {
    const ranks = this.data.ranks
      .filter((r) => !r.deleted)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      .map((r) => ({
        id: r.id,
        name: r.name,
        price: r.price,
        currency: r.currency,
        perks: [...r.perks],
        icon: r.icon,
        luckpermsGroup: r.luckpermsGroup,
        prefix: r.prefix,
        sortOrder: r.sortOrder,
        active: r.active,
      }));
    const etag = computeRanksETag(JSON.stringify({ ranks }));
    return { ranks, etag };
  }

  listActiveStoreRanks(): TuPluginRankDto[] {
    return this.listPluginRanks().ranks.filter((r) => r.active);
  }

  listAdminRanks(): TuRankRecord[] {
    return this.data.ranks
      .filter((r) => !r.deleted)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }

  getRankById(rankId: string): TuRankRecord | null {
    return this.data.ranks.find((r) => r.id === rankId && !r.deleted) || null;
  }

  upsertRank(
    input: {
      id?: string;
      name: string;
      price: number;
      currency: string;
      perks: string[];
      icon: TuRankIcon;
      luckpermsGroup: string;
      prefix: string;
      sortOrder?: number;
      active: boolean;
    },
    actor: string
  ): { ok: true; rank: TuRankRecord } | { ok: false; status: number; error: string } {
    const cleanGroup = input.luckpermsGroup.trim().toLowerCase();
    if (isDisallowedLuckPermsGroup(cleanGroup)) {
      return {
        ok: false,
        status: 400,
        error: `LuckPerms group "${cleanGroup}" is reserved (staff or default groups are refused).`,
      };
    }
    if (!ALLOWED_RANK_ICONS.includes(input.icon)) {
      return {
        ok: false,
        status: 400,
        error: 'Rank icon must be tu:rank_1, tu:rank_2, or tu:rank_3.',
      };
    }
    const price = Number(input.price);
    if (!Number.isFinite(price) || price < 0 || price > 1_000_000) {
      return { ok: false, status: 400, error: 'Price must be a valid non-negative number.' };
    }

    const nowIso = new Date().toISOString();
    const id = (input.id || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') ||
      input.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36) ||
      `rank_${crypto.randomBytes(4).toString('hex')}`;

    const existing = this.data.ranks.find((r) => r.id === id);
    const perks = input.perks
      .map((p) => p.trim())
      .filter(Boolean)
      .slice(0, 20)
      .map((p) => p.slice(0, 140));

    if (existing) {
      existing.name = input.name.trim().slice(0, 60);
      existing.price = Math.round(price * 100) / 100;
      existing.currency = (input.currency || 'INR').trim().toUpperCase().slice(0, 8);
      existing.perks = perks;
      existing.icon = input.icon;
      existing.luckpermsGroup = cleanGroup;
      existing.prefix = input.prefix.trim().slice(0, 64);
      existing.sortOrder =
        typeof input.sortOrder === 'number' && Number.isFinite(input.sortOrder)
          ? Math.round(input.sortOrder)
          : existing.sortOrder;
      existing.active = Boolean(input.active);
      existing.deleted = false;
      existing.updatedAt = nowIso;
      this.appendAudit({
        actor,
        action: 'rank.update',
        targetType: 'rank',
        targetId: existing.id,
        detail: `Updated rank "${existing.name}" (group=${existing.luckpermsGroup}, active=${existing.active})`,
      });
      return { ok: true, rank: existing };
    }

    const maxSort = this.data.ranks
      .filter((r) => !r.deleted)
      .reduce((acc, r) => Math.max(acc, r.sortOrder), 0);

    const created: TuRankRecord = {
      id,
      name: input.name.trim().slice(0, 60),
      price: Math.round(price * 100) / 100,
      currency: (input.currency || 'INR').trim().toUpperCase().slice(0, 8),
      perks,
      icon: input.icon,
      luckpermsGroup: cleanGroup,
      prefix: input.prefix.trim().slice(0, 64),
      sortOrder:
        typeof input.sortOrder === 'number' && Number.isFinite(input.sortOrder)
          ? Math.round(input.sortOrder)
          : maxSort + 10,
      active: Boolean(input.active),
      deleted: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.data.ranks.push(created);
    this.appendAudit({
      actor,
      action: 'rank.create',
      targetType: 'rank',
      targetId: created.id,
      detail: `Created rank "${created.name}" (group=${created.luckpermsGroup}, price=${created.price} ${created.currency})`,
    });
    return { ok: true, rank: created };
  }

  reorderRanks(orderedIds: string[], actor: string): TuRankRecord[] {
    const nowIso = new Date().toISOString();
    let order = 10;
    const seen = new Set<string>();
    for (const id of orderedIds) {
      const rank = this.data.ranks.find((r) => r.id === id && !r.deleted);
      if (rank) {
        rank.sortOrder = order;
        rank.updatedAt = nowIso;
        order += 10;
        seen.add(rank.id);
      }
    }
    for (const rank of this.data.ranks) {
      if (!rank.deleted && !seen.has(rank.id)) {
        rank.sortOrder = order;
        rank.updatedAt = nowIso;
        order += 10;
      }
    }
    this.appendAudit({
      actor,
      action: 'rank.reorder',
      targetType: 'rank',
      targetId: 'all',
      detail: `Reordered ${seen.size} ranks`,
    });
    return this.listAdminRanks();
  }

  deleteRank(id: string, actor: string): boolean {
    const rank = this.data.ranks.find((r) => r.id === id && !r.deleted);
    if (!rank) return false;
    rank.deleted = true;
    rank.active = false;
    rank.updatedAt = new Date().toISOString();
    this.appendAudit({
      actor,
      action: 'rank.delete',
      targetType: 'rank',
      targetId: rank.id,
      detail: `Deleted rank "${rank.name}"`,
    });
    return true;
  }

  // ==================== ORDERS ====================

  createPendingOrder(params: {
    username: string;
    rankId: string;
  }): { ok: true; order: TuOrderRecord; rank: TuRankRecord } | { ok: false; status: number; error: string } {
    const rank = this.data.ranks.find((r) => r.id === params.rankId && !r.deleted && r.active);
    if (!rank) {
      return { ok: false, status: 404, error: 'Selected cosmetic rank is not available.' };
    }
    const card = this.findCardByName(params.username);
    if (!card || card.revoked) {
      return {
        ok: false,
        status: 400,
        error: 'Minecraft player not found in synced server cards. Join the server first before ordering.',
      };
    }

    const nowIso = new Date().toISOString();
    const order: TuOrderRecord = {
      id: `ord_${crypto.randomBytes(6).toString('hex')}`,
      minecraftUuid: card.uuid,
      username: card.name,
      rankId: rank.id,
      luckpermsGroup: rank.luckpermsGroup,
      amount: rank.price,
      currency: rank.currency,
      status: 'pending',
      providerRef: null,
      paymentReviewStatus: 'none',
      paymentProofRef: null,
      payerNote: null,
      paymentSubmittedAt: null,
      paymentReviewReason: null,
      webhookEvents: [],
      failureCount: 0,
      lastFailureReason: null,
      deliveredAt: null,
      revokedAt: null,
      revokedConfirmedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    this.data.orders.unshift(order);
    this.save();
    return { ok: true, order, rank };
  }

  /**
   * Self-hosted Tamil Ulagam Payment Gateway proof submission.
   * Rejects duplicate UTR/transaction references and never marks orders paid directly.
   */
  submitOwnGatewayProof(params: {
    orderId: string;
    transactionRef: string;
    payerNote?: string;
  }): { ok: true; order: TuOrderRecord } | { ok: false; status: number; error: string } {
    const order = this.getOrderById(params.orderId);
    if (!order) return { ok: false, status: 404, error: 'Order not found.' };
    if (order.status !== 'pending') {
      return {
        ok: false,
        status: 409,
        error: `Cannot submit payment proof for order in status "${order.status}".`,
      };
    }
    const cleanRef = params.transactionRef.trim().replace(/\s+/g, '');
    if (!/^[A-Za-z0-9._-]{6,64}$/.test(cleanRef)) {
      return {
        ok: false,
        status: 400,
        error: 'Enter a valid UTR / Transaction ID (6–64 letters or digits).',
      };
    }
    const duplicate = this.data.orders.find(
      (o) =>
        o.id !== order.id &&
        o.paymentProofRef &&
        o.paymentProofRef.toLowerCase() === cleanRef.toLowerCase() &&
        o.paymentReviewStatus !== 'rejected'
    );
    if (duplicate) {
      return {
        ok: false,
        status: 409,
        error: 'This Transaction ID has already been submitted on another order.',
      };
    }

    const nowIso = new Date().toISOString();
    order.paymentProofRef = cleanRef;
    order.payerNote = (params.payerNote || '').trim().slice(0, 160) || null;
    order.paymentReviewStatus = 'awaiting_verification';
    order.paymentReviewReason = null;
    order.paymentSubmittedAt = nowIso;
    order.updatedAt = nowIso;
    this.save();
    return { ok: true, order };
  }

  adminApproveOrderPayment(
    orderId: string,
    actor: string
  ): { ok: true; order: TuOrderRecord } | { ok: false; status: number; error: string } {
    const order = this.getOrderById(orderId);
    if (!order) return { ok: false, status: 404, error: 'Order not found.' };
    if (order.status !== 'pending') {
      return { ok: false, status: 409, error: `Order is already "${order.status}".` };
    }
    const eventId = `tu_pay_approve_${order.id}_${Date.now()}`;
    const applied = this.applyVerifiedWebhookEvent({
      eventId,
      orderId: order.id,
      type: 'payment.paid',
      providerRef: order.paymentProofRef || `manual_${actor.slice(0, 24)}`,
      amountMatchesServer: true,
    });
    if (!applied.ok) return applied;
    applied.order.paymentReviewStatus = 'approved';
    applied.order.paymentReviewReason = null;
    this.appendAudit({
      actor,
      action: 'order.payment_approved',
      targetType: 'order',
      targetId: order.id,
      detail: `Approved payment for ${order.username} (${order.currency} ${order.amount}, ref=${order.paymentProofRef || 'manual'})`,
    });
    return { ok: true, order: applied.order };
  }

  adminRejectOrderPayment(
    orderId: string,
    actor: string,
    reason?: string
  ): { ok: true; order: TuOrderRecord } | { ok: false; status: number; error: string } {
    const order = this.getOrderById(orderId);
    if (!order) return { ok: false, status: 404, error: 'Order not found.' };
    if (order.status !== 'pending') {
      return { ok: false, status: 409, error: `Cannot reject payment for order in status "${order.status}".` };
    }
    order.paymentReviewStatus = 'rejected';
    order.paymentReviewReason = (reason || 'Payment reference could not be verified.').trim().slice(0, 180);
    order.updatedAt = new Date().toISOString();
    this.appendAudit({
      actor,
      action: 'order.payment_rejected',
      targetType: 'order',
      targetId: order.id,
      detail: `Rejected payment for ${order.username}: ${order.paymentReviewReason}`,
    });
    return { ok: true, order };
  }

  getOrderById(orderId: string): TuOrderRecord | null {
    return this.data.orders.find((o) => o.id === orderId) || null;
  }

  /**
   * Provider-agnostic idempotent webhook handler.
   * Marks order paid ONLY on a verified payment event, or revoked on a verified refund event.
   */
  applyVerifiedWebhookEvent(params: {
    eventId: string;
    orderId: string;
    type: 'payment.paid' | 'payment.refunded';
    providerRef?: string | null;
    amountMatchesServer?: boolean;
  }): { ok: true; duplicate: boolean; order: TuOrderRecord } | { ok: false; status: number; error: string } {
    const order = this.getOrderById(params.orderId);
    if (!order) {
      return { ok: false, status: 404, error: 'Order not found.' };
    }
    if (order.webhookEvents.includes(params.eventId)) {
      return { ok: true, duplicate: true, order };
    }
    if (params.type === 'payment.paid' && params.amountMatchesServer === false) {
      return { ok: false, status: 400, error: 'Payment amount mismatch against server price.' };
    }

    const nowIso = new Date().toISOString();
    order.webhookEvents.push(params.eventId);
    if (params.providerRef) {
      order.providerRef = params.providerRef.slice(0, 120);
    }
    if (params.type === 'payment.paid') {
      if (order.status === 'pending' || order.status === 'failed') {
        order.status = 'paid';
        order.failureCount = 0;
        order.lastFailureReason = null;
      }
    } else if (params.type === 'payment.refunded') {
      order.status = 'revoked';
      order.revokedAt = nowIso;
      order.revokedConfirmedAt = null;
    }
    order.updatedAt = nowIso;
    this.appendAudit({
      actor: 'webhook',
      action: params.type === 'payment.paid' ? 'order.webhook_paid' : 'order.webhook_revoked',
      targetType: 'order',
      targetId: order.id,
      detail: `Verified webhook event ${params.eventId} updated status to ${order.status}`,
    });
    return { ok: true, duplicate: false, order };
  }

  listPluginOrders(statuses: Array<'paid' | 'revoked'>): TuPluginOrderDto[] {
    const includePaid = statuses.includes('paid');
    const includeRevoked = statuses.includes('revoked');
    return this.data.orders
      .filter((o) => {
        if (includePaid && o.status === 'paid' && !o.deliveredAt) return true;
        if (includeRevoked && o.status === 'revoked' && !o.revokedConfirmedAt) return true;
        return false;
      })
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((o) => ({
        id: o.id,
        minecraftUuid: o.minecraftUuid,
        username: o.username,
        rankId: o.rankId,
        luckpermsGroup: o.luckpermsGroup,
        status: o.status === 'revoked' ? 'revoked' : 'paid',
      }));
  }

  markOrderDelivered(orderId: string): { ok: true; order: TuOrderRecord; idempotent: boolean } | { ok: false; status: number; error: string } {
    const order = this.getOrderById(orderId);
    if (!order) return { ok: false, status: 404, error: 'Order not found.' };
    if (order.status === 'delivered') {
      return { ok: true, order, idempotent: true };
    }
    if (order.status !== 'paid') {
      return { ok: false, status: 409, error: `Cannot deliver order in status "${order.status}".` };
    }
    const nowIso = new Date().toISOString();
    order.status = 'delivered';
    order.deliveredAt = nowIso;
    order.updatedAt = nowIso;
    this.save();
    return { ok: true, order, idempotent: false };
  }

  markOrderRevokedConfirmed(orderId: string): { ok: true; order: TuOrderRecord; idempotent: boolean } | { ok: false; status: number; error: string } {
    const order = this.getOrderById(orderId);
    if (!order) return { ok: false, status: 404, error: 'Order not found.' };
    if (order.status === 'revoked' && order.revokedConfirmedAt) {
      return { ok: true, order, idempotent: true };
    }
    if (order.status !== 'revoked') {
      return { ok: false, status: 409, error: `Order is not revoked (status="${order.status}").` };
    }
    const nowIso = new Date().toISOString();
    order.revokedConfirmedAt = nowIso;
    order.updatedAt = nowIso;
    this.save();
    return { ok: true, order, idempotent: false };
  }

  markOrderFailedAttempt(
    orderId: string,
    reason: string
  ): { ok: true; order: TuOrderRecord; idempotent: boolean } | { ok: false; status: number; error: string } {
    const order = this.getOrderById(orderId);
    if (!order) return { ok: false, status: 404, error: 'Order not found.' };
    if (order.status === 'delivered' || order.status === 'failed') {
      return { ok: true, order, idempotent: true };
    }
    const nowIso = new Date().toISOString();
    order.failureCount += 1;
    order.lastFailureReason = reason.trim().slice(0, 240) || 'Unknown delivery error';
    const threshold = Math.max(1, this.getSettings().maxFailureAttempts || 5);
    if (order.failureCount >= threshold) {
      order.status = 'failed';
    }
    order.updatedAt = nowIso;
    this.save();
    return { ok: true, order, idempotent: false };
  }

  adminRevokeOrder(orderId: string, actor: string, reason?: string): { ok: true; order: TuOrderRecord } | { ok: false; status: number; error: string } {
    const order = this.getOrderById(orderId);
    if (!order) return { ok: false, status: 404, error: 'Order not found.' };
    const nowIso = new Date().toISOString();
    order.status = 'revoked';
    order.revokedAt = nowIso;
    order.revokedConfirmedAt = null;
    order.updatedAt = nowIso;
    this.appendAudit({
      actor,
      action: 'order.revoke',
      targetType: 'order',
      targetId: order.id,
      detail: `Revoked order for ${order.username} (${order.rankId})${reason ? `: ${reason.slice(0, 120)}` : ''}`,
    });
    return { ok: true, order };
  }

  adminRequeueOrder(orderId: string, actor: string): { ok: true; order: TuOrderRecord } | { ok: false; status: number; error: string } {
    const order = this.getOrderById(orderId);
    if (!order) return { ok: false, status: 404, error: 'Order not found.' };
    if (order.status !== 'failed') {
      return { ok: false, status: 409, error: 'Only failed orders can be requeued.' };
    }
    order.status = 'paid';
    order.failureCount = 0;
    order.lastFailureReason = null;
    order.deliveredAt = null;
    order.updatedAt = new Date().toISOString();
    this.appendAudit({
      actor,
      action: 'order.requeue',
      targetType: 'order',
      targetId: order.id,
      detail: `Requeued failed order for ${order.username} (${order.rankId})`,
    });
    return { ok: true, order };
  }

  listAdminOrders(params: { query?: string; status?: string; limit?: number }): TuOrderRecord[] {
    const q = (params.query || '').trim().toLowerCase();
    const st = (params.status || '').trim().toLowerCase();
    return this.data.orders
      .filter((o) => {
        if (st && st !== 'all') {
          if (st === 'awaiting_verification') {
            if (o.paymentReviewStatus !== 'awaiting_verification') return false;
          } else if (o.status !== st) {
            return false;
          }
        }
        if (q) {
          return (
            o.id.toLowerCase().includes(q) ||
            o.username.toLowerCase().includes(q) ||
            o.rankId.toLowerCase().includes(q) ||
            o.minecraftUuid.toLowerCase().includes(q) ||
            (o.paymentProofRef || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .slice(0, Math.min(Math.max(1, params.limit || 200), 500));
  }

  // ==================== LIVE SNAPSHOT ====================

  saveSnapshot(snapshot: {
    sentAt: string;
    online: number;
    maxPlayers: number;
    tps: number;
    top3: TuSnapshotTopEntry[];
    supporters: TuSnapshotSupporter[];
  }): TuLiveSnapshot {
    const updatedAt = new Date().toISOString();
    const clean: TuLiveSnapshot = {
      sentAt: snapshot.sentAt,
      updatedAt,
      online: Math.max(0, Math.floor(snapshot.online)),
      maxPlayers: Math.max(0, Math.floor(snapshot.maxPlayers)),
      tps: Number.isFinite(snapshot.tps) ? Math.round(snapshot.tps * 100) / 100 : null,
      top3: snapshot.top3.slice(0, 3).map((t) => ({
        position: Math.max(1, Math.min(3, Math.floor(t.position))),
        name: t.name.trim().slice(0, 32),
        uuid: t.uuid ? t.uuid.trim().slice(0, 64) : null,
        value: t.value === null || t.value === undefined ? null : t.value,
      })),
      supporters: snapshot.supporters.slice(0, 50).map((s) => ({
        name: s.name.trim().slice(0, 32),
        uuid: s.uuid ? s.uuid.trim().slice(0, 64) : null,
      })),
    };
    this.data.snapshot = clean;
    this.save();
    return clean;
  }

  getLiveSnapshot(): TuLiveSnapshot {
    if (!this.data.snapshot) {
      return {
        sentAt: null,
        updatedAt: null,
        online: 0,
        maxPlayers: 0,
        tps: null,
        top3: [],
        supporters: [],
      };
    }
    return this.data.snapshot;
  }

  // ==================== PLAYER CARDS ====================

  upsertCards(
    cards: Array<{
      uuid: string;
      name: string;
      id: string;
      rank: string;
      joined: string;
      playtime: string;
      discordLinked: boolean;
      supporter: boolean;
      stats?: Partial<TuCardStats> | null;
      statsHidden: boolean;
      profileHidden: boolean;
      revoked: boolean;
      warps?: Array<{ name: string; visits: number }>;
      social?: Array<{ platform: string; url: string }>;
    }>
  ): { upserted: number; count: number } {
    if (cards.length > 100) {
      throw new Error('Maximum 100 cards per request.');
    }
    const nowIso = new Date().toISOString();
    let upserted = 0;

    for (const incoming of cards) {
      const uuidKey = incoming.uuid.trim().toLowerCase();
      if (!uuidKey) continue;

      const existingIdx = this.data.cards.findIndex((c) => c.uuid.toLowerCase() === uuidKey);

      const safeWarps: TuCardWarp[] = (incoming.warps || [])
        .slice(0, 30)
        .map((w) => ({
          name: String(w.name || '').trim().slice(0, 48),
          visits: Math.max(0, Math.floor(Number(w.visits) || 0)),
        }))
        .filter((w) => Boolean(w.name));

      const safeSocial: TuCardSocial[] = (incoming.social || [])
        .slice(0, 12)
        .map((s) => {
          const url = sanitizeHttpsUrl(String(s.url || ''));
          if (!url) return null;
          const platform = String(s.platform || '').trim().slice(0, 32);
          if (!platform) return null;
          return { platform, url };
        })
        .filter((s): s is TuCardSocial => s !== null);

      const normalizedStats: TuCardStats | null =
        incoming.stats && typeof incoming.stats === 'object'
          ? {
              kills: Math.max(0, Math.floor(Number(incoming.stats.kills) || 0)),
              deaths: Math.max(0, Math.floor(Number(incoming.stats.deaths) || 0)),
              kd: Number.isFinite(Number(incoming.stats.kd))
                ? Math.round(Number(incoming.stats.kd) * 100) / 100
                : 0,
              blocks: Math.max(0, Math.floor(Number(incoming.stats.blocks) || 0)),
              mobs: Math.max(0, Math.floor(Number(incoming.stats.mobs) || 0)),
              balance: Number.isFinite(Number(incoming.stats.balance))
                ? Math.round(Number(incoming.stats.balance) * 100) / 100
                : 0,
              lastSeen: String(incoming.stats.lastSeen || '').trim().slice(0, 48),
            }
          : null;

      const record: TuPlayerCardRecord = {
        uuid: incoming.uuid.trim(),
        name: incoming.name.trim().slice(0, 32),
        id: incoming.id.trim().slice(0, 48),
        rank: incoming.rank.trim().slice(0, 48),
        joined: incoming.joined.trim().slice(0, 40),
        playtime: incoming.playtime.trim().slice(0, 40),
        discordLinked: Boolean(incoming.discordLinked),
        supporter: Boolean(incoming.supporter),
        stats: incoming.statsHidden && !normalizedStats ? null : normalizedStats,
        statsHidden: Boolean(incoming.statsHidden),
        profileHidden: Boolean(incoming.profileHidden),
        revoked: Boolean(incoming.revoked),
        warps: safeWarps,
        social: safeSocial,
        codeHash: null,
        updatedAt: nowIso,
      };

      if (existingIdx >= 0) {
        this.data.cards[existingIdx] = record;
      } else {
        this.data.cards.push(record);
      }
      upserted += 1;
    }

    this.save();
    return { upserted, count: upserted };
  }

  findCardByName(name: string): TuPlayerCardRecord | null {
    const target = name.trim().toLowerCase();
    if (!target) return null;
    return this.data.cards.find((c) => c.name.toLowerCase() === target) || null;
  }

  findCardById(cardId: string): TuPlayerCardRecord | null {
    const target = cardId.trim().toLowerCase();
    if (!target) return null;
    return this.data.cards.find((c) => c.id.toLowerCase() === target) || null;
  }

  findCardByNameOrCardId(nameOrId: string): TuPlayerCardRecord | null {
    const target = nameOrId.trim().toLowerCase();
    if (!target) return null;
    return (
      this.data.cards.find(
        (c) => c.name.toLowerCase() === target || c.id.toLowerCase() === target
      ) || null
    );
  }

  findCardByUuid(uuid: string): TuPlayerCardRecord | null {
    const target = uuid.trim().toLowerCase();
    if (!target) return null;
    return this.data.cards.find((c) => c.uuid.toLowerCase() === target) || null;
  }

  private toPublicPlayerCard(card: TuPlayerCardRecord): {
    name: string;
    uuid: string;
    id: string;
    rank: string;
    joined: string;
    playtime: string;
    stats: TuCardStats | null;
    warps: TuCardWarp[];
    discordLinked: boolean;
    supporter: boolean;
    social: TuCardSocial[];
    updatedAt: string;
  } {
    return {
      name: card.name,
      uuid: card.uuid,
      id: card.id,
      rank: card.rank,
      joined: card.joined,
      playtime: card.playtime,
      stats: card.statsHidden || !card.stats ? null : { ...card.stats },
      warps: card.warps.map((w) => ({ name: w.name, visits: w.visits })),
      discordLinked: card.discordLinked,
      supporter: card.supporter,
      social: card.social
        .map((s) => {
          const url = sanitizeHttpsUrl(s.url);
          return url ? { platform: s.platform, url } : null;
        })
        .filter((s): s is TuCardSocial => s !== null),
      updatedAt: card.updatedAt,
    };
  }

  getPublicPlayerCard(nameOrCardId: string): ReturnType<TuPluginStore['toPublicPlayerCard']> | null {
    const card = this.findCardByNameOrCardId(nameOrCardId);
    if (!card || card.profileHidden || card.revoked) {
      return null;
    }
    return this.toPublicPlayerCard(card);
  }

  listPublicPlayerCards(params?: {
    page?: number;
    limit?: number;
    query?: string;
    rank?: string;
    supporter?: string;
  }): {
    players: Array<ReturnType<TuPluginStore['toPublicPlayerCard']>>;
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    ranks: string[];
  } {
    const visibleCards = this.data.cards
      .filter((c) => !c.profileHidden && !c.revoked)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    const ranks = Array.from(
      new Set(visibleCards.map((c) => c.rank.trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));

    const q = (params?.query || '').trim().toLowerCase();
    const rankFilter = (params?.rank || '').trim().toLowerCase();
    const supporterFilter = (params?.supporter || '').trim().toLowerCase();

    const filtered = visibleCards.filter((c) => {
      if (q) {
        const hit =
          c.name.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q) ||
          c.rank.toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (rankFilter && rankFilter !== 'all' && c.rank.toLowerCase() !== rankFilter) {
        return false;
      }
      if (supporterFilter === 'true' && !c.supporter) return false;
      if (supporterFilter === 'false' && c.supporter) return false;
      return true;
    });

    const limit = Math.min(Math.max(1, Math.floor(params?.limit || 24)), 100);
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(Math.max(1, Math.floor(params?.page || 1)), totalPages);
    const start = (page - 1) * limit;

    return {
      players: filtered.slice(start, start + limit).map((c) => this.toPublicPlayerCard(c)),
      page,
      limit,
      total,
      totalPages,
      ranks,
    };
  }

  listAdminCards(params?: {
    query?: string;
    rank?: string;
    supporter?: string;
    discordLinked?: string;
    hidden?: string;
    revoked?: string;
  }): { cards: TuAdminCardDto[]; totalCount: number; ranks: string[] } {
    const allSorted = [...this.data.cards].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
    const ranks = Array.from(
      new Set(allSorted.map((c) => c.rank.trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));

    const q = (params?.query || '').trim().toLowerCase();
    const rankFilter = (params?.rank || '').trim().toLowerCase();
    const supporterFilter = (params?.supporter || '').trim().toLowerCase();
    const discordFilter = (params?.discordLinked || '').trim().toLowerCase();
    const hiddenFilter = (params?.hidden || '').trim().toLowerCase();
    const revokedFilter = (params?.revoked || '').trim().toLowerCase();

    const filtered = allSorted.filter((c) => {
      if (q) {
        const hit =
          c.name.toLowerCase().includes(q) ||
          c.uuid.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q) ||
          c.rank.toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (rankFilter && rankFilter !== 'all' && c.rank.toLowerCase() !== rankFilter) {
        return false;
      }
      if (supporterFilter === 'true' && !c.supporter) return false;
      if (supporterFilter === 'false' && c.supporter) return false;
      if (discordFilter === 'true' && !c.discordLinked) return false;
      if (discordFilter === 'false' && c.discordLinked) return false;
      if (hiddenFilter === 'profile_hidden' || hiddenFilter === 'true') {
        if (!c.profileHidden) return false;
      } else if (hiddenFilter === 'stats_hidden') {
        if (!c.statsHidden) return false;
      } else if (hiddenFilter === 'any_hidden') {
        if (!c.profileHidden && !c.statsHidden) return false;
      } else if (hiddenFilter === 'visible' || hiddenFilter === 'false') {
        if (c.profileHidden) return false;
      }
      if (revokedFilter === 'true' && !c.revoked) return false;
      if (revokedFilter === 'false' && c.revoked) return false;
      return true;
    });

    const cards: TuAdminCardDto[] = filtered.map((c) => ({
      uuid: c.uuid,
      cardId: c.id,
      id: c.id,
      name: c.name,
      rank: c.rank,
      joined: c.joined,
      playtime: c.playtime,
      discordLinked: c.discordLinked,
      supporter: c.supporter,
      stats: c.stats ? { ...c.stats } : null,
      statsHidden: c.statsHidden,
      profileHidden: c.profileHidden,
      revoked: c.revoked,
      warps: c.warps.map((w) => ({ name: w.name, visits: w.visits })),
      social: c.social
        .map((s) => {
          const url = sanitizeHttpsUrl(s.url);
          return url ? { platform: s.platform, url } : null;
        })
        .filter((s): s is TuCardSocial => s !== null),
      updatedAt: c.updatedAt,
    }));

    return { cards, totalCount: allSorted.length, ranks };
  }

  adminSetCardRevoked(
    uuid: string,
    revoked: boolean,
    actor: string,
    reason?: string
  ): { ok: true; card: TuAdminCardDto } | { ok: false; status: number; error: string } {
    const card = this.findCardByUuid(uuid);
    if (!card) {
      return { ok: false, status: 404, error: 'Player card not found.' };
    }
    card.revoked = revoked;
    card.updatedAt = new Date().toISOString();
    this.appendAudit({
      actor,
      action: revoked ? 'card.revoke' : 'card.restore',
      targetType: 'card',
      targetId: card.uuid,
      detail: `${revoked ? 'Revoked' : 'Restored'} ID card ${card.id} for ${card.name}${
        reason ? `: ${reason.slice(0, 120)}` : ''
      }`,
    });
    return {
      ok: true,
      card: {
        uuid: card.uuid,
        cardId: card.id,
        id: card.id,
        name: card.name,
        rank: card.rank,
        joined: card.joined,
        playtime: card.playtime,
        discordLinked: card.discordLinked,
        supporter: card.supporter,
        stats: card.stats ? { ...card.stats } : null,
        statsHidden: card.statsHidden,
        profileHidden: card.profileHidden,
        revoked: card.revoked,
        warps: card.warps.map((w) => ({ name: w.name, visits: w.visits })),
        social: card.social,
        updatedAt: card.updatedAt,
      },
    };
  }

  getSummaryStats(): {
    ranksCount: number;
    activeRanksCount: number;
    ordersCount: number;
    pendingOrdersCount: number;
    paidOrdersCount: number;
    failedOrdersCount: number;
    cardsCount: number;
    hasLiveSnapshot: boolean;
  } {
    const ranks = this.data.ranks.filter((r) => !r.deleted);
    return {
      ranksCount: ranks.length,
      activeRanksCount: ranks.filter((r) => r.active).length,
      ordersCount: this.data.orders.length,
      pendingOrdersCount: this.data.orders.filter((o) => o.status === 'pending').length,
      paidOrdersCount: this.data.orders.filter((o) => o.status === 'paid').length,
      failedOrdersCount: this.data.orders.filter((o) => o.status === 'failed').length,
      cardsCount: this.data.cards.length,
      hasLiveSnapshot: Boolean(this.data.snapshot),
    };
  }
}

let singletonStore: TuPluginStore | null = null;

export function getTuPluginStore(): TuPluginStore {
  if (!singletonStore) {
    singletonStore = new TuPluginStore();
  }
  return singletonStore;
}
