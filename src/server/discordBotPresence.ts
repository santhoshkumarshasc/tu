import fs from 'fs';
import path from 'path';
import type WebSocket from 'ws';

const WS_CONNECTING = 0;
const WS_OPEN = 1;

export type DiscordBotPresenceStatus = 'online' | 'idle' | 'dnd' | 'invisible';

export type DiscordBotActivityType =
  | 'playing'
  | 'streaming'
  | 'listening'
  | 'watching'
  | 'competing'
  | 'custom';

export interface DiscordBotPresenceConfig {
  autoConnect: boolean;
  status: DiscordBotPresenceStatus;
  activityType: DiscordBotActivityType;
  activityText: string;
  streamUrl: string;
}

export interface DiscordBotSavedStatus {
  status: DiscordBotPresenceStatus;
  activityType: DiscordBotActivityType;
  activityText: string;
  streamUrl: string;
  savedAt: string;
}

export interface DiscordGatewayBotUser {
  id: string;
  username: string;
  displayName: string;
  tag: string;
  avatarUrl: string;
}

export type DiscordBotConnectionState = 'offline' | 'connecting' | 'online' | 'error';

export interface DiscordBotGatewayState {
  connectionState: DiscordBotConnectionState;
  connected: boolean;
  pingMs: number | null;
  guildCount: number;
  connectedSince: string | null;
  lastError: string | null;
  botUser: DiscordGatewayBotUser | null;
  presence: DiscordBotPresenceConfig;
  presenceUpdatedAt: string | null;
  keepAliveActive: boolean;
  previousStatus: DiscordBotSavedStatus | null;
  previousStatuses: DiscordBotSavedStatus[];
}

const DATA_DIR = process.env.VERCEL
  ? path.resolve('/tmp', '.data')
  : path.resolve(process.cwd(), '.data');
const PRESENCE_FILE = path.join(DATA_DIR, 'discord-bot-presence.json');
const GATEWAY_URL = 'wss://gateway.discord.gg/?v=10&encoding=json';
const MAX_PREVIOUS_STATUSES = 8;

const DEFAULT_PRESENCE_CONFIG: DiscordBotPresenceConfig = {
  autoConnect: true,
  status: 'online',
  activityType: 'playing',
  activityText: 'Tamil Ulagam SMP',
  streamUrl: '',
};

const ACTIVITY_TYPE_MAP: Record<DiscordBotActivityType, number> = {
  playing: 0,
  streaming: 1,
  listening: 2,
  watching: 3,
  custom: 4,
  competing: 5,
};

const ALLOWED_STREAM_HOSTS = new Set([
  'twitch.tv',
  'www.twitch.tv',
  'youtube.com',
  'www.youtube.com',
  'youtu.be',
]);

const FATAL_CLOSE_CODES = new Set([4004, 4010, 4011, 4012, 4013, 4014]);

export function isValidDiscordStreamUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_STREAM_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function sanitizePresenceConfig(input: Partial<DiscordBotPresenceConfig>): DiscordBotPresenceConfig {
  const validStatuses: DiscordBotPresenceStatus[] = ['online', 'idle', 'dnd', 'invisible'];
  const validActivities: DiscordBotActivityType[] = [
    'playing',
    'streaming',
    'listening',
    'watching',
    'competing',
    'custom',
  ];
  const status = validStatuses.includes(input.status as DiscordBotPresenceStatus)
    ? (input.status as DiscordBotPresenceStatus)
    : DEFAULT_PRESENCE_CONFIG.status;
  const activityType = validActivities.includes(input.activityType as DiscordBotActivityType)
    ? (input.activityType as DiscordBotActivityType)
    : DEFAULT_PRESENCE_CONFIG.activityType;
  const activityText =
    typeof input.activityText === 'string'
      ? input.activityText.trim().slice(0, 128)
      : DEFAULT_PRESENCE_CONFIG.activityText;
  const rawStreamUrl = typeof input.streamUrl === 'string' ? input.streamUrl.trim().slice(0, 240) : '';
  const streamUrl = isValidDiscordStreamUrl(rawStreamUrl) ? rawStreamUrl : '';
  const autoConnect =
    typeof input.autoConnect === 'boolean'
      ? input.autoConnect
      : DEFAULT_PRESENCE_CONFIG.autoConnect;

  return { autoConnect, status, activityType, activityText, streamUrl };
}

