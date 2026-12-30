export type AllowedEnvKey =
  | 'DISCORD_BOT_TOKEN'
  | 'DISCORD_CLIENT_ID'
  | 'DISCORD_CLIENT_SECRET'
  | 'DISCORD_GUILD_ID'
  | 'DISCORD_WEBHOOK_URL'
  | 'MINECRAFT_PLUGIN_SECRET'
  | 'TU_PLUGIN_SIGNING_SECRET'
  | 'TU_ID_CODE_PEPPER'
  | 'TU_ADMIN_PASSWORD_HASH'
  | 'TU_ADMIN_SESSION_SECRET'
  | 'TU_PAYMENT_WEBHOOK_SECRET'
  | 'APP_URL';

export interface EnvVarDefinition {
  key: AllowedEnvKey;
  label: string;
  description: string;
  isSecret: boolean;
  placeholder: string;
  maxLength: number;
}

export interface EnvVarStatus {
  key: AllowedEnvKey;
  label: string;
  description: string;
  isSecret: boolean;
  placeholder: string;
  configured: boolean;
  source: 'host_env' | 'admin_runtime' | 'unset';
  persisted: boolean;
  preview: string;
}

export const ALLOWED_ENV_DEFINITIONS: readonly EnvVarDefinition[] = [
  {
    key: 'DISCORD_BOT_TOKEN',
    label: 'Discord Bot Token',
    description: 'Powers Bot Online Gateway, live status, DMs, and verification nickname sync.',
    isSecret: true,
    placeholder: 'Paste bot token from Discord Developer Portal → Bot',
    maxLength: 200,
  },
  {
    key: 'DISCORD_CLIENT_ID',
    label: 'Discord Client ID',
    description: 'Application ID used for Discord OAuth login on /verify.',
    isSecret: false,
    placeholder: '1234567890123456789',
    maxLength: 40,
  },
  {
    key: 'DISCORD_CLIENT_SECRET',
    label: 'Discord Client Secret',
    description: 'OAuth2 Client Secret from Discord Developer Portal → OAuth2.',
    isSecret: true,
    placeholder: 'Paste Discord OAuth2 client secret',
    maxLength: 200,
  },
  {
    key: 'DISCORD_GUILD_ID',
    label: 'Discord Server (Guild) ID',
    description: 'Target Discord server for player nickname renaming and verified roles.',
    isSecret: false,
    placeholder: '1234567890123456789',
    maxLength: 32,
  },
  {
    key: 'DISCORD_WEBHOOK_URL',
    label: 'Discord Webhook URL',
    description: 'Channel webhook endpoint for application and verification announcements.',
    isSecret: true,
    placeholder: 'https://discord.com/api/webhooks/...',
    maxLength: 300,
  },
  {
    key: 'MINECRAFT_PLUGIN_SECRET',
    label: 'Minecraft Plugin Secret',
    description: 'Shared secret authenticating your Skript/Paper server verification requests.',
    isSecret: true,
    placeholder: 'Generate or enter a strong random secret (min 16 chars)',
    maxLength: 200,
  },
  {
    key: 'TU_PLUGIN_SIGNING_SECRET',
    label: 'TU Plugin HMAC Signing Secret',
    description: 'HMAC-SHA256 shared secret used to sign /api/plugin/* requests from the Paper plugin.',
    isSecret: true,
    placeholder: 'Generate or paste a strong secret (min 16 chars)',
    maxLength: 200,
  },
  {
    key: 'TU_ID_CODE_PEPPER',
    label: 'ID Verification Code Pepper',
    description: 'Server-side HMAC-SHA256 pepper used to hash player ID verification codes.',
    isSecret: true,
    placeholder: 'Generate or paste a strong secret (min 16 chars)',
    maxLength: 200,
  },
  {
    key: 'TU_ADMIN_PASSWORD_HASH',
    label: 'Admin Password Hash (scrypt)',
    description: 'Optional scrypt-hashed password enabling backup password login on /admin.',
    isSecret: true,
    placeholder: 'scrypt$<salt>$<hash>',
    maxLength: 260,
  },
  {
    key: 'TU_ADMIN_SESSION_SECRET',
    label: 'Admin Session Signing Secret',
    description: 'Secret key used to sign HttpOnly admin session cookies.',
    isSecret: true,
    placeholder: 'Generate or paste a strong secret (min 16 chars)',
    maxLength: 200,
  },
  {
    key: 'TU_PAYMENT_WEBHOOK_SECRET',
    label: 'Payment Webhook Secret',
    description: 'HMAC webhook secret used to verify paid and refunded store events.',
    isSecret: true,
    placeholder: 'Paste your payment gateway webhook signing secret',
    maxLength: 240,
  },
  {
    key: 'APP_URL',
    label: 'App Public URL',
    description: 'Base origin used for Discord OAuth redirect callbacks (no trailing slash).',
    isSecret: false,
    placeholder: 'https://your-app-domain.example',
    maxLength: 240,
  },
] as const;

const ALLOWED_KEY_SET = new Set<string>(ALLOWED_ENV_DEFINITIONS.map((d) => d.key));
const DISCORD_WEBHOOK_REGEX =
  /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+$/i;
