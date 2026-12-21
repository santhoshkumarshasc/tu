import type {
  LeaderboardEntry,
  RecruitmentConfig,
  SmpCommandItem,
  SmpEventItem,
  SmpRuleItem,
  SmpWarpItem,
  TeamMember,
} from '../types';

export function getUtf8Bytes(value: unknown): number {
  const str = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return new TextEncoder().encode(str).length;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str =
    typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(headers: string[], rows: Array<Record<string, unknown>>): string {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(','));
  }
  return lines.join('\r\n');
}

export function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const clean = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const nonEmptyRows = rows.filter((r) => r.some((cell) => cell.trim() !== ''));
  if (nonEmptyRows.length < 2) return [];

  const headers = nonEmptyRows[0].map((h) => h.trim());
  return nonEmptyRows.slice(1).map((cols) => {
    const record: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) record[h] = (cols[idx] ?? '').trim();
    });
    return record;
  });
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function sanitizeSlugId(raw: string, fallback: string): string {
  const slug = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug.length >= 2 ? slug : fallback;
}

export interface StorageBreakdownItem {
  id: string;
  label: string;
  bytes: number;
  colorClass: string;
}

export function computeConfigStorageBreakdown(config: RecruitmentConfig): {
  totalBytes: number;
  items: StorageBreakdownItem[];
} {
  const custom = config.siteCustomization;
  const mediaBytes =
    getUtf8Bytes(custom.logoUrl || '') + getUtf8Bytes(custom.mascotUrl || '');
  const teamBytes = getUtf8Bytes(custom.teamMembers || []);
  const leaderboardBytes = getUtf8Bytes(custom.leaderboardEntries || []);
  const smpBytes =
    getUtf8Bytes(custom.smpConfig || {}) +
    getUtf8Bytes(custom.smpWarps || []) +
    getUtf8Bytes(custom.smpEvents || []) +
    getUtf8Bytes(custom.launchCountdown || {});
  const commandsRulesBytes =
    getUtf8Bytes(custom.smpCommands || []) + getUtf8Bytes(custom.smpRules || []);
  const programsBytes =
    getUtf8Bytes(config.programs || []) +
    getUtf8Bytes(config.questions || []) +
    getUtf8Bytes(config.requirements || []);

  const totalBytes = getUtf8Bytes({
    channelName: config.channelName,
    channelTagline: config.channelTagline,
    availability: config.availability,
    availabilityBanner: config.availabilityBanner,
    requirements: config.requirements,
    questions: config.questions,
    programs: config.programs,
    siteCustomization: config.siteCustomization,
  });

  const accounted =
    mediaBytes +
    teamBytes +
    leaderboardBytes +
    smpBytes +
    commandsRulesBytes +
    programsBytes;
  const copyBytes = Math.max(0, totalBytes - accounted);

  const items: StorageBreakdownItem[] = [
    { id: 'media', label: 'Logo & Mascot Images', bytes: mediaBytes, colorClass: 'bg-emerald-600' },
    { id: 'team', label: 'Team Members & Avatars', bytes: teamBytes, colorClass: 'bg-teal-600' },
    { id: 'smp', label: 'SMP Config, Realms & Events', bytes: smpBytes, colorClass: 'bg-sky-600' },
    { id: 'cmd', label: 'Commands & Server Rules', bytes: commandsRulesBytes, colorClass: 'bg-amber-600' },
    { id: 'lb', label: 'Leaderboard Entries', bytes: leaderboardBytes, colorClass: 'bg-indigo-600' },
    { id: 'prog', label: 'Programs & Questions', bytes: programsBytes, colorClass: 'bg-purple-600' },
    { id: 'copy', label: 'Theme, Copy & Other', bytes: copyBytes, colorClass: 'bg-zinc-500' },
  ];

  return { totalBytes, items };
}

export function normalizeImportedLeaderboardRows(
  rows: Array<Record<string, string>>
): LeaderboardEntry[] {
  const validCategories = new Set(['Playtime', 'Balance', 'Kills', 'Builds', 'Events']);
  return rows.map((row, idx) => {
    const category = validCategories.has(row.category)
      ? (row.category as LeaderboardEntry['category'])
      : 'Playtime';
    const value = Number(row.value ?? row.score);
    return {
      id: sanitizeSlugId(row.id || `lb-${row.ign || idx + 1}-${idx + 1}`, `lb-${idx + 1}`),
      ign: (row.ign || '').trim(),
      category,
      value: Number.isFinite(value) && value >= 0 ? value : 0,
      unit: (row.unit || '').trim() || 'pts',
      clan: (row.clan || '').trim(),
      badge: (row.badge || '').trim(),
    };
  });
}

