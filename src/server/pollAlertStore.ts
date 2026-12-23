import fs from 'fs';
import path from 'path';
import {
  sanitizeDiscordErrorMessage,
  type VerifiedNotifyDeliveryStatus,
} from './discordNotifyHelper.js';

export type PollAlertDeliveryMethod = 'webhook' | 'channel' | 'both';
export type PollAlertFormatMode = 'embed_and_text' | 'embed' | 'plain';
export type PollAlertEventType = 'vote' | 'new_poll' | 'reset' | 'test';

export interface PollAlertDiscordConfig {
  enabled: boolean;
  deliveryMethod: PollAlertDeliveryMethod;
  webhookUrl: string;
  channelId: string;
  botUsername: string;
  avatarUrl: string;
  mentionRoleId: string;
  embedColor: string;
  mode: PollAlertFormatMode;
  notifyOnNewPoll: boolean;
  notifyOnVote: boolean;
  notifyOnReset: boolean;
  voteTextTemplate: string;
  newPollTextTemplate: string;
  embedTitleTemplate: string;
  updatedAt: string | null;
}

export interface PollAlertDeliveryStatus extends VerifiedNotifyDeliveryStatus {
  eventType: PollAlertEventType;
  pollTitle: string;
}

export interface PublicAdminPollAlertConfig {
  enabled: boolean;
  deliveryMethod: PollAlertDeliveryMethod;
  webhookUrlConfigured: boolean;
  webhookUrlPreview: string;
  channelId: string;
  botUsername: string;
  avatarUrl: string;
  mentionRoleId: string;
  embedColor: string;
  mode: PollAlertFormatMode;
  notifyOnNewPoll: boolean;
  notifyOnVote: boolean;
  notifyOnReset: boolean;
  voteTextTemplate: string;
  newPollTextTemplate: string;
  embedTitleTemplate: string;
  updatedAt: string | null;
  lastAlertStatus: PollAlertDeliveryStatus | null;
}

interface PollAlertStoreData {
  config: PollAlertDiscordConfig;
  lastAlertStatus: PollAlertDeliveryStatus | null;
}

export const DISCORD_WEBHOOK_URL_RE =
  /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d{15,24}\/[A-Za-z0-9._-]+$/;
const SNOWFLAKE_RE = /^\d{15,24}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const DATA_DIR = process.env.VERCEL
  ? path.resolve('/tmp', '.data')
  : path.resolve(process.cwd(), '.data');
const DEFAULT_STORE_FILE = path.join(DATA_DIR, 'poll-alert-config.json');

export const DEFAULT_POLL_ALERT_CONFIG: PollAlertDiscordConfig = {
  enabled: false,
  deliveryMethod: 'webhook',
  webhookUrl: '',
  channelId: '',
  botUsername: 'Tamil Ulagam Polls',
  avatarUrl: '',
  mentionRoleId: '',
  embedColor: '#22C55E',
  mode: 'embed_and_text',
  notifyOnNewPoll: true,
  notifyOnVote: true,
  notifyOnReset: false,
  voteTextTemplate: '{ACTION}: **{OPTION}** on *{POLL}* ({TOTAL} total votes)',
  newPollTextTemplate: '{MENTION} New community poll is live: **{POLL}** — vote now!',
  embedTitleTemplate: '📊 Live Poll Vote — {POLL}',
  updatedAt: null,
};

export function maskDiscordWebhookUrl(rawUrl: string): string {
  const clean = (rawUrl || '').trim();
  if (!DISCORD_WEBHOOK_URL_RE.test(clean)) return '';
  const lastSlash = clean.lastIndexOf('/');
  const prefix = clean.slice(0, lastSlash + 1);
  const token = clean.slice(lastSlash + 1);
  const tail = token.length >= 6 ? token.slice(-4) : '';
  return `${prefix}••••${tail}`;
}

