import crypto from 'crypto';
import express from 'express';
import { z } from 'zod';
import {
  batchPollVerificationStatus,
  deleteProfileById,
  deleteUnregisteredPlayerById,
  findProfileByDiscordId,
  findProfileByIdentifier,
  formatDiscordNickname,
  getAllVerifiedProfiles,
  getEffectivePluginSecret,
  getVerificationSettings,
  getVerificationSyncMeta,
  issueMinecraftVerificationCode,
  listPendingCodes,
  listPublicProfiles,
  listUnregisteredPlayers,
  markVerificationSyncMeta,
  mergeVerifiedProfilesFromRemote,
  recordUnregisteredPlayerSeen,
  redeemVerificationCodeForDiscordUser,
  syncVerifiedRosterWithMinecraftServer,
  updatePlayerProfileByDiscordId,
  updateProfileDiscordSync,
  updateVerificationSettings,
  unverifyProfileByIdentifier,
  upsertVerifiedProfileFromPending,
  type DiscordOAuthUser,
  type VerificationSettings,
} from './verificationStore.js';
import type { PlayerProfile } from '../types.js';
import {
  buildPluginBundleZipBytes,
  getSingleArtifact,
  PLUGIN_VERSION,
  type PluginArtifactId,
  type PluginBundleConfig,
} from '../utils/mcPluginBuilder.js';
import {
  clearSyncedLeaderboard,
  getSyncedLeaderboard,
  normalizeMinecraftLeaderboardPayload,
  upsertSyncedLeaderboard,
} from './mcLeaderboardStore.js';
import {
  pruneExpiryMap,
  resolveGuildMemberProofKey,
  resolveSessionSigningKey,
  resolveStateSigningKey,
  resolveVerifyCodeSigningKey,
  safeEqualStrings,
  safeJsonForInlineScript,
  sha256Hex,
  signGuildMemberProof,
  signOAuthState,
  signSessionToken,
  signVerificationCodeToken,
  verifyGuildMemberProof,
  verifyOAuthState,
  verifySessionToken,
  verifyVerificationCodeToken,
} from './oauthSessionCrypto.js';
import { hasAdminRuntimeOverride, isHostEnvSet, normalizeEnvValue } from './runtimeEnvConfig.js';
import {
  clearLoginUsers,
  deleteLoginUser,
  listLoginUsers,
  recordLoginUser,
  type LoginUserRole,
} from './loginUserStore.js';

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OAUTH_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_STATE_ENTRIES = 1000;
const MAX_SESSION_ENTRIES = 5000;

interface OAuthStateEntry {
  nonceHash: string;
  expiresAt: number;
}

interface OAuthSessionEntry {
  user: DiscordOAuthUser;
  expiresAt: number;
}

declare global {
  var __tuDiscordOAuthStates: Map<string, OAuthStateEntry> | undefined;
  var __tuDiscordOAuthSessions: Map<string, OAuthSessionEntry> | undefined;
  var __tuRevokedSessionJtis: Map<string, number> | undefined;
  var __tuConsumedOAuthStates: Map<string, number> | undefined;
  var __tuConsumedVerifyTokens: Map<string, number> | undefined;
}

function getStateStore(): Map<string, OAuthStateEntry> {
  if (!globalThis.__tuDiscordOAuthStates) {
    globalThis.__tuDiscordOAuthStates = new Map();
  }
  return globalThis.__tuDiscordOAuthStates;
}

function getSessionStore(): Map<string, OAuthSessionEntry> {
  if (!globalThis.__tuDiscordOAuthSessions) {
    globalThis.__tuDiscordOAuthSessions = new Map();
  }
  return globalThis.__tuDiscordOAuthSessions;
}

function getRevokedSessionJtis(): Map<string, number> {
  if (!globalThis.__tuRevokedSessionJtis) {
    globalThis.__tuRevokedSessionJtis = new Map();
  }
  return globalThis.__tuRevokedSessionJtis;
}

function getConsumedOAuthStates(): Map<string, number> {
  if (!globalThis.__tuConsumedOAuthStates) {
    globalThis.__tuConsumedOAuthStates = new Map();
  }
  return globalThis.__tuConsumedOAuthStates;
}

function getConsumedVerifyTokens(): Map<string, number> {
  if (!globalThis.__tuConsumedVerifyTokens) {
    globalThis.__tuConsumedVerifyTokens = new Map();
  }
  return globalThis.__tuConsumedVerifyTokens;
}

function pruneMapByExpiry<T extends { expiresAt: number }>(map: Map<string, T>, maxSize: number): void {
  const now = Date.now();
  for (const [k, v] of map.entries()) {
    if (v.expiresAt <= now) {
      map.delete(k);
    }
  }
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (!oldestKey) break;
    map.delete(oldestKey);
  }
}

function parseValidHostOrigin(protoRaw: string, hostRaw: string): string {
  const host = hostRaw.split(',')[0]?.trim() || '';
  if (!host || !/^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(host)) return '';
  const protoCandidate = protoRaw.split(',')[0]?.trim().toLowerCase();
  const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
  const proto = protoCandidate === 'http' || protoCandidate === 'https'
    ? protoCandidate
    : isLocal
    ? 'http'
    : 'https';
  try {
    const parsed = new URL(`${proto}://${host}`);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    return '';
  }
  return '';
}

function getConfiguredAppUrl(req?: express.Request): string {
  const raw = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (raw && raw !== 'MY_APP_URL') {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall through to host auto-detection
    }
  }
  const prodHost = (process.env.VERCEL_PROJECT_PRODUCTION_URL || '').trim();
  if (prodHost) {
    const origin = parseValidHostOrigin('https', prodHost);
    if (origin) return origin;
  }
  const vercelUrl = (process.env.VERCEL_URL || '').trim();
  if (vercelUrl) {
    const origin = parseValidHostOrigin('https', vercelUrl);
    if (origin) return origin;
  }
  if (req) {
    const forwardedHost = req.get('x-forwarded-host') || req.get('host') || '';
    const forwardedProto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const origin = parseValidHostOrigin(forwardedProto, forwardedHost);
    if (origin) return origin;
  }
  return '';
}

function getDiscordOAuthCredentials(req?: express.Request): {
  clientId: string;
  clientSecret: string;
  clientIdSource: 'host_env' | 'saved_firestore' | 'unset';
  clientSecretSource: 'host_env' | 'saved_firestore' | 'unset';
  appUrl: string;
  missingEnv: string[];
} {
  const clientId = normalizeEnvValue('DISCORD_CLIENT_ID', process.env.DISCORD_CLIENT_ID || '');
  const clientSecret = normalizeEnvValue('DISCORD_CLIENT_SECRET', process.env.DISCORD_CLIENT_SECRET || '');
  const appUrl = getConfiguredAppUrl(req);
  const clientIdSource: 'host_env' | 'saved_firestore' | 'unset' = !clientId
    ? 'unset'
    : isHostEnvSet('DISCORD_CLIENT_ID') && !hasAdminRuntimeOverride('DISCORD_CLIENT_ID')
    ? 'host_env'
    : 'saved_firestore';
  const clientSecretSource: 'host_env' | 'saved_firestore' | 'unset' = !clientSecret
    ? 'unset'
    : isHostEnvSet('DISCORD_CLIENT_SECRET') && !hasAdminRuntimeOverride('DISCORD_CLIENT_SECRET')
    ? 'host_env'
    : 'saved_firestore';
  const missingEnv: string[] = [];
  if (!clientId) missingEnv.push('DISCORD_CLIENT_ID');
  if (!clientSecret) missingEnv.push('DISCORD_CLIENT_SECRET');
  if (!appUrl) missingEnv.push('APP_URL');
  return { clientId, clientSecret, clientIdSource, clientSecretSource, appUrl, missingEnv };
}

function isAllowedMutationOrigin(req: express.Request): boolean {
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') return false;
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  const host = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0]?.trim();
  if (host && originUrl.host === host) {
    return true;
  }
  const appUrl = getConfiguredAppUrl(req);
  return Boolean(appUrl && originUrl.origin === appUrl);
}

export function getDiscordOAuthSessionFromRequest(req: express.Request): {
  sessionId: string;
  jti?: string;
  expiresAt: number;
  user: DiscordOAuthUser;
} | null {
  return getSessionFromRequest(req);
}

function getSessionFromRequest(req: express.Request): {
  sessionId: string;
  jti?: string;
  expiresAt: number;
  user: DiscordOAuthUser;
} | null {
  const rawCookie = typeof req.cookies?.oauth_session === 'string' ? req.cookies.oauth_session.trim() : '';
  if (!rawCookie) return null;

  const fallbackSecret = getEffectivePluginSecret().secret;
  const revoked = getRevokedSessionJtis();
  pruneExpiryMap(revoked, MAX_SESSION_ENTRIES);
  const signed = verifySessionToken(rawCookie, {
    key: resolveSessionSigningKey(process.env, fallbackSecret),
    revokedJtis: revoked,
  });
  if (signed) {
    return {
      sessionId: signed.jti,
      jti: signed.jti,
      expiresAt: signed.exp,
      user: signed.u,
    };
  }

  // Legacy backwards-compatible in-memory lookup for previously issued 64-hex cookies
  if (!/^[a-f0-9]{64}$/.test(rawCookie)) return null;
  const store = getSessionStore();
  const entry = store.get(rawCookie);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    store.delete(rawCookie);
    return null;
  }
  return { sessionId: rawCookie, expiresAt: entry.expiresAt, user: entry.user };
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return [34, 197, 94];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function toHexColor(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`.toUpperCase();
}

function interpolateHexColor(startHex: string, endHex: string, t: number): string {
  const [r1, g1, b1] = parseHexRgb(startHex);
  const [r2, g2, b2] = parseHexRgb(endHex);
  return toHexColor(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

function buildGradientComponents(
  text: string,
  startHex: string,
  endHex: string,
  bold: boolean
): {
  rawJson: string;
  skriptHex: string;
  legacyHex: string;
  miniMessage: string;
} {
  const chars = Array.from(text || '');
  if (chars.length === 0) {
    return {
      rawJson: '{"text":""}',
      skriptHex: '',
      legacyHex: '',
      miniMessage: '',
    };
  }

  const total = Math.max(1, chars.length - 1);
  const jsonParts: Array<{ text: string; color: string; bold?: boolean }> = [];
  let skriptHex = '';
  let legacyHex = '';

  chars.forEach((ch, idx) => {
    const color = interpolateHexColor(startHex, endHex, chars.length === 1 ? 0 : idx / total);
    jsonParts.push(bold ? { text: ch, color, bold: true } : { text: ch, color });
    if (ch.trim() === '') {
      skriptHex += ch;
      legacyHex += ch;
    } else {
      skriptHex += `<${color}>${bold ? '&l' : ''}${ch}`;
      legacyHex += `&${color}${bold ? '&l' : ''}${ch}`;
    }
  });

  const safeText = text.replace(/</g, '').replace(/>/g, '');
  const miniMessage = bold
    ? `<gradient:${startHex}:${endHex}><bold>${safeText}</bold></gradient>`
    : `<gradient:${startHex}:${endHex}>${safeText}</gradient>`;

  return {
    rawJson: JSON.stringify(jsonParts),
    skriptHex,
    legacyHex,
    miniMessage,
  };
}

function buildMinecraftTitleGradient(params: {
  code: string;
  verifyUrl: string;
  startColor: string;
  endColor: string;
  headline: string;
  subtitleTemplate: string;
}) {
  const cleanHeadline = (params.headline || 'VERIFY ACCOUNT').trim().slice(0, 48);
  const displayUrl = params.verifyUrl.replace(/^https?:\/\//i, '');
  const resolvedSubtitle = (params.subtitleTemplate || 'Code: {CODE} • {URL}')
    .replace(/\{CODE\}/gi, params.code)
    .replace(/\{URL\}/gi, displayUrl)
    .slice(0, 96);

  const titleGrad = buildGradientComponents(
    cleanHeadline,
    params.startColor,
    params.endColor,
    true
  );
  const subtitleGrad = buildGradientComponents(
    resolvedSubtitle,
    params.endColor,
    params.startColor,
    false
  );

  return {
    startColor: params.startColor,
    endColor: params.endColor,
    headline: cleanHeadline,
    subtitle: resolvedSubtitle,
    miniMessageTitle: titleGrad.miniMessage,
    miniMessageSubtitle: subtitleGrad.miniMessage,
    skriptTitle: titleGrad.skriptHex,
    skriptSubtitle: subtitleGrad.skriptHex,
    legacyTitle: titleGrad.legacyHex,
    legacySubtitle: subtitleGrad.legacyHex,
    rawJsonTitle: titleGrad.rawJson,
    rawJsonSubtitle: subtitleGrad.rawJson,
  };
}

function renderOAuthCallbackHtml(result: { ok: true } | { ok: false; error: string }): string {
  const payloadJson = safeJsonForInlineScript(
    result.ok
      ? { type: 'OAUTH_AUTH_SUCCESS' }
      : { type: 'OAUTH_AUTH_ERROR', error: result.error }
  );
  const statusTitle = result.ok ? 'Discord Connected' : 'Discord Sign-In Failed';
  const statusNote = result.ok
    ? 'Your Discord account is connected. Closing this window...'
    : result.error;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${statusTitle}</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0B3B24; color: #FFFFFF; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 24px; text-align: center; }
    .card { max-width: 420px; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); border-radius: 16px; padding: 24px; }
    h1 { margin: 0 0 8px; font-size: 20px; }
    p { margin: 0; font-size: 14px; color: #D1FAE5; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${statusTitle}</h1>
    <p id="status-msg"></p>
  </div>
  <script>
    (function () {
      var msgEl = document.getElementById('status-msg');
      if (msgEl) msgEl.textContent = ${safeJsonForInlineScript(statusNote)};
      var payload = ${payloadJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, window.location.origin);
          setTimeout(function () { window.close(); }, 200);
          return;
        }
      } catch (e) {}
      if (payload.type === 'OAUTH_AUTH_SUCCESS') {
        setTimeout(function () { window.location.replace('/verify'); }, 500);
      }
    })();
  </script>
</body>
</html>`;
}