function sanitizeSavedStatus(input: Partial<DiscordBotSavedStatus> | null | undefined): DiscordBotSavedStatus | null {
  if (!input || typeof input !== 'object') return null;
  const cleanPresence = sanitizePresenceConfig({
    status: input.status,
    activityType: input.activityType,
    activityText: input.activityText,
    streamUrl: input.streamUrl,
  });
  const savedAt =
    typeof input.savedAt === 'string' && input.savedAt.trim()
      ? input.savedAt.trim().slice(0, 40)
      : new Date().toISOString();
  return {
    status: cleanPresence.status,
    activityType: cleanPresence.activityType,
    activityText: cleanPresence.activityText,
    streamUrl: cleanPresence.streamUrl,
    savedAt,
  };
}

function isSameStatusSignature(
  a: Pick<DiscordBotPresenceConfig, 'status' | 'activityType' | 'activityText' | 'streamUrl'>,
  b: Pick<DiscordBotPresenceConfig, 'status' | 'activityType' | 'activityText' | 'streamUrl'>
): boolean {
  return (
    a.status === b.status &&
    a.activityType === b.activityType &&
    a.activityText.trim() === b.activityText.trim() &&
    a.streamUrl.trim() === b.streamUrl.trim()
  );
}

function sanitizeSavedStatusList(input: unknown): DiscordBotSavedStatus[] {
  if (!Array.isArray(input)) return [];
  const deduped: DiscordBotSavedStatus[] = [];
  for (const raw of input) {
    const item = sanitizeSavedStatus(raw as Partial<DiscordBotSavedStatus>);
    if (!item) continue;
    if (deduped.some((existing) => isSameStatusSignature(existing, item))) continue;
    deduped.push(item);
    if (deduped.length >= MAX_PREVIOUS_STATUSES) break;
  }
  return deduped;
}

interface StoredPresenceDiskPayload extends DiscordBotPresenceConfig {
  updatedAt?: string | null;
  previousStatus?: DiscordBotSavedStatus | null;
  previousStatuses?: DiscordBotSavedStatus[];
}

