import type { RecruitmentConfig } from '../types';

export const MAX_FIRESTORE_SAFE_BYTES = 900_000;

export interface BackupVaultSummary {
  programsCount: number;
  leaderboardCount: number;
  teamCount: number;
  commandsCount: number;
  rulesCount: number;
  warpsCount: number;
  eventsCount: number;
}

export interface BackupDiffItem {
  key: string;
  label: string;
  currentCount: number;
  backupCount: number;
  delta: number;
}

export type CloudSyncState = 'in_sync' | 'diverged' | 'local_only' | 'cloud_only' | 'empty';

export function canonicalSerialize(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    return Number.isFinite(value) ? JSON.stringify(value) : 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalSerialize(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((k) => record[k] !== undefined && typeof record[k] !== 'function')
      .sort();
    const pairs = keys.map((k) => `${JSON.stringify(k)}:${canonicalSerialize(record[k])}`);
    return `{${pairs.join(',')}}`;
  }
  return 'null';
}

export function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString() as unknown as T;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined && typeof item !== 'function')
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined || typeof v === 'function') continue;
      out[k] = stripUndefinedDeep(v);
    }
    return out as T;
  }
  return value;
}

export async function computeBrowserSha256(serialized: string): Promise<string> {
  const encoded = new TextEncoder().encode(serialized);
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function estimateUtf8Bytes(value: unknown): number {
  const serialized = typeof value === 'string' ? value : canonicalSerialize(value);
  return new TextEncoder().encode(serialized).byteLength;
}

export function sanitizeBackupNote(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 240);
}

export function sanitizeBackupId(raw: unknown): string {
  const cleaned = typeof raw === 'string' ? raw.replace(/[^a-zA-Z0-9_-]/g, '') : '';
  return cleaned.slice(0, 128);
}

export function buildBackupVaultSummary(config: Partial<RecruitmentConfig>): BackupVaultSummary {
  const custom = (config.siteCustomization || {}) as Partial<RecruitmentConfig['siteCustomization']>;
  return {
    programsCount: Array.isArray(config.programs) ? config.programs.length : 0,
    leaderboardCount: Array.isArray(custom.leaderboardEntries) ? custom.leaderboardEntries.length : 0,
    teamCount: Array.isArray(custom.teamMembers) ? custom.teamMembers.length : 0,
    commandsCount: Array.isArray(custom.smpCommands) ? custom.smpCommands.length : 0,
    rulesCount: Array.isArray(custom.smpRules) ? custom.smpRules.length : 0,
    warpsCount: Array.isArray(custom.smpWarps) ? custom.smpWarps.length : 0,
    eventsCount: Array.isArray(custom.smpEvents) ? custom.smpEvents.length : 0,
  };
}

