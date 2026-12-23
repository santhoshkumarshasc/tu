import fs from 'fs';
import path from 'path';

export interface PersistedDiscordRelaySnapshot {
  enabled: boolean;
  webhookUrl: string;
  botUsername: string;
  avatarUrl: string;
  mentionRoleId: string;
  embedColor: string;
  notifyOnSubmitted: boolean;
  notifyOnStatusChange: boolean;
  notifyOnAdminInvite: boolean;
  dmEnabled: boolean;
  dmRecipientUserIds: string;
  botToken: string;
  notifyApplicantStatusDm: boolean;
  updatedAt?: string;
}

export interface VerifiedNotifyDeliveryStatus {
  attemptedAt: string;
  minecraftName: string;
  channelAttempted: boolean;
  channelOk: boolean | null;
  channelError?: string;
  webhookAttempted: boolean;
  webhookOk: boolean | null;
  webhookError?: string;
  overallOk: boolean;
}

const DATA_DIR = process.env.VERCEL
  ? path.resolve('/tmp', '.data')
  : path.resolve(process.cwd(), '.data');
const DEFAULT_RELAY_CACHE_FILE = path.join(DATA_DIR, 'discord-relay.json');
const DEFAULT_NOTIFY_STATUS_FILE = path.join(DATA_DIR, 'verified-notify-status.json');

export function sanitizeDiscordErrorMessage(raw: unknown): string {
  const str = typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : '';
  if (!str.trim()) return '';
  return str
    .replace(/https?:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+/gi, '[redacted-webhook]')
    .replace(/Bot\s+[A-Za-z0-9._-]{20,}/gi, 'Bot [redacted]')
    .replace(/Bearer\s+[A-Za-z0-9._-]{20,}/gi, 'Bearer [redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}

export function hasRenderableDiscordEmbed(embed: Record<string, unknown> | null | undefined): boolean {
  if (!embed || typeof embed !== 'object') return false;
  if (typeof embed.title === 'string' && embed.title.trim()) return true;
  if (typeof embed.description === 'string' && embed.description.trim()) return true;
  if (Array.isArray(embed.fields) && embed.fields.length > 0) return true;
  const footer = embed.footer as { text?: unknown } | undefined;
  if (typeof footer?.text === 'string' && footer.text.trim()) return true;
  const author = embed.author as { name?: unknown } | undefined;
  if (typeof author?.name === 'string' && author.name.trim()) return true;
  const image = embed.image as { url?: unknown } | undefined;
  if (typeof image?.url === 'string' && image.url.trim()) return true;
  const thumbnail = embed.thumbnail as { url?: unknown } | undefined;
  if (typeof thumbnail?.url === 'string' && thumbnail.url.trim()) return true;
  return false;
}

export function buildVerifiedNotifyDeliveryStatus(params: {
  minecraftName: string;
  channelAttempted: boolean;
  channelResult?: { ok: boolean; error?: string };
  webhookAttempted: boolean;
  webhookResult?: { ok: boolean; error?: string };
  attemptedAt?: string;
}): VerifiedNotifyDeliveryStatus {
  const channelOk = params.channelAttempted ? Boolean(params.channelResult?.ok) : null;
  const webhookOk = params.webhookAttempted ? Boolean(params.webhookResult?.ok) : null;
  const channelError =
    params.channelAttempted && !channelOk
      ? sanitizeDiscordErrorMessage(params.channelResult?.error || 'Channel delivery failed.')
      : undefined;
  const webhookError =
    params.webhookAttempted && !webhookOk
      ? sanitizeDiscordErrorMessage(params.webhookResult?.error || 'Webhook delivery failed.')
      : undefined;

  const anyAttempted = params.channelAttempted || params.webhookAttempted;
  const overallOk = anyAttempted
    ? (!params.channelAttempted || channelOk === true) &&
      (!params.webhookAttempted || webhookOk === true)
    : false;

  return {
    attemptedAt: params.attemptedAt || new Date().toISOString(),
    minecraftName: String(params.minecraftName || '').trim().slice(0, 64),
    channelAttempted: params.channelAttempted,
    channelOk,
    ...(channelError ? { channelError } : {}),
    webhookAttempted: params.webhookAttempted,
    webhookOk,
    ...(webhookError ? { webhookError } : {}),
    overallOk,
  };
}

export function loadDiscordRelayCache(
  filePath: string = DEFAULT_RELAY_CACHE_FILE
): PersistedDiscordRelaySnapshot | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PersistedDiscordRelaySnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      enabled: Boolean(parsed.enabled),
      webhookUrl: typeof parsed.webhookUrl === 'string' ? parsed.webhookUrl.trim() : '',
      botUsername: typeof parsed.botUsername === 'string' ? parsed.botUsername : '',
      avatarUrl: typeof parsed.avatarUrl === 'string' ? parsed.avatarUrl : '',
      mentionRoleId: typeof parsed.mentionRoleId === 'string' ? parsed.mentionRoleId.trim() : '',
      embedColor: typeof parsed.embedColor === 'string' ? parsed.embedColor : '#047857',
      notifyOnSubmitted: Boolean(parsed.notifyOnSubmitted),
      notifyOnStatusChange: Boolean(parsed.notifyOnStatusChange),
      notifyOnAdminInvite: Boolean(parsed.notifyOnAdminInvite),
      dmEnabled: Boolean(parsed.dmEnabled),
      dmRecipientUserIds: typeof parsed.dmRecipientUserIds === 'string' ? parsed.dmRecipientUserIds : '',
      botToken: typeof parsed.botToken === 'string' ? parsed.botToken.trim() : '',
      notifyApplicantStatusDm: Boolean(parsed.notifyApplicantStatusDm),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return null;
  }
}