const SNOWFLAKE_REGEX = /^\d{15,24}$/;

interface RuntimeEnvState {
  hostSnapshot: Map<AllowedEnvKey, string>;
  adminOverrides: Map<AllowedEnvKey, string>;
  persistedKeys: Set<AllowedEnvKey>;
  initialized: boolean;
}

const globalForEnv = globalThis as unknown as {
  __tuRuntimeEnvState?: RuntimeEnvState;
};

function getRuntimeEnvState(): RuntimeEnvState {
  if (!globalForEnv.__tuRuntimeEnvState) {
    globalForEnv.__tuRuntimeEnvState = {
      hostSnapshot: new Map(),
      adminOverrides: new Map(),
      persistedKeys: new Set(),
      initialized: false,
    };
  }
  const state = globalForEnv.__tuRuntimeEnvState;
  if (!state.persistedKeys) {
    state.persistedKeys = new Set();
  }
  if (!state.initialized) {
    state.initialized = true;
    for (const def of ALLOWED_ENV_DEFINITIONS) {
      const initial = (process.env[def.key] || '').trim();
      if (initial && !(def.key === 'APP_URL' && initial === 'MY_APP_URL')) {
        state.hostSnapshot.set(def.key, initial);
      }
    }
  }
  return state;
}

function maskSecretPreview(key: AllowedEnvKey, value: string): string {
  const clean = value.trim();
  if (!clean) return '';
  if (key === 'DISCORD_WEBHOOK_URL') {
    const match = clean.match(/\/api\/webhooks\/(\d+)\//i);
    return match ? `https://discord.com/api/webhooks/${match[1]}/••••` : '••••••••';
  }
  if (clean.length <= 10) return '••••••••';
  return `••••••${clean.slice(-4)}`;
}

export function isAllowedEnvKey(key: string): key is AllowedEnvKey {
  return ALLOWED_KEY_SET.has(key);
}

export function normalizeEnvValue(key: AllowedEnvKey, rawValue: string): string {
  let clean = rawValue.trim();
  if (
    (clean.startsWith('"') && clean.endsWith('"')) ||
    (clean.startsWith("'") && clean.endsWith("'"))
  ) {
    clean = clean.slice(1, -1).trim();
  }
  if (key === 'DISCORD_BOT_TOKEN') {
    clean = clean.replace(/^Bot\s+/i, '').trim();
  }
  if (key === 'APP_URL') {
    clean = clean.replace(/\/+$/, '');
  }
  return clean;
}

export function validateEnvEntry(
  key: AllowedEnvKey,
  rawValue: string
): { ok: true; value: string } | { ok: false; error: string } {
  const def = ALLOWED_ENV_DEFINITIONS.find((d) => d.key === key);
  if (!def) {
    return { ok: false, error: 'Unsupported environment variable key.' };
  }
  const value = normalizeEnvValue(key, rawValue);
  if (!value) {
    return { ok: false, error: `${def.label} cannot be empty.` };
  }
  if (value.length > def.maxLength) {
    return { ok: false, error: `${def.label} must be ${def.maxLength} characters or fewer.` };
  }
  if (/[\r\n]/.test(value)) {
    return { ok: false, error: `${def.label} cannot contain line breaks.` };
  }

  switch (key) {
    case 'DISCORD_BOT_TOKEN':
    case 'DISCORD_CLIENT_SECRET':
      if (/\s/.test(value)) {
        return { ok: false, error: `${def.label} cannot contain spaces.` };
      }
      if (value.length < 16) {
        return { ok: false, error: `${def.label} looks too short.` };
      }
      break;
    case 'DISCORD_CLIENT_ID':
    case 'DISCORD_GUILD_ID':
      if (!SNOWFLAKE_REGEX.test(value)) {
        return { ok: false, error: `${def.label} must be a numeric Discord ID (15–24 digits).` };
      }
      break;
    case 'DISCORD_WEBHOOK_URL':
      if (!DISCORD_WEBHOOK_REGEX.test(value)) {
        return { ok: false, error: 'Enter a valid Discord webhook URL (https://discord.com/api/webhooks/...).' };
      }
      break;
    case 'MINECRAFT_PLUGIN_SECRET':
    case 'TU_PLUGIN_SIGNING_SECRET':
    case 'TU_ID_CODE_PEPPER':
    case 'TU_ADMIN_SESSION_SECRET':
    case 'TU_PAYMENT_WEBHOOK_SECRET':
      if (/\s/.test(value)) {
        return { ok: false, error: `${def.label} cannot contain spaces.` };
      }
      if (value.length < 12) {
        return { ok: false, error: `${def.label} must be at least 12 characters.` };
      }
      break;
    case 'TU_ADMIN_PASSWORD_HASH':
      if (!/^scrypt\$[a-f0-9]+\$[a-f0-9]{128}$/i.test(value)) {
        return { ok: false, error: 'Admin password hash must be a valid scrypt hash.' };
      }
      break;
    case 'APP_URL':
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          return { ok: false, error: 'App URL must start with https:// or http://.' };
        }
        return { ok: true, value: parsed.origin };
      } catch {
        return { ok: false, error: 'Enter a valid URL (for example, https://your-domain.com).' };
      }
  }

  return { ok: true, value };
}