const minecraftCodeRequestSchema = z.preprocess(
  (raw) => {
    if (!raw || typeof raw !== 'object') return raw;
    const obj = raw as Record<string, unknown>;
    return {
      ...obj,
      minecraftName:
        obj.minecraftName ?? obj.player ?? obj.playerName ?? obj.username ?? obj.name,
      minecraftUuid: obj.minecraftUuid ?? obj.uuid ?? '',
    };
  },
  z.object({
    minecraftName: z
      .string()
      .trim()
      .min(2, 'Minecraft username must be at least 2 characters.')
      .max(32, 'Minecraft username must be 32 characters or fewer.')
      .regex(/^[a-zA-Z0-9_.* -]{2,32}$/, 'Invalid Minecraft username format.'),
    minecraftUuid: z.string().trim().max(64).optional().default(''),
    edition: z.enum(['java', 'bedrock']).optional(),
    forceNew: z.boolean().optional().default(false),
  })
);

const completeVerificationSchema = z.object({
  code: z
    .string()
    .trim()
    .min(4, 'Enter the verification code shown in-game.')
    .max(512, 'Verification code is too long.'),
  verifyToken: z.string().trim().max(1024).optional(),
  memberProofToken: z.string().trim().max(2048).optional(),
  googleIdToken: z.string().trim().max(4096).optional(),
  bio: z.string().trim().max(220).optional(),
  favoriteMode: z.string().trim().max(60).optional(),
  clan: z.string().trim().max(48).optional(),
  playstyleTag: z.string().trim().max(40).optional(),
});

const discordMemberLookupSchema = z.object({
  query: z
    .string()
    .trim()
    .min(2, 'Enter your Discord username or numeric Discord ID.')
    .max(64, 'Discord username or ID is too long.'),
});

const updateProfileSchema = z.object({
  bio: z.string().trim().max(220).optional(),
  favoriteMode: z.string().trim().max(60).optional(),
  clan: z.string().trim().max(48).optional(),
  playstyleTag: z.string().trim().max(40).optional(),
});

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

const adminUpdateVerificationConfigSchema = z.object({
  codeTtlMinutes: z.number().int().min(2).max(60).optional(),
  verifiedWebhookEnabled: z.boolean().optional(),
  serverCommandHint: z.string().trim().min(1).max(64).optional(),
  discordGuildId: z
    .string()
    .trim()
    .max(32)
    .optional()
    .refine(
      (v) => !v || /^\d{15,24}$/.test(v),
      'Discord Server (Guild) ID must be a 15–24 digit numeric ID.'
    ),
  discordAutoNickname: z.boolean().optional(),
  discordNicknamePrefix: z.string().max(20, 'Nickname prefix must be 20 characters or fewer.').optional(),
  discordVerifiedRoleId: z
    .string()
    .trim()
    .max(32)
    .optional()
    .refine(
      (v) => !v || /^\d{15,24}$/.test(v),
      'Verified Role ID must be a 15–24 digit numeric ID.'
    ),
  showTitleOnJoin: z.boolean().optional(),
  titleGradientStart: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || HEX_COLOR_RE.test(v), 'Invalid start hex color.'),
  titleGradientEnd: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || HEX_COLOR_RE.test(v), 'Invalid end hex color.'),
  titleHeadline: z.string().trim().min(1).max(48).optional(),
  titleSubtitleTemplate: z.string().trim().min(1).max(96).optional(),
  bedrockPrefix: z.string().max(4, 'Bedrock prefix must be 4 characters or fewer.').optional(),
  joinDelaySeconds: z.number().int().min(0).max(30).optional(),
  pollIntervalSeconds: z.number().int().min(0).max(300).optional(),
  respectRemoteConfig: z.boolean().optional(),
  enableSounds: z.boolean().optional(),
  allowRelink: z.boolean().optional(),
  requireVerifyForChat: z.boolean().optional(),
  blockCommandsWhileUnverified: z.boolean().optional(),
  allowedCommandsWhileUnverified: z.array(z.string().trim().max(32)).max(25).optional(),
  verifiedRewardCommands: z.array(z.string().trim().max(180)).max(10).optional(),
  titleMethod: z.enum(['skript', 'minimessage', 'vanilla']).optional(),
  customVerifiedMessage: z.string().trim().max(180).optional(),
  customUnverifiedPrompt: z.string().trim().max(180).optional(),
  verifiedNotifyChannelId: z
    .string()
    .trim()
    .max(32)
    .optional()
    .refine(
      (v) => !v || /^\d{15,24}$/.test(v),
      'Verified Notification Channel ID must be a 15–24 digit numeric ID.'
    ),
  verifiedNotifyMode: z.enum(['embed_and_text', 'embed', 'plain']).optional(),
  verifiedNotifyTextTemplate: z.string().trim().max(500).optional(),
  verifiedNotifyEmbedTitle: z.string().trim().max(120).optional(),
  verifiedNotifyEmbedColor: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || HEX_COLOR_RE.test(v), 'Invalid verified notification embed color.'),
  leaderboardSyncEnabled: z.boolean().optional(),
  leaderboardSyncIntervalSeconds: z.number().int().min(15).max(3600).optional(),
  leaderboardMaxPlayers: z.number().int().min(0).max(5000).optional(),
  leaderboardBalancePlaceholder: z.string().trim().max(64).optional(),
  leaderboardBuildsPlaceholder: z.string().trim().max(64).optional(),
  leaderboardEventsPlaceholder: z.string().trim().max(64).optional(),
  leaderboardClanPlaceholder: z.string().trim().max(64).optional(),
  pluginSecret: z
    .string()
    .trim()
    .max(200, 'Plugin secret must be 200 characters or fewer.')
    .optional()
    .refine(
      (v) => !v || (!/\s/.test(v) && v.length >= 12),
      'Plugin secret must be at least 12 characters with no spaces.'
    ),
  discordClientId: z
    .string()
    .trim()
    .max(40)
    .optional()
    .refine(
      (v) => !v || /^\d{15,24}$/.test(v),
      'Discord Client ID must be a 15–24 digit numeric ID.'
    ),
  discordClientSecret: z
    .string()
    .trim()
    .max(200)
    .optional()
    .refine(
      (v) => !v || (!/\s/.test(v) && v.length >= 16),
      'Discord Client Secret must be at least 16 characters with no spaces.'
    ),
});

const adminSimulateCodeSchema = z.object({
  minecraftName: z
    .string()
    .trim()
    .min(2, 'Enter a Minecraft username (e.g. KarthikMC).')
    .max(32),
  edition: z.enum(['java', 'bedrock']).optional().default('java'),
});

const adminUnverifySchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(2, 'Enter a Minecraft IGN, Discord ID, or username to unverify.')
    .max(64, 'Identifier is too long.'),
  removeDiscordRole: z.boolean().optional().default(true),
  resetDiscordNickname: z.boolean().optional().default(false),
});

const minecraftResyncSchema = z.object({
  players: z
    .array(
      z.object({
        minecraftName: z.string().trim().min(2).max(32),
        minecraftUuid: z.string().trim().max(64).optional(),
        edition: z.enum(['java', 'bedrock']).optional(),
        verifiedLocally: z.boolean().optional(),
      })
    )
    .max(500)
    .optional()
    .default([]),
});

const minecraftPollSchema = minecraftResyncSchema;

const adminResyncServerSchema = z.object({
  syncDiscord: z.boolean().optional().default(true),
  forcePullCloud: z.boolean().optional().default(true),
});

