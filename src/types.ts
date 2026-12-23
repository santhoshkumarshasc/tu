export type ApplicationStatus =
  | 'Submitted'
  | 'Under Review'
  | 'Shortlisted'
  | 'Accepted'
  | 'Rejected';

export type AvailabilityMode = 'open' | 'paused' | 'closed';

export type PreferredContactMethod = 'Portal DM' | 'Discord DM' | 'Email';

export type EmailTemplateKey =
  | 'submitted'
  | 'under_review'
  | 'shortlisted'
  | 'accepted'
  | 'rejected';

export type DisplayFontOption = 'Barlow Condensed' | 'Anton' | 'Bebas Neue' | 'Archivo Black';
export type HeroLayoutOption = 'text_left' | 'text_right' | 'centered';
export type ContainerWidthOption = '85' | '90' | '95' | '100';
export type CardRadiusOption = 'poster' | 'sharp' | 'soft';
export type FestivalThemeMode =
  | 'none'
  | 'pongal'
  | 'diwali'
  | 'winter'
  | 'new_year'
  | 'spring'
  | 'summer'
  | 'monsoon';

export type WeatherAnimationMode =
  | 'auto'
  | 'clear'
  | 'snow'
  | 'rain'
  | 'thunderstorm'
  | 'sunbeams'
  | 'mist'
  | 'fireflies';

export type WeatherIntensity = 'light' | 'moderate' | 'heavy';
export type WeatherWindStrength = 'calm' | 'breeze' | 'gale';

export type FestivalGarlandStyle =
  | 'auto'
  | 'baubles'
  | 'marigold'
  | 'lanterns'
  | 'bunting'
  | 'festoon'
  | 'none';

export type FestivalParticleStyle =
  | 'auto'
  | 'snowflakes'
  | 'marigold'
  | 'embers'
  | 'confetti'
  | 'blossoms'
  | 'orbs';

export type FestivalCornerStyle =
  | 'auto'
  | 'pongal_pot'
  | 'diya_lamp'
  | 'kolam_bowl'
  | 'lantern_pair'
  | 'gift_stack'
  | 'none';

export type SeasonalScheduleMode = 'always_on' | 'scheduled' | 'manual';

export interface SeasonalFestivalConfig {
  enabled: boolean;
  scheduleMode: SeasonalScheduleMode;
  activeStartIso: string;
  activeEndIso: string;
  theme: FestivalThemeMode;
  seasonBadge: string;
  showHeroSeasonalBadge: boolean;
  showBanner: boolean;
  bannerText: string;
  bannerSubtext: string;
  bannerLinkUrl: string;
  bannerBgColor: string;
  bannerTextColor: string;
  showAmbientLights: boolean;
  showTopGarland: boolean;
  garlandStyle: FestivalGarlandStyle;
  garlandOpacity: number;
  showFloatingParticles: boolean;
  particleStyle: FestivalParticleStyle;
  particleCount: number;
  particleSpeed: 'slow' | 'normal' | 'fast';
  particleSize: 'small' | 'medium' | 'large';
  particleOpacity: number;
  showCornerOrnaments: boolean;
  cornerLeftStyle: FestivalCornerStyle;
  cornerRightStyle: FestivalCornerStyle;
  cornerShowOnMobile: boolean;
  weatherMode?: WeatherAnimationMode;
  weatherIntensity?: WeatherIntensity;
  weatherWind?: WeatherWindStrength;
  weatherOpacity?: number;
  showWeatherClouds?: boolean;
  showLightningFlashes?: boolean;
}

export interface SiteResponsibilityItem {
  num: string;
  title: string;
  detail: string;
}

export interface ProcessStepItem {
  num: string;
  label: string;
  detail: string;
}

export interface ChatScenarioItem {
  id: string;
  tab: string;
  viewer: string;
  message: string;
  modAction: string;
  reply: string;
}

export type QuestionFieldType = 'textarea' | 'short_text' | 'select' | 'yes_no';

export interface ApplicationQuestion {
  id: string;
  prompt: string;
  placeholder?: string;
  required: boolean;
  type?: QuestionFieldType;
  options?: string[];
}

export interface ProgramSectionHeadings {
  personalTitle?: string;
  youtubeTitle?: string;
  experienceTitle?: string;
  questionsTitle?: string;
}

export interface ApplicationProgram {
  id: string;
  title: string;
  badge: string;
  description: string;
  availability: AvailabilityMode;
  accentColor?: string;
  ctaLabel?: string;
  minimumAge?: number;
  applyInstructions?: string;
  successMessage?: string;
  sectionHeadings?: ProgramSectionHeadings;
  requirements: string[];
  questions: ApplicationQuestion[];
}

export interface SmpCommandItem {
  command: string;
  category: 'Claims' | 'Economy' | 'Teams' | 'Warps' | 'Safety';
  description: string;
  example?: string;
}

export interface SmpWarpItem {
  id: string;
  name: string;
  dimension: 'Overworld' | 'Nether' | 'The End';
  coords: string;
  command: string;
  summary: string;
  imageUrl?: string;
}

export interface SmpEventItem {
  id: string;
  title: string;
  schedule: string;
  mode: string;
  reward: string;
  summary: string;
  startIso: string;
  durationHours: number;
}

export interface SmpRuleItem {
  num: string;
  title: string;
  detail: string;
  penalty: string;
}

export interface SmpServerConfig {
  javaIp: string;
  javaPort: string;
  bedrockIp: string;
  bedrockPort: string;
  version: string;
  seasonName: string;
  difficulty: 'Easy' | 'Normal' | 'Hard';
  crossplayEnabled: boolean;
  whitelistRequired: boolean;
  voiceChatEnabled: boolean;
  worldMapUrl: string;
  voteUrl: string;
  storeUrl: string;
  statusQueryHost: string;
  spawnCoords: string;
  marketCoords: string;
  arenaCoords: string;
  netherHubCoords: string;
}

export interface LaunchCountdownConfig {
  enabled: boolean;
  label: string;
  targetIso: string;
  liveMessage: string;
}

export type LeaderboardCategory = 'Playtime' | 'Balance' | 'Kills' | 'Builds' | 'Events';

export interface LeaderboardEntry {
  id: string;
  ign: string;
  category: LeaderboardCategory;
  value: number;
  unit: string;
  clan?: string;
  badge?: string;
}

export type TeamRoleCategory = 'Owner' | 'Admin' | 'Moderator' | 'Builder' | 'Helper';
export type TeamImageSide = 'auto' | 'left' | 'right';
export type TeamImageAlign = 'bottom' | 'center' | 'top';

export interface TeamSocialLink {
  id: string;
  label: string;
  url: string;
}

export interface TeamMember {
  id: string;
  name: string;
  ign: string;
  role: string;
  category: TeamRoleCategory;
  bio: string;
  avatarUrl: string;
  discordHandle?: string;
  youtubeHandle?: string;
  specialty?: string;
  socialLinks?: TeamSocialLink[];
  imageSide?: TeamImageSide;
  imageAlign?: TeamImageAlign;
}

export type PlayerAuthMethod = 'discord_oauth' | 'discord_lookup' | 'google';

export interface PlayerProfile {
  id: string;
  minecraftName: string;
  minecraftUuid: string;
  edition: 'java' | 'bedrock';
  discordId: string;
  discordUsername: string;
  discordGlobalName: string;
  discordAvatarUrl: string;
  authMethod?: PlayerAuthMethod;
  discordServerVerified?: boolean;
  googleUid?: string;
  discordSyncedNickname?: string;
  discordNicknameSyncStatus?: 'synced' | 'skipped' | 'failed';
  discordNicknameSyncNote?: string;
  verifiedAt: string;
  updatedAt: string;
  bio: string;
  favoriteMode: string;
  clan: string;
  playstyleTag: string;
}

export interface UnregisteredPlayerRecord {
  id: string;
  minecraftName: string;
  minecraftUuid: string;
  edition: 'java' | 'bedrock';
  reason: 'pending_code' | 'seen_unverified' | 'admin_unverified';
  activeCode?: string | null;
  codeExpiresAt?: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  attempts: number;
}