function loadPresenceConfigFromDisk(): {
  presence: DiscordBotPresenceConfig;
  updatedAt: string | null;
  previousStatus: DiscordBotSavedStatus | null;
  previousStatuses: DiscordBotSavedStatus[];
  loadedFromFile: boolean;
} {
  try {
    if (!fs.existsSync(PRESENCE_FILE)) {
      return {
        presence: { ...DEFAULT_PRESENCE_CONFIG },
        updatedAt: null,
        previousStatus: null,
        previousStatuses: [],
        loadedFromFile: false,
      };
    }
    const raw = fs.readFileSync(PRESENCE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredPresenceDiskPayload>;
    const presence = sanitizePresenceConfig(parsed);
    const updatedAt =
      typeof parsed.updatedAt === 'string' && parsed.updatedAt.trim()
        ? parsed.updatedAt.trim().slice(0, 40)
        : null;
    let previousStatuses = sanitizeSavedStatusList(parsed.previousStatuses);
    const previousStatus =
      sanitizeSavedStatus(parsed.previousStatus) ?? previousStatuses[0] ?? null;
    if (previousStatus && !previousStatuses.some((s) => isSameStatusSignature(s, previousStatus))) {
      previousStatuses = [previousStatus, ...previousStatuses].slice(0, MAX_PREVIOUS_STATUSES);
    }
    return {
      presence,
      updatedAt,
      previousStatus,
      previousStatuses,
      loadedFromFile: true,
    };
  } catch {
    return {
      presence: { ...DEFAULT_PRESENCE_CONFIG },
      updatedAt: null,
      previousStatus: null,
      previousStatuses: [],
      loadedFromFile: false,
    };
  }
}

function savePresenceConfigToDisk(
  config: DiscordBotPresenceConfig,
  updatedAt: string | null,
  previousStatus: DiscordBotSavedStatus | null,
  previousStatuses: DiscordBotSavedStatus[]
): void {
  try {
    const resolvedTarget = path.resolve(PRESENCE_FILE);
    if (!resolvedTarget.startsWith(DATA_DIR + path.sep)) {
      return;
    }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpPath = `${resolvedTarget}.tmp.${process.pid}.${Date.now()}`;
    // Store ONLY non-secret presence settings — never write botToken to disk.
    const safePayload: StoredPresenceDiskPayload = {
      autoConnect: config.autoConnect,
      status: config.status,
      activityType: config.activityType,
      activityText: config.activityText,
      streamUrl: config.streamUrl,
      updatedAt: updatedAt || new Date().toISOString(),
      previousStatus: previousStatus ? { ...previousStatus } : null,
      previousStatuses: previousStatuses.slice(0, MAX_PREVIOUS_STATUSES),
    };
    fs.writeFileSync(tmpPath, JSON.stringify(safePayload, null, 2), 'utf8');
    fs.renameSync(tmpPath, resolvedTarget);
  } catch {
    // Non-fatal if filesystem is read-only
  }
}

function buildDiscordPresencePayload(presence: DiscordBotPresenceConfig): {
  since: number | null;
  activities: Array<Record<string, unknown>>;
  status: DiscordBotPresenceStatus;
  afk: boolean;
} {
  const text = presence.activityText.trim();
  const activities: Array<Record<string, unknown>> = [];

  if (text) {
    if (presence.activityType === 'custom') {
      activities.push({
        name: 'Custom Status',
        type: ACTIVITY_TYPE_MAP.custom,
        state: text,
      });
    } else if (
      presence.activityType === 'streaming' &&
      presence.streamUrl &&
      isValidDiscordStreamUrl(presence.streamUrl)
    ) {
      activities.push({
        name: text,
        type: ACTIVITY_TYPE_MAP.streaming,
        url: presence.streamUrl,
      });
    } else {
      const effectiveType =
        presence.activityType === 'streaming' ? 'playing' : presence.activityType;
      activities.push({
        name: text,
        type: ACTIVITY_TYPE_MAP[effectiveType],
      });
    }
  }

  return {
    since: presence.status === 'idle' ? Date.now() : null,
    activities,
    status: presence.status,
    afk: presence.status === 'idle',
  };
}

function explainCloseCode(code: number): string {
  switch (code) {
    case 4004:
      return 'Invalid Discord Bot Token (Close 4004). Update the token in Admin → Discord.';
    case 4010:
      return 'Invalid Discord Gateway shard configuration (Close 4010).';
    case 4011:
      return 'Discord Bot requires sharding due to server count (Close 4011).';
    case 4012:
      return 'Unsupported Discord Gateway version (Close 4012).';
    case 4013:
      return 'Invalid Discord Gateway intents (Close 4013).';
    case 4014:
      return 'Disallowed Discord Gateway intents (Close 4014).';
    default:
      return `Discord Gateway disconnected (Code ${code}).`;
  }
}

interface GatewayPayload {
  op: number;
  d?: unknown;
  s?: number | null;
  t?: string | null;
}

class DiscordBotPresenceManager {
  private ws: WebSocket | null = null;
  private activeToken = '';
  private seq: number | null = null;
  private sessionId: string | null = null;
  private resumeGatewayUrl: string | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private initialHeartbeatTimer: ReturnType<typeof setTimeout> | null = null;
  private presenceRefreshTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatAcked = true;
  private lastHeartbeatSentAt = 0;
  private reconnectAttempts = 0;
  private manualDisconnect = false;
  private fatalError = false;
  private guildIds = new Set<string>();
  private connectionState: DiscordBotConnectionState = 'offline';
  private pingMs: number | null = null;
  private connectedSince: string | null = null;
  private lastError: string | null = null;
  private botUser: DiscordGatewayBotUser | null = null;
  private presence: DiscordBotPresenceConfig;
  private presenceUpdatedAt: string | null = null;
  private previousStatus: DiscordBotSavedStatus | null = null;
  private previousStatuses: DiscordBotSavedStatus[] = [];
  private localStateModified = false;
  private mutatedInSession = false;
  private readyWaiters: Array<(state: DiscordBotGatewayState) => void> = [];

  constructor() {
    const loaded = loadPresenceConfigFromDisk();
    this.presence = loaded.presence;
    this.presenceUpdatedAt = loaded.updatedAt;
    this.previousStatus = loaded.previousStatus;
    this.previousStatuses = loaded.previousStatuses;
    this.localStateModified = loaded.loadedFromFile;
    this.ensureWatchdog();
    this.ensurePresenceRefresh();
  }

  private persistToDisk(): void {
    savePresenceConfigToDisk(
      this.presence,
      this.presenceUpdatedAt,
      this.previousStatus,
      this.previousStatuses
    );
  }

  private recordPreviousStatus(prev: DiscordBotPresenceConfig): void {
    const snapshot: DiscordBotSavedStatus = {
      status: prev.status,
      activityType: prev.activityType,
      activityText: prev.activityText,
      streamUrl: prev.streamUrl,
      savedAt: new Date().toISOString(),
    };
    this.previousStatus = snapshot;
    this.previousStatuses = [
      snapshot,
      ...this.previousStatuses.filter((item) => !isSameStatusSignature(item, snapshot)),
    ].slice(0, MAX_PREVIOUS_STATUSES);
  }

  public hydrateFromRemote(
    remotePresence?: Partial<DiscordBotPresenceConfig> | null,
    remoteHistory?: DiscordBotSavedStatus[] | null,
    remoteUpdatedAt?: string | null
  ): void {
    let changed = false;
    let presenceChanged = false;
    if (remotePresence) {
      const remoteMs = remoteUpdatedAt ? Date.parse(remoteUpdatedAt) : NaN;
      const localMs = this.presenceUpdatedAt ? Date.parse(this.presenceUpdatedAt) : NaN;
      const remoteIsNewer =
        Number.isFinite(remoteMs) && (!Number.isFinite(localMs) || remoteMs > localMs);
      const shouldApplyRemote =
        !this.localStateModified || (!this.mutatedInSession && (!Number.isFinite(localMs) || remoteIsNewer));

      if (shouldApplyRemote) {
        const nextPresence = sanitizePresenceConfig(remotePresence);
        if (
          !isSameStatusSignature(this.presence, nextPresence) ||
          this.presence.autoConnect !== nextPresence.autoConnect
        ) {
          this.presence = nextPresence;
          presenceChanged = true;
          changed = true;
        }
        if (remoteUpdatedAt && remoteUpdatedAt !== this.presenceUpdatedAt) {
          this.presenceUpdatedAt = remoteUpdatedAt;
          changed = true;
        }
        this.localStateModified = true;
      }
    }

    if (Array.isArray(remoteHistory) && remoteHistory.length > 0) {
      const merged = sanitizeSavedStatusList([...this.previousStatuses, ...remoteHistory]);
      merged.sort((a, b) => (Date.parse(b.savedAt) || 0) - (Date.parse(a.savedAt) || 0));
      const trimmed = merged.slice(0, MAX_PREVIOUS_STATUSES);
      const historyChanged =
        trimmed.length !== this.previousStatuses.length ||
        trimmed.some((item, idx) => !isSameStatusSignature(item, this.previousStatuses[idx]));
      if (historyChanged) {
        this.previousStatuses = trimmed;
        this.previousStatus = trimmed[0] ?? null;
        changed = true;
      }
    }

    if (changed) {
      this.persistToDisk();
    }
    if (presenceChanged && this.connectionState === 'online') {
      this.sendPresenceUpdate();
    }
  }

  public clearPreviousStatuses(index?: number): DiscordBotGatewayState {
    if (typeof index === 'number' && Number.isInteger(index) && index >= 0) {
      this.previousStatuses = this.previousStatuses.filter((_, idx) => idx !== index);
      this.previousStatus = this.previousStatuses[0] ?? null;
    } else {
      this.previousStatuses = [];
      this.previousStatus = null;
    }
    this.localStateModified = true;
    this.mutatedInSession = true;
    this.presenceUpdatedAt = new Date().toISOString();
    this.persistToDisk();
    return this.getState();
  }

  private ensureWatchdog(): void {
    if (this.watchdogTimer || process.env.VERCEL) return;
    this.watchdogTimer = setInterval(() => {
      if (
        this.manualDisconnect ||
        this.fatalError ||
        !this.presence.autoConnect ||
        !this.activeToken ||
        this.reconnectTimer
      ) {
        return;
      }
      const socketActive =
        this.ws &&
        (this.ws.readyState === WS_OPEN || this.ws.readyState === WS_CONNECTING);
      if (!socketActive) {
        this.openSocket();
      }
    }, 20_000);
    if (typeof this.watchdogTimer.unref === 'function') {
      this.watchdogTimer.unref();
    }
  }

  private ensurePresenceRefresh(): void {
    if (this.presenceRefreshTimer || process.env.VERCEL) return;
    // Periodically re-assert the saved presence so Discord never clears or drifts our custom status.
    this.presenceRefreshTimer = setInterval(() => {
      if (
        this.manualDisconnect ||
        this.fatalError ||
        this.connectionState !== 'online' ||
        !this.ws ||
        this.ws.readyState !== WS_OPEN
      ) {
        return;
      }
      this.sendPresenceUpdate();
    }, 240_000);
    if (typeof this.presenceRefreshTimer.unref === 'function') {
      this.presenceRefreshTimer.unref();
    }
  }

  public getPresenceConfig(): DiscordBotPresenceConfig {
    return { ...this.presence };
  }

  public getState(): DiscordBotGatewayState {
    return {
      connectionState: this.connectionState,
      connected: this.connectionState === 'online',
      pingMs: this.pingMs,
      guildCount: this.guildIds.size,
      connectedSince: this.connectedSince,
      lastError: this.lastError,
      botUser: this.botUser ? { ...this.botUser } : null,
      presence: { ...this.presence },
      presenceUpdatedAt: this.presenceUpdatedAt,
      keepAliveActive: Boolean(this.presence.autoConnect && !this.manualDisconnect && !this.fatalError),
      previousStatus: this.previousStatus ? { ...this.previousStatus } : null,
      previousStatuses: this.previousStatuses.map((item) => ({ ...item })),
    };
  }

  private resolveReadyWaiters(): void {
    if (this.readyWaiters.length === 0) return;
    const snapshot = this.getState();
    const pending = this.readyWaiters.splice(0, this.readyWaiters.length);
    for (const resolve of pending) {
      resolve(snapshot);
    }
  }

  private waitForReadyOrError(timeoutMs = 5500): Promise<DiscordBotGatewayState> {
    if (this.connectionState === 'online' || this.connectionState === 'error') {
      return Promise.resolve(this.getState());
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        const idx = this.readyWaiters.indexOf(onDone);
        if (idx >= 0) this.readyWaiters.splice(idx, 1);
        resolve(this.getState());
      }, timeoutMs);
      const onDone = (state: DiscordBotGatewayState) => {
        clearTimeout(timer);
        resolve(state);
      };
      this.readyWaiters.push(onDone);
    });
  }

  private clearHeartbeat(): void {
    if (this.initialHeartbeatTimer) {
      clearTimeout(this.initialHeartbeatTimer);
      this.initialHeartbeatTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private sendJson(payload: GatewayPayload): boolean {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private sendHeartbeat(): void {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return;
    if (!this.heartbeatAcked) {
      // Zombie connection detected — force reconnect.
      try {
        this.ws.close(4009, 'Heartbeat ACK timeout');
      } catch {
        this.ws.terminate();
      }
      return;
    }
    this.heartbeatAcked = false;
    this.lastHeartbeatSentAt = Date.now();
    this.sendJson({ op: 1, d: this.seq });
  }

  private startHeartbeat(intervalMs: number): void {
    this.clearHeartbeat();
    this.heartbeatAcked = true;
    const safeInterval = Math.max(5_000, Math.min(intervalMs, 120_000));
    const quickInitialDelay = Math.min(2_500, Math.floor(safeInterval * 0.1));
    this.initialHeartbeatTimer = setTimeout(() => {
      this.sendHeartbeat();
      this.heartbeatTimer = setInterval(() => {
        this.sendHeartbeat();
      }, safeInterval);
    }, quickInitialDelay);
  }

  private sendIdentifyOrResume(): void {
    if (!this.activeToken) return;
    if (this.sessionId && this.seq !== null) {
      this.sendJson({
        op: 6,
        d: {
          token: this.activeToken,
          session_id: this.sessionId,
          seq: this.seq,
        },
      });
      return;
    }
    this.sendIdentify();
  }

  private sendIdentify(): void {
    if (!this.activeToken) return;
    this.sendJson({
      op: 2,
      d: {
        token: this.activeToken,
        intents: 0,
        properties: {
          os: 'linux',
          browser: 'tamil-ulagam-portal',
          device: 'tamil-ulagam-portal',
        },
        presence: buildDiscordPresencePayload(this.presence),
      },
    });
  }

  public sendPresenceUpdate(): boolean {
    if (!this.ws || this.ws.readyState !== WS_OPEN || this.connectionState !== 'online') {
      return false;
    }
    return this.sendJson({
      op: 3,
      d: buildDiscordPresencePayload(this.presence),
    });
  }

  private scheduleReconnect(delayOverrideMs?: number): void {
    if (this.manualDisconnect || this.fatalError || !this.activeToken) return;
    this.clearReconnect();
    const backoffMs =
      delayOverrideMs ?? Math.min(60_000, 3_000 * Math.pow(2, this.reconnectAttempts));
    this.reconnectAttempts = Math.min(this.reconnectAttempts + 1, 6);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manualDisconnect && !this.fatalError && this.activeToken) {
        this.openSocket();
      }
    }, backoffMs);
  }

  private handleDispatch(eventName: string, data: Record<string, unknown>): void {
    if (eventName === 'RESUMED') {
      this.connectionState = 'online';
      this.connectedSince = this.connectedSince || new Date().toISOString();
      this.lastError = null;
      this.reconnectAttempts = 0;
      this.fatalError = false;
      this.sendPresenceUpdate();
      this.resolveReadyWaiters();
      return;
    }

    if (eventName === 'READY') {
      this.connectionState = 'online';
      this.connectedSince = new Date().toISOString();
      this.lastError = null;
      this.reconnectAttempts = 0;
      this.fatalError = false;
      if (typeof data.session_id === 'string' && data.session_id) {
        this.sessionId = data.session_id;
      }
      if (typeof data.resume_gateway_url === 'string' && data.resume_gateway_url.startsWith('wss://')) {
        this.resumeGatewayUrl = `${data.resume_gateway_url.replace(/\/+$/, '')}/?v=10&encoding=json`;
      }

      const user = (data.user || {}) as {
        id?: string;
        username?: string;
        global_name?: string | null;
        discriminator?: string;
        avatar?: string | null;
      };
      const id = String(user.id || '');
      const username = String(user.username || 'DiscordBot');
      const displayName = String(user.global_name || username);
      const discriminator = String(user.discriminator || '0');
      const tag = discriminator && discriminator !== '0' ? `${username}#${discriminator}` : username;
      const avatarHash = user.avatar ? String(user.avatar) : '';
      const avatarUrl =
        id && avatarHash
          ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(id)}/${encodeURIComponent(
              avatarHash
            )}.png?size=256`
          : 'https://cdn.discordapp.com/embed/avatars/0.png';

      this.botUser = { id, username, displayName, tag, avatarUrl };
      this.guildIds.clear();
      if (Array.isArray(data.guilds)) {
        for (const g of data.guilds) {
          if (g && typeof g === 'object' && 'id' in g) {
            this.guildIds.add(String((g as { id?: unknown }).id || ''));
          }
        }
      }

      // Immediately push the latest configured presence once ready.
      this.sendPresenceUpdate();
      this.resolveReadyWaiters();
      return;
    }

    if (eventName === 'GUILD_CREATE' && typeof data.id === 'string') {
      this.guildIds.add(data.id);
      return;
    }

    if (eventName === 'GUILD_DELETE' && typeof data.id === 'string' && !data.unavailable) {
      this.guildIds.delete(data.id);
    }
  }

  private openSocket(): void {
    this.clearHeartbeat();
    this.clearReconnect();

    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.close(1000, 'Reconnecting');
      } catch {
        // ignore close error
      }
      this.ws = null;
    }

    this.seq = null;
    this.connectionState = 'connecting';
    this.lastError = null;
    this.connectedSince = null;

    void this.openSocketAsync();
  }

  private async openSocketAsync(): Promise<void> {
    let socket: WebSocket;
    try {
      const wsModule = (await import('ws')) as unknown as {
        default?: typeof WebSocket;
        WebSocket?: typeof WebSocket;
      };
      const WebSocketCtor = wsModule.default || wsModule.WebSocket;
      if (!WebSocketCtor) {
        throw new Error('WebSocket client is unavailable in this server runtime.');
      }
      if (this.manualDisconnect) return;
      const gatewayTarget = this.sessionId && this.resumeGatewayUrl ? this.resumeGatewayUrl : GATEWAY_URL;
      socket = new WebSocketCtor(gatewayTarget);
    } catch (err) {
      this.connectionState = 'error';
      this.lastError =
        err instanceof Error ? err.message : 'Unable to open Discord Gateway connection.';
      this.resolveReadyWaiters();
      if (!process.env.VERCEL) {
        this.scheduleReconnect();
      }
      return;
    }

    this.ws = socket;

    socket.on('message', (rawData) => {
      if (this.ws !== socket) return;
      let payload: GatewayPayload;
      try {
        payload = JSON.parse(rawData.toString()) as GatewayPayload;
      } catch {
        return;
      }

      if (typeof payload.s === 'number') {
        this.seq = payload.s;
      }

      switch (payload.op) {
        case 10: {
          // Hello
          const data = (payload.d || {}) as { heartbeat_interval?: number };
          const interval =
            typeof data.heartbeat_interval === 'number' ? data.heartbeat_interval : 41_250;
          this.startHeartbeat(interval);
          this.sendIdentifyOrResume();
          break;
        }
        case 11: {
          // Heartbeat ACK
          this.heartbeatAcked = true;
          if (this.lastHeartbeatSentAt > 0) {
            this.pingMs = Math.max(1, Date.now() - this.lastHeartbeatSentAt);
          }
          break;
        }
        case 1: {
          // Heartbeat requested by Discord
          this.sendHeartbeat();
          break;
        }
        case 0: {
          // Dispatch
          if (payload.t && payload.d && typeof payload.d === 'object') {
            this.handleDispatch(payload.t, payload.d as Record<string, unknown>);
          }
          break;
        }
        case 7: {
          // Reconnect requested
          try {
            socket.close(4000, 'Gateway requested reconnect');
          } catch {
            socket.terminate();
          }
          break;
        }
        case 9: {
          // Invalid session — clear sessionId if non-resumable and re-identify
          const resumable = Boolean(payload.d);
          if (!resumable) {
            this.sessionId = null;
            this.resumeGatewayUrl = null;
            this.seq = null;
          }
          setTimeout(() => {
            if (this.ws === socket && socket.readyState === WS_OPEN) {
              this.sendIdentifyOrResume();
            }
          }, 1_500 + Math.floor(Math.random() * 2_000));
          break;
        }
        default:
          break;
      }
    });

    socket.on('error', (err) => {
      if (this.ws !== socket) return;
      this.lastError = err.message || 'Discord Gateway socket error.';
    });

    socket.on('close', (code) => {
      if (this.ws !== socket) return;
      this.clearHeartbeat();
      this.ws = null;
      this.connectedSince = null;
      this.pingMs = null;

      if (this.manualDisconnect) {
        this.connectionState = 'offline';
        this.lastError = null;
        this.resolveReadyWaiters();
        return;
      }

      if (FATAL_CLOSE_CODES.has(code)) {
        this.fatalError = true;
        this.connectionState = 'error';
        this.lastError = explainCloseCode(code);
        if (code === 4004) {
          this.botUser = null;
          this.guildIds.clear();
        }
        this.resolveReadyWaiters();
        return;
      }

      this.connectionState = 'connecting';
      this.lastError = `${explainCloseCode(code)} Reconnecting automatically…`;
      this.resolveReadyWaiters();
      this.scheduleReconnect();
    });
  }

  public async connect(
    token: string,
    options?: { forceReconnect?: boolean; enableAutoConnect?: boolean; waitForReady?: boolean }
  ): Promise<DiscordBotGatewayState> {
    const cleanToken = token.trim();
    if (!cleanToken) {
      this.connectionState = 'error';
      this.lastError = 'No Discord Bot Token found. Save a bot token in Admin → Discord first.';
      return this.getState();
    }

    if (options?.enableAutoConnect) {
      this.presence = { ...this.presence, autoConnect: true };
      this.localStateModified = true;
      this.mutatedInSession = true;
      this.presenceUpdatedAt = new Date().toISOString();
      this.persistToDisk();
    }

    const tokenChanged = this.activeToken !== cleanToken;
    if (tokenChanged || options?.forceReconnect) {
      this.sessionId = null;
      this.resumeGatewayUrl = null;
      this.seq = null;
    }
    const alreadyActive =
      this.ws &&
      (this.ws.readyState === WS_OPEN || this.ws.readyState === WS_CONNECTING) &&
      this.connectionState !== 'error';

    if (alreadyActive && !tokenChanged && !options?.forceReconnect) {
      if (this.connectionState === 'online') {
        this.sendPresenceUpdate();
      }
      return this.getState();
    }

    this.activeToken = cleanToken;
    this.manualDisconnect = false;
    this.fatalError = false;
    this.reconnectAttempts = 0;
    this.ensureWatchdog();
    this.ensurePresenceRefresh();
    this.openSocket();

    if (options?.waitForReady === false) {
      return this.getState();
    }
    return this.waitForReadyOrError(5500);
  }

  public disconnect(options?: { disableAutoConnect?: boolean }): DiscordBotGatewayState {
    if (options?.disableAutoConnect) {
      this.presence = { ...this.presence, autoConnect: false };
      this.localStateModified = true;
      this.mutatedInSession = true;
      this.presenceUpdatedAt = new Date().toISOString();
      this.persistToDisk();
    }
    this.manualDisconnect = true;
    this.fatalError = false;
    this.sessionId = null;
    this.resumeGatewayUrl = null;
    this.seq = null;
    this.clearReconnect();
    this.clearHeartbeat();

    if (this.ws) {
      try {
        this.ws.removeAllListeners();
        this.ws.close(1000, 'Disconnected by admin');
      } catch {
        // ignore close errors
      }
      this.ws = null;
    }

    this.connectionState = 'offline';
    this.pingMs = null;
    this.connectedSince = null;
    this.lastError = null;
    this.resolveReadyWaiters();
    return this.getState();
  }

  public async updatePresence(
    patch: Partial<DiscordBotPresenceConfig>,
    tokenIfOffline?: string
  ): Promise<{ state: DiscordBotGatewayState; liveUpdated: boolean }> {
    const previousPresence = { ...this.presence };
    const nextConfig = sanitizePresenceConfig({
      ...this.presence,
      ...patch,
    });
    if (!isSameStatusSignature(previousPresence, nextConfig)) {
      this.recordPreviousStatus(previousPresence);
    }
    this.presence = nextConfig;
    this.localStateModified = true;
    this.mutatedInSession = true;
    this.presenceUpdatedAt = new Date().toISOString();
    this.persistToDisk();

    if (nextConfig.autoConnect && this.manualDisconnect) {
      this.manualDisconnect = false;
    }

    if (this.connectionState === 'online') {
      const liveUpdated = this.sendPresenceUpdate();
      return { state: this.getState(), liveUpdated };
    }

    const effectiveToken = tokenIfOffline?.trim() || this.activeToken;
    if (effectiveToken && nextConfig.autoConnect && !this.manualDisconnect) {
      const state = await this.connect(effectiveToken, { waitForReady: true });
      return { state, liveUpdated: state.connected };
    }

    return { state: this.getState(), liveUpdated: false };
  }

  public syncActiveTokenIfChanged(token: string): void {
    const cleanToken = token.trim();
    if (!cleanToken || !this.presence.autoConnect) return;
    if (this.manualDisconnect) return;

    const tokenChanged = this.activeToken !== cleanToken;
    if (tokenChanged) {
      this.fatalError = false;
      this.reconnectAttempts = 0;
      void this.connect(cleanToken, { forceReconnect: true, waitForReady: false });
      return;
    }

    if (this.fatalError) return;
    if (
      this.ws &&
      (this.ws.readyState === WS_OPEN || this.ws.readyState === WS_CONNECTING)
    ) {
      return;
    }
    if (this.reconnectTimer) return;
    void this.connect(cleanToken, { waitForReady: false });
  }

  public maybeAutoConnect(token: string): void {
    this.syncActiveTokenIfChanged(token);
  }
}

const globalForDiscord = globalThis as unknown as {
  __tuDiscordBotPresenceManager?: DiscordBotPresenceManager;
};

export const discordBotPresence: DiscordBotPresenceManager =
  globalForDiscord.__tuDiscordBotPresenceManager ??
  (globalForDiscord.__tuDiscordBotPresenceManager = new DiscordBotPresenceManager());
