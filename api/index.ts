import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { registerVerificationAndOAuthRoutes } from '../src/server/verificationRoutes.js';
import {
  discordBotPresence,
  isValidDiscordStreamUrl,
  type DiscordBotActivityType,
  type DiscordBotGatewayState,
  type DiscordBotPresenceConfig,
  type DiscordBotPresenceStatus,
  type DiscordBotSavedStatus,
} from '../src/server/discordBotPresence.js';
import {
  applyRuntimeEnvUpdates,
  clearRuntimeEnvKey,
  hasAdminRuntimeOverride,
  hydrateRuntimeEnvFromStore,
  isAllowedEnvKey,
  isHostEnvSet,
  markRuntimeEnvPersisted,
  type AllowedEnvKey,
} from '../src/server/runtimeEnvConfig.js';
import {
  adjustPollOptionVotes,
  castPollVote,
  endPollSession,
  getAllPollTalliesSnapshot,
  getPublicPollStateForVoter,
  getRecentPollVotesSnapshot,
  resetPollVotesInStore,
  startPollSession,
  subscribeToPollVoteUpdates,
  type PublicPollTally,
} from '../src/server/pollVoteStore.js';
import {
  createPollInStore,
  deletePollFromStore,
  getPollFromStore,
  listAllPollsFromStore,
  listPublicPollsFromStore,
  patchPollInStore,
  protectAllPollsInStore,
  subscribeToPollConfigUpdates,
  updatePollInStore,
  type ServerPollRecord,
} from '../src/server/pollConfigStore.js';
import {
  checkPortalStoreSnapshotsReady,
  pushPortalStoreSnapshotToSupabase,
} from '../src/server/supabaseVoteDb.js';
import {
  computePayloadDigest,
  inspectServerDataStores,
  verifyAndUpgradeServerStores,
} from '../src/server/resilientStore.js';
import { listLoginUsers, recordLoginUser } from '../src/server/loginUserStore.js';
import { getSyncedLeaderboard } from '../src/server/mcLeaderboardStore.js';
import {
  fetchPublicLeaderboardFromFirebaseFirestore,
  listStoreSnapshotsFromFirebaseFirestore,
  pushStoreSnapshotsToFirebaseFirestore,
} from '../src/server/firebaseStoreSync.js';
import {
  getAllVerifiedProfiles,
  getVerificationSettings,
  mergeVerifiedProfilesFromRemote,
} from '../src/server/verificationStore.js';
import {
  buildVerifiedNotifyDeliveryStatus,
  hasRenderableDiscordEmbed,
  loadDiscordRelayCache,
  loadVerifiedNotifyStatus,
  sanitizeDiscordErrorMessage,
  saveDiscordRelayCache,
  saveVerifiedNotifyStatus,
  type VerifiedNotifyDeliveryStatus,
} from '../src/server/discordNotifyHelper.js';
import {
  getPollAlertAdminSnapshot,
  getPollAlertConfig,
  recordPollAlertStatus,
  renderPollAlertTemplate,
  updatePollAlertConfig,
  DISCORD_WEBHOOK_URL_RE as POLL_DISCORD_WEBHOOK_URL_RE,
  type PollAlertEventType,
} from '../src/server/pollAlertStore.js';
import type { PlayerProfile } from '../src/types.js';

type ApplicationStatus =
  | 'Submitted'
  | 'Under Review'
  | 'Shortlisted'
  | 'Accepted'
  | 'Rejected';

type EmailTemplateKey =
  | 'submitted'
  | 'under_review'
  | 'shortlisted'
  | 'accepted'
  | 'rejected';

type AdminPermissionKey =
  | 'reviewApplications'
  | 'deleteApplications'
  | 'customizeSite'
  | 'managePrograms'
  | 'manageDiscord'
  | 'manageEmails'
  | 'manageTeam';

type AdminPermissions = Record<AdminPermissionKey, boolean>;

const BOOTSTRAPPED_ADMIN_EMAILS: readonly string[] = [
  'ag2ktamilan@gmail.com',
  'teamsodacrafttamil@gmail.com',
];

function isBootstrappedAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return BOOTSTRAPPED_ADMIN_EMAILS.some((adminEmail) => adminEmail.toLowerCase() === normalized);
}

const ALL_ADMIN_PERMISSIONS: AdminPermissions = {
  reviewApplications: true,
  deleteApplications: true,
  customizeSite: true,
  managePrograms: true,
  manageDiscord: true,
  manageEmails: true,
  manageTeam: true,
};

const DEFAULT_REVIEWER_PERMISSIONS: AdminPermissions = {
  reviewApplications: true,
  deleteApplications: false,
  customizeSite: false,
  managePrograms: false,
  manageDiscord: false,
  manageEmails: true,
  manageTeam: false,
};

const ADMIN_PERMISSION_META: Array<{
  key: AdminPermissionKey;
  label: string;
}> = [
  { key: 'reviewApplications', label: 'Review Applications & DM' },
  { key: 'deleteApplications', label: 'Delete Applications' },
  { key: 'customizeSite', label: 'Site Customizer' },
  { key: 'managePrograms', label: 'Programs & Questions' },
  { key: 'manageDiscord', label: 'Discord Integration' },
  { key: 'manageEmails', label: 'Email Templates & Logs' },
  { key: 'manageTeam', label: 'Managing Team & Invites' },
];

const DEFAULT_DISCORD_CONFIG = {
  enabled: false,
  webhookUrl: '',
  botUsername: 'Tamil Ulagam Bot',
  avatarUrl: '',
  mentionRoleId: '',
  embedColor: '#047857',
  notifyOnSubmitted: true,
  notifyOnStatusChange: true,
  notifyOnAdminInvite: true,
  dmEnabled: false,
  dmRecipientUserIds: '',
  botToken: '',
  notifyApplicantStatusDm: true,
};

function resolveAdminPermissions(
  rawPermissions: Partial<AdminPermissions> | undefined | null,
  fallbackAll = true
): AdminPermissions {
  if (!rawPermissions) {
    return fallbackAll ? { ...ALL_ADMIN_PERMISSIONS } : { ...DEFAULT_REVIEWER_PERMISSIONS };
  }
  return {
    reviewApplications: Boolean(rawPermissions.reviewApplications),
    deleteApplications: Boolean(rawPermissions.deleteApplications),
    customizeSite: Boolean(rawPermissions.customizeSite),
    managePrograms: Boolean(rawPermissions.managePrograms),
    manageDiscord: Boolean(rawPermissions.manageDiscord),
    manageEmails: Boolean(rawPermissions.manageEmails),
    manageTeam: Boolean(rawPermissions.manageTeam),
  };
}

function statusToTemplateKey(status: ApplicationStatus): EmailTemplateKey {
  switch (status) {
    case 'Submitted':
      return 'submitted';
    case 'Under Review':
      return 'under_review';
    case 'Shortlisted':
      return 'shortlisted';
    case 'Accepted':
      return 'accepted';
    case 'Rejected':
      return 'rejected';
  }
}

const APPLICATION_ID_REGEX = /^YTMOD-[0-9]{4}-[A-Z0-9]{6}$/;
const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;
const DISCORD_WEBHOOK_URL_REGEX =
  /^https:\/\/(?:canary\.|ptb\.)?(?:discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/;
const DATA_IMAGE_URL_REGEX =
  /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const DISCORD_BOT_TOKEN_MAX_LEN = 200;

function parseSnowflakeIds(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function normalizeDiscordBotToken(raw: string): string {
  return raw.trim().replace(/^Bot\s+/i, '').trim();
}

function isSafeImageOrDataUrl(raw: string, allowEmpty = true): boolean {
  const val = raw.trim();
  if (!val) return allowEmpty;
  if (DATA_IMAGE_URL_REGEX.test(val)) return val.length <= 350_000;
  if (val.startsWith('/assets/') || val.startsWith('/src/assets/')) return val.length <= 300;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const optionalCustomImageSchema = z
  .string()
  .trim()
  .max(350_000, 'Uploaded image is too large.')
  .optional()
  .refine(
    (v) => !v || isSafeImageOrDataUrl(v, true),
    'Image must be a valid uploaded image file or https:// URL.'
  );

const submittedEmailApiSchema = z.object({
  applicationId: z.string().trim().regex(APPLICATION_ID_REGEX),
  applicantName: z.string().trim().min(1).max(100),
  applicantEmail: z.string().trim().email().max(200),
  youtubeHandle: z.string().trim().min(2).max(80),
  channelName: z.string().trim().min(1).max(100),
});

const statusEmailApiSchema = submittedEmailApiSchema.extend({
  status: z.enum(['Submitted', 'Under Review', 'Shortlisted', 'Accepted', 'Rejected']),
  publicApplicantNotes: z.string().max(1000).optional(),
});

const previewEmailApiSchema = z.object({
  templateKey: z.enum(['submitted', 'under_review', 'shortlisted', 'accepted', 'rejected']),
  channelName: z.string().trim().min(1).max(100).default('Tamil Ulagam'),
  applicantName: z.string().trim().min(1).max(100).default('Jordan Lee'),
  applicationId: z.string().trim().default('YTMOD-2026-8K4M2P'),
  youtubeHandle: z.string().trim().default('@jordanstreams'),
  publicApplicantNotes: z.string().max(1000).optional(),
});

const sendTeamInviteDmApiSchema = z.object({
  inviteId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{24,64}$/, 'Invalid admin invitation ID format.'),
  recipientUserId: z
    .string()
    .trim()
    .regex(/^\d{15,24}$/, 'Teammate Discord User ID must be a 15–24 digit numeric Snowflake ID.'),
  channelName: z.string().trim().min(1).max(100).default('Tamil Ulagam'),
});

const discordTestApiSchema = z.object({
  webhookUrl: z
    .string()
    .trim()
    .max(300)
    .optional()
    .refine(
      (v) => !v || DISCORD_WEBHOOK_URL_REGEX.test(v),
      'Webhook URL must be a valid https://discord.com/api/webhooks/... URL.'
    ),
  botUsername: z.string().trim().max(80).optional(),
  avatarUrl: optionalCustomImageSchema,
  embedImageUrl: optionalCustomImageSchema,
  embedThumbnailUrl: optionalCustomImageSchema,
  mentionRoleId: z.string().trim().max(32).optional(),
  embedColor: z.string().regex(HEX_COLOR_REGEX).optional(),
  channelName: z.string().trim().min(1).max(100).default('Tamil Ulagam'),
});

const discordDmTestApiSchema = z.object({
  botToken: z
    .string()
    .trim()
    .max(DISCORD_BOT_TOKEN_MAX_LEN, 'Discord Bot Token must be 200 characters or fewer.')
    .optional()
    .refine(
      (v) => !v || !/\s/.test(normalizeDiscordBotToken(v)),
      'Discord Bot Token cannot contain spaces or line breaks.'
    ),
  dmRecipientUserIds: z
    .string()
    .trim()
    .max(300)
    .optional()
    .refine(
      (v) => !v || parseSnowflakeIds(v).every((id) => /^\d{15,24}$/.test(id)),
      'Discord DM User IDs must be 15–24 digit numeric Snowflake IDs separated by commas.'
    ),
  embedImageUrl: optionalCustomImageSchema,
  embedThumbnailUrl: optionalCustomImageSchema,
  channelName: z.string().trim().min(1).max(100).default('Tamil Ulagam'),
});

const discordCustomDmApiSchema = z.object({
  botToken: z
    .string()
    .trim()
    .max(DISCORD_BOT_TOKEN_MAX_LEN, 'Discord Bot Token must be 200 characters or fewer.')
    .optional()
    .refine(
      (v) => !v || !/\s/.test(normalizeDiscordBotToken(v)),
      'Discord Bot Token cannot contain spaces or line breaks.'
    ),
  recipientUserIds: z
    .string()
    .trim()
    .min(1, 'Enter at least one 15–24 digit Discord User ID.')
    .max(300, 'Recipient list must be 300 characters or fewer.')
    .refine((v) => {
      const ids = parseSnowflakeIds(v);
      return ids.length > 0 && ids.length <= 10 && ids.every((id) => /^\d{15,24}$/.test(id));
    }, 'Enter 1–10 valid 15–24 digit Discord User Snowflake IDs separated by commas.'),
  mode: z.enum(['embed', 'plain']).default('embed'),
  title: z.string().trim().max(180, 'DM title must be 180 characters or fewer.').optional().default(''),
  message: z
    .string()
    .trim()
    .min(1, 'Enter a DM message to send.')
    .max(1800, 'DM message must be 1800 characters or fewer.'),
  embedColor: z
    .string()
    .trim()
    .refine((v) => !v || /^#[0-9a-fA-F]{6}$/.test(v), 'Embed color must be a valid hex code.')
    .optional(),
  footerText: z.string().trim().max(120, 'Footer text must be 120 characters or fewer.').optional().default(''),
  includeBanner: z.boolean().optional().default(false),
  embedImageUrl: optionalCustomImageSchema,
  embedThumbnailUrl: optionalCustomImageSchema,
  channelName: z.string().trim().min(1).max(100).default('Tamil Ulagam'),
});

const discordGuildChannelsSchema = z.object({
  botToken: z
    .string()
    .trim()
    .max(DISCORD_BOT_TOKEN_MAX_LEN, 'Discord Bot Token must be 200 characters or fewer.')
    .optional()
    .refine(
      (v) => !v || !/\s/.test(normalizeDiscordBotToken(v)),
      'Discord Bot Token cannot contain spaces or line breaks.'
    ),
  guildId: z
    .string()
    .trim()
    .refine((v) => !v || /^\d{15,24}$/.test(v), 'Discord Server ID must be a 15–24 digit Snowflake ID.')
    .optional(),
});

const isValidHttpLinkUrl = (val: string): boolean => {
  const trimmed = val.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

const discordCustomChannelMessageSchema = z
  .object({
    deliveryMethod: z.enum(['bot_channel', 'webhook', 'both']).optional().default('bot_channel'),
    webhookUrl: z
      .string()
      .trim()
      .max(300)
      .optional()
      .default('')
      .refine(
        (v) => !v || DISCORD_WEBHOOK_URL_REGEX.test(v),
        'Webhook URL must be a valid https://discord.com/api/webhooks/... URL.'
      ),
    botUsername: z.string().trim().max(80).optional().default(''),
    avatarUrl: optionalCustomImageSchema,
    botToken: z
      .string()
      .trim()
      .max(DISCORD_BOT_TOKEN_MAX_LEN, 'Discord Bot Token must be 200 characters or fewer.')
      .optional()
      .refine(
        (v) => !v || !/\s/.test(normalizeDiscordBotToken(v)),
        'Discord Bot Token cannot contain spaces or line breaks.'
      ),
    channelIds: z
      .string()
      .trim()
      .max(200, 'Channel ID list must be 200 characters or fewer.')
      .optional()
      .default(''),
    mode: z.enum(['embed_and_text', 'embed', 'plain']).default('embed_and_text'),
    textContent: z
      .string()
      .trim()
      .max(1900, 'Top message text must be 1900 characters or fewer.')
      .optional()
      .default(''),
    mentionType: z.enum(['none', 'everyone', 'here', 'role']).optional().default('none'),
    mentionRoleId: z
      .string()
      .trim()
      .refine((v) => !v || /^\d{15,24}$/.test(v), 'Mention Role ID must be a 15–24 digit Snowflake ID.')
      .optional()
      .default(''),
    authorName: z.string().trim().max(120, 'Embed author name must be 120 characters or fewer.').optional().default(''),
    authorUrl: z
      .string()
      .trim()
      .max(300, 'Author URL must be 300 characters or fewer.')
      .optional()
      .default('')
      .refine(isValidHttpLinkUrl, 'Embed Author URL must start with https:// or http://.'),
    title: z.string().trim().max(256, 'Embed title must be 256 characters or fewer.').optional().default(''),
    titleUrl: z
      .string()
      .trim()
      .max(300, 'Title URL must be 300 characters or fewer.')
      .optional()
      .default('')
      .refine(isValidHttpLinkUrl, 'Embed Title URL must start with https:// or http://.'),
    description: z
      .string()
      .trim()
      .max(2000, 'Embed description must be 2000 characters or fewer.')
      .optional()
      .default(''),
    embedColor: z
      .string()
      .trim()
      .refine((v) => !v || /^#[0-9a-fA-F]{6}$/.test(v), 'Embed color must be a valid hex code.')
      .optional(),
    fields: z
      .array(
        z.object({
          name: z.string().trim().min(1, 'Field name required.').max(100, 'Field name max 100 chars.'),
          value: z.string().trim().min(1, 'Field value required.').max(500, 'Field value max 500 chars.'),
          inline: z.boolean().optional().default(true),
        })
      )
      .max(8, 'Up to 8 custom embed fields allowed.')
      .optional()
      .default([]),
    footerText: z.string().trim().max(120, 'Footer text must be 120 characters or fewer.').optional().default(''),
    includeTimestamp: z.boolean().optional().default(true),
    includeBanner: z.boolean().optional().default(false),
    embedImageUrl: optionalCustomImageSchema,
    embedThumbnailUrl: optionalCustomImageSchema,
    channelName: z.string().trim().min(1).max(100).default('Tamil Ulagam'),
  })
  .superRefine((data, ctx) => {
    if (data.deliveryMethod === 'bot_channel' || data.deliveryMethod === 'both') {
      const ids = parseSnowflakeIds(data.channelIds || '');
      if (ids.length === 0 || ids.length > 5 || !ids.every((id) => /^\d{15,24}$/.test(id))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Enter 1–5 valid 15–24 digit Discord Channel Snowflake IDs separated by commas.',
          path: ['channelIds'],
        });
      }
    }
    if (data.mentionType === 'role' && !/^\d{15,24}$/.test(data.mentionRoleId || '')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter a valid 15–24 digit Role Snowflake ID when Role Mention is selected.',
        path: ['mentionRoleId'],
      });
    }
    const hasText = Boolean(data.textContent.trim());
    const hasEmbedBody = Boolean(
      data.authorName.trim() ||
        data.title.trim() ||
        data.description.trim() ||
        (data.fields && data.fields.length > 0)
    );
    if (data.mode === 'plain' && !hasText && !data.title.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter message text to send in Plain Text mode.',
        path: ['textContent'],
      });
    }
    if (data.mode === 'embed' && !hasEmbedBody) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter an embed title, description, or at least one field.',
        path: ['description'],
      });
    }
    if (data.mode === 'embed_and_text' && !hasText && !hasEmbedBody) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter top message text or embed content before sending.',
        path: ['textContent'],
      });
    }
  });

const discordTestVerifiedChannelSchema = z.object({
  channelId: z
    .string()
    .trim()
    .refine((v) => !v || /^\d{15,24}$/.test(v), 'Discord Channel ID must be a 15–24 digit Snowflake ID.')
    .optional(),
  mode: z.enum(['embed_and_text', 'embed', 'plain']).optional(),
  textTemplate: z.string().trim().max(1800).optional(),
  embedTitle: z.string().trim().max(256).optional(),
  embedColor: z
    .string()
    .trim()
    .refine((v) => !v || /^#[0-9a-fA-F]{6}$/.test(v), 'Embed color must be a valid hex code.')
    .optional(),
  channelName: z.string().trim().min(1).max(100).optional().default('Tamil Ulagam'),
});

const discordBotInfoApiSchema = z.object({
  botToken: z
    .string()
    .trim()
    .max(DISCORD_BOT_TOKEN_MAX_LEN, 'Discord Bot Token must be 200 characters or fewer.')
    .optional()
    .refine(
      (v) => !v || !/\s/.test(normalizeDiscordBotToken(v)),
      'Discord Bot Token cannot contain spaces or line breaks.'
    ),
});

const discordBotOnlineSchema = z.object({
  botToken: z
    .string()
    .trim()
    .max(DISCORD_BOT_TOKEN_MAX_LEN, 'Discord Bot Token must be 200 characters or fewer.')
    .optional()
    .refine(
      (v) => !v || !/\s/.test(normalizeDiscordBotToken(v)),
      'Discord Bot Token cannot contain spaces or line breaks.'
    ),
  forceReconnect: z.boolean().optional(),
});

const discordBotPresenceUpdateSchema = z.object({
  autoConnect: z.boolean().optional(),
  status: z.enum(['online', 'idle', 'dnd', 'invisible']).optional(),
  activityType: z
    .enum(['playing', 'streaming', 'listening', 'watching', 'competing', 'custom'])
    .optional(),
  activityText: z
    .string()
    .trim()
    .max(128, 'Status text must be 128 characters or fewer.')
    .optional(),
  streamUrl: z
    .string()
    .trim()
    .max(240, 'Stream URL must be 240 characters or fewer.')
    .optional()
    .refine(
      (v) => !v || isValidDiscordStreamUrl(v),
      'Stream URL must be an https:// twitch.tv, youtube.com, or youtu.be link.'
    ),
  botToken: z
    .string()
    .trim()
    .max(DISCORD_BOT_TOKEN_MAX_LEN, 'Discord Bot Token must be 200 characters or fewer.')
    .optional()
    .refine(
      (v) => !v || !/\s/.test(normalizeDiscordBotToken(v)),
      'Discord Bot Token cannot contain spaces or line breaks.'
    ),
});

const discordBotOfflineSchema = z.object({
  disableAutoConnect: z.boolean().optional(),
});

const discordMediaSyncApiSchema = z.object({
  avatarUrl: optionalCustomImageSchema,
  embedImageUrl: optionalCustomImageSchema,
  embedThumbnailUrl: optionalCustomImageSchema,
});

const discordNotifyApiSchema = z.object({
  event: z.enum(['submitted', 'status_change', 'admin_invite', 'direct_message']),
  channelName: z.string().trim().min(1).max(100),
  applicationId: z.string().trim().max(40).optional(),
  programTitle: z.string().trim().max(120).optional(),
  applicantName: z.string().trim().max(100).optional(),
  youtubeHandle: z.string().trim().max(80).optional(),
  status: z.string().trim().max(40).optional(),
  publicApplicantNotes: z.string().trim().max(1000).optional(),
  invitedEmail: z.string().trim().max(200).optional(),
  roleLabel: z.string().trim().max(60).optional(),
  messagePreview: z.string().trim().max(500).optional(),
  senderRole: z.enum(['admin', 'applicant']).optional(),
  discordUserId: z
    .string()
    .trim()
    .max(32)
    .optional()
    .refine(
      (v) => !v || /^\d{15,24}$/.test(v),
      'Discord User ID must be a 15–24 digit numeric Snowflake ID.'
    ),
  embedImageUrl: optionalCustomImageSchema,
  embedThumbnailUrl: optionalCustomImageSchema,
});

const sendApplicantStatusDmApiSchema = z.object({
  applicationId: z.string().trim().regex(APPLICATION_ID_REGEX, 'Invalid Application ID format.'),
  channelName: z.string().trim().min(1).max(100).default('Tamil Ulagam'),
  programTitle: z.string().trim().max(120).optional(),
  applicantName: z.string().trim().min(1).max(100),
  youtubeHandle: z.string().trim().max(80).optional(),
  status: z.enum(['Submitted', 'Under Review', 'Shortlisted', 'Accepted', 'Rejected']),
  publicApplicantNotes: z.string().trim().max(1000).optional(),
  recipientUserId: z
    .string()
    .trim()
    .max(32)
    .optional()
    .refine(
      (v) => !v || /^\d{15,24}$/.test(v),
      'Applicant Discord User ID must be a 15–24 digit numeric Snowflake ID.'
    ),
  discordHandle: z.string().trim().max(64).optional(),
  embedImageUrl: optionalCustomImageSchema,
  embedThumbnailUrl: optionalCustomImageSchema,
});

function getFirstZodError(result: { error: { issues: Array<{ message: string }> } }): string {
  return result.error.issues[0]?.message || 'Validation failed.';
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const TEMPLATE_COPY: Record<
  EmailTemplateKey,
  {
    statusLabel: string;
    badgeBg: string;
    badgeText: string;
    headline: string;
    subjectPrefix: string;
    bodyParagraphs: string[];
    footerNote: string;
  }
> = {
  submitted: {
    statusLabel: 'SUBMITTED',
    badgeBg: '#FFFFFF',
    badgeText: '#065F46',
    headline: 'WE RECEIVED YOUR MODERATOR APPLICATION',
    subjectPrefix: 'Application Received',
    bodyParagraphs: [
      'Thank you for stepping forward to help keep our YouTube livestreams welcoming, organized, and spam-free.',
      'Your application is safely recorded in our review queue. Save your unique Application ID below so you can track live progress at any time.',
    ],
    footerNote:
      'Need to review progress? Enter your Application ID and email address on the Track Status page.',
  },
  under_review: {
    statusLabel: 'UNDER REVIEW',
    badgeBg: '#D1FAE5',
    badgeText: '#065F46',
    headline: 'YOUR APPLICATION IS NOW UNDER REVIEW',
    subjectPrefix: 'Application Under Review',
    bodyParagraphs: [
      'Good news: our channel review team has opened your YouTube Moderator application and is evaluating your responses and livestream chat experience.',
      'We carefully review every applicant individually to make sure new moderators fit the community tone and livestream schedule.',
    ],
    footerNote: 'Check the live status tracker at any time for updates from the channel owner.',
  },
  shortlisted: {
    statusLabel: 'SHORTLISTED',
    badgeBg: '#FFFFFF',
    badgeText: '#047857',
    headline: 'YOU HAVE BEEN SHORTLISTED FOR FINAL SELECTION',
    subjectPrefix: 'You Are Shortlisted',
    bodyParagraphs: [
      'Congratulations! Your application stood out during our initial review and has advanced to our shortlisted cohort.',
      'The channel owner is completing final schedule alignment and YouTube livestream shift coverage checks before making final selections.',
    ],
    footerNote: 'Keep an eye on your status tracker for the final decision.',
  },
  accepted: {
    statusLabel: 'ACCEPTED',
    badgeBg: '#FFFFFF',
    badgeText: '#18181B',
    headline: 'WELCOME TO THE YOUTUBE MODERATION CREW',
    subjectPrefix: 'Application Accepted',
    bodyParagraphs: [
      'Congratulations! Your YouTube Moderator application has been accepted by the channel owner.',
      'Important YouTube Permission Notice: Acceptance on this recruitment portal does not automatically assign YouTube moderator permissions. Our channel owner will grant your official Managing or Standard Moderator role separately inside YouTube Studio using your submitted YouTube channel URL.',
    ],
    footerNote:
      'Never share your Google password or account login with anyone. Official moderator wrench badges are assigned strictly through YouTube Studio.',
  },
  rejected: {
    statusLabel: 'NOT SELECTED',
    badgeBg: '#18181B',
    badgeText: '#FFFFFF',
    headline: 'UPDATE ON YOUR YOUTUBE MODERATOR APPLICATION',
    subjectPrefix: 'Application Decision',
    bodyParagraphs: [
      'Thank you sincerely for taking the time to apply to moderate our YouTube livestreams and for supporting the community.',
      'After careful consideration, we are unable to move forward with your application during this cohort. Spots are limited to match current stream volume, and you remain welcome to reapply when future openings launch.',
    ],
    footerNote: 'We deeply appreciate your positive presence in livestream chat.',
  },
};

function renderServerEmailTemplate(input: {
  templateKey: EmailTemplateKey;
  channelName: string;
  applicantName: string;
  applicationId: string;
  youtubeHandle: string;
  publicApplicantNotes?: string;
  trackingUrl?: string;
}) {
  const cfg = TEMPLATE_COPY[input.templateKey];
  const safeChannel = escapeHtml(input.channelName || 'Tamil Ulagam');
  const safeName = escapeHtml(input.applicantName || 'Applicant');
  const safeAppId = escapeHtml(input.applicationId || 'YTMOD-2026-000000');
  const safeHandle = escapeHtml(input.youtubeHandle || '@player');
  const cleanNotes = (input.publicApplicantNotes || '').trim();
  const safeNotes = cleanNotes ? escapeHtml(cleanNotes).replace(/\n/g, '<br />') : '';
  const trackUrl = input.trackingUrl || 'https://youtube.com';

  const subject = `[${input.channelName || 'Tamil Ulagam'}] ${cfg.subjectPrefix} — ${
    input.applicationId || 'YTMOD-2026-000000'
  }`;
  const preheader = `${cfg.statusLabel}: Update for YouTube Moderator application ${input.applicationId}`;

  const paragraphsHtml = cfg.bodyParagraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px 0;font-family:'DM Sans',Arial,sans-serif;font-size:15px;line-height:1.6;color:#18181B;">${escapeHtml(
          p
        )}</p>`
    )
    .join('');

  const notesBlockHtml = safeNotes
    ? `<div style="margin:18px 0 0 0;padding:16px 18px;background-color:#FFFFFF;border:2px solid #092329;border-radius:14px;">
        <div style="font-family:'DM Sans',Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#047857;margin-bottom:6px;">
          Note from the Channel Owner
        </div>
        <div style="font-family:'DM Sans',Arial,sans-serif;font-size:14px;line-height:1.55;color:#092329;">
          ${safeNotes}
        </div>
      </div>`
    : '';

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px 12px;background-color:#ECFDF5;">
  <span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border-radius:24px;overflow:hidden;border:3px solid #092329;">
          <tr>
            <td style="padding:28px 32px 22px 32px;background-color:#0B5E6B;border-bottom:2px solid #092329;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td style="font-family:'Barlow Condensed',Arial,sans-serif;font-size:22px;font-weight:800;letter-spacing:0.04em;text-transform:uppercase;color:#FFFFFF;">
                    ${safeChannel} · YOUTUBE MODERATORS
                  </td>
                  <td align="right">
                    <span style="display:inline-block;padding:5px 12px;border-radius:999px;background-color:${cfg.badgeBg};color:${cfg.badgeText};font-family:'DM Sans',Arial,sans-serif;font-size:11px;font-weight:800;letter-spacing:0.06em;">
                      ${cfg.statusLabel}
                    </span>
                  </td>
                </tr>
              </table>
              <h1 style="margin:18px 0 0 0;font-family:'Barlow Condensed',Arial,sans-serif;font-size:34px;line-height:1.05;font-weight:800;letter-spacing:0.02em;text-transform:uppercase;color:#FFFFFF;">
                ${escapeHtml(cfg.headline)}
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;background-color:#FFFFFF;">
              <div style="background-color:#ECFDF5;border-radius:18px;padding:24px;border:2px solid #092329;">
                <p style="margin:0 0 14px 0;font-family:'DM Sans',Arial,sans-serif;font-size:16px;font-weight:700;color:#092329;">
                  Hi ${safeName},
                </p>
                ${paragraphsHtml}
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:18px 0 0 0;background-color:#FFFFFF;border-radius:14px;border:2px solid #092329;">
                  <tr>
                    <td style="padding:14px 18px;">
                      <div style="font-family:'DM Sans',Arial,sans-serif;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#047857;">
                        Application Reference
                      </div>
                      <div style="margin-top:4px;font-family:'JetBrains Mono',Consolas,monospace;font-size:17px;font-weight:700;color:#092329;">
                        ${safeAppId}
                      </div>
                      <div style="margin-top:6px;font-family:'DM Sans',Arial,sans-serif;font-size:13px;color:#092329;">
                        YouTube Handle: <strong>${safeHandle}</strong> · Status: <strong>${cfg.statusLabel}</strong>
                      </div>
                    </td>
                  </tr>
                </table>
                ${notesBlockHtml}
                <div style="margin-top:22px;text-align:center;">
                  <a href="${escapeHtml(trackUrl)}" style="display:inline-block;padding:12px 26px;background-color:#047857;color:#FFFFFF;font-family:'DM Sans',Arial,sans-serif;font-size:14px;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;text-decoration:none;border-radius:12px;border:2px solid #092329;">
                    Check Application Status
                  </a>
                </div>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background-color:#ECFDF5;border-top:2px solid #092329;">
              <p style="margin:0;font-family:'DM Sans',Arial,sans-serif;font-size:12px;line-height:1.5;color:#092329;">
                ${escapeHtml(cfg.footerNote)}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `${input.channelName} — YouTube Moderator Recruitment`,
    `Status: ${cfg.statusLabel}`,
    `Hi ${input.applicantName},`,
    ...cfg.bodyParagraphs,
    `Application ID: ${input.applicationId}`,
    `YouTube Handle: ${input.youtubeHandle}`,
    cleanNotes ? `Note from Channel Owner: ${cleanNotes}` : '',
    `Check Status: ${trackUrl}`,
    cfg.footerNote,
  ]
    .filter(Boolean)
    .join('\n\n');

  return {
    templateKey: input.templateKey,
    subject,
    preheader,
    html,
    text,
  };
}

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId?: string;
}

interface DiscordRelayConfig {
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
}

interface CachedDiscordMedia {
  avatarUrl: string;
  embedImageUrl: string;
  embedThumbnailUrl: string;
}

interface DecodedDataImage {
  buffer: Buffer;
  mimeType: string;
  extension: string;
}

function decodeDataImageUrl(raw: string | undefined): DecodedDataImage | null {
  const val = (raw || '').trim();
  if (!val || !DATA_IMAGE_URL_REGEX.test(val)) return null;
  const match = val.match(/^data:(image\/(png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const subtype = match[2].toLowerCase() === 'jpeg' ? 'jpg' : match[2].toLowerCase();
  const base64Data = match[3];
  return {
    buffer: Buffer.from(base64Data, 'base64'),
    mimeType,
    extension: subtype,
  };
}

const DEFAULT_FIREBASE_CONFIG: FirebaseAppletConfig = {
  projectId: '',
  apiKey: '',
  firestoreDatabaseId: '',
};

function loadFirebaseConfig(): FirebaseAppletConfig {
  const candidates: string[] = [path.resolve(process.cwd(), 'firebase-applet-config.json')];
  try {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);
    candidates.push(path.resolve(__dirname, '../firebase-applet-config.json'));
    candidates.push(path.resolve(__dirname, '../../firebase-applet-config.json'));
  } catch {
    // ignore if import.meta.url is unavailable
  }

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf-8')) as Partial<FirebaseAppletConfig>;
        return {
          projectId: parsed.projectId || DEFAULT_FIREBASE_CONFIG.projectId,
          apiKey: parsed.apiKey || DEFAULT_FIREBASE_CONFIG.apiKey,
          firestoreDatabaseId:
            parsed.firestoreDatabaseId || DEFAULT_FIREBASE_CONFIG.firestoreDatabaseId,
        };
      }
    } catch {
      // continue to fallback
    }
  }

  return { ...DEFAULT_FIREBASE_CONFIG };
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const clientIp = (req.ip || req.socket?.remoteAddress || 'unknown').trim();
    const key = clientIp || 'unknown';
    const now = Date.now();
    const windowStart = now - windowMs;
    const recent = (hits.get(key) || []).filter((ts) => ts > windowStart);
    if (recent.length >= maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please wait a few minutes before retrying.',
      });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 1000) {
      for (const [k, list] of hits.entries()) {
        if (list.every((ts) => ts <= windowStart)) hits.delete(k);
      }
    }
    next();
  };
}

function parseSafeOriginUrl(raw: string): string {
  const clean = raw.trim().replace(/\/+$/, '');
  if (!clean || clean === 'MY_APP_URL') return '';
  try {
    const parsed = new URL(clean.includes('://') ? clean : `https://${clean}`);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    return '';
  }
  return '';
}

