import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface StoreEnvelope<T> {
  __storeVersion: 1;
  __sha256: string;
  __savedAt: string;
  payload: T;
}

export type StoreReadFormat = 'envelope' | 'legacy_raw' | 'none';

export interface ResilientReadResult<T> {
  ok: boolean;
  data: T | null;
  format: StoreReadFormat;
  recoveredFromBackup: boolean;
  integrityOk: boolean;
  mtimeMs: number;
  bytes: number;
}

export interface ServerStoreHealthEntry {
  id: string;
  label: string;
  fileName: string;
  status: 'verified' | 'legacy' | 'backup_recovered' | 'corrupted' | 'empty';
  integrityOk: boolean;
  hasPrimary: boolean;
  hasBackup: boolean;
  sizeBytes: number;
  backupSizeBytes: number;
  permissionsMode: string;
  updatedAt: string | null;
  summary: string;
}

export function getServerDataDir(): string {
  return process.env.VERCEL
    ? path.resolve('/tmp', '.data')
    : path.resolve(process.cwd(), '.data');
}

export function computePayloadDigest(serializedPayload: string): string {
  return crypto.createHash('sha256').update(serializedPayload, 'utf8').digest('hex');
}

function parseCandidateContent<T>(rawText: string): {
  ok: boolean;
  data: T | null;
  format: StoreReadFormat;
  integrityOk: boolean;
  savedAt?: string;
} {
  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (
      parsed &&
      typeof parsed === 'object' &&
      '__storeVersion' in parsed &&
      (parsed as Partial<StoreEnvelope<T>>).__storeVersion === 1 &&
      'payload' in parsed
    ) {
      const env = parsed as Partial<StoreEnvelope<T>>;
      if (typeof env.__sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(env.__sha256)) {
        return { ok: false, data: null, format: 'envelope', integrityOk: false };
      }
      const canonical = JSON.stringify(env.payload);
      const actualDigest = computePayloadDigest(canonical);
      if (actualDigest !== env.__sha256) {
        return { ok: false, data: null, format: 'envelope', integrityOk: false };
      }
      return {
        ok: true,
        data: env.payload as T,
        format: 'envelope',
        integrityOk: true,
        savedAt: typeof env.__savedAt === 'string' ? env.__savedAt : undefined,
      };
    }

    if (parsed !== null && typeof parsed === 'object') {
      return {
        ok: true,
        data: parsed as T,
        format: 'legacy_raw',
        integrityOk: true,
      };
    }
    return { ok: false, data: null, format: 'none', integrityOk: false };
  } catch {
    return { ok: false, data: null, format: 'none', integrityOk: false };
  }
}

function enforceStrictMode(filePath: string): void {
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // Ignore on filesystems that don't support POSIX chmod
  }
}

function atomicWriteRaw(targetPath: string, content: string): number {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const fd = fs.openSync(tmpPath, 'w', 0o600);
  try {
    fs.writeFileSync(fd, content, 'utf-8');
    try {
      fs.fsyncSync(fd);
    } catch {
      // Ignore fsync errors on virtual/tmp filesystems
    }
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, targetPath);
  enforceStrictMode(targetPath);
  return fs.statSync(targetPath).mtimeMs;
}

export function writeResilientJson<T>(filePath: string, payload: T): number {
  try {
    const serializedPayload = JSON.stringify(payload);
    const envelope: StoreEnvelope<T> = {
      __storeVersion: 1,
      __sha256: computePayloadDigest(serializedPayload),
      __savedAt: new Date().toISOString(),
      payload,
    };
    const serializedEnvelope = JSON.stringify(envelope, null, 2);

    // Promote existing valid primary file to .bak before replacing it
    if (fs.existsSync(filePath)) {
      try {
        const currentRaw = fs.readFileSync(filePath, 'utf-8');
        const currentCheck = parseCandidateContent<unknown>(currentRaw);
        if (currentCheck.ok) {
          atomicWriteRaw(`${filePath}.bak`, currentRaw);
        }
      } catch {
        // Proceed with writing fresh primary even if backup rotation couldn't read old file
      }
    }

    const mtimeMs = atomicWriteRaw(filePath, serializedEnvelope);
    // Ensure a shadow backup exists right away on initial write too
    const backupPath = `${filePath}.bak`;
    if (!fs.existsSync(backupPath)) {
      try {
        atomicWriteRaw(backupPath, serializedEnvelope);
      } catch {
        // Non-fatal
      }
    }
    return mtimeMs;
  } catch {
    return 0;
  }
}