export function normalizeImportedCommandRows(
  rows: Array<Record<string, string>>
): SmpCommandItem[] {
  const validCategories = new Set(['Claims', 'Economy', 'Teams', 'Warps', 'Safety']);
  return rows.map((row) => ({
    command: (row.command || '').trim(),
    category: validCategories.has(row.category)
      ? (row.category as SmpCommandItem['category'])
      : 'Safety',
    description: (row.description || '').trim(),
    example: (row.example || '').trim(),
  }));
}

export function normalizeImportedRuleRows(
  rows: Array<Record<string, string>>
): SmpRuleItem[] {
  return rows.map((row, idx) => ({
    num: (row.num || String(idx + 1).padStart(2, '0')).trim().slice(0, 12),
    title: (row.title || '').trim(),
    detail: (row.detail || '').trim(),
    penalty: (row.penalty || '').trim(),
  }));
}

export function normalizeImportedWarpRows(
  rows: Array<Record<string, string>>
): SmpWarpItem[] {
  const validDimensions = new Set(['Overworld', 'Nether', 'The End']);
  return rows.map((row, idx) => ({
    id: sanitizeSlugId(row.id || `warp-${row.name || idx + 1}-${idx + 1}`, `warp-${idx + 1}`),
    name: (row.name || '').trim(),
    dimension: validDimensions.has(row.dimension)
      ? (row.dimension as SmpWarpItem['dimension'])
      : 'Overworld',
    command: (row.command || '/spawn').trim(),
    coords: (row.coords || '').trim(),
    summary: (row.summary || row.description || '').trim(),
    imageUrl: (row.imageUrl || '').trim(),
  }));
}

export function normalizeImportedEventRows(
  rows: Array<Record<string, string>>
): SmpEventItem[] {
  return rows.map((row, idx) => {
    const durationHours = Number(row.durationHours);
    return {
      id: sanitizeSlugId(row.id || `event-${row.title || idx + 1}-${idx + 1}`, `event-${idx + 1}`),
      title: (row.title || '').trim(),
      schedule: (row.schedule || '').trim(),
      mode: (row.mode || '').trim(),
      reward: (row.reward || '').trim(),
      summary: (row.summary || row.description || '').trim(),
      startIso: (row.startIso || '').trim(),
      durationHours:
        Number.isFinite(durationHours) && durationHours >= 0.5 && durationHours <= 168
          ? durationHours
          : 2,
    };
  });
}

export function normalizeImportedTeamRows(
  rows: Array<Record<string, string>>
): TeamMember[] {
  const validCategories = new Set(['Owner', 'Admin', 'Moderator', 'Builder', 'Helper']);
  const validSides = new Set(['auto', 'left', 'right']);
  const validAligns = new Set(['bottom', 'center', 'top']);
  return rows.map((row, idx) => {
    let socialLinks: TeamMember['socialLinks'] = undefined;
    if (row.socialLinks) {
      try {
        const parsed = JSON.parse(row.socialLinks);
        if (Array.isArray(parsed)) socialLinks = parsed;
      } catch {
        socialLinks = undefined;
      }
    }
    return {
      id: sanitizeSlugId(row.id || `team-${row.name || idx + 1}-${idx + 1}`, `team-${idx + 1}`),
      name: (row.name || '').trim(),
      ign: (row.ign || '').trim(),
      role: (row.role || '').trim(),
      category: validCategories.has(row.category)
        ? (row.category as TeamMember['category'])
        : 'Helper',
      bio: (row.bio || '').trim(),
      avatarUrl: (row.avatarUrl || '').trim(),
      discordHandle: (row.discordHandle || '').trim(),
      youtubeHandle: (row.youtubeHandle || '').trim(),
      specialty: (row.specialty || '').trim(),
      ...(socialLinks ? { socialLinks } : {}),
      ...(validSides.has(row.imageSide) ? { imageSide: row.imageSide as TeamMember['imageSide'] } : {}),
      ...(validAligns.has(row.imageAlign) ? { imageAlign: row.imageAlign as TeamMember['imageAlign'] } : {}),
    };
  });
}