function resolveAppOrigin(req: express.Request): string {
  const configured = parseSafeOriginUrl(process.env.APP_URL || '');
  if (configured) return configured;
  const prodUrl = parseSafeOriginUrl(process.env.VERCEL_PROJECT_PRODUCTION_URL || '');
  if (prodUrl) return prodUrl;
  const vercelUrl = parseSafeOriginUrl(process.env.VERCEL_URL || '');
  if (vercelUrl) return vercelUrl;
  const rawHost =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host']
      : req.headers.host) || '';
  const host = rawHost.split(',')[0]?.trim() || '';
  if (host && /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(host)) {
    const protoHeader = req.headers['x-forwarded-proto'];
    const rawProto =
      typeof protoHeader === 'string' ? protoHeader.split(',')[0].trim().toLowerCase() : 'https';
    const isLocal = host.startsWith('localhost') || host.startsWith('127.0.0.1');
    const proto =
      rawProto === 'http' || rawProto === 'https' ? rawProto : isLocal ? 'http' : 'https';
    return `${proto}://${host}`;
  }
  return 'https://youtube.com';
}

function resolveTrackingUrl(req: express.Request): string {
  return `${resolveAppOrigin(req)}/track`;
}

function hexToDiscordColor(hex: string | undefined): number {
  const cleaned = (hex || '#047857').replace('#', '');
  const parsed = parseInt(cleaned, 16);
  return Number.isFinite(parsed) ? parsed : 0x047857;
}

function parseFirestoreField(field: Record<string, unknown> | undefined): unknown {
  if (!field) return undefined;
  if ('stringValue' in field) return String(field.stringValue);
  if ('booleanValue' in field) return Boolean(field.booleanValue);
  if ('integerValue' in field) return Number(field.integerValue);
  if ('doubleValue' in field) return Number(field.doubleValue);
  if ('timestampValue' in field) return String(field.timestampValue);
  return undefined;
}

function parseFirestoreBotPresence(
  field: Record<string, unknown> | undefined
): { config: Partial<DiscordBotPresenceConfig>; updatedAt: string | null } | null {
  if (!field || !('mapValue' in field)) return null;
  const fields = (field.mapValue as { fields?: Record<string, Record<string, unknown>> } | undefined)
    ?.fields;
  if (!fields || typeof fields !== 'object') return null;
  const statusRaw = parseFirestoreField(fields.status);
  const activityRaw = parseFirestoreField(fields.activityType);
  const activityTextRaw = parseFirestoreField(fields.activityText);
  const streamUrlRaw = parseFirestoreField(fields.streamUrl);
  const autoConnectRaw = parseFirestoreField(fields.autoConnect);
  const updatedAtRaw = parseFirestoreField(fields.updatedAt);
  return {
    config: {
      ...(typeof autoConnectRaw === 'boolean' ? { autoConnect: autoConnectRaw } : {}),
      ...(typeof statusRaw === 'string'
        ? { status: statusRaw as DiscordBotPresenceStatus }
        : {}),
      ...(typeof activityRaw === 'string'
        ? { activityType: activityRaw as DiscordBotActivityType }
        : {}),
      ...(typeof activityTextRaw === 'string' ? { activityText: activityTextRaw } : {}),
      ...(typeof streamUrlRaw === 'string' ? { streamUrl: streamUrlRaw } : {}),
    },
    updatedAt: typeof updatedAtRaw === 'string' && updatedAtRaw.trim() ? updatedAtRaw.trim() : null,
  };
}

function parseFirestoreSavedBotStatuses(
  field: Record<string, unknown> | undefined
): DiscordBotSavedStatus[] {
  if (!field || !('arrayValue' in field)) return [];
  const values = (field.arrayValue as { values?: Array<Record<string, unknown>> } | undefined)
    ?.values;
  if (!Array.isArray(values)) return [];
  const out: DiscordBotSavedStatus[] = [];
  for (const entry of values.slice(0, 8)) {
    const mapFields = (entry.mapValue as { fields?: Record<string, Record<string, unknown>> } | undefined)
      ?.fields;
    if (!mapFields) continue;
    const status = parseFirestoreField(mapFields.status);
    const activityType = parseFirestoreField(mapFields.activityType);
    const activityText = parseFirestoreField(mapFields.activityText);
    const streamUrl = parseFirestoreField(mapFields.streamUrl);
    const savedAt = parseFirestoreField(mapFields.savedAt);
    if (typeof status !== 'string' || typeof activityType !== 'string') continue;
    out.push({
      status: status as DiscordBotPresenceStatus,
      activityType: activityType as DiscordBotActivityType,
      activityText: typeof activityText === 'string' ? activityText : '',
      streamUrl: typeof streamUrl === 'string' ? streamUrl : '',
      savedAt: typeof savedAt === 'string' && savedAt ? savedAt : new Date().toISOString(),
    });
  }
  return out;
}

function parseFirestorePermissions(
  field: Record<string, unknown> | undefined
): Partial<AdminPermissions> | null {
  if (!field || !('mapValue' in field)) return null;
  const mapVal = field.mapValue as { fields?: Record<string, Record<string, unknown>> } | undefined;
  const fields = mapVal?.fields;
  if (!fields || typeof fields !== 'object') return null;
  const out: Partial<AdminPermissions> = {};
  for (const meta of ADMIN_PERMISSION_META) {
    if (meta.key in fields) {
      out[meta.key] = Boolean(parseFirestoreField(fields[meta.key]));
    }
  }
  return out;
}

interface VerifiedAdminCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
  permissions: AdminPermissions;
}