export function renderPollAlertTemplate(
  template: string,
  vars: {
    poll?: string;
    option?: string;
    total?: number | string;
    voter?: string;
    url?: string;
    action?: string;
    mention?: string;
    options?: string;
  }
): string {
  const raw = (template || '').trim();
  if (!raw) return '';
  return raw
    .replace(/\{POLL\}/gi, String(vars.poll ?? ''))
    .replace(/\{OPTION\}/gi, String(vars.option ?? ''))
    .replace(/\{TOTAL\}/gi, String(vars.total ?? '0'))
    .replace(/\{VOTER\}/gi, String(vars.voter ?? 'Community Voter'))
    .replace(/\{URL\}/gi, String(vars.url ?? ''))
    .replace(/\{ACTION\}/gi, String(vars.action ?? 'New vote'))
    .replace(/\{MENTION\}/gi, String(vars.mention ?? ''))
    .replace(/\{OPTIONS\}/gi, String(vars.options ?? ''))
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 1500);
}

function sanitizeConfig(
  raw: Partial<PollAlertDiscordConfig> | null | undefined,
  base: PollAlertDiscordConfig = DEFAULT_POLL_ALERT_CONFIG
): PollAlertDiscordConfig {
  const input = raw || {};
  const deliveryMethod: PollAlertDeliveryMethod =
    input.deliveryMethod === 'channel' || input.deliveryMethod === 'both'
      ? input.deliveryMethod
      : input.deliveryMethod === 'webhook'
        ? 'webhook'
        : base.deliveryMethod;
  const mode: PollAlertFormatMode =
    input.mode === 'embed' || input.mode === 'plain'
      ? input.mode
      : input.mode === 'embed_and_text'
        ? 'embed_and_text'
        : base.mode;

  const cleanWebhook =
    typeof input.webhookUrl === 'string'
      ? input.webhookUrl.trim()
      : base.webhookUrl;
  const validWebhook =
    !cleanWebhook || DISCORD_WEBHOOK_URL_RE.test(cleanWebhook) ? cleanWebhook : base.webhookUrl;

  const cleanChannel =
    typeof input.channelId === 'string' ? input.channelId.trim() : base.channelId;
  const validChannel =
    !cleanChannel || SNOWFLAKE_RE.test(cleanChannel) ? cleanChannel : base.channelId;

  const cleanRole =
    typeof input.mentionRoleId === 'string' ? input.mentionRoleId.trim() : base.mentionRoleId;
  const validRole = !cleanRole || SNOWFLAKE_RE.test(cleanRole) ? cleanRole : base.mentionRoleId;

  const cleanAvatar =
    typeof input.avatarUrl === 'string' ? input.avatarUrl.trim() : base.avatarUrl;
  const validAvatar =
    !cleanAvatar || /^https:\/\//i.test(cleanAvatar) ? cleanAvatar.slice(0, 500) : base.avatarUrl;

  const cleanColor =
    typeof input.embedColor === 'string' && HEX_COLOR_RE.test(input.embedColor.trim())
      ? input.embedColor.trim().toUpperCase()
      : base.embedColor;

  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : base.enabled,
    deliveryMethod,
    webhookUrl: validWebhook,
    channelId: validChannel,
    botUsername:
      typeof input.botUsername === 'string' && input.botUsername.trim()
        ? input.botUsername.trim().slice(0, 80)
        : base.botUsername,
    avatarUrl: validAvatar,
    mentionRoleId: validRole,
    embedColor: cleanColor,
    mode,
    notifyOnNewPoll:
      typeof input.notifyOnNewPoll === 'boolean' ? input.notifyOnNewPoll : base.notifyOnNewPoll,
    notifyOnVote:
      typeof input.notifyOnVote === 'boolean' ? input.notifyOnVote : base.notifyOnVote,
    notifyOnReset:
      typeof input.notifyOnReset === 'boolean' ? input.notifyOnReset : base.notifyOnReset,
    voteTextTemplate:
      typeof input.voteTextTemplate === 'string'
        ? input.voteTextTemplate.trim().slice(0, 500)
        : base.voteTextTemplate,
    newPollTextTemplate:
      typeof input.newPollTextTemplate === 'string'
        ? input.newPollTextTemplate.trim().slice(0, 500)
        : base.newPollTextTemplate,
    embedTitleTemplate:
      typeof input.embedTitleTemplate === 'string'
        ? input.embedTitleTemplate.trim().slice(0, 180)
        : base.embedTitleTemplate,
    updatedAt: typeof input.updatedAt === 'string' ? input.updatedAt : base.updatedAt,
  };
}

