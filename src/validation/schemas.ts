import { z } from 'zod';
import { APPLICATION_STATUSES } from '../types';

export const APPLICATION_ID_REGEX = /^YTMOD-[0-9]{4}-[A-Z0-9]{6}$/;
const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;
export const DISCORD_WEBHOOK_URL_REGEX =
  /^https:\/\/(?:canary\.|ptb\.)?(?:discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
]);

const YOUTUBE_TAB_SUFFIX_REGEX =
  /\/(?:featured|videos|streams|shorts|live|playlists|community|posts|about|channels)$/i;

export function normalizeYouTubeChannelUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let candidate = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    candidate = trimmed.replace(/^http:\/\//i, 'https://');
  } else if (/^(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(trimmed)) {
    candidate = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      const host = parsed.hostname.toLowerCase();
      let pathname = parsed.pathname.replace(/\/+$/, '');
      if (host !== 'youtu.be' && YOUTUBE_TAB_SUFFIX_REGEX.test(pathname)) {
        const stripped = pathname.replace(YOUTUBE_TAB_SUFFIX_REGEX, '');
        if (stripped && stripped !== '/') {
          pathname = stripped;
        }
      }
      return `https://${host}${pathname || '/'}`;
    }
  } catch {
    // return candidate as-is for Zod error reporting
  }
  return candidate;
}

export function isValidYouTubeChannelUrl(raw: string): boolean {
  const normalized = normalizeYouTubeChannelUrl(raw);
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'https:') return false;
    if (!YOUTUBE_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (!cleanPath || cleanPath === '') return false;
    if (parsed.hostname.toLowerCase() === 'youtu.be') {
      return cleanPath.length > 1;
    }
    return /^\/(@[a-zA-Z0-9._-]{2,}|channel\/UC[a-zA-Z0-9_-]{10,}|c\/[a-zA-Z0-9._-]+|user\/[a-zA-Z0-9._-]+|[a-zA-Z0-9._-]{3,})$/.test(
      cleanPath
    );
  } catch {
    return false;
  }
}

export function normalizeYouTubeHandle(raw: string): string {
  let trimmed = raw.trim().replace(/\s+/g, '');
  if (!trimmed) return '';
  const urlMatch = trimmed.match(
    /^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/(@[a-zA-Z0-9._-]+)(?:\/.*)?$/i
  );
  if (urlMatch?.[1]) {
    trimmed = urlMatch[1];
  }
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

export function isSafeAssetOrHttpUrl(raw: string, allowEmpty = false): boolean {
  const val = raw.trim();
  if (!val) return allowEmpty;
  if (val.startsWith('/assets/') || val.startsWith('/src/assets/')) return val.length <= 300;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeSiteImageSource(raw: string, allowEmpty = false): boolean {
  const val = raw.trim();
  if (!val) return allowEmpty;
  if (DATA_IMAGE_URL_REGEX.test(val)) return val.length <= 220_000;
  return isSafeAssetOrHttpUrl(val, allowEmpty);
}

export const DISCORD_BOT_TOKEN_MAX_LEN = 200;

export function parseSnowflakeIds(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function normalizeDiscordBotToken(raw: string): string {
  return raw.trim().replace(/^Bot\s+/i, '').trim();
}

export const step1PersonalSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(100),
  email: z.string().trim().email('Enter a valid email address.').max(200),
  age: z
    .number({ error: 'Enter your age as a number.' })
    .int('Age must be a whole number.')
    .min(13, 'Applicants must be at least 13 years old.')
    .max(100, 'Enter a valid age.'),
  country: z.string().trim().min(2, 'Country is required.').max(80),
  discordHandle: z
    .string()
    .trim()
    .max(64, 'Discord handle must be 64 characters or fewer.')
    .optional()
    .default(''),
  discordUserId: z
    .string()
    .trim()
    .max(32, 'Discord User ID must be 32 characters or fewer.')
    .optional()
    .default('')
    .refine(
      (v) => !v || /^\d{15,24}$/.test(v),
      'Discord User ID must be a 15–24 digit numeric Snowflake ID.'
    ),
  preferredContact: z.enum(['Portal DM', 'Discord DM', 'Email']).optional().default('Portal DM'),
});

export const directMessageSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'Write a message before sending.')
    .max(1500, 'Direct message must be 1,500 characters or fewer.'),
});