export interface VerificationRoutesDeps {
  verifyAdminWithPermission: (
    req: express.Request,
    perms?: Array<
      | 'reviewApplications'
      | 'deleteApplications'
      | 'customizeSite'
      | 'managePrograms'
      | 'manageDiscord'
      | 'manageEmails'
      | 'manageTeam'
    >
  ) => Promise<
    | { ok: true; caller: { uid: string; email: string; idToken?: string } }
    | { ok: false; status: 401 | 403; error: string }
  >;
  getDiscordBotToken?: (adminIdToken?: string) => Promise<string>;
  verifyGoogleIdToken?: (idToken: string) => Promise<{
    uid: string;
    email: string;
    displayName: string;
    photoUrl: string;
  } | null>;
  resolveGoogleUserRole?: (caller: {
    uid: string;
    email: string;
    idToken: string;
  }) => Promise<LoginUserRole>;
  hydrateAdminConfig?: (adminIdToken: string) => Promise<void>;
  hydrateVerifiedPlayers?: (
    adminIdToken?: string,
    force?: boolean
  ) => Promise<{ ok: boolean; added: number; updated: number; total: number; error?: string }>;
  saveVerifiedPlayersToCloud?: (
    adminIdToken: string,
    adminUid: string,
    profiles: PlayerProfile[]
  ) => Promise<{ ok: true; savedCount: number } | { ok: false; error: string }>;
  deleteVerifiedPlayerFromCloud?: (
    adminIdToken: string,
    profileId: string,
    extraIdentifiers?: string[]
  ) => Promise<{ ok: boolean; error?: string }>;
  saveAdminIntegrationsConfig?: (
    adminIdToken: string,
    adminUid: string,
    patch: {
      discordClientId?: string;
      discordClientSecret?: string;
      discordGuildId?: string;
      minecraftPluginSecret?: string;
    }
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  getLastVerifiedNotifyStatus?: () => {
    attemptedAt: string;
    minecraftName: string;
    channelAttempted: boolean;
    channelOk: boolean | null;
    channelError?: string;
    webhookAttempted: boolean;
    webhookOk: boolean | null;
    webhookError?: string;
    overallOk: boolean;
  } | null;
  onPlayerVerifiedWebhook?: (params: {
    minecraftName: string;
    edition: 'java' | 'bedrock';
    discordUsername: string;
    discordGlobalName: string;
    discordId: string;
    discordSyncedNickname?: string;
    profileUrl: string;
    authMethod?: 'discord_oauth' | 'discord_lookup' | 'google';
    channelId?: string;
    notifyMode?: 'embed_and_text' | 'embed' | 'plain';
    notifyTextTemplate?: string;
    notifyEmbedTitle?: string;
    notifyEmbedColor?: string;
    webhookEnabled?: boolean;
  }) => Promise<void>;
}

export function registerVerificationAndOAuthRoutes(
  app: express.Express,
  deps: VerificationRoutesDeps
): void {
  async function ensureVerifiedPlayersHydrated(adminIdToken?: string, force = false): Promise<void> {
    if (!deps.hydrateVerifiedPlayers) return;
    await deps.hydrateVerifiedPlayers(adminIdToken, force).catch(() => undefined);
  }

  async function ensureVerifiedPlayersHydratedFast(): Promise<void> {
    if (!deps.hydrateVerifiedPlayers) return;
    if (getAllVerifiedProfiles().length > 0) {
      void deps.hydrateVerifiedPlayers(undefined, false).catch(() => undefined);
      return;
    }
    await Promise.race([
      deps.hydrateVerifiedPlayers(undefined, false).catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, 250)),
    ]);
  }

  function verifyMinecraftServerSecret(req: express.Request): boolean {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const headerSecret =
      typeof req.headers['x-minecraft-secret'] === 'string'
        ? req.headers['x-minecraft-secret'].trim()
        : '';
    const provided = bearer || headerSecret;
    if (!provided) return false;
    const { secret } = getEffectivePluginSecret();
    if (!secret) return false;
    return safeEqualStrings(provided, secret);
  }

  const ALLOWED_ARTIFACT_IDS = new Set<PluginArtifactId>([
    'skript',
    'paper',
    'config_yml',
    'plugin_yml',
    'pom_xml',
    'build_gradle',
    'settings_gradle',
    'user_config_json',
    'github_workflow',
    'readme_md',
  ]);

  function buildBundleConfigFromSettings(
    settings: VerificationSettings,
    req: express.Request
  ): PluginBundleConfig {
    const appUrl = getConfiguredAppUrl(req);
    const siteUrl = appUrl || `https://${req.get('host') || 'tamilulagam.in'}`;
    const { secret } = getEffectivePluginSecret();
    return {
      siteUrl,
      apiSecret: secret,
      serverCommandHint: settings.serverCommandHint,
      codeTtlMinutes: settings.codeTtlMinutes,
      verifiedWebhookEnabled: settings.verifiedWebhookEnabled,
      discordGuildId: settings.discordGuildId || (process.env.DISCORD_GUILD_ID || '').trim(),
      discordAutoNickname: settings.discordAutoNickname,
      discordNicknamePrefix: settings.discordNicknamePrefix,
      discordVerifiedRoleId: settings.discordVerifiedRoleId,
      showTitleOnJoin: settings.showTitleOnJoin,
      titleGradientStart: settings.titleGradientStart,
      titleGradientEnd: settings.titleGradientEnd,
      titleHeadline: settings.titleHeadline,
      titleSubtitleTemplate: settings.titleSubtitleTemplate,
      bedrockPrefix: settings.bedrockPrefix,
      joinDelaySeconds: settings.joinDelaySeconds,
      pollIntervalSeconds: settings.pollIntervalSeconds,
      respectRemoteConfig: settings.respectRemoteConfig,
      enableSounds: settings.enableSounds,
      allowRelink: settings.allowRelink,
      requireVerifyForChat: settings.requireVerifyForChat,
      blockCommandsWhileUnverified: settings.blockCommandsWhileUnverified,
      allowedCommandsWhileUnverified: settings.allowedCommandsWhileUnverified,
      verifiedRewardCommands: settings.verifiedRewardCommands,
      titleMethod: settings.titleMethod,
      customVerifiedMessage: settings.customVerifiedMessage,
      customUnverifiedPrompt: settings.customUnverifiedPrompt,
      leaderboardSyncEnabled: settings.leaderboardSyncEnabled !== false,
      leaderboardSyncIntervalSeconds: settings.leaderboardSyncIntervalSeconds ?? 120,
      leaderboardMaxPlayers: settings.leaderboardMaxPlayers ?? 0,
      leaderboardBalancePlaceholder: settings.leaderboardBalancePlaceholder || '',
      leaderboardBuildsPlaceholder: settings.leaderboardBuildsPlaceholder || '',
      leaderboardEventsPlaceholder: settings.leaderboardEventsPlaceholder || '',
      leaderboardClanPlaceholder: settings.leaderboardClanPlaceholder || '',
    };
  }

  function formatSettingsResponse(settings: VerificationSettings) {
    return {
      codeTtlMinutes: settings.codeTtlMinutes,
      verifiedWebhookEnabled: settings.verifiedWebhookEnabled,
      serverCommandHint: settings.serverCommandHint,
      discordGuildId: settings.discordGuildId || (process.env.DISCORD_GUILD_ID || '').trim(),
      discordAutoNickname: settings.discordAutoNickname,
      discordNicknamePrefix: settings.discordNicknamePrefix,
      discordVerifiedRoleId: settings.discordVerifiedRoleId,
      showTitleOnJoin: settings.showTitleOnJoin,
      titleGradientStart: settings.titleGradientStart,
      titleGradientEnd: settings.titleGradientEnd,
      titleHeadline: settings.titleHeadline,
      titleSubtitleTemplate: settings.titleSubtitleTemplate,
      bedrockPrefix: settings.bedrockPrefix,
      joinDelaySeconds: settings.joinDelaySeconds,
      pollIntervalSeconds: settings.pollIntervalSeconds,
      respectRemoteConfig: settings.respectRemoteConfig,
      enableSounds: settings.enableSounds,
      allowRelink: settings.allowRelink,
      requireVerifyForChat: settings.requireVerifyForChat,
      blockCommandsWhileUnverified: settings.blockCommandsWhileUnverified,
      allowedCommandsWhileUnverified: settings.allowedCommandsWhileUnverified,
      verifiedRewardCommands: settings.verifiedRewardCommands,
      titleMethod: settings.titleMethod,
      customVerifiedMessage: settings.customVerifiedMessage,
      customUnverifiedPrompt: settings.customUnverifiedPrompt,
      verifiedNotifyChannelId: settings.verifiedNotifyChannelId || '',
      verifiedNotifyMode: settings.verifiedNotifyMode || 'embed_and_text',
      verifiedNotifyTextTemplate:
        settings.verifiedNotifyTextTemplate ??
        'Welcome {MENTION}! **{PLAYER}** has verified their Minecraft account.',
      verifiedNotifyEmbedTitle:
        settings.verifiedNotifyEmbedTitle || '✅ Player Verified — {PLAYER}',
      verifiedNotifyEmbedColor: settings.verifiedNotifyEmbedColor || '#047857',
      leaderboardSyncEnabled: settings.leaderboardSyncEnabled !== false,
      leaderboardSyncIntervalSeconds: settings.leaderboardSyncIntervalSeconds ?? 120,
      leaderboardMaxPlayers: settings.leaderboardMaxPlayers ?? 0,
      leaderboardBalancePlaceholder: settings.leaderboardBalancePlaceholder || '',
      leaderboardBuildsPlaceholder: settings.leaderboardBuildsPlaceholder || '',
      leaderboardEventsPlaceholder: settings.leaderboardEventsPlaceholder || '',
      leaderboardClanPlaceholder: settings.leaderboardClanPlaceholder || '',
    };
  }

  async function resolveActiveBotToken(adminIdToken?: string): Promise<string> {
    if (deps.getDiscordBotToken) {
      const fromDeps = await deps.getDiscordBotToken(adminIdToken).catch(() => '');
      if (fromDeps) return fromDeps;
    }
    return (process.env.DISCORD_BOT_TOKEN || '').trim().replace(/^Bot\s+/i, '');
  }

  async function syncDiscordMemberNicknameAndRole(params: {
    discordId: string;
    minecraftName: string;
    adminIdToken?: string;
  }): Promise<{
    targetNickname: string;
    status: 'synced' | 'skipped' | 'failed';
    note: string;
    roleAssigned: boolean;
  }> {
    const settings = getVerificationSettings();
    const targetNickname = formatDiscordNickname(settings.discordNicknamePrefix, params.minecraftName);
    const effectiveGuildId =
      settings.discordGuildId || (process.env.DISCORD_GUILD_ID || '').trim();

    if (!settings.discordAutoNickname && !settings.discordVerifiedRoleId) {
      return {
        targetNickname,
        status: 'skipped',
        note: 'Discord auto-nickname & role assignment are disabled in Admin settings.',
        roleAssigned: false,
      };
    }

    if (!effectiveGuildId || !/^\d{15,24}$/.test(effectiveGuildId)) {
      return {
        targetNickname,
        status: 'skipped',
        note: 'Set your Discord Server (Guild) ID in Admin → QR & Verify to enable Discord auto-rename.',
        roleAssigned: false,
      };
    }

    const botToken = await resolveActiveBotToken(params.adminIdToken);
    if (!botToken) {
      return {
        targetNickname,
        status: 'skipped',
        note: 'Connect a Discord Bot Token in Admin → Discord Bot to rename members automatically.',
        roleAssigned: false,
      };
    }

    let nickStatus: 'synced' | 'skipped' | 'failed' = 'skipped';
    let nickNote = '';
    let roleAssigned = false;

    if (settings.discordAutoNickname) {
      try {
        const nickResp = await fetch(
          `https://discord.com/api/v10/guilds/${encodeURIComponent(
            effectiveGuildId
          )}/members/${encodeURIComponent(params.discordId)}`,
          {
            method: 'PATCH',
            headers: {
              Authorization: `Bot ${botToken}`,
              'Content-Type': 'application/json',
              'X-Audit-Log-Reason': 'Tamil Ulagam SMP Player Verification Nickname Sync',
            },
            body: JSON.stringify({ nick: targetNickname }),
            signal: AbortSignal.timeout(4000),
          }
        );

        if (nickResp.ok) {
          nickStatus = 'synced';
          nickNote = `Discord server nickname updated to "${targetNickname}".`;
        } else {
          nickStatus = 'failed';
          if (nickResp.status === 403) {
            nickNote =
              'Discord Bot lacks "Manage Nicknames" permission or member has a higher role / is Server Owner.';
          } else if (nickResp.status === 404) {
            nickNote = 'Player has not joined the configured Discord server yet.';
          } else {
            nickNote = `Discord API returned HTTP ${nickResp.status} updating nickname.`;
          }
        }
      } catch {
        nickStatus = 'failed';
        nickNote = 'Network error calling Discord API to rename member.';
      }
    }

    if (settings.discordVerifiedRoleId && /^\d{15,24}$/.test(settings.discordVerifiedRoleId)) {
      try {
        const roleResp = await fetch(
          `https://discord.com/api/v10/guilds/${encodeURIComponent(
            effectiveGuildId
          )}/members/${encodeURIComponent(params.discordId)}/roles/${encodeURIComponent(
            settings.discordVerifiedRoleId
          )}`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bot ${botToken}`,
              'X-Audit-Log-Reason': 'Tamil Ulagam SMP Player Verification Role Assignment',
            },
            signal: AbortSignal.timeout(4000),
          }
        );
        roleAssigned = roleResp.ok;
      } catch {
        roleAssigned = false;
      }
    }

    return {
      targetNickname,
      status: nickStatus,
      note: nickNote || (roleAssigned ? 'Verified Discord role assigned.' : ''),
      roleAssigned,
    };
  }

  async function revokeDiscordVerificationOnUnlink(params: {
    discordId: string;
    removeDiscordRole: boolean;
    resetDiscordNickname: boolean;
    adminIdToken?: string;
  }): Promise<{
    roleRemoved: boolean;
    nicknameReset: boolean;
    note: string;
  }> {
    const settings = getVerificationSettings();
    const effectiveGuildId =
      settings.discordGuildId || (process.env.DISCORD_GUILD_ID || '').trim();
    if (!params.discordId || params.discordId.startsWith('google:')) {
      return {
        roleRemoved: false,
        nicknameReset: false,
        note: 'Google-linked profile; no Discord role or nickname to clean up.',
      };
    }
    if (!params.removeDiscordRole && !params.resetDiscordNickname) {
      return { roleRemoved: false, nicknameReset: false, note: '' };
    }
    if (!effectiveGuildId || !/^\d{15,24}$/.test(effectiveGuildId)) {
      return {
        roleRemoved: false,
        nicknameReset: false,
        note: 'Discord Guild ID not set; skipped Discord role/nickname cleanup.',
      };
    }
    const botToken = await resolveActiveBotToken(params.adminIdToken);
    if (!botToken) {
      return {
        roleRemoved: false,
        nicknameReset: false,
        note: 'Discord Bot Token not configured; skipped Discord role/nickname cleanup.',
      };
    }

    let roleRemoved = false;
    let nicknameReset = false;
    const notes: string[] = [];

    if (
      params.removeDiscordRole &&
      settings.discordVerifiedRoleId &&
      /^\d{15,24}$/.test(settings.discordVerifiedRoleId)
    ) {
      try {
        const roleResp = await fetch(
          `https://discord.com/api/v10/guilds/${encodeURIComponent(
            effectiveGuildId
          )}/members/${encodeURIComponent(params.discordId)}/roles/${encodeURIComponent(
            settings.discordVerifiedRoleId
          )}`,
          {
            method: 'DELETE',
            headers: {
              Authorization: `Bot ${botToken}`,
              'X-Audit-Log-Reason': 'Tamil Ulagam SMP Admin Unverify (Role Removed)',
            },
          }
        );
        if (roleResp.ok || roleResp.status === 204) {
          roleRemoved = true;
          notes.push('Verified Discord role removed.');
        } else if (roleResp.status === 404) {
          notes.push('Member or verified role not found on Discord.');
        } else if (roleResp.status === 403) {
          notes.push('Bot lacks permission to remove the verified Discord role.');
        }
      } catch {
        notes.push('Network error removing Discord role.');
      }
    }

    if (params.resetDiscordNickname) {
      try {
        const nickResp = await fetch(
          `https://discord.com/api/v10/guilds/${encodeURIComponent(
            effectiveGuildId
          )}/members/${encodeURIComponent(params.discordId)}`,
          {
            method: 'PATCH',
            headers: {
              Authorization: `Bot ${botToken}`,
              'Content-Type': 'application/json',
              'X-Audit-Log-Reason': 'Tamil Ulagam SMP Admin Unverify (Nickname Reset)',
            },
            body: JSON.stringify({ nick: null }),
          }
        );
        if (nickResp.ok) {
          nicknameReset = true;
          notes.push('Discord nickname reset.');
        } else if (nickResp.status === 403) {
          notes.push('Bot lacks permission to reset Discord nickname.');
        }
      } catch {
        notes.push('Network error resetting Discord nickname.');
      }
    }

    return { roleRemoved, nicknameReset, note: notes.join(' ') };
  }

  // 1. Discord OAuth 2.0 URL Generator
  app.get('/api/auth/url', (req, res) => {
    const { clientId, clientSecret, appUrl, missingEnv } = getDiscordOAuthCredentials(req);
    if (missingEnv.length > 0 || !clientId || !clientSecret || !appUrl) {
      res.status(400).json({
        ok: false,
        configured: false,
        missingEnv,
        error: 'Discord OAuth is not configured yet. Ask an admin to save Client ID & Secret in Admin → QR & Verify.',
      });
      return;
    }

    const nonce = crypto.randomBytes(32).toString('hex');
    const stateKey = resolveStateSigningKey(process.env, getEffectivePluginSecret().secret);
    const { state } = signOAuthState(nonce, OAUTH_STATE_TTL_MS, { key: stateKey });

    res.cookie('oauth_state_nonce', nonce, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/auth/callback',
      maxAge: OAUTH_STATE_TTL_MS,
    });

    const redirectUri = `${appUrl}/auth/callback`;
    const authUrl = new URL('https://discord.com/api/oauth2/authorize');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'identify');
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('prompt', 'consent');

    res.json({
      ok: true,
      configured: true,
      url: authUrl.toString(),
    });
  });

  // 2. Discord OAuth 2.0 Callback
  const handleOAuthCallback = async (req: express.Request, res: express.Response) => {
    res.clearCookie('oauth_state_nonce', {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/auth/callback',
    });

    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
    const oauthErrorDesc =
      typeof req.query.error_description === 'string' ? req.query.error_description : '';
    if (oauthError) {
      res.status(200).send(
        renderOAuthCallbackHtml({
          ok: false,
          error: oauthErrorDesc || `Discord sign-in cancelled (${oauthError}).`,
        })
      );
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';
    const cookieNonce =
      typeof req.cookies?.oauth_state_nonce === 'string'
        ? req.cookies.oauth_state_nonce.trim()
        : '';

    const consumed = getConsumedOAuthStates();
    pruneExpiryMap(consumed, MAX_STATE_ENTRIES);
    const stateKey = resolveStateSigningKey(process.env, getEffectivePluginSecret().secret);
    const signedCheck = verifyOAuthState(state, cookieNonce, {
      key: stateKey,
      consumedIds: consumed,
    });

    let stateValid = false;
    if (signedCheck.ok) {
      consumed.set(signedCheck.stateId, signedCheck.expiresAt);
      stateValid = true;
    } else {
      // Legacy fallback for in-flight state entries created before stateless signing
      const stateStore = getStateStore();
      const stateRecord = state ? stateStore.get(state) : undefined;
      if (state) stateStore.delete(state);
      if (
        state &&
        cookieNonce &&
        stateRecord &&
        stateRecord.expiresAt > Date.now() &&
        safeEqualStrings(sha256Hex(cookieNonce), stateRecord.nonceHash)
      ) {
        stateValid = true;
      }
    }

    if (!code || !stateValid) {
      res.status(200).send(
        renderOAuthCallbackHtml({
          ok: false,
          error: 'Invalid or expired Discord login session. Please click Connect Discord again.',
        })
      );
      return;
    }

    const { clientId, clientSecret, appUrl, missingEnv } = getDiscordOAuthCredentials(req);
    if (missingEnv.length > 0 || !clientId || !clientSecret || !appUrl) {
      res.status(200).send(
        renderOAuthCallbackHtml({
          ok: false,
          error: 'Discord OAuth credentials are not configured in Admin → QR & Verify yet.',
        })
      );
      return;
    }

    const redirectUri = `${appUrl}/auth/callback`;

    try {
      const tokenBody = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      });

      const tokenResp = await fetch('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: tokenBody.toString(),
      });

      if (!tokenResp.ok) {
        const errText = await tokenResp.text().catch(() => '');
        const isInvalidClient =
          tokenResp.status === 401 && errText.toLowerCase().includes('invalid_client');
        res.status(200).send(
          renderOAuthCallbackHtml({
            ok: false,
            error: isInvalidClient
              ? 'Discord rejected your Client ID or Client Secret (invalid_client). Paste the OAuth2 Client Secret (not the Bot Token) from Discord Developer Portal → OAuth2 → General into Settings > Secrets or Admin → QR & Verify.'
              : `Discord token exchange failed (${tokenResp.status})${
                  errText ? `: ${errText.slice(0, 120)}` : '.'
                }`,
          })
        );
        return;
      }

      const tokenJson = (await tokenResp.json()) as { access_token?: string };
      const accessToken = tokenJson.access_token || '';
      if (!accessToken) {
        res.status(200).send(
          renderOAuthCallbackHtml({
            ok: false,
            error: 'Discord did not return a valid access token.',
          })
        );
        return;
      }

      const userResp = await fetch('https://discord.com/api/v10/users/@me', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!userResp.ok) {
        res.status(200).send(
          renderOAuthCallbackHtml({
            ok: false,
            error: 'Could not read your Discord profile details.',
          })
        );
        return;
      }

      const discordJson = (await userResp.json()) as {
        id?: string;
        username?: string;
        global_name?: string | null;
        avatar?: string | null;
      };

      const discordId = String(discordJson.id || '').trim();
      const username = String(discordJson.username || '').trim();
      if (!discordId || !username) {
        res.status(200).send(
          renderOAuthCallbackHtml({
            ok: false,
            error: 'Discord profile response was incomplete.',
          })
        );
        return;
      }

      const avatarHash = discordJson.avatar ? String(discordJson.avatar) : '';
      const avatarUrl = avatarHash
        ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(discordId)}/${encodeURIComponent(
            avatarHash
          )}.png?size=256`
        : `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(discordId) % 5n)}.png`;

      const discordUser: DiscordOAuthUser = {
        id: discordId,
        username,
        globalName: String(discordJson.global_name || username),
        avatarUrl,
      };

      const sessionKey = resolveSessionSigningKey(process.env, getEffectivePluginSecret().secret);
      const { token: sessionToken } = signSessionToken(discordUser, OAUTH_SESSION_TTL_MS, {
        key: sessionKey,
      });

      res.cookie('oauth_session', sessionToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        path: '/',
        maxAge: OAUTH_SESSION_TTL_MS,
      });

      recordLoginUser({
        provider: 'discord_oauth',
        providerUserId: discordId,
        displayName: discordUser.globalName,
        username: discordUser.username,
        avatarUrl: discordUser.avatarUrl,
        role: 'player',
        lastPath: '/verify',
      });

      res.status(200).send(renderOAuthCallbackHtml({ ok: true }));
    } catch {
      res.status(200).send(
        renderOAuthCallbackHtml({
          ok: false,
          error: 'Network error while connecting to Discord. Please try again.',
        })
      );
    }
  };

  app.get('/auth/callback', handleOAuthCallback);
  app.get('/auth/callback/', handleOAuthCallback);

  // 3. Discord OAuth Auth Status
  app.get('/api/auth/status', async (req, res) => {
    await ensureVerifiedPlayersHydrated();
    const { missingEnv } = getDiscordOAuthCredentials(req);
    const session = getSessionFromRequest(req);
    const linkedProfile = session ? findProfileByDiscordId(session.user.id) : null;
    const settings = getVerificationSettings();
    const effectiveGuildId =
      settings.discordGuildId || (process.env.DISCORD_GUILD_ID || '').trim();
    const botToken = await resolveActiveBotToken().catch(() => '');
    res.json({
      connected: Boolean(session),
      configured: missingEnv.length === 0,
      guildLookupConfigured: Boolean(botToken && /^\d{15,24}$/.test(effectiveGuildId)),
      googleLoginEnabled: Boolean(deps.verifyGoogleIdToken),
      missingEnv,
      serverCommandHint: settings.serverCommandHint,
      nicknamePrefix: settings.discordNicknamePrefix,
      autoNicknameEnabled: settings.discordAutoNickname && Boolean(effectiveGuildId),
      codeTtlMinutes: settings.codeTtlMinutes,
      allowRelink: settings.allowRelink,
      customVerifiedMessage: settings.customVerifiedMessage,
      customUnverifiedPrompt: settings.customUnverifiedPrompt,
      user: session ? session.user : null,
      linkedProfile,
    });
  });

  // 4. Discord Logout
  app.post('/api/auth/logout', (req, res) => {
    if (!isAllowedMutationOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin request blocked.' });
      return;
    }
    const session = getSessionFromRequest(req);
    if (session) {
      if (session.jti) {
        const revoked = getRevokedSessionJtis();
        pruneExpiryMap(revoked, MAX_SESSION_ENTRIES);
        revoked.set(session.jti, session.expiresAt);
      } else {
        getSessionStore().delete(session.sessionId);
      }
    }
    res.clearCookie('oauth_session', {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/',
    });
    res.json({ ok: true });
  });

  // 4a. Record Verified Google Sign-In Login (requires valid Firebase ID Token)
  app.post('/api/auth/record-login', async (req, res) => {
    if (!isAllowedMutationOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin request blocked.' });
      return;
    }
    const authHeader = req.headers.authorization;
    const idToken =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken || !deps.verifyGoogleIdToken) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }
    const verified = await deps.verifyGoogleIdToken(idToken);
    if (!verified || !verified.uid) {
      res.status(401).json({ ok: false, error: 'Invalid or expired authentication token.' });
      return;
    }
    let role: LoginUserRole = 'player';
    if (deps.resolveGoogleUserRole) {
      role = await deps.resolveGoogleUserRole({
        uid: verified.uid,
        email: verified.email,
        idToken,
      });
    }
    const rawPath =
      typeof (req.body as { lastPath?: unknown } | undefined)?.lastPath === 'string'
        ? String((req.body as { lastPath?: unknown }).lastPath)
        : '/';

    const entry = recordLoginUser({
      provider: 'google',
      providerUserId: verified.uid,
      displayName: verified.displayName,
      username: verified.email ? verified.email.split('@')[0] : '',
      email: verified.email,
      avatarUrl: verified.photoUrl,
      role,
      lastPath: rawPath,
    });
    res.json({ ok: true, id: entry?.id || null });
  });

  // 4b. Lookup a Discord Member by Username or Numeric ID (MUST be inside our Discord Server)
  app.post('/api/verify/discord-member-lookup', async (req, res) => {
    if (!isAllowedMutationOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin request blocked.' });
      return;
    }
    const parsed = discordMemberLookupSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Enter a valid Discord username or ID.',
      });
      return;
    }

    const rawQuery = parsed.data.query.trim().replace(/^@+/, '');
    const settings = getVerificationSettings();
    const effectiveGuildId =
      settings.discordGuildId || (process.env.DISCORD_GUILD_ID || '').trim();
    if (!effectiveGuildId || !/^\d{15,24}$/.test(effectiveGuildId)) {
      res.status(503).json({
        ok: false,
        inGuild: false,
        error:
          'Discord Server ID is not configured yet. Ask an admin to set it in Admin → QR & Verify, or login with Google.',
      });
      return;
    }

    const botToken = await resolveActiveBotToken();
    if (!botToken) {
      res.status(503).json({
        ok: false,
        inGuild: false,
        error:
          'Discord Bot is not configured yet to check server membership. Please use Login with Discord or Login with Google.',
      });
      return;
    }

    interface RawGuildMember {
      nick?: string | null;
      joined_at?: string;
      roles?: string[];
      user?: {
        id?: string;
        username?: string;
        global_name?: string | null;
        avatar?: string | null;
        bot?: boolean;
      };
    }

    let matchedMember: RawGuildMember | null = null;
    try {
      const headers = { Authorization: `Bot ${botToken}` };
      if (/^\d{15,24}$/.test(rawQuery)) {
        const resp = await fetch(
          `https://discord.com/api/v10/guilds/${encodeURIComponent(
            effectiveGuildId
          )}/members/${encodeURIComponent(rawQuery)}`,
          { headers }
        );
        if (resp.ok) {
          matchedMember = (await resp.json()) as RawGuildMember;
        } else if (resp.status !== 404) {
          res.status(502).json({
            ok: false,
            inGuild: false,
            error: `Could not verify Discord server membership right now (HTTP ${resp.status}).`,
          });
          return;
        }
      } else {
        const resp = await fetch(
          `https://discord.com/api/v10/guilds/${encodeURIComponent(
            effectiveGuildId
          )}/members/search?query=${encodeURIComponent(rawQuery)}&limit=10`,
          { headers }
        );
        if (!resp.ok) {
          res.status(502).json({
            ok: false,
            inGuild: false,
            error:
              resp.status === 403
                ? 'Discord Bot needs permission to search members in the server. Ask an admin to check Server Members Intent or use Login with Discord / Google.'
                : `Could not search Discord server members right now (HTTP ${resp.status}).`,
          });
          return;
        }
        const candidates = (await resp.json()) as RawGuildMember[];
        if (Array.isArray(candidates)) {
          const needle = rawQuery.toLowerCase();
          matchedMember =
            candidates.find(
              (m) => !m.user?.bot && (m.user?.username || '').toLowerCase() === needle
            ) ||
            candidates.find(
              (m) =>
                !m.user?.bot &&
                ((m.user?.global_name || '').toLowerCase() === needle ||
                  (m.nick || '').toLowerCase() === needle)
            ) ||
            (candidates.length === 1 && !candidates[0]?.user?.bot ? candidates[0] : null);
        }
      }
    } catch {
      res.status(502).json({
        ok: false,
        inGuild: false,
        error: 'Network error reaching Discord to check server membership.',
      });
      return;
    }

    if (!matchedMember || !matchedMember.user?.id || matchedMember.user.bot) {
      res.status(404).json({
        ok: false,
        inGuild: false,
        error:
          "You're not found in our Discord server. Please join our Discord server first and re-enter your username or ID — or click Login with Google if you don't have Discord.",
      });
      return;
    }

    const u = matchedMember.user;
    const id = String(u.id);
    const username = String(u.username || 'player');
    const globalName = String(u.global_name || matchedMember.nick || username);
    const avatarHash = u.avatar ? String(u.avatar) : '';
    const avatarUrl = avatarHash
      ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(id)}/${encodeURIComponent(
          avatarHash
        )}.png?size=256`
      : 'https://cdn.discordapp.com/embed/avatars/0.png';
    const nick = matchedMember.nick ? String(matchedMember.nick) : undefined;
    const memberProofKey = resolveGuildMemberProofKey(
      undefined,
      process.env,
      getEffectivePluginSecret().secret
    );
    const { token: memberProofToken, expiresAtMs } = signGuildMemberProof(
      { id, username, globalName, avatarUrl, guildId: effectiveGuildId, nick },
      15 * 60 * 1000,
      { key: memberProofKey }
    );
    const existingProfile = findProfileByDiscordId(id);

    recordLoginUser({
      provider: 'discord_lookup',
      providerUserId: id,
      displayName: globalName,
      username,
      avatarUrl,
      role: 'player',
      lastPath: '/verify',
    });

    res.json({
      ok: true,
      inGuild: true,
      member: {
        id,
        username,
        globalName,
        avatarUrl,
        nick: nick || '',
        joinedAt: matchedMember.joined_at || null,
        roleCount: Array.isArray(matchedMember.roles) ? matchedMember.roles.length : 0,
      },
      memberProofToken,
      expiresAt: new Date(expiresAtMs).toISOString(),
      existingProfile,
    });
  });

  // 5. Player Completes Verification (via Discord OAuth, Discord Server Member Lookup, or Google ID)
  app.post('/api/verify/complete', async (req, res) => {
    if (!isAllowedMutationOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin request blocked.' });
      return;
    }

    const parsed = completeVerificationSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid verification payload.',
      });
      return;
    }

    const session = getSessionFromRequest(req);
    let resolvedUser: DiscordOAuthUser | null = session?.user ?? null;
    let authMethod: 'discord_oauth' | 'discord_lookup' | 'google' = 'discord_oauth';
    let discordServerVerified = false;
    let googleUid: string | undefined;

    if (!resolvedUser && parsed.data.memberProofToken) {
      const settings = getVerificationSettings();
      const effectiveGuildId =
        settings.discordGuildId || (process.env.DISCORD_GUILD_ID || '').trim();
      const memberProofKey = resolveGuildMemberProofKey(
        undefined,
        process.env,
        getEffectivePluginSecret().secret
      );
      const proof = verifyGuildMemberProof(parsed.data.memberProofToken, {
        key: memberProofKey,
        expectedGuildId: effectiveGuildId || undefined,
      });
      if (!proof.ok) {
        res.status(401).json({
          ok: false,
          error:
            proof.reason === 'expired'
              ? 'Your Discord member verification expired. Please check your username or ID again.'
              : 'Invalid Discord server membership proof. Please re-enter your username or ID.',
        });
        return;
      }
      resolvedUser = {
        id: proof.member.id,
        username: proof.member.username,
        globalName: proof.member.globalName,
        avatarUrl: proof.member.avatarUrl,
      };
      authMethod = 'discord_lookup';
      discordServerVerified = true;
    }

    if (!resolvedUser && parsed.data.googleIdToken) {
      if (!deps.verifyGoogleIdToken) {
        res.status(503).json({
          ok: false,
          error: 'Google login verification is not available on this server.',
        });
        return;
      }
      const googleUser = await deps.verifyGoogleIdToken(parsed.data.googleIdToken);
      if (!googleUser) {
        res.status(401).json({
          ok: false,
          error: 'Google sign-in expired or invalid. Please sign in with Google again.',
        });
        return;
      }
      const emailPrefix = (googleUser.email.split('@')[0] || 'player')
        .replace(/[^a-zA-Z0-9._-]/g, '')
        .slice(0, 28);
      const maskedHandle = emailPrefix.length > 3 ? `${emailPrefix.slice(0, 3)}***` : emailPrefix || 'google_user';
      resolvedUser = {
        id: `google:${googleUser.uid}`,
        username: maskedHandle,
        globalName: googleUser.displayName || 'Google Verified Player',
        avatarUrl: googleUser.photoUrl || 'https://cdn.discordapp.com/embed/avatars/1.png',
      };
      authMethod = 'google';
      discordServerVerified = false;
      googleUid = googleUser.uid;
      recordLoginUser({
        provider: 'google',
        providerUserId: googleUser.uid,
        displayName: googleUser.displayName,
        username: googleUser.email ? googleUser.email.split('@')[0] : '',
        email: googleUser.email,
        avatarUrl: googleUser.photoUrl,
        role: 'player',
        lastPath: '/verify',
      });
    }

    if (!resolvedUser) {
      res.status(401).json({
        ok: false,
        error:
          'Connect with Discord, verify your Discord username/ID (in our server), or sign in with Google before entering the in-game code.',
      });
      return;
    }

    let submittedCode = parsed.data.code.trim();
    let submittedToken = (parsed.data.verifyToken || '').trim();
    if (submittedCode.includes('?') || /(?:^|[?&])code=/i.test(submittedCode)) {
      try {
        const parsedUrl = new URL(
          submittedCode.startsWith('http')
            ? submittedCode
            : `https://example.invalid/${submittedCode.replace(/^\/+/, '')}`
        );
        const qCode = parsedUrl.searchParams.get('code');
        const qToken = parsedUrl.searchParams.get('t');
        if (qCode) submittedCode = qCode.trim();
        if (!submittedToken && qToken) submittedToken = qToken.trim();
      } catch {
        // fall through with raw string
      }
    }

    let result = redeemVerificationCodeForDiscordUser({
      code: submittedCode,
      discordUser: resolvedUser,
      authMethod,
      discordServerVerified,
      googleUid,
      bio: parsed.data.bio,
      favoriteMode: parsed.data.favoriteMode,
      clan: parsed.data.clan,
      playstyleTag: parsed.data.playstyleTag,
    });

    // Cross-instance / restart-safe fallback using the signed direct-link token from Minecraft
    if (!result.ok && submittedToken) {
      const consumed = getConsumedVerifyTokens();
      pruneExpiryMap(consumed, MAX_STATE_ENTRIES);
      const verifyKey = resolveVerifyCodeSigningKey(
        process.env,
        getEffectivePluginSecret().secret
      );
      const tokenCheck = verifyVerificationCodeToken(submittedToken, submittedCode, {
        key: verifyKey,
        consumedIds: consumed,
      });
      if (tokenCheck.ok) {
        consumed.set(tokenCheck.tokenId, tokenCheck.expiresAtMs);
        const profile = upsertVerifiedProfileFromPending({
          minecraftName: tokenCheck.minecraftName,
          minecraftUuid: tokenCheck.minecraftUuid,
          edition: tokenCheck.edition,
          discordUser: resolvedUser,
          authMethod,
          discordServerVerified,
          googleUid,
          bio: parsed.data.bio,
          favoriteMode: parsed.data.favoriteMode,
          clan: parsed.data.clan,
          playstyleTag: parsed.data.playstyleTag,
        });
        result = { ok: true, profile };
      } else if (tokenCheck.reason === 'expired') {
        result = {
          ok: false,
          error: 'This verification code has expired. Run /verify inside Minecraft to get a new code.',
        };
      } else if (tokenCheck.reason === 'consumed') {
        result = {
          ok: false,
          error: 'This verification link was already used. Run /verify inside Minecraft if you need to re-link.',
        };
      } else if (tokenCheck.reason === 'mismatch') {
        result = {
          ok: false,
          error: 'The entered code does not match this verification link. Check your in-game code and try again.',
        };
      }
    }

    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }

    let syncOutcome: {
      targetNickname: string;
      status: 'synced' | 'skipped' | 'failed';
      note: string;
      roleAssigned: boolean;
    };
    let syncedProfile = result.profile;

    if (authMethod === 'google') {
      syncOutcome = {
        targetNickname: '',
        status: 'skipped',
        note: 'Verified with Google ID (no Discord account).',
        roleAssigned: false,
      };
    } else {
      syncOutcome = await syncDiscordMemberNicknameAndRole({
        discordId: result.profile.discordId,
        minecraftName: result.profile.minecraftName,
      });
      syncedProfile =
        updateProfileDiscordSync(result.profile.discordId, {
          discordSyncedNickname:
            syncOutcome.status === 'synced' ? syncOutcome.targetNickname : undefined,
          discordNicknameSyncStatus: syncOutcome.status,
          discordNicknameSyncNote: syncOutcome.note,
        }) || result.profile;
    }

    const settings = getVerificationSettings();
    const appUrl = getConfiguredAppUrl(req);
    if ((settings.verifiedWebhookEnabled || Boolean(settings.verifiedNotifyChannelId)) && deps.onPlayerVerifiedWebhook) {
      const baseOrigin = appUrl || `https://${req.get('host') || 'tamilulagam.in'}`;
      void deps.onPlayerVerifiedWebhook({
        minecraftName: syncedProfile.minecraftName,
        edition: syncedProfile.edition,
        discordUsername:
          authMethod === 'google'
            ? `${syncedProfile.discordUsername} (Google)`
            : syncedProfile.discordUsername,
        discordGlobalName: syncedProfile.discordGlobalName,
        discordId: syncedProfile.discordId,
        discordSyncedNickname:
          syncOutcome.status === 'synced' ? syncOutcome.targetNickname : undefined,
        profileUrl: `${baseOrigin}/verify?player=${encodeURIComponent(syncedProfile.minecraftName)}`,
        authMethod,
        channelId: settings.verifiedNotifyChannelId || '',
        notifyMode: settings.verifiedNotifyMode || 'embed_and_text',
        notifyTextTemplate:
          settings.verifiedNotifyTextTemplate ??
          'Welcome {MENTION}! **{PLAYER}** has verified their Minecraft account.',
        notifyEmbedTitle: settings.verifiedNotifyEmbedTitle || '✅ Player Verified — {PLAYER}',
        notifyEmbedColor: settings.verifiedNotifyEmbedColor || '#047857',
        webhookEnabled: settings.verifiedWebhookEnabled,
      }).catch((err) => {
        console.warn(
          '[verification] Verified player Discord notification rejected:',
          err instanceof Error ? err.message : 'unknown error'
        );
      });
    }

    res.json({
      ok: true,
      profile: syncedProfile,
      discordNicknameSync: syncOutcome,
    });
  });

  // 6. Connected Player Updates Optional Website Profile Details (Discord OAuth or Google ID)
  app.patch('/api/verify/profile', async (req, res) => {
    if (!isAllowedMutationOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin request blocked.' });
      return;
    }
    const session = getSessionFromRequest(req);
    let targetAccountId = session?.user.id || '';

    if (!targetAccountId) {
      const authHeader = req.headers.authorization || '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (bearer && deps.verifyGoogleIdToken) {
        const googleUser = await deps.verifyGoogleIdToken(bearer);
        if (googleUser) {
          targetAccountId = `google:${googleUser.uid}`;
        }
      }
    }

    if (!targetAccountId) {
      res.status(401).json({ ok: false, error: 'Sign in with Discord or Google to edit your profile.' });
      return;
    }
    const parsed = updateProfileSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid profile fields.',
      });
      return;
    }

    const updated = updatePlayerProfileByDiscordId(targetAccountId, parsed.data);
    if (!updated) {
      res.status(404).json({
        ok: false,
        error: 'No verified Minecraft profile found for your account yet.',
      });
      return;
    }
    res.json({ ok: true, profile: updated });
  });

  // 7. Public Verified Profiles Directory & Individual Lookup
  app.get('/api/profiles', async (req, res) => {
    await ensureVerifiedPlayersHydrated();
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const limitParam = Number(req.query.limit || 60);
    const profiles = listPublicProfiles(q, Number.isFinite(limitParam) ? limitParam : 60);
    res.json({
      ok: true,
      count: profiles.length,
      profiles,
    });
  });

  app.get('/api/profiles/:identifier', async (req, res) => {
    await ensureVerifiedPlayersHydrated();
    const profile = findProfileByIdentifier(req.params.identifier || '');
    if (!profile) {
      res.status(404).json({ ok: false, error: 'Verified player profile not found.' });
      return;
    }
    res.json({ ok: true, profile });
  });

  // 7b. Public Live Synced Minecraft Leaderboard Endpoint
  app.get('/api/leaderboard', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const lb = getSyncedLeaderboard();
    res.json({
      ok: true,
      count: lb.entries.length,
      uniquePlayers: lb.uniquePlayers,
      categoryCounts: lb.categoryCounts,
      entries: lb.entries,
      seasonLabel: lb.seasonLabel,
      serverName: lb.serverName,
      syncedAt: lb.syncedAt,
    });
  });

  // 8. Minecraft Server Interaction APIs (Server -> Website)
  app.get('/api/minecraft/config', (req, res) => {
    if (!verifyMinecraftServerSecret(req)) {
      res.status(401).json({ ok: false, error: 'Invalid Minecraft server plugin secret.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    const settings = getVerificationSettings();
    const appUrl = getConfiguredAppUrl(req);
    const verifyUrl = appUrl ? `${appUrl}/verify` : `https://${req.get('host') || 'tamilulagam.in'}/verify`;
    res.json({
      ok: true,
      showTitleOnJoin: settings.showTitleOnJoin,
      codeTtlMinutes: settings.codeTtlMinutes,
      verifiedWebhookEnabled: settings.verifiedWebhookEnabled,
      serverCommandHint: settings.serverCommandHint,
      discordAutoNickname: settings.discordAutoNickname,
      discordNicknamePrefix: settings.discordNicknamePrefix,
      discordGuildId: settings.discordGuildId || (process.env.DISCORD_GUILD_ID || '').trim(),
      discordVerifiedRoleId: settings.discordVerifiedRoleId,
      titleGradientStart: settings.titleGradientStart,
      titleGradientEnd: settings.titleGradientEnd,
      titleHeadline: settings.titleHeadline,
      titleSubtitleTemplate: settings.titleSubtitleTemplate,
      bedrockPrefix: settings.bedrockPrefix,
      joinDelaySeconds: settings.joinDelaySeconds,
      pollIntervalSeconds: settings.pollIntervalSeconds,
      respectRemoteConfig: settings.respectRemoteConfig,
      enableSounds: settings.enableSounds,
      allowRelink: settings.allowRelink,
      requireVerifyForChat: settings.requireVerifyForChat,
      blockCommandsWhileUnverified: settings.blockCommandsWhileUnverified,
      allowedCommandsWhileUnverified: settings.allowedCommandsWhileUnverified,
      verifiedRewardCommands: settings.verifiedRewardCommands,
      titleMethod: settings.titleMethod,
      customVerifiedMessage: settings.customVerifiedMessage,
      customUnverifiedPrompt: settings.customUnverifiedPrompt,
      leaderboardSyncEnabled: settings.leaderboardSyncEnabled !== false,
      leaderboardSyncIntervalSeconds: settings.leaderboardSyncIntervalSeconds ?? 120,
      leaderboardMaxPlayers: settings.leaderboardMaxPlayers ?? 0,
      leaderboardBalancePlaceholder: settings.leaderboardBalancePlaceholder || '',
      leaderboardBuildsPlaceholder: settings.leaderboardBuildsPlaceholder || '',
      leaderboardEventsPlaceholder: settings.leaderboardEventsPlaceholder || '',
      leaderboardClanPlaceholder: settings.leaderboardClanPlaceholder || '',
      pluginVersion: PLUGIN_VERSION,
      verifyUrl,
    });
  });

  app.post('/api/minecraft/code', async (req, res) => {
    if (!verifyMinecraftServerSecret(req)) {
      res.status(401).json({ ok: false, error: 'Invalid Minecraft server plugin secret.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    await ensureVerifiedPlayersHydratedFast();
    const parsed = minecraftCodeRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid player payload.',
      });
      return;
    }

    const settings = getVerificationSettings();
    const appUrl = getConfiguredAppUrl(req);
    const verifyUrl = appUrl ? `${appUrl}/verify` : `https://${req.get('host') || 'tamilulagam.in'}/verify`;
    const existingProfile =
      findProfileByIdentifier(parsed.data.minecraftName) ||
      (parsed.data.minecraftUuid ? findProfileByIdentifier(parsed.data.minecraftUuid) : null);

    if (existingProfile && !parsed.data.forceNew) {
      res.json({
        ok: true,
        alreadyVerified: true,
        code: null,
        minecraftName: existingProfile.minecraftName,
        edition: existingProfile.edition,
        verifyUrl,
        directVerifyUrl: `${verifyUrl}?player=${encodeURIComponent(existingProfile.minecraftName)}`,
        showTitleOnJoin: settings.showTitleOnJoin,
        codeTtlMinutes: settings.codeTtlMinutes,
        profile: existingProfile,
      });
      return;
    }

    const pending = issueMinecraftVerificationCode({
      ...parsed.data,
      reuseExisting: !parsed.data.forceNew,
    });
    const expiresAtMs = Date.parse(pending.expiresAt);
    const expiresInSeconds = Math.max(1, Math.round((expiresAtMs - Date.now()) / 1000));
    const verifyKey = resolveVerifyCodeSigningKey(process.env, getEffectivePluginSecret().secret);
    const { token: verifyToken } = signVerificationCodeToken(
      {
        code: pending.code,
        minecraftName: pending.minecraftName,
        minecraftUuid: pending.minecraftUuid,
        edition: pending.edition,
        expiresAtMs,
      },
      { key: verifyKey }
    );
    const directVerifyUrl = `${verifyUrl}?code=${encodeURIComponent(pending.code)}&t=${encodeURIComponent(verifyToken)}`;

    const titleGradient = buildMinecraftTitleGradient({
      code: pending.code,
      verifyUrl,
      startColor: settings.titleGradientStart,
      endColor: settings.titleGradientEnd,
      headline: settings.titleHeadline,
      subtitleTemplate: settings.titleSubtitleTemplate,
    });

    res.json({
      ok: true,
      alreadyVerified: false,
      code: pending.code,
      verifyToken,
      minecraftName: pending.minecraftName,
      edition: pending.edition,
      codeTtlMinutes: settings.codeTtlMinutes,
      expiresAt: pending.expiresAt,
      expiresInSeconds,
      verifyUrl,
      directVerifyUrl,
      showTitleOnJoin: settings.showTitleOnJoin,
      titleGradient,
    });
  });

  app.get('/api/minecraft/status', async (req, res) => {
    if (!verifyMinecraftServerSecret(req)) {
      res.status(401).json({ ok: false, error: 'Invalid Minecraft server plugin secret.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    await ensureVerifiedPlayersHydratedFast();
    const player =
      typeof req.query.player === 'string'
        ? req.query.player.trim()
        : typeof req.query.uuid === 'string'
        ? req.query.uuid.trim()
        : typeof req.query.discordId === 'string'
        ? req.query.discordId.trim()
        : '';

    if (!player) {
      res.status(400).json({ ok: false, error: 'Provide ?player=<ign> or ?uuid=<uuid>.' });
      return;
    }

    const profile = findProfileByIdentifier(player);
    if (!profile && typeof req.query.player === 'string' && req.query.player.trim()) {
      recordUnregisteredPlayerSeen({
        minecraftName: req.query.player.trim(),
        minecraftUuid: typeof req.query.uuid === 'string' ? req.query.uuid.trim() : undefined,
      });
    }
    res.json({
      ok: true,
      verified: Boolean(profile),
      profile: profile || null,
    });
  });

  app.post('/api/minecraft/poll', async (req, res) => {
    if (!verifyMinecraftServerSecret(req)) {
      res.status(401).json({ ok: false, error: 'Invalid Minecraft server plugin secret.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    await ensureVerifiedPlayersHydratedFast();
    const parsed = minecraftPollSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid poll payload.',
      });
      return;
    }
    const result = batchPollVerificationStatus(parsed.data.players);
    const settings = getVerificationSettings();
    res.json({
      ok: true,
      serverTime: result.serverTime,
      pollIntervalSeconds: settings.pollIntervalSeconds,
      pendingCount: result.pendingCount,
      verified: result.verified,
      revoked: result.revoked,
    });
  });

  app.get('/api/minecraft/profiles', async (req, res) => {
    if (!verifyMinecraftServerSecret(req)) {
      res.status(401).json({ ok: false, error: 'Invalid Minecraft server plugin secret.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    await ensureVerifiedPlayersHydratedFast();
    const profiles = listPublicProfiles('', 200);
    res.json({
      ok: true,
      count: profiles.length,
      profiles,
    });
  });

  app.post('/api/minecraft/resync', async (req, res) => {
    if (!verifyMinecraftServerSecret(req)) {
      res.status(401).json({ ok: false, error: 'Invalid Minecraft server plugin secret.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    await ensureVerifiedPlayersHydratedFast();
    const parsed = minecraftResyncSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid server resync payload.',
      });
      return;
    }

    const syncResult = syncVerifiedRosterWithMinecraftServer(parsed.data.players);
    const settings = getVerificationSettings();
    const appUrl = getConfiguredAppUrl(req);
    const verifyUrl = appUrl ? `${appUrl}/verify` : `https://${req.get('host') || 'tamilulagam.in'}/verify`;

    res.json({
      ok: true,
      syncedAt: syncResult.syncedAt,
      count: syncResult.profiles.length,
      profiles: syncResult.profiles,
      verifiedNames: syncResult.verifiedNames,
      verifiedUuids: syncResult.verifiedUuids,
      revokedNames: syncResult.revokedNames,
      updatedUuids: syncResult.updatedUuids,
      recordedUnverified: syncResult.recordedUnverified,
      settings: {
        ...formatSettingsResponse(settings),
        pluginVersion: PLUGIN_VERSION,
        verifyUrl,
      },
    });
  });

  app.get('/api/minecraft/leaderboard', (req, res) => {
    if (!verifyMinecraftServerSecret(req)) {
      res.status(401).json({ ok: false, error: 'Invalid Minecraft server plugin secret.' });
      return;
    }
    const lb = getSyncedLeaderboard();
    res.json({
      ok: true,
      count: lb.entries.length,
      uniquePlayers: lb.uniquePlayers,
      categoryCounts: lb.categoryCounts,
      entries: lb.entries,
      seasonLabel: lb.seasonLabel,
      serverName: lb.serverName,
      syncedAt: lb.syncedAt,
    });
  });

  app.post('/api/minecraft/leaderboard', (req, res) => {
    if (!verifyMinecraftServerSecret(req)) {
      res.status(401).json({ ok: false, error: 'Invalid Minecraft server plugin secret.' });
      return;
    }
    const normalized = normalizeMinecraftLeaderboardPayload(req.body ?? {});
    if (!normalized.ok) {
      res.status(400).json({ ok: false, error: normalized.error });
      return;
    }
    const saved = upsertSyncedLeaderboard(normalized.data);
    res.json({
      ok: true,
      count: saved.entries.length,
      uniquePlayers: saved.uniquePlayers,
      categoryCounts: saved.categoryCounts,
      updatedCount: saved.updatedCount,
      categories: saved.categoriesUpdated,
      seasonLabel: saved.seasonLabel,
      serverName: saved.serverName,
      syncedAt: saved.syncedAt,
    });
  });

  app.delete('/api/admin/leaderboard', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const result = clearSyncedLeaderboard();
    res.json({
      ok: true,
      clearedCount: result.clearedCount,
    });
  });

  // 9. Admin Verification, Bot Guilds, Prefix & Minecraft Sync Management
  app.get('/api/admin/verification/summary', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    if (deps.hydrateAdminConfig && authResult.caller.idToken) {
      await deps.hydrateAdminConfig(authResult.caller.idToken);
    }
    await ensureVerifiedPlayersHydrated(authResult.caller.idToken);

    const { missingEnv, appUrl, clientId, clientSecret, clientIdSource, clientSecretSource } =
      getDiscordOAuthCredentials(req);
    const { secret, fromEnv } = getEffectivePluginSecret();
    const settings = getVerificationSettings();
    const botToken = await resolveActiveBotToken(authResult.caller.idToken);
    const pendingCodes = listPendingCodes();
    const profiles = listPublicProfiles('', 200);
    const unregisteredUsers = listUnregisteredPlayers();
    const lb = getSyncedLeaderboard();
    const syncMeta = getVerificationSyncMeta();
    const verifyUrl = appUrl ? `${appUrl}/verify` : `https://${req.get('host') || 'tamilulagam.in'}/verify`;

    res.json({
      ok: true,
      oauthConfigured: missingEnv.length === 0,
      discordClientId: clientId,
      discordClientSecretConfigured: Boolean(clientSecret),
      discordClientIdSource: clientIdSource,
      discordClientSecretSource: clientSecretSource,
      botTokenConfigured: Boolean(botToken),
      missingEnv,
      pluginSecret: secret,
      pluginSecretConfigured: Boolean(secret),
      secretFromEnv: fromEnv,
      verifyUrl,
      settings: formatSettingsResponse(settings),
      pendingCodes,
      profiles,
      unregisteredUsers,
      registeredCount: profiles.length,
      unregisteredCount: unregisteredUsers.length,
      pendingCodeCount: pendingCodes.length,
      leaderboardSyncedAt: lb.syncedAt,
      leaderboardSyncedCount: lb.entries.length,
      leaderboardUniquePlayers: lb.uniquePlayers,
      leaderboardCategoryCounts: lb.categoryCounts,
      leaderboardServerName: lb.serverName,
      lastCloudSavedAt: syncMeta.lastCloudSavedAt,
      lastServerResyncAt: syncMeta.lastServerResyncAt,
      lastVerifiedNotifyStatus: deps.getLastVerifiedNotifyStatus?.() ?? null,
    });
  });

  app.post('/api/admin/verification/save-cloud', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    await ensureVerifiedPlayersHydrated(authResult.caller.idToken);

    const incomingProfiles = Array.isArray(req.body?.profiles)
      ? (req.body.profiles as Array<Partial<PlayerProfile>>)
      : [];
    if (incomingProfiles.length > 0) {
      mergeVerifiedProfilesFromRemote(incomingProfiles);
    }

    const allProfiles = getAllVerifiedProfiles();
    let savedCount = allProfiles.length;
    let firestoreSaved = false;
    let cloudError = '';

    if (deps.saveVerifiedPlayersToCloud && authResult.caller.idToken) {
      const saveRes = await deps.saveVerifiedPlayersToCloud(
        authResult.caller.idToken,
        authResult.caller.uid,
        allProfiles
      );
      if (saveRes.ok) {
        firestoreSaved = true;
        savedCount = saveRes.savedCount;
      } else {
        cloudError = saveRes.error;
      }
    }

    const nowIso = new Date().toISOString();
    const meta = markVerificationSyncMeta({ lastCloudSavedAt: nowIso });

    res.json({
      ok: true,
      firestoreSaved,
      savedCount,
      totalProfiles: allProfiles.length,
      profiles: allProfiles,
      lastCloudSavedAt: meta.lastCloudSavedAt,
      lastServerResyncAt: meta.lastServerResyncAt,
      ...(cloudError ? { cloudError } : {}),
    });
  });

  app.post('/api/admin/verification/resync-server', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const parsed = adminResyncServerSchema.safeParse(req.body ?? {});
    const syncDiscord = parsed.success ? parsed.data.syncDiscord : true;
    const forcePullCloud = parsed.success ? parsed.data.forcePullCloud : true;

    let pulled = { ok: false, added: 0, updated: 0, total: getAllVerifiedProfiles().length };
    if (deps.hydrateVerifiedPlayers) {
      pulled = await deps.hydrateVerifiedPlayers(authResult.caller.idToken, forcePullCloud);
    }

    const currentProfiles = getAllVerifiedProfiles();
    let discordSyncedCount = 0;
    let discordFailedCount = 0;
    let discordSkippedCount = 0;

    if (syncDiscord) {
      for (const profile of currentProfiles) {
        if (profile.authMethod === 'google' || profile.discordId.startsWith('google:')) {
          discordSkippedCount += 1;
          continue;
        }
        const outcome = await syncDiscordMemberNicknameAndRole({
          discordId: profile.discordId,
          minecraftName: profile.minecraftName,
          adminIdToken: authResult.caller.idToken,
        });
        updateProfileDiscordSync(profile.discordId, {
          discordSyncedNickname:
            outcome.status === 'synced' ? outcome.targetNickname : profile.discordSyncedNickname,
          discordNicknameSyncStatus: outcome.status,
          discordNicknameSyncNote: outcome.note,
        });
        if (outcome.status === 'synced') discordSyncedCount += 1;
        else if (outcome.status === 'failed') discordFailedCount += 1;
        else discordSkippedCount += 1;
      }
    }

    const allProfiles = getAllVerifiedProfiles();
    let savedToCloudCount = 0;
    let firestoreSaved = false;
    if (deps.saveVerifiedPlayersToCloud && authResult.caller.idToken) {
      const saveRes = await deps.saveVerifiedPlayersToCloud(
        authResult.caller.idToken,
        authResult.caller.uid,
        allProfiles
      );
      if (saveRes.ok) {
        firestoreSaved = true;
        savedToCloudCount = saveRes.savedCount;
      }
    }

    const nowIso = new Date().toISOString();
    const meta = markVerificationSyncMeta({
      lastCloudSavedAt: firestoreSaved ? nowIso : undefined,
      lastServerResyncAt: nowIso,
    });
    const unregisteredUsers = listUnregisteredPlayers();

    res.json({
      ok: true,
      pulledFromCloud: {
        ok: pulled.ok,
        added: pulled.added,
        updated: pulled.updated,
      },
      firestoreSaved,
      savedToCloudCount,
      totalProfiles: allProfiles.length,
      discordSyncedCount,
      discordFailedCount,
      discordSkippedCount,
      profiles: allProfiles,
      unregisteredUsers,
      lastCloudSavedAt: meta.lastCloudSavedAt,
      lastServerResyncAt: meta.lastServerResyncAt,
    });
  });

  app.delete('/api/admin/verification/unregistered/:id', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const removed = deleteUnregisteredPlayerById(req.params.id || '');
    if (!removed) {
      res.status(404).json({ ok: false, error: 'Unregistered player entry not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/admin/verification/discord-guilds', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const botToken = await resolveActiveBotToken(authResult.caller.idToken);
    if (!botToken) {
      res.status(400).json({
        ok: false,
        error: 'No Discord Bot Token found. Save your Bot Token in Admin → Discord Bot first.',
      });
      return;
    }

    try {
      const guildsResp = await fetch('https://discord.com/api/v10/users/@me/guilds?limit=25', {
        headers: { Authorization: `Bot ${botToken}` },
      });
      if (!guildsResp.ok) {
        res.status(502).json({
          ok: false,
          error: `Discord API returned HTTP ${guildsResp.status} reading bot servers.`,
        });
        return;
      }
      const rawGuilds = (await guildsResp.json()) as Array<{ id?: string; name?: string }>;
      const guilds = Array.isArray(rawGuilds)
        ? rawGuilds.map((g) => ({
            id: String(g.id || ''),
            name: String(g.name || 'Discord Server'),
          }))
        : [];

      res.json({ ok: true, guilds });
    } catch {
      res.status(502).json({ ok: false, error: 'Could not reach Discord API.' });
    }
  });

  app.get('/api/admin/verification/discord-roles', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const guildId = typeof req.query.guildId === 'string' ? req.query.guildId.trim() : '';
    if (!/^\d{15,24}$/.test(guildId)) {
      res.status(400).json({ ok: false, error: 'Enter a valid 15–24 digit Discord Server ID.' });
      return;
    }

    const botToken = await resolveActiveBotToken(authResult.caller.idToken);
    if (!botToken) {
      res.status(400).json({ ok: false, error: 'Discord Bot Token is required to list roles.' });
      return;
    }

    try {
      const rolesResp = await fetch(
        `https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/roles`,
        { headers: { Authorization: `Bot ${botToken}` } }
      );
      if (!rolesResp.ok) {
        res.status(502).json({
          ok: false,
          error: `Could not fetch roles (HTTP ${rolesResp.status}). Verify the Bot is inside that Discord server.`,
        });
        return;
      }
      const rawRoles = (await rolesResp.json()) as Array<{
        id?: string;
        name?: string;
        managed?: boolean;
      }>;
      const roles = Array.isArray(rawRoles)
        ? rawRoles
            .filter((r) => r.name !== '@everyone' && !r.managed)
            .map((r) => ({ id: String(r.id || ''), name: String(r.name || 'Role') }))
        : [];
      res.json({ ok: true, roles });
    } catch {
      res.status(502).json({ ok: false, error: 'Could not reach Discord API for roles.' });
    }
  });

  app.get('/api/admin/verification/discord-channels', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const guildId = typeof req.query.guildId === 'string' ? req.query.guildId.trim() : '';
    if (!/^\d{15,24}$/.test(guildId)) {
      res.status(400).json({ ok: false, error: 'Enter a valid 15–24 digit Discord Server ID.' });
      return;
    }

    const botToken = await resolveActiveBotToken(authResult.caller.idToken);
    if (!botToken) {
      res.status(400).json({ ok: false, error: 'Discord Bot Token is required to list channels.' });
      return;
    }

    try {
      const channelsResp = await fetch(
        `https://discord.com/api/v10/guilds/${encodeURIComponent(guildId)}/channels`,
        { headers: { Authorization: `Bot ${botToken}` } }
      );
      if (!channelsResp.ok) {
        res.status(502).json({
          ok: false,
          error: `Could not fetch channels (HTTP ${channelsResp.status}). Verify the Bot is inside that Discord server.`,
        });
        return;
      }
      const rawChannels = (await channelsResp.json()) as Array<{
        id?: string;
        name?: string;
        type?: number;
        position?: number;
      }>;
      const channels = Array.isArray(rawChannels)
        ? rawChannels
            .filter((c) => c && (c.type === 0 || c.type === 5) && typeof c.id === 'string')
            .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
            .map((c) => ({
              id: String(c.id || ''),
              name: String(c.name || 'channel'),
              type: c.type === 5 ? ('announcement' as const) : ('text' as const),
            }))
        : [];
      res.json({ ok: true, channels });
    } catch {
      res.status(502).json({ ok: false, error: 'Could not reach Discord API for channels.' });
    }
  });

  app.post('/api/admin/verification/config', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const parsed = adminUpdateVerificationConfigSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid verification config.',
      });
      return;
    }

    const { discordClientId, discordClientSecret, pluginSecret, ...storePatch } = parsed.data;
    const updated = updateVerificationSettings({
      ...storePatch,
      ...(pluginSecret !== undefined ? { pluginSecret } : {}),
    });
    let persistedIntegrations = true;
    if (
      deps.saveAdminIntegrationsConfig &&
      authResult.caller.idToken &&
      (discordClientId !== undefined ||
        discordClientSecret !== undefined ||
        parsed.data.discordGuildId !== undefined ||
        pluginSecret !== undefined)
    ) {
      const saveResult = await deps.saveAdminIntegrationsConfig(
        authResult.caller.idToken,
        authResult.caller.uid,
        {
          ...(discordClientId ? { discordClientId } : {}),
          ...(discordClientSecret ? { discordClientSecret } : {}),
          ...(parsed.data.discordGuildId !== undefined
            ? { discordGuildId: parsed.data.discordGuildId }
            : {}),
          ...(pluginSecret !== undefined ? { minecraftPluginSecret: pluginSecret } : {}),
        }
      );
      if (!saveResult.ok) {
        persistedIntegrations = false;
        res.status(502).json({
          ok: false,
          persisted: false,
          error: `Could not persist integration settings to Firestore: ${saveResult.error}`,
        });
        return;
      }
    }
    const { secret, fromEnv } = getEffectivePluginSecret();
    const oauthState = getDiscordOAuthCredentials(req);
    res.json({
      ok: true,
      persisted: persistedIntegrations,
      oauthConfigured: oauthState.missingEnv.length === 0,
      discordClientId: oauthState.clientId,
      discordClientSecretConfigured: Boolean(oauthState.clientSecret),
      discordClientIdSource: oauthState.clientIdSource,
      discordClientSecretSource: oauthState.clientSecretSource,
      pluginSecret: secret,
      pluginSecretConfigured: Boolean(secret),
      secretFromEnv: fromEnv,
      settings: formatSettingsResponse(updated),
    });
  });

  app.get('/api/admin/verification/download-bundle', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    if (deps.hydrateAdminConfig && authResult.caller.idToken) {
      await deps.hydrateAdminConfig(authResult.caller.idToken);
    }

    const includeSecretParam = String(req.query.includeSecret ?? 'true').toLowerCase();
    const includeSecret = includeSecretParam !== 'false' && includeSecretParam !== '0';
    const settings = getVerificationSettings();
    const cfg = buildBundleConfigFromSettings(settings, req);
    const zipBytes = buildPluginBundleZipBytes(cfg, { includeSecret });

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="TamilUlagamVerify-v${PLUGIN_VERSION}-bundle.zip"`
    );
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.from(zipBytes));
  });

  app.get('/api/admin/verification/download/:artifact', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const artifactRaw = String(req.params.artifact || '').trim() as PluginArtifactId;
    if (!ALLOWED_ARTIFACT_IDS.has(artifactRaw)) {
      res.status(400).json({ ok: false, error: 'Unknown plugin artifact requested.' });
      return;
    }

    if (deps.hydrateAdminConfig && authResult.caller.idToken) {
      await deps.hydrateAdminConfig(authResult.caller.idToken);
    }

    const includeSecretParam = String(req.query.includeSecret ?? 'true').toLowerCase();
    const includeSecret = includeSecretParam !== 'false' && includeSecretParam !== '0';
    const settings = getVerificationSettings();
    const cfg = buildBundleConfigFromSettings(settings, req);
    const file = getSingleArtifact(cfg, artifactRaw, { includeSecret });

    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.content);
  });

  app.post('/api/admin/verification/resync-nickname/:id', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const profile = findProfileByIdentifier(req.params.id || '');
    if (!profile) {
      res.status(404).json({ ok: false, error: 'Verified player profile not found.' });
      return;
    }

    const syncOutcome = await syncDiscordMemberNicknameAndRole({
      discordId: profile.discordId,
      minecraftName: profile.minecraftName,
      adminIdToken: authResult.caller.idToken,
    });

    const updatedProfile = updateProfileDiscordSync(profile.discordId, {
      discordSyncedNickname:
        syncOutcome.status === 'synced' ? syncOutcome.targetNickname : profile.discordSyncedNickname,
      discordNicknameSyncStatus: syncOutcome.status,
      discordNicknameSyncNote: syncOutcome.note,
    });

    if (updatedProfile && deps.saveVerifiedPlayersToCloud && authResult.caller.idToken) {
      void deps.saveVerifiedPlayersToCloud(
        authResult.caller.idToken,
        authResult.caller.uid,
        [updatedProfile]
      );
    }

    res.json({
      ok: syncOutcome.status === 'synced',
      syncOutcome,
      profile: updatedProfile || profile,
    });
  });

  app.post('/api/admin/verification/resync-all', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    await ensureVerifiedPlayersHydrated(authResult.caller.idToken);
    const profiles = listPublicProfiles('', 200);
    let syncedCount = 0;
    let failedCount = 0;
    let skippedCount = 0;

    for (const profile of profiles) {
      const outcome = await syncDiscordMemberNicknameAndRole({
        discordId: profile.discordId,
        minecraftName: profile.minecraftName,
        adminIdToken: authResult.caller.idToken,
      });
      updateProfileDiscordSync(profile.discordId, {
        discordSyncedNickname:
          outcome.status === 'synced' ? outcome.targetNickname : profile.discordSyncedNickname,
        discordNicknameSyncStatus: outcome.status,
        discordNicknameSyncNote: outcome.note,
      });
      if (outcome.status === 'synced') syncedCount += 1;
      else if (outcome.status === 'failed') failedCount += 1;
      else skippedCount += 1;
    }

    if (deps.saveVerifiedPlayersToCloud && authResult.caller.idToken) {
      await deps.saveVerifiedPlayersToCloud(
        authResult.caller.idToken,
        authResult.caller.uid,
        getAllVerifiedProfiles()
      );
    }

    res.json({
      ok: true,
      total: profiles.length,
      syncedCount,
      failedCount,
      skippedCount,
    });
  });

  app.post('/api/admin/verification/simulate-code', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const parsed = adminSimulateCodeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Enter a valid Minecraft IGN.',
      });
      return;
    }

    const settings = getVerificationSettings();
    const pending = issueMinecraftVerificationCode({
      minecraftName: parsed.data.minecraftName,
      edition: parsed.data.edition,
    });
    const appUrl = getConfiguredAppUrl(req);
    const verifyUrl = appUrl ? `${appUrl}/verify` : `https://${req.get('host') || 'tamilulagam.in'}/verify`;
    const verifyKey = resolveVerifyCodeSigningKey(process.env, getEffectivePluginSecret().secret);
    const { token: verifyToken } = signVerificationCodeToken(
      {
        code: pending.code,
        minecraftName: pending.minecraftName,
        minecraftUuid: pending.minecraftUuid,
        edition: pending.edition,
        expiresAtMs: Date.parse(pending.expiresAt),
      },
      { key: verifyKey }
    );
    const directVerifyUrl = `${verifyUrl}?code=${encodeURIComponent(pending.code)}&t=${encodeURIComponent(verifyToken)}`;
    const titleGradient = buildMinecraftTitleGradient({
      code: pending.code,
      verifyUrl,
      startColor: settings.titleGradientStart,
      endColor: settings.titleGradientEnd,
      headline: settings.titleHeadline,
      subtitleTemplate: settings.titleSubtitleTemplate,
    });

    res.json({
      ok: true,
      pendingCode: pending,
      verifyToken,
      directVerifyUrl,
      titleGradient,
    });
  });

  app.post('/api/admin/verification/unverify', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const parsed = adminUnverifySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: parsed.error.issues[0]?.message || 'Enter a valid player identifier.',
      });
      return;
    }

    const removed = unverifyProfileByIdentifier(parsed.data.identifier);
    if (!removed) {
      res.status(404).json({
        ok: false,
        error: 'No verified player found matching that IGN, Discord ID, or username.',
      });
      return;
    }

    const discordCleanup = await revokeDiscordVerificationOnUnlink({
      discordId: removed.discordId,
      removeDiscordRole: parsed.data.removeDiscordRole,
      resetDiscordNickname: parsed.data.resetDiscordNickname,
      adminIdToken: authResult.caller.idToken,
    });

    if (deps.deleteVerifiedPlayerFromCloud && authResult.caller.idToken) {
      await deps.deleteVerifiedPlayerFromCloud(authResult.caller.idToken, removed.id, [
        removed.minecraftName,
        removed.discordId,
      ]);
    }

    res.json({
      ok: true,
      profile: removed,
      discordCleanup,
    });
  });

  app.delete('/api/admin/verification/profiles/:id', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'customizeSite',
      'manageDiscord',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const removeDiscordRole = String(req.query.removeRole ?? 'true').toLowerCase() !== 'false';
    const resetDiscordNickname = String(req.query.resetNickname ?? 'false').toLowerCase() === 'true';

    const removed = unverifyProfileByIdentifier(req.params.id || '');
    if (!removed) {
      res.status(404).json({ ok: false, error: 'Player profile not found.' });
      return;
    }

    const discordCleanup = await revokeDiscordVerificationOnUnlink({
      discordId: removed.discordId,
      removeDiscordRole,
      resetDiscordNickname,
      adminIdToken: authResult.caller.idToken,
    });

    if (deps.deleteVerifiedPlayerFromCloud && authResult.caller.idToken) {
      await deps.deleteVerifiedPlayerFromCloud(authResult.caller.idToken, removed.id, [
        removed.minecraftName,
        removed.discordId,
      ]);
    }

    res.json({ ok: true, profile: removed, discordCleanup });
  });

  // 10. Admin Login Users List (Google & Discord authenticated portal users)
  app.get('/api/admin/login-users', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, [
      'manageTeam',
      'customizeSite',
      'manageDiscord',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    await ensureVerifiedPlayersHydratedFast();
    const { users, counts } = listLoginUsers();
    const profiles = getAllVerifiedProfiles();
    const byDiscordId = new Map<string, PlayerProfile>();
    for (const p of profiles) {
      if (p.discordId) {
        byDiscordId.set(p.discordId, p);
      }
    }

    let linkedMinecraft = 0;
    const enriched = users.map((u) => {
      const matchKey =
        u.provider === 'google' ? `google:${u.providerUserId}` : u.providerUserId;
      const linked = byDiscordId.get(matchKey) || null;
      if (linked) linkedMinecraft += 1;
      return {
        ...u,
        linkedMinecraftName: linked?.minecraftName || null,
        linkedEdition: linked?.edition || null,
        verifiedAt: linked?.verifiedAt || null,
      };
    });

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      users: enriched,
      counts: {
        ...counts,
        linkedMinecraft,
      },
    });
  });

  app.delete('/api/admin/login-users/:id', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, ['manageTeam', 'customizeSite']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const id = decodeURIComponent(String(req.params.id || '')).trim();
    const removed = deleteLoginUser(id);
    if (!removed) {
      res.status(404).json({ ok: false, error: 'Login user record not found.' });
      return;
    }
    res.json({ ok: true, id });
  });

  app.delete('/api/admin/login-users', async (req, res) => {
    const authResult = await deps.verifyAdminWithPermission(req, ['manageTeam']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const clearedCount = clearLoginUsers();
    res.json({ ok: true, clearedCount });
  });
}