export function createApiApp(): express.Express {
  const firebaseConfig = loadFirebaseConfig();

  let cachedDiscordRelay: DiscordRelayConfig | null = !process.env.VERCEL
    ? (loadDiscordRelayCache() as DiscordRelayConfig | null)
    : null;
  let lastVerifiedNotifyStatus: VerifiedNotifyDeliveryStatus | null = loadVerifiedNotifyStatus();
  const cachedDiscordMedia: CachedDiscordMedia = {
    avatarUrl: '',
    embedImageUrl: '',
    embedThumbnailUrl: '',
  };

  function getEffectiveBotToken(opts?: {
    inputToken?: string;
    storedConfig?: DiscordRelayConfig | null;
  }): { token: string; source: 'input' | 'admin_runtime' | 'firestore' | 'host_env' | 'unset' } {
    const input = normalizeDiscordBotToken(opts?.inputToken || '');
    if (input) return { token: input, source: 'input' };

    if (hasAdminRuntimeOverride('DISCORD_BOT_TOKEN')) {
      const runtimeToken = normalizeDiscordBotToken(process.env.DISCORD_BOT_TOKEN || '');
      if (runtimeToken) return { token: runtimeToken, source: 'admin_runtime' };
    }

    const firestoreToken = normalizeDiscordBotToken(
      opts?.storedConfig?.botToken || cachedDiscordRelay?.botToken || ''
    );
    if (firestoreToken) return { token: firestoreToken, source: 'firestore' };

    const envToken = normalizeDiscordBotToken(process.env.DISCORD_BOT_TOKEN || '');
    if (envToken) return { token: envToken, source: 'host_env' };

    return { token: '', source: 'unset' };
  }

  function getEffectiveWebhookUrl(opts?: {
    inputUrl?: string;
    storedConfig?: DiscordRelayConfig | null;
    requireEnabled?: boolean;
  }): { url: string; source: 'input' | 'admin_runtime' | 'firestore' | 'host_env' | 'unset' } {
    const input = (opts?.inputUrl || '').trim();
    if (input && DISCORD_WEBHOOK_URL_REGEX.test(input)) {
      return { url: input, source: 'input' };
    }

    if (hasAdminRuntimeOverride('DISCORD_WEBHOOK_URL')) {
      const runtimeUrl = (process.env.DISCORD_WEBHOOK_URL || '').trim();
      if (runtimeUrl && DISCORD_WEBHOOK_URL_REGEX.test(runtimeUrl)) {
        return { url: runtimeUrl, source: 'admin_runtime' };
      }
    }

    const relay = opts?.storedConfig || cachedDiscordRelay;
    const allowRelay = opts?.requireEnabled ? Boolean(relay?.enabled) : true;
    const firestoreUrl = allowRelay ? (relay?.webhookUrl || '').trim() : '';
    if (firestoreUrl && DISCORD_WEBHOOK_URL_REGEX.test(firestoreUrl)) {
      return { url: firestoreUrl, source: 'firestore' };
    }

    const envUrl = (process.env.DISCORD_WEBHOOK_URL || '').trim();
    if (envUrl && DISCORD_WEBHOOK_URL_REGEX.test(envUrl)) {
      return { url: envUrl, source: 'host_env' };
    }

    return { url: '', source: 'unset' };
  }

  const startupEnvBotToken =
    normalizeDiscordBotToken(process.env.DISCORD_BOT_TOKEN || '') ||
    normalizeDiscordBotToken(cachedDiscordRelay?.botToken || '');
  if (startupEnvBotToken && !process.env.VERCEL) {
    discordBotPresence.maybeAutoConnect(startupEnvBotToken);
  }

  async function verifyBearerToken(
    req: express.Request
  ): Promise<{ uid: string; email: string; emailVerified: boolean; idToken: string } | null> {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const idToken = authHeader.slice(7).trim();
    if (!idToken) return null;
    try {
      const resp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
          firebaseConfig.apiKey
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        users?: Array<{
          localId?: string;
          email?: string;
          emailVerified?: boolean;
        }>;
      };
      const user = data.users?.[0];
      if (!user || !user.localId) return null;
      return {
        uid: user.localId,
        email: user.email || '',
        emailVerified: Boolean(user.emailVerified),
        idToken,
      };
    } catch {
      return null;
    }
  }

  async function verifyAdminWithPermission(
    req: express.Request,
    requiredAnyPermissions?: AdminPermissionKey[]
  ): Promise<
    | { ok: true; caller: VerifiedAdminCaller }
    | { ok: false; status: 401 | 403; error: string }
  > {
    const caller = await verifyBearerToken(req);
    if (!caller || !caller.emailVerified) {
      return { ok: false, status: 401, error: 'Verified administrator authentication required.' };
    }
    if (isBootstrappedAdminEmail(caller.email)) {
      return {
        ok: true,
        caller: {
          ...caller,
          permissions: { ...ALL_ADMIN_PERMISSIONS },
        },
      };
    }
    try {
      const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
      const adminUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseConfig.projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/admins/${encodeURIComponent(caller.uid)}`;
      const resp = await fetch(adminUrl, {
        headers: { Authorization: `Bearer ${caller.idToken}` },
      });

      let rawPerms: Partial<AdminPermissions> | null = null;
      if (resp.ok) {
        const docJson = (await resp.json()) as {
          fields?: Record<string, Record<string, unknown>>;
        };
        rawPerms = parseFirestorePermissions(docJson.fields?.permissions);
      } else {
        const normalizedEmail = caller.email.trim().toLowerCase();
        if (!normalizedEmail) {
          return { ok: false, status: 401, error: 'Verified administrator authentication required.' };
        }
        const customUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          firebaseConfig.projectId
        )}/databases/${encodeURIComponent(dbId)}/documents/custom_admins/${encodeURIComponent(
          normalizedEmail
        )}`;
        const customResp = await fetch(customUrl, {
          headers: { Authorization: `Bearer ${caller.idToken}` },
        });
        if (!customResp.ok) {
          return { ok: false, status: 401, error: 'Verified administrator authentication required.' };
        }
        const customJson = (await customResp.json()) as {
          fields?: Record<string, Record<string, unknown>>;
        };
        const status = String(parseFirestoreField(customJson.fields?.status) || '');
        if (status !== 'active') {
          return { ok: false, status: 403, error: 'Your custom admin account is currently disabled.' };
        }
        rawPerms = parseFirestorePermissions(customJson.fields?.permissions);
      }

      const permissions = resolveAdminPermissions(rawPerms, true);
      if (
        requiredAnyPermissions &&
        requiredAnyPermissions.length > 0 &&
        !requiredAnyPermissions.some((perm) => permissions[perm])
      ) {
        return {
          ok: false,
          status: 403,
          error: 'Your managing team role does not have permission for this action.',
        };
      }
      return {
        ok: true,
        caller: {
          ...caller,
          permissions,
        },
      };
    } catch {
      return { ok: false, status: 401, error: 'Verified administrator authentication required.' };
    }
  }

  async function readAdminInviteAsAdmin(
    idToken: string,
    inviteId: string
  ): Promise<{
    id: string;
    invitedEmail: string;
    roleLabel: string;
    welcomeNote: string;
    status: string;
    expiresAtIso: string;
    permissions: Partial<AdminPermissions> | null;
  } | null> {
    try {
      const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseConfig.projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/admin_invites/${encodeURIComponent(inviteId)}`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!resp.ok) return null;
      const docJson = (await resp.json()) as {
        fields?: Record<string, Record<string, unknown>>;
      };
      const f = docJson.fields;
      if (!f) return null;
      return {
        id: String(parseFirestoreField(f.id) || inviteId),
        invitedEmail: String(parseFirestoreField(f.invitedEmail) || ''),
        roleLabel: String(parseFirestoreField(f.roleLabel) || 'Moderator Reviewer'),
        welcomeNote: String(parseFirestoreField(f.welcomeNote) || ''),
        status: String(parseFirestoreField(f.status) || ''),
        expiresAtIso: String(parseFirestoreField(f.expiresAt) || ''),
        permissions: parseFirestorePermissions(f.permissions),
      };
    } catch {
      return null;
    }
  }

  async function readDiscordConfigAsAdmin(idToken: string): Promise<DiscordRelayConfig | null> {
    try {
      const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseConfig.projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/admin_integrations/discord`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!resp.ok) return null;
      const docJson = (await resp.json()) as {
        fields?: Record<string, Record<string, unknown>>;
      };
      const f = docJson.fields;
      if (!f) return null;
      const firestoreBotToken = normalizeDiscordBotToken(String(parseFirestoreField(f.botToken) || ''));
      const firestoreWebhookUrl = String(parseFirestoreField(f.webhookUrl) || '');
      const resolved: DiscordRelayConfig = {
        enabled: Boolean(parseFirestoreField(f.enabled) ?? DEFAULT_DISCORD_CONFIG.enabled),
        webhookUrl: hasAdminRuntimeOverride('DISCORD_WEBHOOK_URL')
          ? (process.env.DISCORD_WEBHOOK_URL || '').trim() || firestoreWebhookUrl
          : firestoreWebhookUrl,
        botUsername: String(
          parseFirestoreField(f.botUsername) || DEFAULT_DISCORD_CONFIG.botUsername
        ),
        avatarUrl: String(parseFirestoreField(f.avatarUrl) || ''),
        mentionRoleId: String(parseFirestoreField(f.mentionRoleId) || ''),
        embedColor: String(parseFirestoreField(f.embedColor) || DEFAULT_DISCORD_CONFIG.embedColor),
        notifyOnSubmitted: Boolean(
          parseFirestoreField(f.notifyOnSubmitted) ?? DEFAULT_DISCORD_CONFIG.notifyOnSubmitted
        ),
        notifyOnStatusChange: Boolean(
          parseFirestoreField(f.notifyOnStatusChange) ??
            DEFAULT_DISCORD_CONFIG.notifyOnStatusChange
        ),
        notifyOnAdminInvite: Boolean(
          parseFirestoreField(f.notifyOnAdminInvite) ?? DEFAULT_DISCORD_CONFIG.notifyOnAdminInvite
        ),
        dmEnabled: Boolean(parseFirestoreField(f.dmEnabled) ?? DEFAULT_DISCORD_CONFIG.dmEnabled),
        dmRecipientUserIds: String(parseFirestoreField(f.dmRecipientUserIds) || ''),
        botToken: hasAdminRuntimeOverride('DISCORD_BOT_TOKEN')
          ? normalizeDiscordBotToken(process.env.DISCORD_BOT_TOKEN || '') || firestoreBotToken
          : firestoreBotToken,
        notifyApplicantStatusDm: Boolean(
          parseFirestoreField(f.notifyApplicantStatusDm) ??
            DEFAULT_DISCORD_CONFIG.notifyApplicantStatusDm
        ),
      };
      const remotePresence = parseFirestoreBotPresence(f.botPresence);
      const remoteHistory = parseFirestoreSavedBotStatuses(f.previousBotStatuses);
      if (remotePresence || remoteHistory.length > 0) {
        discordBotPresence.hydrateFromRemote(
          remotePresence?.config ?? null,
          remoteHistory,
          remotePresence?.updatedAt ?? null
        );
      }
      cachedDiscordRelay = resolved;
      if (!process.env.VERCEL) {
        saveDiscordRelayCache(resolved);
      }
      return resolved;
    } catch {
      return null;
    }
  }

  async function writeDiscordBotPresenceToFirestore(
    idToken: string,
    uid: string,
    gatewayState: DiscordBotGatewayState
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
      const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseConfig.projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/admin_integrations/discord`;
      const docName = `projects/${firebaseConfig.projectId}/databases/${dbId}/documents/admin_integrations/discord`;
      const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseConfig.projectId
      )}/databases/${encodeURIComponent(dbId)}/documents:commit`;

      const checkResp = await fetch(docUrl, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const docExists = checkResp.ok;

      const botPresenceField = {
        mapValue: {
          fields: {
            autoConnect: { booleanValue: Boolean(gatewayState.presence.autoConnect) },
            status: { stringValue: String(gatewayState.presence.status || 'online') },
            activityType: { stringValue: String(gatewayState.presence.activityType || 'playing') },
            activityText: {
              stringValue: String(gatewayState.presence.activityText || '').slice(0, 128),
            },
            streamUrl: { stringValue: String(gatewayState.presence.streamUrl || '').slice(0, 240) },
            updatedAt: { stringValue: new Date().toISOString().slice(0, 40) },
          },
        },
      };

      const historyValues = (gatewayState.previousStatuses || []).slice(0, 8).map((item) => ({
        mapValue: {
          fields: {
            status: { stringValue: String(item.status || 'online') },
            activityType: { stringValue: String(item.activityType || 'playing') },
            activityText: { stringValue: String(item.activityText || '').slice(0, 128) },
            streamUrl: { stringValue: String(item.streamUrl || '').slice(0, 240) },
            savedAt: {
              stringValue: String(item.savedAt || new Date().toISOString()).slice(0, 40),
            },
          },
        },
      }));
      const previousBotStatusesField = {
        arrayValue: historyValues.length > 0 ? { values: historyValues } : {},
      };

      const writePayload = docExists
        ? {
            update: {
              name: docName,
              fields: {
                id: { stringValue: 'discord' },
                botPresence: botPresenceField,
                previousBotStatuses: previousBotStatusesField,
                updatedBy: { stringValue: uid },
              },
            },
            updateMask: {
              fieldPaths: [
                'id',
                'botPresence',
                'previousBotStatuses',
                'updatedBy',
                'updatedAt',
              ],
            },
            updateTransforms: [
              {
                fieldPath: 'updatedAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
          }
        : {
            update: {
              name: docName,
              fields: {
                id: { stringValue: 'discord' },
                enabled: { booleanValue: Boolean(DEFAULT_DISCORD_CONFIG.enabled) },
                webhookUrl: { stringValue: String(DEFAULT_DISCORD_CONFIG.webhookUrl || '') },
                botUsername: { stringValue: String(DEFAULT_DISCORD_CONFIG.botUsername || 'Tamil Ulagam SMP Bot') },
                avatarUrl: { stringValue: String(DEFAULT_DISCORD_CONFIG.avatarUrl || '') },
                mentionRoleId: { stringValue: String(DEFAULT_DISCORD_CONFIG.mentionRoleId || '') },
                embedColor: { stringValue: String(DEFAULT_DISCORD_CONFIG.embedColor || '#047857') },
                notifyOnSubmitted: { booleanValue: Boolean(DEFAULT_DISCORD_CONFIG.notifyOnSubmitted) },
                notifyOnStatusChange: { booleanValue: Boolean(DEFAULT_DISCORD_CONFIG.notifyOnStatusChange) },
                notifyOnAdminInvite: { booleanValue: Boolean(DEFAULT_DISCORD_CONFIG.notifyOnAdminInvite) },
                dmEnabled: { booleanValue: Boolean(DEFAULT_DISCORD_CONFIG.dmEnabled) },
                dmRecipientUserIds: { stringValue: String(DEFAULT_DISCORD_CONFIG.dmRecipientUserIds || '') },
                botToken: { stringValue: '' },
                notifyApplicantStatusDm: { booleanValue: Boolean(DEFAULT_DISCORD_CONFIG.notifyApplicantStatusDm) },
                botPresence: botPresenceField,
                previousBotStatuses: previousBotStatusesField,
                updatedBy: { stringValue: uid },
              },
            },
            updateTransforms: [
              {
                fieldPath: 'updatedAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
          };

      const commitResp = await fetch(commitUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ writes: [writePayload] }),
      });
      if (!commitResp.ok) {
        const msg = `Firestore sync failed (HTTP ${commitResp.status}).`;
        console.warn(`[discord-presence] ${msg}`);
        return { ok: false, error: msg };
      }
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach Firestore.';
      console.warn(`[discord-presence] Firestore sync error: ${msg}`);
      return { ok: false, error: msg };
    }
  }

  let lastEnvHydratedAt = 0;

  async function readEnvConfigFromFirestore(
    idToken: string
  ): Promise<{ exists: boolean; values: Partial<Record<AllowedEnvKey, string>> } | null> {
    try {
      const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseConfig.projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/admin_integrations/env_config`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (resp.status === 404) {
        return { exists: false, values: {} };
      }
      if (!resp.ok) {
        return null;
      }
      const docJson = (await resp.json()) as {
        fields?: {
          values?: {
            mapValue?: {
              fields?: Record<string, Record<string, unknown>>;
            };
          };
        };
      };
      const mapFields = docJson.fields?.values?.mapValue?.fields || {};
      const out: Partial<Record<AllowedEnvKey, string>> = {};
      for (const [k, v] of Object.entries(mapFields)) {
        if (!isAllowedEnvKey(k)) continue;
        const parsedVal = parseFirestoreField(v);
        if (typeof parsedVal === 'string' && parsedVal.trim()) {
          out[k] = parsedVal.trim();
        }
      }
      return { exists: true, values: out };
    } catch {
      return null;
    }
  }

  async function writeEnvConfigToFirestore(
    idToken: string,
    uid: string,
    values: Partial<Record<AllowedEnvKey, string>>
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
      const docName = `projects/${firebaseConfig.projectId}/databases/${dbId}/documents/admin_integrations/env_config`;
      const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseConfig.projectId
      )}/databases/${encodeURIComponent(dbId)}/documents:commit`;

      const mapFields: Record<string, { stringValue: string }> = {};
      for (const [k, v] of Object.entries(values)) {
        if (!isAllowedEnvKey(k) || typeof v !== 'string' || !v.trim()) continue;
        mapFields[k] = { stringValue: v.trim() };
      }

      const resp = await fetch(commitUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: docName,
                fields: {
                  id: { stringValue: 'env_config' },
                  values:
                    Object.keys(mapFields).length > 0
                      ? { mapValue: { fields: mapFields } }
                      : { mapValue: {} },
                  updatedBy: { stringValue: uid },
                },
              },
              updateTransforms: [
                {
                  fieldPath: 'updatedAt',
                  setToServerValue: 'REQUEST_TIME',
                },
              ],
            },
          ],
        }),
      });

      if (!resp.ok) {
        let msg = `Firestore returned HTTP ${resp.status}`;
        try {
          const errJson = (await resp.json()) as { error?: { message?: string } };
          if (errJson?.error?.message) {
            msg = errJson.error.message;
          }
        } catch {
          // keep default msg
        }
        return { ok: false, error: msg };
      }

      lastEnvHydratedAt = Date.now();
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save integration config to Firestore.',
      };
    }
  }

  async function hydrateEnvConfigFromFirestore(
    idToken: string,
    force = false
  ): Promise<Partial<Record<AllowedEnvKey, string>> | null> {
    if (!force && lastEnvHydratedAt > 0 && Date.now() - lastEnvHydratedAt < 60_000) {
      return null;
    }
    const stored = await readEnvConfigFromFirestore(idToken);
    if (!stored) return null;
    lastEnvHydratedAt = Date.now();
    if (stored.exists) {
      hydrateRuntimeEnvFromStore(stored.values, { overwriteLocal: false });
    }
    return stored.values;
  }

  let verifiedPlayersHydratedOk = false;
  let lastVerifiedHydrateAttemptAt = 0;
  let verifiedHydrationPromise: Promise<{
    ok: boolean;
    added: number;
    updated: number;
    total: number;
    error?: string;
  }> | null = null;
  const recentlyUnverifiedIdentifiers = new Set<string>();

  async function readVerifiedPlayersFromFirestoreRest(
    idToken?: string
  ): Promise<PlayerProfile[] | null> {
    if (!firebaseConfig.projectId) return null;
    try {
      const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
      const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseConfig.projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/verified_players`;

      const results: PlayerProfile[] = [];
      let pageToken = '';

      for (let page = 0; page < 10; page += 1) {
        const url = pageToken
          ? `${baseUrl}?pageSize=300&pageToken=${encodeURIComponent(pageToken)}`
          : `${baseUrl}?pageSize=300`;
        const resp = await fetch(url, {
          headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
          signal: AbortSignal.timeout(3500),
        });
        if (resp.status === 404) {
          return [];
        }
        if (!resp.ok) {
          return null;
        }
        const json = (await resp.json()) as {
          documents?: Array<{
            name?: string;
            fields?: Record<string, Record<string, unknown>>;
          }>;
          nextPageToken?: string;
        };
        const docs = Array.isArray(json.documents) ? json.documents : [];
        for (const docItem of docs) {
          const f = docItem.fields;
          if (!f) continue;
          const docId = docItem.name ? docItem.name.split('/').pop() || '' : '';
          const id = String(parseFirestoreField(f.id) || docId).trim();
          const minecraftName = String(parseFirestoreField(f.minecraftName) || '').trim();
          const discordId = String(parseFirestoreField(f.discordId) || '').trim();
          const discordUsername = String(parseFirestoreField(f.discordUsername) || '').trim();
          if (!id || !minecraftName || !discordId || !discordUsername) continue;

          const edition =
            String(parseFirestoreField(f.edition) || 'java') === 'bedrock' ? 'bedrock' : 'java';
          const authRaw = parseFirestoreField(f.authMethod);
          const authMethod =
            authRaw === 'google' || authRaw === 'discord_lookup' || authRaw === 'discord_oauth'
              ? authRaw
              : discordId.startsWith('google:')
              ? 'google'
              : 'discord_oauth';
          const syncStatusRaw = parseFirestoreField(f.discordNicknameSyncStatus);
          const discordNicknameSyncStatus =
            syncStatusRaw === 'synced' || syncStatusRaw === 'skipped' || syncStatusRaw === 'failed'
              ? syncStatusRaw
              : undefined;
          const discordSyncedNicknameRaw = parseFirestoreField(f.discordSyncedNickname);
          const discordNicknameSyncNoteRaw = parseFirestoreField(f.discordNicknameSyncNote);
          const discordServerVerifiedRaw = parseFirestoreField(f.discordServerVerified);

          results.push({
            id,
            minecraftName,
            minecraftUuid: String(parseFirestoreField(f.minecraftUuid) || ''),
            edition,
            discordId,
            discordUsername,
            discordGlobalName: String(parseFirestoreField(f.discordGlobalName) || discordUsername),
            discordAvatarUrl: String(
              parseFirestoreField(f.discordAvatarUrl) ||
                'https://cdn.discordapp.com/embed/avatars/0.png'
            ),
            authMethod,
            ...(typeof discordServerVerifiedRaw === 'boolean'
              ? { discordServerVerified: discordServerVerifiedRaw }
              : {}),
            ...(typeof discordSyncedNicknameRaw === 'string' && discordSyncedNicknameRaw
              ? { discordSyncedNickname: discordSyncedNicknameRaw }
              : {}),
            ...(discordNicknameSyncStatus ? { discordNicknameSyncStatus } : {}),
            ...(typeof discordNicknameSyncNoteRaw === 'string' && discordNicknameSyncNoteRaw
              ? { discordNicknameSyncNote: discordNicknameSyncNoteRaw }
              : {}),
            verifiedAt: String(parseFirestoreField(f.verifiedAt) || new Date().toISOString()),
            updatedAt: String(parseFirestoreField(f.updatedAt) || new Date().toISOString()),
            bio: String(parseFirestoreField(f.bio) || ''),
            favoriteMode: String(parseFirestoreField(f.favoriteMode) || 'Survival SMP'),
            clan: String(parseFirestoreField(f.clan) || ''),
            playstyleTag: String(parseFirestoreField(f.playstyleTag) || 'Verified Member'),
          });
        }
        if (!json.nextPageToken) break;
        pageToken = json.nextPageToken;
      }

      return results;
    } catch {
      return null;
    }
  }

  async function upsertVerifiedPlayersToFirestoreRest(
    idToken: string,
    uid: string,
    profiles: PlayerProfile[]
  ): Promise<{ ok: true; savedCount: number } | { ok: false; error: string }> {
    if (!firebaseConfig.projectId) {
      return { ok: false, error: 'Firebase project configuration is missing.' };
    }
    if (!idToken || !uid) {
      return { ok: false, error: 'Admin sign-in token is required to save verified data to cloud.' };
    }

    const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
    const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(dbId)}/documents:commit`;

    const writes: Array<Record<string, unknown>> = [];
    for (const p of profiles) {
      const cleanId = (p.id || '').trim();
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) continue;
      const minecraftName = (p.minecraftName || '').trim().slice(0, 32);
      const discordId = (p.discordId || '').trim().slice(0, 128);
      const discordUsername = (p.discordUsername || '').trim().slice(0, 80);
      if (minecraftName.length < 2 || !discordId || !discordUsername) continue;

      const docName = `projects/${firebaseConfig.projectId}/databases/${dbId}/documents/verified_players/${cleanId}`;
      const nowIso = new Date().toISOString();
      const verifiedAt =
        p.verifiedAt && p.verifiedAt.trim().length >= 10 ? p.verifiedAt.trim().slice(0, 40) : nowIso;
      const updatedAt =
        p.updatedAt && p.updatedAt.trim().length >= 10 ? p.updatedAt.trim().slice(0, 40) : verifiedAt;

      const fields: Record<string, unknown> = {
        id: { stringValue: cleanId },
        minecraftName: { stringValue: minecraftName },
        minecraftUuid: { stringValue: (p.minecraftUuid || '').trim().slice(0, 64) },
        edition: { stringValue: p.edition === 'bedrock' ? 'bedrock' : 'java' },
        discordId: { stringValue: discordId },
        discordUsername: { stringValue: discordUsername },
        discordGlobalName: {
          stringValue: (p.discordGlobalName || discordUsername).trim().slice(0, 100),
        },
        discordAvatarUrl: {
          stringValue: (p.discordAvatarUrl || 'https://cdn.discordapp.com/embed/avatars/0.png')
            .trim()
            .slice(0, 400),
        },
        verifiedAt: { stringValue: verifiedAt },
        updatedAt: { stringValue: updatedAt },
        bio: { stringValue: (p.bio || '').trim().slice(0, 220) },
        favoriteMode: {
          stringValue: (p.favoriteMode || 'Survival SMP').trim().slice(0, 60),
        },
        clan: { stringValue: (p.clan || '').trim().slice(0, 48) },
        playstyleTag: {
          stringValue: (p.playstyleTag || 'Verified Member').trim().slice(0, 40),
        },
        savedBy: { stringValue: uid.slice(0, 128) },
      };

      if (
        p.authMethod === 'discord_oauth' ||
        p.authMethod === 'discord_lookup' ||
        p.authMethod === 'google'
      ) {
        fields.authMethod = { stringValue: p.authMethod };
      }
      if (typeof p.discordServerVerified === 'boolean') {
        fields.discordServerVerified = { booleanValue: p.discordServerVerified };
      }
      if (p.discordSyncedNickname) {
        fields.discordSyncedNickname = {
          stringValue: p.discordSyncedNickname.trim().slice(0, 64),
        };
      }
      if (
        p.discordNicknameSyncStatus === 'synced' ||
        p.discordNicknameSyncStatus === 'skipped' ||
        p.discordNicknameSyncStatus === 'failed'
      ) {
        fields.discordNicknameSyncStatus = { stringValue: p.discordNicknameSyncStatus };
      }
      if (p.discordNicknameSyncNote) {
        fields.discordNicknameSyncNote = {
          stringValue: p.discordNicknameSyncNote.trim().slice(0, 300),
        };
      }

      writes.push({
        update: {
          name: docName,
          fields,
        },
        updateTransforms: [
          {
            fieldPath: 'savedAt',
            setToServerValue: 'REQUEST_TIME',
          },
        ],
      });

      recentlyUnverifiedIdentifiers.delete(cleanId.toLowerCase());
      recentlyUnverifiedIdentifiers.delete(minecraftName.toLowerCase());
      recentlyUnverifiedIdentifiers.delete(discordId.toLowerCase());
    }

    try {
      for (let i = 0; i < writes.length; i += 400) {
        const chunk = writes.slice(i, i + 400);
        const resp = await fetch(commitUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ writes: chunk }),
        });
        if (!resp.ok) {
          let msg = `Firestore returned HTTP ${resp.status}`;
          try {
            const errJson = (await resp.json()) as { error?: { message?: string } };
            if (errJson?.error?.message) msg = errJson.error.message;
          } catch {
            // keep default
          }
          return { ok: false, error: msg };
        }
      }
      return { ok: true, savedCount: writes.length };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save verified profiles to Firestore.',
      };
    }
  }

  async function deleteVerifiedPlayerFromFirestoreRest(
    idToken: string,
    profileId: string,
    extraIdentifiers: string[] = []
  ): Promise<{ ok: boolean; error?: string }> {
    const cleanId = (profileId || '').trim();
    if (cleanId) recentlyUnverifiedIdentifiers.add(cleanId.toLowerCase());
    for (const extra of extraIdentifiers) {
      const cleanExtra = (extra || '').trim().toLowerCase();
      if (cleanExtra) recentlyUnverifiedIdentifiers.add(cleanExtra);
    }

    if (!firebaseConfig.projectId || !idToken || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) {
      return { ok: false, error: 'Missing project config or valid profile ID.' };
    }
    try {
      const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
      const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseConfig.projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/verified_players/${encodeURIComponent(
        cleanId
      )}`;
      const resp = await fetch(docUrl, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (resp.ok || resp.status === 404) {
        return { ok: true };
      }
      return { ok: false, error: `Firestore delete returned HTTP ${resp.status}` };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Network error deleting verified user from Firestore.',
      };
    }
  }

  async function hydrateVerifiedPlayersFromFirestore(
    adminIdToken?: string,
    force = false
  ): Promise<{ ok: boolean; added: number; updated: number; total: number; error?: string }> {
    if (!force) {
      if (verifiedPlayersHydratedOk) {
        return { ok: true, added: 0, updated: 0, total: getAllVerifiedProfiles().length };
      }
      if (lastVerifiedHydrateAttemptAt > 0 && Date.now() - lastVerifiedHydrateAttemptAt < 15_000) {
        return { ok: false, added: 0, updated: 0, total: getAllVerifiedProfiles().length };
      }
    }

    if (verifiedHydrationPromise && !force) {
      return verifiedHydrationPromise;
    }

    verifiedHydrationPromise = (async () => {
      lastVerifiedHydrateAttemptAt = Date.now();
      const remoteProfiles = await readVerifiedPlayersFromFirestoreRest(adminIdToken);
      if (remoteProfiles === null) {
        return {
          ok: false,
          added: 0,
          updated: 0,
          total: getAllVerifiedProfiles().length,
          error: 'Could not read verified_players collection from Firestore.',
        };
      }
      verifiedPlayersHydratedOk = true;
      const merged = mergeVerifiedProfilesFromRemote(remoteProfiles, {
        removedIdentifiers: Array.from(recentlyUnverifiedIdentifiers),
      });
      return { ok: true, ...merged };
    })();

    try {
      return await verifiedHydrationPromise;
    } finally {
      verifiedHydrationPromise = null;
    }
  }

  void hydrateVerifiedPlayersFromFirestore(undefined, false);

  async function readApplicationAsAdmin(
    idToken: string,
    applicationId: string
  ): Promise<{
    id: string;
    fullName: string;
    youtubeHandle: string;
    programTitle: string;
    status: string;
    publicApplicantNotes: string;
    discordHandle: string;
    discordUserId: string;
  } | null> {
    try {
      const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseConfig.projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/applications/${encodeURIComponent(
        applicationId
      )}`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!resp.ok) return null;
      const docJson = (await resp.json()) as {
        fields?: Record<string, Record<string, unknown>>;
      };
      const f = docJson.fields;
      if (!f) return null;
      return {
        id: String(parseFirestoreField(f.id) || applicationId),
        fullName: String(parseFirestoreField(f.fullName) || ''),
        youtubeHandle: String(parseFirestoreField(f.youtubeHandle) || ''),
        programTitle: String(parseFirestoreField(f.programTitle) || 'Moderator'),
        status: String(parseFirestoreField(f.status) || 'Submitted'),
        publicApplicantNotes: String(parseFirestoreField(f.publicApplicantNotes) || ''),
        discordHandle: String(parseFirestoreField(f.discordHandle) || ''),
        discordUserId: String(parseFirestoreField(f.discordUserId) || ''),
      };
    } catch {
      return null;
    }
  }

  async function resolveApplicantDiscordUserId(params: {
    botToken: string;
    recipientUserId?: string;
    discordHandle?: string;
  }): Promise<{
    userId: string | null;
    resolvedFromHandle: boolean;
    guildName?: string;
    error?: string;
  }> {
    const explicitId = (params.recipientUserId || '').trim();
    if (/^\d{15,24}$/.test(explicitId)) {
      return { userId: explicitId, resolvedFromHandle: false };
    }

    const rawHandle = (params.discordHandle || '').trim();
    const cleanedHandle = rawHandle.replace(/^@/, '').trim();
    if (/^\d{15,24}$/.test(cleanedHandle)) {
      return { userId: cleanedHandle, resolvedFromHandle: true };
    }

    if (!cleanedHandle) {
      return {
        userId: null,
        resolvedFromHandle: false,
        error:
          'No Discord User ID or Discord Username is saved on this application. Enter the applicant’s 15–24 digit Discord User ID first.',
      };
    }

    const [baseName, discriminator] = cleanedHandle.split('#');
    const searchName = (baseName || cleanedHandle).trim().toLowerCase();
    if (!searchName || !params.botToken) {
      return {
        userId: null,
        resolvedFromHandle: false,
        error: 'Unable to look up Discord username without an active Discord Bot Token.',
      };
    }

    try {
      const guildsResp = await fetch('https://discord.com/api/v10/users/@me/guilds?limit=20', {
        headers: { Authorization: `Bot ${params.botToken}` },
      });
      if (!guildsResp.ok) {
        return {
          userId: null,
          resolvedFromHandle: false,
          error: `Could not auto-resolve "@${cleanedHandle}" (enter the applicant's 15–24 digit Discord User ID directly).`,
        };
      }
      const guilds = (await guildsResp.json()) as Array<{ id: string; name: string }>;
      if (!Array.isArray(guilds) || guilds.length === 0) {
        return {
          userId: null,
          resolvedFromHandle: false,
          error: `Bot is not in any Discord servers yet to match "@${cleanedHandle}". Invite the bot to your server or enter the applicant's numeric Discord User ID.`,
        };
      }

      for (const guild of guilds.slice(0, 12)) {
        const searchUrl = `https://discord.com/api/v10/guilds/${encodeURIComponent(
          guild.id
        )}/members/search?query=${encodeURIComponent(baseName || cleanedHandle)}&limit=10`;
        const searchResp = await fetch(searchUrl, {
          headers: { Authorization: `Bot ${params.botToken}` },
        });
        if (!searchResp.ok) continue;
        const members = (await searchResp.json()) as Array<{
          nick?: string | null;
          user?: {
            id: string;
            username: string;
            global_name?: string | null;
            discriminator?: string;
          };
        }>;
        if (!Array.isArray(members)) continue;

        const match = members.find((m) => {
          const u = m.user;
          if (!u) return false;
          const uname = (u.username || '').toLowerCase();
          const gname = (u.global_name || '').toLowerCase();
          const nick = (m.nick || '').toLowerCase();
          if (discriminator && u.discriminator) {
            return uname === searchName && u.discriminator === discriminator;
          }
          return uname === searchName || gname === searchName || nick === searchName;
        });

        if (match?.user?.id) {
          return {
            userId: match.user.id,
            resolvedFromHandle: true,
            guildName: guild.name,
          };
        }
      }
    } catch {
      // ignore search errors and show guidance below
    }

    return {
      userId: null,
      resolvedFromHandle: false,
      error: `Could not find "${rawHandle}" in any server the bot shares. Ask the applicant to join your Discord server or enter their 15–24 digit Discord User ID.`,
    };
  }

  function buildApplicantStatusEmbedDetails(params: {
    channelName: string;
    applicationId: string;
    programTitle?: string;
    applicantName: string;
    youtubeHandle?: string;
    status: ApplicationStatus;
    publicApplicantNotes?: string;
    trackingUrl: string;
    defaultColor?: string;
  }) {
    const statusVisuals: Record<
      ApplicationStatus,
      { emoji: string; color: string; summary: string }
    > = {
      Submitted: {
        emoji: '🆕',
        color: params.defaultColor || '#047857',
        summary: `We have received your application for **${params.programTitle || 'Moderator'}** on **${params.channelName}**.`,
      },
      'Under Review': {
        emoji: '🔎',
        color: '#0284C7',
        summary: `Good news **${params.applicantName}** — our team is actively reviewing your **${params.programTitle || 'Moderator'}** application for **${params.channelName}**.`,
      },
      Shortlisted: {
        emoji: '⭐',
        color: '#4F46E5',
        summary: `Congratulations **${params.applicantName}**! You have been **Shortlisted** for **${params.programTitle || 'Moderator'}** at **${params.channelName}**.`,
      },
      Accepted: {
        emoji: '🎉',
        color: '#16A34A',
        summary: `Welcome to the team, **${params.applicantName}**! Your **${params.programTitle || 'Moderator'}** application for **${params.channelName}** has been **Accepted**.`,
      },
      Rejected: {
        emoji: '📩',
        color: '#E11D48',
        summary: `Thank you for applying to **${params.channelName}**, **${params.applicantName}**. After reviewing your **${params.programTitle || 'Moderator'}** application, we are unable to move forward at this time.`,
      },
    };

    const visual = statusVisuals[params.status];
    const cleanNote = (params.publicApplicantNotes || '').trim().slice(0, 800);
    const fields: Array<{ name: string; value: string; inline?: boolean }> = [
      { name: 'Application ID', value: `\`${params.applicationId}\``, inline: true },
      { name: 'Role Track', value: params.programTitle || 'Moderator', inline: true },
      { name: 'Status', value: `${visual.emoji} **${params.status}**`, inline: true },
    ];
    if (params.youtubeHandle) {
      fields.push({ name: 'YouTube Handle', value: params.youtubeHandle, inline: true });
    }
    if (cleanNote) {
      fields.push({ name: 'Note from Channel Team', value: cleanNote, inline: false });
    }
    fields.push({
      name: 'Track Live Progress & Portal DM',
      value: `${params.trackingUrl}?id=${encodeURIComponent(params.applicationId)}`,
      inline: false,
    });

    return {
      title: `${visual.emoji} Application Status: ${params.status} — ${params.channelName}`,
      description: visual.summary,
      embedColor: visual.color,
      fields,
      footerText: `${params.channelName} · Applicant Status Update`,
    };
  }

  function buildEmbedPayloadWithAttachments(params: {
    title: string;
    titleUrl?: string;
    authorName?: string;
    authorUrl?: string;
    description: string;
    embedColor?: string;
    fields?: Array<{ name: string; value: string; inline?: boolean }>;
    footerText: string;
    includeTimestamp?: boolean;
    embedImageUrl?: string;
    embedThumbnailUrl?: string;
  }): {
    embed: Record<string, unknown>;
    files: Array<{ fieldName: string; fileName: string; blob: Blob }>;
  } {
    const cleanTitleUrl = (params.titleUrl || '').trim();
    const cleanAuthorName = (params.authorName || '').trim();
    const cleanAuthorUrl = (params.authorUrl || '').trim();
    const embed: Record<string, unknown> = {
      title: params.title.slice(0, 256),
      ...(cleanTitleUrl && isValidHttpLinkUrl(cleanTitleUrl) ? { url: cleanTitleUrl.slice(0, 300) } : {}),
      ...(cleanAuthorName
        ? {
            author: {
              name: cleanAuthorName.slice(0, 120),
              ...(cleanAuthorUrl && isValidHttpLinkUrl(cleanAuthorUrl)
                ? { url: cleanAuthorUrl.slice(0, 300) }
                : {}),
            },
          }
        : {}),
      description: params.description.slice(0, 2000),
      color: hexToDiscordColor(params.embedColor),
      fields: (params.fields || []).slice(0, 10),
      footer: { text: params.footerText.slice(0, 200) },
      ...(params.includeTimestamp !== false ? { timestamp: new Date().toISOString() } : {}),
    };

    const files: Array<{ fieldName: string; fileName: string; blob: Blob }> = [];

    const rawBanner = (params.embedImageUrl ?? cachedDiscordMedia.embedImageUrl ?? '').trim();
    if (rawBanner) {
      const decodedBanner = decodeDataImageUrl(rawBanner);
      if (decodedBanner) {
        const fileName = `embed-banner.${decodedBanner.extension}`;
        embed.image = { url: `attachment://${fileName}` };
        files.push({
          fieldName: `files[${files.length}]`,
          fileName,
          blob: new Blob([new Uint8Array(decodedBanner.buffer)], { type: decodedBanner.mimeType }),
        });
      } else if (/^https?:\/\//i.test(rawBanner)) {
        embed.image = { url: rawBanner };
      }
    }

    const rawThumb = (
      params.embedThumbnailUrl ??
      cachedDiscordMedia.embedThumbnailUrl ??
      ''
    ).trim();
    if (rawThumb) {
      const decodedThumb = decodeDataImageUrl(rawThumb);
      if (decodedThumb) {
        const fileName = `embed-thumb.${decodedThumb.extension}`;
        embed.thumbnail = { url: `attachment://${fileName}` };
        files.push({
          fieldName: `files[${files.length}]`,
          fileName,
          blob: new Blob([new Uint8Array(decodedThumb.buffer)], { type: decodedThumb.mimeType }),
        });
      } else if (/^https?:\/\//i.test(rawThumb)) {
        embed.thumbnail = { url: rawThumb };
      }
    }

    return { embed, files };
  }

  async function dispatchDiscordWebhook(params: {
    webhookUrl: string;
    botUsername?: string;
    avatarUrl?: string;
    embedImageUrl?: string;
    embedThumbnailUrl?: string;
    fallbackToSavedMedia?: boolean;
    appOrigin?: string;
    mode?: 'embed_and_text' | 'embed' | 'plain';
    textContent?: string;
    mentionType?: 'none' | 'everyone' | 'here' | 'role';
    mentionRoleId?: string;
    embedColor?: string;
    authorName?: string;
    authorUrl?: string;
    title: string;
    titleUrl?: string;
    description: string;
    fields?: Array<{ name: string; value: string; inline?: boolean }>;
    footerText: string;
    includeTimestamp?: boolean;
  }): Promise<{ ok: boolean; status?: number; error?: string }> {
    const cleanUrl = params.webhookUrl.trim();
    if (!DISCORD_WEBHOOK_URL_REGEX.test(cleanUrl)) {
      return { ok: false, error: 'Invalid Discord Webhook URL format.' };
    }

    const candidateAvatar = (params.avatarUrl || cachedDiscordMedia.avatarUrl || '').trim();
    let avatarValid: string | undefined;
    if (/^https:\/\//i.test(candidateAvatar)) {
      avatarValid = candidateAvatar;
    } else if (decodeDataImageUrl(candidateAvatar)) {
      cachedDiscordMedia.avatarUrl = candidateAvatar;
      if (params.appOrigin && /^https:\/\//i.test(params.appOrigin)) {
        avatarValid = `${params.appOrigin}/api/media/discord-avatar`;
      }
    }

    const mode = params.mode || 'embed_and_text';
    const shouldSendEmbed = mode !== 'plain';
    const { embed, files } = shouldSendEmbed
      ? buildEmbedPayloadWithAttachments({
          title: params.title,
          titleUrl: params.titleUrl,
          authorName: params.authorName,
          authorUrl: params.authorUrl,
          description: params.description,
          embedColor: params.embedColor,
          fields: params.fields,
          footerText: params.footerText,
          includeTimestamp: params.includeTimestamp,
          embedImageUrl:
            params.fallbackToSavedMedia === false
              ? params.embedImageUrl || ''
              : params.embedImageUrl,
          embedThumbnailUrl:
            params.fallbackToSavedMedia === false
              ? params.embedThumbnailUrl || ''
              : params.embedThumbnailUrl,
        })
      : { embed: null, files: [] };

    if (shouldSendEmbed && embed) {
      if (!String(embed.title || '').trim()) delete embed.title;
      if (!String(embed.description || '').trim()) delete embed.description;
      if (!Array.isArray(embed.fields) || embed.fields.length === 0) delete embed.fields;
      if (!(embed.footer as { text?: string } | undefined)?.text?.trim()) delete embed.footer;
    }

    let mentionPrefix = '';
    const allowedMentions: { parse?: string[]; roles?: string[] } = { parse: [] };
    if (params.mentionType === 'everyone') {
      mentionPrefix = '@everyone';
      allowedMentions.parse = ['everyone'];
    } else if (params.mentionType === 'here') {
      mentionPrefix = '@here';
      allowedMentions.parse = ['everyone'];
    } else if (
      (params.mentionType === 'role' || (!params.mentionType && params.mentionRoleId)) &&
      params.mentionRoleId &&
      /^\d{15,24}$/.test(params.mentionRoleId)
    ) {
      mentionPrefix = `<@&${params.mentionRoleId}>`;
      allowedMentions.roles = [params.mentionRoleId];
    }

    const bodyText = (params.textContent || '').trim();
    const combinedContent =
      mode === 'plain'
        ? [
            mentionPrefix,
            params.title.trim() ? `**${params.title.trim()}**` : '',
            bodyText || params.description.trim() || '',
          ]
            .filter(Boolean)
            .join('\n')
        : mode === 'embed_and_text'
          ? [mentionPrefix, bodyText].filter(Boolean).join(' ')
          : mentionPrefix;

    const finalContent = combinedContent.trim().slice(0, 1990);

    const hasEmbed = shouldSendEmbed && hasRenderableDiscordEmbed(embed);
    if (!finalContent && !hasEmbed) {
      return {
        ok: false,
        error: 'Cannot send an empty Discord message (no text content or embed fields).',
      };
    }

    const payload: Record<string, unknown> = {
      username: (params.botUsername || DEFAULT_DISCORD_CONFIG.botUsername).slice(0, 80),
      ...(avatarValid ? { avatar_url: avatarValid } : {}),
      ...(finalContent ? { content: finalContent } : {}),
      ...(finalContent ? { allowed_mentions: allowedMentions } : {}),
      ...(hasEmbed ? { embeds: [embed] } : {}),
    };

    try {
      let resp: Response;
      if (files.length > 0) {
        const formData = new FormData();
        formData.append('payload_json', JSON.stringify(payload));
        for (const f of files) {
          formData.append(f.fieldName, f.blob, f.fileName);
        }
        resp = await fetch(cleanUrl, {
          method: 'POST',
          body: formData,
        });
      } else {
        resp = await fetch(cleanUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      }

      if (!resp.ok) {
        const text = await resp.text().catch(() => '');
        return {
          ok: false,
          status: resp.status,
          error: `Discord returned HTTP ${resp.status}${text ? `: ${text.slice(0, 140)}` : ''}`,
        };
      }
      return { ok: true, status: resp.status };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Network error calling Discord webhook.',
      };
    }
  }

  async function dispatchDiscordDmBatch(params: {
    botToken?: string;
    recipientUserIds: string;
    embedColor?: string;
    embedImageUrl?: string;
    embedThumbnailUrl?: string;
    title: string;
    description: string;
    fields?: Array<{ name: string; value: string; inline?: boolean }>;
    footerText: string;
    plainText?: boolean;
  }): Promise<{ ok: boolean; sentCount: number; failedIds?: string[]; error?: string }> {
    const botToken = getEffectiveBotToken({ inputToken: params.botToken }).token;
    if (!botToken) {
      return {
        ok: false,
        sentCount: 0,
        error:
          'Discord Bot Token is not configured. Save your Bot Token in Admin → Discord Bot first.',
      };
    }

    const ids = parseSnowflakeIds(params.recipientUserIds)
      .filter((id) => /^\d{15,24}$/.test(id))
      .slice(0, 10);
    if (ids.length === 0) {
      return {
        ok: false,
        sentCount: 0,
        error: 'No valid Discord User Snowflake IDs specified for DM delivery.',
      };
    }

    const plainTextContent = params.plainText
      ? `${params.title.trim() ? `**${params.title.trim()}**\n\n` : ''}${params.description}`.slice(
          0,
          1990
        )
      : '';

    const { embed, files } = params.plainText
      ? { embed: null, files: [] }
      : buildEmbedPayloadWithAttachments({
          title: params.title,
          description: params.description,
          embedColor: params.embedColor,
          fields: params.fields,
          footerText: params.footerText,
          embedImageUrl: params.embedImageUrl,
          embedThumbnailUrl: params.embedThumbnailUrl,
        });

    const formatDiscordDmFailure = (prefix: string, status: number, bodyText: string): string => {
      if (bodyText.includes('50007')) {
        return 'Cannot send DM to this user — they may have DMs disabled or do not share a server with your bot.';
      }
      if (bodyText.includes('10013') || status === 404) {
        return 'Unknown Discord User ID — double-check the 15–24 digit numeric Snowflake ID.';
      }
      if (status === 401) {
        return 'Discord Bot Token was rejected (401 Unauthorized). Check your saved Bot Token.';
      }
      return `${prefix} (HTTP ${status})${bodyText ? `: ${bodyText.slice(0, 120)}` : ''}`;
    };

    let sentCount = 0;
    const failedIds: string[] = [];
    let lastError = '';

    for (const userId of ids) {
      try {
        const chResp = await fetch('https://discord.com/api/v10/users/@me/channels', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bot ${botToken}`,
          },
          body: JSON.stringify({ recipient_id: userId }),
        });
        if (!chResp.ok) {
          const text = await chResp.text().catch(() => '');
          lastError = formatDiscordDmFailure('Discord DM channel open failed', chResp.status, text);
          failedIds.push(userId);
          continue;
        }
        const channelJson = (await chResp.json()) as { id?: string };
        if (!channelJson.id) {
          lastError = 'Discord did not return a DM channel ID.';
          failedIds.push(userId);
          continue;
        }

        const msgUrl = `https://discord.com/api/v10/channels/${encodeURIComponent(
          channelJson.id
        )}/messages`;

        let msgResp: Response;
        if (params.plainText) {
          msgResp = await fetch(msgUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bot ${botToken}`,
            },
            body: JSON.stringify({ content: plainTextContent }),
          });
        } else if (files.length > 0) {
          const formData = new FormData();
          formData.append('payload_json', JSON.stringify({ embeds: [embed] }));
          for (const f of files) {
            formData.append(f.fieldName, f.blob, f.fileName);
          }
          msgResp = await fetch(msgUrl, {
            method: 'POST',
            headers: {
              Authorization: `Bot ${botToken}`,
            },
            body: formData,
          });
        } else {
          msgResp = await fetch(msgUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bot ${botToken}`,
            },
            body: JSON.stringify({ embeds: [embed] }),
          });
        }

        if (!msgResp.ok) {
          const text = await msgResp.text().catch(() => '');
          lastError = formatDiscordDmFailure('Discord DM send failed', msgResp.status, text);
          failedIds.push(userId);
          continue;
        }
        sentCount += 1;
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Network error calling Discord DM API.';
        failedIds.push(userId);
      }
    }

    return sentCount > 0
      ? { ok: true, sentCount, ...(failedIds.length > 0 ? { failedIds, error: lastError } : {}) }
      : { ok: false, sentCount: 0, failedIds, error: lastError || 'Unable to deliver Discord DM.' };
  }

  function renderVerifiedTemplate(
    template: string,
    vars: {
      mention: string;
      player: string;
      discord: string;
      nickname: string;
      edition: string;
      profileUrl: string;
    }
  ): string {
    return template
      .replace(/\{MENTION\}/gi, vars.mention)
      .replace(/\{PLAYER\}/gi, vars.player)
      .replace(/\{DISCORD\}/gi, vars.discord)
      .replace(/\{NICKNAME\}/gi, vars.nickname)
      .replace(/\{EDITION\}/gi, vars.edition)
      .replace(/\{PROFILE_URL\}/gi, vars.profileUrl);
  }

  async function dispatchDiscordChannelMessageBatch(params: {
    botToken?: string;
    channelIds: string;
    mode: 'embed_and_text' | 'embed' | 'plain';
    textContent?: string;
    mentionType?: 'none' | 'everyone' | 'here' | 'role';
    mentionRoleId?: string;
    allowedUserIds?: string[];
    embedColor?: string;
    fallbackToSavedMedia?: boolean;
    embedImageUrl?: string;
    embedThumbnailUrl?: string;
    authorName?: string;
    authorUrl?: string;
    title?: string;
    titleUrl?: string;
    description?: string;
    fields?: Array<{ name: string; value: string; inline?: boolean }>;
    footerText?: string;
    includeTimestamp?: boolean;
  }): Promise<{ ok: boolean; sentCount: number; failedIds?: string[]; error?: string }> {
    const botToken = getEffectiveBotToken({ inputToken: params.botToken }).token;
    if (!botToken) {
      return {
        ok: false,
        sentCount: 0,
        error:
          'Discord Bot Token is not configured. Save your Bot Token in Admin → Discord Bot first.',
      };
    }

    const ids = parseSnowflakeIds(params.channelIds)
      .filter((id) => /^\d{15,24}$/.test(id))
      .slice(0, 5);
    if (ids.length === 0) {
      return {
        ok: false,
        sentCount: 0,
        error: 'No valid 15–24 digit Discord Channel Snowflake IDs specified.',
      };
    }

    let mentionPrefix = '';
    const allowedMentions: { parse: string[]; roles?: string[]; users?: string[] } = {
      parse: [],
    };

    if (params.mentionType === 'everyone') {
      mentionPrefix = '@everyone';
      allowedMentions.parse = ['everyone'];
    } else if (params.mentionType === 'here') {
      mentionPrefix = '@here';
      allowedMentions.parse = ['everyone'];
    } else if (params.mentionType === 'role' && params.mentionRoleId && /^\d{15,24}$/.test(params.mentionRoleId)) {
      mentionPrefix = `<@&${params.mentionRoleId}>`;
      allowedMentions.roles = [params.mentionRoleId];
    }

    const validAllowedUsers = (params.allowedUserIds || []).filter((id) => /^\d{15,24}$/.test(id));
    if (validAllowedUsers.length > 0) {
      allowedMentions.users = validAllowedUsers;
    }

    const bodyText = (params.textContent || '').trim();
    const rawCombinedContent =
      params.mode === 'plain'
        ? [mentionPrefix, params.title?.trim() ? `**${params.title.trim()}**` : '', bodyText || params.description?.trim() || '']
            .filter(Boolean)
            .join('\n')
        : params.mode === 'embed_and_text'
          ? [mentionPrefix, bodyText].filter(Boolean).join(' ')
          : mentionPrefix;

    const finalContent = rawCombinedContent.trim().slice(0, 1990);

    const shouldSendEmbed = params.mode !== 'plain';
    const { embed, files } = shouldSendEmbed
      ? buildEmbedPayloadWithAttachments({
          title: params.title || '',
          titleUrl: params.titleUrl,
          authorName: params.authorName,
          authorUrl: params.authorUrl,
          description: params.description || '',
          embedColor: params.embedColor,
          fields: params.fields,
          footerText: params.footerText || '',
          includeTimestamp: params.includeTimestamp,
          embedImageUrl: params.fallbackToSavedMedia
            ? params.embedImageUrl
            : params.embedImageUrl || '',
          embedThumbnailUrl: params.fallbackToSavedMedia
            ? params.embedThumbnailUrl
            : params.embedThumbnailUrl || '',
        })
      : { embed: null, files: [] };

    if (shouldSendEmbed && embed) {
      if (!String(embed.title || '').trim()) delete embed.title;
      if (!String(embed.description || '').trim()) delete embed.description;
      if (!Array.isArray(embed.fields) || embed.fields.length === 0) delete embed.fields;
      if (!(embed.footer as { text?: string } | undefined)?.text?.trim()) delete embed.footer;
    }

    const formatChannelFailure = (status: number, bodyText: string): string => {
      if (status === 401) {
        return 'Discord Bot Token was rejected (401 Unauthorized). Check your saved Bot Token.';
      }
      if (status === 403 || bodyText.includes('50001') || bodyText.includes('50013')) {
        return 'Discord Bot lacks View Channel, Send Messages, or Embed Links permission in that channel.';
      }
      if (status === 404 || bodyText.includes('10003')) {
        return 'Unknown Discord Channel ID — check the 15–24 digit channel ID and confirm the bot is in that server.';
      }
      return `Discord Channel API returned HTTP ${status}${bodyText ? `: ${bodyText.slice(0, 140)}` : ''}`;
    };

    let sentCount = 0;
    const failedIds: string[] = [];
    let lastError = '';

    const hasEmbed = shouldSendEmbed && hasRenderableDiscordEmbed(embed);
    if (!finalContent && !hasEmbed) {
      return {
        ok: false,
        sentCount: 0,
        error: 'Cannot send an empty Discord channel message (no text content or embed fields).',
      };
    }

    for (const channelId of ids) {
      const msgUrl = `https://discord.com/api/v10/channels/${encodeURIComponent(channelId)}/messages`;
      const payload: Record<string, unknown> = {
        ...(finalContent ? { content: finalContent } : {}),
        ...(finalContent ? { allowed_mentions: allowedMentions } : {}),
        ...(hasEmbed ? { embeds: [embed] } : {}),
      };

      try {
        let resp: Response;
        if (files.length > 0) {
          const formData = new FormData();
          formData.append('payload_json', JSON.stringify(payload));
          for (const f of files) {
            formData.append(f.fieldName, f.blob, f.fileName);
          }
          resp = await fetch(msgUrl, {
            method: 'POST',
            headers: {
              Authorization: `Bot ${botToken}`,
            },
            body: formData,
          });
        } else {
          resp = await fetch(msgUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bot ${botToken}`,
            },
            body: JSON.stringify(payload),
          });
        }

        if (!resp.ok) {
          const text = await resp.text().catch(() => '');
          lastError = formatChannelFailure(resp.status, text);
          failedIds.push(channelId);
          continue;
        }
        sentCount += 1;
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Network error calling Discord Channel API.';
        failedIds.push(channelId);
      }
    }

    return sentCount > 0
      ? { ok: true, sentCount, ...(failedIds.length > 0 ? { failedIds, error: lastError } : {}) }
      : {
          ok: false,
          sentCount: 0,
          failedIds,
          error: lastError || 'Unable to post message to Discord channel.',
        };
  }

  async function dispatchVerifiedPlayerNotification(params: {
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
    channelName?: string;
    appOrigin?: string;
  }): Promise<{
    channelResult?: { ok: boolean; error?: string };
    webhookResult?: { ok: boolean; error?: string };
    deliveryStatus: VerifiedNotifyDeliveryStatus;
  }> {
    const isDiscordUser = /^\d{15,24}$/.test(params.discordId || '');
    const editionLabel = params.edition === 'bedrock' ? 'Bedrock' : 'Java';
    const mentionStr = isDiscordUser
      ? `<@${params.discordId}>`
      : `**${params.discordGlobalName || params.discordUsername}**`;
    const vars = {
      mention: mentionStr,
      player: params.minecraftName,
      discord: params.discordUsername,
      nickname: params.discordSyncedNickname || params.discordGlobalName || params.minecraftName,
      edition: editionLabel,
      profileUrl: params.profileUrl,
    };

    const renderedText = renderVerifiedTemplate(
      params.notifyTextTemplate ??
        'Welcome {MENTION}! **{PLAYER}** has verified their Minecraft account.',
      vars
    );
    const renderedTitle = renderVerifiedTemplate(
      params.notifyEmbedTitle || '✅ Player Verified — {PLAYER}',
      vars
    );
    const embedColor = params.notifyEmbedColor || cachedDiscordRelay?.embedColor || '#047857';
    const embedDescription = `**${params.minecraftName}** linked their Minecraft (${editionLabel}) account ${
      params.authMethod === 'google'
        ? `via Google (**${params.discordUsername}**)`
        : `with Discord **@${params.discordUsername}**`
    } and published a website profile.`;
    const fields: Array<{ name: string; value: string; inline?: boolean }> = [
      { name: 'Minecraft IGN', value: params.minecraftName, inline: true },
      { name: 'Edition', value: editionLabel, inline: true },
      {
        name: params.authMethod === 'google' ? 'Verified Account' : 'Discord User',
        value: isDiscordUser
          ? `${params.discordGlobalName} (<@${params.discordId}>)`
          : `${params.discordGlobalName} (${params.discordUsername})`,
        inline: true,
      },
      ...(params.discordSyncedNickname
        ? [{ name: 'Discord Nickname', value: params.discordSyncedNickname, inline: true }]
        : []),
      { name: 'Profile Link', value: params.profileUrl, inline: false },
    ];
    const footerText = `${params.channelName || 'Tamil Ulagam SMP'} · Player Verification`;
    const cleanSkinIgn =
      params.minecraftName.replace(/^\.+/, '').replace(/[^a-zA-Z0-9_ -]/g, '').trim() || 'Steve';
    const playerSkinThumb =
      cachedDiscordMedia.embedThumbnailUrl?.trim() ||
      `https://mc-heads.net/avatar/${encodeURIComponent(cleanSkinIgn)}/128`;
    const mode = params.notifyMode || 'embed_and_text';
    const plainSummary =
      renderedText ||
      `${vars.mention} verified Minecraft (${editionLabel}) IGN **${params.minecraftName}** — ${params.profileUrl}`;
    const resolvedTextContent = mode === 'plain' ? `${plainSummary}\n${params.profileUrl}` : renderedText;

    let channelAttempted = false;
    let channelResult: { ok: boolean; error?: string } | undefined;
    if (params.channelId && /^\d{15,24}$/.test(params.channelId.trim())) {
      channelAttempted = true;
      channelResult = await dispatchDiscordChannelMessageBatch({
        channelIds: params.channelId.trim(),
        mode,
        textContent: resolvedTextContent,
        allowedUserIds: isDiscordUser ? [params.discordId] : [],
        embedColor,
        fallbackToSavedMedia: true,
        embedThumbnailUrl: playerSkinThumb,
        title: renderedTitle,
        description: embedDescription,
        fields,
        footerText,
      });
    }

    let webhookAttempted = false;
    let webhookResult: { ok: boolean; error?: string } | undefined;
    if (params.webhookEnabled !== false) {
      const activeRelay = cachedDiscordRelay?.enabled ? cachedDiscordRelay : null;
      const webhookUrl = getEffectiveWebhookUrl({ requireEnabled: true }).url;
      if (webhookUrl) {
        webhookAttempted = true;
        webhookResult = await dispatchDiscordWebhook({
          webhookUrl,
          botUsername: activeRelay?.botUsername,
          avatarUrl: activeRelay?.avatarUrl,
          appOrigin: params.appOrigin,
          mode,
          textContent: resolvedTextContent,
          embedThumbnailUrl: playerSkinThumb,
          embedColor: embedColor || activeRelay?.embedColor || '#047857',
          title: renderedTitle,
          description: embedDescription,
          fields,
          footerText,
        });
      }
    }

    const deliveryStatus = buildVerifiedNotifyDeliveryStatus({
      minecraftName: params.minecraftName,
      channelAttempted,
      channelResult,
      webhookAttempted,
      webhookResult,
    });
    if (channelAttempted || webhookAttempted) {
      lastVerifiedNotifyStatus = deliveryStatus;
      saveVerifiedNotifyStatus(deliveryStatus);
      if (!deliveryStatus.overallOk) {
        console.warn('[discord-notify] Verified player notification failed:', {
          player: deliveryStatus.minecraftName,
          channelOk: deliveryStatus.channelOk,
          channelError: deliveryStatus.channelError,
          webhookOk: deliveryStatus.webhookOk,
          webhookError: deliveryStatus.webhookError,
        });
      }
    }

    return { channelResult, webhookResult, deliveryStatus };
  }

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '4mb' }));
  app.use(cookieParser());

  const generalApiLimiter = createRateLimiter(120, 60_000);
  const pluginApiLimiter = createRateLimiter(1200, 60_000);
  const publicEmailLimiter = createRateLimiter(10, 15 * 60_000);
  app.use('/api/minecraft/', pluginApiLimiter);
  app.use('/api/', (req, res, next) => {
    if (req.path.startsWith('/minecraft/')) {
      next();
      return;
    }
    generalApiLimiter(req, res, next);
  });

  const serverStartedAt = Date.now();

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      runtime: process.env.VERCEL ? 'vercel' : 'node',
      uptimeSeconds: Math.floor((Date.now() - serverStartedAt) / 1000),
    });
  });

  app.get('/api/media/discord-avatar', (_req, res) => {
    const decoded = decodeDataImageUrl(cachedDiscordMedia.avatarUrl);
    if (!decoded) {
      res.status(404).json({ error: 'No custom uploaded bot avatar cached.' });
      return;
    }
    res.setHeader('Content-Type', decoded.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(decoded.buffer);
  });

  app.post('/api/emails/submitted', publicEmailLimiter, (req, res) => {
    const parsed = submittedEmailApiSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }

    const rendered = renderServerEmailTemplate({
      templateKey: 'submitted',
      channelName: parsed.data.channelName,
      applicantName: parsed.data.applicantName,
      applicationId: parsed.data.applicationId,
      youtubeHandle: parsed.data.youtubeHandle,
      trackingUrl: resolveTrackingUrl(req),
    });

    res.json({
      ok: true,
      templateKey: 'submitted',
      subject: rendered.subject,
      deliveryStatus: 'preview_only',
      provider: 'portal_notification',
      errorMessage: '',
    });
  });

  app.post('/api/emails/status-update', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['reviewApplications', 'manageEmails']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const parsed = statusEmailApiSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }

    const templateKey = statusToTemplateKey(parsed.data.status as ApplicationStatus);
    const rendered = renderServerEmailTemplate({
      templateKey,
      channelName: parsed.data.channelName,
      applicantName: parsed.data.applicantName,
      applicationId: parsed.data.applicationId,
      youtubeHandle: parsed.data.youtubeHandle,
      publicApplicantNotes: parsed.data.publicApplicantNotes,
      trackingUrl: resolveTrackingUrl(req),
    });

    res.json({
      ok: true,
      templateKey,
      subject: rendered.subject,
      deliveryStatus: 'preview_only',
      provider: 'portal_notification',
      errorMessage: '',
      htmlPreview: rendered.html,
    });
  });

  app.post('/api/emails/preview', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['manageEmails']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const parsed = previewEmailApiSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }

    const rendered = renderServerEmailTemplate({
      templateKey: parsed.data.templateKey,
      channelName: parsed.data.channelName,
      applicantName: parsed.data.applicantName,
      applicationId: parsed.data.applicationId,
      youtubeHandle: parsed.data.youtubeHandle,
      publicApplicantNotes: parsed.data.publicApplicantNotes,
      trackingUrl: resolveTrackingUrl(req),
    });

    res.json(rendered);
  });

  app.get('/api/discord/status', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, [
      'manageDiscord',
      'manageTeam',
      'reviewApplications',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;
    if (admin.permissions.manageDiscord) {
      await hydrateEnvConfigFromFirestore(admin.idToken, false);
    }
    const adminConfig = admin.permissions.manageDiscord
      ? await readDiscordConfigAsAdmin(admin.idToken)
      : null;
    const botInfo = getEffectiveBotToken({ storedConfig: adminConfig });
    const webhookInfo = getEffectiveWebhookUrl({ storedConfig: adminConfig });
    const envConfigured = Boolean(
      process.env.DISCORD_WEBHOOK_URL &&
        DISCORD_WEBHOOK_URL_REGEX.test(process.env.DISCORD_WEBHOOK_URL.trim())
    );
    const dmBotEnvConfigured = Boolean(
      normalizeDiscordBotToken(process.env.DISCORD_BOT_TOKEN || '')
    );
    const firestoreWebhookConfigured = Boolean(
      adminConfig?.webhookUrl && DISCORD_WEBHOOK_URL_REGEX.test(adminConfig.webhookUrl.trim())
    );
    const firestoreBotTokenConfigured = Boolean(adminConfig?.botToken?.trim());
    const dmBotConfigured = Boolean(botInfo.token);
    if (botInfo.token) {
      discordBotPresence.syncActiveTokenIfChanged(botInfo.token);
    }
    res.json({
      ok: true,
      envConfigured,
      dmBotEnvConfigured,
      firestoreWebhookConfigured,
      firestoreBotTokenConfigured,
      dmBotConfigured,
      botTokenSource: botInfo.source,
      webhookSource: webhookInfo.source,
      relayWarm: Boolean(
        (cachedDiscordRelay?.enabled && cachedDiscordRelay?.webhookUrl) || webhookInfo.url
      ),
      dmRelayWarm: Boolean(
        cachedDiscordRelay?.dmEnabled &&
          parseSnowflakeIds(cachedDiscordRelay?.dmRecipientUserIds || '').length > 0 &&
          dmBotConfigured
      ),
      firestoreEnabled: Boolean(adminConfig?.enabled ?? cachedDiscordRelay?.enabled),
      botGateway: discordBotPresence.getState(),
    });
  });

  app.post('/api/discord/media-sync', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['manageDiscord']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const parsed = discordMediaSyncApiSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }

    if (parsed.data.avatarUrl !== undefined) {
      cachedDiscordMedia.avatarUrl = parsed.data.avatarUrl;
    }
    if (parsed.data.embedImageUrl !== undefined) {
      cachedDiscordMedia.embedImageUrl = parsed.data.embedImageUrl;
    }
    if (parsed.data.embedThumbnailUrl !== undefined) {
      cachedDiscordMedia.embedThumbnailUrl = parsed.data.embedThumbnailUrl;
    }

    res.json({ ok: true });
  });

  app.post('/api/discord/bot-info', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['manageDiscord', 'manageTeam']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;
    if (admin.permissions.manageDiscord) {
      await hydrateEnvConfigFromFirestore(admin.idToken, false);
    }

    const parsed = discordBotInfoApiSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }

    const inputToken = normalizeDiscordBotToken(parsed.data.botToken || '');
    const storedConfig =
      !inputToken && !hasAdminRuntimeOverride('DISCORD_BOT_TOKEN') && admin.permissions.manageDiscord
        ? await readDiscordConfigAsAdmin(admin.idToken)
        : null;
    const resolvedBot = getEffectiveBotToken({ inputToken, storedConfig });
    const targetToken = resolvedBot.token;
    const tokenSource: 'input' | 'saved_admin' | 'server_env' =
      resolvedBot.source === 'input'
        ? 'input'
        : resolvedBot.source === 'firestore'
        ? 'saved_admin'
        : 'server_env';

    if (!targetToken) {
      res.status(400).json({
        ok: false,
        error: 'Enter a Discord Bot Token to sync bot information.',
      });
      return;
    }

    try {
      const meResp = await fetch('https://discord.com/api/v10/users/@me', {
        method: 'GET',
        headers: {
          Authorization: `Bot ${targetToken}`,
        },
      });

      if (!meResp.ok) {
        res.status(meResp.status === 401 ? 400 : 502).json({
          ok: false,
          error:
            meResp.status === 401
              ? 'Invalid Discord Bot Token (401 Unauthorized). Check the token in Discord Developer Portal → Bot.'
              : `Discord API returned HTTP ${meResp.status} while verifying bot token.`,
        });
        return;
      }

      const meJson = (await meResp.json()) as {
        id?: string;
        username?: string;
        global_name?: string | null;
        discriminator?: string;
        avatar?: string | null;
        bot?: boolean;
        verified?: boolean;
      };

      const botId = String(meJson.id || '');
      const username = String(meJson.username || 'DiscordBot');
      const displayName = String(meJson.global_name || meJson.username || 'DiscordBot');
      const discriminator = String(meJson.discriminator || '0');
      const tag =
        discriminator && discriminator !== '0' ? `${username}#${discriminator}` : username;
      const avatarHash = meJson.avatar ? String(meJson.avatar) : '';
      const avatarUrl =
        botId && avatarHash
          ? `https://cdn.discordapp.com/avatars/${encodeURIComponent(botId)}/${encodeURIComponent(
              avatarHash
            )}.png?size=256`
          : 'https://cdn.discordapp.com/embed/avatars/0.png';

      let guilds: Array<{ id: string; name: string; iconUrl: string }> = [];
      try {
        const guildsResp = await fetch('https://discord.com/api/v10/users/@me/guilds?limit=25', {
          method: 'GET',
          headers: {
            Authorization: `Bot ${targetToken}`,
          },
        });
        if (guildsResp.ok) {
          const guildsJson = (await guildsResp.json()) as Array<{
            id?: string;
            name?: string;
            icon?: string | null;
          }>;
          if (Array.isArray(guildsJson)) {
            guilds = guildsJson.slice(0, 25).map((g) => {
              const gId = String(g.id || '');
              const gIcon = g.icon ? String(g.icon) : '';
              return {
                id: gId,
                name: String(g.name || 'Discord Server'),
                iconUrl:
                  gId && gIcon
                    ? `https://cdn.discordapp.com/icons/${encodeURIComponent(
                        gId
                      )}/${encodeURIComponent(gIcon)}.png?size=64`
                    : '',
              };
            });
          }
        }
      } catch {
        // Non-fatal if guilds endpoint fails
      }

      discordBotPresence.maybeAutoConnect(targetToken);

      res.json({
        ok: true,
        botProfile: {
          id: botId,
          username,
          displayName,
          tag,
          avatarUrl,
          verified: Boolean(meJson.verified),
          guildCount: guilds.length,
          guilds,
          tokenSource,
        },
        botGateway: discordBotPresence.getState(),
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Network error connecting to Discord API to sync bot info.',
      });
    }
  });

  async function resolveBotTokenForGateway(
    adminIdToken?: string,
    overrideToken?: string,
    canReadFirestore = false
  ): Promise<string> {
    const quick = getEffectiveBotToken({ inputToken: overrideToken });
    if (quick.source === 'input' || quick.source === 'admin_runtime') {
      return quick.token;
    }
    if (canReadFirestore && adminIdToken) {
      const stored = await readDiscordConfigAsAdmin(adminIdToken);
      return getEffectiveBotToken({ inputToken: overrideToken, storedConfig: stored }).token;
    }
    return quick.token;
  }

  app.get('/api/discord/bot-status', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['manageDiscord', 'manageTeam']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;
    let storedConfig: DiscordRelayConfig | null = null;
    if (admin.permissions.manageDiscord) {
      await hydrateEnvConfigFromFirestore(admin.idToken, false);
      storedConfig = await readDiscordConfigAsAdmin(admin.idToken);
    }
    const current = discordBotPresence.getState();
    if (
      current.presence.autoConnect &&
      current.connectionState !== 'online' &&
      current.connectionState !== 'connecting'
    ) {
      const token =
        getEffectiveBotToken({ storedConfig }).token ||
        (await resolveBotTokenForGateway(
          admin.idToken,
          undefined,
          Boolean(admin.permissions.manageDiscord)
        ));
      if (token) {
        discordBotPresence.syncActiveTokenIfChanged(token);
      }
    }
    res.json({ ok: true, botGateway: discordBotPresence.getState() });
  });

  app.post('/api/discord/bot-online', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['manageDiscord']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;
    await hydrateEnvConfigFromFirestore(admin.idToken, false);
    const parsed = discordBotOnlineSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: getFirstZodError(parsed) });
      return;
    }
    const storedConfig = await readDiscordConfigAsAdmin(admin.idToken);
    const token = getEffectiveBotToken({
      inputToken: parsed.data.botToken,
      storedConfig,
    }).token;
    if (!token) {
      res.status(400).json({
        ok: false,
        error: 'Enter or save a Discord Bot Token in Admin → Discord Bot first.',
        botGateway: discordBotPresence.getState(),
      });
      return;
    }
    const botGateway = await discordBotPresence.connect(token, {
      forceReconnect: Boolean(parsed.data.forceReconnect),
      enableAutoConnect: true,
      waitForReady: true,
    });
    if (botGateway.connectionState === 'error' && botGateway.lastError) {
      res.status(400).json({ ok: false, error: botGateway.lastError, botGateway });
      return;
    }
    const persistResult = await writeDiscordBotPresenceToFirestore(
      admin.idToken,
      admin.uid,
      botGateway
    );
    res.json({
      ok: true,
      botGateway,
      persistedToFirestore: persistResult.ok,
      ...(persistResult.error ? { persistenceWarning: persistResult.error } : {}),
    });
  });

  app.post('/api/discord/bot-offline', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['manageDiscord']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;
    const parsed = discordBotOfflineSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: getFirstZodError(parsed) });
      return;
    }
    await readDiscordConfigAsAdmin(admin.idToken);
    const botGateway = discordBotPresence.disconnect({
      disableAutoConnect: parsed.data.disableAutoConnect ?? true,
    });
    const persistResult = await writeDiscordBotPresenceToFirestore(
      admin.idToken,
      admin.uid,
      botGateway
    );
    res.json({
      ok: true,
      botGateway,
      persistedToFirestore: persistResult.ok,
      ...(persistResult.error ? { persistenceWarning: persistResult.error } : {}),
    });
  });

  app.post('/api/discord/bot-status', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['manageDiscord']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;
    await hydrateEnvConfigFromFirestore(admin.idToken, false);
    const parsed = discordBotPresenceUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: getFirstZodError(parsed) });
      return;
    }
    const storedConfig = await readDiscordConfigAsAdmin(admin.idToken);
    const tokenIfOffline = getEffectiveBotToken({
      inputToken: parsed.data.botToken,
      storedConfig,
    }).token;
    const { state: botGateway, liveUpdated } = await discordBotPresence.updatePresence(
      {
        autoConnect: parsed.data.autoConnect,
        status: parsed.data.status,
        activityType: parsed.data.activityType,
        activityText: parsed.data.activityText,
        streamUrl: parsed.data.streamUrl,
      },
      tokenIfOffline
    );
    const persistResult = await writeDiscordBotPresenceToFirestore(
      admin.idToken,
      admin.uid,
      botGateway
    );
    res.json({
      ok: true,
      liveUpdated,
      botGateway,
      persistedToFirestore: persistResult.ok,
      ...(persistResult.error ? { persistenceWarning: persistResult.error } : {}),
    });
  });

  app.delete('/api/discord/bot-status/history', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['manageDiscord']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;
    await readDiscordConfigAsAdmin(admin.idToken);
    const rawIdx = req.query.index;
    const index =
      typeof rawIdx === 'string' && /^\d+$/.test(rawIdx.trim()) ? Number(rawIdx.trim()) : undefined;
    const botGateway = discordBotPresence.clearPreviousStatuses(index);
    const persistResult = await writeDiscordBotPresenceToFirestore(
      admin.idToken,
      admin.uid,
      botGateway
    );
    res.json({
      ok: true,
      botGateway,
      persistedToFirestore: persistResult.ok,
      ...(persistResult.error ? { persistenceWarning: persistResult.error } : {}),
    });
  });

  app.post('/api/discord/test', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['manageDiscord']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;

    const parsed = discordTestApiSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }

    if (parsed.data.avatarUrl !== undefined) {
      cachedDiscordMedia.avatarUrl = parsed.data.avatarUrl;
    }
    if (parsed.data.embedImageUrl !== undefined) {
      cachedDiscordMedia.embedImageUrl = parsed.data.embedImageUrl;
    }
    if (parsed.data.embedThumbnailUrl !== undefined) {
      cachedDiscordMedia.embedThumbnailUrl = parsed.data.embedThumbnailUrl;
    }

    const storedConfig = await readDiscordConfigAsAdmin(admin.idToken);
    const targetWebhook = getEffectiveWebhookUrl({
      inputUrl: parsed.data.webhookUrl,
      storedConfig,
    }).url;

    if (!targetWebhook) {
      res.status(400).json({
        error: 'Enter a valid Discord Webhook URL before sending a test alert.',
      });
      return;
    }

    const result = await dispatchDiscordWebhook({
      webhookUrl: targetWebhook,
      botUsername: parsed.data.botUsername || storedConfig?.botUsername,
      avatarUrl: parsed.data.avatarUrl || storedConfig?.avatarUrl,
      embedImageUrl: parsed.data.embedImageUrl,
      embedThumbnailUrl: parsed.data.embedThumbnailUrl,
      appOrigin: resolveAppOrigin(req),
      mentionRoleId: parsed.data.mentionRoleId ?? storedConfig?.mentionRoleId,
      embedColor: parsed.data.embedColor || storedConfig?.embedColor,
      title: `✅ Discord Webhook Connected — ${parsed.data.channelName}`,
      description: `Test alert triggered from the ${parsed.data.channelName} Owner Admin Panel.`,
      fields: [
        { name: 'Triggered By', value: admin.email || admin.uid, inline: true },
        { name: 'Admin Panel', value: `${resolveAppOrigin(req)}/admin`, inline: true },
      ],
      footerText: `${parsed.data.channelName} Recruitment Notifications`,
    });

    if (!result.ok) {
      res.status(502).json({ ok: false, error: result.error });
      return;
    }

    res.json({ ok: true, message: 'Test notification delivered to Discord!' });
  });

  app.post('/api/discord/dm-test', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['manageDiscord']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;

    const parsed = discordDmTestApiSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }

    if (parsed.data.embedImageUrl !== undefined) {
      cachedDiscordMedia.embedImageUrl = parsed.data.embedImageUrl;
    }
    if (parsed.data.embedThumbnailUrl !== undefined) {
      cachedDiscordMedia.embedThumbnailUrl = parsed.data.embedThumbnailUrl;
    }

    const storedConfig = await readDiscordConfigAsAdmin(admin.idToken);
    const recipientIds =
      parsed.data.dmRecipientUserIds?.trim() || storedConfig?.dmRecipientUserIds || '';
    const targetBotToken = getEffectiveBotToken({
      inputToken: parsed.data.botToken,
      storedConfig,
    }).token;

    if (parseSnowflakeIds(recipientIds).length === 0) {
      res.status(400).json({
        error: 'Enter at least one 15–24 digit Discord User ID before testing DM delivery.',
      });
      return;
    }

    const result = await dispatchDiscordDmBatch({
      botToken: targetBotToken,
      recipientUserIds: recipientIds,
      embedColor: storedConfig?.embedColor,
      embedImageUrl: parsed.data.embedImageUrl,
      embedThumbnailUrl: parsed.data.embedThumbnailUrl,
      title: `📩 Discord DM Relay Connected — ${parsed.data.channelName}`,
      description: `Direct Message alerts are active for ${parsed.data.channelName} recruitment updates.`,
      fields: [
        { name: 'Triggered By', value: admin.email || admin.uid, inline: true },
        { name: 'Admin Panel', value: `${resolveAppOrigin(req)}/admin`, inline: true },
      ],
      footerText: `${parsed.data.channelName} · Discord DM Test`,
    });

    if (!result.ok) {
      res.status(result.error?.includes('DISCORD_BOT_TOKEN') ? 400 : 502).json({
        ok: false,
        error: result.error,
      });
      return;
    }

    res.json({
      ok: true,
      message: `Test Discord DM delivered to ${result.sentCount} user(s)!`,
    });
  });

  app.post('/api/discord/send-custom-dm', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['manageDiscord']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;

    const parsed = discordCustomDmApiSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }

    await hydrateEnvConfigFromFirestore(admin.idToken, false);
    const storedConfig = await readDiscordConfigAsAdmin(admin.idToken);
    const targetBotToken = getEffectiveBotToken({
      inputToken: parsed.data.botToken,
      storedConfig,
    }).token;

    const isPlain = parsed.data.mode === 'plain';
    const result = await dispatchDiscordDmBatch({
      botToken: targetBotToken,
      recipientUserIds: parsed.data.recipientUserIds,
      embedColor: parsed.data.embedColor || storedConfig?.embedColor || '#15803D',
      embedImageUrl: !isPlain
        ? parsed.data.embedImageUrl?.trim() || undefined
        : undefined,
      embedThumbnailUrl: !isPlain
        ? parsed.data.embedThumbnailUrl?.trim() || undefined
        : undefined,
      title: parsed.data.title || (isPlain ? '' : `Message from ${parsed.data.channelName}`),
      description: parsed.data.message,
      footerText: parsed.data.footerText || `${parsed.data.channelName} · Staff Direct Message`,
      plainText: isPlain,
    });

    if (!result.ok) {
      res.status(result.error?.includes('Bot Token is not configured') ? 400 : 502).json({
        ok: false,
        error: result.error,
        failedIds: result.failedIds || [],
      });
      return;
    }

    const partialNote =
      result.failedIds && result.failedIds.length > 0
        ? ` (${result.failedIds.length} failed: ${result.error || 'DMs closed'})`
        : '';
    res.json({
      ok: true,
      sentCount: result.sentCount,
      failedIds: result.failedIds || [],
      message: `Custom Discord DM delivered to ${result.sentCount} user(s)!${partialNote}`,
    });
  });

  app.post('/api/discord/guild-channels', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['manageDiscord']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;

    const parsed = discordGuildChannelsSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }

    await hydrateEnvConfigFromFirestore(admin.idToken, false);
    const storedConfig = await readDiscordConfigAsAdmin(admin.idToken);
    const targetBotToken = getEffectiveBotToken({
      inputToken: parsed.data.botToken,
      storedConfig,
    }).token;

    if (!targetBotToken) {
      res.status(400).json({
        error: 'Save your Discord Bot Token first so the server can list Discord channels.',
      });
      return;
    }

    try {
      const guildsResp = await fetch('https://discord.com/api/v10/users/@me/guilds', {
        headers: { Authorization: `Bot ${targetBotToken}` },
      });
      if (!guildsResp.ok) {
        const text = await guildsResp.text().catch(() => '');
        res.status(guildsResp.status === 401 ? 401 : 502).json({
          error:
            guildsResp.status === 401
              ? 'Discord Bot Token was rejected (401 Unauthorized).'
              : `Discord guilds lookup failed (HTTP ${guildsResp.status}): ${text.slice(0, 120)}`,
        });
        return;
      }

      const guildsRaw = (await guildsResp.json()) as Array<{ id: string; name: string }>;
      const guilds = guildsRaw.map((g) => ({ id: g.id, name: g.name }));

      const requestedGuildId = parsed.data.guildId?.trim() || '';
      const activeGuildId =
        requestedGuildId && guilds.some((g) => g.id === requestedGuildId)
          ? requestedGuildId
          : guilds[0]?.id || '';

      let channels: Array<{ id: string; name: string; type: number; guildId: string }> = [];
      if (activeGuildId) {
        const chResp = await fetch(
          `https://discord.com/api/v10/guilds/${encodeURIComponent(activeGuildId)}/channels`,
          { headers: { Authorization: `Bot ${targetBotToken}` } }
        );
        if (!chResp.ok) {
          const text = await chResp.text().catch(() => '');
          res.status(502).json({
            error: `Discord channel list lookup failed (HTTP ${chResp.status}): ${text.slice(0, 120)}`,
          });
          return;
        }
        const chRaw = (await chResp.json()) as Array<{
          id: string;
          name: string;
          type: number;
          position?: number;
        }>;
        channels = chRaw
          .filter((ch) => ch.type === 0 || ch.type === 5)
          .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
          .map((ch) => ({
            id: ch.id,
            name: ch.name,
            type: ch.type,
            guildId: activeGuildId,
          }));
      }

      res.json({ ok: true, guilds, activeGuildId, channels });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch Discord server channels.',
      });
    }
  });

  app.post('/api/discord/send-channel-message', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['manageDiscord']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;

    const parsed = discordCustomChannelMessageSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }

    await hydrateEnvConfigFromFirestore(admin.idToken, false);
    const storedConfig = await readDiscordConfigAsAdmin(admin.idToken);

    const deliveryMethod = parsed.data.deliveryMethod || 'bot_channel';
    const resolvedFooter =
      parsed.data.footerText ||
      (parsed.data.mode !== 'plain' ? `${parsed.data.channelName} · Announcement` : '');
    const resolvedColor = parsed.data.embedColor || storedConfig?.embedColor || '#15803D';

    let channelSentCount = 0;
    let failedIds: string[] = [];
    let channelError = '';
    if (deliveryMethod === 'bot_channel' || deliveryMethod === 'both') {
      const targetBotToken = getEffectiveBotToken({
        inputToken: parsed.data.botToken,
        storedConfig,
      }).token;

      const result = await dispatchDiscordChannelMessageBatch({
        botToken: targetBotToken,
        channelIds: parsed.data.channelIds || '',
        mode: parsed.data.mode,
        textContent: parsed.data.textContent,
        mentionType: parsed.data.mentionType,
        mentionRoleId: parsed.data.mentionRoleId,
        embedColor: resolvedColor,
        fallbackToSavedMedia: Boolean(parsed.data.includeBanner),
        embedImageUrl:
          parsed.data.mode !== 'plain' ? parsed.data.embedImageUrl?.trim() || undefined : '',
        embedThumbnailUrl:
          parsed.data.mode !== 'plain' ? parsed.data.embedThumbnailUrl?.trim() || undefined : '',
        authorName: parsed.data.authorName,
        authorUrl: parsed.data.authorUrl,
        title: parsed.data.title,
        titleUrl: parsed.data.titleUrl,
        description: parsed.data.description,
        fields: parsed.data.fields,
        footerText: resolvedFooter,
        includeTimestamp: parsed.data.includeTimestamp,
      });

      channelSentCount = result.sentCount;
      failedIds = result.failedIds || [];
      if (!result.ok) {
        channelError = result.error || 'Failed to deliver to Discord channel.';
      }
    }

    let webhookSent = false;
    let webhookError = '';
    if (deliveryMethod === 'webhook' || deliveryMethod === 'both') {
      const targetWebhookUrl = getEffectiveWebhookUrl({
        inputUrl: parsed.data.webhookUrl,
        storedConfig,
        requireEnabled: false,
      }).url;
      if (!targetWebhookUrl) {
        webhookError =
          'No Discord Webhook URL configured. Paste a Webhook URL or save one in Bot & Webhook Setup.';
      } else {
        const whResult = await dispatchDiscordWebhook({
          webhookUrl: targetWebhookUrl,
          botUsername: parsed.data.botUsername || storedConfig?.botUsername,
          avatarUrl: parsed.data.avatarUrl || storedConfig?.avatarUrl,
          appOrigin: resolveAppOrigin(req),
          mode: parsed.data.mode,
          textContent: parsed.data.textContent,
          mentionType: parsed.data.mentionType,
          mentionRoleId: parsed.data.mentionRoleId,
          embedColor: resolvedColor,
          fallbackToSavedMedia: Boolean(parsed.data.includeBanner),
          embedImageUrl:
            parsed.data.mode !== 'plain' ? parsed.data.embedImageUrl?.trim() || undefined : '',
          embedThumbnailUrl:
            parsed.data.mode !== 'plain' ? parsed.data.embedThumbnailUrl?.trim() || undefined : '',
          authorName: parsed.data.authorName,
          authorUrl: parsed.data.authorUrl,
          title: parsed.data.title,
          titleUrl: parsed.data.titleUrl,
          description: parsed.data.description,
          fields: parsed.data.fields,
          footerText: resolvedFooter,
          includeTimestamp: parsed.data.includeTimestamp,
        });
        webhookSent = whResult.ok;
        if (!whResult.ok) {
          webhookError = whResult.error || 'Webhook delivery failed.';
        }
      }
    }

    const totalDelivered = channelSentCount + (webhookSent ? 1 : 0);
    if (totalDelivered === 0) {
      const errMsg = [channelError, webhookError].filter(Boolean).join(' · ') || 'Delivery failed.';
      const status =
        errMsg.includes('not configured') || errMsg.includes('No Discord Webhook URL') ? 400 : 502;
      res.status(status).json({
        ok: false,
        error: errMsg,
        failedIds,
      });
      return;
    }

    const parts: string[] = [];
    if (channelSentCount > 0) {
      parts.push(`posted to ${channelSentCount} Discord channel(s)`);
    }
    if (webhookSent) {
      parts.push('delivered via Discord Webhook');
    }
    const notes: string[] = [];
    if (failedIds.length > 0 && channelError) {
      notes.push(`${failedIds.length} channel failed: ${channelError}`);
    }
    if (webhookError && deliveryMethod === 'both') {
      notes.push(`webhook warning: ${webhookError}`);
    }

    res.json({
      ok: true,
      sentCount: totalDelivered,
      channelSentCount,
      webhookSent,
      failedIds,
      message: `Embedded message ${parts.join(' & ')}!${notes.length > 0 ? ` (${notes.join('; ')})` : ''}`,
    });
  });

  app.post('/api/discord/test-verified-channel', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, [
      'manageDiscord',
      'customizeSite',
      'manageTeam',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;

    const parsed = discordTestVerifiedChannelSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }

    await hydrateEnvConfigFromFirestore(admin.idToken, false);
    await readDiscordConfigAsAdmin(admin.idToken);
    const savedSettings = getVerificationSettings();
    const targetChannelId = (parsed.data.channelId || savedSettings.verifiedNotifyChannelId || '').trim();
    if (!/^\d{15,24}$/.test(targetChannelId)) {
      res.status(400).json({
        ok: false,
        error: 'Enter or select a valid 15–24 digit Discord Channel ID before sending a test.',
      });
      return;
    }

    const origin = resolveAppOrigin(req);
    const outcome = await dispatchVerifiedPlayerNotification({
      minecraftName: 'Steve_TU',
      edition: 'java',
      discordUsername: admin.email ? admin.email.split('@')[0] : 'AdminTest',
      discordGlobalName: admin.email || 'Tamil Ulagam Admin',
      discordId: '100000000000000000',
      discordSyncedNickname: 'TU | Steve_TU',
      profileUrl: `${origin}/verify?player=Steve_TU`,
      authMethod: 'discord_lookup',
      channelId: targetChannelId,
      notifyMode: parsed.data.mode || savedSettings.verifiedNotifyMode || 'embed_and_text',
      notifyTextTemplate:
        parsed.data.textTemplate ??
        savedSettings.verifiedNotifyTextTemplate ??
        'Welcome {MENTION}! **{PLAYER}** has verified their Minecraft account.',
      notifyEmbedTitle:
        parsed.data.embedTitle ??
        savedSettings.verifiedNotifyEmbedTitle ??
        '✅ Player Verified — {PLAYER}',
      notifyEmbedColor:
        parsed.data.embedColor || savedSettings.verifiedNotifyEmbedColor || '#047857',
      webhookEnabled: false,
      channelName: parsed.data.channelName,
      appOrigin: origin,
    });

    if (!outcome.channelResult?.ok) {
      res.status(outcome.channelResult?.error?.includes('Bot Token') ? 400 : 502).json({
        ok: false,
        error: outcome.channelResult?.error || 'Could not post test verified notification to channel.',
      });
      return;
    }

    res.json({
      ok: true,
      message: `Test verified player notification posted to channel #${targetChannelId}!`,
    });
  });

  app.post('/api/discord/send-team-invite-dm', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['manageTeam']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;

    const parsed = sendTeamInviteDmApiSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }

    const { inviteId, recipientUserId, channelName } = parsed.data;
    const invite = await readAdminInviteAsAdmin(admin.idToken, inviteId);
    if (!invite) {
      res.status(404).json({ ok: false, error: 'Invitation record not found.' });
      return;
    }
    if (invite.status !== 'pending') {
      res.status(400).json({
        ok: false,
        error: `Cannot send DM because this invite is already ${invite.status}.`,
      });
      return;
    }
    const expiresMs = invite.expiresAtIso ? Date.parse(invite.expiresAtIso) : 0;
    if (expiresMs && expiresMs <= Date.now()) {
      res.status(400).json({ ok: false, error: 'Cannot send DM because this invite has expired.' });
      return;
    }

    const storedConfig = admin.permissions.manageDiscord
      ? await readDiscordConfigAsAdmin(admin.idToken)
      : null;
    const targetBotToken = getEffectiveBotToken({ storedConfig }).token;

    if (!targetBotToken) {
      res.status(400).json({
        ok: false,
        error:
          'Discord Bot Token is not configured yet. Save your Bot Token in Admin → Discord Bot first.',
      });
      return;
    }

    const inviteUrl = `${resolveAppOrigin(req)}/admin?invite=${encodeURIComponent(inviteId)}`;
    const resolvedPerms = resolveAdminPermissions(invite.permissions, true);
    const grantedLabels = ADMIN_PERMISSION_META.filter((meta) => resolvedPerms[meta.key]).map(
      (meta) => meta.label
    );
    const expiryDisplay = expiresMs
      ? new Date(expiresMs).toUTCString()
      : 'See Admin Portal';

    const dmResult = await dispatchDiscordDmBatch({
      botToken: targetBotToken,
      recipientUserIds: recipientUserId,
      embedColor: storedConfig?.embedColor || cachedDiscordRelay?.embedColor,
      title: `🛡️ Managing Team Invite — ${channelName}`,
      description: [
        `You have been invited by **${admin.email || admin.uid}** to join the **${channelName}** Admin Team as **${invite.roleLabel}**.`,
        invite.welcomeNote ? `\n> ${invite.welcomeNote}` : '',
        `\nSign in with Google using **${invite.invitedEmail}** and open your private one-time link below:\n${inviteUrl}`,
      ]
        .filter(Boolean)
        .join('\n'),
      fields: [
        { name: 'Assigned Role', value: invite.roleLabel, inline: true },
        { name: 'Sign-In Google Email', value: invite.invitedEmail, inline: true },
        {
          name: `Granted Permissions (${grantedLabels.length}/7)`,
          value: grantedLabels.join(' · ') || 'Standard Access',
          inline: false,
        },
        { name: 'Expires', value: expiryDisplay, inline: false },
      ],
      footerText: `${channelName} · Private One-Time Team Invite`,
    });

    if (!dmResult.ok) {
      res.status(502).json({
        ok: false,
        error:
          dmResult.error ||
          'Discord rejected the DM. Make sure the bot shares a server with that user and their DMs are open.',
      });
      return;
    }

    res.json({
      ok: true,
      message: `Team invitation sent directly via Discord DM to User ID ${recipientUserId}.`,
    });
  });

  app.post('/api/discord/send-applicant-status-dm', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['reviewApplications']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;

    const parsed = sendApplicantStatusDmApiSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }
    const data = parsed.data;

    const storedConfig = admin.permissions.manageDiscord
      ? await readDiscordConfigAsAdmin(admin.idToken)
      : null;
    const activeRelay = storedConfig || cachedDiscordRelay;
    const targetBotToken = getEffectiveBotToken({ storedConfig }).token;

    if (!targetBotToken) {
      res.status(400).json({
        ok: false,
        error:
          'Discord Bot Token is not configured yet. Save your Bot Token in Admin → Discord Bot first.',
      });
      return;
    }

    const appRecord = await readApplicationAsAdmin(admin.idToken, data.applicationId);
    const effectiveRecipientId = (data.recipientUserId || appRecord?.discordUserId || '').trim();
    const effectiveHandle = (data.discordHandle || appRecord?.discordHandle || '').trim();

    const resolvedRecipient = await resolveApplicantDiscordUserId({
      botToken: targetBotToken,
      recipientUserId: effectiveRecipientId,
      discordHandle: effectiveHandle,
    });

    if (!resolvedRecipient.userId) {
      res.status(400).json({
        ok: false,
        error: resolvedRecipient.error || 'Applicant Discord User ID is required to send a DM.',
      });
      return;
    }

    const embedDetails = buildApplicantStatusEmbedDetails({
      channelName: data.channelName,
      applicationId: data.applicationId,
      programTitle: data.programTitle || appRecord?.programTitle,
      applicantName: data.applicantName || appRecord?.fullName || 'Applicant',
      youtubeHandle: data.youtubeHandle || appRecord?.youtubeHandle,
      status: data.status as ApplicationStatus,
      publicApplicantNotes:
        data.publicApplicantNotes !== undefined
          ? data.publicApplicantNotes
          : appRecord?.publicApplicantNotes,
      trackingUrl: resolveTrackingUrl(req),
      defaultColor: activeRelay?.embedColor,
    });

    const dmResult = await dispatchDiscordDmBatch({
      botToken: targetBotToken,
      recipientUserIds: resolvedRecipient.userId,
      embedColor: embedDetails.embedColor,
      embedImageUrl: data.embedImageUrl,
      embedThumbnailUrl: data.embedThumbnailUrl,
      title: embedDetails.title,
      description: embedDetails.description,
      fields: embedDetails.fields,
      footerText: embedDetails.footerText,
    });

    if (!dmResult.ok) {
      res.status(502).json({
        ok: false,
        error:
          dmResult.error ||
          'Discord rejected the DM. Make sure the bot shares a server with the applicant and their server DMs are enabled.',
      });
      return;
    }

    res.json({
      ok: true,
      recipientUserId: resolvedRecipient.userId,
      resolvedFromHandle: resolvedRecipient.resolvedFromHandle,
      guildName: resolvedRecipient.guildName,
      message: resolvedRecipient.resolvedFromHandle
        ? `Application status (${data.status}) sent via Discord DM to ${effectiveHandle || resolvedRecipient.userId} (User ID ${resolvedRecipient.userId}).`
        : `Application status (${data.status}) sent via Discord DM to User ID ${resolvedRecipient.userId}.`,
    });
  });

  app.post('/api/discord/notify', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['manageTeam', 'reviewApplications']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const admin = authResult.caller;

    const parsed = discordNotifyApiSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }

    const data = parsed.data;
    if (data.event === 'admin_invite' && !admin.permissions.manageTeam) {
      res.status(403).json({ error: 'Managing Team permission required.' });
      return;
    }
    if (data.event === 'status_change' && !admin.permissions.reviewApplications) {
      res.status(403).json({ error: 'Application review permission required.' });
      return;
    }

    const storedConfig = admin.permissions.manageDiscord
      ? await readDiscordConfigAsAdmin(admin.idToken)
      : null;
    const activeRelay = storedConfig || cachedDiscordRelay;
    const webhookUrl = getEffectiveWebhookUrl({ storedConfig, requireEnabled: true }).url;
    const resolvedBotToken = getEffectiveBotToken({ storedConfig }).token;
    const canSendDm = Boolean(
      activeRelay?.dmEnabled && activeRelay?.dmRecipientUserIds && resolvedBotToken
    );

    if (!webhookUrl && !canSendDm) {
      res.json({ ok: true, skipped: true, reason: 'Discord notifications disabled or unconfigured.' });
      return;
    }

    if (data.event === 'status_change' && activeRelay && !activeRelay.notifyOnStatusChange) {
      res.json({ ok: true, skipped: true, reason: 'Status-change alerts disabled.' });
      return;
    }
    if (data.event === 'admin_invite' && activeRelay && !activeRelay.notifyOnAdminInvite) {
      res.json({ ok: true, skipped: true, reason: 'Admin-invite alerts disabled.' });
      return;
    }

    const title =
      data.event === 'admin_invite'
        ? `🛡️ New Admin Invite Created — ${data.channelName}`
        : `📋 Application Status Updated: ${data.status || 'Updated'}`;
    const description =
      data.event === 'admin_invite'
        ? `A team invite was generated for **${data.invitedEmail || 'team member'}** (${
            data.roleLabel || 'Reviewer'
          }).`
        : `**${data.applicantName || 'Applicant'}** (${data.youtubeHandle || ''}) moved to **${
            data.status || 'Updated'
          }**.`;

    const fields =
      data.event === 'admin_invite'
        ? [
            { name: 'Invited Email', value: data.invitedEmail || '—', inline: true },
            { name: 'Role', value: data.roleLabel || 'Moderator Reviewer', inline: true },
            { name: 'Created By', value: admin.email || admin.uid, inline: false },
          ]
        : [
            { name: 'Application ID', value: data.applicationId || '—', inline: true },
            { name: 'Program', value: data.programTitle || 'Moderator', inline: true },
            { name: 'New Status', value: data.status || '—', inline: true },
            ...(data.publicApplicantNotes
              ? [
                  {
                    name: 'Public Note',
                    value: data.publicApplicantNotes.slice(0, 300),
                    inline: false,
                  },
                ]
              : []),
          ];

    const webhookResult = webhookUrl
      ? await dispatchDiscordWebhook({
          webhookUrl,
          botUsername: activeRelay?.botUsername,
          avatarUrl: activeRelay?.avatarUrl,
          embedImageUrl: data.embedImageUrl,
          embedThumbnailUrl: data.embedThumbnailUrl,
          appOrigin: resolveAppOrigin(req),
          mentionRoleId: activeRelay?.mentionRoleId,
          embedColor: activeRelay?.embedColor,
          title,
          description,
          fields,
          footerText: `${data.channelName} · Review Alert`,
        })
      : null;

    const dmResult =
      canSendDm && activeRelay?.dmRecipientUserIds
        ? await dispatchDiscordDmBatch({
            botToken: resolvedBotToken,
            recipientUserIds: activeRelay.dmRecipientUserIds,
            embedColor: activeRelay.embedColor,
            embedImageUrl: data.embedImageUrl,
            embedThumbnailUrl: data.embedThumbnailUrl,
            title,
            description,
            fields,
            footerText: `${data.channelName} · Review Alert DM`,
          })
        : null;

    res.json({
      ok: Boolean(webhookResult?.ok || dmResult?.ok),
      error: webhookResult?.error || dmResult?.error,
    });
  });

  app.post('/api/discord/submitted', publicEmailLimiter, async (req, res) => {
    const caller = await verifyBearerToken(req);
    if (!caller || !caller.emailVerified) {
      res.status(401).json({ error: 'Verified applicant sign-in required.' });
      return;
    }

    const parsed = discordNotifyApiSchema.safeParse(req.body ?? {});
    if (!parsed.success || parsed.data.event !== 'submitted') {
      res.status(400).json({ error: 'Invalid submission notification payload.' });
      return;
    }

    const data = parsed.data;
    const activeRelay =
      cachedDiscordRelay?.enabled && cachedDiscordRelay.notifyOnSubmitted
        ? cachedDiscordRelay
        : null;
    const resolvedBotToken = getEffectiveBotToken().token;
    const canSendDm = Boolean(
      cachedDiscordRelay?.dmEnabled &&
        cachedDiscordRelay?.notifyOnSubmitted &&
        cachedDiscordRelay?.dmRecipientUserIds &&
        resolvedBotToken
    );
    const applicantDiscordId = (data.discordUserId || '').trim();
    const canSendApplicantSubmitDm = Boolean(
      /^\d{15,24}$/.test(applicantDiscordId) &&
        resolvedBotToken &&
        cachedDiscordRelay?.notifyApplicantStatusDm !== false
    );

    const webhookUrl =
      hasAdminRuntimeOverride('DISCORD_WEBHOOK_URL') || !cachedDiscordRelay || activeRelay
        ? getEffectiveWebhookUrl({
            storedConfig: activeRelay,
            requireEnabled: Boolean(cachedDiscordRelay && !activeRelay),
          }).url
        : '';
    if (!webhookUrl && !canSendDm && !canSendApplicantSubmitDm) {
      res.json({ ok: true, skipped: true, reason: 'Discord webhook/DM not active on server.' });
      return;
    }

    const title = `🆕 New ${data.programTitle || 'Moderator'} Application`;
    const description = `**${data.applicantName || 'Applicant'}** (${
      data.youtubeHandle || ''
    }) just submitted an application to **${data.channelName}**.`;
    const fields = [
      { name: 'Application ID', value: data.applicationId || '—', inline: true },
      { name: 'Role Track', value: data.programTitle || 'Moderator', inline: true },
      { name: 'Review Queue', value: `${resolveAppOrigin(req)}/admin`, inline: false },
    ];

    const webhookResult = webhookUrl
      ? await dispatchDiscordWebhook({
          webhookUrl,
          botUsername: activeRelay?.botUsername,
          avatarUrl: activeRelay?.avatarUrl,
          appOrigin: resolveAppOrigin(req),
          mentionRoleId: activeRelay?.mentionRoleId,
          embedColor: activeRelay?.embedColor,
          title,
          description,
          fields,
          footerText: `${data.channelName} · New Application`,
        })
      : null;

    const dmResult =
      canSendDm && cachedDiscordRelay?.dmRecipientUserIds
        ? await dispatchDiscordDmBatch({
            botToken: resolvedBotToken,
            recipientUserIds: cachedDiscordRelay.dmRecipientUserIds,
            embedColor: cachedDiscordRelay.embedColor,
            title,
            description,
            fields,
            footerText: `${data.channelName} · New Application DM`,
          })
        : null;

    let applicantDmResult: { ok: boolean; sentCount: number; error?: string } | null = null;
    if (canSendApplicantSubmitDm && data.applicationId) {
      const embedDetails = buildApplicantStatusEmbedDetails({
        channelName: data.channelName,
        applicationId: data.applicationId,
        programTitle: data.programTitle,
        applicantName: data.applicantName || 'Applicant',
        youtubeHandle: data.youtubeHandle,
        status: 'Submitted',
        trackingUrl: resolveTrackingUrl(req),
        defaultColor: cachedDiscordRelay?.embedColor,
      });
      applicantDmResult = await dispatchDiscordDmBatch({
        botToken: resolvedBotToken,
        recipientUserIds: applicantDiscordId,
        embedColor: embedDetails.embedColor,
        title: embedDetails.title,
        description: embedDetails.description,
        fields: embedDetails.fields,
        footerText: embedDetails.footerText,
      });
    }

    res.json({
      ok: Boolean(webhookResult?.ok || dmResult?.ok || applicantDmResult?.ok),
      applicantDmSent: Boolean(applicantDmResult?.ok),
      error: webhookResult?.error || dmResult?.error || applicantDmResult?.error,
    });
  });

  app.post('/api/discord/dm-alert', publicEmailLimiter, async (req, res) => {
    const caller = await verifyBearerToken(req);
    if (!caller || !caller.emailVerified) {
      res.status(401).json({ error: 'Verified authentication required.' });
      return;
    }

    const parsed = discordNotifyApiSchema.safeParse(req.body ?? {});
    if (!parsed.success || parsed.data.event !== 'direct_message' || !parsed.data.applicationId) {
      res.status(400).json({ error: 'Invalid direct message alert payload.' });
      return;
    }

    const appId = parsed.data.applicationId;
    let authorized = isBootstrappedAdminEmail(caller.email);
    if (!authorized) {
      try {
        const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
        const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          firebaseConfig.projectId
        )}/databases/${encodeURIComponent(dbId)}/documents/applications/${encodeURIComponent(appId)}`;
        const checkResp = await fetch(url, {
          headers: { Authorization: `Bearer ${caller.idToken}` },
        });
        authorized = checkResp.ok;
      } catch {
        authorized = false;
      }
    }
    if (!authorized) {
      res.status(403).json({ error: 'Not authorized for this application DM thread.' });
      return;
    }

    const webhookUrl = getEffectiveWebhookUrl({ requireEnabled: true }).url;
    const resolvedBotToken = getEffectiveBotToken().token;
    const canSendDm = Boolean(
      cachedDiscordRelay?.dmEnabled && cachedDiscordRelay?.dmRecipientUserIds && resolvedBotToken
    );

    if (!webhookUrl && !canSendDm) {
      res.json({ ok: true, skipped: true, reason: 'Discord alerts inactive.' });
      return;
    }

    const data = parsed.data;
    const title = `💬 New Portal DM — ${appId}`;
    const description = `**${data.applicantName || caller.email}** sent a direct message on **${
      data.channelName
    }**.`;
    const fields = [
      { name: 'Application ID', value: appId, inline: true },
      ...(data.messagePreview
        ? [{ name: 'Message Preview', value: data.messagePreview.slice(0, 300), inline: false }]
        : []),
      { name: 'Reply in Admin', value: `${resolveAppOrigin(req)}/admin`, inline: false },
    ];

    const webhookResult = webhookUrl
      ? await dispatchDiscordWebhook({
          webhookUrl,
          botUsername: cachedDiscordRelay?.botUsername,
          avatarUrl: cachedDiscordRelay?.avatarUrl,
          appOrigin: resolveAppOrigin(req),
          mentionRoleId: cachedDiscordRelay?.mentionRoleId,
          embedColor: cachedDiscordRelay?.embedColor,
          title,
          description,
          fields,
          footerText: `${data.channelName} · Applicant DM`,
        })
      : null;

    const dmResult =
      canSendDm && cachedDiscordRelay?.dmRecipientUserIds
        ? await dispatchDiscordDmBatch({
            botToken: resolvedBotToken,
            recipientUserIds: cachedDiscordRelay.dmRecipientUserIds,
            embedColor: cachedDiscordRelay.embedColor,
            title,
            description,
            fields,
            footerText: `${data.channelName} · Applicant DM Alert`,
          })
        : null;

    res.json({
      ok: Boolean(webhookResult?.ok || dmResult?.ok),
      error: webhookResult?.error || dmResult?.error,
    });
  });

  const smpStatusCache = new Map<
    string,
    { expiresAt: number; payload: Record<string, unknown> }
  >();

  function isDisallowedStatusHost(rawHost: string): boolean {
    const clean = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (!clean || clean.length > 120) return true;
    const hostOnly = clean.split(':')[0] || '';
    if (
      hostOnly === 'localhost' ||
      hostOnly.endsWith('.local') ||
      hostOnly.endsWith('.internal') ||
      hostOnly.endsWith('.localhost')
    ) {
      return true;
    }
    if (hostOnly === '::1' || hostOnly.startsWith('fe80:') || hostOnly.startsWith('fc') || hostOnly.startsWith('fd')) {
      return true;
    }
    const ipv4Match = hostOnly.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4Match) {
      const a = Number(ipv4Match[1]);
      const b = Number(ipv4Match[2]);
      if (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 100 && b >= 64 && b <= 127)
      ) {
        return true;
      }
    }
    if (!/^[a-z0-9.-]+(?::\d{1,5})?$/.test(clean)) return true;
    if (!clean.includes('.')) return true;
    return false;
  }

  app.get('/api/smp/status', createRateLimiter(60, 60_000), async (req, res) => {
    const rawAddress = String(req.query.address || '').trim();
    const rawEdition = String(req.query.edition || 'java').trim().toLowerCase();
    const edition = rawEdition === 'bedrock' ? 'bedrock' : 'java';

    if (!rawAddress || isDisallowedStatusHost(rawAddress)) {
      res.status(400).json({
        ok: false,
        error: 'Enter a valid public Minecraft server hostname or IP address (for example, play.tamilulagam.in).',
      });
      return;
    }

    const cacheKey = `${edition}:${rawAddress.toLowerCase()}`;
    const cached = smpStatusCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json(cached.payload);
      return;
    }

    const endpoint =
      edition === 'bedrock'
        ? `https://api.mcsrvstat.us/bedrock/3/${encodeURIComponent(rawAddress)}`
        : `https://api.mcsrvstat.us/3/${encodeURIComponent(rawAddress)}`;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      const upstream = await fetch(endpoint, {
        signal: controller.signal,
        headers: { 'User-Agent': 'TamilUlagamSMP-Portal/1.0' },
      });
      clearTimeout(timeout);

      if (!upstream.ok) {
        res.status(502).json({
          ok: false,
          error: 'The Minecraft status lookup service did not respond. Please try again shortly.',
        });
        return;
      }

      const data = (await upstream.json()) as {
        online?: boolean;
        hostname?: string;
        ip?: string;
        port?: number;
        version?: string;
        software?: string;
        players?: { online?: number; max?: number };
        motd?: { clean?: string[] };
      };

      const payload = {
        ok: true,
        online: Boolean(data.online),
        host: data.hostname || rawAddress,
        port: typeof data.port === 'number' ? data.port : edition === 'bedrock' ? 19132 : 25565,
        edition,
        playersOnline: typeof data.players?.online === 'number' ? data.players.online : 0,
        playersMax: typeof data.players?.max === 'number' ? data.players.max : 0,
        version: data.version ? String(data.version) : '',
        software: data.software ? String(data.software) : '',
        motd: Array.isArray(data.motd?.clean)
          ? data.motd.clean.map((line) => String(line).trim()).filter(Boolean).join(' ')
          : '',
        checkedAt: new Date().toISOString(),
      };

      smpStatusCache.set(cacheKey, { expiresAt: Date.now() + 4_500, payload });
      if (smpStatusCache.size > 100) {
        const now = Date.now();
        for (const [k, v] of smpStatusCache.entries()) {
          if (v.expiresAt <= now) smpStatusCache.delete(k);
        }
      }

      res.json(payload);
    } catch {
      res.status(502).json({
        ok: false,
        error: 'Could not reach the Minecraft status lookup service right now.',
      });
    }
  });

  registerVerificationAndOAuthRoutes(app, {
    verifyAdminWithPermission,
    getDiscordBotToken: async (adminIdToken?: string) => {
      return resolveBotTokenForGateway(adminIdToken, undefined, Boolean(adminIdToken));
    },
    verifyGoogleIdToken: async (idToken: string) => {
      const cleanToken = (idToken || '').trim();
      if (!cleanToken) return null;
      try {
        const resp = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
            firebaseConfig.apiKey
          )}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken: cleanToken }),
          }
        );
        if (!resp.ok) return null;
        const data = (await resp.json()) as {
          users?: Array<{
            localId?: string;
            email?: string;
            emailVerified?: boolean;
            displayName?: string;
            photoUrl?: string;
          }>;
        };
        const user = data.users?.[0];
        if (!user || !user.localId) return null;
        return {
          uid: user.localId,
          email: user.email || '',
          displayName: user.displayName || (user.email ? user.email.split('@')[0] : 'Google Player'),
          photoUrl: user.photoUrl || '',
        };
      } catch {
        return null;
      }
    },
    resolveGoogleUserRole: async (caller) => {
      if (isBootstrappedAdminEmail(caller.email)) {
        return 'owner';
      }
      try {
        const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
        const adminUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          firebaseConfig.projectId
        )}/databases/${encodeURIComponent(dbId)}/documents/admins/${encodeURIComponent(caller.uid)}`;
        const resp = await fetch(adminUrl, {
          headers: { Authorization: `Bearer ${caller.idToken}` },
        });
        if (resp.ok) return 'admin';
        const normalizedEmail = caller.email.trim().toLowerCase();
        if (normalizedEmail) {
          const customUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
            firebaseConfig.projectId
          )}/databases/${encodeURIComponent(dbId)}/documents/custom_admins/${encodeURIComponent(
            normalizedEmail
          )}`;
          const customResp = await fetch(customUrl, {
            headers: { Authorization: `Bearer ${caller.idToken}` },
          });
          if (customResp.ok) {
            const customJson = (await customResp.json()) as {
              fields?: Record<string, Record<string, unknown>>;
            };
            const status = String(parseFirestoreField(customJson.fields?.status) || '');
            if (status === 'active') return 'admin';
          }
        }
      } catch {
        // default player role on lookup error
      }
      return 'player';
    },
    hydrateAdminConfig: async (adminIdToken: string) => {
      await hydrateEnvConfigFromFirestore(adminIdToken, false);
    },
    saveAdminIntegrationsConfig: async (adminIdToken, adminUid, patch) => {
      const existingStore = await readEnvConfigFromFirestore(adminIdToken);
      if (!existingStore) {
        return {
          ok: false,
          error: 'Could not read existing env config from Firestore. Please retry so saved keys are not overwritten.',
        };
      }
      const nextValues: Partial<Record<AllowedEnvKey, string>> = {
        ...existingStore.values,
      };
      const runtimeUpdates: Partial<Record<AllowedEnvKey, string>> = {};
      if (patch.discordClientId !== undefined) {
        const cleanId = patch.discordClientId.trim();
        if (cleanId) {
          if (isHostEnvSet('DISCORD_CLIENT_ID') && cleanId !== (process.env.DISCORD_CLIENT_ID || '').trim()) {
            return {
              ok: false,
              error: 'DISCORD_CLIENT_ID is fixed in Server Secrets. Update it in Settings > Secrets instead.',
            };
          }
          if (!isHostEnvSet('DISCORD_CLIENT_ID')) {
            runtimeUpdates.DISCORD_CLIENT_ID = cleanId;
            nextValues.DISCORD_CLIENT_ID = cleanId;
          }
        }
      }
      if (patch.discordClientSecret !== undefined) {
        const cleanSecret = patch.discordClientSecret.trim();
        if (cleanSecret) {
          if (
            isHostEnvSet('DISCORD_CLIENT_SECRET') &&
            cleanSecret !== (process.env.DISCORD_CLIENT_SECRET || '').trim()
          ) {
            return {
              ok: false,
              error: 'DISCORD_CLIENT_SECRET is fixed in Server Secrets. Update it in Settings > Secrets instead.',
            };
          }
          if (!isHostEnvSet('DISCORD_CLIENT_SECRET')) {
            runtimeUpdates.DISCORD_CLIENT_SECRET = cleanSecret;
            nextValues.DISCORD_CLIENT_SECRET = cleanSecret;
          }
        }
      }
      let clearedGuildId = false;
      if (patch.discordGuildId !== undefined) {
        const cleanGuild = patch.discordGuildId.trim();
        if (cleanGuild) {
          runtimeUpdates.DISCORD_GUILD_ID = cleanGuild;
          nextValues.DISCORD_GUILD_ID = cleanGuild;
        } else {
          delete nextValues.DISCORD_GUILD_ID;
          clearedGuildId = true;
        }
      }
      let clearedPluginSecret = false;
      if (patch.minecraftPluginSecret !== undefined) {
        const cleanPluginSecret = patch.minecraftPluginSecret.trim();
        if (cleanPluginSecret) {
          runtimeUpdates.MINECRAFT_PLUGIN_SECRET = cleanPluginSecret;
          nextValues.MINECRAFT_PLUGIN_SECRET = cleanPluginSecret;
        } else {
          delete nextValues.MINECRAFT_PLUGIN_SECRET;
          clearedPluginSecret = true;
        }
      }

      const applied = applyRuntimeEnvUpdates(runtimeUpdates);
      if (!applied.ok) {
        return { ok: false, error: applied.error };
      }
      if (clearedGuildId) {
        clearRuntimeEnvKey('DISCORD_GUILD_ID');
      }
      if (clearedPluginSecret) {
        clearRuntimeEnvKey('MINECRAFT_PLUGIN_SECRET');
      }

      const writeRes = await writeEnvConfigToFirestore(adminIdToken, adminUid, nextValues);
      if (!writeRes.ok) {
        markRuntimeEnvPersisted(applied.updatedKeys, false);
        return writeRes;
      }
      markRuntimeEnvPersisted(applied.updatedKeys, true);
      return { ok: true };
    },
    hydrateVerifiedPlayers: hydrateVerifiedPlayersFromFirestore,
    saveVerifiedPlayersToCloud: upsertVerifiedPlayersToFirestoreRest,
    deleteVerifiedPlayerFromCloud: deleteVerifiedPlayerFromFirestoreRest,
    getLastVerifiedNotifyStatus: () => lastVerifiedNotifyStatus,
    onPlayerVerifiedWebhook: async (payload) => {
      try {
        const origin = (() => {
          try {
            return new URL(payload.profileUrl).origin;
          } catch {
            return undefined;
          }
        })();
        await dispatchVerifiedPlayerNotification({
          ...payload,
          channelName: 'Tamil Ulagam SMP',
          appOrigin: origin,
        });
      } catch (err) {
        const safeMsg = sanitizeDiscordErrorMessage(err) || 'Unexpected Discord notification error.';
        console.warn('[discord-notify] Uncaught error dispatching verified notification:', safeMsg);
        const failed = buildVerifiedNotifyDeliveryStatus({
          minecraftName: payload.minecraftName,
          channelAttempted: Boolean(payload.channelId),
          channelResult: payload.channelId ? { ok: false, error: safeMsg } : undefined,
          webhookAttempted: payload.webhookEnabled !== false,
          webhookResult: payload.webhookEnabled !== false ? { ok: false, error: safeMsg } : undefined,
        });
        lastVerifiedNotifyStatus = failed;
        saveVerifiedNotifyStatus(failed);
      }
    },
  });

  const pollVoteLimiter = createRateLimiter(30, 60_000);
  const pollVoteBodySchema = z.object({
    optionId: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9_-]{1,32}$/, 'Invalid poll option identifier.'),
  });

  function extractTrustedClientIp(req: express.Request): string {
    return (req.ip || req.socket?.remoteAddress || 'unknown').trim();
  }

  function isAllowedSameOriginRequest(req: express.Request): boolean {
    const rawOrigin =
      (typeof req.headers.origin === 'string' && req.headers.origin) ||
      (typeof req.headers.referer === 'string' && req.headers.referer) ||
      '';
    if (!rawOrigin) return false;
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(rawOrigin);
    } catch {
      return false;
    }
    const rawHost =
      (typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host']
        : req.headers.host) || '';
    const host = rawHost.split(',')[0]?.trim() || '';
    if (host && parsedOrigin.host === host) {
      return true;
    }
    const configuredOrigin = resolveAppOrigin(req);
    return Boolean(configuredOrigin && parsedOrigin.origin === configuredOrigin);
  }

  async function readPublicPollFromFirestore(pollId: string): Promise<{
    exists: boolean;
    status: string;
    question: string;
    customSlug: string;
    allowChangeVote: boolean;
    closesAtMs: number | null;
    optionIds: string[];
    optionLabels: Record<string, string>;
  } | null> {
    if (!firebaseConfig.projectId || !/^[a-zA-Z0-9_-]{1,128}$/.test(pollId)) {
      return null;
    }
    try {
      const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseConfig.projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/polls/${encodeURIComponent(pollId)}`;
      const resp = await fetch(url);
      if (resp.status === 404) {
        return {
          exists: false,
          status: '',
          question: '',
          customSlug: '',
          allowChangeVote: false,
          closesAtMs: null,
          optionIds: [],
          optionLabels: {},
        };
      }
      if (resp.status === 403) {
        return {
          exists: true,
          status: 'draft',
          question: '',
          customSlug: '',
          allowChangeVote: false,
          closesAtMs: null,
          optionIds: [],
          optionLabels: {},
        };
      }
      if (!resp.ok) return null;
      const docJson = (await resp.json()) as {
        fields?: Record<string, Record<string, unknown>>;
      };
      const f = docJson.fields;
      if (!f) return null;

      const status = String(parseFirestoreField(f.status) || '');
      const question = String(parseFirestoreField(f.question) || '').trim();
      const customSlug = String(parseFirestoreField(f.customSlug) || '').trim();
      const allowChangeVote = Boolean(parseFirestoreField(f.allowChangeVote) ?? true);
      const closesAtRaw = parseFirestoreField(f.closesAt);
      const closesAtMs =
        typeof closesAtRaw === 'string' && closesAtRaw ? Date.parse(closesAtRaw) : null;

      const optionIds: string[] = [];
      const optionLabels: Record<string, string> = {};
      const rawOptions = (
        f.options?.arrayValue as { values?: Array<Record<string, unknown>> } | undefined
      )?.values;
      if (Array.isArray(rawOptions)) {
        for (const item of rawOptions) {
          const itemFields = (
            item.mapValue as { fields?: Record<string, Record<string, unknown>> } | undefined
          )?.fields;
          const idVal = parseFirestoreField(itemFields?.id);
          const labelVal = parseFirestoreField(itemFields?.label);
          if (typeof idVal === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(idVal)) {
            optionIds.push(idVal);
            optionLabels[idVal] =
              typeof labelVal === 'string' && labelVal.trim() ? labelVal.trim() : idVal;
          }
        }
      }

      if (optionIds.length === 0) {
        const countsMap = (
          f.optionCounts?.mapValue as { fields?: Record<string, unknown> } | undefined
        )?.fields;
        if (countsMap && typeof countsMap === 'object') {
          for (const key of Object.keys(countsMap)) {
            if (/^[a-zA-Z0-9_-]{1,32}$/.test(key)) {
              optionIds.push(key);
              optionLabels[key] = key;
            }
          }
        }
      }

      return {
        exists: true,
        status,
        question,
        customSlug,
        allowChangeVote,
        closesAtMs: closesAtMs !== null && Number.isFinite(closesAtMs) ? closesAtMs : null,
        optionIds,
        optionLabels,
      };
    } catch {
      return null;
    }
  }

  const LEGACY_POLL_VOTER_COOKIE = 'tu_poll_voter';

  const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
  const RESERVED_POLL_SLUGS = new Set([
    'apply', 'track', 'status', 'admin', 'dashboard', 'verify', 'smp', 'leaderboard', 'polls',
    'api', 'login', 'logout', 'new', 'create', 'edit', 'manage',
  ]);

  function isSafePollImageSrc(raw: string): boolean {
    const val = raw.trim();
    if (!val) return true;
    if (val.startsWith('/') && !val.startsWith('//')) return true;
    if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(val)) return true;
    try {
      const parsed = new URL(val);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }

  function isSafePollActionUrl(raw: string): boolean {
    const val = raw.trim();
    if (!val) return true;
    if (val.startsWith('/') && !val.startsWith('//')) return val.length <= 300;
    try {
      const parsed = new URL(val);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }

  const serverPollOptionSchema = z.object({
    id: z.string().trim().regex(/^[a-zA-Z0-9_-]{1,32}$/, 'Invalid option ID.'),
    label: z.string().trim().min(1, 'Each option needs a label.').max(140),
    subtitle: z.string().trim().max(200).optional().default(''),
    emoji: z.string().trim().max(24).optional().default(''),
    imageUrl: z
      .string()
      .trim()
      .max(45_000, 'Option image is too large (keep under 45 KB or use a link).')
      .refine((v) => isSafePollImageSrc(v), 'Invalid option image URL.')
      .optional()
      .default(''),
    color: z.string().trim().regex(HEX_COLOR_RE, 'Option color must be a 6-digit hex code.'),
  });

  const serverPollDesignSchema = z.object({
    cardStyle: z.enum(['poster', 'glass', 'neon_frame', 'minimal']),
    optionRadius: z.enum(['sharp', 'rounded', 'pill']),
    backgroundType: z.enum(['solid', 'gradient', 'mesh', 'pattern', 'image']),
    bgColor1: z.string().trim().regex(HEX_COLOR_RE),
    bgColor2: z.string().trim().regex(HEX_COLOR_RE),
    bgPattern: z.enum(['none', 'grid', 'diagonal', 'dots']),
    bgImageUrl: z
      .string()
      .trim()
      .max(220_000)
      .refine((v) => isSafePollImageSrc(v), 'Invalid background image URL.'),
    bannerImageUrl: z
      .string()
      .trim()
      .max(180_000)
      .refine((v) => isSafePollImageSrc(v), 'Invalid banner image URL.')
      .optional()
      .default(''),
    bgOverlayOpacity: z.number().int().min(20).max(90),
    accentColor: z.string().trim().regex(HEX_COLOR_RE),
    textTone: z.enum(['auto', 'light', 'dark']),
    buttonAnimation: z.enum(['sheen_sweep', 'pulse_glow', 'slide_fill', 'bounce_pop', 'lift_3d']),
    animationSpeed: z.enum(['slow', 'normal', 'fast']),
  });

  const serverPollBodySchema = z.object({
    customSlug: z
      .string()
      .trim()
      .toLowerCase()
      .max(48)
      .refine(
        (v) => !v || (/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/.test(v) && !RESERVED_POLL_SLUGS.has(v)),
        'Custom poll link may only use lowercase letters, numbers, and hyphens.'
      )
      .optional()
      .default(''),
    category: z.string().trim().max(40).optional().default('Community Poll'),
    question: z.string().trim().min(3, 'Poll question must be at least 3 characters.').max(240),
    description: z.string().trim().max(600).optional().default(''),
    actionLinkLabel: z.string().trim().max(40).optional().default(''),
    actionLinkUrl: z
      .string()
      .trim()
      .max(300)
      .refine((v) => isSafePollActionUrl(v), 'Custom link URL must use https://, http://, or /path.')
      .optional()
      .default(''),
    options: z
      .array(serverPollOptionSchema)
      .min(2, 'A poll needs at least 2 options.')
      .max(10, 'A poll can have up to 10 options.')
      .refine((opts) => new Set(opts.map((o) => o.id)).size === opts.length, {
        message: 'Poll options must have unique IDs.',
      }),
    status: z.enum(['active', 'closed', 'draft']),
    pinned: z.boolean().optional().default(false),
    allowChangeVote: z.boolean().optional().default(true),
    resultsVisibility: z.enum(['always', 'after_vote']).optional().default('always'),
    closesAt: z.string().trim().nullable().optional().default(null),
    protectedFromDelete: z.boolean().optional().default(true),
    archived: z.boolean().optional().default(false),
    liveUpdateNote: z.string().trim().max(160).optional().default(''),
    tags: z.array(z.string().trim().min(1).max(24)).max(6).optional().default([]),
    design: serverPollDesignSchema,
  });

  const serverPollPatchSchema = z.object({
    status: z.enum(['active', 'closed', 'draft']).optional(),
    pinned: z.boolean().optional(),
    protectedFromDelete: z.boolean().optional(),
    archived: z.boolean().optional(),
    closesAt: z.string().trim().nullable().optional(),
  });

  function enrichPollWithLiveTallies(
    poll: ServerPollRecord,
    talliesMap?: Record<string, PublicPollTally>
  ): ServerPollRecord {
    const map = talliesMap || getAllPollTalliesSnapshot();
    const tally = map[poll.id];
    const optionCounts: Record<string, number> = {};
    let totalVotes = 0;
    for (const opt of poll.options) {
      const cnt = tally ? Math.max(0, Math.floor(Number(tally.optionCounts[opt.id] ?? 0) || 0)) : 0;
      optionCounts[opt.id] = cnt;
      totalVotes += cnt;
    }
    return {
      ...poll,
      optionCounts,
      totalVotes,
    };
  }

  async function readPollMetaForVoting(pollId: string): Promise<{
    id: string;
    exists: boolean;
    status: string;
    archived: boolean;
    question: string;
    customSlug: string;
    allowChangeVote: boolean;
    closesAtMs: number | null;
    optionIds: string[];
    optionLabels: Record<string, string>;
  } | null> {
    const local = getPollFromStore(pollId);
    if (local) {
      const closesAtMs = local.closesAt ? Date.parse(local.closesAt) : null;
      return {
        id: local.id,
        exists: true,
        status: local.status,
        archived: Boolean(local.archived),
        question: local.question,
        customSlug: local.customSlug,
        allowChangeVote: local.allowChangeVote,
        closesAtMs: typeof closesAtMs === 'number' && Number.isFinite(closesAtMs) ? closesAtMs : null,
        optionIds: local.options.map((o) => o.id),
        optionLabels: Object.fromEntries(local.options.map((o) => [o.id, o.label])),
      };
    }
    const remote = await readPublicPollFromFirestore(pollId);
    if (!remote) return null;
    return {
      ...remote,
      id: pollId,
      archived: false,
    };
  }

  function clearLegacyPollVoterCookie(req: express.Request, res: express.Response): void {
    if (req.cookies?.[LEGACY_POLL_VOTER_COOKIE]) {
      res.clearCookie(LEGACY_POLL_VOTER_COOKIE, { path: '/' });
    }
  }

  // Public server-store poll list (active + closed polls) enriched with live tallies
  app.get('/api/polls', (_req, res) => {
    const tallies = getAllPollTalliesSnapshot();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      storage: 'server_store',
      polls: listPublicPollsFromStore().map((p) => enrichPollWithLiveTallies(p, tallies)),
    });
  });

  app.get('/api/polls/state', async (req, res) => {
    clearLegacyPollVoterCookie(req, res);
    const clientIp = extractTrustedClientIp(req);
    const verifiedUser = req.headers.authorization?.startsWith('Bearer ')
      ? await verifyBearerToken(req)
      : null;
    if (verifiedUser?.uid) {
      recordLoginUser({
        provider: 'google',
        providerUserId: verifiedUser.uid,
        email: verifiedUser.email,
        displayName: verifiedUser.email ? verifiedUser.email.split('@')[0] : 'Google User',
        role: isBootstrappedAdminEmail(verifiedUser.email) ? 'owner' : 'player',
        lastPath: '/',
      });
    }
    const state = getPublicPollStateForVoter({
      rawClientIp: clientIp,
      userUid: verifiedUser?.uid,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      tallies: state.tallies,
      myVotes: state.myVotes,
      recentVotes: state.recentVotes,
    });
  });

  app.get('/api/polls/votes', (req, res) => {
    const rawPollId = typeof req.query.pollId === 'string' ? req.query.pollId.trim() : '';
    const lookupKey = rawPollId && /^[a-zA-Z0-9_-]{1,128}$/.test(rawPollId) ? rawPollId : null;
    const resolvedPollId = lookupKey ? getPollFromStore(lookupKey)?.id || lookupKey : null;
    const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
    const safeLimit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 50;
    const votes = getRecentPollVotesSnapshot(resolvedPollId ?? undefined, safeLimit);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      pollId: resolvedPollId,
      count: votes.length,
      votes,
    });
  });

  let activePollStreamClients = 0;
  const MAX_POLL_STREAM_CLIENTS = 250;

  app.get('/api/polls/stream', (req, res) => {
    if (activePollStreamClients >= MAX_POLL_STREAM_CLIENTS) {
      res.status(503).json({ error: 'Too many live poll connections open right now.' });
      return;
    }

    activePollStreamClients += 1;
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (eventName: string, payload: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    writeEvent('snapshot', {
      tallies: getAllPollTalliesSnapshot(),
      recentVotes: getRecentPollVotesSnapshot(undefined, 40),
      updatedAt: new Date().toISOString(),
    });

    const unsubscribe = subscribeToPollVoteUpdates((update) => {
      writeEvent('update', update);
    });

    const unsubscribePolls = subscribeToPollConfigUpdates((configEvent) => {
      writeEvent('polls_changed', configEvent);
    });

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': ping\n\n');
      }
    }, 25_000);

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      activePollStreamClients = Math.max(0, activePollStreamClients - 1);
      clearInterval(heartbeat);
      unsubscribe();
      unsubscribePolls();
    };

    req.on('close', cleanup);
    res.on('close', cleanup);
  });

  // Lookup single public poll by ID or customSlug (registered after /state, /votes, /stream)
  app.get('/api/polls/:pollId', (req, res) => {
    const key = String(req.params.pollId || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(key)) {
      res.status(400).json({ error: 'Invalid poll identifier.' });
      return;
    }
    const poll = getPollFromStore(key);
    if (!poll || (poll.status !== 'active' && poll.status !== 'closed')) {
      res.status(404).json({ error: 'Poll not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, poll: enrichPollWithLiveTallies(poll) });
  });

  // Admin server-store poll CRUD routes (verified Firebase Auth + poll permissions)
  app.get('/api/admin/polls', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['customizeSite', 'managePrograms']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const tallies = getAllPollTalliesSnapshot();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      storage: 'server_store',
      polls: listAllPollsFromStore().map((p) => enrichPollWithLiveTallies(p, tallies)),
    });
  });

  app.post('/api/admin/polls', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['customizeSite', 'managePrograms']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const parsed = serverPollBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }
    const pollId = `poll_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const closesAtIso =
      parsed.data.closesAt && Number.isFinite(Date.parse(parsed.data.closesAt))
        ? new Date(Date.parse(parsed.data.closesAt)).toISOString()
        : null;
    const result = createPollInStore({
      id: pollId,
      customSlug: parsed.data.customSlug,
      category: parsed.data.category,
      question: parsed.data.question,
      description: parsed.data.description,
      actionLinkLabel: parsed.data.actionLinkLabel,
      actionLinkUrl: parsed.data.actionLinkUrl,
      options: parsed.data.options.map((o) => ({
        id: o.id,
        label: o.label,
        subtitle: o.subtitle || '',
        emoji: o.emoji || '',
        imageUrl: o.imageUrl || '',
        color: o.color.toUpperCase(),
      })),
      status: parsed.data.status,
      pinned: parsed.data.pinned,
      allowChangeVote: parsed.data.allowChangeVote,
      resultsVisibility: parsed.data.resultsVisibility,
      closesAt: closesAtIso,
      protectedFromDelete: parsed.data.protectedFromDelete !== false,
      archived: Boolean(parsed.data.archived),
      liveUpdateNote: parsed.data.liveUpdateNote,
      tags: Array.from(new Set(parsed.data.tags)).slice(0, 6),
      design: {
        ...parsed.data.design,
        bannerImageUrl: parsed.data.design.bannerImageUrl || '',
      },
      createdBy: authResult.caller.uid,
      updatedBy: authResult.caller.uid,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    if (result.poll.status === 'active') {
      startPollSession(result.poll.id, {
        closesAtMs: closesAtIso ? Date.parse(closesAtIso) : null,
        reset: false,
      });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({ ok: true, poll: result.poll });
  });

  app.put('/api/admin/polls/:pollId', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['customizeSite', 'managePrograms']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const pollId = String(req.params.pollId || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(pollId)) {
      res.status(400).json({ error: 'Invalid poll identifier.' });
      return;
    }
    const parsed = serverPollBodySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }
    const closesAtIso =
      parsed.data.closesAt && Number.isFinite(Date.parse(parsed.data.closesAt))
        ? new Date(Date.parse(parsed.data.closesAt)).toISOString()
        : null;
    const result = updatePollInStore(
      pollId,
      {
        customSlug: parsed.data.customSlug,
        category: parsed.data.category,
        question: parsed.data.question,
        description: parsed.data.description,
        actionLinkLabel: parsed.data.actionLinkLabel,
        actionLinkUrl: parsed.data.actionLinkUrl,
        options: parsed.data.options.map((o) => ({
          id: o.id,
          label: o.label,
          subtitle: o.subtitle || '',
          emoji: o.emoji || '',
          imageUrl: o.imageUrl || '',
          color: o.color.toUpperCase(),
        })),
        status: parsed.data.status,
        pinned: parsed.data.pinned,
        allowChangeVote: parsed.data.allowChangeVote,
        resultsVisibility: parsed.data.resultsVisibility,
        closesAt: closesAtIso,
        protectedFromDelete: parsed.data.protectedFromDelete,
        archived: Boolean(parsed.data.archived),
        liveUpdateNote: parsed.data.liveUpdateNote,
        tags: Array.from(new Set(parsed.data.tags)).slice(0, 6),
        design: {
          ...parsed.data.design,
          bannerImageUrl: parsed.data.design.bannerImageUrl || '',
        },
        updatedBy: authResult.caller.uid,
      },
      authResult.caller.uid
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    if (result.poll.status === 'active' && !result.poll.archived) {
      startPollSession(pollId, {
        closesAtMs: closesAtIso ? Date.parse(closesAtIso) : null,
        reset: false,
      });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, poll: enrichPollWithLiveTallies(result.poll) });
  });

  app.post('/api/admin/polls/protect-all', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['customizeSite', 'managePrograms']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const updatedCount = protectAllPollsInStore(authResult.caller.uid);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, updatedCount });
  });

  app.patch('/api/admin/polls/:pollId', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['customizeSite', 'managePrograms']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const pollId = String(req.params.pollId || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(pollId)) {
      res.status(400).json({ error: 'Invalid poll identifier.' });
      return;
    }
    const parsed = serverPollPatchSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }
    const result = patchPollInStore(pollId, parsed.data, authResult.caller.uid);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    if (result.poll.status === 'active' && !result.poll.archived) {
      startPollSession(pollId, {
        closesAtMs: result.poll.closesAt ? Date.parse(result.poll.closesAt) : null,
        reset: false,
      });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, poll: enrichPollWithLiveTallies(result.poll) });
  });

  app.delete('/api/admin/polls/:pollId', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['customizeSite', 'managePrograms']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const pollId = String(req.params.pollId || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(pollId)) {
      res.status(400).json({ error: 'Invalid poll identifier.' });
      return;
    }
    const result = deletePollFromStore(pollId);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    resetPollVotesInStore(pollId);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, deletedId: result.deletedId });
  });

  app.post('/api/polls/:pollId/vote', pollVoteLimiter, async (req, res) => {
    if (!isAllowedSameOriginRequest(req)) {
      res.status(403).json({ error: 'Cross-origin poll voting is not permitted.' });
      return;
    }

    const pollId = String(req.params.pollId || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(pollId)) {
      res.status(400).json({ error: 'Invalid poll identifier.' });
      return;
    }

    const parsedBody = pollVoteBodySchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: getFirstZodError(parsedBody) });
      return;
    }

    const pollMeta = await readPollMetaForVoting(pollId);
    if (!pollMeta) {
      res.status(503).json({ error: 'Unable to verify poll status right now. Please try again.' });
      return;
    }
    if (!pollMeta.exists) {
      res.status(404).json({ error: 'This poll is no longer available.' });
      return;
    }
    if (pollMeta.archived) {
      res.status(400).json({ error: 'This poll is archived and no longer accepting votes.' });
      return;
    }
    if (pollMeta.status !== 'active') {
      res.status(400).json({ error: 'Voting on this poll has closed.' });
      return;
    }
    if (pollMeta.closesAtMs !== null && pollMeta.closesAtMs <= Date.now()) {
      res.status(400).json({ error: 'This poll has reached its closing time.' });
      return;
    }

    const canonicalPollId = pollMeta.id || pollId;
    clearLegacyPollVoterCookie(req, res);
    const clientIp = extractTrustedClientIp(req);
    const verifiedUser = req.headers.authorization?.startsWith('Bearer ')
      ? await verifyBearerToken(req)
      : null;

    if (verifiedUser?.uid) {
      recordLoginUser({
        provider: 'google',
        providerUserId: verifiedUser.uid,
        email: verifiedUser.email,
        displayName: verifiedUser.email ? verifiedUser.email.split('@')[0] : 'Google User',
        role: isBootstrappedAdminEmail(verifiedUser.email) ? 'owner' : 'player',
        lastPath: `/polls/${pollMeta.customSlug || canonicalPollId}`,
      });
    }

    const receiptTag = crypto
      .createHash('sha256')
      .update(`${canonicalPollId}:${verifiedUser?.uid || clientIp}`)
      .digest('hex')
      .slice(0, 4)
      .toUpperCase();

    const voterKind = verifiedUser?.uid ? 'google' : 'web';
    const voterLabel = verifiedUser?.uid
      ? `Google Member · #${receiptTag}`
      : `Web Voter · #${receiptTag}`;

    const result = castPollVote({
      pollId: canonicalPollId,
      optionId: parsedBody.data.optionId,
      identity: {
        rawClientIp: clientIp,
        userUid: verifiedUser?.uid,
        voterKind,
        voterLabel,
      },
      validOptionIds: pollMeta.optionIds,
      allowChangeVote: pollMeta.allowChangeVote,
      closesAtMs: pollMeta.closesAtMs,
      status: pollMeta.status,
    });

    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    const pollAlertCfg = getPollAlertConfig();
    if (pollAlertCfg.enabled && pollAlertCfg.notifyOnVote) {
      const origin = resolveAppOrigin(req);
      const pollSlug = pollMeta.customSlug || pollId;
      const breakdownLines = pollMeta.optionIds.slice(0, 6).map((optId) => {
        const label = pollMeta.optionLabels[optId] || optId;
        const cnt = result.optionCounts[optId] ?? 0;
        const pct = result.totalVotes > 0 ? Math.round((cnt / result.totalVotes) * 100) : 0;
        const marker = optId === parsedBody.data.optionId ? '▸ ' : '';
        return `${marker}**${label}** — ${cnt} ${cnt === 1 ? 'vote' : 'votes'} (${pct}%)`;
      });
      void dispatchPollDiscordAlert({
        eventType: 'vote',
        pollTitle: pollMeta.question || pollId,
        pollUrl: `${origin}/polls/${encodeURIComponent(pollSlug)}`,
        selectedOptionLabel: pollMeta.optionLabels[parsedBody.data.optionId] || parsedBody.data.optionId,
        totalVotes: result.totalVotes,
        voterLabel,
        actionLabel: result.changed ? 'Vote switched' : 'New vote',
        breakdownLines,
        appOrigin: origin,
      }).catch((err) => {
        console.warn('[poll-alert] Failed dispatching vote alert:', sanitizeDiscordErrorMessage(err));
      });
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  });

  app.get('/api/admin/polls/storage-status', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, [
      'customizeSite',
      'managePrograms',
      'manageDiscord',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const polls = listAllPollsFromStore();
    const tallies = getAllPollTalliesSnapshot();
    const health = inspectServerDataStores();
    const pollsHealth = health.stores.find((h) => h.id === 'polls') || null;
    const votesHealth = health.stores.find((h) => h.id === 'poll-votes') || null;

    let activeCount = 0;
    let closedCount = 0;
    let draftCount = 0;
    let archivedCount = 0;
    let protectedCount = 0;
    let totalVotes = 0;
    for (const p of polls) {
      if (p.archived) archivedCount += 1;
      if (p.status === 'active') activeCount += 1;
      else if (p.status === 'closed') closedCount += 1;
      else draftCount += 1;
      if (p.protectedFromDelete !== false) protectedCount += 1;
      totalVotes += tallies[p.id]?.totalVotes ?? 0;
    }

    const integrityOk =
      (pollsHealth ? pollsHealth.integrityOk : true) &&
      (votesHealth ? votesHealth.integrityOk : true);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      storage: 'server_store',
      integrityOk,
      pollsCount: polls.length,
      activeCount,
      closedCount,
      draftCount,
      archivedCount,
      protectedCount,
      totalVotes,
      recentEventsCount: getRecentPollVotesSnapshot(undefined, 100).length,
      pollsStore: pollsHealth
        ? {
            status: pollsHealth.status,
            hasPrimary: pollsHealth.hasPrimary,
            hasBackup: pollsHealth.hasBackup,
            sizeBytes: pollsHealth.sizeBytes,
            updatedAt: pollsHealth.updatedAt,
          }
        : null,
      votesStore: votesHealth
        ? {
            status: votesHealth.status,
            hasPrimary: votesHealth.hasPrimary,
            hasBackup: votesHealth.hasBackup,
            sizeBytes: votesHealth.sizeBytes,
            updatedAt: votesHealth.updatedAt,
          }
        : null,
    });
  });

  app.get('/api/admin/polls/supabase-status', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, [
      'customizeSite',
      'managePrograms',
      'manageDiscord',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.status(410).json({
      ok: false,
      configured: false,
      tablesReady: false,
      localVoteCount: 0,
      error: 'External database vote storage is disabled. Polls and votes now use resilient checksummed server storage.',
    });
  });

  app.post('/api/admin/polls/supabase-sync', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, [
      'customizeSite',
      'managePrograms',
      'manageDiscord',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.status(410).json({
      ok: false,
      error: 'External database vote syncing is disabled. Polls and votes are automatically persisted to server storage.',
    });
  });

  const adminPollSessionSchema = z.object({
    action: z.enum(['start', 'end', 'reset']),
    closesAtMs: z.number().finite().nullable().optional(),
  });

  app.post('/api/admin/polls/:pollId/session', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['customizeSite', 'managePrograms']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const rawPollId = String(req.params.pollId || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawPollId)) {
      res.status(400).json({ error: 'Invalid poll identifier.' });
      return;
    }
    const pollId = getPollFromStore(rawPollId)?.id || rawPollId;
    const parsedBody = adminPollSessionSchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: getFirstZodError(parsedBody) });
      return;
    }

    const { action, closesAtMs } = parsedBody.data;
    if (action === 'start') {
      const tally = startPollSession(pollId, {
        closesAtMs: closesAtMs ?? null,
        reset: false,
      });
      res.json({ ok: true, pollId, action, tally: tally || { optionCounts: {}, totalVotes: 0 } });
      return;
    }
    if (action === 'end') {
      endPollSession(pollId);
      const preserved = getAllPollTalliesSnapshot()[pollId] || { optionCounts: {}, totalVotes: 0 };
      res.json({ ok: true, pollId, action, tally: preserved });
      return;
    }
    resetPollVotesInStore(pollId);
    res.json({ ok: true, pollId, action, tally: { optionCounts: {}, totalVotes: 0 } });
  });

  const pollAlertUpdateSchema = z.object({
    enabled: z.boolean().optional(),
    deliveryMethod: z.enum(['webhook', 'channel', 'both']).optional(),
    webhookUrl: z
      .string()
      .trim()
      .max(500)
      .refine((v) => !v || POLL_DISCORD_WEBHOOK_URL_RE.test(v), {
        message: 'Enter a valid Discord Webhook URL or leave blank to keep existing.',
      })
      .optional(),
    clearWebhookUrl: z.boolean().optional(),
    channelId: z
      .string()
      .trim()
      .refine((v) => !v || /^\d{15,24}$/.test(v), {
        message: 'Poll Discord Channel ID must be a 15–24 digit numeric ID.',
      })
      .optional(),
    botUsername: z.string().trim().min(1).max(80).optional(),
    avatarUrl: z
      .string()
      .trim()
      .max(500)
      .refine((v) => !v || /^https:\/\//i.test(v), {
        message: 'Avatar URL must start with https://',
      })
      .optional(),
    mentionRoleId: z
      .string()
      .trim()
      .refine((v) => !v || /^\d{15,24}$/.test(v), {
        message: 'Mention Role ID must be a 15–24 digit numeric ID.',
      })
      .optional(),
    embedColor: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, 'Embed color must be a valid hex code like #22C55E.')
      .optional(),
    mode: z.enum(['embed_and_text', 'embed', 'plain']).optional(),
    notifyOnNewPoll: z.boolean().optional(),
    notifyOnVote: z.boolean().optional(),
    notifyOnReset: z.boolean().optional(),
    voteTextTemplate: z.string().trim().max(500).optional(),
    newPollTextTemplate: z.string().trim().max(500).optional(),
    embedTitleTemplate: z.string().trim().max(180).optional(),
  });

  async function dispatchPollDiscordAlert(params: {
    eventType: PollAlertEventType;
    pollTitle: string;
    pollUrl: string;
    selectedOptionLabel?: string;
    totalVotes?: number;
    voterLabel?: string;
    actionLabel?: string;
    breakdownLines?: string[];
    optionsList?: string[];
    appOrigin?: string;
    force?: boolean;
  }): Promise<{
    ok: boolean;
    error?: string;
    channelResult?: { ok: boolean; error?: string };
    webhookResult?: { ok: boolean; error?: string };
  }> {
    const cfg = getPollAlertConfig();
    if (!params.force && !cfg.enabled) {
      return { ok: false, error: 'Poll Discord alerts are disabled.' };
    }

    const wantWebhook = cfg.deliveryMethod === 'webhook' || cfg.deliveryMethod === 'both';
    const wantChannel = cfg.deliveryMethod === 'channel' || cfg.deliveryMethod === 'both';
    const hasWebhook = Boolean(cfg.webhookUrl && POLL_DISCORD_WEBHOOK_URL_RE.test(cfg.webhookUrl));
    const hasChannel = Boolean(cfg.channelId && /^\d{15,24}$/.test(cfg.channelId));

    const mentionText = cfg.mentionRoleId ? `<@&${cfg.mentionRoleId}>` : '';
    const templateVars = {
      poll: params.pollTitle || 'Community Poll',
      option: params.selectedOptionLabel || 'Option',
      total: params.totalVotes ?? 0,
      voter: params.voterLabel || 'Community Voter',
      url: params.pollUrl,
      action: params.actionLabel || 'New vote',
      mention: mentionText,
      options: (params.optionsList || []).join(', '),
    };

    let contentText = '';
    let title = '';
    let description = '';
    const fields: Array<{ name: string; value: string; inline?: boolean }> = [];

    if (params.eventType === 'new_poll') {
      const isLiveUpdate = templateVars.poll.startsWith('Updated Live Poll:');
      contentText = isLiveUpdate
        ? `🔄 **${templateVars.poll}**\n${params.actionLabel || ''}\n${templateVars.url}`.trim()
        : renderPollAlertTemplate(cfg.newPollTextTemplate, templateVars);
      title = isLiveUpdate
        ? `🔄 ${templateVars.poll}`.slice(0, 250)
        : `🆕 New Poll Live — ${templateVars.poll}`.slice(0, 250);
      description = params.actionLabel || 'A new community poll has just been published. Cast your vote below!';
      if (params.optionsList && params.optionsList.length > 0) {
        fields.push({
          name: 'Options',
          value: params.optionsList.slice(0, 6).map((o) => `• ${o}`).join('\n').slice(0, 1020),
          inline: false,
        });
      }
      fields.push({ name: 'Vote Link', value: params.pollUrl, inline: false });
    } else if (params.eventType === 'reset') {
      contentText = `🔄 Votes were reset to 0 for poll **${templateVars.poll}**.`;
      title = `🔄 Poll Votes Reset — ${templateVars.poll}`.slice(0, 250);
      description = 'An administrator reset all tallies on this poll back to 0.';
      fields.push({ name: 'Poll Link', value: params.pollUrl, inline: false });
    } else if (params.eventType === 'test') {
      contentText = renderPollAlertTemplate(cfg.voteTextTemplate, templateVars);
      title = `✅ Poll Alerts Connected — ${templateVars.poll}`.slice(0, 250);
      description = 'Test notification sent from your separate **Poll Alert Discord Config** in Admin → Polls Studio.';
      fields.push(
        { name: 'Selected Option', value: templateVars.option, inline: true },
        { name: 'Total Votes', value: String(templateVars.total), inline: true },
        { name: 'Poll Link', value: params.pollUrl, inline: false }
      );
    } else {
      contentText = renderPollAlertTemplate(cfg.voteTextTemplate, templateVars);
      title = renderPollAlertTemplate(cfg.embedTitleTemplate, templateVars).slice(0, 250) || `📊 Live Poll Vote — ${templateVars.poll}`.slice(0, 250);
      description =
        params.breakdownLines && params.breakdownLines.length > 0
          ? params.breakdownLines.join('\n').slice(0, 3900)
          : `**${templateVars.option}** received a vote.`;
      fields.push(
        { name: 'Action', value: templateVars.action, inline: true },
        { name: 'Voter', value: templateVars.voter, inline: true },
        { name: 'Total Votes', value: String(templateVars.total), inline: true },
        { name: 'Vote Link', value: params.pollUrl, inline: false }
      );
    }

    const footerText = `${cfg.botUsername || 'Tamil Ulagam Polls'} · Poll Alerts`;
    const mentionType: 'none' | 'role' =
      params.eventType === 'new_poll' && cfg.mentionRoleId ? 'role' : 'none';

    let webhookAttempted = false;
    let webhookResult: { ok: boolean; error?: string } | undefined;
    if (wantWebhook) {
      if (hasWebhook) {
        webhookAttempted = true;
        webhookResult = await dispatchDiscordWebhook({
          webhookUrl: cfg.webhookUrl,
          botUsername: cfg.botUsername,
          avatarUrl: cfg.avatarUrl || undefined,
          appOrigin: params.appOrigin,
          mode: cfg.mode,
          textContent: contentText,
          mentionType,
          mentionRoleId: mentionType === 'role' ? cfg.mentionRoleId : undefined,
          embedColor: cfg.embedColor,
          fallbackToSavedMedia: false,
          title,
          description,
          fields,
          footerText,
          includeTimestamp: true,
        });
      } else if (params.force) {
        webhookAttempted = true;
        webhookResult = {
          ok: false,
          error: 'No dedicated Poll Alert Webhook URL is saved yet.',
        };
      }
    }

    let channelAttempted = false;
    let channelResult: { ok: boolean; error?: string } | undefined;
    if (wantChannel) {
      if (hasChannel) {
        channelAttempted = true;
        channelResult = await dispatchDiscordChannelMessageBatch({
          channelIds: cfg.channelId,
          mode: cfg.mode,
          textContent: contentText,
          mentionType,
          mentionRoleId: mentionType === 'role' ? cfg.mentionRoleId : undefined,
          embedColor: cfg.embedColor,
          fallbackToSavedMedia: false,
          title,
          description,
          fields,
          footerText,
          includeTimestamp: true,
        });
      } else if (params.force) {
        channelAttempted = true;
        channelResult = {
          ok: false,
          error: 'No dedicated Poll Alert Discord Channel ID is saved yet.',
        };
      }
    }

    if (!webhookAttempted && !channelAttempted) {
      return {
        ok: false,
        error: 'Configure a Poll Alert Webhook URL or Discord Channel ID first.',
      };
    }

    const baseStatus = buildVerifiedNotifyDeliveryStatus({
      minecraftName: '',
      channelAttempted,
      channelResult,
      webhookAttempted,
      webhookResult,
    });
    recordPollAlertStatus({
      ...baseStatus,
      eventType: params.eventType,
      pollTitle: templateVars.poll.slice(0, 120),
    });

    const errorParts = [
      channelAttempted && !baseStatus.channelOk ? `Channel: ${baseStatus.channelError || 'failed'}` : '',
      webhookAttempted && !baseStatus.webhookOk ? `Webhook: ${baseStatus.webhookError || 'failed'}` : '',
    ].filter(Boolean);

    return {
      ok: baseStatus.overallOk,
      ...(errorParts.length > 0 ? { error: errorParts.join(' · ') } : {}),
      channelResult,
      webhookResult,
    };
  }

  app.get('/api/admin/polls/discord-config', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, [
      'customizeSite',
      'managePrograms',
      'manageDiscord',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const botTokenConfigured = Boolean(getEffectiveBotToken().token);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      config: getPollAlertAdminSnapshot(),
      botTokenConfigured,
    });
  });

  app.put('/api/admin/polls/discord-config', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, [
      'customizeSite',
      'managePrograms',
      'manageDiscord',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const parsed = pollAlertUpdateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }
    updatePollAlertConfig(parsed.data);
    res.json({
      ok: true,
      config: getPollAlertAdminSnapshot(),
      botTokenConfigured: Boolean(getEffectiveBotToken().token),
    });
  });

  app.post('/api/admin/polls/discord-config/test', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, [
      'customizeSite',
      'managePrograms',
      'manageDiscord',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    await hydrateEnvConfigFromFirestore(authResult.caller.idToken, false);
    await readDiscordConfigAsAdmin(authResult.caller.idToken);

    const origin = resolveAppOrigin(req);
    const outcome = await dispatchPollDiscordAlert({
      eventType: 'test',
      pollTitle: 'Sample Community Poll',
      pollUrl: `${origin}/polls`,
      selectedOptionLabel: 'Yes, add it!',
      totalVotes: 42,
      voterLabel: authResult.caller.email || 'Admin Test',
      actionLabel: 'Test alert',
      appOrigin: origin,
      force: true,
    });
    if (!outcome.ok) {
      res.status(outcome.error?.includes('Configure') || outcome.error?.includes('No dedicated') || outcome.error?.includes('Bot Token') ? 400 : 502).json({
        ok: false,
        error: outcome.error || 'Failed to send test poll Discord alert.',
        config: getPollAlertAdminSnapshot(),
      });
      return;
    }
    res.json({
      ok: true,
      message: 'Test poll alert delivered using your separate Poll Alert Discord Config!',
      config: getPollAlertAdminSnapshot(),
    });
  });

  const pollAnnounceSchema = z.object({
    pollId: z.string().trim().min(1).max(128).optional(),
    slug: z.string().trim().max(64).optional(),
    question: z.string().trim().min(1).max(240),
    options: z.array(z.string().trim().min(1).max(100)).max(10).optional(),
    isUpdate: z.boolean().optional(),
    updateNote: z.string().trim().max(160).optional(),
  });

  app.post('/api/admin/polls/discord-config/announce', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, [
      'customizeSite',
      'managePrograms',
      'manageDiscord',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const parsed = pollAnnounceSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: getFirstZodError(parsed) });
      return;
    }
    const cfg = getPollAlertConfig();
    if (!cfg.enabled || (!parsed.data.isUpdate && !cfg.notifyOnNewPoll)) {
      res.json({ ok: true, skipped: true });
      return;
    }
    await hydrateEnvConfigFromFirestore(authResult.caller.idToken, false);
    await readDiscordConfigAsAdmin(authResult.caller.idToken);
    const origin = resolveAppOrigin(req);
    const pathPart = parsed.data.slug || parsed.data.pollId || '';
    const pollUrl = pathPart ? `${origin}/polls/${encodeURIComponent(pathPart)}` : `${origin}/polls`;
    const isUpdate = Boolean(parsed.data.isUpdate);
    const updateNote = (parsed.data.updateNote || '').trim();
    const outcome = await dispatchPollDiscordAlert({
      eventType: 'new_poll',
      pollTitle: isUpdate ? `Updated Live Poll: ${parsed.data.question}` : parsed.data.question,
      pollUrl,
      optionsList: parsed.data.options,
      actionLabel: isUpdate
        ? updateNote
          ? `Live poll updated — ${updateNote} (all existing votes preserved)`
          : 'This live poll was just updated. Existing votes are preserved!'
        : undefined,
      appOrigin: origin,
    });
    res.json({ ok: outcome.ok, error: outcome.error, config: getPollAlertAdminSnapshot() });
  });

  app.post('/api/polls/:pollId/reset', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['customizeSite', 'managePrograms']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const rawPollId = String(req.params.pollId || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawPollId)) {
      res.status(400).json({ error: 'Invalid poll identifier.' });
      return;
    }
    const pollId = getPollFromStore(rawPollId)?.id || rawPollId;
    resetPollVotesInStore(pollId);

    const pollAlertCfg = getPollAlertConfig();
    if (pollAlertCfg.enabled && pollAlertCfg.notifyOnReset) {
      const origin = resolveAppOrigin(req);
      void readPollMetaForVoting(pollId).then((meta) => {
        const slug = meta?.customSlug || pollId;
        return dispatchPollDiscordAlert({
          eventType: 'reset',
          pollTitle: meta?.question || pollId,
          pollUrl: `${origin}/polls/${encodeURIComponent(slug)}`,
          appOrigin: origin,
        });
      }).catch((err) => {
        console.warn('[poll-alert] Failed dispatching reset alert:', sanitizeDiscordErrorMessage(err));
      });
    }

    res.json({ ok: true, pollId });
  });

  const adminPollVoteAdjustSchema = z.object({
    optionId: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9_-]{1,32}$/, 'Invalid poll option identifier.'),
    delta: z
      .number()
      .int()
      .min(-1000)
      .max(1000)
      .refine((n) => n !== 0, {
        message: 'Vote adjustment must be a non-zero integer.',
      }),
    validOptionIds: z
      .array(z.string().trim().regex(/^[a-zA-Z0-9_-]{1,32}$/))
      .min(1)
      .max(10)
      .optional(),
  });

  app.post('/api/admin/polls/:pollId/adjust-votes', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, ['customizeSite', 'managePrograms']);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const rawPollId = String(req.params.pollId || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawPollId)) {
      res.status(400).json({ error: 'Invalid poll identifier.' });
      return;
    }

    const parsedBody = adminPollVoteAdjustSchema.safeParse(req.body ?? {});
    if (!parsedBody.success) {
      res.status(400).json({ error: getFirstZodError(parsedBody) });
      return;
    }

    const { optionId, delta, validOptionIds: requestedValidOptionIds } = parsedBody.data;
    const pollMeta = await readPollMetaForVoting(rawPollId);
    const pollId = pollMeta?.id || rawPollId;

    let effectiveValidOptionIds = requestedValidOptionIds;
    if (pollMeta && pollMeta.exists && pollMeta.optionIds.length > 0) {
      if (!pollMeta.optionIds.includes(optionId)) {
        res.status(400).json({ error: 'Selected poll option is not valid for this poll.' });
        return;
      }
      effectiveValidOptionIds = pollMeta.optionIds;
    } else if (effectiveValidOptionIds && !effectiveValidOptionIds.includes(optionId)) {
      res.status(400).json({ error: 'Selected poll option is not valid.' });
      return;
    }

    const result = adjustPollOptionVotes({
      pollId,
      optionId,
      delta,
      validOptionIds: effectiveValidOptionIds,
      closesAtMs: pollMeta?.closesAtMs ?? null,
    });

    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    res.json({
      ok: true,
      pollId: result.pollId,
      optionId: result.optionId,
      appliedDelta: result.appliedDelta,
      optionCounts: result.optionCounts,
      totalVotes: result.totalVotes,
    });
  });

  function buildRedactedServerSnapshot() {
    const loginSnapshot = listLoginUsers();
    const loginUsers = loginSnapshot.users;
    const mcLeaderboard = getSyncedLeaderboard();
    const verifiedProfiles = getAllVerifiedProfiles();
    const pollAlerts = getPollAlertAdminSnapshot();

    const stores = {
      'login-users': {
        totalUsers: loginSnapshot.counts.total,
        byProvider: {
          google: loginSnapshot.counts.google,
          discord_oauth: loginSnapshot.counts.discordOAuth,
          discord_lookup: loginSnapshot.counts.discordLookup,
        },
        users: loginUsers.map((u) => ({
          id: u.id,
          provider: u.provider,
          displayName: u.displayName,
          username: u.username,
          role: u.role,
          loginCount: u.loginCount,
          firstLoginAt: u.firstLoginAt,
          lastLoginAt: u.lastLoginAt,
          lastPath: u.lastPath,
        })),
      },
      'mc-leaderboard': {
        seasonLabel: mcLeaderboard.seasonLabel,
        serverName: mcLeaderboard.serverName,
        syncedAt: mcLeaderboard.syncedAt,
        uniquePlayers: mcLeaderboard.uniquePlayers,
        categoryCounts: mcLeaderboard.categoryCounts,
        entries: mcLeaderboard.entries,
      },
      'verification-roster': {
        verifiedCount: verifiedProfiles.length,
        profiles: verifiedProfiles.map((p) => ({
          id: p.id,
          minecraftName: p.minecraftName,
          minecraftUuid: p.minecraftUuid,
          discordUsername: p.discordUsername,
          verifiedAt: p.verifiedAt,
          clan: p.clan,
          favoriteMode: p.favoriteMode,
        })),
      },
      'poll-alerts': pollAlerts,
    };

    return {
      exportedAt: new Date().toISOString(),
      sha256: computePayloadDigest(JSON.stringify(stores)),
      stores,
    };
  }

  app.get('/api/admin/datastore/health', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, [
      'customizeSite',
      'manageTeam',
      'managePrograms',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    const health = inspectServerDataStores();
    const sbStatus = await checkPortalStoreSnapshotsReady();
    res.json({
      ok: true,
      ...health,
      supabaseConfigured: sbStatus.configured,
      supabaseCloudReady: sbStatus.ready,
    });
  });

  app.post('/api/admin/datastore/verify-and-backup', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, [
      'customizeSite',
      'manageTeam',
      'managePrograms',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    const result = verifyAndUpgradeServerStores();
    const sbStatus = await checkPortalStoreSnapshotsReady();
    const supabaseMirroredKeys: string[] = [];

    if (sbStatus.ready) {
      const snapshot = buildRedactedServerSnapshot();
      const cloudEntries: Array<[string, unknown]> = [
        [
          'login-users',
          {
            totalUsers: snapshot.stores['login-users'].totalUsers,
            byProvider: snapshot.stores['login-users'].byProvider,
          },
        ],
        ['mc-leaderboard', snapshot.stores['mc-leaderboard']],
        ['poll-alerts', snapshot.stores['poll-alerts']],
      ];
      for (const [key, payload] of cloudEntries) {
        const pushRes = await pushPortalStoreSnapshotToSupabase(key, payload);
        if (pushRes.ok) {
          supabaseMirroredKeys.push(key);
        }
      }
    }

    res.json({
      ok: true,
      upgradedCount: result.upgradedCount,
      recoveredCount: result.recoveredCount,
      supabaseConfigured: sbStatus.configured,
      supabaseCloudReady: sbStatus.ready,
      supabaseMirroredKeys,
      ...result.health,
    });
  });

  app.get('/api/admin/datastore/export', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, [
      'customizeSite',
      'manageTeam',
      'managePrograms',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    const snapshot = buildRedactedServerSnapshot();
    res.json({
      ok: true,
      ...snapshot,
    });
  });

  app.get('/api/admin/datastore/firebase-snapshots', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, [
      'customizeSite',
      'manageTeam',
      'managePrograms',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
    const [snapsResult, publicLb] = await Promise.all([
      listStoreSnapshotsFromFirebaseFirestore({
        projectId: firebaseConfig.projectId,
        databaseId: dbId,
        idToken: authResult.caller.idToken,
      }),
      fetchPublicLeaderboardFromFirebaseFirestore({
        projectId: firebaseConfig.projectId,
        databaseId: dbId,
      }),
    ]);

    if (!snapsResult.ok) {
      res.status(502).json({ ok: false, error: snapsResult.error || 'Unable to read Firebase store snapshots.' });
      return;
    }

    res.json({
      ok: true,
      projectId: firebaseConfig.projectId,
      databaseId: dbId,
      snapshots: snapsResult.snapshots.map((s) => ({
        storeId: s.storeId,
        schemaVersion: s.schemaVersion,
        sha256: s.sha256,
        byteSize: s.byteSize,
        recordCount: s.recordCount,
        source: s.source,
        updatedBy: s.updatedBy,
        updatedAt: s.updatedAt,
        checksumValid: s.checksumValid,
      })),
      publicLeaderboardCache: publicLb
        ? {
            sha256: publicLb.sha256,
            seasonLabel: publicLb.seasonLabel,
            serverName: publicLb.serverName,
            syncedAt: publicLb.syncedAt,
            uniquePlayers: publicLb.uniquePlayers,
            entryCount: publicLb.entries.length,
            checksumValid: publicLb.checksumValid,
          }
        : null,
    });
  });

  app.post('/api/admin/datastore/firebase-sync', async (req, res) => {
    const authResult = await verifyAdminWithPermission(req, [
      'customizeSite',
      'manageTeam',
      'managePrograms',
    ]);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
    const snapshot = buildRedactedServerSnapshot();
    const mcLeaderboard = snapshot.stores['mc-leaderboard'];

    const pushRes = await pushStoreSnapshotsToFirebaseFirestore({
      projectId: firebaseConfig.projectId,
      databaseId: dbId,
      idToken: authResult.caller.idToken,
      uid: authResult.caller.uid,
      snapshots: [
        {
          storeId: 'login-users',
          recordCount: snapshot.stores['login-users'].totalUsers,
          source: 'server_resilient_store',
          payload: {
            totalUsers: snapshot.stores['login-users'].totalUsers,
            byProvider: snapshot.stores['login-users'].byProvider,
          },
        },
        {
          storeId: 'mc-leaderboard',
          recordCount: mcLeaderboard.entries.length,
          source: 'server_resilient_store',
          payload: mcLeaderboard as unknown as Record<string, unknown>,
        },
        {
          storeId: 'verification-roster',
          recordCount: snapshot.stores['verification-roster'].verifiedCount,
          source: 'server_resilient_store',
          payload: {
            verifiedCount: snapshot.stores['verification-roster'].verifiedCount,
            profiles: snapshot.stores['verification-roster'].profiles.slice(0, 250),
          },
        },
        {
          storeId: 'poll-alerts',
          recordCount: 1,
          source: 'server_resilient_store',
          payload: snapshot.stores['poll-alerts'] as unknown as Record<string, unknown>,
        },
      ],
      publicLeaderboard:
        mcLeaderboard.entries.length > 0
          ? {
              seasonLabel: mcLeaderboard.seasonLabel,
              serverName: mcLeaderboard.serverName,
              syncedAt: mcLeaderboard.syncedAt || new Date().toISOString(),
              uniquePlayers: mcLeaderboard.uniquePlayers,
              categoryCounts: mcLeaderboard.categoryCounts as unknown as Record<string, number>,
              entries: mcLeaderboard.entries as unknown as Array<Record<string, unknown>>,
            }
          : null,
    });

    if (!pushRes.ok) {
      res.status(502).json({
        ok: false,
        error: pushRes.error || 'Failed to sync server stores to Firebase Firestore.',
      });
      return;
    }

    res.json({
      ok: true,
      syncedAt: new Date().toISOString(),
      syncedStores: pushRes.syncedStores,
      publicLeaderboardSynced: mcLeaderboard.entries.length > 0,
    });
  });

  app.get('/api/public/leaderboard-cache', async (_req, res) => {
    const localLb = getSyncedLeaderboard();
    if (localLb.entries.length > 0) {
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        source: 'server_store',
        seasonLabel: localLb.seasonLabel,
        serverName: localLb.serverName,
        syncedAt: localLb.syncedAt,
        uniquePlayers: localLb.uniquePlayers,
        categoryCounts: localLb.categoryCounts,
        entries: localLb.entries,
      });
      return;
    }

    res.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
    const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
    const cloudLb = await fetchPublicLeaderboardFromFirebaseFirestore({
      projectId: firebaseConfig.projectId,
      databaseId: dbId,
    });
    if (cloudLb && cloudLb.checksumValid && cloudLb.entries.length > 0) {
      res.json({
        ok: true,
        source: 'firebase_cache',
        seasonLabel: cloudLb.seasonLabel,
        serverName: cloudLb.serverName,
        syncedAt: cloudLb.syncedAt,
        uniquePlayers: cloudLb.uniquePlayers,
        categoryCounts: cloudLb.categoryCounts,
        entries: cloudLb.entries,
      });
      return;
    }

    res.json({
      ok: true,
      source: 'empty',
      seasonLabel: localLb.seasonLabel,
      serverName: localLb.serverName,
      syncedAt: localLb.syncedAt,
      uniquePlayers: 0,
      categoryCounts: {},
      entries: [],
    });
  });

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use(
    (
      err: Error,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error('Server API error:', err.message);
      res.status(400).json({ error: 'Malformed or invalid request payload.' });
    }
  );

  return app;
}

const app = createApiApp();

export default app;