export const step2YouTubeSchema = z.object({
  youtubeChannelName: z.string().trim().min(1, 'YouTube channel name is required.').max(120),
  youtubeChannelUrl: z
    .string()
    .trim()
    .min(12, 'Enter your full YouTube channel URL.')
    .max(300)
    .refine(
      isValidYouTubeChannelUrl,
      'Enter a valid YouTube channel URL (e.g. https://www.youtube.com/@yourhandle or https://www.youtube.com/channel/...).'
    ),
  youtubeHandle: z
    .string()
    .trim()
    .min(2, 'YouTube handle is required (e.g. @yourhandle).')
    .max(80)
    .refine((val) => /^@[a-zA-Z0-9._-]{2,79}$/.test(normalizeYouTubeHandle(val)), {
      message: 'Handle may only contain letters, numbers, periods, dashes, or underscores.',
    }),
  subscriberCount: z.string().trim().max(40).default(''),
  channelCreationYear: z
    .string()
    .trim()
    .max(10)
    .refine(
      (val) => {
        if (!val) return true;
        const yr = Number(val);
        return Number.isInteger(yr) && yr >= 2005 && yr <= new Date().getFullYear() + 1;
      },
      `Channel creation year must be between 2005 and ${new Date().getFullYear()}.`
    )
    .default(''),
});

export const step3ExperienceSchema = z.object({
  previouslyModerator: z.enum(['Yes', 'No']),
  watchingDuration: z.string().trim().min(1, 'Select how long you have watched the channel.').max(80),
  livestreamFrequency: z.string().trim().min(1, 'Select how frequently you watch livestreams.').max(80),
  chatActivity: z.string().trim().min(1, 'Select your livestream chat activity level.').max(80),
  moderatedOtherChannels: z.string().trim().min(1, 'Please answer whether you have moderated other YouTube channels.').max(200),
});

export const applicationSubmissionSchema = step1PersonalSchema
  .merge(step2YouTubeSchema)
  .merge(step3ExperienceSchema)
  .extend({
    programId: z.string().trim().min(1).max(64).optional(),
    programTitle: z.string().trim().min(1).max(120).optional(),
    answers: z.record(z.string().max(240), z.string().trim().max(1500)),
    acceptedPrivacyPolicy: z.literal(true, {
      error: 'You must accept the Privacy Policy before submitting.',
    }),
    confirmedAccuracy: z.literal(true, {
      error: 'Please confirm your information is accurate and acknowledge moderator onboarding.',
    }),
  });

export const trackingLookupSchema = z.object({
  applicationId: z
    .string()
    .trim()
    .toUpperCase()
    .regex(APPLICATION_ID_REGEX, 'Application ID must follow the format YTMOD-YYYY-XXXXXX.'),
  email: z.string().trim().email('Enter the email address used on your application.').max(200),
});

const questionItemSchema = z.object({
  id: z.string().trim().max(64),
  prompt: z.string().trim().max(220),
  placeholder: z.string().trim().max(160).optional(),
  required: z.boolean(),
  type: z.enum(['textarea', 'short_text', 'select', 'yes_no']).optional().default('textarea'),
  options: z.array(z.string().trim().max(120)).max(15).optional(),
});

const sectionHeadingsSchema = z
  .object({
    personalTitle: z.string().trim().max(80).optional(),
    youtubeTitle: z.string().trim().max(80).optional(),
    experienceTitle: z.string().trim().max(80).optional(),
    questionsTitle: z.string().trim().max(80).optional(),
  })
  .optional();

export const applicationProgramSchema = z.object({
  id: z
    .string()
    .trim()
    .max(64)
    .refine(
      (v) => !v || /^[a-zA-Z0-9_-]+$/.test(v),
      'Program ID may only contain letters, numbers, dashes, or underscores.'
    ),
  title: z.string().trim().max(120),
  badge: z.string().trim().max(48).default(''),
  description: z.string().trim().max(300),
  availability: z.enum(['open', 'paused', 'closed']),
  accentColor: z
    .string()
    .trim()
    .refine((v) => !v || HEX_COLOR_REGEX.test(v), 'Invalid program accent color hex code.')
    .optional(),
  ctaLabel: z.string().trim().max(48).optional(),
  minimumAge: z.number().int().min(0, 'Minimum age cannot be negative.').max(25, 'Minimum age cannot exceed 25.').optional(),
  applyInstructions: z.string().trim().max(500).optional(),
  successMessage: z.string().trim().max(500).optional(),
  sectionHeadings: sectionHeadingsSchema,
  requirements: z
    .array(z.string().trim().max(200))
    .max(20),
  questions: z
    .array(questionItemSchema)
    .max(20),
});

export const smpServerConfigSchema = z.object({
  javaIp: z.string().trim().max(120),
  javaPort: z.string().trim().max(10),
  bedrockIp: z.string().trim().max(120),
  bedrockPort: z.string().trim().max(10),
  version: z.string().trim().max(40),
  seasonName: z.string().trim().max(80),
  difficulty: z.enum(['Easy', 'Normal', 'Hard']),
  crossplayEnabled: z.boolean(),
  whitelistRequired: z.boolean(),
  voiceChatEnabled: z.boolean(),
  worldMapUrl: z
    .string()
    .trim()
    .max(300)
    .refine((v) => isSafeAssetOrHttpUrl(v, true), 'World Map URL must start with https://.'),
  voteUrl: z
    .string()
    .trim()
    .max(300)
    .refine((v) => isSafeAssetOrHttpUrl(v, true), 'Vote URL must start with https://.'),
  storeUrl: z
    .string()
    .trim()
    .max(300)
    .refine((v) => isSafeAssetOrHttpUrl(v, true), 'Store URL must start with https://.'),
  statusQueryHost: z.string().trim().max(120),
  spawnCoords: z.string().trim().max(60),
  marketCoords: z.string().trim().max(60),
  arenaCoords: z.string().trim().max(60),
  netherHubCoords: z.string().trim().max(60),
});

