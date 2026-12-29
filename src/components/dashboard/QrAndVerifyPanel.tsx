import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AtSign,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Hash,
  KeyRound,
  Link2,
  Loader2,
  Megaphone,
  Palette,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Send,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserX,
  Users,
  SlidersHorizontal,
  Package,
} from 'lucide-react';
import { auth } from '../../firebase';
import {
  deleteVerifiedPlayerFromFirestore,
  saveRecruitmentConfig,
  saveVerifiedPlayersToFirestore,
  sendTestVerifiedChannelNotification,
  syncVerifiedPlayersWithCloud,
} from '../../services/firestoreService';
import type { PlayerProfile, RecruitmentConfig, UnregisteredPlayerRecord } from '../../types';
import {
  buildPluginBundleZipBytes,
  buildPluginCurlCommands,
  getSingleArtifact,
  PLUGIN_VERSION,
  type PluginArtifactId,
  type PluginBundleConfig,
} from '../../utils/mcPluginBuilder';
import { BrandLogo, DEFAULT_BRAND_LOGO_PATH } from '../BrandLogo';
import { resolveTransparentLogoSrc } from '../../utils/logoTransparency';

type QrTopLogoAlign = 'left' | 'center' | 'right';

function sanitizeQrLogoUrl(raw?: string): string {
  const value = (raw || '').trim();
  if (!value) return DEFAULT_BRAND_LOGO_PATH;
  if (
    value.startsWith('/assets/') ||
    value.startsWith('https://') ||
    value.startsWith('data:image/')
  ) {
    return value;
  }
  return DEFAULT_BRAND_LOGO_PATH;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    const timer = window.setTimeout(() => resolve(null), 5000);
    if (!src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function getContainedDimensions(
  naturalWidth: number,
  naturalHeight: number,
  maxBox: number
): { width: number; height: number } {
  if (!naturalWidth || !naturalHeight) return { width: maxBox, height: maxBox };
  const ratio = naturalWidth / naturalHeight;
  if (ratio >= 1) {
    return { width: maxBox, height: maxBox / ratio };
  }
  return { width: maxBox * ratio, height: maxBox };
}

async function imageUrlToDataUri(src: string): Promise<{
  dataUri: string;
  width: number;
  height: number;
} | null> {
  try {
    const img = await loadImageElement(src);
    if (!img) return null;
    const canvas = document.createElement('canvas');
    const maxDim = 256;
    const { width, height } = getContainedDimensions(
      img.naturalWidth || maxDim,
      img.naturalHeight || maxDim,
      maxDim
    );
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return {
      dataUri: canvas.toDataURL('image/png'),
      width: img.naturalWidth || canvas.width,
      height: img.naturalHeight || canvas.height,
    };
  } catch {
    return null;
  }
}

interface PendingCodeRow {
  code: string;
  minecraftName: string;
  minecraftUuid: string;
  edition: 'java' | 'bedrock';
  createdAt: string;
  expiresAt: string;
}

interface TitleGradientPayload {
  startColor: string;
  endColor: string;
  headline: string;
  subtitle: string;
  miniMessageTitle: string;
  miniMessageSubtitle: string;
  skriptTitle: string;
  skriptSubtitle: string;
  rawJsonTitle: string;
  rawJsonSubtitle: string;
}

interface AdminVerificationSummary {
  ok: boolean;
  oauthConfigured: boolean;
  discordClientId?: string;
  discordClientSecretConfigured?: boolean;
  discordClientIdSource?: 'host_env' | 'saved_firestore' | 'unset';
  discordClientSecretSource?: 'host_env' | 'saved_firestore' | 'unset';
  botTokenConfigured: boolean;
  missingEnv: string[];
  pluginSecret: string;
  secretFromEnv: boolean;
  verifyUrl?: string;
  settings: {
    codeTtlMinutes: number;
    verifiedWebhookEnabled: boolean;
    serverCommandHint: string;
    discordGuildId: string;
    discordAutoNickname: boolean;
    discordNicknamePrefix: string;
    discordVerifiedRoleId: string;
    showTitleOnJoin: boolean;
    titleGradientStart: string;
    titleGradientEnd: string;
    titleHeadline: string;
    titleSubtitleTemplate: string;
    bedrockPrefix?: string;
    joinDelaySeconds?: number;
    pollIntervalSeconds?: number;
    respectRemoteConfig?: boolean;
    enableSounds?: boolean;
    allowRelink?: boolean;
    requireVerifyForChat?: boolean;
    blockCommandsWhileUnverified?: boolean;
    allowedCommandsWhileUnverified?: string[];
    verifiedRewardCommands?: string[];
    titleMethod?: 'skript' | 'minimessage' | 'vanilla';
    customVerifiedMessage?: string;
    customUnverifiedPrompt?: string;
    verifiedNotifyChannelId?: string;
    verifiedNotifyMode?: 'embed_and_text' | 'embed' | 'plain';
    verifiedNotifyTextTemplate?: string;
    verifiedNotifyEmbedTitle?: string;
    verifiedNotifyEmbedColor?: string;
    leaderboardSyncEnabled?: boolean;
    leaderboardSyncIntervalSeconds?: number;
    leaderboardMaxPlayers?: number;
    leaderboardBalancePlaceholder?: string;
    leaderboardBuildsPlaceholder?: string;
    leaderboardEventsPlaceholder?: string;
    leaderboardClanPlaceholder?: string;
  };
  pendingCodes: PendingCodeRow[];
  profiles: PlayerProfile[];
  unregisteredUsers?: UnregisteredPlayerRecord[];
  registeredCount?: number;
  unregisteredCount?: number;
  pendingCodeCount?: number;
  leaderboardSyncedAt?: string | null;
  leaderboardSyncedCount?: number;
  lastVerifiedNotifyStatus?: {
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
  leaderboardUniquePlayers?: number;
  leaderboardCategoryCounts?: Record<string, number>;
  leaderboardServerName?: string;
  lastCloudSavedAt?: string | null;
  lastServerResyncAt?: string | null;
}

interface DiscordGuildOption {
  id: string;
  name: string;
}

interface DiscordRoleOption {
  id: string;
  name: string;
}

interface DiscordChannelOption {
  id: string;
  name: string;
  type: number;
}

interface QrAndVerifyPanelProps {
  config: RecruitmentConfig;
}

export const QrAndVerifyPanel: React.FC<QrAndVerifyPanelProps> = ({ config }) => {
  const custom = config.siteCustomization;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  // ======================== QR CODE GENERATOR STATE ========================
  const [qrUrl, setQrUrl] = useState<string>(() =>
    origin ? `${origin}/verify` : 'https://tamilulagam.in/verify'
  );
  const [qrCaption, setQrCaption] = useState<string>('SCAN TO VERIFY & JOIN');
  const [qrTopLogoEnabled, setQrTopLogoEnabled] = useState<boolean>(true);
  const [qrTopLogoAlign, setQrTopLogoAlign] = useState<QrTopLogoAlign>('center');
  const [qrTopText, setQrTopText] = useState<string>(() => config.channelName || '');
  const [qrTopLogoSize, setQrTopLogoSize] = useState<number>(48);
  const [qrFgColor, setQrFgColor] = useState<string>('#052E16');
  const [qrBgColor, setQrBgColor] = useState<string>('#FFFFFF');
  const [qrSize, setQrSize] = useState<number>(512);
  const [qrEcLevel, setQrEcLevel] = useState<'L' | 'M' | 'Q' | 'H'>('M');
  const [qrMargin, setQrMargin] = useState<number>(2);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const resolvedQrLogoUrl = sanitizeQrLogoUrl(custom.logoUrl);

  // ======================== VERIFICATION & MC SYNC STATE ========================
  const [summary, setSummary] = useState<AdminVerificationSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [togglingNav, setTogglingNav] = useState(false);

  const [codeTtlMinutes, setCodeTtlMinutes] = useState(10);
  const [verifiedWebhookEnabled, setVerifiedWebhookEnabled] = useState(true);
  const [serverCommandHint, setServerCommandHint] = useState('/verify');
  const [discordGuildId, setDiscordGuildId] = useState('');
  const [discordAutoNickname, setDiscordAutoNickname] = useState(true);
  const [discordNicknamePrefix, setDiscordNicknamePrefix] = useState('TU | ');
  const [discordVerifiedRoleId, setDiscordVerifiedRoleId] = useState('');
  const [showTitleOnJoin, setShowTitleOnJoin] = useState(true);
  const [titleGradientStart, setTitleGradientStart] = useState('#22C55E');
  const [titleGradientEnd, setTitleGradientEnd] = useState('#FACC15');
  const [titleHeadline, setTitleHeadline] = useState('VERIFY ACCOUNT');
  const [titleSubtitleTemplate, setTitleSubtitleTemplate] = useState('Code: {CODE} • {URL}');
  const [bedrockPrefix, setBedrockPrefix] = useState('.');
  const [joinDelaySeconds, setJoinDelaySeconds] = useState(1);
  const [pollIntervalSeconds, setPollIntervalSeconds] = useState(3);
  const [respectRemoteConfig, setRespectRemoteConfig] = useState(true);
  const [enableSounds, setEnableSounds] = useState(true);
  const [allowRelink, setAllowRelink] = useState(true);
  const [requireVerifyForChat, setRequireVerifyForChat] = useState(false);
  const [blockCommandsWhileUnverified, setBlockCommandsWhileUnverified] = useState(false);
  const [allowedCommandsText, setAllowedCommandsText] = useState('login, register, l, reg, help, rules');
  const [rewardCommandsText, setRewardCommandsText] = useState('');
  const [titleMethod, setTitleMethod] = useState<'skript' | 'minimessage' | 'vanilla'>('skript');
  const [customVerifiedMessage, setCustomVerifiedMessage] = useState('Account linked to Discord @{DISCORD}!');
  const [customUnverifiedPrompt, setCustomUnverifiedPrompt] = useState('Run /verify or open {URL} to link your Discord account.');
  const [verifiedNotifyChannelId, setVerifiedNotifyChannelId] = useState('');
  const [verifiedNotifyMode, setVerifiedNotifyMode] = useState<'embed_and_text' | 'embed' | 'plain'>(
    'embed_and_text'
  );
  const [verifiedNotifyTextTemplate, setVerifiedNotifyTextTemplate] = useState(
    'Welcome {MENTION}! **{PLAYER}** has verified their Minecraft account.'
  );
  const [verifiedNotifyEmbedTitle, setVerifiedNotifyEmbedTitle] = useState(
    '✅ Player Verified — {PLAYER}'
  );
  const [verifiedNotifyEmbedColor, setVerifiedNotifyEmbedColor] = useState('#047857');
  const [leaderboardSyncEnabled, setLeaderboardSyncEnabled] = useState(true);
  const [leaderboardSyncIntervalSeconds, setLeaderboardSyncIntervalSeconds] = useState(120);
  const [leaderboardMaxPlayers, setLeaderboardMaxPlayers] = useState(0);
  const [leaderboardBalancePlaceholder, setLeaderboardBalancePlaceholder] = useState('');
  const [leaderboardBuildsPlaceholder, setLeaderboardBuildsPlaceholder] = useState('');
  const [leaderboardEventsPlaceholder, setLeaderboardEventsPlaceholder] = useState('');
  const [leaderboardClanPlaceholder, setLeaderboardClanPlaceholder] = useState('');
  const [includeSecretInDownload, setIncludeSecretInDownload] = useState(true);
  const [showPluginSecret, setShowPluginSecret] = useState(false);
  const [pluginSecretInput, setPluginSecretInput] = useState('');
  const [oauthClientId, setOauthClientId] = useState('');
  const [oauthClientSecret, setOauthClientSecret] = useState('');
  const [showOAuthSecret, setShowOAuthSecret] = useState(false);
  const [savingOAuth, setSavingOAuth] = useState(false);

  const [botGuilds, setBotGuilds] = useState<DiscordGuildOption[]>([]);
  const [botRoles, setBotRoles] = useState<DiscordRoleOption[]>([]);
  const [botChannels, setBotChannels] = useState<DiscordChannelOption[]>([]);
  const [loadingGuilds, setLoadingGuilds] = useState(false);
  const [loadingRoles, setLoadingRoles] = useState(false);
  const [loadingChannels, setLoadingChannels] = useState(false);
  const [testingVerifiedChannel, setTestingVerifiedChannel] = useState(false);
  const [resyncingId, setResyncingId] = useState<string | null>(null);
  const [resyncingAll, setResyncingAll] = useState(false);
  const [savingCloud, setSavingCloud] = useState(false);
  const [resyncingServer, setResyncingServer] = useState(false);
  const [unverifyingId, setUnverifyingId] = useState<string | null>(null);
  const [unverifyIdentifier, setUnverifyIdentifier] = useState('');
  const [unverifyRemoveRole, setUnverifyRemoveRole] = useState(true);
  const [unverifyResetNickname, setUnverifyResetNickname] = useState(false);
  const [profileSearchQuery, setProfileSearchQuery] = useState('');
  const [usersTab, setUsersTab] = useState<'all' | 'registered' | 'unregistered'>('all');
  const [removingUnregId, setRemovingUnregId] = useState<string | null>(null);
  const [generatingCodeFor, setGeneratingCodeFor] = useState<string | null>(null);

  const [simIgn, setSimIgn] = useState('KarthikMC');
  const [simEdition, setSimEdition] = useState<'java' | 'bedrock'>('java');
  const [simulating, setSimulating] = useState(false);
  const [simulatedCode, setSimulatedCode] = useState<PendingCodeRow | null>(null);
  const [simulatedGradient, setSimulatedGradient] = useState<TitleGradientPayload | null>(null);
  const [simulatedDirectUrl, setSimulatedDirectUrl] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [snippetTab, setSnippetTab] = useState<PluginArtifactId | 'curl'>('skript');

  const quickLinks = useMemo(() => {
    const list: Array<{ label: string; url: string }> = [
      { label: 'Website Home', url: `${origin}/` },
      { label: 'Player Verify (/verify)', url: `${origin}/verify` },
      { label: 'SMP Hub', url: `${origin}/smp` },
      { label: 'Leaderboard', url: `${origin}/leaderboard` },
      { label: 'Team Page', url: `${origin}/team` },
    ];
    if (custom.youtubeChannelLink?.trim()) {
      list.push({ label: 'YouTube Channel', url: custom.youtubeChannelLink.trim() });
    }
    if (custom.discordInviteLink?.trim()) {
      list.push({ label: 'Discord Community', url: custom.discordInviteLink.trim() });
    }
    if (custom.smpConfig?.worldMapUrl?.trim()) {
      list.push({ label: 'World Map', url: custom.smpConfig.worldMapUrl.trim() });
    }
    if (custom.smpConfig?.voteUrl?.trim()) {
      list.push({ label: 'Vote Link', url: custom.smpConfig.voteUrl.trim() });
    }
    if (custom.smpConfig?.storeUrl?.trim()) {
      list.push({ label: 'SMP Store', url: custom.smpConfig.storeUrl.trim() });
    }
    (custom.teamMembers || []).forEach((member) => {
      (member.socialLinks || []).forEach((link) => {
        if (link.url?.trim()) {
          list.push({
            label: `${member.name || member.ign}: ${link.label || 'Link'}`,
            url: link.url.trim(),
          });
        }
      });
    });
    return list;
  }, [origin, custom]);

  // Render live QR code onto preview canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const text = qrUrl.trim();
    if (!text) {
      setQrError('Enter any URL, social media profile link, or text to generate a QR code.');
      return;
    }
    setQrError(null);
    void QRCode.toCanvas(canvas, text, {
      width: 260,
      margin: qrMargin,
      errorCorrectionLevel: qrEcLevel,
      color: {
        dark: qrFgColor || '#052E16',
        light: qrBgColor || '#FFFFFF',
      },
    }).catch((err: unknown) => {
      setQrError(err instanceof Error ? err.message : 'Unable to generate QR code.');
    });
  }, [qrUrl, qrFgColor, qrBgColor, qrEcLevel, qrMargin]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const downloadTextFile = (filename: string, content: string, mimeType = 'text/plain;charset=utf-8') => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPng = async () => {
    const text = qrUrl.trim();
    if (!text) return;
    try {
      const qrCanvas = document.createElement('canvas');
      await QRCode.toCanvas(qrCanvas, text, {
        width: qrSize,
        margin: qrMargin,
        errorCorrectionLevel: qrEcLevel,
        color: {
          dark: qrFgColor || '#052E16',
          light: qrBgColor || '#FFFFFF',
        },
      });

      const caption = qrCaption.trim();
      const topText = qrTopText.trim();
      const wantsTopLogo = qrTopLogoEnabled;
      const transparentLogoSrc = wantsTopLogo
        ? await resolveTransparentLogoSrc(resolvedQrLogoUrl)
        : '';
      const logoImg = transparentLogoSrc ? await loadImageElement(transparentLogoSrc) : null;
      const hasTopHeader = Boolean(logoImg || topText);

      let downloadUrl = qrCanvas.toDataURL('image/png');
      if (hasTopHeader || caption) {
        const card = document.createElement('canvas');
        const pad = Math.round(qrSize * 0.08);
        const logoBox = Math.round((qrTopLogoSize / 260) * qrSize);
        const topFontSize = Math.max(15, Math.round(qrSize * 0.052));
        const topGap = Math.round(qrSize * 0.032);
        const topInnerGap = Math.round(qrSize * 0.025);

        let headerHeight = 0;
        let fittedLogo = { width: 0, height: 0 };
        if (logoImg) {
          fittedLogo = getContainedDimensions(logoImg.naturalWidth, logoImg.naturalHeight, logoBox);
        }
        if (hasTopHeader) {
          if (qrTopLogoAlign === 'center') {
            if (logoImg && topText) {
              headerHeight = fittedLogo.height + topInnerGap + topFontSize * 1.2 + topGap;
            } else if (logoImg) {
              headerHeight = fittedLogo.height + topGap;
            } else {
              headerHeight = topFontSize * 1.3 + topGap;
            }
          } else {
            headerHeight = Math.max(fittedLogo.height, topText ? topFontSize * 1.3 : 0) + topGap;
          }
        }

        const footerHeight = caption ? Math.round(qrSize * 0.14) : 0;
        card.width = qrSize + pad * 2;
        card.height = pad + headerHeight + qrSize + footerHeight + pad;
        const ctx = card.getContext('2d');
        if (ctx) {
          ctx.fillStyle = qrBgColor || '#FFFFFF';
          ctx.fillRect(0, 0, card.width, card.height);

          if (hasTopHeader) {
            const contentAreaTop = pad;
            const fg = qrFgColor || '#052E16';
            ctx.fillStyle = fg;
            ctx.font = `800 ${topFontSize}px system-ui, sans-serif`;

            if (qrTopLogoAlign === 'center') {
              let cursorY = contentAreaTop;
              if (logoImg) {
                const lx = (card.width - fittedLogo.width) / 2;
                ctx.drawImage(logoImg, lx, cursorY, fittedLogo.width, fittedLogo.height);
                cursorY += fittedLogo.height + topInnerGap;
              }
              if (topText) {
                ctx.textAlign = 'center';
                ctx.textBaseline = 'top';
                ctx.fillText(topText.toUpperCase(), card.width / 2, cursorY, qrSize);
              }
            } else if (qrTopLogoAlign === 'left') {
              const rowHeight = Math.max(fittedLogo.height, topText ? topFontSize * 1.3 : 0);
              const centerY = contentAreaTop + rowHeight / 2;
              let cursorX = pad;
              if (logoImg) {
                ctx.drawImage(
                  logoImg,
                  cursorX,
                  centerY - fittedLogo.height / 2,
                  fittedLogo.width,
                  fittedLogo.height
                );
                cursorX += fittedLogo.width + topInnerGap;
              }
              if (topText) {
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                const maxW = Math.max(40, card.width - pad - cursorX);
                ctx.fillText(topText.toUpperCase(), cursorX, centerY, maxW);
              }
            } else {
              // right alignment
              const rowHeight = Math.max(fittedLogo.height, topText ? topFontSize * 1.3 : 0);
              const centerY = contentAreaTop + rowHeight / 2;
              let cursorRightX = card.width - pad;
              if (logoImg) {
                const lx = cursorRightX - fittedLogo.width;
                ctx.drawImage(
                  logoImg,
                  lx,
                  centerY - fittedLogo.height / 2,
                  fittedLogo.width,
                  fittedLogo.height
                );
                cursorRightX = lx - topInnerGap;
              }
              if (topText) {
                ctx.textAlign = 'right';
                ctx.textBaseline = 'middle';
                const maxW = Math.max(40, cursorRightX - pad);
                ctx.fillText(topText.toUpperCase(), cursorRightX, centerY, maxW);
              }
            }
          }

          ctx.drawImage(qrCanvas, pad, pad + headerHeight);

          if (caption) {
            ctx.fillStyle = qrFgColor || '#052E16';
            ctx.font = `800 ${Math.max(16, Math.round(qrSize * 0.055))}px system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(
              caption.toUpperCase(),
              card.width / 2,
              pad + headerHeight + qrSize + footerHeight / 2,
              qrSize
            );
          }

          downloadUrl = card.toDataURL('image/png');
        }
      }

      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = 'tamil-ulagam-qr.png';
      link.click();
    } catch (err) {
      setQrError(err instanceof Error ? err.message : 'Failed to export PNG.');
    }
  };

  const handleDownloadSvg = async () => {
    const text = qrUrl.trim();
    if (!text) return;
    try {
      const rawQrSvg = await QRCode.toString(text, {
        type: 'svg',
        width: qrSize,
        margin: qrMargin,
        errorCorrectionLevel: qrEcLevel,
        color: {
          dark: qrFgColor || '#052E16',
          light: qrBgColor || '#FFFFFF',
        },
      });

      const caption = qrCaption.trim();
      const topText = qrTopText.trim();
      const transparentLogoSrc = qrTopLogoEnabled
        ? await resolveTransparentLogoSrc(resolvedQrLogoUrl)
        : '';
      const logoAsset = transparentLogoSrc ? await imageUrlToDataUri(transparentLogoSrc) : null;
      const hasTopHeader = Boolean(logoAsset || topText);

      let outputSvg = rawQrSvg;
      if (hasTopHeader || caption) {
        const pad = Math.round(qrSize * 0.08);
        const logoBox = Math.round((qrTopLogoSize / 260) * qrSize);
        const topFontSize = Math.max(15, Math.round(qrSize * 0.052));
        const topGap = Math.round(qrSize * 0.032);
        const topInnerGap = Math.round(qrSize * 0.025);

        const fittedLogo = logoAsset
          ? getContainedDimensions(logoAsset.width, logoAsset.height, logoBox)
          : { width: 0, height: 0 };

        let headerHeight = 0;
        if (hasTopHeader) {
          if (qrTopLogoAlign === 'center') {
            if (logoAsset && topText) {
              headerHeight = fittedLogo.height + topInnerGap + topFontSize * 1.2 + topGap;
            } else if (logoAsset) {
              headerHeight = fittedLogo.height + topGap;
            } else {
              headerHeight = topFontSize * 1.3 + topGap;
            }
          } else {
            headerHeight = Math.max(fittedLogo.height, topText ? topFontSize * 1.3 : 0) + topGap;
          }
        }

        const footerHeight = caption ? Math.round(qrSize * 0.14) : 0;
        const totalW = qrSize + pad * 2;
        const totalH = pad + headerHeight + qrSize + footerHeight + pad;
        const fg = escapeXml(qrFgColor || '#052E16');
        const bg = escapeXml(qrBgColor || '#FFFFFF');

        const headerParts: string[] = [];
        if (hasTopHeader) {
          if (qrTopLogoAlign === 'center') {
            let cy = pad;
            if (logoAsset) {
              const lx = (totalW - fittedLogo.width) / 2;
              headerParts.push(
                `<image href="${logoAsset.dataUri}" x="${lx.toFixed(1)}" y="${cy.toFixed(1)}" width="${fittedLogo.width.toFixed(1)}" height="${fittedLogo.height.toFixed(1)}" preserveAspectRatio="xMidYMid meet" />`
              );
              cy += fittedLogo.height + topInnerGap;
            }
            if (topText) {
              headerParts.push(
                `<text x="${(totalW / 2).toFixed(1)}" y="${(cy + topFontSize * 0.85).toFixed(1)}" text-anchor="middle" fill="${fg}" font-family="system-ui, sans-serif" font-weight="800" font-size="${topFontSize}">${escapeXml(topText.toUpperCase())}</text>`
              );
            }
          } else if (qrTopLogoAlign === 'left') {
            const rowH = Math.max(fittedLogo.height, topText ? topFontSize * 1.3 : 0);
            const centerY = pad + rowH / 2;
            let cx = pad;
            if (logoAsset) {
              headerParts.push(
                `<image href="${logoAsset.dataUri}" x="${cx.toFixed(1)}" y="${(centerY - fittedLogo.height / 2).toFixed(1)}" width="${fittedLogo.width.toFixed(1)}" height="${fittedLogo.height.toFixed(1)}" preserveAspectRatio="xMidYMid meet" />`
              );
              cx += fittedLogo.width + topInnerGap;
            }
            if (topText) {
              headerParts.push(
                `<text x="${cx.toFixed(1)}" y="${centerY.toFixed(1)}" dominant-baseline="central" text-anchor="start" fill="${fg}" font-family="system-ui, sans-serif" font-weight="800" font-size="${topFontSize}">${escapeXml(topText.toUpperCase())}</text>`
              );
            }
          } else {
            const rowH = Math.max(fittedLogo.height, topText ? topFontSize * 1.3 : 0);
            const centerY = pad + rowH / 2;
            let rightX = totalW - pad;
            if (logoAsset) {
              const lx = rightX - fittedLogo.width;
              headerParts.push(
                `<image href="${logoAsset.dataUri}" x="${lx.toFixed(1)}" y="${(centerY - fittedLogo.height / 2).toFixed(1)}" width="${fittedLogo.width.toFixed(1)}" height="${fittedLogo.height.toFixed(1)}" preserveAspectRatio="xMidYMid meet" />`
              );
              rightX = lx - topInnerGap;
            }
            if (topText) {
              headerParts.push(
                `<text x="${rightX.toFixed(1)}" y="${centerY.toFixed(1)}" dominant-baseline="central" text-anchor="end" fill="${fg}" font-family="system-ui, sans-serif" font-weight="800" font-size="${topFontSize}">${escapeXml(topText.toUpperCase())}</text>`
              );
            }
          }
        }

        const innerQrMarkup = rawQrSvg
          .replace(/^<svg[^>]*>/i, '')
          .replace(/<\/svg>\s*$/i, '');
        const viewBoxMatch = rawQrSvg.match(/viewBox="([^"]+)"/i);
        const qrViewBox = viewBoxMatch ? viewBoxMatch[1] : `0 0 ${qrSize} ${qrSize}`;
        const captionFontSize = Math.max(16, Math.round(qrSize * 0.055));

        outputSvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">
  <rect width="${totalW}" height="${totalH}" fill="${bg}" />
  ${headerParts.join('\n  ')}
  <svg x="${pad}" y="${(pad + headerHeight).toFixed(1)}" width="${qrSize}" height="${qrSize}" viewBox="${qrViewBox}">
    ${innerQrMarkup}
  </svg>
  ${
    caption
      ? `<text x="${(totalW / 2).toFixed(1)}" y="${(pad + headerHeight + qrSize + footerHeight / 2).toFixed(1)}" dominant-baseline="central" text-anchor="middle" fill="${fg}" font-family="system-ui, sans-serif" font-weight="800" font-size="${captionFontSize}">${escapeXml(caption.toUpperCase())}</text>`
      : ''
  }
</svg>`;
      }

      const blob = new Blob([outputSvg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'tamil-ulagam-qr.svg';
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setQrError(err instanceof Error ? err.message : 'Failed to export SVG.');
    }
  };

  // ======================== SERVER SYNC HELPERS ========================
  const loadSummary = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    setLoadingSummary(true);
    setSummaryError(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/admin/verification/summary', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await resp.json()) as AdminVerificationSummary & { error?: string };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not load verification status.');
      }
      setSummary(data);
      setCodeTtlMinutes(data.settings.codeTtlMinutes);
      setVerifiedWebhookEnabled(data.settings.verifiedWebhookEnabled);
      setServerCommandHint(data.settings.serverCommandHint);
      setDiscordGuildId(data.settings.discordGuildId || '');
      setDiscordAutoNickname(data.settings.discordAutoNickname);
      setDiscordNicknamePrefix(data.settings.discordNicknamePrefix ?? 'TU | ');
      setDiscordVerifiedRoleId(data.settings.discordVerifiedRoleId || '');
      setShowTitleOnJoin(data.settings.showTitleOnJoin);
      setTitleGradientStart(data.settings.titleGradientStart || '#22C55E');
      setTitleGradientEnd(data.settings.titleGradientEnd || '#FACC15');
      setTitleHeadline(data.settings.titleHeadline || 'VERIFY ACCOUNT');
      setTitleSubtitleTemplate(data.settings.titleSubtitleTemplate || 'Code: {CODE} • {URL}');
      setBedrockPrefix(data.settings.bedrockPrefix ?? '.');
      setJoinDelaySeconds(typeof data.settings.joinDelaySeconds === 'number' ? data.settings.joinDelaySeconds : 1);
      setPollIntervalSeconds(typeof data.settings.pollIntervalSeconds === 'number' ? data.settings.pollIntervalSeconds : 3);
      setRespectRemoteConfig(data.settings.respectRemoteConfig !== false);
      setEnableSounds(data.settings.enableSounds !== false);
      setAllowRelink(data.settings.allowRelink !== false);
      setRequireVerifyForChat(data.settings.requireVerifyForChat === true);
      setBlockCommandsWhileUnverified(data.settings.blockCommandsWhileUnverified === true);
      setAllowedCommandsText(
        Array.isArray(data.settings.allowedCommandsWhileUnverified)
          ? data.settings.allowedCommandsWhileUnverified.join(', ')
          : 'login, register, l, reg, help, rules'
      );
      setRewardCommandsText(
        Array.isArray(data.settings.verifiedRewardCommands)
          ? data.settings.verifiedRewardCommands.join('\n')
          : ''
      );
      setTitleMethod(
        data.settings.titleMethod === 'minimessage' || data.settings.titleMethod === 'vanilla'
          ? data.settings.titleMethod
          : 'skript'
      );
      setCustomVerifiedMessage(
        data.settings.customVerifiedMessage || 'Account linked to Discord @{DISCORD}!'
      );
      setCustomUnverifiedPrompt(
        data.settings.customUnverifiedPrompt || 'Run /verify or open {URL} to link your Discord account.'
      );
      setVerifiedNotifyChannelId(data.settings.verifiedNotifyChannelId || '');
      setVerifiedNotifyMode(
        data.settings.verifiedNotifyMode === 'embed' || data.settings.verifiedNotifyMode === 'plain'
          ? data.settings.verifiedNotifyMode
          : 'embed_and_text'
      );
      setVerifiedNotifyTextTemplate(
        data.settings.verifiedNotifyTextTemplate ??
          'Welcome {MENTION}! **{PLAYER}** has verified their Minecraft account.'
      );
      setVerifiedNotifyEmbedTitle(
        data.settings.verifiedNotifyEmbedTitle || '✅ Player Verified — {PLAYER}'
      );
      setVerifiedNotifyEmbedColor(data.settings.verifiedNotifyEmbedColor || '#047857');
      setLeaderboardSyncEnabled(data.settings.leaderboardSyncEnabled !== false);
      setLeaderboardSyncIntervalSeconds(
        typeof data.settings.leaderboardSyncIntervalSeconds === 'number'
          ? data.settings.leaderboardSyncIntervalSeconds
          : 120
      );
      setLeaderboardMaxPlayers(
        typeof data.settings.leaderboardMaxPlayers === 'number'
          ? data.settings.leaderboardMaxPlayers
          : 0
      );
      setLeaderboardBalancePlaceholder(data.settings.leaderboardBalancePlaceholder || '');
      setLeaderboardBuildsPlaceholder(data.settings.leaderboardBuildsPlaceholder || '');
      setLeaderboardEventsPlaceholder(data.settings.leaderboardEventsPlaceholder || '');
      setLeaderboardClanPlaceholder(data.settings.leaderboardClanPlaceholder || '');
      if (data.discordClientId) {
        setOauthClientId(data.discordClientId);
      }

      // Two-way auto-save between Server and Cloud Firestore
      try {
        const syncRes = await syncVerifiedPlayersWithCloud({
          serverProfiles: data.profiles,
        });
        if (syncRes.pulledToServerCount > 0 || syncRes.pushedToCloudCount > 0) {
          setSummary((prev) =>
            prev
              ? {
                  ...prev,
                  profiles: syncRes.profiles,
                  registeredCount: syncRes.profiles.length,
                  lastCloudSavedAt: syncRes.lastCloudSavedAt ?? prev.lastCloudSavedAt,
                  lastServerResyncAt: syncRes.lastServerResyncAt ?? prev.lastServerResyncAt,
                }
              : prev
          );
          if (syncRes.pushedToCloudCount > 0) {
            setActionNotice(
              `Auto-saved ${syncRes.pushedToCloudCount} verified player record(s) to Cloud Firestore.`
            );
          }
        }
      } catch {
        // Non-fatal if Firestore offline or rule-restricted
      }
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Failed to fetch verification config.');
    } finally {
      setLoadingSummary(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleFetchBotGuilds = async () => {
    const user = auth.currentUser;
    if (!user) return;
    setLoadingGuilds(true);
    setSummaryError(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/admin/verification/discord-guilds', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        guilds?: DiscordGuildOption[];
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not list Discord servers for this Bot.');
      }
      const guilds = data.guilds || [];
      setBotGuilds(guilds);
      if (guilds.length > 0 && !discordGuildId) {
        setDiscordGuildId(guilds[0].id);
      }
      setActionNotice(
        guilds.length > 0
          ? `Found ${guilds.length} Discord server(s) connected to your Bot.`
          : 'Bot is valid, but has not been invited to any Discord server yet.'
      );
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Could not fetch Discord servers.');
    } finally {
      setLoadingGuilds(false);
    }
  };

  const handleFetchGuildRoles = async (targetGuildId = discordGuildId) => {
    const user = auth.currentUser;
    if (!user || !targetGuildId.trim()) return;
    setLoadingRoles(true);
    setSummaryError(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch(
        `/api/admin/verification/discord-roles?guildId=${encodeURIComponent(targetGuildId.trim())}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = (await resp.json()) as {
        ok?: boolean;
        roles?: DiscordRoleOption[];
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not list roles for that Discord server.');
      }
      setBotRoles(data.roles || []);
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Could not load Discord roles.');
    } finally {
      setLoadingRoles(false);
    }
  };

  const handleFetchBotChannels = async (explicitGuildId?: string) => {
    const user = auth.currentUser;
    if (!user) return;
    setLoadingChannels(true);
    setSummaryError(null);
    try {
      const token = await user.getIdToken();
      let targetGuild = (explicitGuildId ?? discordGuildId).trim();
      if (!/^\d{15,24}$/.test(targetGuild)) {
        const gResp = await fetch('/api/admin/verification/discord-guilds', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const gData = (await gResp.json()) as {
          ok?: boolean;
          guilds?: DiscordGuildOption[];
          error?: string;
        };
        if (!gResp.ok || !gData.ok || !gData.guilds?.length) {
          throw new Error(
            gData.error || 'Enter a Discord Server (Guild) ID first or invite the bot to a server.'
          );
        }
        setBotGuilds(gData.guilds);
        targetGuild = gData.guilds[0].id;
        setDiscordGuildId(targetGuild);
      }

      const resp = await fetch(
        `/api/admin/verification/discord-channels?guildId=${encodeURIComponent(targetGuild)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = (await resp.json()) as {
        ok?: boolean;
        channels?: DiscordChannelOption[];
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not list text channels for that Discord server.');
      }
      const list = data.channels || [];
      setBotChannels(list);
      if (list.length > 0 && !verifiedNotifyChannelId.trim()) {
        setVerifiedNotifyChannelId(list[0].id);
      }
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Could not load Discord channels.');
    } finally {
      setLoadingChannels(false);
    }
  };

  const handleTestVerifiedChannel = async () => {
    if (!/^\d{15,24}$/.test(verifiedNotifyChannelId.trim())) {
      setSummaryError(
        'Enter or select a valid 15–24 digit Discord Channel ID before testing verified notifications.'
      );
      return;
    }
    setTestingVerifiedChannel(true);
    setSummaryError(null);
    setActionNotice(null);
    try {
      const result = await sendTestVerifiedChannelNotification({
        channelId: verifiedNotifyChannelId.trim(),
        mode: verifiedNotifyMode,
        textTemplate: verifiedNotifyTextTemplate,
        embedTitle: verifiedNotifyEmbedTitle,
        embedColor: verifiedNotifyEmbedColor,
        channelName: config.channelName || 'Tamil Ulagam',
      });
      setActionNotice(result.message);
    } catch (err) {
      setSummaryError(
        err instanceof Error ? err.message : 'Could not send test verified Discord channel notification.'
      );
    } finally {
      setTestingVerifiedChannel(false);
    }
  };

  const handleToggleShowVerifyInNav = async () => {
    setTogglingNav(true);
    setActionNotice(null);
    setSummaryError(null);
    try {
      const nextShow = custom.showVerifyNav !== true;
      await saveRecruitmentConfig({
        channelName: config.channelName,
        channelTagline: config.channelTagline,
        availability: config.availability,
        availabilityBanner: config.availabilityBanner,
        requirements: config.requirements,
        questions: config.questions,
        programs: config.programs,
        siteCustomization: {
          ...custom,
          showVerifyNav: nextShow,
        },
        scope: 'customization',
      });
      setActionNotice(
        nextShow
          ? 'Verify link is now visible in the public navigation bar.'
          : 'Verify link is hidden from public navigation (domain/verify still works anytime).'
      );
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Could not update nav visibility.');
    } finally {
      setTogglingNav(false);
    }
  };

  const handleSaveVerificationSettings = async () => {
    const user = auth.currentUser;
    if (!user) return;
    const trimmedPluginSecret = pluginSecretInput.trim();
    if (trimmedPluginSecret && (trimmedPluginSecret.length < 12 || /\s/.test(trimmedPluginSecret))) {
      setSummaryError('Plugin secret must be at least 12 characters with no spaces.');
      return;
    }
    setSavingSettings(true);
    setSummaryError(null);
    setActionNotice(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/admin/verification/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          codeTtlMinutes,
          verifiedWebhookEnabled,
          serverCommandHint,
          discordGuildId: discordGuildId.trim(),
          discordAutoNickname,
          discordNicknamePrefix,
          discordVerifiedRoleId: discordVerifiedRoleId.trim(),
          showTitleOnJoin,
          titleGradientStart,
          titleGradientEnd,
          titleHeadline,
          titleSubtitleTemplate,
          bedrockPrefix,
          joinDelaySeconds,
          pollIntervalSeconds,
          respectRemoteConfig,
          enableSounds,
          allowRelink,
          requireVerifyForChat,
          blockCommandsWhileUnverified,
          allowedCommandsWhileUnverified: allowedCommandsText
            .split(',')
            .map((c) => c.trim())
            .filter(Boolean),
          verifiedRewardCommands: rewardCommandsText
            .split(/\r?\n/)
            .map((c) => c.trim())
            .filter(Boolean),
          titleMethod,
          customVerifiedMessage: customVerifiedMessage.trim(),
          customUnverifiedPrompt: customUnverifiedPrompt.trim(),
          verifiedNotifyChannelId: verifiedNotifyChannelId.trim(),
          verifiedNotifyMode,
          verifiedNotifyTextTemplate: verifiedNotifyTextTemplate.trim(),
          verifiedNotifyEmbedTitle: verifiedNotifyEmbedTitle.trim(),
          verifiedNotifyEmbedColor,
          leaderboardSyncEnabled,
          leaderboardSyncIntervalSeconds,
          leaderboardMaxPlayers,
          leaderboardBalancePlaceholder: leaderboardBalancePlaceholder.trim(),
          leaderboardBuildsPlaceholder: leaderboardBuildsPlaceholder.trim(),
          leaderboardEventsPlaceholder: leaderboardEventsPlaceholder.trim(),
          leaderboardClanPlaceholder: leaderboardClanPlaceholder.trim(),
          ...(trimmedPluginSecret ? { pluginSecret: trimmedPluginSecret } : {}),
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not save verification settings.');
      }
      if (trimmedPluginSecret) {
        setPluginSecretInput('');
      }
      setActionNotice(
        trimmedPluginSecret
          ? 'Verification settings and your custom Minecraft Plugin Secret were saved.'
          : 'Verification, Discord Prefix, and Title Gradient settings saved.'
      );
      await loadSummary();
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Failed to save verification config.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleGeneratePluginSecret = () => {
    const bytes = new Uint8Array(20);
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    const generated = `tu_mc_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
    setPluginSecretInput(generated);
    setShowPluginSecret(true);
    setSummaryError(null);
    setActionNotice(
      'Generated a strong 46-character plugin secret below. Click "Save Plugin Secret" to activate it across all plugins.'
    );
  };

  const handleSaveOAuthSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user) return;
    if (!oauthClientId.trim()) {
      setSummaryError('Enter your Discord Application Client ID.');
      return;
    }
    if (!oauthClientSecret.trim() && !summary?.discordClientSecretConfigured) {
      setSummaryError('Enter your Discord OAuth2 Client Secret.');
      return;
    }
    setSavingOAuth(true);
    setSummaryError(null);
    setActionNotice(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/admin/verification/config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          discordClientId: oauthClientId.trim(),
          ...(oauthClientSecret.trim() ? { discordClientSecret: oauthClientSecret.trim() } : {}),
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not save Discord OAuth credentials.');
      }
      setOauthClientSecret('');
      setActionNotice('Discord OAuth login settings saved. Players can now sign in on /verify.');
      await loadSummary();
    } catch (err) {
      setSummaryError(
        err instanceof Error ? err.message : 'Failed to save Discord OAuth settings.'
      );
    } finally {
      setSavingOAuth(false);
    }
  };

  const handleResyncSingleNickname = async (profile: PlayerProfile) => {
    const user = auth.currentUser;
    if (!user) return;
    setResyncingId(profile.id);
    setSummaryError(null);
    setActionNotice(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch(
        `/api/admin/verification/resync-nickname/${encodeURIComponent(profile.id)}`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = (await resp.json()) as {
        ok?: boolean;
        syncOutcome?: { note?: string };
        error?: string;
      };
      if (!resp.ok) {
        setSummaryError(data.syncOutcome?.note || data.error || 'Nickname sync failed.');
      } else {
        setActionNotice(data.syncOutcome?.note || `Synced Discord name for ${profile.minecraftName}.`);
      }
      await loadSummary();
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Could not sync Discord nickname.');
    } finally {
      setResyncingId(null);
    }
  };

  const handleResyncAllNicknames = async () => {
    const user = auth.currentUser;
    if (!user) return;
    setResyncingAll(true);
    setSummaryError(null);
    setActionNotice(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/admin/verification/resync-all', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        total?: number;
        syncedCount?: number;
        failedCount?: number;
        skippedCount?: number;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Bulk nickname sync failed.');
      }
      setActionNotice(
        `Synced ${data.syncedCount || 0} of ${data.total || 0} Discord member nicknames (${
          data.failedCount || 0
        } failed, ${data.skippedCount || 0} skipped).`
      );
      await loadSummary();
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Could not sync Discord nicknames.');
    } finally {
      setResyncingAll(false);
    }
  };

  const handleSaveVerifiedDataCloud = async () => {
    const user = auth.currentUser;
    if (!user) return;
    setSavingCloud(true);
    setSummaryError(null);
    setActionNotice(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/admin/verification/save-cloud', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ profiles: summary?.profiles || [] }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        profiles?: PlayerProfile[];
        totalProfiles?: number;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not save verified user data.');
      }
      const profilesToPersist = Array.isArray(data.profiles)
        ? data.profiles
        : summary?.profiles || [];
      const savedCount = await saveVerifiedPlayersToFirestore(profilesToPersist);
      setActionNotice(
        `Saved ${savedCount} verified player record(s) durably to Cloud Firestore.`
      );
      await loadSummary();
    } catch (err) {
      setSummaryError(
        err instanceof Error ? err.message : 'Could not save verified user data to cloud.'
      );
    } finally {
      setSavingCloud(false);
    }
  };

  const handleExportVerifiedJson = () => {
    const profiles = summary?.profiles || [];
    const payload = {
      exportedAt: new Date().toISOString(),
      count: profiles.length,
      profiles,
    };
    downloadTextFile(
      'tamilulagam-verified-users.json',
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
    setActionNotice(`Exported ${profiles.length} verified user record(s) to JSON backup.`);
  };

  const handleResyncWithServer = async () => {
    const user = auth.currentUser;
    if (!user) return;
    setResyncingServer(true);
    setSummaryError(null);
    setActionNotice(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/admin/verification/resync-server', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ syncDiscord: true, forcePullCloud: true }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        totalProfiles?: number;
        discordSyncedCount?: number;
        discordFailedCount?: number;
        discordSkippedCount?: number;
        profiles?: PlayerProfile[];
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not resync verified data with server.');
      }
      const nextProfiles = Array.isArray(data.profiles) ? data.profiles : [];
      if (nextProfiles.length > 0) {
        await saveVerifiedPlayersToFirestore(nextProfiles).catch(() => 0);
      }
      setActionNotice(
        `Resynced ${data.totalProfiles ?? nextProfiles.length} verified user(s) with Cloud & Discord (${
          data.discordSyncedCount || 0
        } Discord synced). Minecraft plugin syncs automatically or via ${serverCommandHint} sync.`
      );
      await loadSummary();
    } catch (err) {
      setSummaryError(
        err instanceof Error ? err.message : 'Could not resync with server.'
      );
    } finally {
      setResyncingServer(false);
    }
  };

  const handleSimulateInGameCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user) return;
    setSimulating(true);
    setSummaryError(null);
    setActionNotice(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/admin/verification/simulate-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          minecraftName: simIgn.trim(),
          edition: simEdition,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        pendingCode?: PendingCodeRow;
        titleGradient?: TitleGradientPayload;
        directVerifyUrl?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.pendingCode) {
        throw new Error(data.error || 'Could not generate test verification code.');
      }
      setSimulatedCode(data.pendingCode);
      setSimulatedGradient(data.titleGradient || null);
      setSimulatedDirectUrl(data.directVerifyUrl || null);
      setActionNotice(
        `Generated in-game test code ${data.pendingCode.code} for ${data.pendingCode.minecraftName}.`
      );
      await loadSummary();
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Failed to simulate in-game code.');
    } finally {
      setSimulating(false);
    }
  };

  const handleUnverifyIdentifier = async (
    identifier: string,
    label?: string,
    rowKey?: string
  ) => {
    const cleanId = identifier.trim();
    if (!cleanId) {
      setSummaryError('Enter a Minecraft IGN, Discord ID, or @username to unverify.');
      return;
    }
    const user = auth.currentUser;
    if (!user) return;
    setUnverifyingId(rowKey || '__manual__');
    setSummaryError(null);
    setActionNotice(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/admin/verification/unverify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          identifier: cleanId,
          removeDiscordRole: unverifyRemoveRole,
          resetDiscordNickname: unverifyResetNickname,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        profile?: PlayerProfile;
        discordCleanup?: { roleRemoved?: boolean; nicknameReset?: boolean; note?: string };
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not unverify user.');
      }
      if (data.profile?.id) {
        await deleteVerifiedPlayerFromFirestore(data.profile.id).catch(() => undefined);
      }
      const targetLabel =
        label ||
        (data.profile
          ? `${data.profile.minecraftName} (@${data.profile.discordUsername})`
          : cleanId);
      const cleanupNote = data.discordCleanup?.note ? ` ${data.discordCleanup.note}` : '';
      setActionNotice(`Unverified ${targetLabel}.${cleanupNote}`);
      if (!rowKey) {
        setUnverifyIdentifier('');
      }
      await loadSummary();
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Failed to unverify user.');
    } finally {
      setUnverifyingId(null);
    }
  };

  const handleDeleteProfile = async (profile: PlayerProfile) => {
    await handleUnverifyIdentifier(
      profile.id,
      `${profile.minecraftName} (@${profile.discordUsername})`,
      profile.id
    );
  };

  const handleGenerateCodeForUnregistered = async (entry: UnregisteredPlayerRecord) => {
    const user = auth.currentUser;
    if (!user) return;
    setGeneratingCodeFor(entry.id);
    setSummaryError(null);
    setActionNotice(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/admin/verification/simulate-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          minecraftName: entry.minecraftName,
          edition: entry.edition,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        pendingCode?: PendingCodeRow;
        titleGradient?: TitleGradientPayload;
        directVerifyUrl?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.pendingCode) {
        throw new Error(data.error || 'Could not generate code.');
      }
      setSimulatedCode(data.pendingCode);
      setSimulatedGradient(data.titleGradient || null);
      setSimulatedDirectUrl(data.directVerifyUrl || null);
      setActionNotice(
        `Generated verification code ${data.pendingCode.code} for ${entry.minecraftName}.`
      );
      await loadSummary();
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Failed to generate code.');
    } finally {
      setGeneratingCodeFor(null);
    }
  };

  const handleRemoveUnregistered = async (entry: UnregisteredPlayerRecord) => {
    const user = auth.currentUser;
    if (!user) return;
    setRemovingUnregId(entry.id);
    setSummaryError(null);
    setActionNotice(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch(
        `/api/admin/verification/unregistered/${encodeURIComponent(entry.id)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not remove unregistered player.');
      }
      setActionNotice(`Removed ${entry.minecraftName} from unregistered list.`);
      await loadSummary();
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Failed to remove player.');
    } finally {
      setRemovingUnregId(null);
    }
  };

  const cardClass =
    'bg-white dark:bg-[#1B1317] border-[3px] site-ink-border dark:border-zinc-600 site-card-radius p-6 sm:p-8 shadow-[0_8px_0_var(--ink-color)] space-y-6';
  const inputClass =
    'w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2.5 text-sm font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600';
  const labelClass =
    'block text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200 mb-1.5';

  const secretPreview = loadingSummary
    ? 'Loading...'
    : summary?.pluginSecret
    ? showPluginSecret
      ? summary.pluginSecret
      : `${summary.pluginSecret.slice(0, 8)}••••••••••••••••${summary.pluginSecret.slice(-4)}`
    : 'Not configured yet (enter your own secret below)';

  const pluginSecretForSnippet = summary?.pluginSecret || 'YOUR_MINECRAFT_PLUGIN_SECRET';
  const sampleNicknamePreview = `${discordNicknamePrefix}${simIgn.trim() || 'KarthikMC'}`.slice(0, 32);
  const previewSubtitleText = (titleSubtitleTemplate || 'Code: {CODE} • {URL}')
    .replace(/\{CODE\}/gi, simulatedCode?.code || 'K7M9P2')
    .replace(/\{URL\}/gi, (origin || 'https://tamilulagam.in').replace(/^https?:\/\//i, '') + '/verify');

  const effectiveSiteUrl = useMemo(() => {
    const fromSummary = (summary?.verifyUrl || '').trim().replace(/\/verify\/?$/i, '');
    return fromSummary || origin || 'https://tamilulagam.in';
  }, [summary?.verifyUrl, origin]);

  const bundleConfig = useMemo<PluginBundleConfig>(
    () => ({
      siteUrl: effectiveSiteUrl,
      apiSecret: pluginSecretForSnippet,
      serverCommandHint,
      codeTtlMinutes,
      verifiedWebhookEnabled,
      discordGuildId,
      discordAutoNickname,
      discordNicknamePrefix,
      discordVerifiedRoleId,
      showTitleOnJoin,
      titleGradientStart,
      titleGradientEnd,
      titleHeadline,
      titleSubtitleTemplate,
      bedrockPrefix,
      joinDelaySeconds,
      pollIntervalSeconds,
      respectRemoteConfig,
      enableSounds,
      allowRelink,
      requireVerifyForChat,
      blockCommandsWhileUnverified,
      allowedCommandsWhileUnverified: allowedCommandsText
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean),
      verifiedRewardCommands: rewardCommandsText
        .split(/\r?\n/)
        .map((c) => c.trim())
        .filter(Boolean),
      titleMethod,
      customVerifiedMessage,
      customUnverifiedPrompt,
      leaderboardSyncEnabled,
      leaderboardSyncIntervalSeconds,
      leaderboardMaxPlayers,
      leaderboardBalancePlaceholder,
      leaderboardBuildsPlaceholder,
      leaderboardEventsPlaceholder,
      leaderboardClanPlaceholder,
    }),
    [
      effectiveSiteUrl,
      pluginSecretForSnippet,
      serverCommandHint,
      codeTtlMinutes,
      verifiedWebhookEnabled,
      discordGuildId,
      discordAutoNickname,
      discordNicknamePrefix,
      discordVerifiedRoleId,
      showTitleOnJoin,
      titleGradientStart,
      titleGradientEnd,
      titleHeadline,
      titleSubtitleTemplate,
      bedrockPrefix,
      joinDelaySeconds,
      pollIntervalSeconds,
      respectRemoteConfig,
      enableSounds,
      allowRelink,
      requireVerifyForChat,
      blockCommandsWhileUnverified,
      allowedCommandsText,
      rewardCommandsText,
      titleMethod,
      customVerifiedMessage,
      customUnverifiedPrompt,
      leaderboardSyncEnabled,
      leaderboardSyncIntervalSeconds,
      leaderboardMaxPlayers,
      leaderboardBalancePlaceholder,
      leaderboardBuildsPlaceholder,
      leaderboardEventsPlaceholder,
      leaderboardClanPlaceholder,
    ]
  );

  const activeArtifact = useMemo(() => {
    if (snippetTab === 'curl') return null;
    return getSingleArtifact(bundleConfig, snippetTab, {
      includeSecret: includeSecretInDownload,
    });
  }, [bundleConfig, snippetTab, includeSecretInDownload]);

  const integrationSnippet = useMemo(() => {
    if (snippetTab === 'curl') {
      return buildPluginCurlCommands(bundleConfig, {
        includeSecret: includeSecretInDownload,
      });
    }
    return activeArtifact?.content || '';
  }, [snippetTab, bundleConfig, includeSecretInDownload, activeArtifact]);

  const handleDownloadFullBundleZip = () => {
    const zipBytes = buildPluginBundleZipBytes(bundleConfig, {
      includeSecret: includeSecretInDownload,
    });
    const copyBytes = new Uint8Array(zipBytes.byteLength);
    copyBytes.set(zipBytes);
    const blob = new Blob([copyBytes.buffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `TamilUlagamVerify-v${PLUGIN_VERSION}-bundle.zip`;
    link.click();
    URL.revokeObjectURL(url);
    setActionNotice(
      includeSecretInDownload
        ? `Downloaded TamilUlagamVerify-v${PLUGIN_VERSION}-bundle.zip with your live API secret pre-filled.`
        : `Downloaded TamilUlagamVerify-v${PLUGIN_VERSION}-bundle.zip with API secret redacted for safe sharing.`
    );
  };

  return (
    <div className="space-y-8">
      {/* SECTION 1: QR CODE GENERATOR FOR SOCIAL MEDIA & LINKS */}
      <section className={cardClass}>
        <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-zinc-900/10 dark:border-zinc-700 pb-4">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.14em] site-accent-text inline-flex items-center gap-1.5">
              <QrCode className="w-4 h-4" />
              Social Media &amp; Portal Links
            </p>
            <h2 className="font-poster text-3xl font-extrabold uppercase leading-none mt-1">
              QR CODE GENERATOR
            </h2>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              Create custom branded QR codes for Discord invites, YouTube channels, Instagram, player verification, or any custom URL and download as PNG or SVG.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Controls */}
          <div className="lg:col-span-7 space-y-5">
            <div className="space-y-2">
              <p className={labelClass}>Quick Fill From Portal &amp; Social Links</p>
              <div className="flex flex-wrap gap-2">
                {quickLinks.map((item) => (
                  <button
                    key={`${item.label}-${item.url}`}
                    type="button"
                    onClick={() => {
                      setQrUrl(item.url);
                      setQrCaption(item.label.toUpperCase());
                    }}
                    className={`cursor-pointer px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 text-xs font-bold transition-all ${
                      qrUrl === item.url
                        ? 'site-accent-bg text-white'
                        : 'site-surface-bg dark:bg-[#241A1F] hover:opacity-85'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className={labelClass}>Target URL or Social Media Link</label>
              <input
                type="text"
                value={qrUrl}
                onChange={(e) => setQrUrl(e.target.value)}
                placeholder="https://youtube.com/@TamilUlagam or https://instagram.com/..."
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>PNG Poster Caption (Optional)</label>
                <input
                  type="text"
                  maxLength={48}
                  value={qrCaption}
                  onChange={(e) => setQrCaption(e.target.value)}
                  placeholder="SCAN TO JOIN"
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass}>Export Resolution</label>
                <select
                  value={qrSize}
                  onChange={(e) => setQrSize(Number(e.target.value))}
                  className={inputClass}
                >
                  <option value={256}>Standard (256 × 256 px)</option>
                  <option value={512}>High Res (512 × 512 px)</option>
                  <option value={1024}>Print Quality (1024 × 1024 px)</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>QR Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={qrFgColor}
                    onChange={(e) => setQrFgColor(e.target.value)}
                    className="h-10 w-12 rounded-lg border-2 site-ink-border cursor-pointer bg-transparent"
                  />
                  <input
                    type="text"
                    value={qrFgColor}
                    onChange={(e) => setQrFgColor(e.target.value)}
                    className={`${inputClass} font-mono uppercase`}
                  />
                </div>
              </div>

              <div>
                <label className={labelClass}>Background Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={qrBgColor}
                    onChange={(e) => setQrBgColor(e.target.value)}
                    className="h-10 w-12 rounded-lg border-2 site-ink-border cursor-pointer bg-transparent"
                  />
                  <input
                    type="text"
                    value={qrBgColor}
                    onChange={(e) => setQrBgColor(e.target.value)}
                    className={`${inputClass} font-mono uppercase`}
                  />
                </div>
              </div>

              <div>
                <label className={labelClass}>Error Correction</label>
                <select
                  value={qrEcLevel}
                  onChange={(e) => setQrEcLevel(e.target.value as 'L' | 'M' | 'Q' | 'H')}
                  className={inputClass}
                >
                  <option value="L">Low (7%)</option>
                  <option value="M">Medium (15% — Recommended)</option>
                  <option value="Q">Quartile (25%)</option>
                  <option value="H">High (30%)</option>
                </select>
              </div>

              <div>
                <label className={labelClass}>Quiet Margin ({qrMargin})</label>
                <input
                  type="range"
                  min={0}
                  max={6}
                  value={qrMargin}
                  onChange={(e) => setQrMargin(Number(e.target.value))}
                  className="w-full accent-emerald-600 mt-2.5"
                />
              </div>
            </div>

            {/* Top Logo & Optional Header Text Controls */}
            <div className="rounded-xl border-2 site-ink-border/20 dark:border-zinc-700 site-surface-bg dark:bg-[#241A1F] p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={qrTopLogoEnabled}
                    onChange={(e) => setQrTopLogoEnabled(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  Show Logo at Top of QR
                </label>

                <div className="inline-flex items-center gap-1 rounded-lg border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] p-0.5">
                  {(
                    [
                      { id: 'left', label: 'Left', icon: AlignLeft },
                      { id: 'center', label: 'Center', icon: AlignCenter },
                      { id: 'right', label: 'Right', icon: AlignRight },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = qrTopLogoAlign === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setQrTopLogoAlign(opt.id)}
                        className={`cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-extrabold uppercase transition-colors ${
                          active
                            ? 'site-accent-bg text-white'
                            : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className={labelClass}>Top Header Text (Optional)</label>
                  <input
                    type="text"
                    maxLength={40}
                    value={qrTopText}
                    onChange={(e) => setQrTopText(e.target.value)}
                    placeholder="Leave empty for logo only"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>Logo Size ({qrTopLogoSize}px)</label>
                  <input
                    type="range"
                    min={28}
                    max={72}
                    disabled={!qrTopLogoEnabled}
                    value={qrTopLogoSize}
                    onChange={(e) => setQrTopLogoSize(Number(e.target.value))}
                    className="w-full accent-emerald-600 mt-2.5 disabled:opacity-40"
                  />
                </div>
              </div>
            </div>

            {qrError && (
              <div className="rounded-xl border-2 border-rose-600 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-900">
                {qrError}
              </div>
            )}
          </div>

          {/* Live QR Preview + Downloads */}
          <div className="lg:col-span-5 site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 rounded-2xl p-6 flex flex-col items-center text-center space-y-4">
            <div
              className="rounded-2xl border-2 site-ink-border p-4 shadow-[0_6px_0_var(--ink-color)]"
              style={{ backgroundColor: qrBgColor || '#FFFFFF' }}
            >
              {(qrTopLogoEnabled || qrTopText.trim()) && (
                <div
                  className={`mb-2.5 max-w-[260px] mx-auto ${
                    qrTopLogoAlign === 'center'
                      ? 'flex flex-col items-center text-center gap-1'
                      : qrTopLogoAlign === 'left'
                      ? 'flex flex-row items-center justify-start text-left gap-2'
                      : 'flex flex-row-reverse items-center justify-start text-right gap-2'
                  }`}
                >
                  {qrTopLogoEnabled && (
                    <span
                      className="inline-flex items-center justify-center shrink-0"
                      style={{
                        width: `${qrTopLogoSize}px`,
                        height: `${qrTopLogoSize}px`,
                      }}
                    >
                      <BrandLogo
                        logoUrl={resolvedQrLogoUrl}
                        alt={`${config.channelName || 'Site'} logo`}
                        className="w-full h-full object-contain"
                      />
                    </span>
                  )}
                  {qrTopText.trim() && (
                    <p
                      className="font-poster text-sm font-extrabold uppercase tracking-wider leading-tight break-words"
                      style={{ color: qrFgColor || '#052E16' }}
                    >
                      {qrTopText.trim()}
                    </p>
                  )}
                </div>
              )}
              <canvas ref={canvasRef} className="block max-w-full h-auto rounded-lg" />
              {qrCaption.trim() && (
                <p
                  className="mt-3 font-poster text-lg font-extrabold uppercase tracking-wider leading-none"
                  style={{ color: qrFgColor || '#052E16' }}
                >
                  {qrCaption}
                </p>
              )}
            </div>

            <div className="w-full flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={Boolean(qrError) || !qrUrl.trim()}
                onClick={() => void handleDownloadPng()}
                className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 disabled:opacity-50 transition-transform"
              >
                <Download className="w-3.5 h-3.5" />
                Download PNG
              </button>
              <button
                type="button"
                disabled={Boolean(qrError) || !qrUrl.trim()}
                onClick={() => void handleDownloadSvg()}
                className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2.5 site-btn-radius bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 text-xs font-extrabold uppercase hover:opacity-90 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                Download SVG
              </button>
              <button
                type="button"
                onClick={() => void copyText('qr_url', qrUrl)}
                className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2.5 site-btn-radius bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 text-xs font-bold uppercase hover:opacity-90"
              >
                {copiedKey === 'qr_url' ? (
                  <Check className="w-3.5 h-3.5 site-accent-text" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedKey === 'qr_url' ? 'Copied' : 'Copy URL'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: PLAYER VERIFICATION, DISCORD BOT RENAME & TITLE GRADIENT SCRIPT */}
      <section className={cardClass}>
        <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-zinc-900/10 dark:border-zinc-700 pb-4">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.14em] site-accent-text inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              Discord Bot Auto-Rename + In-Game Title Gradient
            </p>
            <h2 className="font-poster text-3xl font-extrabold uppercase leading-none mt-1">
              ADVANCED PLAYER VERIFICATION
            </h2>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
              Show a gradient verification code when players enter your Minecraft server, verify via{' '}
              <code className="font-mono font-bold">/verify</code>, and automatically rename their Discord account to{' '}
              <code className="font-mono font-bold">{discordNicknamePrefix || ''}gamename</code> using your Discord Bot.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href="/verify"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius bg-white dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 text-xs font-extrabold uppercase hover:opacity-90"
            >
              Open /verify
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              disabled={togglingNav}
              onClick={() => void handleToggleShowVerifyInNav()}
              className={`cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius border-2 site-ink-border text-xs font-extrabold uppercase shadow-[0_3px_0_var(--ink-color)] transition-all ${
                custom.showVerifyNav === true
                  ? 'site-accent-bg text-white'
                  : 'site-surface-bg dark:bg-[#241A1F] text-zinc-900 dark:text-zinc-100'
              }`}
            >
              {togglingNav ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Link2 className="w-3.5 h-3.5" />
              )}
              {custom.showVerifyNav === true
                ? 'Shown in Public Nav (Click to Hide)'
                : 'Hidden from Nav (Click to Show)'}
            </button>
          </div>
        </div>

        {summaryError && (
          <div className="rounded-xl border-2 border-rose-600 bg-rose-50 dark:bg-rose-950/60 px-4 py-3 text-xs sm:text-sm font-bold text-rose-900 dark:text-rose-200">
            {summaryError}
          </div>
        )}
        {actionNotice && (
          <div className="rounded-xl border-2 border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-3 text-xs sm:text-sm font-bold text-emerald-950 dark:text-emerald-200">
            {actionNotice}
          </div>
        )}

        {/* DISCORD BOT NICKNAME PREFIX & IN-GAME TITLE GRADIENT CONFIG */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Discord Bot Rename + Prefix */}
          <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider site-accent-text inline-flex items-center gap-1.5">
                <AtSign className="w-4 h-4" />
                Discord Bot Nickname &amp; Prefix
              </span>
              <span
                className={`text-[11px] font-mono font-bold uppercase ${
                  summary?.botTokenConfigured
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {summary?.botTokenConfigured ? 'Bot Token Ready' : 'Bot Token Needed'}
              </span>
            </div>

            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200">
                    Discord Server (Guild) ID
                  </label>
                  <button
                    type="button"
                    disabled={loadingGuilds}
                    onClick={() => void handleFetchBotGuilds()}
                    className="cursor-pointer inline-flex items-center gap-1 text-[11px] font-extrabold uppercase site-accent-text hover:underline"
                  >
                    {loadingGuilds ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                    Fetch Bot Servers
                  </button>
                </div>

                {botGuilds.length > 0 && (
                  <select
                    value={discordGuildId}
                    onChange={(e) => {
                      setDiscordGuildId(e.target.value);
                      void handleFetchGuildRoles(e.target.value);
                    }}
                    className={`${inputClass} mb-2`}
                  >
                    <option value="">-- Select Discord Server --</option>
                    {botGuilds.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g.id})
                      </option>
                    ))}
                  </select>
                )}

                <input
                  type="text"
                  value={discordGuildId}
                  onChange={(e) => setDiscordGuildId(e.target.value)}
                  placeholder="Paste 18–19 digit Discord Server ID"
                  className={`${inputClass} font-mono`}
                />
              </div>

              <div>
                <label className={labelClass}>Custom Discord Nickname Prefix</label>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[
                    ['TU | ', 'TU | '],
                    ['[TU] ', '[TU] '],
                    ['SMP | ', 'SMP | '],
                    ['', 'No Prefix'],
                  ].map(([val, label]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setDiscordNicknamePrefix(val)}
                      className={`cursor-pointer px-2.5 py-1 rounded-lg border text-[11px] font-extrabold ${
                        discordNicknamePrefix === val
                          ? 'site-accent-bg border-emerald-900 text-white'
                          : 'bg-white dark:bg-[#1B1317] border-zinc-300 dark:border-zinc-600'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  maxLength={20}
                  value={discordNicknamePrefix}
                  onChange={(e) => setDiscordNicknamePrefix(e.target.value)}
                  placeholder="TU | "
                  className={`${inputClass} font-mono`}
                />
                <div className="mt-2 flex items-center justify-between text-xs rounded-xl bg-white dark:bg-[#1B1317] border border-zinc-900/15 dark:border-zinc-700 px-3 py-2">
                  <span className="text-zinc-600 dark:text-zinc-400">Discord Preview:</span>
                  <code className="font-mono font-extrabold text-emerald-700 dark:text-emerald-400">
                    {sampleNicknamePreview}
                  </code>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200">
                    Verified Discord Role ID (Optional)
                  </label>
                  {discordGuildId.trim() && (
                    <button
                      type="button"
                      disabled={loadingRoles}
                      onClick={() => void handleFetchGuildRoles(discordGuildId)}
                      className="cursor-pointer inline-flex items-center gap-1 text-[11px] font-extrabold uppercase site-accent-text hover:underline"
                    >
                      {loadingRoles ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                      Load Roles
                    </button>
                  )}
                </div>

                {botRoles.length > 0 && (
                  <select
                    value={discordVerifiedRoleId}
                    onChange={(e) => setDiscordVerifiedRoleId(e.target.value)}
                    className={`${inputClass} mb-2`}
                  >
                    <option value="">None (Nickname Only)</option>
                    {botRoles.map((r) => (
                      <option key={r.id} value={r.id}>
                        @{r.name} ({r.id})
                      </option>
                    ))}
                  </select>
                )}

                <input
                  type="text"
                  value={discordVerifiedRoleId}
                  onChange={(e) => setDiscordVerifiedRoleId(e.target.value)}
                  placeholder="Optional Role Snowflake ID to assign on verify"
                  className={`${inputClass} font-mono`}
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={discordAutoNickname}
                  onChange={(e) => setDiscordAutoNickname(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                Automatically change Discord nickname to{' '}
                <code className="font-mono">{discordNicknamePrefix || ''}gamename</code> on verify
              </label>
            </div>
          </div>

          {/* Minecraft Join Title Gradient Studio */}
          <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider site-accent-text inline-flex items-center gap-1.5">
                <Palette className="w-4 h-4" />
                In-Game Join Title Gradient
              </span>
              <label className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={showTitleOnJoin}
                  onChange={(e) => setShowTitleOnJoin(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                Show on Server Enter
              </label>
            </div>

            {/* Live Minecraft HUD Title Preview */}
            <div className="rounded-2xl border-2 site-ink-border bg-gradient-to-b from-[#071510] via-[#0B2218] to-[#050D09] p-5 text-center shadow-inner space-y-1.5">
              <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-emerald-300/65">
                In-Game Screen Title Preview
              </p>
              <p
                className="font-poster text-2xl sm:text-3xl font-extrabold uppercase tracking-wider leading-none"
                style={{
                  backgroundImage: `linear-gradient(90deg, ${titleGradientStart}, ${titleGradientEnd})`,
                  WebkitBackgroundClip: 'text',
                  color: 'transparent',
                }}
              >
                {titleHeadline || 'VERIFY ACCOUNT'}
              </p>
              <p
                className="font-mono text-xs sm:text-sm font-bold tracking-wide"
                style={{
                  backgroundImage: `linear-gradient(90deg, ${titleGradientEnd}, ${titleGradientStart})`,
                  WebkitBackgroundClip: 'text',
                  color: 'transparent',
                }}
              >
                {previewSubtitleText}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>Gradient Start Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={titleGradientStart}
                    onChange={(e) => setTitleGradientStart(e.target.value.toUpperCase())}
                    className="h-10 w-12 rounded-lg border-2 site-ink-border cursor-pointer bg-transparent"
                  />
                  <input
                    type="text"
                    value={titleGradientStart}
                    onChange={(e) => setTitleGradientStart(e.target.value.toUpperCase())}
                    className={`${inputClass} font-mono uppercase`}
                  />
                </div>
              </div>
              <div>
                <label className={labelClass}>Gradient End Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={titleGradientEnd}
                    onChange={(e) => setTitleGradientEnd(e.target.value.toUpperCase())}
                    className="h-10 w-12 rounded-lg border-2 site-ink-border cursor-pointer bg-transparent"
                  />
                  <input
                    type="text"
                    value={titleGradientEnd}
                    onChange={(e) => setTitleGradientEnd(e.target.value.toUpperCase())}
                    className={`${inputClass} font-mono uppercase`}
                  />
                </div>
              </div>
              <div>
                <label className={labelClass}>Top Title Text</label>
                <input
                  type="text"
                  maxLength={48}
                  value={titleHeadline}
                  onChange={(e) => setTitleHeadline(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Subtitle Template</label>
                <input
                  type="text"
                  maxLength={96}
                  value={titleSubtitleTemplate}
                  onChange={(e) => setTitleSubtitleTemplate(e.target.value)}
                  placeholder="Code: {CODE} • {URL}"
                  className={inputClass}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-zinc-600 dark:text-zinc-400">
                Uses <code className="font-mono font-bold">{'{CODE}'}</code> and{' '}
                <code className="font-mono font-bold">{'{URL}'}</code> placeholders.
              </span>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => void handleSaveVerificationSettings()}
                className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)]"
              >
                {savingSettings ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                Save Bot, Prefix &amp; Title Settings
              </button>
            </div>
          </div>
        </div>

        {/* OAuth Redirect URI & Minecraft Server Secret */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form
            onSubmit={(e) => void handleSaveOAuthSettings(e)}
            className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 rounded-2xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider site-accent-text">
                Discord OAuth Login &amp; Redirect URI
              </span>
              <span
                className={`text-[11px] font-mono font-bold uppercase ${
                  summary?.oauthConfigured ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {summary?.oauthConfigured ? 'Configured' : 'Setup Required'}
              </span>
            </div>
            <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
              Add this callback URL under <strong>Discord Developer Portal → OAuth2 → Redirects</strong> and enter your OAuth credentials below.
            </p>
            <div className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#1B1317] border border-zinc-900/20 dark:border-zinc-700 px-3 py-2">
              <code className="font-mono text-xs font-bold truncate">{origin}/auth/callback</code>
              <button
                type="button"
                onClick={() => void copyText('callback', `${origin}/auth/callback`)}
                className="cursor-pointer inline-flex items-center gap-1 text-xs font-extrabold site-accent-text shrink-0"
              >
                {copiedKey === 'callback' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'callback' ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className={labelClass}>
                  Discord Client ID
                  {summary?.discordClientIdSource === 'host_env' && (
                    <span className="ml-1.5 text-[10px] text-emerald-700 dark:text-emerald-400 lowercase">
                      (fixed · env)
                    </span>
                  )}
                  {summary?.discordClientIdSource === 'saved_firestore' && (
                    <span className="ml-1.5 text-[10px] text-sky-700 dark:text-sky-400 lowercase">
                      (saved)
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  value={oauthClientId}
                  readOnly={summary?.discordClientIdSource === 'host_env'}
                  onChange={(e) => setOauthClientId(e.target.value)}
                  placeholder="1234567890123456789"
                  autoComplete="off"
                  className={`${inputClass} font-mono ${
                    summary?.discordClientIdSource === 'host_env' ? 'opacity-80 cursor-not-allowed' : ''
                  }`}
                />
              </div>
              <div>
                <label className={labelClass}>
                  Discord Client Secret
                  {summary?.discordClientSecretSource === 'host_env' && (
                    <span className="ml-1.5 text-[10px] text-emerald-700 dark:text-emerald-400 lowercase">
                      (fixed · env)
                    </span>
                  )}
                  {summary?.discordClientSecretSource === 'saved_firestore' &&
                    summary?.discordClientSecretConfigured && (
                      <span className="ml-1.5 text-[10px] text-sky-700 dark:text-sky-400 lowercase">
                        (saved)
                      </span>
                    )}
                </label>
                <div className="relative">
                  <input
                    type={showOAuthSecret ? 'text' : 'password'}
                    value={oauthClientSecret}
                    readOnly={summary?.discordClientSecretSource === 'host_env'}
                    onChange={(e) => setOauthClientSecret(e.target.value)}
                    placeholder={
                      summary?.discordClientSecretSource === 'host_env'
                        ? 'Fixed in Server Secrets'
                        : summary?.discordClientSecretConfigured
                        ? 'Leave blank to keep saved secret'
                        : 'Paste OAuth2 client secret'
                    }
                    autoComplete="off"
                    className={`${inputClass} font-mono pr-9 ${
                      summary?.discordClientSecretSource === 'host_env'
                        ? 'opacity-80 cursor-not-allowed'
                        : ''
                    }`}
                  />
                  <button
                    type="button"
                    disabled={summary?.discordClientSecretSource === 'host_env'}
                    onClick={() => setShowOAuthSecret((s) => !s)}
                    aria-label={showOAuthSecret ? 'Hide client secret' : 'Show client secret'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-40"
                  >
                    {showOAuthSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-600 dark:text-zinc-400">
                {summary?.discordClientIdSource === 'host_env' &&
                summary?.discordClientSecretSource === 'host_env'
                  ? 'Locked to fixed Server Secrets (Settings > Secrets).'
                  : 'For permanent cold-start persistence, set DISCORD_CLIENT_ID & DISCORD_CLIENT_SECRET in Settings > Secrets.'}
              </span>
              {!(
                summary?.discordClientIdSource === 'host_env' &&
                summary?.discordClientSecretSource === 'host_env'
              ) && (
                <button
                  type="submit"
                  disabled={savingOAuth}
                  className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-[11px] font-extrabold uppercase text-white shrink-0"
                >
                  {savingOAuth ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  Save OAuth Settings
                </button>
              )}
            </div>
          </form>

          <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider site-accent-text inline-flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5" />
                Minecraft Server Plugin Secret
              </span>
              <button
                type="button"
                onClick={() => setShowPluginSecret((v) => !v)}
                className="cursor-pointer text-[11px] font-extrabold uppercase underline"
              >
                {showPluginSecret ? 'Hide Key' : 'Reveal Key'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#1B1317] border border-zinc-900/20 dark:border-zinc-700 px-3 py-2">
              <code className="font-mono text-xs font-bold truncate">{secretPreview}</code>
              <button
                type="button"
                disabled={!summary?.pluginSecret}
                onClick={() => summary?.pluginSecret && void copyText('mc_secret', summary.pluginSecret)}
                className="cursor-pointer inline-flex items-center gap-1 text-xs font-extrabold site-accent-text shrink-0 disabled:opacity-40"
              >
                {copiedKey === 'mc_secret' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'mc_secret' ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200">
                  Configure / Generate Plugin Secret
                </label>
                <button
                  type="button"
                  onClick={handleGeneratePluginSecret}
                  className="cursor-pointer inline-flex items-center gap-1 text-[11px] font-extrabold uppercase site-accent-text hover:underline"
                >
                  <Sparkles className="w-3 h-3" />
                  Generate Strong Secret
                </button>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type={showPluginSecret ? 'text' : 'password'}
                  value={pluginSecretInput}
                  onChange={(e) => setPluginSecretInput(e.target.value)}
                  placeholder={
                    summary?.pluginSecret
                      ? 'Leave blank to keep current secret, or enter a new one (min 12 chars)'
                      : 'Enter secret or click Generate Strong Secret (min 12 chars)'
                  }
                  maxLength={200}
                  autoComplete="new-password"
                  className={`${inputClass} font-mono flex-1`}
                />
                <button
                  type="button"
                  disabled={savingSettings || !pluginSecretInput.trim()}
                  onClick={() => void handleSaveVerificationSettings()}
                  className="cursor-pointer inline-flex items-center justify-center gap-1.5 px-3.5 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-[11px] font-extrabold uppercase text-white shrink-0 disabled:opacity-50"
                >
                  {savingSettings ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  Save Plugin Secret
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className={labelClass}>Code Expiry (Minutes)</label>
                <input
                  type="number"
                  min={2}
                  max={60}
                  value={codeTtlMinutes}
                  onChange={(e) => setCodeTtlMinutes(Number(e.target.value))}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>In-Game Command Hint</label>
                <input
                  type="text"
                  maxLength={64}
                  value={serverCommandHint}
                  onChange={(e) => setServerCommandHint(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="rounded-xl border border-zinc-900/15 dark:border-zinc-700 bg-white/80 dark:bg-[#1B1317] p-3.5 space-y-3 mt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold uppercase tracking-wider site-accent-text inline-flex items-center gap-1.5">
                  <Megaphone className="w-3.5 h-3.5" />
                  Verified Player Notification -&gt; Discord Channel
                </span>
                <button
                  type="button"
                  disabled={loadingChannels}
                  onClick={() => void handleFetchBotChannels()}
                  className="cursor-pointer inline-flex items-center gap-1 text-[11px] font-extrabold uppercase site-accent-text hover:underline disabled:opacity-50"
                >
                  {loadingChannels ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Hash className="w-3 h-3" />
                  )}
                  Load Channels
                </button>
              </div>

              {botChannels.length > 0 && (
                <select
                  value={verifiedNotifyChannelId}
                  onChange={(e) => setVerifiedNotifyChannelId(e.target.value)}
                  className={inputClass}
                >
                  <option value="">None (Channel Alert Disabled)</option>
                  {botChannels.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      #{ch.name} ({ch.id})
                    </option>
                  ))}
                </select>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>Target Discord Channel ID</label>
                  <input
                    type="text"
                    value={verifiedNotifyChannelId}
                    onChange={(e) => setVerifiedNotifyChannelId(e.target.value)}
                    placeholder="15–24 digit Channel ID (leave blank to disable)"
                    className={`${inputClass} font-mono text-xs`}
                  />
                </div>
                <div>
                  <label className={labelClass}>Notification Format</label>
                  <select
                    value={verifiedNotifyMode}
                    onChange={(e) =>
                      setVerifiedNotifyMode(
                        e.target.value as 'embed_and_text' | 'embed' | 'plain'
                      )
                    }
                    className={inputClass}
                  >
                    <option value="embed_and_text">Text + Rich Embed</option>
                    <option value="embed">Rich Embed Only</option>
                    <option value="plain">Plain Text Only</option>
                  </select>
                </div>
              </div>

              {verifiedNotifyMode !== 'embed' && (
                <div>
                  <label className={labelClass}>
                    Top Text Template ({'{MENTION}'}, {'{PLAYER}'}, {'{DISCORD}'}, {'{EDITION}'}, {'{PROFILE_URL}'})
                  </label>
                  <input
                    type="text"
                    maxLength={500}
                    value={verifiedNotifyTextTemplate}
                    onChange={(e) => setVerifiedNotifyTextTemplate(e.target.value)}
                    placeholder="Welcome {MENTION}! **{PLAYER}** has verified their Minecraft account."
                    className={`${inputClass} text-xs`}
                  />
                </div>
              )}

              {verifiedNotifyMode !== 'plain' && (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                  <div className="sm:col-span-9">
                    <label className={labelClass}>Embed Title Template</label>
                    <input
                      type="text"
                      maxLength={180}
                      value={verifiedNotifyEmbedTitle}
                      onChange={(e) => setVerifiedNotifyEmbedTitle(e.target.value)}
                      placeholder="✅ Player Verified — {PLAYER}"
                      className={`${inputClass} text-xs`}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className={labelClass}>Color</label>
                    <input
                      type="color"
                      value={verifiedNotifyEmbedColor}
                      onChange={(e) => setVerifiedNotifyEmbedColor(e.target.value)}
                      className="h-9 w-full rounded-lg border-2 site-ink-border cursor-pointer bg-white p-0.5"
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={verifiedWebhookEnabled}
                    onChange={(e) => setVerifiedWebhookEnabled(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  Also post to saved Discord Webhook
                </label>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={testingVerifiedChannel || !verifiedNotifyChannelId.trim()}
                    onClick={() => void handleTestVerifiedChannel()}
                    className="cursor-pointer inline-flex items-center gap-1 px-3 py-1.5 site-btn-radius bg-white dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 text-[11px] font-extrabold uppercase disabled:opacity-50"
                  >
                    {testingVerifiedChannel ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Send className="w-3 h-3 site-accent-text" />
                    )}
                    Test Channel Alert
                  </button>
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() => void handleSaveVerificationSettings()}
                    className="cursor-pointer inline-flex items-center gap-1 px-3.5 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-[11px] font-extrabold uppercase text-white"
                  >
                    Save Settings
                  </button>
                </div>
              </div>
              {summary?.lastVerifiedNotifyStatus && (
                <div
                  className={`rounded-lg border px-3 py-2 text-[11px] font-semibold ${
                    summary.lastVerifiedNotifyStatus.overallOk
                      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                      : 'border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  Last alert for <strong>{summary.lastVerifiedNotifyStatus.minecraftName || 'player'}</strong>:{' '}
                  {summary.lastVerifiedNotifyStatus.overallOk
                    ? 'Delivered successfully'
                    : [
                        summary.lastVerifiedNotifyStatus.channelAttempted && !summary.lastVerifiedNotifyStatus.channelOk
                          ? `Channel: ${summary.lastVerifiedNotifyStatus.channelError || 'failed'}`
                          : '',
                        summary.lastVerifiedNotifyStatus.webhookAttempted && !summary.lastVerifiedNotifyStatus.webhookOk
                          ? `Webhook: ${summary.lastVerifiedNotifyStatus.webhookError || 'failed'}`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Delivery failed'}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* USER & PLUGIN BEHAVIOR CONFIG (v3.0) */}
        <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-extrabold uppercase tracking-wider site-accent-text inline-flex items-center gap-1.5">
                <SlidersHorizontal className="w-4 h-4" />
                User &amp; Plugin Behavior Config (v{PLUGIN_VERSION})
              </span>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                Controls Bedrock detection, join delay, polling, chat/command locks, messages, and one-time rewards baked into the downloadable plugin bundle and live API.
              </p>
            </div>
            <button
              type="button"
              disabled={savingSettings}
              onClick={() => void handleSaveVerificationSettings()}
              className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)]"
            >
              {savingSettings ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save User Config
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className={labelClass}>Bedrock Prefix</label>
              <input
                type="text"
                maxLength={4}
                value={bedrockPrefix}
                onChange={(e) => setBedrockPrefix(e.target.value)}
                placeholder="."
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className={labelClass}>Join Delay (Sec)</label>
              <input
                type="number"
                min={0}
                max={30}
                value={joinDelaySeconds}
                onChange={(e) => setJoinDelaySeconds(Number(e.target.value))}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Poll Interval (Sec)</label>
              <input
                type="number"
                min={0}
                max={300}
                value={pollIntervalSeconds}
                onChange={(e) => setPollIntervalSeconds(Number(e.target.value))}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Title Method</label>
              <select
                value={titleMethod}
                onChange={(e) =>
                  setTitleMethod(e.target.value as 'skript' | 'minimessage' | 'vanilla')
                }
                className={inputClass}
              >
                <option value="skript">Skript Hex</option>
                <option value="minimessage">MiniMessage (Paper)</option>
                <option value="vanilla">Vanilla JSON</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-1">
            {(
              [
                ['Sync remote config', respectRemoteConfig, setRespectRemoteConfig],
                ['Enable sounds', enableSounds, setEnableSounds],
                ['Allow /relink', allowRelink, setAllowRelink],
                ['Lock chat until verified', requireVerifyForChat, setRequireVerifyForChat],
                ['Lock cmds until verified', blockCommandsWhileUnverified, setBlockCommandsWhileUnverified],
              ] as const
            ).map(([label, checked, setter]) => (
              <label
                key={label}
                className="flex items-center gap-2 rounded-xl bg-white dark:bg-[#1B1317] border border-zinc-900/15 dark:border-zinc-700 px-3 py-2 text-xs font-bold cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setter(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600 shrink-0"
                />
                <span className="leading-tight">{label}</span>
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Custom Verified Message</label>
              <input
                type="text"
                maxLength={180}
                value={customVerifiedMessage}
                onChange={(e) => setCustomVerifiedMessage(e.target.value)}
                placeholder="Account linked to Discord @{DISCORD}!"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Custom Unverified Prompt</label>
              <input
                type="text"
                maxLength={180}
                value={customUnverifiedPrompt}
                onChange={(e) => setCustomUnverifiedPrompt(e.target.value)}
                placeholder="Run /verify or open {URL} to link your Discord account."
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Allowed Commands While Unverified (comma-separated)</label>
              <input
                type="text"
                value={allowedCommandsText}
                onChange={(e) => setAllowedCommandsText(e.target.value)}
                placeholder="login, register, l, reg, help, rules"
                className={`${inputClass} font-mono text-xs`}
              />
            </div>
            <div>
              <label className={labelClass}>
                One-Time Verified Reward Commands (one per line: {'{PLAYER}'}, {'{DISCORD}'}, {'{NICKNAME}'})
              </label>
              <textarea
                rows={2}
                value={rewardCommandsText}
                onChange={(e) => setRewardCommandsText(e.target.value)}
                placeholder="give {PLAYER} diamond 5"
                className={`${inputClass} font-mono text-xs`}
              />
            </div>
          </div>

          <div className="rounded-xl border border-zinc-900/15 dark:border-zinc-700 bg-white/80 dark:bg-[#1B1317] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-wider site-accent-text">
                  Full Server Leaderboard Gathering (Plugin API v{PLUGIN_VERSION})
                </p>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                  Plugin automatically reads Playtime, Kills, Block Builds, Vault Economy Balances, and optional PlaceholderAPI stats across your entire server roster.
                </p>
              </div>
              <span className="text-[11px] font-mono font-bold px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-700/30 text-emerald-800 dark:text-emerald-300">
                {summary?.leaderboardSyncedCount
                  ? `${summary.leaderboardUniquePlayers ?? 0} players · ${summary.leaderboardSyncedCount} stats synced`
                  : 'No plugin stats synced yet'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <label className="flex items-center gap-2 rounded-xl site-surface-bg dark:bg-[#241A1F] border border-zinc-900/15 dark:border-zinc-700 px-3 py-2.5 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={leaderboardSyncEnabled}
                  onChange={(e) => setLeaderboardSyncEnabled(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600 shrink-0"
                />
                <span>Enable Auto Leaderboard Sync</span>
              </label>
              <div>
                <label className={labelClass}>Sync Interval (Seconds)</label>
                <input
                  type="number"
                  min={15}
                  max={3600}
                  value={leaderboardSyncIntervalSeconds}
                  onChange={(e) => setLeaderboardSyncIntervalSeconds(Number(e.target.value))}
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Max Players (0 = Full Server)</label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={leaderboardMaxPlayers}
                  onChange={(e) => setLeaderboardMaxPlayers(Number(e.target.value))}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className={labelClass}>Balance PAPI (Auto Vault if blank)</label>
                <input
                  type="text"
                  maxLength={64}
                  value={leaderboardBalancePlaceholder}
                  onChange={(e) => setLeaderboardBalancePlaceholder(e.target.value)}
                  placeholder="%vault_eco_balance%"
                  className={`${inputClass} font-mono text-xs`}
                />
              </div>
              <div>
                <label className={labelClass}>Builds PAPI (Block stats if blank)</label>
                <input
                  type="text"
                  maxLength={64}
                  value={leaderboardBuildsPlaceholder}
                  onChange={(e) => setLeaderboardBuildsPlaceholder(e.target.value)}
                  placeholder="%statistic_use_item%"
                  className={`${inputClass} font-mono text-xs`}
                />
              </div>
              <div>
                <label className={labelClass}>Events Wins PAPI (Optional)</label>
                <input
                  type="text"
                  maxLength={64}
                  value={leaderboardEventsPlaceholder}
                  onChange={(e) => setLeaderboardEventsPlaceholder(e.target.value)}
                  placeholder="%events_wins%"
                  className={`${inputClass} font-mono text-xs`}
                />
              </div>
              <div>
                <label className={labelClass}>Clan / Tag PAPI (Optional)</label>
                <input
                  type="text"
                  maxLength={64}
                  value={leaderboardClanPlaceholder}
                  onChange={(e) => setLeaderboardClanPlaceholder(e.target.value)}
                  placeholder="%clans_name%"
                  className={`${inputClass} font-mono text-xs`}
                />
              </div>
            </div>
          </div>
        </div>

        {/* ADVANCED MINECRAFT SERVER SCRIPT STUDIO + SIMULATOR */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 border-2 site-ink-border dark:border-zinc-600 rounded-2xl p-5 space-y-3 bg-zinc-50 dark:bg-[#241A1F]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider site-accent-text inline-flex items-center gap-1.5">
                <Code2 className="w-4 h-4" />
                Verification Plugin &amp; Script Studio v{PLUGIN_VERSION}
              </span>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSecretInDownload}
                  onChange={(e) => setIncludeSecretInDownload(e.target.checked)}
                  className="w-3.5 h-3.5 accent-emerald-600"
                />
                Include API Secret in downloads
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#1B1317] border border-zinc-900/15 dark:border-zinc-700 p-3">
              <div className="text-xs text-zinc-700 dark:text-zinc-300 leading-snug">
                <p className="font-extrabold uppercase tracking-wide text-zinc-900 dark:text-zinc-100">
                  Complete Plugin Bundle (.zip)
                </p>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                  Includes Paper plugin source, Maven/Gradle build files, 1-click GitHub Actions <code className="font-mono">.jar</code> workflow, Skript v{PLUGIN_VERSION}, <code className="font-mono">config.yml</code>, and user config JSON.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadFullBundleZip}
                className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)] shrink-0"
              >
                <Package className="w-4 h-4" />
                Download Bundle (.zip)
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['skript', 'Skript (.sk)'],
                  ['paper', 'Paper (.java)'],
                  ['config_yml', 'config.yml'],
                  ['plugin_yml', 'plugin.yml'],
                  ['pom_xml', 'pom.xml'],
                  ['build_gradle', 'build.gradle'],
                  ['user_config_json', 'user-config.json'],
                  ['readme_md', 'README.md'],
                  ['curl', 'cURL / API'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSnippetTab(id)}
                  className={`cursor-pointer px-2.5 py-1 rounded-lg text-[11px] font-extrabold uppercase ${
                    snippetTab === id
                      ? 'site-accent-bg text-white'
                      : 'bg-white dark:bg-[#1B1317] border border-zinc-300 dark:border-zinc-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <pre className="rounded-xl bg-[#091F15] text-emerald-100 p-4 text-xs font-mono overflow-x-auto max-h-96 leading-relaxed">
              {integrationSnippet}
            </pre>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void copyText('snippet', integrationSnippet)}
                className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white"
              >
                {copiedKey === 'snippet' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedKey === 'snippet' ? 'Copied File' : 'Copy Full File'}
              </button>

              {activeArtifact && (
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      activeArtifact.filename,
                      activeArtifact.content,
                      activeArtifact.mimeType
                    )
                  }
                  className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius bg-white dark:bg-[#1B1317] border-2 site-ink-border text-xs font-extrabold uppercase"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download {activeArtifact.filename}
                </button>
              )}
            </div>
          </div>

          <form
            onSubmit={handleSimulateInGameCode}
            className="lg:col-span-5 site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 rounded-2xl p-5 space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider site-accent-text">
              <Sparkles className="w-4 h-4" />
              Simulate In-Game /verify Code
            </div>
            <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
              Generate a real temporary verification code as if a player entered your Minecraft server, then test Discord login + auto-nickname rename on{' '}
              <code className="font-mono font-bold">/verify</code>.
            </p>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className={labelClass}>Minecraft IGN</label>
                <input
                  type="text"
                  required
                  value={simIgn}
                  onChange={(e) => setSimIgn(e.target.value)}
                  placeholder="KarthikMC"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Edition</label>
                <select
                  value={simEdition}
                  onChange={(e) => setSimEdition(e.target.value as 'java' | 'bedrock')}
                  className={inputClass}
                >
                  <option value="java">Java</option>
                  <option value="bedrock">Bedrock</option>
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={simulating}
              className="cursor-pointer w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)]"
            >
              {simulating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <KeyRound className="w-4 h-4" />
              )}
              Generate In-Game Code
            </button>

            {simulatedCode && (
              <div className="rounded-xl bg-white dark:bg-[#1B1317] border-2 site-ink-border p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">
                    {simulatedCode.minecraftName} ({simulatedCode.edition.toUpperCase()})
                  </span>
                  <code className="font-mono text-base font-extrabold site-accent-text tracking-widest">
                    {simulatedCode.code}
                  </code>
                </div>
                {simulatedGradient && (
                  <div className="rounded-lg bg-[#081A12] px-3 py-2 text-center">
                    <p
                      className="font-poster text-base font-extrabold uppercase leading-none"
                      style={{
                        backgroundImage: `linear-gradient(90deg, ${simulatedGradient.startColor}, ${simulatedGradient.endColor})`,
                        WebkitBackgroundClip: 'text',
                        color: 'transparent',
                      }}
                    >
                      {simulatedGradient.headline}
                    </p>
                    <p
                      className="font-mono text-[11px] font-bold mt-1"
                      style={{
                        backgroundImage: `linear-gradient(90deg, ${simulatedGradient.endColor}, ${simulatedGradient.startColor})`,
                        WebkitBackgroundClip: 'text',
                        color: 'transparent',
                      }}
                    >
                      {simulatedGradient.subtitle}
                    </p>
                  </div>
                )}
                <a
                  href={
                    simulatedDirectUrl ||
                    `/verify?code=${encodeURIComponent(simulatedCode.code)}`
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase site-accent-text hover:underline"
                >
                  Test on /verify?code={simulatedCode.code}
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </form>
        </div>

        {/* Registered & Unregistered Users Manager */}
        <div className="space-y-4 pt-2 border-t-2 border-zinc-900/10 dark:border-zinc-700">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-poster text-2xl font-extrabold uppercase inline-flex items-center gap-2">
              <Users className="w-5 h-5 site-accent-text" />
              Registered &amp; Unregistered Users
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={savingCloud || loadingSummary}
                onClick={() => void handleSaveVerifiedDataCloud()}
                className="cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius bg-emerald-600 hover:bg-emerald-700 border-2 site-ink-border text-xs font-extrabold uppercase text-white"
              >
                {savingCloud ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Save Verified Data
              </button>
              <button
                type="button"
                disabled={resyncingServer || loadingSummary}
                onClick={() => void handleResyncWithServer()}
                className="cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius bg-sky-600 hover:bg-sky-700 border-2 site-ink-border text-xs font-extrabold uppercase text-white"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${resyncingServer ? 'animate-spin' : ''}`} />
                Resync With Server
              </button>
              <button
                type="button"
                disabled={!summary || summary.profiles.length === 0}
                onClick={handleExportVerifiedJson}
                className="cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius bg-white dark:bg-[#241A1F] border-2 site-ink-border text-xs font-bold uppercase"
              >
                <Download className="w-3.5 h-3.5" />
                Export JSON
              </button>
              {summary && summary.profiles.length > 0 && (
                <button
                  type="button"
                  disabled={resyncingAll}
                  onClick={() => void handleResyncAllNicknames()}
                  className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${resyncingAll ? 'animate-spin' : ''}`} />
                  Re-Sync All Discord Names
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadSummary()}
                className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius bg-white dark:bg-[#241A1F] border-2 site-ink-border text-xs font-bold uppercase"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingSummary ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
              <Check className="w-3.5 h-3.5" />
              Auto-Save Enabled
            </span>
            {summary?.lastCloudSavedAt && (
              <span>
                Last Cloud Save:{' '}
                <strong className="text-zinc-900 dark:text-zinc-200">
                  {new Date(summary.lastCloudSavedAt).toLocaleString()}
                </strong>
              </span>
            )}
            {summary?.lastServerResyncAt && (
              <span>
                Last Server Resync:{' '}
                <strong className="text-zinc-900 dark:text-zinc-200">
                  {new Date(summary.lastServerResyncAt).toLocaleString()}
                </strong>
              </span>
            )}
            {typeof summary?.leaderboardSyncedCount === 'number' && (
              <span>
                Plugin Leaderboard Feed:{' '}
                <strong className="text-zinc-900 dark:text-zinc-200">
                  {summary.leaderboardSyncedCount} entries
                </strong>
                {summary.leaderboardSyncedAt
                  ? ` (${new Date(summary.leaderboardSyncedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })})`
                  : ' (awaiting first sync)'}
              </span>
            )}
          </div>

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => setUsersTab('registered')}
              className={`cursor-pointer text-left rounded-2xl border-2 px-4 py-3 transition-colors ${
                usersTab === 'registered'
                  ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40'
                  : 'site-ink-border site-surface-bg dark:bg-[#241A1F]'
              }`}
            >
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Registered Users
              </p>
              <p className="font-poster text-2xl sm:text-3xl font-extrabold leading-none mt-1 text-zinc-950 dark:text-white tabular-nums">
                {summary?.registeredCount ?? summary?.profiles.length ?? 0}
              </p>
            </button>
            <button
              type="button"
              onClick={() => setUsersTab('unregistered')}
              className={`cursor-pointer text-left rounded-2xl border-2 px-4 py-3 transition-colors ${
                usersTab === 'unregistered'
                  ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40'
                  : 'site-ink-border site-surface-bg dark:bg-[#241A1F]'
              }`}
            >
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                Unregistered Users
              </p>
              <p className="font-poster text-2xl sm:text-3xl font-extrabold leading-none mt-1 text-zinc-950 dark:text-white tabular-nums">
                {summary?.unregisteredCount ?? summary?.unregisteredUsers?.length ?? 0}
              </p>
            </button>
            <div className="rounded-2xl border-2 site-ink-border site-surface-bg dark:bg-[#241A1F] px-4 py-3">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-sky-700 dark:text-sky-400">
                Active Codes
              </p>
              <p className="font-poster text-2xl sm:text-3xl font-extrabold leading-none mt-1 text-zinc-950 dark:text-white tabular-nums">
                {summary?.pendingCodeCount ?? summary?.pendingCodes.length ?? 0}
              </p>
            </div>
          </div>

          {/* Tab Switcher */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'all', label: 'All Users' },
                { id: 'registered', label: `Registered (${summary?.profiles.length || 0})` },
                {
                  id: 'unregistered',
                  label: `Unregistered (${summary?.unregisteredUsers?.length || 0})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setUsersTab(tab.id)}
                className={`cursor-pointer px-3.5 py-1.5 site-btn-radius border-2 text-xs font-extrabold uppercase transition-colors ${
                  usersTab === tab.id
                    ? 'site-accent-bg site-ink-border text-white'
                    : 'bg-white dark:bg-[#241A1F] site-ink-border text-zinc-800 dark:text-zinc-200 hover:border-emerald-600'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Admin Manual Unverify Control */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleUnverifyIdentifier(unverifyIdentifier);
            }}
            className="site-surface-bg dark:bg-[#241A1F] border-2 border-rose-500/40 dark:border-rose-500/50 rounded-2xl p-4 sm:p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-extrabold uppercase text-rose-700 dark:text-rose-400">
                <UserX className="w-4 h-4" />
                Unverify User (Admin Action)
              </div>
              <span className="text-[11px] text-zinc-600 dark:text-zinc-400">
                Moves the player to Unregistered Users immediately and clears pending codes.
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                aria-label="Minecraft IGN, Discord ID, or username to unverify"
                value={unverifyIdentifier}
                onChange={(e) => setUnverifyIdentifier(e.target.value)}
                placeholder="Enter Minecraft IGN, Discord ID, or @username"
                className="flex-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3.5 py-2 text-sm font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
              <button
                type="submit"
                disabled={unverifyingId !== null || !unverifyIdentifier.trim()}
                className="cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5 px-4 py-2 site-btn-radius bg-rose-600 hover:bg-rose-700 border-2 site-ink-border text-xs font-extrabold uppercase text-white whitespace-nowrap"
              >
                {unverifyingId === '__manual__' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UserX className="w-3.5 h-3.5" />
                )}
                Unverify
              </button>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={unverifyRemoveRole}
                  onChange={(e) => setUnverifyRemoveRole(e.target.checked)}
                  className="h-4 w-4 accent-rose-600 rounded"
                />
                Remove Verified Discord Role
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={unverifyResetNickname}
                  onChange={(e) => setUnverifyResetNickname(e.target.checked)}
                  className="h-4 w-4 accent-rose-600 rounded"
                />
                Reset Discord Nickname
              </label>
            </div>
          </form>

          {summary && (summary.profiles.length > 0 || (summary.unregisteredUsers?.length || 0) > 0) && (
            <div className="relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Filter registered and unregistered players"
                value={profileSearchQuery}
                onChange={(e) => setProfileSearchQuery(e.target.value)}
                placeholder="Filter by Minecraft IGN, Discord @username, ID, code, or clan..."
                className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] pl-10 pr-3.5 py-2 text-sm font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          )}

          {loadingSummary ? (
            <div className="py-6 flex items-center gap-2 text-sm font-bold text-zinc-600">
              <Loader2 className="w-4 h-4 animate-spin site-accent-text" />
              Loading registered and unregistered player records...
            </div>
          ) : (() => {
            const needle = profileSearchQuery.trim().toLowerCase().replace(/^@/, '');
            const allProfiles = summary?.profiles || [];
            const allUnreg = summary?.unregisteredUsers || [];
            const filteredProfiles = needle
              ? allProfiles.filter((p) => {
                  const fields = [
                    p.minecraftName,
                    p.minecraftUuid,
                    p.discordUsername,
                    p.discordId,
                    p.discordGlobalName || '',
                    p.clan || '',
                    p.authMethod || '',
                  ];
                  return fields.some((val) => val.toLowerCase().includes(needle));
                })
              : allProfiles;

            const filteredUnreg = needle
              ? allUnreg.filter((u) => {
                  const fields = [
                    u.minecraftName,
                    u.minecraftUuid || '',
                    u.activeCode || '',
                    u.reason || '',
                  ];
                  return fields.some((val) => val.toLowerCase().includes(needle));
                })
              : allUnreg;

            const showRegistered = usersTab === 'all' || usersTab === 'registered';
            const showUnregistered = usersTab === 'all' || usersTab === 'unregistered';

            return (
              <div className="space-y-6">
                {showRegistered && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                      Registered / Verified Users ({filteredProfiles.length})
                    </h4>
                    {filteredProfiles.length === 0 ? (
                      <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border rounded-2xl p-6 text-center text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">
                        {needle
                          ? `No registered users match "${profileSearchQuery.trim()}".`
                          : `No verified Minecraft player profiles yet. Generate a test code above or run ${serverCommandHint} in-game!`}
                      </div>
                    ) : (
                      <div className="overflow-x-auto border-2 site-ink-border rounded-2xl">
                        <table className="w-full text-left text-xs">
                          <thead className="site-surface-bg dark:bg-[#241A1F] border-b-2 site-ink-border uppercase font-extrabold">
                            <tr>
                              <th className="px-4 py-3">Minecraft IGN</th>
                              <th className="px-4 py-3">Linked Account</th>
                              <th className="px-4 py-3">Method</th>
                              <th className="px-4 py-3">Bot Nickname Sync</th>
                              <th className="px-4 py-3">Clan / Mode</th>
                              <th className="px-4 py-3 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-900/10 dark:divide-zinc-700">
                            {filteredProfiles.map((profile) => {
                              const isGoogle = profile.authMethod === 'google' || profile.discordId.startsWith('google:');
                              const isLookup = profile.authMethod === 'discord_lookup';
                              return (
                                <tr key={profile.id} className="hover:bg-zinc-50 dark:hover:bg-[#241A1F]/60">
                                  <td className="px-4 py-3 font-mono font-extrabold text-zinc-950 dark:text-white">
                                    {profile.minecraftName}{' '}
                                    <span className="text-[10px] uppercase opacity-60">
                                      ({profile.edition})
                                    </span>
                                  </td>
                                  <td className="px-4 py-3">
                                    <span className="font-bold">
                                      {isGoogle ? profile.discordGlobalName : `@${profile.discordUsername}`}
                                    </span>{' '}
                                    <span className="font-mono opacity-65">
                                      ({isGoogle ? 'Google ID' : profile.discordId})
                                    </span>
                                  </td>
                                  <td className="px-4 py-3">
                                    <span className={`font-extrabold uppercase text-[10px] ${
                                      isGoogle
                                        ? 'text-sky-700 dark:text-sky-400'
                                        : isLookup
                                        ? 'text-indigo-700 dark:text-indigo-400'
                                        : 'text-emerald-700 dark:text-emerald-400'
                                    }`}>
                                      {isGoogle
                                        ? 'Google ID'
                                        : isLookup
                                        ? 'Discord ID (In Server)'
                                        : 'Discord OAuth'}
                                    </span>
                                  </td>
                                  <td className="px-4 py-3">
                                    {profile.discordSyncedNickname ? (
                                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                                        {profile.discordSyncedNickname}
                                      </span>
                                    ) : (
                                      <span
                                        title={profile.discordNicknameSyncNote || ''}
                                        className="font-mono opacity-75"
                                      >
                                        {profile.discordNicknameSyncStatus || (isGoogle ? 'skipped' : 'pending')}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-4 py-3">
                                    {profile.clan || '—'} · {profile.favoriteMode || 'Survival'}
                                  </td>
                                  <td className="px-4 py-3 text-right space-x-2.5 whitespace-nowrap">
                                    {!isGoogle && (
                                      <button
                                        type="button"
                                        disabled={resyncingId === profile.id}
                                        onClick={() => void handleResyncSingleNickname(profile)}
                                        className="cursor-pointer inline-flex items-center gap-1 font-bold text-sky-700 dark:text-sky-400 hover:underline"
                                      >
                                        <RefreshCw
                                          className={`w-3 h-3 ${resyncingId === profile.id ? 'animate-spin' : ''}`}
                                        />
                                        Sync Name
                                      </button>
                                    )}
                                    <a
                                      href={`/verify?player=${encodeURIComponent(profile.minecraftName)}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 font-bold site-accent-text hover:underline"
                                    >
                                      Profile <ExternalLink className="w-3 h-3" />
                                    </a>
                                    <button
                                      type="button"
                                      disabled={unverifyingId !== null}
                                      onClick={() => void handleDeleteProfile(profile)}
                                      aria-label={`Unverify ${profile.minecraftName}`}
                                      className="cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1 font-bold text-rose-600 hover:underline"
                                    >
                                      {unverifyingId === profile.id ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Trash2 className="w-3 h-3" />
                                      )}
                                      Unverify
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {showUnregistered && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                      Unregistered / Unverified Users ({filteredUnreg.length})
                    </h4>
                    {filteredUnreg.length === 0 ? (
                      <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border rounded-2xl p-6 text-center text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">
                        {needle
                          ? `No unregistered users match "${profileSearchQuery.trim()}".`
                          : 'No unregistered players right now. Players who join Minecraft without verifying, have pending /verify codes, or get unverified by an admin will appear here.'}
                      </div>
                    ) : (
                      <div className="overflow-x-auto border-2 border-amber-500/50 rounded-2xl">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-amber-50 dark:bg-amber-950/30 border-b-2 border-amber-500/40 uppercase font-extrabold">
                            <tr>
                              <th className="px-4 py-3">Minecraft IGN</th>
                              <th className="px-4 py-3">Status</th>
                              <th className="px-4 py-3">Active Code</th>
                              <th className="px-4 py-3">Last Seen</th>
                              <th className="px-4 py-3 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-900/10 dark:divide-zinc-700">
                            {filteredUnreg.map((entry) => {
                              const statusLabel =
                                entry.reason === 'pending_code'
                                  ? 'Pending Code'
                                  : entry.reason === 'admin_unverified'
                                  ? 'Unverified by Admin'
                                  : 'Not Registered';
                              const statusColor =
                                entry.reason === 'pending_code'
                                  ? 'text-sky-700 dark:text-sky-400'
                                  : entry.reason === 'admin_unverified'
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : 'text-amber-700 dark:text-amber-400';
                              const lastSeenText = (() => {
                                const d = new Date(entry.lastSeenAt);
                                if (Number.isNaN(d.getTime())) return '—';
                                return d.toLocaleString(undefined, {
                                  month: 'short',
                                  day: 'numeric',
                                  hour: 'numeric',
                                  minute: '2-digit',
                                });
                              })();
                              return (
                                <tr key={entry.id} className="hover:bg-zinc-50 dark:hover:bg-[#241A1F]/60">
                                  <td className="px-4 py-3 font-mono font-extrabold text-zinc-950 dark:text-white">
                                    {entry.minecraftName}{' '}
                                    <span className="text-[10px] uppercase opacity-60">
                                      ({entry.edition})
                                    </span>
                                  </td>
                                  <td className="px-4 py-3">
                                    <span className={`font-extrabold uppercase text-[10px] ${statusColor}`}>
                                      {statusLabel}
                                    </span>
                                  </td>
                                  <td className="px-4 py-3 font-mono">
                                    {entry.activeCode ? (
                                      <a
                                        href={`/verify?code=${encodeURIComponent(entry.activeCode)}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="font-bold text-sky-700 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                                      >
                                        {entry.activeCode} <ExternalLink className="w-3 h-3" />
                                      </a>
                                    ) : (
                                      <span className="opacity-55">No active code</span>
                                    )}
                                  </td>
                                  <td className="px-4 py-3 opacity-80">{lastSeenText}</td>
                                  <td className="px-4 py-3 text-right space-x-2.5 whitespace-nowrap">
                                    <button
                                      type="button"
                                      disabled={generatingCodeFor === entry.id}
                                      onClick={() => void handleGenerateCodeForUnregistered(entry)}
                                      className="cursor-pointer disabled:opacity-50 inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
                                    >
                                      {generatingCodeFor === entry.id ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <KeyRound className="w-3 h-3" />
                                      )}
                                      New Code
                                    </button>
                                    <button
                                      type="button"
                                      disabled={removingUnregId === entry.id}
                                      onClick={() => void handleRemoveUnregistered(entry)}
                                      aria-label={`Remove ${entry.minecraftName} from unregistered list`}
                                      className="cursor-pointer disabled:opacity-50 inline-flex items-center gap-1 font-bold text-rose-600 hover:underline"
                                    >
                                      {removingUnregId === entry.id ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Trash2 className="w-3 h-3" />
                                      )}
                                      Remove
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </section>
    </div>
  );
};