function sanitizeLastStatus(raw: unknown): PollAlertDeliveryStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<PollAlertDeliveryStatus>;
  if (typeof s.attemptedAt !== 'string') return null;
  const eventType: PollAlertEventType =
    s.eventType === 'new_poll' || s.eventType === 'reset' || s.eventType === 'test'
      ? s.eventType
      : 'vote';
  return {
    attemptedAt: s.attemptedAt,
    minecraftName: typeof s.minecraftName === 'string' ? s.minecraftName : '',
    eventType,
    pollTitle: typeof s.pollTitle === 'string' ? s.pollTitle.slice(0, 120) : '',
    channelAttempted: Boolean(s.channelAttempted),
    channelOk: typeof s.channelOk === 'boolean' ? s.channelOk : null,
    ...(typeof s.channelError === 'string' && s.channelError
      ? { channelError: sanitizeDiscordErrorMessage(s.channelError) }
      : {}),
    webhookAttempted: Boolean(s.webhookAttempted),
    webhookOk: typeof s.webhookOk === 'boolean' ? s.webhookOk : null,
    ...(typeof s.webhookError === 'string' && s.webhookError
      ? { webhookError: sanitizeDiscordErrorMessage(s.webhookError) }
      : {}),
    overallOk: Boolean(s.overallOk),
  };
}