export const smpWarpItemSchema = z.object({
  id: z.string().trim().max(64),
  name: z.string().trim().max(80),
  dimension: z.enum(['Overworld', 'Nether', 'The End']),
  coords: z.string().trim().max(80),
  command: z.string().trim().max(60),
  summary: z.string().trim().max(260),
  imageUrl: z
    .string()
    .trim()
    .max(220_000, 'Uploaded realm image is too large.')
    .refine(
      (v) => !v || isSafeSiteImageSource(v, true),
      'Image must be an uploaded PNG/JPG/WEBP/GIF, https:// URL, or local asset path.'
    )
    .optional(),
});

export const smpEventItemSchema = z.object({
  id: z.string().trim().max(64),
  title: z.string().trim().max(100),
  schedule: z.string().trim().max(80),
  mode: z.string().trim().max(80),
  reward: z.string().trim().max(120),
  summary: z.string().trim().max(320),
  startIso: z
    .string()
    .trim()
    .max(64)
    .refine((v) => !v || !Number.isNaN(Date.parse(v)), 'Event start date/time must be valid.'),
  durationHours: z.number().finite().min(0).max(168),
});

export const launchCountdownSchema = z.object({
  enabled: z.boolean(),
  label: z.string().trim().max(80),
  targetIso: z
    .string()
    .trim()
    .max(64)
    .refine((v) => !v || !Number.isNaN(Date.parse(v)), 'Launch countdown target must be a valid date/time.'),
  liveMessage: z.string().trim().max(120),
});

export const leaderboardEntrySchema = z.object({
  id: z.string().trim().max(64),
  ign: z.string().trim().max(40),
  category: z.enum(['Playtime', 'Balance', 'Kills', 'Builds', 'Events']),
  value: z.number().finite().min(0).max(1_000_000_000),
  unit: z.string().trim().max(24),
  clan: z.string().trim().max(40).optional(),
  badge: z.string().trim().max(40).optional(),
});

export const teamSocialLinkSchema = z.object({
  id: z.string().trim().max(64),
  label: z.string().trim().max(32),
  url: z
    .string()
    .trim()
    .max(300)
    .transform((v) => (v === 'https://' || v === 'http://' ? '' : v))
    .refine(
      (v) => {
        if (!v) return true;
        try {
          const parsed = new URL(v);
          return parsed.protocol === 'https:' || parsed.protocol === 'http:';
        } catch {
          return false;
        }
      },
      'Social link URL must start with https:// or http://.'
    ),
});

export const teamMemberSchema = z.object({
  id: z.string().trim().max(64),
  name: z.string().trim().max(80),
  ign: z.string().trim().max(40),
  role: z.string().trim().max(80),
  category: z.enum(['Owner', 'Admin', 'Moderator', 'Builder', 'Helper']),
  bio: z.string().trim().max(320),
  avatarUrl: z
    .string()
    .trim()
    .max(220_000, 'Uploaded avatar image is too large.')
    .refine(
      (v) => isSafeSiteImageSource(v, true),
      'Avatar must be an uploaded PNG/JPG/WEBP/GIF, https:// URL, or /assets/ path.'
    ),
  discordHandle: z.string().trim().max(64).optional(),
  youtubeHandle: z.string().trim().max(64).optional(),
  specialty: z.string().trim().max(80).optional(),
  socialLinks: z.array(teamSocialLinkSchema).max(10).optional(),
  imageSide: z.enum(['auto', 'left', 'right']).optional(),
  imageAlign: z.enum(['bottom', 'center', 'top']).optional(),
});

export const smpCommandItemSchema = z.object({
  command: z.string().trim().max(80),
  category: z.enum(['Claims', 'Economy', 'Teams', 'Warps', 'Safety']),
  description: z.string().trim().max(260),
  example: z.string().trim().max(100).optional(),
});

export const smpRuleItemSchema = z.object({
  num: z.string().trim().max(10),
  title: z.string().trim().max(100),
  detail: z.string().trim().max(320),
  penalty: z.string().trim().max(120),
});