export function buildBackupDiffSummary(
  backupConfig: Partial<RecruitmentConfig>,
  liveConfig: Partial<RecruitmentConfig>
): {
  changedSections: string[];
  items: BackupDiffItem[];
} {
  const backupSummary = buildBackupVaultSummary(backupConfig);
  const liveSummary = buildBackupVaultSummary(liveConfig);

  const items: BackupDiffItem[] = [
    {
      key: 'programs',
      label: 'Programs',
      currentCount: liveSummary.programsCount,
      backupCount: backupSummary.programsCount,
      delta: backupSummary.programsCount - liveSummary.programsCount,
    },
    {
      key: 'leaderboard',
      label: 'Leaderboard Rows',
      currentCount: liveSummary.leaderboardCount,
      backupCount: backupSummary.leaderboardCount,
      delta: backupSummary.leaderboardCount - liveSummary.leaderboardCount,
    },
    {
      key: 'team',
      label: 'Staff Profiles',
      currentCount: liveSummary.teamCount,
      backupCount: backupSummary.teamCount,
      delta: backupSummary.teamCount - liveSummary.teamCount,
    },
    {
      key: 'commands',
      label: 'SMP Commands',
      currentCount: liveSummary.commandsCount,
      backupCount: backupSummary.commandsCount,
      delta: backupSummary.commandsCount - liveSummary.commandsCount,
    },
    {
      key: 'rules',
      label: 'SMP Rules',
      currentCount: liveSummary.rulesCount,
      backupCount: backupSummary.rulesCount,
      delta: backupSummary.rulesCount - liveSummary.rulesCount,
    },
    {
      key: 'warps',
      label: 'Realms / Warps',
      currentCount: liveSummary.warpsCount,
      backupCount: backupSummary.warpsCount,
      delta: backupSummary.warpsCount - liveSummary.warpsCount,
    },
    {
      key: 'events',
      label: 'SMP Events',
      currentCount: liveSummary.eventsCount,
      backupCount: backupSummary.eventsCount,
      delta: backupSummary.eventsCount - liveSummary.eventsCount,
    },
  ];

  const changedSections: string[] = [];
  if (
    canonicalSerialize({
      channelName: backupConfig.channelName,
      channelTagline: backupConfig.channelTagline,
      primaryAccentColor: backupConfig.siteCustomization?.primaryAccentColor,
      heroTitle: backupConfig.siteCustomization?.heroTitle,
    }) !==
    canonicalSerialize({
      channelName: liveConfig.channelName,
      channelTagline: liveConfig.channelTagline,
      primaryAccentColor: liveConfig.siteCustomization?.primaryAccentColor,
      heroTitle: liveConfig.siteCustomization?.heroTitle,
    })
  ) {
    changedSections.push('brand');
  }
  if (
    canonicalSerialize({
      smpConfig: backupConfig.siteCustomization?.smpConfig,
      launchCountdown: backupConfig.siteCustomization?.launchCountdown,
      smpCommands: backupConfig.siteCustomization?.smpCommands,
      smpRules: backupConfig.siteCustomization?.smpRules,
      smpWarps: backupConfig.siteCustomization?.smpWarps,
      smpEvents: backupConfig.siteCustomization?.smpEvents,
    }) !==
    canonicalSerialize({
      smpConfig: liveConfig.siteCustomization?.smpConfig,
      launchCountdown: liveConfig.siteCustomization?.launchCountdown,
      smpCommands: liveConfig.siteCustomization?.smpCommands,
      smpRules: liveConfig.siteCustomization?.smpRules,
      smpWarps: liveConfig.siteCustomization?.smpWarps,
      smpEvents: liveConfig.siteCustomization?.smpEvents,
    })
  ) {
    changedSections.push('smp');
  }
  if (
    canonicalSerialize(backupConfig.siteCustomization?.leaderboardEntries || []) !==
    canonicalSerialize(liveConfig.siteCustomization?.leaderboardEntries || [])
  ) {
    changedSections.push('leaderboard');
  }
  if (
    canonicalSerialize(backupConfig.siteCustomization?.teamMembers || []) !==
    canonicalSerialize(liveConfig.siteCustomization?.teamMembers || [])
  ) {
    changedSections.push('team');
  }
  if (
    canonicalSerialize({
      availability: backupConfig.availability,
      requirements: backupConfig.requirements,
      questions: backupConfig.questions,
      programs: backupConfig.programs,
    }) !==
    canonicalSerialize({
      availability: liveConfig.availability,
      requirements: liveConfig.requirements,
      questions: liveConfig.questions,
      programs: liveConfig.programs,
    })
  ) {
    changedSections.push('programs');
  }

  return { changedSections, items };
}

export function classifyCloudSyncStatus(
  localSha256: string | null | undefined,
  cloudSha256: string | null | undefined
): CloudSyncState {
  const local = (localSha256 || '').trim().toLowerCase();
  const cloud = (cloudSha256 || '').trim().toLowerCase();
  if (!local && !cloud) return 'empty';
  if (local && !cloud) return 'local_only';
  if (!local && cloud) return 'cloud_only';
  return local === cloud ? 'in_sync' : 'diverged';
}
