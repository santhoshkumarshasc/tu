import fs from 'fs';
import path from 'path';

export type LoginUserProvider = 'google' | 'discord_oauth' | 'discord_lookup';
export type LoginUserRole = 'owner' | 'admin' | 'player';

export interface LoginUserRecord {
  id: string;
  provider: LoginUserProvider;
  providerUserId: string;
  displayName: string;
  username: string;
  email: string;
  avatarUrl: string;
  role: LoginUserRole;
  loginCount: number;
  firstLoginAt: string;
  lastLoginAt: string;
  lastPath: string;
}

export interface RecordLoginUserInput {
  provider: LoginUserProvider;
  providerUserId: string;
  displayName?: string;
  username?: string;
  email?: string;
  avatarUrl?: string;
  role?: LoginUserRole;
  lastPath?: string;
  nowIso?: string;
}

interface LoginUserStoreData {
  users: LoginUserRecord[];
}

const DATA_DIR = process.env.VERCEL
  ? path.resolve('/tmp', '.data')
  : path.resolve(process.cwd(), '.data');
const DEFAULT_STORE_FILE = path.join(DATA_DIR, 'login-users.json');
const MAX_LOGIN_USERS = 1000;

declare global {
  var __tuLoginUserStore: LoginUserStoreData | undefined;
  var __tuLoginUserStoreMtimeMs: number | undefined;
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function sanitizePath(raw: unknown): string {
  const clean = sanitizeText(raw, 120);
  if (!clean) return '/';
  return clean.startsWith('/') ? clean : `/${clean}`;
}

function sanitizeAvatarUrl(raw: unknown): string {
  const clean = sanitizeText(raw, 500);
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function normalizeProvider(raw: unknown): LoginUserProvider | null {
  if (raw === 'google' || raw === 'discord_oauth' || raw === 'discord_lookup') {
    return raw;
  }
  return null;
}

function normalizeRole(raw: unknown): LoginUserRole {
  if (raw === 'owner' || raw === 'admin' || raw === 'player') {
    return raw;
  }
  return 'player';
}

export function buildLoginUserId(provider: LoginUserProvider, providerUserId: string): string {
  const prefix = provider === 'google' ? 'google' : 'discord';
  const cleanId = providerUserId.trim().replace(/[^a-zA-Z0-9._:-]/g, '_').slice(0, 96);
  return `${prefix}:${cleanId}`;
}

function sortAndCapUsers(users: LoginUserRecord[]): LoginUserRecord[] {
  return [...users]
    .sort((a, b) => Date.parse(b.lastLoginAt) - Date.parse(a.lastLoginAt))
    .slice(0, MAX_LOGIN_USERS);
}

function loadStoreFromFile(storeFile: string): { data: LoginUserStoreData; mtimeMs: number } {
  try {
    if (!fs.existsSync(storeFile)) {
      return { data: { users: [] }, mtimeMs: 0 };
    }
    const stat = fs.statSync(storeFile);
    const raw = fs.readFileSync(storeFile, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<LoginUserStoreData>;
    const users: LoginUserRecord[] = Array.isArray(parsed.users)
      ? parsed.users
          .filter((item): item is LoginUserRecord => {
            if (!item || typeof item !== 'object') return false;
            return (
              typeof item.id === 'string' &&
              normalizeProvider(item.provider) !== null &&
              typeof item.providerUserId === 'string' &&
              item.providerUserId.trim().length > 0
            );
          })
          .map((item) => ({
            id: sanitizeText(item.id, 120),
            provider: normalizeProvider(item.provider) || 'google',
            providerUserId: sanitizeText(item.providerUserId, 96),
            displayName: sanitizeText(item.displayName, 80) || 'Player',
            username: sanitizeText(item.username, 80),
            email: sanitizeText(item.email, 160),
            avatarUrl: sanitizeAvatarUrl(item.avatarUrl),
            role: normalizeRole(item.role),
            loginCount:
              typeof item.loginCount === 'number' && Number.isFinite(item.loginCount) && item.loginCount >= 1
                ? Math.floor(item.loginCount)
                : 1,
            firstLoginAt:
              typeof item.firstLoginAt === 'string' && item.firstLoginAt
                ? item.firstLoginAt
                : new Date().toISOString(),
            lastLoginAt:
              typeof item.lastLoginAt === 'string' && item.lastLoginAt
                ? item.lastLoginAt
                : new Date().toISOString(),
            lastPath: sanitizePath(item.lastPath),
          }))
      : [];
    return {
      data: { users: sortAndCapUsers(users) },
      mtimeMs: stat.mtimeMs,
    };
  } catch {
    return { data: { users: [] }, mtimeMs: 0 };
  }
}

function persistStoreToFile(storeFile: string, data: LoginUserStoreData): number {
  try {
    fs.mkdirSync(path.dirname(storeFile), { recursive: true });
    const tmpFile = `${storeFile}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpFile, storeFile);
    return fs.statSync(storeFile).mtimeMs;
  } catch {
    return 0;
  }
}

export function createLoginUserStore(options?: {
  storeFile?: string;
  persist?: boolean;
}) {
  const storeFile = options?.storeFile || DEFAULT_STORE_FILE;
  const shouldPersist = options?.persist !== false;
  let instanceData: LoginUserStoreData | null = null;

  const getStore = (): LoginUserStoreData => {
    if (!options?.storeFile && shouldPersist) {
      let diskMtime = 0;
      try {
        if (fs.existsSync(storeFile)) {
          diskMtime = fs.statSync(storeFile).mtimeMs;
        }
      } catch {
        diskMtime = 0;
      }
      if (
        !globalThis.__tuLoginUserStore ||
        (diskMtime > 0 && diskMtime !== (globalThis.__tuLoginUserStoreMtimeMs || 0))
      ) {
        const loaded = loadStoreFromFile(storeFile);
        globalThis.__tuLoginUserStore = loaded.data;
        globalThis.__tuLoginUserStoreMtimeMs = loaded.mtimeMs;
      }
      return globalThis.__tuLoginUserStore;
    }

    if (!instanceData) {
      instanceData = shouldPersist ? loadStoreFromFile(storeFile).data : { users: [] };
    }
    return instanceData;
  };

  const persist = (data: LoginUserStoreData): void => {
    if (!shouldPersist) return;
    const nextMtime = persistStoreToFile(storeFile, data);
    if (!options?.storeFile && nextMtime > 0) {
      globalThis.__tuLoginUserStoreMtimeMs = nextMtime;
    }
  };

  const recordLoginUser = (input: RecordLoginUserInput): LoginUserRecord | null => {
    const provider = normalizeProvider(input.provider);
    const providerUserId = sanitizeText(input.providerUserId, 96);
    if (!provider || !providerUserId) return null;

    const store = getStore();
    const id = buildLoginUserId(provider, providerUserId);
    const nowIso =
      typeof input.nowIso === 'string' && !Number.isNaN(Date.parse(input.nowIso))
        ? new Date(input.nowIso).toISOString()
        : new Date().toISOString();

    const cleanEmail = sanitizeText(input.email, 160);
    const cleanUsername = sanitizeText(input.username, 80);
    const cleanDisplayName =
      sanitizeText(input.displayName, 80) ||
      cleanUsername ||
      (cleanEmail ? cleanEmail.split('@')[0] : 'Player');
    const cleanAvatar = sanitizeAvatarUrl(input.avatarUrl);
    const cleanRole = normalizeRole(input.role);
    const cleanPath = sanitizePath(input.lastPath);

    const existingIdx = store.users.findIndex((u) => u.id === id);
    let record: LoginUserRecord;

    if (existingIdx >= 0) {
      const prev = store.users[existingIdx];
      const nextProvider: LoginUserProvider =
        prev.provider === 'discord_oauth' && provider === 'discord_lookup'
          ? 'discord_oauth'
          : provider;
      const resolvedRole: LoginUserRole =
        cleanRole === 'owner'
          ? 'owner'
          : cleanRole === 'admin' && prev.role !== 'owner'
          ? 'admin'
          : prev.role === 'owner' || prev.role === 'admin'
          ? prev.role
          : cleanRole;

      record = {
        ...prev,
        provider: nextProvider,
        displayName: cleanDisplayName || prev.displayName,
        username: cleanUsername || prev.username,
        email: cleanEmail || prev.email,
        avatarUrl: cleanAvatar || prev.avatarUrl,
        role: resolvedRole,
        loginCount: prev.loginCount + 1,
        lastLoginAt: nowIso,
        lastPath: cleanPath || prev.lastPath,
      };
      store.users[existingIdx] = record;
    } else {
      record = {
        id,
        provider,
        providerUserId,
        displayName: cleanDisplayName,
        username: cleanUsername,
        email: cleanEmail,
        avatarUrl: cleanAvatar,
        role: cleanRole,
        loginCount: 1,
        firstLoginAt: nowIso,
        lastLoginAt: nowIso,
        lastPath: cleanPath,
      };
      store.users.unshift(record);
    }

    store.users = sortAndCapUsers(store.users);
    persist(store);
    return { ...record };
  };

  const listLoginUsers = (): {
    users: LoginUserRecord[];
    counts: {
      total: number;
      google: number;
      discordOAuth: number;
      discordLookup: number;
      admins: number;
    };
  } => {
    const store = getStore();
    const users = store.users.map((u) => ({ ...u }));
    let google = 0;
    let discordOAuth = 0;
    let discordLookup = 0;
    let admins = 0;
    for (const u of users) {
      if (u.provider === 'google') google += 1;
      else if (u.provider === 'discord_oauth') discordOAuth += 1;
      else discordLookup += 1;
      if (u.role === 'owner' || u.role === 'admin') admins += 1;
    }
    return {
      users,
      counts: {
        total: users.length,
        google,
        discordOAuth,
        discordLookup,
        admins,
      },
    };
  };

  const deleteLoginUser = (id: string): boolean => {
    const cleanId = sanitizeText(id, 120);
    if (!cleanId) return false;
    const store = getStore();
    const before = store.users.length;
    store.users = store.users.filter((u) => u.id !== cleanId);
    if (store.users.length === before) return false;
    persist(store);
    return true;
  };

  const clearLoginUsers = (): number => {
    const store = getStore();
    const count = store.users.length;
    store.users = [];
    persist(store);
    return count;
  };

  return {
    recordLoginUser,
    listLoginUsers,
    deleteLoginUser,
    clearLoginUsers,
  };
}

const defaultStore = createLoginUserStore();

export function recordLoginUser(input: RecordLoginUserInput): LoginUserRecord | null {
  return defaultStore.recordLoginUser(input);
}

export function listLoginUsers() {
  return defaultStore.listLoginUsers();
}

export function deleteLoginUser(id: string): boolean {
  return defaultStore.deleteLoginUser(id);
}

export function clearLoginUsers(): number {
  return defaultStore.clearLoginUsers();
}