export const siteCustomizationSchema = z.object({
  primaryAccentColor: z
    .string()
    .trim()
    .refine((v) => !v || HEX_COLOR_REGEX.test(v), 'Invalid primary accent color.'),
  heroStartColor: z
    .string()
    .trim()
    .refine((v) => !v || HEX_COLOR_REGEX.test(v), 'Invalid hero gradient start color.'),
  heroEndColor: z
    .string()
    .trim()
    .refine((v) => !v || HEX_COLOR_REGEX.test(v), 'Invalid hero gradient end color.'),
  pageBgColor: z
    .string()
    .trim()
    .refine((v) => !v || HEX_COLOR_REGEX.test(v), 'Invalid page background color.'),
  surfaceTintColor: z
    .string()
    .trim()
    .refine((v) => !v || HEX_COLOR_REGEX.test(v), 'Invalid soft surface color.'),
  inkColor: z
    .string()
    .trim()
    .refine((v) => !v || HEX_COLOR_REGEX.test(v), 'Invalid border/ink color.'),
  headerBgColor: z
    .string()
    .trim()
    .refine((v) => !v || HEX_COLOR_REGEX.test(v), 'Invalid header background color.')
    .optional(),
  footerBgColor: z
    .string()
    .trim()
    .refine((v) => !v || HEX_COLOR_REGEX.test(v), 'Invalid footer background color.')
    .optional(),
  displayFont: z.enum(['Barlow Condensed', 'Anton', 'Bebas Neue', 'Archivo Black']),
  showBackgroundGrid: z.boolean(),
  containerWidth: z.enum(['85', '90', '95', '100']),
  cardRadius: z.enum(['poster', 'sharp', 'soft']),
  festivalDecorationsEnabled: z.boolean().optional(),
  festivalTheme: z
    .enum(['none', 'pongal', 'diwali', 'winter', 'new_year', 'spring', 'summer', 'monsoon'])
    .optional(),
  festivalBannerText: z.string().trim().max(160).optional(),
  festivalConfig: z
    .object({
      enabled: z.boolean(),
      scheduleMode: z.enum(['always_on', 'scheduled', 'manual']),
      activeStartIso: z
        .string()
        .trim()
        .max(64)
        .refine((v) => !v || !Number.isNaN(Date.parse(v)), 'Season start date/time must be valid.'),
      activeEndIso: z
        .string()
        .trim()
        .max(64)
        .refine((v) => !v || !Number.isNaN(Date.parse(v)), 'Season end date/time must be valid.'),
      theme: z.enum(['none', 'pongal', 'diwali', 'winter', 'new_year', 'spring', 'summer', 'monsoon']),
      seasonBadge: z.string().trim().max(80),
      showHeroSeasonalBadge: z.boolean(),
      showBanner: z.boolean(),
      bannerText: z.string().trim().max(160),
      bannerSubtext: z.string().trim().max(60),
      bannerLinkUrl: z
        .string()
        .trim()
        .max(300)
        .refine((v) => !v || isSafeAssetOrHttpUrl(v, true), 'Festival ribbon URL must start with https://.'),
      bannerBgColor: z
        .string()
        .trim()
        .refine((v) => !v || HEX_COLOR_REGEX.test(v), 'Invalid festival ribbon background color.'),
      bannerTextColor: z
        .string()
        .trim()
        .refine((v) => !v || HEX_COLOR_REGEX.test(v), 'Invalid festival ribbon text color.'),
      showAmbientLights: z.boolean(),
      showTopGarland: z.boolean(),
      garlandStyle: z.enum(['auto', 'baubles', 'marigold', 'lanterns', 'bunting', 'festoon', 'none']),
      garlandOpacity: z.number().int().min(20).max(100),
      showFloatingParticles: z.boolean(),
      particleStyle: z.enum(['auto', 'snowflakes', 'marigold', 'embers', 'confetti', 'blossoms', 'orbs']),
      particleCount: z.number().int().min(0).max(32),
      particleSpeed: z.enum(['slow', 'normal', 'fast']),
      particleSize: z.enum(['small', 'medium', 'large']),
      particleOpacity: z.number().int().min(20).max(100),
      showCornerOrnaments: z.boolean(),
      cornerLeftStyle: z.enum([
        'auto',
        'pongal_pot',
        'diya_lamp',
        'kolam_bowl',
        'lantern_pair',
        'gift_stack',
        'none',
      ]),
      cornerRightStyle: z.enum([
        'auto',
        'pongal_pot',
        'diya_lamp',
        'kolam_bowl',
        'lantern_pair',
        'gift_stack',
        'none',
      ]),
      cornerShowOnMobile: z.boolean(),
      weatherMode: z
        .enum(['auto', 'clear', 'snow', 'rain', 'thunderstorm', 'sunbeams', 'mist', 'fireflies'])
        .optional(),
      weatherIntensity: z.enum(['light', 'moderate', 'heavy']).optional(),
      weatherWind: z.enum(['calm', 'breeze', 'gale']).optional(),
      weatherOpacity: z.number().int().min(20).max(100).optional(),
      showWeatherClouds: z.boolean().optional(),
      showLightningFlashes: z.boolean().optional(),
    })
    .optional(),
  disableDevTools: z.boolean().optional(),
  enableButtonShine: z.boolean().optional(),
  buttonShineSpeed: z.enum(['slow', 'normal', 'fast']).optional(),

  logoUrl: z
    .string()
    .trim()
    .max(220_000, 'Uploaded logo image is too large.')
    .refine(
      (v) => isSafeSiteImageSource(v, true),
      'Logo must be an uploaded PNG/JPG/WEBP/GIF, https:// URL, or /assets/ path.'
    ),
  mascotUrl: z
    .string()
    .trim()
    .max(220_000, 'Uploaded mascot image is too large.')
    .refine(
      (v) => isSafeSiteImageSource(v, true),
      'Mascot must be an uploaded PNG/JPG/WEBP/GIF, https:// URL, or /assets/ path.'
    ),
  showMascot: z.boolean(),
  heroLayout: z.enum(['text_left', 'text_right', 'centered']),

  headerCtaLabel: z.string().trim().max(40),
  navHomeLabel: z.string().trim().max(32),
  navSmpLabel: z.string().trim().max(32).optional(),
  navLeaderboardLabel: z.string().trim().max(32).optional(),
  navTeamLabel: z.string().trim().max(32).optional(),
  navAboutLabel: z.string().trim().max(32),
  navRequirementsLabel: z.string().trim().max(32),
  navTrackLabel: z.string().trim().max(32),
  navVerifyLabel: z.string().trim().max(32).optional(),
  navPollsLabel: z.string().trim().max(32).optional(),
  showSmpNav: z.boolean().optional(),
  showLeaderboardNav: z.boolean().optional(),
  showTeamNav: z.boolean().optional(),
  showPollsNav: z.boolean().optional(),
  showPollsSection: z.boolean().optional(),
  pollsSectionTitle: z.string().trim().max(80).optional(),
  showAboutNav: z.boolean().optional(),
  showRulesNav: z.boolean().optional(),
  showVerifyNav: z.boolean().optional(),
  showSignInButton: z.boolean().optional(),
  showHeaderCta: z.boolean().optional(),
  verifyPageTitle: z.string().trim().max(120).optional(),
  verifyPageSubtitle: z.string().trim().max(360).optional(),

  announcementEnabled: z.boolean().optional(),
  announcementText: z.string().trim().max(200).optional(),
  announcementLinkLabel: z.string().trim().max(40).optional(),
  announcementLinkUrl: z
    .string()
    .trim()
    .max(300)
    .refine((v) => !v || isSafeAssetOrHttpUrl(v, true), 'Announcement link must start with https://.')
    .optional(),

  heroEyebrow: z.string().trim().max(100),
  heroTitle: z.string().trim().max(120),
  heroPrimaryCta: z.string().trim().max(40),
  heroSecondaryCta: z.string().trim().max(40),
  heroLeftText: z.string().trim().max(40).optional(),
  heroRightText: z.string().trim().max(40).optional(),
  heroWatermarkText: z.string().trim().max(60).optional(),
  heroCalloutLeft: z.string().trim().max(80).optional(),
  heroCalloutRight: z.string().trim().max(80).optional(),
  heroDockTagline: z.string().trim().max(180).optional(),
  showHeroDock: z.boolean().optional(),
  showRealmsSection: z.boolean().optional(),
  realmsSectionTitle: z.string().trim().max(80).optional(),
  showShieldBanner: z.boolean().optional(),
  shieldBannerTitle: z.string().trim().max(80).optional(),
  shieldBannerPillars: z.array(z.string().trim().max(40)).max(6).optional(),
  promoBannerTitle: z.string().trim().max(80).optional(),
  promoBannerBody: z.string().trim().max(280).optional(),
  showDirectorySection: z.boolean(),
  showChatDemoSection: z.boolean(),
  chatDemoEyebrow: z.string().trim().max(80),
  chatDemoTitle: z.string().trim().max(120),
  chatDemoDescription: z.string().trim().max(360),
  chatScenarios: z
    .array(
      z.object({
        id: z.string().trim().max(40),
        tab: z.string().trim().max(32),
        viewer: z.string().trim().max(48),
        message: z.string().trim().max(240),
        modAction: z.string().trim().max(160),
        reply: z.string().trim().max(240),
      })
    )
    .max(8),

  aboutEyebrow: z.string().trim().max(80),
  aboutTitle: z.string().trim().max(120),
  aboutSubtitle: z.string().trim().max(400),
  aboutPermissionTitle: z.string().trim().max(120),
  aboutPermissionBody: z.string().trim().max(800),
  aboutResponsibilities: z
    .array(
      z.object({
        num: z.string().trim().max(10),
        title: z.string().trim().max(100),
        detail: z.string().trim().max(280),
      })
    )
    .max(12),

  requirementsEyebrow: z.string().trim().max(80),
  requirementsTitle: z.string().trim().max(120),
  requirementsSubtitle: z.string().trim().max(360),
  processTitle: z.string().trim().max(100),
  processSteps: z
    .array(
      z.object({
        num: z.string().trim().max(10),
        label: z.string().trim().max(100),
        detail: z.string().trim().max(280),
      })
    )
    .max(10),

  applyTitle: z.string().trim().max(120),
  applySubtitle: z.string().trim().max(360),
  trackTitle: z.string().trim().max(120),
  trackSubtitle: z.string().trim().max(360),

  footerDescription: z.string().trim().max(400),
  footerCopyright: z.string().trim().max(200),
  youtubeChannelLink: z
    .string()
    .trim()
    .max(300)
    .refine((v) => isSafeAssetOrHttpUrl(v, true), 'YouTube link must start with https://.'),
  discordInviteLink: z
    .string()
    .trim()
    .max(300)
    .refine((v) => isSafeAssetOrHttpUrl(v, true), 'Discord/community link must start with https://.'),
  showLegalLinks: z.boolean(),
  showFooterServerInfo: z.boolean().optional(),
  showFooterExploreLinks: z.boolean().optional(),
  footerContactEmail: z
    .string()
    .trim()
    .max(160)
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid contact email.')
    .optional(),
  allowApplicantDm: z.boolean().optional().default(true),
  smpConfig: smpServerConfigSchema.optional(),
  smpWarps: z.array(smpWarpItemSchema).max(20).optional(),
  smpEvents: z.array(smpEventItemSchema).max(20).optional(),
  smpCommands: z.array(smpCommandItemSchema).max(40).optional(),
  smpRules: z.array(smpRuleItemSchema).max(20).optional(),
  launchCountdown: launchCountdownSchema.optional(),
  leaderboardSeasonLabel: z.string().trim().max(80).optional(),
  leaderboardEntries: z.array(leaderboardEntrySchema).max(1000).optional(),
  teamMembers: z.array(teamMemberSchema).max(25).optional(),
});

