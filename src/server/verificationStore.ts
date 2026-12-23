import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { PlayerAuthMethod, PlayerProfile, UnregisteredPlayerRecord } from '../types.js';

export interface PendingVerificationCode {
  code: string;
  minecraftName: string;
  minecraftUuid: string;
  edition: 'java' | 'bedrock';
  createdAt: string;
  expiresAt: string;
}

export interface VerificationSettings {
  pluginSecret: string;
  codeTtlMinutes: number;
  verifiedWebhookEnabled: boolean;
  serverCommandHint: string;
  discordGuildId: string;
  discordAutoNickname: boolean;
  discordNicknamePrefix: string;
  discordVerifiedRoleId: string;
  showTitleOnJoin: boolean;
  titleGradientStart: string;
  titleGradientEnd: string;
  titleHeadline: string;
  titleSubtitleTemplate: string;
  // v3.0 User & Plugin behavior config
  bedrockPrefix: string;
  joinDelaySeconds: number;
  pollIntervalSeconds: number;
  respectRemoteConfig: boolean;
  enableSounds: boolean;
  allowRelink: boolean;
  requireVerifyForChat: boolean;
  blockCommandsWhileUnverified: boolean;
  allowedCommandsWhileUnverified: string[];
  verifiedRewardCommands: string[];
  titleMethod: 'skript' | 'minimessage' | 'vanilla';
  customVerifiedMessage: string;
  customUnverifiedPrompt: string;
}

interface VerificationStoreData {
  settings: VerificationSettings;
  pendingCodes: PendingVerificationCode[];
  profiles: PlayerProfile[];
  unregisteredPlayers: UnregisteredPlayerRecord[];
}

const DATA_DIR = process.env.VERCEL
  ? path.resolve('/tmp', '.data')
  : path.resolve(process.cwd(), '.data');
const STORE_FILE = path.join(DATA_DIR, 'verification-store.json');
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_PENDING_CODES = 500;
const MAX_PROFILES = 5000;
const MAX_UNREGISTERED = 500;
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

declare global {
  var __tuVerificationStore: VerificationStoreData | undefined;
  var __tuVerificationStoreMtimeMs: number | undefined;
}

function createInitialSettings(): VerificationSettings {
  return {
    pluginSecret: '',
    codeTtlMinutes: 10,
    verifiedWebhookEnabled: true,
    serverCommandHint: '/verify',
    discordGuildId: '',
    discordAutoNickname: true,
    discordNicknamePrefix: 'TU | ',
    discordVerifiedRoleId: '',
    showTitleOnJoin: true,
    titleGradientStart: '#22C55E',
    titleGradientEnd: '#FACC15',
    titleHeadline: 'VERIFY ACCOUNT',
    titleSubtitleTemplate: 'Code: {CODE} • {URL}',
    bedrockPrefix: '.',
    joinDelaySeconds: 2,
    pollIntervalSeconds: 20,
    respectRemoteConfig: true,
    enableSounds: true,
    allowRelink: true,
    requireVerifyForChat: false,
    blockCommandsWhileUnverified: false,
    allowedCommandsWhileUnverified: ['login', 'register', 'l', 'reg', 'help', 'rules'],
    verifiedRewardCommands: [],
    titleMethod: 'skript',
    customVerifiedMessage: 'Account linked to Discord @{DISCORD}!',
    customUnverifiedPrompt: 'Run /verify or open {URL} to link your Discord account.',
  };
}

export function formatDiscordNickname(prefix: string, minecraftName: string): string {
  const cleanIgn = minecraftName.trim().slice(0, 32);
  const cleanPrefix = (prefix ?? '').slice(0, 20);
  const combined = `${cleanPrefix}${cleanIgn}`;
  return combined.slice(0, 32);
}

function sanitizeHexColor(value: unknown, fallback: string): string {
  if (typeof value === 'string' && HEX_COLOR_RE.test(value.trim())) {
    return value.trim().toUpperCase();
  }
  return fallback;
}