export interface BackupSummary {
  hasGlobalConfig: boolean;
  hasCustomization: boolean;
  hasSmp: boolean;
  hasRoster: boolean;
  hasPrograms: boolean;
  hasInviteConfig: boolean;
  leaderboardCount: number;
  teamCount: number;
  commandsCount: number;
  rulesCount: number;
  warpsCount: number;
  eventsCount: number;
  programsCount: number;
  questionsCount: number;
  changedSections: string[];
}

export function summarizeBackupPayload(
  raw: Record<string, unknown>,
  current: RecruitmentConfig
): BackupSummary {
  const g =
    raw.globalConfig && typeof raw.globalConfig === 'object'
      ? (raw.globalConfig as Record<string, unknown>)
      : raw;
  const custom =
    g.siteCustomization && typeof g.siteCustomization === 'object'
      ? (g.siteCustomization as Record<string, unknown>)
      : raw.siteCustomization && typeof raw.siteCustomization === 'object'
      ? (raw.siteCustomization as Record<string, unknown>)
      : null;

  const changedSections: string[] = [];
  if (custom) {
    if (
      JSON.stringify(custom.primaryAccentColor) !==
        JSON.stringify(current.siteCustomization.primaryAccentColor) ||
      JSON.stringify(custom.heroTitle) !== JSON.stringify(current.siteCustomization.heroTitle) ||
      JSON.stringify(custom.displayFont) !== JSON.stringify(current.siteCustomization.displayFont)
    ) {
      changedSections.push('Theme & Hero');
    }
    if (
      JSON.stringify(custom.smpConfig) !== JSON.stringify(current.siteCustomization.smpConfig) ||
      JSON.stringify(custom.smpCommands) !== JSON.stringify(current.siteCustomization.smpCommands) ||
      JSON.stringify(custom.smpRules) !== JSON.stringify(current.siteCustomization.smpRules)
    ) {
      changedSections.push('SMP & Rules');
    }
    if (
      JSON.stringify(custom.leaderboardEntries) !==
        JSON.stringify(current.siteCustomization.leaderboardEntries) ||
      JSON.stringify(custom.teamMembers) !== JSON.stringify(current.siteCustomization.teamMembers)
    ) {
      changedSections.push('Leaderboard & Team');
    }
  }
  if (Array.isArray(g.programs) || Array.isArray(g.questions)) {
    if (
      JSON.stringify(g.programs) !== JSON.stringify(current.programs) ||
      JSON.stringify(g.availability) !== JSON.stringify(current.availability)
    ) {
      changedSections.push('Programs & Availability');
    }
  }
  if (raw.inviteConfig && typeof raw.inviteConfig === 'object') {
    changedSections.push('Invite Config');
  }

  return {
    hasGlobalConfig: Boolean(raw.globalConfig || custom || Array.isArray(g.programs)),
    hasCustomization: Boolean(custom),
    hasSmp: Boolean(
      custom &&
        (custom.smpConfig ||
          custom.smpCommands ||
          custom.smpRules ||
          custom.smpWarps ||
          custom.smpEvents ||
          custom.launchCountdown)
    ),
    hasRoster: Boolean(custom && (custom.leaderboardEntries || custom.teamMembers)),
    hasPrograms: Boolean(Array.isArray(g.programs) || Array.isArray(g.questions)),
    hasInviteConfig: Boolean(raw.inviteConfig && typeof raw.inviteConfig === 'object'),
    leaderboardCount: Array.isArray(custom?.leaderboardEntries) ? custom.leaderboardEntries.length : 0,
    teamCount: Array.isArray(custom?.teamMembers) ? custom.teamMembers.length : 0,
    commandsCount: Array.isArray(custom?.smpCommands) ? custom.smpCommands.length : 0,
    rulesCount: Array.isArray(custom?.smpRules) ? custom.smpRules.length : 0,
    warpsCount: Array.isArray(custom?.smpWarps) ? custom.smpWarps.length : 0,
    eventsCount: Array.isArray(custom?.smpEvents) ? custom.smpEvents.length : 0,
    programsCount: Array.isArray(g.programs) ? g.programs.length : 0,
    questionsCount: Array.isArray(g.questions) ? g.questions.length : 0,
    changedSections,
  };
}