export const recruitmentConfigSchema = z.object({
  channelName: z.string().trim().max(100),
  channelTagline: z.string().trim().max(240),
  availability: z.enum(['open', 'paused', 'closed']),
  availabilityBanner: z.string().trim().max(220),
  requirements: z
    .array(z.string().trim().max(200))
    .max(20),
  questions: z
    .array(questionItemSchema)
    .max(20),
  siteCustomization: siteCustomizationSchema,
  programs: z
    .array(applicationProgramSchema)
    .max(15)
    .refine(
      (progs) => new Set(progs.map((p) => p.id.toLowerCase())).size === progs.length,
      'Each application program must have a unique Program ID.'
    ),
});

export const adminReviewUpdateSchema = z.object({
  status: z.enum(APPLICATION_STATUSES as [string, ...string[]]),
  privateAdminNotes: z.string().max(2000),
  publicApplicantNotes: z.string().max(1000),
  discordUserId: z
    .string()
    .trim()
    .max(32)
    .optional()
    .refine(
      (v) => !v || /^\d{15,24}$/.test(v),
      'Applicant Discord User ID must be a 15–24 digit numeric Snowflake ID.'
    ),
});

export const submittedEmailApiSchema = z.object({
  applicationId: z.string().trim().regex(APPLICATION_ID_REGEX),
  applicantName: z.string().trim().min(1).max(100),
  applicantEmail: z.string().trim().email().max(200),
  youtubeHandle: z.string().trim().min(2).max(80),
  channelName: z.string().trim().min(1).max(100),
});