export function listEnvVarStatuses(): EnvVarStatus[] {
  const state = getRuntimeEnvState();
  return ALLOWED_ENV_DEFINITIONS.map((def) => {
    const current = (process.env[def.key] || '').trim();
    const isPlaceholder = def.key === 'APP_URL' && current === 'MY_APP_URL';
    const effective = isPlaceholder ? '' : current;
    const isOverride = state.adminOverrides.has(def.key);
    const source: EnvVarStatus['source'] = !effective
      ? 'unset'
      : isOverride
      ? 'admin_runtime'
      : 'host_env';

    return {
      key: def.key,
      label: def.label,
      description: def.description,
      isSecret: def.isSecret,
      placeholder: def.placeholder,
      configured: Boolean(effective),
      source,
      persisted: source === 'admin_runtime' && state.persistedKeys.has(def.key),
      preview: effective ? (def.isSecret ? maskSecretPreview(def.key, effective) : effective) : '',
    };
  });
}

export function applyRuntimeEnvUpdates(
  updates: Partial<Record<AllowedEnvKey, string>>
): { ok: true; updatedKeys: AllowedEnvKey[]; statuses: EnvVarStatus[] } | { ok: false; error: string } {
  const state = getRuntimeEnvState();
  const validated: Array<[AllowedEnvKey, string]> = [];

  for (const [rawKey, rawVal] of Object.entries(updates)) {
    if (!isAllowedEnvKey(rawKey)) {
      return { ok: false, error: `Unsupported key: ${rawKey}` };
    }
    if (typeof rawVal !== 'string' || !rawVal.trim()) {
      continue;
    }
    const result = validateEnvEntry(rawKey, rawVal);
    if (!result.ok) {
      return { ok: false, error: result.error };
    }
    validated.push([rawKey, result.value]);
  }

  const updatedKeys: AllowedEnvKey[] = [];
  for (const [key, value] of validated) {
    // Store in server memory (process.env); persistent storage is handled in admin-only Firestore.
    process.env[key] = value;
    state.adminOverrides.set(key, value);
    state.persistedKeys.delete(key);
    updatedKeys.push(key);
  }

  return { ok: true, updatedKeys, statuses: listEnvVarStatuses() };
}

export function hydrateRuntimeEnvFromStore(
  stored: Partial<Record<string, unknown>>,
  options?: { overwriteLocal?: boolean }
): AllowedEnvKey[] {
  const state = getRuntimeEnvState();
  const hydratedKeys: AllowedEnvKey[] = [];

  for (const def of ALLOWED_ENV_DEFINITIONS) {
    const rawVal = stored[def.key];
    if (typeof rawVal !== 'string' || !rawVal.trim()) {
      continue;
    }
    const validated = validateEnvEntry(def.key, rawVal);
    if (!validated.ok) {
      continue;
    }
    const existingLocal = state.adminOverrides.get(def.key);
    if (!options?.overwriteLocal && existingLocal && existingLocal !== validated.value) {
      continue;
    }
    if (
      (def.key === 'DISCORD_CLIENT_ID' || def.key === 'DISCORD_CLIENT_SECRET') &&
      state.hostSnapshot.has(def.key)
    ) {
      continue;
    }
    process.env[def.key] = validated.value;
    state.adminOverrides.set(def.key, validated.value);
    state.persistedKeys.add(def.key);
    hydratedKeys.push(def.key);
  }

  return hydratedKeys;
}

export function getAdminOverrideValues(): Partial<Record<AllowedEnvKey, string>> {
  const state = getRuntimeEnvState();
  const out: Partial<Record<AllowedEnvKey, string>> = {};
  for (const [key, value] of state.adminOverrides.entries()) {
    if (value) {
      out[key] = value;
    }
  }
  return out;
}

export function markRuntimeEnvPersisted(keys: AllowedEnvKey[], persisted: boolean): void {
  const state = getRuntimeEnvState();
  for (const key of keys) {
    if (persisted && state.adminOverrides.has(key)) {
      state.persistedKeys.add(key);
    } else if (!persisted) {
      state.persistedKeys.delete(key);
    }
  }
}

export function hasAdminRuntimeOverride(key: AllowedEnvKey): boolean {
  const state = getRuntimeEnvState();
  return state.adminOverrides.has(key);
}

export function isHostEnvSet(key: AllowedEnvKey): boolean {
  const state = getRuntimeEnvState();
  return state.hostSnapshot.has(key);
}

export function clearRuntimeEnvKey(key: AllowedEnvKey): EnvVarStatus[] {
  const state = getRuntimeEnvState();
  state.adminOverrides.delete(key);
  state.persistedKeys.delete(key);
  const hostValue = state.hostSnapshot.get(key);
  if (hostValue) {
    process.env[key] = hostValue;
  } else {
    delete process.env[key];
  }
  return listEnvVarStatuses();
}