export function readResilientJson<T>(filePath: string): ResilientReadResult<T> {
  const backupPath = `${filePath}.bak`;

  if (fs.existsSync(filePath)) {
    try {
      const stat = fs.statSync(filePath);
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = parseCandidateContent<T>(raw);
      if (parsed.ok && parsed.data !== null) {
        return {
          ok: true,
          data: parsed.data,
          format: parsed.format,
          recoveredFromBackup: false,
          integrityOk: true,
          mtimeMs: stat.mtimeMs,
          bytes: stat.size,
        };
      }
    } catch {
      // Fall through to backup recovery
    }
  }

  if (fs.existsSync(backupPath)) {
    try {
      const bakStat = fs.statSync(backupPath);
      const bakRaw = fs.readFileSync(backupPath, 'utf-8');
      const bakParsed = parseCandidateContent<T>(bakRaw);
      if (bakParsed.ok && bakParsed.data !== null) {
        let repairedMtime = bakStat.mtimeMs;
        try {
          repairedMtime = atomicWriteRaw(filePath, bakRaw);
        } catch {
          // Non-fatal if primary couldn't be rewritten immediately
        }
        return {
          ok: true,
          data: bakParsed.data,
          format: bakParsed.format,
          recoveredFromBackup: true,
          integrityOk: true,
          mtimeMs: repairedMtime,
          bytes: bakStat.size,
        };
      }
    } catch {
      // Both primary and backup unreadable
    }
  }

  const primaryExists = fs.existsSync(filePath);
  return {
    ok: false,
    data: null,
    format: 'none',
    recoveredFromBackup: false,
    integrityOk: !primaryExists,
    mtimeMs: 0,
    bytes: 0,
  };
}

interface StoreDescriptor {
  id: string;
  label: string;
  fileName: string;
  summarize: (data: Record<string, unknown>) => string;
}

const KNOWN_STORES: readonly StoreDescriptor[] = [
  {
    id: 'login-users',
    label: 'Portal Login Users',
    fileName: 'login-users.json',
    summarize: (d) => {
      const count = Array.isArray(d.users) ? d.users.length : 0;
      return `${count} login user${count === 1 ? '' : 's'}`;
    },
  },
  {
    id: 'verification-store',
    label: 'Minecraft Verification Roster',
    fileName: 'verification-store.json',
    summarize: (d) => {
      const profiles = Array.isArray(d.profiles) ? d.profiles.length : 0;
      const pending = Array.isArray(d.pendingCodes) ? d.pendingCodes.length : 0;
      return `${profiles} verified · ${pending} pending`;
    },
  },
  {
    id: 'mc-leaderboard',
    label: 'Synced Leaderboard Stats',
    fileName: 'mc-leaderboard.json',
    summarize: (d) => {
      const entries = Array.isArray(d.entries) ? d.entries.length : 0;
      const players = typeof d.uniquePlayers === 'number' ? d.uniquePlayers : 0;
      return `${entries} stat rows · ${players} players`;
    },
  },
  {
    id: 'poll-alert-config',
    label: 'Poll Discord Alert Config',
    fileName: 'poll-alert-config.json',
    summarize: (d) => {
      const cfg = d.config && typeof d.config === 'object' ? (d.config as { enabled?: boolean; deliveryMethod?: string }) : null;
      return cfg ? `${cfg.enabled ? 'Enabled' : 'Disabled'} · ${cfg.deliveryMethod || 'webhook'}` : 'Default config';
    },
  },
  {
    id: 'discord-bot-presence',
    label: 'Discord Bot Presence',
    fileName: 'discord-bot-presence.json',
    summarize: (d) => {
      const status = typeof d.status === 'string' ? d.status : 'online';
      return `Status: ${status}`;
    },
  },
  {
    id: 'polls',
    label: 'Community Polls (Server Store)',
    fileName: 'polls.json',
    summarize: (d) => {
      const polls = d.polls && typeof d.polls === 'object' ? Object.keys(d.polls as Record<string, unknown>).length : 0;
      return `${polls} poll${polls === 1 ? '' : 's'} saved`;
    },
  },
  {
    id: 'poll-votes',
    label: 'Community Poll Votes (Server Store)',
    fileName: 'poll-votes.json',
    summarize: (d) => {
      const sessions = d.sessions && typeof d.sessions === 'object' ? Object.values(d.sessions as Record<string, { totalVotes?: number }>) : [];
      const total = sessions.reduce((sum, s) => sum + (typeof s?.totalVotes === 'number' ? s.totalVotes : 0), 0);
      return `${sessions.length} poll${sessions.length === 1 ? '' : 's'} · ${total} vote${total === 1 ? '' : 's'}`;
    },
  },
  {
    id: 'discord-relay',
    label: 'Discord Notification Relay',
    fileName: 'discord-relay.json',
    summarize: () => 'Cached delivery metadata',
  },
];