export const statusEmailApiSchema = submittedEmailApiSchema.extend({
  status: z.enum(['Submitted', 'Under Review', 'Shortlisted', 'Accepted', 'Rejected']),
  publicApplicantNotes: z.string().max(1000).optional(),
});

export const previewEmailApiSchema = z.object({
  templateKey: z.enum(['submitted', 'under_review', 'shortlisted', 'accepted', 'rejected']),
  channelName: z.string().trim().min(1).max(100).default('Tamil Ulagam'),
  applicantName: z.string().trim().min(1).max(100).default('Jordan Lee'),
  applicationId: z.string().trim().default('YTMOD-2026-8K4M2P'),
  youtubeHandle: z.string().trim().default('@jordanstreams'),
  publicApplicantNotes: z.string().max(1000).optional(),
});

export const discordConfigSchema = z
  .object({
    enabled: z.boolean(),
    webhookUrl: z.string().trim().max(300),
    botUsername: z.string().trim().max(80),
    avatarUrl: z
      .string()
      .trim()
      .max(400)
      .refine((v) => isSafeAssetOrHttpUrl(v, true), 'Avatar URL must start with https:// or /assets/.'),
    mentionRoleId: z
      .string()
      .trim()
      .max(32)
      .refine((v) => !v || /^\d{15,24}$/.test(v), 'Discord Role ID must be a numeric Snowflake ID.'),
    embedColor: z
      .string()
      .trim()
      .refine((v) => !v || HEX_COLOR_REGEX.test(v), 'Embed color must be a 6-digit hex code.'),
    notifyOnSubmitted: z.boolean(),
    notifyOnStatusChange: z.boolean(),
    notifyOnAdminInvite: z.boolean(),
    dmEnabled: z.boolean().optional().default(false),
    dmRecipientUserIds: z
      .string()
      .trim()
      .max(300)
      .optional()
      .default('')
      .refine(
        (v) => !v || parseSnowflakeIds(v).every((id) => /^\d{15,24}$/.test(id)),
        'Discord DM User IDs must be 15–24 digit numeric Snowflake IDs separated by commas.'
      ),
    botToken: z
      .string()
      .trim()
      .max(DISCORD_BOT_TOKEN_MAX_LEN, 'Discord Bot Token must be 200 characters or fewer.')
      .optional()
      .default('')
      .refine(
        (v) => !v || !/\s/.test(normalizeDiscordBotToken(v)),
        'Discord Bot Token cannot contain spaces or line breaks.'
      ),
    notifyApplicantStatusDm: z.boolean().optional().default(true),
  })
  .refine(
    (data) => !data.webhookUrl || DISCORD_WEBHOOK_URL_REGEX.test(data.webhookUrl),
    'Webhook URL must be a valid https://discord.com/api/webhooks/... URL.'
  );