export interface SiteCustomization {
  // Visual Theme & Colors
  primaryAccentColor: string;
  heroStartColor: string;
  heroEndColor: string;
  pageBgColor: string;
  surfaceTintColor: string;
  inkColor: string;
  headerBgColor?: string;
  footerBgColor?: string;
  displayFont: DisplayFontOption;
  showBackgroundGrid: boolean;
  containerWidth: ContainerWidthOption;
  cardRadius: CardRadiusOption;

  // Festival Theme, Decorations & Security
  festivalDecorationsEnabled?: boolean;
  festivalTheme?: FestivalThemeMode;
  festivalBannerText?: string;
  festivalConfig?: SeasonalFestivalConfig;
  disableDevTools?: boolean;
  enableButtonShine?: boolean;
  buttonShineSpeed?: 'slow' | 'normal' | 'fast';

  // Brand & Media Assets
  logoUrl: string;
  mascotUrl: string;
  showMascot: boolean;
  heroLayout: HeroLayoutOption;

  // Header & Navigation Labels
  headerCtaLabel: string;
  navHomeLabel: string;
  navSmpLabel?: string;
  navLeaderboardLabel?: string;
  navTeamLabel?: string;
  navAboutLabel: string;
  navRequirementsLabel: string;
  navTrackLabel: string;
  navVerifyLabel?: string;
  navPollsLabel?: string;
  showSmpNav?: boolean;
  showLeaderboardNav?: boolean;
  showTeamNav?: boolean;
  showPollsNav?: boolean;
  showPollsSection?: boolean;
  pollsSectionTitle?: string;
  showAboutNav?: boolean;
  showRulesNav?: boolean;
  showVerifyNav?: boolean;
  showSignInButton?: boolean;
  showHeaderCta?: boolean;
  verifyPageTitle?: string;
  verifyPageSubtitle?: string;

  // Announcement Bar (Site-wide top strip)
  announcementEnabled?: boolean;
  announcementText?: string;
  announcementLinkLabel?: string;
  announcementLinkUrl?: string;

  // Homepage Hero & Sections
  heroEyebrow: string;
  heroTitle: string;
  heroPrimaryCta: string;
  heroSecondaryCta: string;
  heroLeftText?: string;
  heroRightText?: string;
  heroWatermarkText?: string;
  heroCalloutLeft?: string;
  heroCalloutRight?: string;
  heroDockTagline?: string;
  showHeroDock?: boolean;
  showRealmsSection?: boolean;
  realmsSectionTitle?: string;
  showShieldBanner?: boolean;
  shieldBannerTitle?: string;
  shieldBannerPillars?: string[];
  promoBannerTitle?: string;
  promoBannerBody?: string;
  showDirectorySection: boolean;
  showChatDemoSection: boolean;
  chatDemoEyebrow: string;
  chatDemoTitle: string;
  chatDemoDescription: string;
  chatScenarios: ChatScenarioItem[];

  // About Page
  aboutEyebrow: string;
  aboutTitle: string;
  aboutSubtitle: string;
  aboutPermissionTitle: string;
  aboutPermissionBody: string;
  aboutResponsibilities: SiteResponsibilityItem[];

  // Requirements Page
  requirementsEyebrow: string;
  requirementsTitle: string;
  requirementsSubtitle: string;
  processTitle: string;
  processSteps: ProcessStepItem[];

  // Apply & Track Pages
  applyTitle: string;
  applySubtitle: string;
  trackTitle: string;
  trackSubtitle: string;

  // Footer & Social Links
  footerDescription: string;
  footerCopyright: string;
  youtubeChannelLink: string;
  discordInviteLink: string;
  showLegalLinks: boolean;
  showFooterServerInfo?: boolean;
  showFooterExploreLinks?: boolean;
  footerContactEmail?: string;
  allowApplicantDm?: boolean;

  // Tamil Ulagam SMP Server Settings
  smpConfig?: SmpServerConfig;
  smpWarps?: SmpWarpItem[];
  smpEvents?: SmpEventItem[];
  smpCommands?: SmpCommandItem[];
  smpRules?: SmpRuleItem[];

  // Launch Countdown Timer (Home Hero)
  launchCountdown?: LaunchCountdownConfig;

  // Leaderboard & Team Directory
  leaderboardSeasonLabel?: string;
  leaderboardEntries?: LeaderboardEntry[];
  teamMembers?: TeamMember[];
}

export interface RecruitmentConfig {
  id: string;
  channelName: string;
  channelTagline: string;
  availability: AvailabilityMode;
  availabilityBanner: string;
  requirements: string[];
  questions: ApplicationQuestion[];
  siteCustomization: SiteCustomization;
  programs: ApplicationProgram[];
  updatedBy: string;
  updatedAt: Date | null;
}

export interface ModeratorApplicationInput {
  programId?: string;
  programTitle?: string;
  // Step 1: Personal Information
  fullName: string;
  email: string;
  age: number;
  country: string;
  discordHandle?: string;
  discordUserId?: string;
  preferredContact?: PreferredContactMethod;
  // Step 2: YouTube Information
  youtubeChannelName: string;
  youtubeChannelUrl: string;
  youtubeHandle: string;
  subscriberCount: string;
  channelCreationYear: string;
  // Step 3: YouTube Experience
  previouslyModerator: 'Yes' | 'No';
  watchingDuration: string;
  livestreamFrequency: string;
  chatActivity: string;
  moderatedOtherChannels: string;
  // Step 4: Application Questions
  answers: Record<string, string>;
  // Step 5: Agreements
  acceptedPrivacyPolicy: boolean;
  confirmedAccuracy: boolean;
}