function readFileModeOctal(filePath: string): string {
  try {
    const stat = fs.statSync(filePath);
    return `0${(stat.mode & 0o777).toString(8)}`;
  } catch {
    return '—';
  }
}

export function inspectServerDataStores(dataDir: string = getServerDataDir()): {
  stores: ServerStoreHealthEntry[];
  summary: {
    totalStores: number;
    activeStores: number;
    verifiedCount: number;
    backupProtectedCount: number;
    corruptedCount: number;
    totalBytes: number;
  };
} {
  const stores: ServerStoreHealthEntry[] = [];
  let activeStores = 0;
  let verifiedCount = 0;
  let backupProtectedCount = 0;
  let corruptedCount = 0;
  let totalBytes = 0;

  for (const desc of KNOWN_STORES) {
    const filePath = path.join(dataDir, desc.fileName);
    const backupPath = `${filePath}.bak`;
    const hasPrimary = fs.existsSync(filePath);
    const hasBackup = fs.existsSync(backupPath);
    const primaryStat = hasPrimary ? fs.statSync(filePath) : null;
    const backupStat = hasBackup ? fs.statSync(backupPath) : null;

    if (!hasPrimary && !hasBackup) {
      stores.push({
        id: desc.id,
        label: desc.label,
        fileName: desc.fileName,
        status: 'empty',
        integrityOk: true,
        hasPrimary: false,
        hasBackup: false,
        sizeBytes: 0,
        backupSizeBytes: 0,
        permissionsMode: '—',
        updatedAt: null,
        summary: 'No records written yet',
      });
      continue;
    }

    activeStores += 1;
    const readRes = readResilientJson<Record<string, unknown>>(filePath);
    const sizeBytes = primaryStat?.size ?? readRes.bytes;
    const backupSizeBytes = backupStat?.size ?? 0;
    totalBytes += sizeBytes;

    let status: ServerStoreHealthEntry['status'] = 'empty';
    if (!readRes.ok || !readRes.data) {
      status = 'corrupted';
      corruptedCount += 1;
    } else if (readRes.recoveredFromBackup) {
      status = 'backup_recovered';
      verifiedCount += 1;
    } else if (readRes.format === 'envelope') {
      status = 'verified';
      verifiedCount += 1;
    } else {
      status = 'legacy';
    }

    if (fs.existsSync(backupPath)) {
      backupProtectedCount += 1;
    }

    stores.push({
      id: desc.id,
      label: desc.label,
      fileName: desc.fileName,
      status,
      integrityOk: readRes.ok && readRes.integrityOk,
      hasPrimary: fs.existsSync(filePath),
      hasBackup: fs.existsSync(backupPath),
      sizeBytes,
      backupSizeBytes,
      permissionsMode: fs.existsSync(filePath) ? readFileModeOctal(filePath) : '—',
      updatedAt:
        readRes.mtimeMs > 0
          ? new Date(readRes.mtimeMs).toISOString()
          : primaryStat
          ? primaryStat.mtime.toISOString()
          : null,
      summary: readRes.ok && readRes.data ? desc.summarize(readRes.data) : 'Integrity check failed',
    });
  }

  return {
    stores,
    summary: {
      totalStores: KNOWN_STORES.length,
      activeStores,
      verifiedCount,
      backupProtectedCount,
      corruptedCount,
      totalBytes,
    },
  };
}

export function verifyAndUpgradeServerStores(dataDir: string = getServerDataDir()): {
  upgradedCount: number;
  recoveredCount: number;
  health: ReturnType<typeof inspectServerDataStores>;
} {
  let upgradedCount = 0;
  let recoveredCount = 0;

  for (const desc of KNOWN_STORES) {
    const filePath = path.join(dataDir, desc.fileName);
    const backupPath = `${filePath}.bak`;
    if (!fs.existsSync(filePath) && !fs.existsSync(backupPath)) continue;

    const readRes = readResilientJson<Record<string, unknown>>(filePath);
    if (readRes.recoveredFromBackup) {
      recoveredCount += 1;
    }
    if (readRes.ok && readRes.data) {
      const needsUpgrade = readRes.format === 'legacy_raw' || !fs.existsSync(backupPath);
      if (needsUpgrade || readRes.recoveredFromBackup) {
        writeResilientJson(filePath, readRes.data);
        upgradedCount += 1;
      } else {
        enforceStrictMode(filePath);
        enforceStrictMode(backupPath);
      }
    }
  }

  return {
    upgradedCount,
    recoveredCount,
    health: inspectServerDataStores(dataDir),
  };
}