export const adminInviteConfigSchema = z.object({
  invitesEnabled: z.boolean(),
  defaultExpiryHours: z.number().int().min(1, 'Minimum expiry is 1 hour.').max(720, 'Maximum expiry is 720 hours (30 days).'),
  defaultRoleLabel: z.string().trim().max(60),
  requireExactEmailMatch: z.boolean(),
  customWelcomeNote: z.string().trim().max(400),
});

export const adminPermissionsSchema = z
  .object({
    reviewApplications: z.boolean(),
    deleteApplications: z.boolean(),
    customizeSite: z.boolean(),
    managePrograms: z.boolean(),
    manageDiscord: z.boolean(),
    manageEmails: z.boolean(),
    manageTeam: z.boolean(),
  })
  .refine(
    (p) => Object.values(p).some(Boolean),
    'Select at least one permission for the managing team member.'
  );

export const updateAdminMemberPermissionsSchema = z.object({
  userId: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid Firebase UID.'),
  roleLabel: z.string().trim().max(60),
  permissions: adminPermissionsSchema,
});

export const customAdminAccountSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Enter a valid Google account email address.')
    .max(200),
  displayName: z.string().trim().max(80).default(''),
  roleLabel: z.string().trim().max(60),
  status: z.enum(['active', 'disabled']).default('active'),
  notes: z.string().trim().max(300).default(''),
  permissions: adminPermissionsSchema,
});

export const createAdminInviteSchema = z.object({
  invitedEmail: z.string().trim().email('Enter a valid email address for the invited admin.').max(200),
  roleLabel: z.string().trim().max(60),
  expiryHours: z.number().int().min(1).max(720),
  welcomeNote: z.string().trim().max(400),
  targetDiscordUserId: z
    .string()
    .trim()
    .max(32)
    .optional()
    .default('')
    .refine(
      (v) => !v || /^\d{15,24}$/.test(v),
      'Teammate Discord User ID must be a 15–24 digit numeric Snowflake ID.'
    ),
  permissions: adminPermissionsSchema.optional(),
});