function loadStoreFromDisk(): VerificationStoreData {
  const fallback: VerificationStoreData = {
    settings: createInitialSettings(),
    pendingCodes: [],
    profiles: [],
    unregisteredPlayers: [],
  };

  try {
    if (!fs.existsSync(STORE_FILE)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STORE_FILE, JSON.stringify(fallback, null, 2), 'utf-8');
      return fallback;
    }
    const raw = fs.readFileSync(STORE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<VerificationStoreData>;
    const defaults = createInitialSettings();
    const rawPrefix =
      typeof parsed.settings?.discordNicknamePrefix === 'string'
        ? parsed.settings.discordNicknamePrefix.slice(0, 20)
        : defaults.discordNicknamePrefix;
    const rawGuildId =
      typeof parsed.settings?.discordGuildId === 'string' &&
      /^\d{15,24}$/.test(parsed.settings.discordGuildId.trim())
        ? parsed.settings.discordGuildId.trim()
        : '';
    const rawRoleId =
      typeof parsed.settings?.discordVerifiedRoleId === 'string' &&
      /^\d{15,24}$/.test(parsed.settings.discordVerifiedRoleId.trim())
        ? parsed.settings.discordVerifiedRoleId.trim()
        : '';

    const settings: VerificationSettings = {
      pluginSecret:
        typeof parsed.settings?.pluginSecret === 'string' &&
        parsed.settings.pluginSecret.trim().length >= 12
          ? parsed.settings.pluginSecret.trim().slice(0, 200)
          : '',
      codeTtlMinutes:
        typeof parsed.settings?.codeTtlMinutes === 'number' &&
        parsed.settings.codeTtlMinutes >= 2 &&
        parsed.settings.codeTtlMinutes <= 60
          ? parsed.settings.codeTtlMinutes
          : defaults.codeTtlMinutes,
      verifiedWebhookEnabled:
        typeof parsed.settings?.verifiedWebhookEnabled === 'boolean'
          ? parsed.settings.verifiedWebhookEnabled
          : defaults.verifiedWebhookEnabled,
      serverCommandHint:
        typeof parsed.settings?.serverCommandHint === 'string' && parsed.settings.serverCommandHint.trim()
          ? parsed.settings.serverCommandHint.trim().slice(0, 64)
          : defaults.serverCommandHint,
      discordGuildId: rawGuildId,
      discordAutoNickname:
        typeof parsed.settings?.discordAutoNickname === 'boolean'
          ? parsed.settings.discordAutoNickname
          : defaults.discordAutoNickname,
      discordNicknamePrefix: rawPrefix,
      discordVerifiedRoleId: rawRoleId,
      showTitleOnJoin:
        typeof parsed.settings?.showTitleOnJoin === 'boolean'
          ? parsed.settings.showTitleOnJoin
          : defaults.showTitleOnJoin,
      titleGradientStart: sanitizeHexColor(
        parsed.settings?.titleGradientStart,
        defaults.titleGradientStart
      ),
      titleGradientEnd: sanitizeHexColor(
        parsed.settings?.titleGradientEnd,
        defaults.titleGradientEnd
      ),
      titleHeadline:
        typeof parsed.settings?.titleHeadline === 'string' && parsed.settings.titleHeadline.trim()
          ? parsed.settings.titleHeadline.trim().slice(0, 48)
          : defaults.titleHeadline,
      titleSubtitleTemplate:
        typeof parsed.settings?.titleSubtitleTemplate === 'string' &&
        parsed.settings.titleSubtitleTemplate.trim()
          ? parsed.settings.titleSubtitleTemplate.trim().slice(0, 96)
          : defaults.titleSubtitleTemplate,
      bedrockPrefix:
        typeof parsed.settings?.bedrockPrefix === 'string'
          ? parsed.settings.bedrockPrefix.trim().slice(0, 4)
          : defaults.bedrockPrefix,
      joinDelaySeconds:
        typeof parsed.settings?.joinDelaySeconds === 'number' &&
        parsed.settings.joinDelaySeconds >= 0 &&
        parsed.settings.joinDelaySeconds <= 30
          ? Math.round(parsed.settings.joinDelaySeconds)
          : defaults.joinDelaySeconds,
      pollIntervalSeconds:
        typeof parsed.settings?.pollIntervalSeconds === 'number' &&
        parsed.settings.pollIntervalSeconds >= 0 &&
        parsed.settings.pollIntervalSeconds <= 300
          ? Math.round(parsed.settings.pollIntervalSeconds)
          : defaults.pollIntervalSeconds,
      respectRemoteConfig:
        typeof parsed.settings?.respectRemoteConfig === 'boolean'
          ? parsed.settings.respectRemoteConfig
          : defaults.respectRemoteConfig,
      enableSounds:
        typeof parsed.settings?.enableSounds === 'boolean'
          ? parsed.settings.enableSounds
          : defaults.enableSounds,
      allowRelink:
        typeof parsed.settings?.allowRelink === 'boolean'
          ? parsed.settings.allowRelink
          : defaults.allowRelink,
      requireVerifyForChat:
        typeof parsed.settings?.requireVerifyForChat === 'boolean'
          ? parsed.settings.requireVerifyForChat
          : defaults.requireVerifyForChat,
      blockCommandsWhileUnverified:
        typeof parsed.settings?.blockCommandsWhileUnverified === 'boolean'
          ? parsed.settings.blockCommandsWhileUnverified
          : defaults.blockCommandsWhileUnverified,
      allowedCommandsWhileUnverified: Array.isArray(parsed.settings?.allowedCommandsWhileUnverified)
        ? parsed.settings.allowedCommandsWhileUnverified
            .filter((c): c is string => typeof c === 'string')
            .map((c) => c.trim().replace(/^\//, '').toLowerCase().slice(0, 32))
            .filter((c) => /^[a-z0-9_-]+$/.test(c))
            .slice(0, 25)
        : defaults.allowedCommandsWhileUnverified,
      verifiedRewardCommands: Array.isArray(parsed.settings?.verifiedRewardCommands)
        ? parsed.settings.verifiedRewardCommands
            .filter((c): c is string => typeof c === 'string')
            .map((c) => c.trim().replace(/^\//, '').slice(0, 180))
            .filter(Boolean)
            .slice(0, 10)
        : defaults.verifiedRewardCommands,
      titleMethod:
        parsed.settings?.titleMethod === 'minimessage' ||
        parsed.settings?.titleMethod === 'vanilla' ||
        parsed.settings?.titleMethod === 'skript'
          ? parsed.settings.titleMethod
          : defaults.titleMethod,
      customVerifiedMessage:
        typeof parsed.settings?.customVerifiedMessage === 'string' &&
        parsed.settings.customVerifiedMessage.trim()
          ? parsed.settings.customVerifiedMessage.trim().slice(0, 180)
          : defaults.customVerifiedMessage,
      customUnverifiedPrompt:
        typeof parsed.settings?.customUnverifiedPrompt === 'string' &&
        parsed.settings.customUnverifiedPrompt.trim()
          ? parsed.settings.customUnverifiedPrompt.trim().slice(0, 180)
          : defaults.customUnverifiedPrompt,
    };

    const nowMs = Date.now();
    const pendingCodes = Array.isArray(parsed.pendingCodes)
      ? parsed.pendingCodes
          .filter((item) => {
            if (!item || typeof item.code !== 'string' || typeof item.minecraftName !== 'string') return false;
            const expMs = Date.parse(item.expiresAt);
            return Number.isFinite(expMs) && expMs > nowMs;
          })
          .slice(0, MAX_PENDING_CODES)
      : [];

    const profiles = Array.isArray(parsed.profiles)
      ? parsed.profiles
          .filter((p) => p && typeof p.id === 'string' && typeof p.minecraftName === 'string' && typeof p.discordId === 'string')
          .slice(0, MAX_PROFILES)
      : [];

    const unregisteredPlayers = Array.isArray(parsed.unregisteredPlayers)
      ? parsed.unregisteredPlayers
          .filter((u) => u && typeof u.id === 'string' && typeof u.minecraftName === 'string')
          .slice(0, MAX_UNREGISTERED)
      : [];

    return { settings, pendingCodes, profiles, unregisteredPlayers };
  } catch {
    return fallback;
  }
}

function getStore(): VerificationStoreData {
  if (!globalThis.__tuVerificationStore) {
    globalThis.__tuVerificationStore = loadStoreFromDisk();
    try {
      globalThis.__tuVerificationStoreMtimeMs = fs.existsSync(STORE_FILE)
        ? fs.statSync(STORE_FILE).mtimeMs
        : 0;
    } catch {
      globalThis.__tuVerificationStoreMtimeMs = 0;
    }
    return globalThis.__tuVerificationStore;
  }

  // Reload if the backing file changed externally on disk, without wiping in-memory state if missing.
  try {
    if (fs.existsSync(STORE_FILE)) {
      const mtimeMs = fs.statSync(STORE_FILE).mtimeMs;
      if (mtimeMs > (globalThis.__tuVerificationStoreMtimeMs ?? 0)) {
        globalThis.__tuVerificationStore = loadStoreFromDisk();
        globalThis.__tuVerificationStoreMtimeMs = mtimeMs;
      }
    }
  } catch {
    // Keep active in-memory store on transient stat/read failures
  }
  return globalThis.__tuVerificationStore;
}

function persistStore(store: VerificationStoreData): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpFile = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf-8');
    fs.renameSync(tmpFile, STORE_FILE);
    globalThis.__tuVerificationStoreMtimeMs = fs.statSync(STORE_FILE).mtimeMs;
  } catch {
    // Non-fatal in read-only or ephemeral filesystem environments; in-memory store stays active
  }
}

function pruneExpiredCodes(store: VerificationStoreData): void {
  const nowMs = Date.now();
  const next = store.pendingCodes.filter((entry) => {
    const exp = Date.parse(entry.expiresAt);
    return Number.isFinite(exp) && exp > nowMs;
  });
  if (next.length !== store.pendingCodes.length) {
    store.pendingCodes = next;
    persistStore(store);
  }
}

export function getEffectivePluginSecret(): { secret: string; fromEnv: boolean } {
  const envSecret = (process.env.MINECRAFT_PLUGIN_SECRET || '').trim();
  if (envSecret) {
    return { secret: envSecret, fromEnv: true };
  }
  const store = getStore();
  return { secret: store.settings.pluginSecret, fromEnv: false };
}

export function getVerificationSettings(): VerificationSettings & { secretFromEnv: boolean } {
  const store = getStore();
  const { fromEnv } = getEffectivePluginSecret();
  return {
    ...store.settings,
    secretFromEnv: fromEnv,
  };
}

export function updateVerificationSettings(patch: {
  codeTtlMinutes?: number;
  verifiedWebhookEnabled?: boolean;
  serverCommandHint?: string;
  discordGuildId?: string;
  discordAutoNickname?: boolean;
  discordNicknamePrefix?: string;
  discordVerifiedRoleId?: string;
  showTitleOnJoin?: boolean;
  titleGradientStart?: string;
  titleGradientEnd?: string;
  titleHeadline?: string;
  titleSubtitleTemplate?: string;
  bedrockPrefix?: string;
  joinDelaySeconds?: number;
  pollIntervalSeconds?: number;
  respectRemoteConfig?: boolean;
  enableSounds?: boolean;
  allowRelink?: boolean;
  requireVerifyForChat?: boolean;
  blockCommandsWhileUnverified?: boolean;
  allowedCommandsWhileUnverified?: string[];
  verifiedRewardCommands?: string[];
  titleMethod?: 'skript' | 'minimessage' | 'vanilla';
  customVerifiedMessage?: string;
  customUnverifiedPrompt?: string;
  pluginSecret?: string;
}): VerificationSettings & { secretFromEnv: boolean } {
  const store = getStore();
  if (typeof patch.codeTtlMinutes === 'number' && Number.isFinite(patch.codeTtlMinutes)) {
    store.settings.codeTtlMinutes = Math.min(60, Math.max(2, Math.round(patch.codeTtlMinutes)));
  }
  if (typeof patch.verifiedWebhookEnabled === 'boolean') {
    store.settings.verifiedWebhookEnabled = patch.verifiedWebhookEnabled;
  }
  if (typeof patch.serverCommandHint === 'string') {
    const rawCmd = patch.serverCommandHint.trim().slice(0, 64);
    store.settings.serverCommandHint = rawCmd
      ? rawCmd.startsWith('/')
        ? rawCmd
        : `/${rawCmd}`
      : '/verify';
  }
  if (typeof patch.discordGuildId === 'string') {
    const cleanGuild = patch.discordGuildId.trim();
    store.settings.discordGuildId = /^\d{15,24}$/.test(cleanGuild) ? cleanGuild : '';
  }
  if (typeof patch.discordAutoNickname === 'boolean') {
    store.settings.discordAutoNickname = patch.discordAutoNickname;
  }
  if (typeof patch.discordNicknamePrefix === 'string') {
    store.settings.discordNicknamePrefix = patch.discordNicknamePrefix.slice(0, 20);
  }
  if (typeof patch.discordVerifiedRoleId === 'string') {
    const cleanRole = patch.discordVerifiedRoleId.trim();
    store.settings.discordVerifiedRoleId = /^\d{15,24}$/.test(cleanRole) ? cleanRole : '';
  }
  if (typeof patch.showTitleOnJoin === 'boolean') {
    store.settings.showTitleOnJoin = patch.showTitleOnJoin;
  }
  if (typeof patch.titleGradientStart === 'string') {
    store.settings.titleGradientStart = sanitizeHexColor(
      patch.titleGradientStart,
      store.settings.titleGradientStart
    );
  }
  if (typeof patch.titleGradientEnd === 'string') {
    store.settings.titleGradientEnd = sanitizeHexColor(
      patch.titleGradientEnd,
      store.settings.titleGradientEnd
    );
  }
  if (typeof patch.titleHeadline === 'string') {
    store.settings.titleHeadline = patch.titleHeadline.trim().slice(0, 48) || 'VERIFY ACCOUNT';
  }
  if (typeof patch.titleSubtitleTemplate === 'string') {
    store.settings.titleSubtitleTemplate =
      patch.titleSubtitleTemplate.trim().slice(0, 96) || 'Code: {CODE} • {URL}';
  }
  if (typeof patch.bedrockPrefix === 'string') {
    store.settings.bedrockPrefix = patch.bedrockPrefix.trim().slice(0, 4);
  }
  if (typeof patch.joinDelaySeconds === 'number' && Number.isFinite(patch.joinDelaySeconds)) {
    store.settings.joinDelaySeconds = Math.min(30, Math.max(0, Math.round(patch.joinDelaySeconds)));
  }
  if (typeof patch.pollIntervalSeconds === 'number' && Number.isFinite(patch.pollIntervalSeconds)) {
    store.settings.pollIntervalSeconds = Math.min(300, Math.max(0, Math.round(patch.pollIntervalSeconds)));
  }
  if (typeof patch.respectRemoteConfig === 'boolean') {
    store.settings.respectRemoteConfig = patch.respectRemoteConfig;
  }
  if (typeof patch.enableSounds === 'boolean') {
    store.settings.enableSounds = patch.enableSounds;
  }
  if (typeof patch.allowRelink === 'boolean') {
    store.settings.allowRelink = patch.allowRelink;
  }
  if (typeof patch.requireVerifyForChat === 'boolean') {
    store.settings.requireVerifyForChat = patch.requireVerifyForChat;
  }
  if (typeof patch.blockCommandsWhileUnverified === 'boolean') {
    store.settings.blockCommandsWhileUnverified = patch.blockCommandsWhileUnverified;
  }
  if (Array.isArray(patch.allowedCommandsWhileUnverified)) {
    store.settings.allowedCommandsWhileUnverified = patch.allowedCommandsWhileUnverified
      .map((c) => String(c || '').trim().replace(/^\//, '').toLowerCase().slice(0, 32))
      .filter((c) => /^[a-z0-9_-]+$/.test(c))
      .slice(0, 25);
  }
  if (Array.isArray(patch.verifiedRewardCommands)) {
    store.settings.verifiedRewardCommands = patch.verifiedRewardCommands
      .map((c) => String(c || '').trim().replace(/^\//, '').slice(0, 180))
      .filter(Boolean)
      .slice(0, 10);
  }
  if (
    patch.titleMethod === 'skript' ||
    patch.titleMethod === 'minimessage' ||
    patch.titleMethod === 'vanilla'
  ) {
    store.settings.titleMethod = patch.titleMethod;
  }
  if (typeof patch.customVerifiedMessage === 'string') {
    store.settings.customVerifiedMessage =
      patch.customVerifiedMessage.trim().slice(0, 180) || 'Account linked to Discord @{DISCORD}!';
  }
  if (typeof patch.customUnverifiedPrompt === 'string') {
    store.settings.customUnverifiedPrompt =
      patch.customUnverifiedPrompt.trim().slice(0, 180) ||
      'Run /verify or open {URL} to link your Discord account.';
  }
  if (typeof patch.pluginSecret === 'string') {
    const cleanSecret = patch.pluginSecret.trim().slice(0, 200);
    if (!cleanSecret) {
      store.settings.pluginSecret = '';
    } else if (cleanSecret.length >= 12 && !/\s/.test(cleanSecret)) {
      store.settings.pluginSecret = cleanSecret;
    }
  }
  persistStore(store);
  return getVerificationSettings();
}

function generateUniqueCode(existingCodes: Set<string>): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const bytes = crypto.randomBytes(6);
    let candidate = '';
    for (let i = 0; i < 6; i += 1) {
      candidate += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    if (!existingCodes.has(candidate)) {
      return candidate;
    }
  }
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

export function issueMinecraftVerificationCode(input: {
  minecraftName: string;
  minecraftUuid?: string;
  edition?: 'java' | 'bedrock';
  reuseExisting?: boolean;
}): PendingVerificationCode {
  const store = getStore();
  pruneExpiredCodes(store);

  const cleanName = input.minecraftName.trim().slice(0, 32);
  const cleanUuid = (input.minecraftUuid || '').trim().slice(0, 64);
  const inferredEdition: 'java' | 'bedrock' =
    input.edition === 'bedrock' || cleanName.startsWith('.') ? 'bedrock' : 'java';
  const normalizedName = cleanName.toLowerCase();
  const nowMs = Date.now();

  if (input.reuseExisting) {
    const existingActive = store.pendingCodes.find(
      (entry) =>
        (entry.minecraftName.toLowerCase() === normalizedName ||
          (cleanUuid && entry.minecraftUuid && entry.minecraftUuid === cleanUuid)) &&
        Date.parse(entry.expiresAt) - nowMs > 60_000
    );
    if (existingActive) {
      return existingActive;
    }
  }

  const existingCodes = new Set(store.pendingCodes.map((c) => c.code));
  const code = generateUniqueCode(existingCodes);
  const ttlMs = store.settings.codeTtlMinutes * 60_000;

  // Keep up to 2 previous unexpired codes for this player so rapid /verify or rejoin won't break a link in use
  let keptForPlayer = 0;
  store.pendingCodes = store.pendingCodes.filter((entry) => {
    if (entry.minecraftName.toLowerCase() === normalizedName) {
      keptForPlayer += 1;
      return keptForPlayer <= 2;
    }
    return true;
  });

  const record: PendingVerificationCode = {
    code,
    minecraftName: cleanName,
    minecraftUuid: cleanUuid,
    edition: inferredEdition,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + ttlMs).toISOString(),
  };

  store.pendingCodes.unshift(record);
  if (store.pendingCodes.length > MAX_PENDING_CODES) {
    store.pendingCodes = store.pendingCodes.slice(0, MAX_PENDING_CODES);
  }
  upsertUnregisteredRecord(store, {
    minecraftName: cleanName,
    minecraftUuid: cleanUuid,
    edition: inferredEdition,
    reason: 'pending_code',
    activeCode: record.code,
    codeExpiresAt: record.expiresAt,
  });
  persistStore(store);
  return record;
}

function makeUnregisteredKey(minecraftName: string, minecraftUuid?: string): string {
  const uuidHex = (minecraftUuid || '').trim().toLowerCase().replace(/-/g, '');
  if (/^[0-9a-f]{32}$/.test(uuidHex)) return `uuid_${uuidHex}`;
  return `ign_${minecraftName.trim().toLowerCase()}`;
}

function upsertUnregisteredRecord(
  store: VerificationStoreData,
  input: {
    minecraftName: string;
    minecraftUuid?: string;
    edition?: 'java' | 'bedrock';
    reason: UnregisteredPlayerRecord['reason'];
    activeCode?: string | null;
    codeExpiresAt?: string | null;
  }
): UnregisteredPlayerRecord {
  const cleanName = input.minecraftName.trim().slice(0, 32);
  const cleanUuid = (input.minecraftUuid || '').trim().slice(0, 64);
  const edition: 'java' | 'bedrock' =
    input.edition === 'bedrock' || cleanName.startsWith('.') ? 'bedrock' : 'java';
  const key = makeUnregisteredKey(cleanName, cleanUuid);
  const nameLower = cleanName.toLowerCase();
  const nowIso = new Date().toISOString();

  const existingIdx = store.unregisteredPlayers.findIndex(
    (entry) =>
      entry.id === key ||
      entry.minecraftName.toLowerCase() === nameLower ||
      (cleanUuid && entry.minecraftUuid && entry.minecraftUuid.toLowerCase() === cleanUuid.toLowerCase())
  );

  if (existingIdx >= 0) {
    const existing = store.unregisteredPlayers[existingIdx];
    const nextReason: UnregisteredPlayerRecord['reason'] =
      input.reason === 'pending_code' || input.reason === 'admin_unverified'
        ? input.reason
        : existing.reason === 'admin_unverified'
        ? 'admin_unverified'
        : existing.activeCode && existing.codeExpiresAt && Date.parse(existing.codeExpiresAt) > Date.now()
        ? 'pending_code'
        : 'seen_unverified';
    const updated: UnregisteredPlayerRecord = {
      ...existing,
      id: key,
      minecraftName: cleanName,
      minecraftUuid: cleanUuid || existing.minecraftUuid,
      edition,
      reason: nextReason,
      activeCode: input.activeCode !== undefined ? input.activeCode : existing.activeCode,
      codeExpiresAt: input.codeExpiresAt !== undefined ? input.codeExpiresAt : existing.codeExpiresAt,
      lastSeenAt: nowIso,
      attempts: (existing.attempts || 1) + 1,
    };
    store.unregisteredPlayers.splice(existingIdx, 1);
    store.unregisteredPlayers.unshift(updated);
    return updated;
  }

  const created: UnregisteredPlayerRecord = {
    id: key,
    minecraftName: cleanName,
    minecraftUuid: cleanUuid,
    edition,
    reason: input.reason,
    activeCode: input.activeCode ?? null,
    codeExpiresAt: input.codeExpiresAt ?? null,
    firstSeenAt: nowIso,
    lastSeenAt: nowIso,
    attempts: 1,
  };
  store.unregisteredPlayers.unshift(created);
  if (store.unregisteredPlayers.length > MAX_UNREGISTERED) {
    store.unregisteredPlayers = store.unregisteredPlayers.slice(0, MAX_UNREGISTERED);
  }
  return created;
}

export function recordUnregisteredPlayerSeen(input: {
  minecraftName: string;
  minecraftUuid?: string;
  edition?: 'java' | 'bedrock';
}): void {
  const raw = input.minecraftName.trim();
  if (!raw || raw.length < 2 || raw.length > 32) return;
  // Skip raw Discord snowflakes or Google IDs so only Minecraft IGNs/UUIDs are listed
  if (/^\d{15,24}$/.test(raw) || raw.startsWith('google:')) return;
  const cleanHex = raw.toLowerCase().replace(/-/g, '');
  if (/^[0-9a-f]{32}$/.test(cleanHex)) return;

  const store = getStore();
  pruneExpiredCodes(store);
  const existingProfile = store.profiles.find(
    (p) => p.minecraftName.toLowerCase() === raw.toLowerCase()
  );
  if (existingProfile) return;

  upsertUnregisteredRecord(store, {
    minecraftName: raw,
    minecraftUuid: input.minecraftUuid,
    edition: input.edition,
    reason: 'seen_unverified',
  });
  persistStore(store);
}

export function listUnregisteredPlayers(): UnregisteredPlayerRecord[] {
  const store = getStore();
  pruneExpiredCodes(store);
  const nowMs = Date.now();
  const profileNames = new Set(store.profiles.map((p) => p.minecraftName.toLowerCase()));
  const byName = new Map<string, UnregisteredPlayerRecord>();

  for (const item of store.unregisteredPlayers) {
    const key = item.minecraftName.toLowerCase();
    if (profileNames.has(key)) continue;
    const activePending = store.pendingCodes.find(
      (c) => c.minecraftName.toLowerCase() === key && Date.parse(c.expiresAt) > nowMs
    );
    byName.set(key, {
      ...item,
      reason: activePending
        ? 'pending_code'
        : item.reason === 'pending_code'
        ? 'seen_unverified'
        : item.reason,
      activeCode: activePending?.code ?? null,
      codeExpiresAt: activePending?.expiresAt ?? null,
    });
  }

  for (const pending of store.pendingCodes) {
    const key = pending.minecraftName.toLowerCase();
    if (profileNames.has(key) || byName.has(key)) continue;
    byName.set(key, {
      id: makeUnregisteredKey(pending.minecraftName, pending.minecraftUuid),
      minecraftName: pending.minecraftName,
      minecraftUuid: pending.minecraftUuid,
      edition: pending.edition,
      reason: 'pending_code',
      activeCode: pending.code,
      codeExpiresAt: pending.expiresAt,
      firstSeenAt: pending.createdAt,
      lastSeenAt: pending.createdAt,
      attempts: 1,
    });
  }

  return Array.from(byName.values()).sort(
    (a, b) => (Date.parse(b.lastSeenAt) || 0) - (Date.parse(a.lastSeenAt) || 0)
  );
}

export function deleteUnregisteredPlayerById(id: string): boolean {
  const clean = id.trim().toLowerCase();
  if (!clean) return false;
  const store = getStore();
  const idx = store.unregisteredPlayers.findIndex(
    (u) => u.id.toLowerCase() === clean || u.minecraftName.toLowerCase() === clean
  );
  if (idx === -1) return false;
  const [removed] = store.unregisteredPlayers.splice(idx, 1);
  const removedLower = removed.minecraftName.toLowerCase();
  store.pendingCodes = store.pendingCodes.filter(
    (c) => c.minecraftName.toLowerCase() !== removedLower
  );
  persistStore(store);
  return true;
}

export function listPendingCodes(): PendingVerificationCode[] {
  const store = getStore();
  pruneExpiredCodes(store);
  return [...store.pendingCodes];
}

export interface DiscordOAuthUser {
  id: string;
  username: string;
  globalName: string;
  avatarUrl: string;
}

export function upsertVerifiedProfileFromPending(params: {
  minecraftName: string;
  minecraftUuid: string;
  edition: 'java' | 'bedrock';
  discordUser: DiscordOAuthUser;
  authMethod?: PlayerAuthMethod;
  discordServerVerified?: boolean;
  googleUid?: string;
  bio?: string;
  favoriteMode?: string;
  clan?: string;
  playstyleTag?: string;
}): PlayerProfile {
  const store = getStore();
  const existingByDiscord = store.profiles.find((p) => p.discordId === params.discordUser.id);
  const existingByIgn = store.profiles.find(
    (p) => p.minecraftName.toLowerCase() === params.minecraftName.toLowerCase()
  );

  // Remove stale profile links for this account or Minecraft IGN so the link remains 1-to-1
  store.profiles = store.profiles.filter(
    (p) =>
      p.discordId !== params.discordUser.id &&
      p.minecraftName.toLowerCase() !== params.minecraftName.toLowerCase()
  );

  // Move player out of unregisteredPlayers once verified
  const ignLower = params.minecraftName.toLowerCase();
  const uuidLower = (params.minecraftUuid || '').toLowerCase();
  store.unregisteredPlayers = store.unregisteredPlayers.filter(
    (u) =>
      u.minecraftName.toLowerCase() !== ignLower &&
      (!uuidLower || !u.minecraftUuid || u.minecraftUuid.toLowerCase() !== uuidLower)
  );

  const nowIso = new Date().toISOString();
  const baseExisting = existingByDiscord || existingByIgn;
  const authMethod: PlayerAuthMethod = params.authMethod ?? 'discord_oauth';
  const profileId =
    authMethod === 'google' && params.googleUid
      ? `plr_google_${params.googleUid}`
      : `plr_${params.discordUser.id}`;
  const profile: PlayerProfile = {
    id: profileId,
    minecraftName: params.minecraftName,
    minecraftUuid: params.minecraftUuid,
    edition: params.edition,
    discordId: params.discordUser.id,
    discordUsername: params.discordUser.username,
    discordGlobalName: params.discordUser.globalName || params.discordUser.username,
    discordAvatarUrl: params.discordUser.avatarUrl,
    authMethod,
    discordServerVerified:
      typeof params.discordServerVerified === 'boolean'
        ? params.discordServerVerified
        : authMethod === 'discord_lookup',
    ...(params.googleUid ? { googleUid: params.googleUid } : {}),
    discordSyncedNickname: authMethod === 'google' ? undefined : baseExisting?.discordSyncedNickname,
    discordNicknameSyncStatus: authMethod === 'google' ? 'skipped' : baseExisting?.discordNicknameSyncStatus,
    discordNicknameSyncNote:
      authMethod === 'google'
        ? 'Verified with Google ID (no Discord account).'
        : baseExisting?.discordNicknameSyncNote,
    verifiedAt: baseExisting?.verifiedAt || nowIso,
    updatedAt: nowIso,
    bio: (params.bio ?? baseExisting?.bio ?? '').trim().slice(0, 220),
    favoriteMode: (params.favoriteMode ?? baseExisting?.favoriteMode ?? 'Survival SMP').trim().slice(0, 60),
    clan: (params.clan ?? baseExisting?.clan ?? '').trim().slice(0, 48),
    playstyleTag: (params.playstyleTag ?? baseExisting?.playstyleTag ?? 'Verified Member').trim().slice(0, 40),
  };

  store.profiles.unshift(profile);
  if (store.profiles.length > MAX_PROFILES) {
    store.profiles = store.profiles.slice(0, MAX_PROFILES);
  }
  persistStore(store);

  return profile;
}

export function redeemVerificationCodeForDiscordUser(params: {
  code: string;
  discordUser: DiscordOAuthUser;
  authMethod?: PlayerAuthMethod;
  discordServerVerified?: boolean;
  googleUid?: string;
  bio?: string;
  favoriteMode?: string;
  clan?: string;
  playstyleTag?: string;
}): { ok: true; profile: PlayerProfile } | { ok: false; error: string } {
  const store = getStore();
  pruneExpiredCodes(store);

  const cleanCode = params.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleanCode || cleanCode.length < 4) {
    return { ok: false, error: 'Enter the verification code shown inside Minecraft.' };
  }

  const idx = store.pendingCodes.findIndex((entry) => entry.code === cleanCode);
  if (idx === -1) {
    return {
      ok: false,
      error:
        'Verification code not found or expired. Run /verify inside Minecraft again for a fresh code.',
    };
  }

  const pending = store.pendingCodes[idx];
  if (Date.parse(pending.expiresAt) <= Date.now()) {
    store.pendingCodes.splice(idx, 1);
    persistStore(store);
    return {
      ok: false,
      error: 'This verification code has expired. Run /verify inside Minecraft to get a new code.',
    };
  }

  // Single-use: consume the pending code and clear any older pending codes for the same IGN
  const pendingIgn = pending.minecraftName.toLowerCase();
  store.pendingCodes = store.pendingCodes.filter(
    (entry, entryIdx) => entryIdx !== idx && entry.minecraftName.toLowerCase() !== pendingIgn
  );

  const profile = upsertVerifiedProfileFromPending({
    minecraftName: pending.minecraftName,
    minecraftUuid: pending.minecraftUuid,
    edition: pending.edition,
    discordUser: params.discordUser,
    authMethod: params.authMethod,
    discordServerVerified: params.discordServerVerified,
    googleUid: params.googleUid,
    bio: params.bio,
    favoriteMode: params.favoriteMode,
    clan: params.clan,
    playstyleTag: params.playstyleTag,
  });

  return { ok: true, profile };
}

export function updateProfileDiscordSync(
  discordId: string,
  syncPatch: {
    discordSyncedNickname?: string;
    discordNicknameSyncStatus: 'synced' | 'skipped' | 'failed';
    discordNicknameSyncNote?: string;
  }
): PlayerProfile | null {
  const store = getStore();
  const idx = store.profiles.findIndex((p) => p.discordId === discordId);
  if (idx === -1) return null;
  const updated: PlayerProfile = {
    ...store.profiles[idx],
    discordSyncedNickname: syncPatch.discordSyncedNickname,
    discordNicknameSyncStatus: syncPatch.discordNicknameSyncStatus,
    discordNicknameSyncNote: syncPatch.discordNicknameSyncNote,
    updatedAt: new Date().toISOString(),
  };
  store.profiles[idx] = updated;
  persistStore(store);
  return updated;
}

export function updatePlayerProfileByDiscordId(
  discordId: string,
  patch: {
    bio?: string;
    favoriteMode?: string;
    clan?: string;
    playstyleTag?: string;
  }
): PlayerProfile | null {
  const store = getStore();
  const idx = store.profiles.findIndex((p) => p.discordId === discordId);
  if (idx === -1) return null;
  const current = store.profiles[idx];
  const updated: PlayerProfile = {
    ...current,
    bio: patch.bio !== undefined ? patch.bio.trim().slice(0, 220) : current.bio,
    favoriteMode:
      patch.favoriteMode !== undefined
        ? patch.favoriteMode.trim().slice(0, 60)
        : current.favoriteMode,
    clan: patch.clan !== undefined ? patch.clan.trim().slice(0, 48) : current.clan,
    playstyleTag:
      patch.playstyleTag !== undefined
        ? patch.playstyleTag.trim().slice(0, 40)
        : current.playstyleTag,
    updatedAt: new Date().toISOString(),
  };
  store.profiles[idx] = updated;
  persistStore(store);
  return updated;
}

export function findProfileByDiscordId(discordId: string): PlayerProfile | null {
  const store = getStore();
  return store.profiles.find((p) => p.discordId === discordId) || null;
}

export function findProfileByIdentifier(identifier: string): PlayerProfile | null {
  const clean = identifier.trim().toLowerCase();
  if (!clean) return null;
  const cleanHex = clean.replace(/-/g, '');
  const isUuidLike = /^[0-9a-f]{32}$/.test(cleanHex);
  const store = getStore();
  return (
    store.profiles.find(
      (p) =>
        p.id.toLowerCase() === clean ||
        p.discordId.toLowerCase() === clean ||
        p.minecraftName.toLowerCase() === clean ||
        p.minecraftUuid.toLowerCase() === clean ||
        (isUuidLike && p.minecraftUuid.toLowerCase().replace(/-/g, '') === cleanHex) ||
        p.discordUsername.toLowerCase() === clean
    ) || null
  );
}

export function listPublicProfiles(search = '', maxCount = 60): PlayerProfile[] {
  const store = getStore();
  const q = search.trim().toLowerCase();
  const filtered = q
    ? store.profiles.filter(
        (p) =>
          p.minecraftName.toLowerCase().includes(q) ||
          p.discordUsername.toLowerCase().includes(q) ||
          p.discordGlobalName.toLowerCase().includes(q) ||
          (p.discordSyncedNickname || '').toLowerCase().includes(q) ||
          p.clan.toLowerCase().includes(q) ||
          p.favoriteMode.toLowerCase().includes(q)
      )
    : store.profiles;
  return filtered.slice(0, Math.min(200, Math.max(1, maxCount)));
}

export function unverifyProfileByIdentifier(identifier: string): PlayerProfile | null {
  const clean = identifier.trim().replace(/^@/, '').toLowerCase();
  if (!clean) return null;
  const cleanHex = clean.replace(/-/g, '');
  const isUuidLike = /^[0-9a-f]{32}$/.test(cleanHex);
  const store = getStore();
  const idx = store.profiles.findIndex(
    (p) =>
      p.id.toLowerCase() === clean ||
      p.discordId.toLowerCase() === clean ||
      p.minecraftName.toLowerCase() === clean ||
      p.minecraftUuid.toLowerCase() === clean ||
      (isUuidLike && p.minecraftUuid.toLowerCase().replace(/-/g, '') === cleanHex) ||
      p.discordUsername.toLowerCase() === clean
  );
  if (idx === -1) return null;
  const [removed] = store.profiles.splice(idx, 1);
  const removedIgn = removed.minecraftName.toLowerCase();
  const removedUuid = removed.minecraftUuid.toLowerCase();
  store.pendingCodes = store.pendingCodes.filter(
    (entry) =>
      entry.minecraftName.toLowerCase() !== removedIgn &&
      (!removedUuid || entry.minecraftUuid.toLowerCase() !== removedUuid)
  );
  upsertUnregisteredRecord(store, {
    minecraftName: removed.minecraftName,
    minecraftUuid: removed.minecraftUuid,
    edition: removed.edition,
    reason: 'admin_unverified',
    activeCode: null,
    codeExpiresAt: null,
  });
  persistStore(store);
  return removed;
}

export function deleteProfileById(id: string): boolean {
  return Boolean(unverifyProfileByIdentifier(id));
}