export interface ModeratorApplication extends ModeratorApplicationInput {
  id: string;
  lookupHash: string;
  applicantUid?: string;
  programId: string;
  programTitle: string;
  status: ApplicationStatus;
  privateAdminNotes: string;
  publicApplicantNotes: string;
  reviewedBy: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface ApplicationStatusLookup {
  lookupHash: string;
  applicationId: string;
  programId?: string;
  programTitle?: string;
  applicantName: string;
  youtubeHandle: string;
  status: ApplicationStatus;
  publicApplicantNotes: string;
  submittedAt: Date | null;
  updatedAt: Date | null;
}

export interface EmailDeliveryLog {
  id: string;
  applicationId: string;
  recipientName: string;
  recipientEmail: string;
  templateKey: EmailTemplateKey;
  subject: string;
  deliveryStatus: 'sent' | 'preview_only' | 'failed';
  provider: string;
  errorMessage: string;
  triggeredBy: string;
  createdAt: Date | null;
}

export type AdminPermissionKey =
  | 'reviewApplications'
  | 'deleteApplications'
  | 'customizeSite'
  | 'managePrograms'
  | 'manageDiscord'
  | 'manageEmails'
  | 'manageTeam';

export type AdminPermissions = Record<AdminPermissionKey, boolean>;

export const ALL_ADMIN_PERMISSIONS: AdminPermissions = {
  reviewApplications: true,
  deleteApplications: true,
  customizeSite: true,
  managePrograms: true,
  manageDiscord: true,
  manageEmails: true,
  manageTeam: true,
};

export const DEFAULT_REVIEWER_PERMISSIONS: AdminPermissions = {
  reviewApplications: true,
  deleteApplications: false,
  customizeSite: false,
  managePrograms: false,
  manageDiscord: false,
  manageEmails: true,
  manageTeam: false,
};

export const ADMIN_PERMISSION_META: Array<{
  key: AdminPermissionKey;
  label: string;
  description: string;
}> = [
  {
    key: 'reviewApplications',
    label: 'Review Applications & DM',
    description: 'View applicant details, change statuses, write notes, and reply in Portal DM.',
  },
  {
    key: 'deleteApplications',
    label: 'Delete Applications',
    description: 'Permanently delete single or selected application records.',
  },
  {
    key: 'customizeSite',
    label: 'Site Customizer',
    description: 'Edit portal theme colors, branding, hero copy, and footer links.',
  },
  {
    key: 'managePrograms',
    label: 'Programs & Questions',
    description: 'Open/pause recruitment and edit moderator tracks, requirements, and questions.',
  },
  {
    key: 'manageDiscord',
    label: 'Discord Integration',
    description: 'Configure Discord webhook URL, Bot Token, and DM alert settings.',
  },
  {
    key: 'manageEmails',
    label: 'Email Templates & Logs',
    description: 'Preview HTML notification templates and view email delivery logs.',
  },
  {
    key: 'manageTeam',
    label: 'Managing Team & Invites',
    description: 'Invite teammates via Email/Discord DM, edit permissions, and view audit logs.',
  },
];

export const ADMIN_ROLE_PRESETS: Array<{
  id: string;
  label: string;
  roleLabel: string;
  permissions: AdminPermissions;
}> = [
  {
    id: 'reviewer',
    label: 'Moderator Reviewer',
    roleLabel: 'Moderator Reviewer',
    permissions: { ...DEFAULT_REVIEWER_PERMISSIONS },
  },
  {
    id: 'content_manager',
    label: 'Site & Program Manager',
    roleLabel: 'Program Manager',
    permissions: {
      reviewApplications: true,
      deleteApplications: false,
      customizeSite: true,
      managePrograms: true,
      manageDiscord: false,
      manageEmails: true,
      manageTeam: false,
    },
  },
  {
    id: 'comms_lead',
    label: 'Discord & Comms Lead',
    roleLabel: 'Comms Lead',
    permissions: {
      reviewApplications: true,
      deleteApplications: false,
      customizeSite: false,
      managePrograms: false,
      manageDiscord: true,
      manageEmails: true,
      manageTeam: false,
    },
  },
  {
    id: 'co_owner',
    label: 'Full Co-Owner',
    roleLabel: 'Co-Owner',
    permissions: { ...ALL_ADMIN_PERMISSIONS },
  },
];

export function resolveAdminPermissions(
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

export interface AdminRecord {
  userId: string;
  email: string;
  grantedBy: string;
  roleLabel?: string;
  inviteId?: string;
  permissions?: AdminPermissions;
  createdAt: Date | null;
}

export interface CustomAdminAccount {
  email: string;
  displayName: string;
  roleLabel: string;
  status: 'active' | 'disabled';
  notes: string;
  permissions: AdminPermissions;
  createdBy: string;
  createdByEmail: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface ApplicationDirectMessage {
  id: string;
  applicationId: string;
  senderUid: string;
  senderRole: 'admin' | 'applicant';
  senderName: string;
  senderEmail: string;
  body: string;
  createdAt: Date | null;
}

export interface DiscordNotificationConfig {
  id: 'discord';
  enabled: boolean;
  webhookUrl: string;
  botUsername: string;
  avatarUrl: string;
  mentionRoleId: string;
  embedColor: string;
  notifyOnSubmitted: boolean;
  notifyOnStatusChange: boolean;
  notifyOnAdminInvite: boolean;
  dmEnabled?: boolean;
  dmRecipientUserIds?: string;
  botToken?: string;
  notifyApplicantStatusDm?: boolean;
  botPresence?: DiscordBotPresenceConfig & { updatedAt?: string };
  previousBotStatuses?: DiscordBotSavedStatus[];
  updatedBy: string;
  updatedAt: Date | null;
}

export interface AdminInviteConfig {
  id: 'invite_config';
  invitesEnabled: boolean;
  defaultExpiryHours: number;
  defaultRoleLabel: string;
  requireExactEmailMatch: boolean;
  customWelcomeNote: string;
  updatedBy: string;
  updatedAt: Date | null;
}

export type AdminInviteStatus = 'pending' | 'accepted' | 'revoked';

export interface AdminInviteRecord {
  id: string;
  invitedEmail: string;
  invitedBy: string;
  invitedByEmail: string;
  roleLabel: string;
  welcomeNote: string;
  targetDiscordUserId?: string;
  permissions?: AdminPermissions;
  status: AdminInviteStatus;
  acceptedByUid: string;
  expiresAt: Date | null;
  acceptedAt: Date | null;
  createdAt: Date | null;
}

export interface ActivityReportEntry {
  id: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  category: 'application' | 'config' | 'email' | 'admin';
  action: string;
  targetId: string;
  summary: string;
  createdAt: Date | null;
}

export const BOOTSTRAPPED_ADMIN_EMAILS: readonly string[] = [
  'ag2ktamilan@gmail.com',
  'teamsodacrafttamil@gmail.com',
];

export const BOOTSTRAPPED_ADMIN_EMAIL = BOOTSTRAPPED_ADMIN_EMAILS[0];

export function isBootstrappedAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return BOOTSTRAPPED_ADMIN_EMAILS.some((adminEmail) => adminEmail.toLowerCase() === normalized);
}

export const APPLICATION_STATUSES: ApplicationStatus[] = [
  'Submitted',
  'Under Review',
  'Shortlisted',
  'Accepted',
  'Rejected',
];

export const DEFAULT_SMP_CONFIG: SmpServerConfig = {
  javaIp: 'play.tamilulagam.in',
  javaPort: '25565',
  bedrockIp: 'pe.tamilulagam.in',
  bedrockPort: '19132',
  version: '1.21.4 PaperMC',
  seasonName: 'Season 1 — Reborn',
  difficulty: 'Hard',
  crossplayEnabled: true,
  whitelistRequired: true,
  voiceChatEnabled: true,
  worldMapUrl: '',
  voteUrl: '',
  storeUrl: '',
  statusQueryHost: '',
  spawnCoords: 'X: 0  Y: 72  Z: 0',
  marketCoords: 'X: 148  Y: 70  Z: -92',
  arenaCoords: 'X: -260  Y: 68  Z: 215',
  netherHubCoords: 'X: 0  Y: 128  Z: 0',
};

export const DEFAULT_LAUNCH_COUNTDOWN: LaunchCountdownConfig = {
  enabled: true,
  label: 'Season 1 Grand Launch Countdown',
  targetIso: '2026-12-27T13:00:00.000Z',
  liveMessage: 'Season 1 Is Now Live — Join Today!',
};

export const LEADERBOARD_CATEGORIES: LeaderboardCategory[] = [
  'Playtime',
  'Balance',
  'Kills',
  'Builds',
  'Events',
];

export const TEAM_ROLE_CATEGORIES: TeamRoleCategory[] = [
  'Owner',
  'Admin',
  'Moderator',
  'Builder',
  'Helper',
];

export const DEFAULT_LEADERBOARD_ENTRIES: LeaderboardEntry[] = [];

export const DEFAULT_TEAM_MEMBERS: TeamMember[] = [
  {
    id: 'owner-tamil-ulagam',
    name: 'Tamil Ulagam Founder',
    ign: 'TamilUlagam',
    role: 'Server Owner & Founder',
    category: 'Owner',
    bio: 'Leads Season 1 world design, server stability, YouTube livestreams, and community events for Java and Bedrock players.',
    avatarUrl: '/assets/aistudio/image_de800389.png',
    discordHandle: '',
    youtubeHandle: '@TamilUlagam',
    specialty: 'Server Management & Events',
  },
];

export const DEFAULT_SMP_COMMANDS: SmpCommandItem[] = [
  {
    command: '/claim',
    category: 'Claims',
    description: 'Inspect your active land claim or check claim blocks balance (also use a Golden Shovel).',
    example: '/claim',
  },
  {
    command: '/trust <player>',
    category: 'Claims',
    description: 'Allow a teammate to build, open chests, and interact inside your claimed land.',
    example: '/trust KarthikMC',
  },
  {
    command: '/untrust <player>',
    category: 'Claims',
    description: 'Remove build and container permissions for a player on your claim.',
    example: '/untrust PlayerName',
  },
  {
    command: '/abandonclaim',
    category: 'Claims',
    description: 'Release the land claim you are standing in and refund your claim blocks.',
    example: '/abandonclaim',
  },
  {
    command: '/bal',
    category: 'Economy',
    description: 'Check your current Tamil Ulagam coin balance.',
    example: '/bal',
  },
  {
    command: '/pay <player> <amount>',
    category: 'Economy',
    description: 'Send coins directly to another player for builds, materials, or trades.',
    example: '/pay Aravind 500',
  },
  {
    command: '/ah',
    category: 'Economy',
    description: 'Open the cross-server player Auction House to buy and sell survival items.',
    example: '/ah',
  },
  {
    command: '/ah sell <price>',
    category: 'Economy',
    description: 'List the item currently held in your main hand on the Auction House.',
    example: '/ah sell 250',
  },
  {
    command: '/team create <name>',
    category: 'Teams',
    description: 'Start a clan or village team with shared chat and optional team home.',
    example: '/team create Madurai',
  },
  {
    command: '/team invite <player>',
    category: 'Teams',
    description: 'Invite a trusted friend to join your Tamil Ulagam clan.',
    example: '/team invite SuryaPlayz',
  },
  {
    command: '/team chat',
    category: 'Teams',
    description: 'Toggle private clan chat so you can coordinate builds and raids quietly.',
    example: '/team chat',
  },
  {
    command: '/spawn',
    category: 'Warps',
    description: 'Teleport back to the central spawn plaza safely.',
    example: '/spawn',
  },
  {
    command: '/sethome <name>',
    category: 'Warps',
    description: 'Save your base location for quick return after mining or exploring.',
    example: '/sethome base',
  },
  {
    command: '/home <name>',
    category: 'Warps',
    description: 'Return to a saved home waypoint after a short warmup timer.',
    example: '/home base',
  },
  {
    command: '/tpa <player>',
    category: 'Warps',
    description: 'Request permission to teleport to another online player.',
    example: '/tpa PriyaBuilds',
  },
  {
    command: '/report <player> <reason>',
    category: 'Safety',
    description: 'Alert online staff immediately about griefing, hacking, or chat abuse.',
    example: '/report Name stole diamonds',
  },
  {
    command: '/co inspect',
    category: 'Safety',
    description: 'Staff rollback inspection mode used to check who placed or broke a block.',
    example: '/co inspect',
  },
  {
    command: '/rules',
    category: 'Safety',
    description: 'View the latest Tamil Ulagam SMP survival and chat rules inside Minecraft.',
    example: '/rules',
  },
];

export const DEFAULT_SMP_WARPS: SmpWarpItem[] = [];

export const DEFAULT_SMP_EVENTS: SmpEventItem[] = [];

export const DEFAULT_SMP_RULES: SmpRuleItem[] = [
  {
    num: '01',
    title: 'Zero Griefing or Stealing',
    detail: 'Do not break, modify, or loot any player build, farm, chest, or pet — claimed or unclaimed. Always respect distance when building nearby.',
    penalty: 'Rollback + 7-Day Ban (Permanent on repeat)',
  },
  {
    num: '02',
    title: 'No Hacks, X-Ray, or Dupes',
    detail: 'Client mods are limited to performance, shaders, minimaps (no player radar), and Simple Voice Chat. X-Ray, KillAura, Fly, and item duplication are banned.',
    penalty: 'Immediate Permanent Ban & Wipe',
  },
  {
    num: '03',
    title: 'Respectful Tamil & English Chat',
    detail: 'Keep in-game chat, voice chat, and Discord welcoming. Harassment, hate speech, doxxing, or spamming promotional links are not tolerated.',
    penalty: 'Mute / Warning → 3-Day Ban',
  },
  {
    num: '04',
    title: 'Consensual PvP Only',
    detail: 'Attacking players outside designated PvP arenas without clear agreement, trap portals, and bed/spawn killing are strictly prohibited.',
    penalty: 'Items Returned + 48-Hour Ban',
  },
  {
    num: '05',
    title: 'Keep Farms Lag-Friendly',
    detail: 'Avoid huge unlit entity stacks, always-on redstone clocks near spawn, and chunk-loading exploits so crossplay players stay smooth.',
    penalty: 'Farm Disabled + Staff Warning',
  },
  {
    num: '06',
    title: 'Fair Player Economy & Trades',
    detail: 'Honor agreed prices in player shops and Auction House deals. Fake giveaways, scamming newcomers, or abusing market bugs are penalized.',
    penalty: 'Trade Reversal + Economy Freeze',
  },
];

export const DEFAULT_REQUIREMENTS: string[] = [
  'Respect all Tamil Ulagam SMP rules: no griefing, stealing, X-Ray, or hacked clients.',
  'Active Minecraft Java or Bedrock (MCPE) account.',
  'Friendly, mature communication in Tamil or English across chat and Discord.',
  'Keep builds at least 150 blocks from unclaimed neighbors unless invited.',
  'Read the Golden Shovel land-claim guide before setting up your permanent base.',
  'Use your real Minecraft IGN (case-sensitive) so whitelist access works smoothly.',
];

export const DEFAULT_QUESTIONS: ApplicationQuestion[] = [
  {
    id: 'q_ign',
    prompt: 'What is your exact Minecraft username (IGN) and edition (Java / Bedrock)?',
    placeholder: 'e.g. KarthikMC · Java 1.21.4 (or Bedrock gamertag with dot prefix)',
    required: true,
    type: 'short_text',
  },
  {
    id: 'q_playstyle',
    prompt: 'What kind of SMP player are you?',
    required: true,
    type: 'select',
    options: ['Builder & Architect', 'Redstone & Farms', 'Explorer & Adventurer', 'PvP & Clan Events', 'Chill Community Survival'],
  },
  {
    id: 'q_why',
    prompt: 'Why do you want to join Tamil Ulagam SMP?',
    placeholder: 'Tell us what you enjoy in survival multiplayer and what you hope to build...',
    required: true,
  },
  {
    id: 'q_grief',
    prompt: 'How would you respond if you discover a neighbor base was griefed or looted?',
    placeholder: 'Explain why you leave the scene untouched and report it using /report...',
    required: true,
  },
  {
    id: 'q_conflict',
    prompt: 'What would you do if another player asks for PvP or disputes a shop trade?',
    placeholder: 'Describe how you keep gameplay fair and respectful...',
    required: true,
  },
  {
    id: 'q_hours',
    prompt: 'How often do you plan to play each week and in which timezone?',
    placeholder: 'e.g. 6–10 hours/week, evenings IST (UTC+5:30)',
    required: true,
    type: 'short_text',
  },
];

export const DEFAULT_RESPONSIBILITIES: SiteResponsibilityItem[] = [
  {
    num: '01',
    title: 'Crossplay Survival (Java + Bedrock)',
    detail: 'Play together seamlessly from PC Java Edition and mobile Bedrock/MCPE in one shared Tamil world.',
  },
  {
    num: '02',
    title: 'Protected Land Claims',
    detail: 'Guard bases, storage rooms, and farms with Golden Shovel claims, trust lists, and full block-rollback protection.',
  },
  {
    num: '03',
    title: 'Player Economy & Shops',
    detail: 'Open market stalls near spawn, list gear on the Auction House, and trade directly with server coins.',
  },
  {
    num: '04',
    title: 'Clans, Alliances & Events',
    detail: 'Create Tamil Ulagam teams, build shared towns, and enter weekly Build Battles and PvP tournaments.',
  },
  {
    num: '05',
    title: 'Proximity Voice Chat',
    detail: 'Optional Simple Voice Chat support for natural conversations during group raids, temple builds, and streams.',
  },
  {
    num: '06',
    title: 'Active Moderation & Backups',
    detail: 'Dedicated Tamil Ulagam staff, CoreProtect rollbacks, anti-cheat checks, and automated daily world backups.',
  },
];

export const DEFAULT_PROCESS_STEPS: ProcessStepItem[] = [
  {
    num: '01',
    label: '01. Choose Your Track',
    detail: 'Pick Whitelist Access, SMP Staff, Builder Crew, or Creator track based on how you want to join.',
  },
  {
    num: '02',
    label: '02. Submit Your IGN & Answers',
    detail: 'Sign in with Google, enter your Minecraft username, and complete the quick intake steps.',
  },
  {
    num: '03',
    label: '03. Staff Review Queue',
    detail: 'Our admins verify your application, rule understanding, and community fit.',
  },
  {
    num: '04',
    label: '04. Join the Server',
    detail: 'Track live status with your Application ID; once accepted, your IGN is whitelisted to join.',
  },
];

export const DEFAULT_CHAT_SCENARIOS: ChatScenarioItem[] = [
  {
    id: 'grief',
    tab: 'Grief Alert',
    viewer: 'KarthikMC',
    message: 'Someone broke into my village warehouse and stole shulker boxes while I was offline!',
    modAction: 'CoreProtect inspected, offender banned & blocks rolled back',
    reply: 'Your warehouse is restored. Use /claim and check /trust to keep storage protected.',
  },
  {
    id: 'newplayer',
    tab: 'Bedrock Join',
    viewer: '.PriyaPE',
    message: 'Vanakkam! First time joining from mobile — how do I claim my starter house?',
    modAction: 'Starter kit shared & claim guide pinned',
    reply: 'Welcome Priya! Grab a Golden Shovel at /spawn and right-click two opposite corners to claim.',
  },
  {
    id: 'trade',
    tab: 'Shop Dispute',
    viewer: 'AravindBuilds',
    message: 'I paid 1,200 coins for an elytra trade and the player logged off without dropping it.',
    modAction: 'Trade logs verified, coins refunded & scammer suspended',
    reply: 'Funds returned! For high-value trades, always list items securely using /ah sell.',
  },
  {
    id: 'lag',
    tab: 'Redstone Help',
    viewer: 'SuryaRedstone',
    message: 'My bamboo farm clock seems to drop server TPS when chunks stay loaded.',
    modAction: 'Added daylight sensor kill-switch & optimized hoppers',
    reply: 'Thanks for flagging it early! Switching to an observer clock keeps the server smooth for everyone.',
  },
];

export const DEFAULT_PROGRAMS: ApplicationProgram[] = [
  {
    id: 'smp-whitelist',
    title: 'SMP Whitelist Access',
    badge: 'Season 1 Open',
    description:
      'Apply to join Tamil Ulagam SMP on Java or Bedrock and start building in our survival world.',
    availability: 'open',
    accentColor: '#047857',
    ctaLabel: 'Apply for Whitelist',
    minimumAge: 13,
    applyInstructions:
      'Enter your exact Minecraft IGN (add your YouTube handle in Step 2 so our team can identify you) and answer honestly.',
    successMessage:
      'Save your unique Application ID below. Once approved, our staff will add your Minecraft username to the Season 1 whitelist.',
    sectionHeadings: {
      personalTitle: 'PLAYER DETAILS',
      youtubeTitle: 'COMMUNITY & YOUTUBE PROFILE',
      experienceTitle: 'MINECRAFT & SMP EXPERIENCE',
      questionsTitle: 'WHITELIST QUESTIONS',
    },
    requirements: DEFAULT_REQUIREMENTS,
    questions: DEFAULT_QUESTIONS,
  },
  {
    id: 'yt-moderator',
    title: 'SMP Staff & Moderator',
    badge: 'Staff Team',
    description:
      'Protect Tamil Ulagam in-game survival chat, inspect grief reports, and keep YouTube livestreams welcoming.',
    availability: 'open',
    accentColor: '#0E7490',
    ctaLabel: 'Apply for Staff',
    minimumAge: 15,
    applyInstructions:
      'Share real experience moderating Minecraft servers, handling grief rollbacks, or keeping live chats calm.',
    successMessage:
      'Your Staff & Moderator application is recorded. Track review updates anytime with your Application ID.',
    sectionHeadings: {
      personalTitle: 'TELL US ABOUT YOURSELF',
      youtubeTitle: 'YOUR YOUTUBE PROFILE',
      experienceTitle: 'MODERATION EXPERIENCE',
      questionsTitle: 'STAFF SCENARIO QUESTIONS',
    },
    requirements: [
      'Active on Tamil Ulagam SMP or Discord for at least 1 month.',
      'Fair, calm decision-making during disputes and raids.',
      'Willing to learn CoreProtect, vanish, and mute/ban guidelines.',
      'Comfortable communicating clearly in Tamil and English.',
    ],
    questions: [
      {
        id: 'q_staff_ign',
        prompt: 'What is your Minecraft IGN, Discord username, and active timezone?',
        placeholder: 'e.g. IGN: VikramSMP · Discord: vikram · IST (UTC+5:30)',
        required: true,
        type: 'short_text',
      },
      {
        id: 'q_staff_exp',
        prompt: 'Have you moderated a Minecraft SMP or YouTube livestream before?',
        required: true,
        type: 'yes_no',
      },
      {
        id: 'q_staff_grief',
        prompt: 'Explain step-by-step how you verify a grief report before issuing a ban.',
        placeholder: 'Check claim logs, CoreProtect history, screenshots, and rule penalty tier...',
        required: true,
        type: 'textarea',
      },
      {
        id: 'q_staff_hours',
        prompt: 'How many hours per week can you actively moderate?',
        required: true,
        type: 'select',
        options: ['4–7 hours/week', '7–14 hours/week', '14–21 hours/week', '21+ hours/week'],
      },
    ],
  },
  {
    id: 'smp-builder',
    title: 'Builder & Event Crew',
    badge: 'Creative Team',
    description:
      'Design spawn upgrades, seasonal arenas, event minigames, and lore landmarks for the community.',
    availability: 'open',
    accentColor: '#B45309',
    ctaLabel: 'Apply as Builder',
    minimumAge: 13,
    applyInstructions:
      'Share your favorite building styles (South Indian temples, medieval towns, landscaping, or redstone arenas).',
    successMessage:
      'Thanks for applying to the Builder & Event Crew! Keep your Application ID to check our team feedback.',
    requirements: [
      'Strong sense of scale, block palettes, lighting, and interior detail.',
      'Able to collaborate on shared builds without overwriting teammates.',
      'Interest in designing fun weekend community events and minigames.',
    ],
    questions: [
      {
        id: 'q_build_style',
        prompt: 'Which build styles are you strongest at?',
        required: true,
        type: 'select',
        options: ['South Indian / Temple', 'Medieval / Village', 'Terraforming & Nature', 'Redstone & Minigames', 'Modern / Mega Bases'],
      },
      {
        id: 'q_build_portfolio',
        prompt: 'Describe or link screenshots/videos of your past Minecraft builds.',
        placeholder: 'Share unlisted YouTube links, Imgur/portfolio links, or describe projects...',
        required: true,
        type: 'textarea',
      },
      {
        id: 'q_build_event',
        prompt: 'Pitch one fun weekend event you would host for Tamil Ulagam players.',
        placeholder: 'e.g. Treasure hunt across the river temples with riddles in Tamil...',
        required: true,
        type: 'textarea',
      },
    ],
  },
  {
    id: 'clips-editor',
    title: 'Clips & Shorts Creator',
    badge: 'Creator Studio',
    description:
      'Capture funny SMP raids, clan moments, and epic builds as crisp Tamil Shorts and highlight videos.',
    availability: 'open',
    accentColor: '#0F766E',
    ctaLabel: 'Apply as Creator',
    minimumAge: 14,
    applyInstructions:
      'Tell us your editing software and share Replay Mod / cinematic or Shorts editing experience.',
    successMessage:
      'Application received! Our creator team will review your editing background and update your tracker.',
    requirements: [
      'Can record clean Minecraft footage (Replay Mod / OBS / mobile capture).',
      'Experience editing vertical 9:16 Shorts with crisp Tamil/English captions.',
      'Uses copyright-safe audio and credits builders properly.',
    ],
    questions: [
      {
        id: 'q_clip_software',
        prompt: 'Which editing software do you mainly use?',
        required: true,
        type: 'select',
        options: ['Premiere Pro', 'DaVinci Resolve', 'CapCut / Mobile', 'After Effects', 'Other'],
      },
      {
        id: 'q_clip_portfolio',
        prompt: 'Share links or describe your past Minecraft edits.',
        placeholder: 'Paste unlisted YouTube/Shorts links or describe your style...',
        required: true,
        type: 'textarea',
      },
    ],
  },
];

export const PROGRAM_PRESETS: Array<{
  presetId: string;
  label: string;
  program: Omit<ApplicationProgram, 'id'> & { slug: string };
}> = [
  {
    presetId: 'smp-whitelist',
    label: 'SMP Whitelist',
    program: {
      slug: 'smp-whitelist',
      title: 'SMP Whitelist Access',
      badge: 'Season 1 Open',
      description: 'Apply to join Tamil Ulagam SMP on Java or Bedrock.',
      availability: 'open',
      accentColor: '#047857',
      ctaLabel: 'Apply for Whitelist',
      minimumAge: 13,
      applyInstructions: 'Enter your exact Minecraft IGN and edition so staff can whitelist you quickly.',
      successMessage: 'Thank you for applying! Save your Application ID to check whitelist approval status.',
      requirements: DEFAULT_REQUIREMENTS,
      questions: DEFAULT_QUESTIONS.map((q) => ({ ...q })),
    },
  },
  {
    presetId: 'yt-moderator',
    label: 'SMP Staff & Moderator',
    program: {
      slug: 'yt-moderator',
      title: 'SMP Staff & Moderator',
      badge: 'Staff Team',
      description: 'Keep in-game survival chat, grief reports, and livestreams friendly and fair.',
      availability: 'open',
      accentColor: '#0E7490',
      ctaLabel: 'Apply for Staff',
      minimumAge: 15,
      applyInstructions: 'Share real examples of handling grief reports and keeping community chat calm.',
      successMessage: 'Thank you for applying to the staff team! Track review updates anytime.',
      requirements: DEFAULT_REQUIREMENTS,
      questions: DEFAULT_QUESTIONS.slice(0, 5).map((q) => ({ ...q })),
    },
  },
  {
    presetId: 'discord-moderator',
    label: 'Discord Helper',
    program: {
      slug: 'discord-moderator',
      title: 'Discord Community Helper',
      badge: 'Community Server',
      description: 'Guide new Java and Bedrock players on Discord and moderate channels.',
      availability: 'open',
      accentColor: '#2563EB',
      ctaLabel: 'Apply for Helper',
      minimumAge: 15,
      applyInstructions: 'Include your Discord experience, active hours, and familiarity with crossplay troubleshooting.',
      successMessage: 'Your Discord Helper application is recorded. Keep your Application ID handy.',
      requirements: [
        'Active in Tamil Ulagam Discord for at least 2 months.',
        'Knows how Bedrock players connect with port 19132.',
        'Calm conflict resolution and helpful written communication.',
      ],
      questions: [
        {
          id: 'q_disc_handle',
          prompt: 'What is your Discord username and daily active timezone?',
          placeholder: 'e.g. username · IST (UTC+5:30)',
          required: true,
          type: 'short_text',
        },
        {
          id: 'q_disc_exp',
          prompt: 'Have you moderated a Discord server before?',
          required: true,
          type: 'yes_no',
        },
        {
          id: 'q_disc_conflict',
          prompt: 'How would you help a mobile player who cannot join the Bedrock server port?',
          placeholder: 'Step-by-step troubleshooting reply...',
          required: true,
          type: 'textarea',
        },
      ],
    },
  },
  {
    presetId: 'smp-builder',
    label: 'Builder & Event Crew',
    program: {
      slug: 'smp-builder',
      title: 'Builder & Event Crew',
      badge: 'Creative Team',
      description: 'Build spawn plazas, temples, arenas, and host weekend SMP events.',
      availability: 'open',
      accentColor: '#0F766E',
      ctaLabel: 'Apply as Builder',
      minimumAge: 13,
      applyInstructions: 'Share your favorite building styles and past Minecraft creations.',
      successMessage: 'Builder application received! Track your status with your Application ID.',
      requirements: [
        'Strong sense of scale, palettes, and survival-friendly detailing.',
        'Enjoys collaborating on shared towns and event arenas.',
      ],
      questions: [
        {
          id: 'q_build_portfolio',
          prompt: 'Share links or describe your best Minecraft builds.',
          placeholder: 'Paste links or describe projects...',
          required: true,
          type: 'textarea',
        },
      ],
    },
  },
];

export const DEFAULT_FESTIVAL_CONFIG: SeasonalFestivalConfig = {
  enabled: true,
  scheduleMode: 'always_on',
  activeStartIso: '',
  activeEndIso: '',
  theme: 'winter',
  seasonBadge: '',
  showHeroSeasonalBadge: true,
  showBanner: true,
  bannerText: '',
  bannerSubtext: '',
  bannerLinkUrl: '',
  bannerBgColor: '',
  bannerTextColor: '#FFFFFF',
  showAmbientLights: false,
  showTopGarland: true,
  garlandStyle: 'auto',
  garlandOpacity: 95,
  showFloatingParticles: false,
  particleStyle: 'auto',
  particleCount: 14,
  particleSpeed: 'normal',
  particleSize: 'medium',
  particleOpacity: 90,
  showCornerOrnaments: true,
  cornerLeftStyle: 'auto',
  cornerRightStyle: 'auto',
  cornerShowOnMobile: false,
  weatherMode: 'clear',
  weatherIntensity: 'moderate',
  weatherWind: 'breeze',
  weatherOpacity: 82,
  showWeatherClouds: false,
  showLightningFlashes: true,
};

export const DEFAULT_SITE_CUSTOMIZATION: SiteCustomization = {
  primaryAccentColor: '#15803D',
  heroStartColor: '#86EFAC',
  heroEndColor: '#4ADE80',
  pageBgColor: '#F0FDF4',
  surfaceTintColor: '#DCFCE7',
  inkColor: '#052E16',
  headerBgColor: '#0B3B24',
  footerBgColor: '#0B2217',
  displayFont: 'Barlow Condensed',
  showBackgroundGrid: false,
  containerWidth: '90',
  cardRadius: 'poster',
  festivalDecorationsEnabled: true,
  festivalTheme: 'winter',
  festivalBannerText: '',
  festivalConfig: DEFAULT_FESTIVAL_CONFIG,
  disableDevTools: true,
  enableButtonShine: true,
  buttonShineSpeed: 'normal',

  logoUrl: '/assets/aistudio/image_de800389.png',
  mascotUrl: '/assets/aistudio/image_de800389.png',
  showMascot: true,
  heroLayout: 'centered',

  headerCtaLabel: 'JOIN SMP',
  navHomeLabel: 'Home',
  navSmpLabel: 'SMP Hub',
  navLeaderboardLabel: 'Leaderboard',
  navTeamLabel: 'Team',
  navAboutLabel: 'About',
  navRequirementsLabel: 'Rules',
  navTrackLabel: 'Track Status',
  navVerifyLabel: 'Verify',
  navPollsLabel: 'Polls',
  showSmpNav: true,
  showLeaderboardNav: true,
  showTeamNav: true,
  showPollsNav: true,
  showPollsSection: true,
  pollsSectionTitle: 'COMMUNITY POLLS',
  showAboutNav: true,
  showRulesNav: true,
  showVerifyNav: false,
  showSignInButton: true,
  showHeaderCta: true,
  verifyPageTitle: 'PLAYER VERIFICATION',
  verifyPageSubtitle:
    'Log in with Discord and enter the code shown in-game on the Minecraft server to link your accounts and publish your player profile.',

  announcementEnabled: false,
  announcementText: '',
  announcementLinkLabel: '',
  announcementLinkUrl: '',

  heroEyebrow: 'WELCOME TO',
  heroTitle: 'TAMIL ULAGAM SMP',
  heroPrimaryCta: 'Explore SMP Hub',
  heroSecondaryCta: 'View Leaderboard',
  heroLeftText: '',
  heroRightText: '',
  heroWatermarkText: '',
  heroCalloutLeft: '',
  heroCalloutRight: '',
  heroDockTagline: 'Friendly Tamil survival built for crossplay adventure.',
  showHeroDock: true,
  showRealmsSection: true,
  realmsSectionTitle: 'EXPLORE THE REALMS',
  showShieldBanner: true,
  shieldBannerTitle: 'FAIR & PROTECTED',
  shieldBannerPillars: ['Land Claims', 'CoreProtect', 'Active Staff'],
  promoBannerTitle: '',
  promoBannerBody:
    'Explore the Season 1 leaderboard, meet the moderators, or review the fair-play rules before diving into survival.',
  showDirectorySection: true,
  showChatDemoSection: true,
  chatDemoEyebrow: 'Safe & Fair Survival',
  chatDemoTitle: 'ACTIVE STAFF & ROLLBACK PROTECTION',
  chatDemoDescription:
    'See how {CHANNEL} handles grief alerts, new Bedrock players, shop disputes, and server performance so every build stays safe.',
  chatScenarios: DEFAULT_CHAT_SCENARIOS,

  aboutEyebrow: 'Community & Server Vision',
  aboutTitle: 'ABOUT TAMIL ULAGAM SMP',
  aboutSubtitle:
    'A crossplay Tamil Minecraft survival community bringing Java and Bedrock players together to build, trade, and explore without griefing.',
  aboutPermissionTitle: 'Official Server Security Notice',
  aboutPermissionBody:
    '{CHANNEL} SMP never asks for your Minecraft, Microsoft, or Google password. Always verify the official Java and Bedrock server address in our SMP Hub before connecting.',
  aboutResponsibilities: DEFAULT_RESPONSIBILITIES,

  requirementsEyebrow: 'Server Rules & Joining Guide',
  requirementsTitle: 'RULES & JOINING GUIDE',
  requirementsSubtitle:
    'Read the {CHANNEL} survival fair-play rules, punishment matrix, and follow the 4 quick steps to start playing in Season 1.',
  processTitle: '4-Step Joining Guide',
  processSteps: DEFAULT_PROCESS_STEPS,

  applyTitle: 'TAMIL ULAGAM SMP',
  applySubtitle:
    'Explore server details, commands, and Season 1 highlights inside the SMP Hub.',
  trackTitle: 'TAMIL ULAGAM SMP',
  trackSubtitle:
    'Explore server details, commands, and Season 1 highlights inside the SMP Hub.',

  footerDescription:
    'Tamil Ulagam Minecraft SMP — friendly Java & Bedrock crossplay survival with protected land claims, player economy, clans, and weekly community events.',
  footerCopyright: 'Tamil Ulagam SMP Community.',
  youtubeChannelLink: '',
  discordInviteLink: '',
  showLegalLinks: true,
  showFooterServerInfo: false,
  showFooterExploreLinks: true,
  footerContactEmail: '',
  allowApplicantDm: true,
  smpConfig: DEFAULT_SMP_CONFIG,
  smpWarps: [],
  smpEvents: [],
  smpCommands: DEFAULT_SMP_COMMANDS,
  smpRules: DEFAULT_SMP_RULES,
  launchCountdown: DEFAULT_LAUNCH_COUNTDOWN,
  leaderboardSeasonLabel: 'Season 1 — Reborn',
  leaderboardEntries: DEFAULT_LEADERBOARD_ENTRIES,
  teamMembers: DEFAULT_TEAM_MEMBERS,
};

export const THEME_PRESETS: Array<{
  id: string;
  label: string;
  primaryAccentColor: string;
  heroStartColor: string;
  heroEndColor: string;
  pageBgColor: string;
  surfaceTintColor: string;
  inkColor: string;
  headerBgColor: string;
  footerBgColor: string;
  festivalTheme?: FestivalThemeMode;
  isFestival?: boolean;
}> = [
  {
    id: 'light-green',
    label: 'Light Green',
    primaryAccentColor: '#15803D',
    heroStartColor: '#86EFAC',
    heroEndColor: '#4ADE80',
    pageBgColor: '#F0FDF4',
    surfaceTintColor: '#DCFCE7',
    inkColor: '#052E16',
    headerBgColor: '#0B3B24',
    footerBgColor: '#0B2217',
  },
  {
    id: 'festival-pongal',
    label: 'Pongal Festival',
    primaryAccentColor: '#C2410C',
    heroStartColor: '#F59E0B',
    heroEndColor: '#9A3412',
    pageBgColor: '#FFFBF0',
    surfaceTintColor: '#FEF3C7',
    inkColor: '#291507',
    headerBgColor: '#7C2D12',
    footerBgColor: '#3B1206',
    festivalTheme: 'pongal',
    isFestival: true,
  },
  {
    id: 'festival-diwali',
    label: 'Deepavali Glow',
    primaryAccentColor: '#D97706',
    heroStartColor: '#7E22CE',
    heroEndColor: '#3B0764',
    pageBgColor: '#FFFDF7',
    surfaceTintColor: '#FEF3C7',
    inkColor: '#24120B',
    headerBgColor: '#4C1D95',
    footerBgColor: '#230A47',
    festivalTheme: 'diwali',
    isFestival: true,
  },
  {
    id: 'festival-winter',
    label: 'Winter Holiday',
    primaryAccentColor: '#DC2626',
    heroStartColor: '#15803D',
    heroEndColor: '#0F3D2E',
    pageBgColor: '#F8FAFC',
    surfaceTintColor: '#EFF6FF',
    inkColor: '#0F172A',
    headerBgColor: '#0F3D2E',
    footerBgColor: '#072219',
    festivalTheme: 'winter',
    isFestival: true,
  },
  {
    id: 'festival-new-year',
    label: 'New Year Gold',
    primaryAccentColor: '#CA8A04',
    heroStartColor: '#1E293B',
    heroEndColor: '#020617',
    pageBgColor: '#F8FAFC',
    surfaceTintColor: '#FEFCE8',
    inkColor: '#0F172A',
    headerBgColor: '#0F172A',
    footerBgColor: '#020617',
    festivalTheme: 'new_year',
    isFestival: true,
  },
  {
    id: 'festival-spring',
    label: 'Puthandu Blossom',
    primaryAccentColor: '#DB2777',
    heroStartColor: '#BE185D',
    heroEndColor: '#500724',
    pageBgColor: '#FFF7FB',
    surfaceTintColor: '#FCE7F3',
    inkColor: '#3B0722',
    headerBgColor: '#831843',
    footerBgColor: '#4A0723',
    festivalTheme: 'spring',
    isFestival: true,
  },
  {
    id: 'festival-summer',
    label: 'Summer Festoon',
    primaryAccentColor: '#EA580C',
    heroStartColor: '#0284C7',
    heroEndColor: '#0C4A6E',
    pageBgColor: '#F8FCFF',
    surfaceTintColor: '#E0F2FE',
    inkColor: '#082F49',
    headerBgColor: '#0369A1',
    footerBgColor: '#082F49',
    festivalTheme: 'summer',
    isFestival: true,
  },
  {
    id: 'festival-monsoon',
    label: 'Monsoon Rain',
    primaryAccentColor: '#0EA5E9',
    heroStartColor: '#38BDF8',
    heroEndColor: '#0F172A',
    pageBgColor: '#F0F9FF',
    surfaceTintColor: '#E0F2FE',
    inkColor: '#0C2D48',
    headerBgColor: '#0F2942',
    footerBgColor: '#071729',
    festivalTheme: 'monsoon',
    isFestival: true,
  },
  {
    id: 'tamil-ulagam-logo',
    label: 'Logo Emerald & Teal',
    primaryAccentColor: '#047857',
    heroStartColor: '#0B5E6B',
    heroEndColor: '#06252B',
    pageBgColor: '#F8FCFA',
    surfaceTintColor: '#ECFDF5',
    inkColor: '#092329',
    headerBgColor: '#0B5E6B',
    footerBgColor: '#06252B',
  },
  {
    id: 'classic-crimson',
    label: 'Classic Red & White',
    primaryAccentColor: '#DC2626',
    heroStartColor: '#991B1B',
    heroEndColor: '#440916',
    pageBgColor: '#FFFBFB',
    surfaceTintColor: '#FFF1F2',
    inkColor: '#1F1215',
    headerBgColor: '#5B0D18',
    footerBgColor: '#2B070C',
  },
  {
    id: 'tamil-emerald',
    label: 'Tamil Emerald',
    primaryAccentColor: '#15803D',
    heroStartColor: '#14532D',
    heroEndColor: '#071A12',
    pageBgColor: '#F6F5F1',
    surfaceTintColor: '#EDF4F0',
    inkColor: '#111A16',
    headerBgColor: '#14532D',
    footerBgColor: '#071A12',
  },
  {
    id: 'temple-gold',
    label: 'Temple Gold',
    primaryAccentColor: '#B45309',
    heroStartColor: '#78350F',
    heroEndColor: '#1C1005',
    pageBgColor: '#FAF7F0',
    surfaceTintColor: '#FEF6E7',
    inkColor: '#1C1917',
    headerBgColor: '#5C270B',
    footerBgColor: '#241106',
  },
  {
    id: 'ocean-monument',
    label: 'Ocean Prismarine',
    primaryAccentColor: '#0F766E',
    heroStartColor: '#115E59',
    heroEndColor: '#042F2E',
    pageBgColor: '#F4F8F7',
    surfaceTintColor: '#ECFDFB',
    inkColor: '#0F2221',
    headerBgColor: '#115E59',
    footerBgColor: '#042F2E',
  },
  {
    id: 'end-obsidian',
    label: 'Cobalt Realm',
    primaryAccentColor: '#1D4ED8',
    heroStartColor: '#1E3A8A',
    heroEndColor: '#0F172A',
    pageBgColor: '#F5F7FA',
    surfaceTintColor: '#EFF6FF',
    inkColor: '#0F172A',
    headerBgColor: '#1E3A8A',
    footerBgColor: '#0F172A',
  },
];

export const DEFAULT_DISCORD_CONFIG: Omit<DiscordNotificationConfig, 'updatedAt'> = {
  id: 'discord',
  enabled: false,
  webhookUrl: '',
  botUsername: 'Tamil Ulagam SMP Bot',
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
  updatedBy: 'system',
};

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
  presenceUpdatedAt?: string | null;
  keepAliveActive?: boolean;
  previousStatus?: DiscordBotSavedStatus | null;
  previousStatuses?: DiscordBotSavedStatus[];
}

export const DEFAULT_ADMIN_INVITE_CONFIG: Omit<AdminInviteConfig, 'updatedAt'> = {
  id: 'invite_config',
  invitesEnabled: true,
  defaultExpiryHours: 72,
  defaultRoleLabel: 'SMP Staff Reviewer',
  requireExactEmailMatch: true,
  customWelcomeNote:
    'You have been invited to help review Tamil Ulagam SMP whitelist, staff, and builder applications.',
  updatedBy: 'system',
};

export const DEFAULT_RECRUITMENT_CONFIG: Omit<RecruitmentConfig, 'updatedAt'> = {
  id: 'global',
  channelName: 'Tamil Ulagam',
  channelTagline: 'Crossplay Java & Bedrock survival with land claims, economy, clans, and weekend events.',
  availability: 'open',
  availabilityBanner: 'Season 1 Whitelist Open · Java & Bedrock Crossplay',
  requirements: DEFAULT_REQUIREMENTS,
  questions: DEFAULT_QUESTIONS,
  siteCustomization: DEFAULT_SITE_CUSTOMIZATION,
  programs: DEFAULT_PROGRAMS,
  updatedBy: 'system',
};

export function statusToTemplateKey(status: ApplicationStatus): EmailTemplateKey {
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

export type PollStatus = 'active' | 'closed' | 'draft';
export type PollCardStyle = 'poster' | 'glass' | 'neon_frame' | 'minimal';
export type PollOptionRadius = 'sharp' | 'rounded' | 'pill';
export type PollBackgroundType = 'solid' | 'gradient' | 'mesh' | 'pattern' | 'image';
export type PollPatternType = 'none' | 'grid' | 'diagonal' | 'dots';
export type PollButtonAnimation =
  | 'sheen_sweep'
  | 'pulse_glow'
  | 'slide_fill'
  | 'bounce_pop'
  | 'lift_3d';
export type PollAnimationSpeed = 'slow' | 'normal' | 'fast';
export type PollTextTone = 'auto' | 'light' | 'dark';
export type PollResultsVisibility = 'always' | 'after_vote';

export interface PollOption {
  id: string;
  label: string;
  subtitle?: string;
  color: string;
  emoji?: string;
  imageUrl?: string;
}

export interface PollDesignConfig {
  cardStyle: PollCardStyle;
  optionRadius: PollOptionRadius;
  backgroundType: PollBackgroundType;
  bgColor1: string;
  bgColor2: string;
  bgPattern: PollPatternType;
  bgImageUrl: string;
  bannerImageUrl?: string;
  bgOverlayOpacity: number;
  accentColor: string;
  textTone: PollTextTone;
  buttonAnimation: PollButtonAnimation;
  animationSpeed: PollAnimationSpeed;
}

export interface CommunityPoll {
  id: string;
  customSlug?: string;
  category: string;
  question: string;
  description: string;
  actionLinkLabel?: string;
  actionLinkUrl?: string;
  options: PollOption[];
  optionCounts: Record<string, number>;
  totalVotes: number;
  status: PollStatus;
  pinned: boolean;
  allowChangeVote: boolean;
  resultsVisibility: PollResultsVisibility;
  closesAt: Date | null;
  protectedFromDelete?: boolean;
  archived?: boolean;
  liveUpdateNote?: string;
  tags?: string[];
  revision?: number;
  design: PollDesignConfig;
  createdBy: string;
  updatedBy: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface PollVoteRecord {
  pollId: string;
  voterUid: string;
  optionId: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export const DEFAULT_POLL_DESIGN: PollDesignConfig = {
  cardStyle: 'poster',
  optionRadius: 'rounded',
  backgroundType: 'gradient',
  bgColor1: '#0B3B24',
  bgColor2: '#15803D',
  bgPattern: 'grid',
  bgImageUrl: '',
  bannerImageUrl: '',
  bgOverlayOpacity: 55,
  accentColor: '#22C55E',
  textTone: 'light',
  buttonAnimation: 'sheen_sweep',
  animationSpeed: 'normal',
};

export const POLL_DESIGN_PRESETS: Array<{
  id: string;
  label: string;
  subtitle: string;
  design: PollDesignConfig;
}> = [
  {
    id: 'emerald-poster',
    label: 'Emerald Poster',
    subtitle: 'Crisp SMP green gradient + sheen sweep',
    design: {
      cardStyle: 'poster',
      optionRadius: 'rounded',
      backgroundType: 'gradient',
      bgColor1: '#0B3B24',
      bgColor2: '#15803D',
      bgPattern: 'grid',
      bgImageUrl: '',
      bgOverlayOpacity: 55,
      accentColor: '#4ADE80',
      textTone: 'light',
      buttonAnimation: 'sheen_sweep',
      animationSpeed: 'normal',
    },
  },
  {
    id: 'neon-arena',
    label: 'Neon Arena',
    subtitle: 'Dark cyber mesh + pulse glow buttons',
    design: {
      cardStyle: 'neon_frame',
      optionRadius: 'pill',
      backgroundType: 'mesh',
      bgColor1: '#090D16',
      bgColor2: '#0F766E',
      bgPattern: 'dots',
      bgImageUrl: '',
      bgOverlayOpacity: 60,
      accentColor: '#14B8A6',
      textTone: 'light',
      buttonAnimation: 'pulse_glow',
      animationSpeed: 'normal',
    },
  },
  {
    id: 'sunset-arcade',
    label: 'Sunset Arcade',
    subtitle: 'Warm crimson-amber poster + 3D lift buttons',
    design: {
      cardStyle: 'poster',
      optionRadius: 'rounded',
      backgroundType: 'gradient',
      bgColor1: '#7C2D12',
      bgColor2: '#D97706',
      bgPattern: 'diagonal',
      bgImageUrl: '',
      bgOverlayOpacity: 50,
      accentColor: '#FACC15',
      textTone: 'light',
      buttonAnimation: 'lift_3d',
      animationSpeed: 'fast',
    },
  },
  {
    id: 'frosted-aurora',
    label: 'Frosted Aurora',
    subtitle: 'Glass card + indigo-cyan mesh + slide fill',
    design: {
      cardStyle: 'glass',
      optionRadius: 'pill',
      backgroundType: 'mesh',
      bgColor1: '#1E1B4B',
      bgColor2: '#0284C7',
      bgPattern: 'none',
      bgImageUrl: '',
      bgOverlayOpacity: 48,
      accentColor: '#38BDF8',
      textTone: 'light',
      buttonAnimation: 'slide_fill',
      animationSpeed: 'normal',
    },
  },
  {
    id: 'paper-minimal',
    label: 'Clean Parchment',
    subtitle: 'Light editorial surface + bounce pop',
    design: {
      cardStyle: 'minimal',
      optionRadius: 'sharp',
      backgroundType: 'pattern',
      bgColor1: '#FFFFFF',
      bgColor2: '#DCFCE7',
      bgPattern: 'grid',
      bgImageUrl: '',
      bgOverlayOpacity: 25,
      accentColor: '#15803D',
      textTone: 'dark',
      buttonAnimation: 'bounce_pop',
      animationSpeed: 'normal',
    },
  },
  {
    id: 'obsidian-gold',
    label: 'Obsidian Gold',
    subtitle: 'Deep charcoal + gold accent + sheen sweep',
    design: {
      cardStyle: 'neon_frame',
      optionRadius: 'rounded',
      backgroundType: 'solid',
      bgColor1: '#111827',
      bgColor2: '#B45309',
      bgPattern: 'diagonal',
      bgImageUrl: '',
      bgOverlayOpacity: 65,
      accentColor: '#F59E0B',
      textTone: 'light',
      buttonAnimation: 'sheen_sweep',
      animationSpeed: 'slow',
    },
  },
];