export const sendTeamInviteDmApiSchema = z.object({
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

export const DATA_IMAGE_URL_REGEX =
  /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export function isSafeImageOrDataUrl(raw: string, allowEmpty = true): boolean {
  const val = raw.trim();
  if (!val) return allowEmpty;
  if (DATA_IMAGE_URL_REGEX.test(val)) return val.length <= 350_000;
  return isSafeAssetOrHttpUrl(val, allowEmpty);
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

export const discordTestApiSchema = z.object({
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

export const discordDmTestApiSchema = z.object({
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

export const discordBotInfoApiSchema = z.object({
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

export const discordMediaSyncApiSchema = z.object({
  avatarUrl: optionalCustomImageSchema,
  embedImageUrl: optionalCustomImageSchema,
  embedThumbnailUrl: optionalCustomImageSchema,
});

export const discordNotifyApiSchema = z.object({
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

export const sendApplicantStatusDmApiSchema = z.object({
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

const RESERVED_POLL_SLUGS = new Set(['all', 'live', 'closed', 'draft', 'new', 'create', 'admin']);

export function normalizePollCustomSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function isSafePollActionLinkUrl(raw: string): boolean {
  const val = raw.trim();
  if (!val) return true;
  if (val.startsWith('/') && !val.startsWith('//')) {
    return val.length <= 300;
  }
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const pollOptionSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, 'Option ID is required.')
    .max(32, 'Option ID must be 32 characters or fewer.')
    .regex(/^[a-zA-Z0-9_-]+$/, 'Option ID may only contain letters, numbers, dashes, or underscores.'),
  label: z
    .string()
    .trim()
    .min(1, 'Each poll option must have a label.')
    .max(140, 'Option label must be 140 characters or fewer.'),
  subtitle: z.string().trim().max(200, 'Option subtitle must be 200 characters or fewer.').optional().default(''),
  color: z
    .string()
    .trim()
    .regex(HEX_COLOR_REGEX, 'Option color must be a valid 6-digit hex color.'),
  emoji: z.string().trim().max(24, 'Option emoji is too long.').optional().default(''),
  imageUrl: z
    .string()
    .trim()
    .max(45_000, 'Option custom image is too large (keep under 45 KB or paste a link).')
    .refine(
      (v) => !v || (isSafeSiteImageSource(v, true) && v.length <= 45_000),
      'Option image must be an uploaded PNG/JPG/WEBP/GIF, https:// URL, or /assets/ path.'
    )
    .optional()
    .default(''),
});

export const pollDesignSchema = z.object({
  cardStyle: z.enum(['poster', 'glass', 'neon_frame', 'minimal']),
  optionRadius: z.enum(['sharp', 'rounded', 'pill']),
  backgroundType: z.enum(['solid', 'gradient', 'mesh', 'pattern', 'image']),
  bgColor1: z.string().trim().regex(HEX_COLOR_REGEX, 'Primary background color must be a valid hex code.'),
  bgColor2: z.string().trim().regex(HEX_COLOR_REGEX, 'Secondary background color must be a valid hex code.'),
  bgPattern: z.enum(['none', 'grid', 'diagonal', 'dots']),
  bgImageUrl: z
    .string()
    .trim()
    .max(220_000, 'Uploaded background image is too large.')
    .refine(
      (v) => isSafeSiteImageSource(v, true),
      'Background image must be an uploaded PNG/JPG/WEBP/GIF, https:// URL, or /assets/ path.'
    ),
  bannerImageUrl: z
    .string()
    .trim()
    .max(180_000, 'Uploaded poll header image is too large.')
    .refine(
      (v) => !v || (isSafeSiteImageSource(v, true) && v.length <= 180_000),
      'Poll header image must be an uploaded PNG/JPG/WEBP/GIF, https:// URL, or /assets/ path.'
    )
    .optional()
    .default(''),
  bgOverlayOpacity: z.number().int().min(20).max(90),
  accentColor: z.string().trim().regex(HEX_COLOR_REGEX, 'Accent color must be a valid hex code.'),
  textTone: z.enum(['auto', 'light', 'dark']),
  buttonAnimation: z.enum(['sheen_sweep', 'pulse_glow', 'slide_fill', 'bounce_pop', 'lift_3d']),
  animationSpeed: z.enum(['slow', 'normal', 'fast']),
});

export const communityPollSchema = z.object({
  customSlug: z
    .string()
    .trim()
    .max(48, 'Custom poll link slug must be 48 characters or fewer.')
    .refine(
      (v) => !v || (/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/.test(v) && !RESERVED_POLL_SLUGS.has(v)),
      'Custom poll link may only use lowercase letters, numbers, and hyphens (e.g. weekend-event-vote).'
    )
    .optional()
    .default(''),
  category: z.string().trim().max(40, 'Poll category must be 40 characters or fewer.'),
  question: z
    .string()
    .trim()
    .min(3, 'Poll question must be at least 3 characters.')
    .max(240, 'Poll question must be 240 characters or fewer.'),
  description: z.string().trim().max(600, 'Poll description must be 600 characters or fewer.'),
  actionLinkLabel: z
    .string()
    .trim()
    .max(40, 'Custom button link label must be 40 characters or fewer.')
    .optional()
    .default(''),
  actionLinkUrl: z
    .string()
    .trim()
    .max(300, 'Custom link URL must be 300 characters or fewer.')
    .refine(
      (v) => isSafePollActionLinkUrl(v),
      'Custom link URL must start with https://, http://, or a /site-path.'
    )
    .optional()
    .default(''),
  options: z
    .array(pollOptionSchema)
    .min(2, 'A poll needs at least 2 options.')
    .max(10, 'A poll can have up to 10 options.')
    .refine(
      (opts) => new Set(opts.map((o) => o.id)).size === opts.length,
      'Poll options must have unique IDs.'
    ),
  status: z.enum(['active', 'closed', 'draft']),
  pinned: z.boolean(),
  allowChangeVote: z.boolean(),
  resultsVisibility: z.enum(['always', 'after_vote']),
  closesAt: z.date().nullable(),
  protectedFromDelete: z.boolean().optional().default(true),
  archived: z.boolean().optional().default(false),
  liveUpdateNote: z
    .string()
    .trim()
    .max(160, 'Live update note must be 160 characters or fewer.')
    .optional()
    .default(''),
  tags: z
    .array(z.string().trim().min(1).max(24))
    .max(6, 'You can add up to 6 tags per poll.')
    .optional()
    .default([]),
  design: pollDesignSchema,
});

export function getFirstZodError(result: { error: { issues: Array<{ message: string }> } }): string {
  return result.error.issues[0]?.message || 'Validation failed.';
}