function loadStore(storeFile: string): PollAlertStoreData {
  try {
    if (!fs.existsSync(storeFile)) {
      return {
        config: { ...DEFAULT_POLL_ALERT_CONFIG },
        lastAlertStatus: null,
      };
    }
    const raw = fs.readFileSync(storeFile, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PollAlertStoreData>;
    return {
      config: sanitizeConfig(parsed?.config, DEFAULT_POLL_ALERT_CONFIG),
      lastAlertStatus: sanitizeLastStatus(parsed?.lastAlertStatus),
    };
  } catch {
    return {
      config: { ...DEFAULT_POLL_ALERT_CONFIG },
      lastAlertStatus: null,
    };
  }
}

function persistStore(storeFile: string, data: PollAlertStoreData): number {
  try {
    const dir = path.dirname(storeFile);
    fs.mkdirSync(dir, { recursive: true });
    const tmpFile = `${storeFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmpFile, storeFile);
    try {
      fs.chmodSync(storeFile, 0o600);
    } catch {
      // Ignore chmod issues on unsupported filesystems
    }
    return fs.statSync(storeFile).mtimeMs;
  } catch {
    return 0;
  }
}

declare global {
  var __tuPollAlertStore: PollAlertStoreData | undefined;
  var __tuPollAlertStoreMtimeMs: number | undefined;
}

export function createPollAlertStore(options?: { storeFile?: string; persist?: boolean }) {
  const storeFile = options?.storeFile || DEFAULT_STORE_FILE;
  const shouldPersist = options?.persist !== false;
  let localStore: PollAlertStoreData | null = null;

  const getStore = (): PollAlertStoreData => {
    if (!options?.storeFile) {
      let diskMtime = 0;
      if (shouldPersist) {
        try {
          diskMtime = fs.existsSync(storeFile) ? fs.statSync(storeFile).mtimeMs : 0;
        } catch {
          diskMtime = 0;
        }
      }
      const cachedMtime = globalThis.__tuPollAlertStoreMtimeMs ?? 0;
      if (!globalThis.__tuPollAlertStore || (diskMtime > 0 && diskMtime !== cachedMtime)) {
        globalThis.__tuPollAlertStore = loadStore(storeFile);
        globalThis.__tuPollAlertStoreMtimeMs = diskMtime;
      }
      return globalThis.__tuPollAlertStore;
    }

    if (!localStore) {
      localStore = shouldPersist
        ? loadStore(storeFile)
        : { config: { ...DEFAULT_POLL_ALERT_CONFIG }, lastAlertStatus: null };
    }
    return localStore;
  };

  const save = (data: PollAlertStoreData): void => {
    if (!shouldPersist) return;
    const nextMtime = persistStore(storeFile, data);
    if (!options?.storeFile && nextMtime > 0) {
      globalThis.__tuPollAlertStoreMtimeMs = nextMtime;
    }
  };

  const getConfig = (): PollAlertDiscordConfig => {
    const store = getStore();
    return { ...store.config };
  };

  const getAdminSnapshot = (): PublicAdminPollAlertConfig => {
    const store = getStore();
    const c = store.config;
    return {
      enabled: c.enabled,
      deliveryMethod: c.deliveryMethod,
      webhookUrlConfigured: Boolean(c.webhookUrl && DISCORD_WEBHOOK_URL_RE.test(c.webhookUrl)),
      webhookUrlPreview: maskDiscordWebhookUrl(c.webhookUrl),
      channelId: c.channelId,
      botUsername: c.botUsername,
      avatarUrl: c.avatarUrl,
      mentionRoleId: c.mentionRoleId,
      embedColor: c.embedColor,
      mode: c.mode,
      notifyOnNewPoll: c.notifyOnNewPoll,
      notifyOnVote: c.notifyOnVote,
      notifyOnReset: c.notifyOnReset,
      voteTextTemplate: c.voteTextTemplate,
      newPollTextTemplate: c.newPollTextTemplate,
      embedTitleTemplate: c.embedTitleTemplate,
      updatedAt: c.updatedAt,
      lastAlertStatus: store.lastAlertStatus ? { ...store.lastAlertStatus } : null,
    };
  };

  const updateConfig = (
    patch: Partial<PollAlertDiscordConfig> & { clearWebhookUrl?: boolean }
  ): PollAlertDiscordConfig => {
    const store = getStore();
    const nextBase: PollAlertDiscordConfig = {
      ...store.config,
      ...(patch.clearWebhookUrl ? { webhookUrl: '' } : {}),
    };
    const cleaned = sanitizeConfig(
      {
        ...patch,
        // Keep existing webhook when caller leaves webhookUrl blank without clearWebhookUrl
        webhookUrl: patch.clearWebhookUrl
          ? ''
          : typeof patch.webhookUrl === 'string' && patch.webhookUrl.trim()
            ? patch.webhookUrl.trim()
            : nextBase.webhookUrl,
        updatedAt: new Date().toISOString(),
      },
      nextBase
    );
    store.config = cleaned;
    save(store);
    return { ...cleaned };
  };

  const recordAlertStatus = (status: PollAlertDeliveryStatus): void => {
    const store = getStore();
    store.lastAlertStatus = sanitizeLastStatus(status);
    save(store);
  };

  return {
    getConfig,
    getAdminSnapshot,
    updateConfig,
    recordAlertStatus,
  };
}

const defaultStore = createPollAlertStore();

export function getPollAlertConfig(): PollAlertDiscordConfig {
  return defaultStore.getConfig();
}

export function getPollAlertAdminSnapshot(): PublicAdminPollAlertConfig {
  return defaultStore.getAdminSnapshot();
}

export function updatePollAlertConfig(
  patch: Partial<PollAlertDiscordConfig> & { clearWebhookUrl?: boolean }
): PollAlertDiscordConfig {
  return defaultStore.updateConfig(patch);
}

export function recordPollAlertStatus(status: PollAlertDeliveryStatus): void {
  defaultStore.recordAlertStatus(status);
}