export function saveDiscordRelayCache(
  snapshot: PersistedDiscordRelaySnapshot,
  filePath: string = DEFAULT_RELAY_CACHE_FILE
): void {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpFile = `${filePath}.${process.pid}.tmp`;
    const payload = JSON.stringify({ ...snapshot, updatedAt: new Date().toISOString() }, null, 2);
    fs.writeFileSync(tmpFile, payload, { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmpFile, filePath);
    try {
      fs.chmodSync(filePath, 0o600);
    } catch {
      // Ignore chmod issues on unsupported filesystems
    }
  } catch {
    // Non-fatal in read-only runtimes
  }
}

export function loadVerifiedNotifyStatus(
  filePath: string = DEFAULT_NOTIFY_STATUS_FILE
): VerifiedNotifyDeliveryStatus | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<VerifiedNotifyDeliveryStatus>;
    if (!parsed || typeof parsed.attemptedAt !== 'string') return null;
    return {
      attemptedAt: parsed.attemptedAt,
      minecraftName: typeof parsed.minecraftName === 'string' ? parsed.minecraftName : '',
      channelAttempted: Boolean(parsed.channelAttempted),
      channelOk: typeof parsed.channelOk === 'boolean' ? parsed.channelOk : null,
      ...(typeof parsed.channelError === 'string' && parsed.channelError
        ? { channelError: sanitizeDiscordErrorMessage(parsed.channelError) }
        : {}),
      webhookAttempted: Boolean(parsed.webhookAttempted),
      webhookOk: typeof parsed.webhookOk === 'boolean' ? parsed.webhookOk : null,
      ...(typeof parsed.webhookError === 'string' && parsed.webhookError
        ? { webhookError: sanitizeDiscordErrorMessage(parsed.webhookError) }
        : {}),
      overallOk: Boolean(parsed.overallOk),
    };
  } catch {
    return null;
  }
}

export function saveVerifiedNotifyStatus(
  status: VerifiedNotifyDeliveryStatus,
  filePath: string = DEFAULT_NOTIFY_STATUS_FILE
): void {
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpFile = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(status, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmpFile, filePath);
  } catch {
    // Non-fatal in read-only runtimes
  }
}
