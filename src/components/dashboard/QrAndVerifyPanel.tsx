import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AtSign,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  Palette,
  QrCode,
  RefreshCw,
  Save,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { auth } from '../../firebase';
import { saveRecruitmentConfig } from '../../services/firestoreService';
import type { PlayerProfile, RecruitmentConfig } from '../../types';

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
  };
  pendingCodes: PendingCodeRow[];
  profiles: PlayerProfile[];
}

interface DiscordGuildOption {
  id: string;
  name: string;
}

interface DiscordRoleOption {
  id: string;
  name: string;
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
  const [qrFgColor, setQrFgColor] = useState<string>('#052E16');
  const [qrBgColor, setQrBgColor] = useState<string>('#FFFFFF');
  const [qrSize, setQrSize] = useState<number>(512);
  const [qrEcLevel, setQrEcLevel] = useState<'L' | 'M' | 'Q' | 'H'>('M');
  const [qrMargin, setQrMargin] = useState<number>(2);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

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
  const [showPluginSecret, setShowPluginSecret] = useState(false);
  const [oauthClientId, setOauthClientId] = useState('');
  const [oauthClientSecret, setOauthClientSecret] = useState('');
  const [showOAuthSecret, setShowOAuthSecret] = useState(false);
  const [savingOAuth, setSavingOAuth] = useState(false);

  const [botGuilds, setBotGuilds] = useState<DiscordGuildOption[]>([]);
  const [botRoles, setBotRoles] = useState<DiscordRoleOption[]>([]);
  const [loadingGuilds, setLoadingGuilds] = useState(false);
  const [loadingRoles, setLoadingRoles] = useState(false);
  const [resyncingId, setResyncingId] = useState<string | null>(null);
  const [resyncingAll, setResyncingAll] = useState(false);

  const [simIgn, setSimIgn] = useState('KarthikMC');
  const [simEdition, setSimEdition] = useState<'java' | 'bedrock'>('java');
  const [simulating, setSimulating] = useState(false);
  const [simulatedCode, setSimulatedCode] = useState<PendingCodeRow | null>(null);
  const [simulatedGradient, setSimulatedGradient] = useState<TitleGradientPayload | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [snippetTab, setSnippetTab] = useState<
    'skript' | 'paper' | 'config_yml' | 'plugin_yml' | 'curl'
  >('skript');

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

  const downloadTextFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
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
      let downloadUrl = qrCanvas.toDataURL('image/png');
      if (caption) {
        const card = document.createElement('canvas');
        const pad = Math.round(qrSize * 0.08);
        const footerHeight = Math.round(qrSize * 0.14);
        card.width = qrSize + pad * 2;
        card.height = qrSize + pad * 2 + footerHeight;
        const ctx = card.getContext('2d');
        if (ctx) {
          ctx.fillStyle = qrBgColor || '#FFFFFF';
          ctx.fillRect(0, 0, card.width, card.height);
          ctx.drawImage(qrCanvas, pad, pad);
          ctx.fillStyle = qrFgColor || '#052E16';
          ctx.font = `800 ${Math.max(16, Math.round(qrSize * 0.055))}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(caption.toUpperCase(), card.width / 2, qrSize + pad + footerHeight / 2);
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
      const svgString = await QRCode.toString(text, {
        type: 'svg',
        width: qrSize,
        margin: qrMargin,
        errorCorrectionLevel: qrEcLevel,
        color: {
          dark: qrFgColor || '#052E16',
          light: qrBgColor || '#FFFFFF',
        },
      });
      const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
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
      if (data.discordClientId) {
        setOauthClientId(data.discordClientId);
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

  const handleSaveVerificationSettings = async (rotateSecret = false) => {
    const user = auth.currentUser;
    if (!user) return;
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
          rotateSecret,
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Could not save verification settings.');
      }
      setActionNotice(
        rotateSecret
          ? 'Minecraft Server Plugin API secret rotated. Update your server script/config.'
          : 'Verification, Discord Prefix, and Title Gradient settings saved.'
      );
      await loadSummary();
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Failed to save verification config.');
    } finally {
      setSavingSettings(false);
    }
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
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.pendingCode) {
        throw new Error(data.error || 'Could not generate test verification code.');
      }
      setSimulatedCode(data.pendingCode);
      setSimulatedGradient(data.titleGradient || null);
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

  const handleDeleteProfile = async (profile: PlayerProfile) => {
    const user = auth.currentUser;
    if (!user) return;
    setSummaryError(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch(
        `/api/admin/verification/profiles/${encodeURIComponent(profile.id)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!resp.ok) throw new Error('Could not unlink player profile.');
      setActionNotice(`Unlinked ${profile.minecraftName} (@${profile.discordUsername}).`);
      await loadSummary();
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Failed to remove profile.');
    }
  };

  const cardClass =
    'bg-white dark:bg-[#1B1317] border-[3px] site-ink-border dark:border-zinc-600 site-card-radius p-6 sm:p-8 shadow-[0_8px_0_var(--ink-color)] space-y-6';
  const inputClass =
    'w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2.5 text-sm font-medium text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600';
  const labelClass =
    'block text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200 mb-1.5';

  const secretPreview = summary?.pluginSecret
    ? showPluginSecret
      ? summary.pluginSecret
      : `${summary.pluginSecret.slice(0, 8)}••••••••••••••••${summary.pluginSecret.slice(-4)}`
    : 'Loading...';

  const pluginSecretForSnippet = summary?.pluginSecret || 'YOUR_MINECRAFT_PLUGIN_SECRET';
  const sampleNicknamePreview = `${discordNicknamePrefix}${simIgn.trim() || 'KarthikMC'}`.slice(0, 32);
  const previewSubtitleText = (titleSubtitleTemplate || 'Code: {CODE} • {URL}')
    .replace(/\{CODE\}/gi, simulatedCode?.code || 'K7M9P2')
    .replace(/\{URL\}/gi, (origin || 'https://tamilulagam.in').replace(/^https?:\/\//i, '') + '/verify');

  const effectiveSiteUrl = useMemo(() => {
    const fromSummary = (summary?.verifyUrl || '').trim().replace(/\/verify\/?$/i, '');
    return fromSummary || origin || 'https://tamilulagam.in';
  }, [summary?.verifyUrl, origin]);

  const snippetFileMeta = useMemo(() => {
    switch (snippetTab) {
      case 'skript':
        return { filename: 'tamilulagam-verify.sk', buttonLabel: '.sk File' };
      case 'paper':
        return { filename: 'TamilUlagamVerify.java', buttonLabel: '.java File' };
      case 'config_yml':
        return { filename: 'config.yml', buttonLabel: 'config.yml' };
      case 'plugin_yml':
        return { filename: 'plugin.yml', buttonLabel: 'plugin.yml' };
      default:
        return null;
    }
  }, [snippetTab]);

  const integrationSnippet = useMemo(() => {
    const cleanCmd =
      (serverCommandHint || '/verify').replace(/^\//, '').split(/\s+/)[0]?.replace(/[^a-zA-Z0-9_-]/g, '') ||
      'verify';
    const siteUrl = effectiveSiteUrl;
    const aliasesList = ['tuverify', 'linkdiscord'].filter(
      (a) => a.toLowerCase() !== cleanCmd.toLowerCase()
    );

    if (snippetTab === 'skript') {
      const cmdAliasesLine = aliasesList.length > 0 ? `\n  aliases: ${aliasesList.map((a) => `/${a}`).join(', ')}` : '';
      return `# ================================================================
# Tamil Ulagam SMP — Verification Skript v2.0 (Paper / Purpur)
# Requirements: Skript 2.7+ with reqn AND SkJson (or SkBee)
# Features:
#   - Syncs live join-title, expiry & URL config from Website Admin Panel
#   - Auto-detects Java & Bedrock/Geyser (.) editions cleanly
#   - Renders true RGB gradient Title + Subtitle without console spam
#   - Safe JSON escaping, HTTP error checks, & clickable verification link
#   - Commands: /${cleanCmd}, /${cleanCmd} check, /${cleanCmd} relink, /${cleanCmd} sync
# ================================================================

options:
  api_base: ${siteUrl}
  api_secret: ${pluginSecretForSnippet}
  auto_title_on_join: ${showTitleOnJoin ? 'true' : 'false'}
  respect_remote_config: true
  bedrock_prefix: .
  # "skript" uses Skript native hex (<#RRGGBB>); change to "vanilla" for /minecraft:title JSON
  title_method: skript
  perm_admin: tamilulagam.verify.admin

function tuEscapeJson(t: text) :: text:
  replace all "\\" in {_t} with "\\\\"
  replace all """" in {_t} with "\\"""
  return {_t}

function tuSyncRemoteConfig():
  send a "GET" request to "{@api_base}/api/minecraft/config" with headers "Authorization: Bearer {@api_secret}"
  set {_res} to last http response
  set {_code} to status code of {_res}
  if {_code} is not 200:
    send "&c[TamilUlagamVerify] Config sync failed (HTTP %{_code}%). Check api_base & api_secret." to console
    stop
  map json {_res}'s body to {_cfg::*}
  if {_cfg::ok} is true:
    set {tu::cfg::showTitleOnJoin} to {_cfg::showTitleOnJoin}
    set {tu::cfg::codeTtlMinutes} to {_cfg::codeTtlMinutes}
    set {tu::cfg::verifyUrl} to {_cfg::verifyUrl}

function tuShouldShowJoinTitle() :: boolean:
  if {@respect_remote_config} is true:
    if {tu::cfg::showTitleOnJoin} is set:
      return {tu::cfg::showTitleOnJoin}
  return {@auto_title_on_join}

function tuAnnounceVerified(p: player, discordUser: text, syncedNick: text):
  delete {tu::unverified::%uuid of {_p}%}
  set {_displayNick} to {_syncedNick}
  if {_displayNick} is not set:
    set {_displayNick} to "@%{_discordUser}%"
  if {_displayNick} is "<none>":
    set {_displayNick} to "@%{_discordUser}%"
  send title "&a&lVERIFIED!" with subtitle "&fLinked to Discord &b@%{_discordUser}%" to {_p} for 4 seconds with fadein 10 ticks and fadeout 15 ticks
  play sound "entity.player.levelup" with volume 1 and pitch 1.1 to {_p}
  send "" to {_p}
  send "&a&l[VERIFY] &fAccount verified with Discord &b@%{_discordUser}%&f!" to {_p}
  if {_syncedNick} is set:
    if {_syncedNick} is not "<none>":
      send "&7Discord server nickname synced to: &e%{_syncedNick}%" to {_p}
  send "" to {_p}

function tuSendVerifyCode(p: player, forceNew: boolean, notifyAlready: boolean):
  set {_edition} to "java"
  if "%name of {_p}%" starts with "{@bedrock_prefix}":
    set {_edition} to "bedrock"
  set {_safeName} to tuEscapeJson("%name of {_p}%")
  set {_safeUuid} to tuEscapeJson("%uuid of {_p}%")
  set {_body} to "{""minecraftName"":""%{_safeName}%"",""minecraftUuid"":""%{_safeUuid}%"",""edition"":""%{_edition}%"",""forceNew"":%{_forceNew}%}"
  send a "POST" request to "{@api_base}/api/minecraft/code" with headers "Content-Type: application/json" and "Authorization: Bearer {@api_secret}" and body {_body}
  set {_res} to last http response
  set {_httpCode} to status code of {_res}
  if {_httpCode} is 401:
    send "&c[TamilUlagamVerify] Invalid api_secret (HTTP 401). Update config from Admin -> QR & Verify." to console
    if {_notifyAlready} is true:
      send "&c[VERIFY] Verification service secret mismatch. Please contact staff." to {_p}
    stop
  if {_httpCode} is not 200:
    if {_notifyAlready} is true:
      send "&c[VERIFY] Could not reach verification portal (HTTP %{_httpCode}%). Try again shortly." to {_p}
    stop
  map json {_res}'s body to {_data::*}
  if {_data::ok} is not true:
    if {_notifyAlready} is true:
      send "&c[VERIFY] Verification error: %{_data::error}%" to {_p}
    stop
  if {_data::alreadyVerified} is true:
    delete {tu::unverified::%uuid of {_p}%}
    if {_notifyAlready} is true:
      set {_dUser} to {_data::profile::discordUsername}
      set {_dNick} to {_data::profile::discordSyncedNickname}
      send "" to {_p}
      send "&a&l[VERIFY] &fYour account is already linked to Discord &b@%{_dUser}%&f." to {_p}
      if {_dNick} is set:
        if {_dNick} is not "<none>":
          send "&7Discord Nickname: &e%{_dNick}%" to {_p}
      send "&7Want to link a different Discord account? Run &e/${cleanCmd} relink" to {_p}
      send "" to {_p}
    stop
  set {_code} to {_data::code}
  set {_url} to {_data::directVerifyUrl}
  if {_url} is not set:
    set {_url} to "{@api_base}/verify"
  set {_ttl} to {_data::codeTtlMinutes}
  if {_ttl} is not set:
    set {_ttl} to 10
  if {_code} is set:
    set {tu::unverified::%uuid of {_p}%} to true
    if "{@title_method}" is "vanilla":
      set {_rawTitle} to {_data::titleGradient::rawJsonTitle}
      set {_rawSub} to {_data::titleGradient::rawJsonSubtitle}
      execute console command "minecraft:title %name of {_p}% times 10 160 20"
      execute console command "minecraft:title %name of {_p}% subtitle %{_rawSub}%"
      execute console command "minecraft:title %name of {_p}% title %{_rawTitle}%"
    else:
      set {_skTitle} to {_data::titleGradient::skriptTitle}
      set {_skSub} to {_data::titleGradient::skriptSubtitle}
      send title (colored {_skTitle}) with subtitle (colored {_skSub}) to {_p} for 8 seconds with fadein 10 ticks and fadeout 20 ticks
    play sound "block.note_block.chime" with volume 1 and pitch 1.2 to {_p}
    send "" to {_p}
    send "&a&l[VERIFY] &fYour one-time code is &e&l%{_code}% &7(expires in %{_ttl}% min)." to {_p}
    send formatted "<tooltip:&aClick to open verification page><url:%{_url}%>&b&nClick here to verify with Discord &7(%{_url}%)<reset>" to {_p}
    send "&7Run &f/${cleanCmd} check &7after completing Discord login on the site." to {_p}
    send "" to {_p}

on load:
  tuSyncRemoteConfig()

on join:
  delete {tu::unverified::%uuid of player%}
  wait 1 second
  if player is online:
    if tuShouldShowJoinTitle() is true:
      tuSendVerifyCode(player, false, false)

on quit:
  delete {tu::unverified::%uuid of player%}

every 20 seconds:
  loop all players:
    if {tu::unverified::%uuid of loop-player%} is true:
      send a "GET" request to "{@api_base}/api/minecraft/status?player=%name of loop-player%&uuid=%uuid of loop-player%" with headers "Authorization: Bearer {@api_secret}"
      set {_res} to last http response
      if status code of {_res} is 200:
        map json {_res}'s body to {_st::*}
        if {_st::verified} is true:
          tuAnnounceVerified(loop-player, "%{_st::profile::discordUsername}%", "%{_st::profile::discordSyncedNickname}%")

command /${cleanCmd} [<text>]:${cmdAliasesLine}
  trigger:
    if arg-1 is "help" or "?":
      send "&a&l[VERIFY] &fCommands:" to player
      send " &e/${cleanCmd} &7- View status or get your verification code" to player
      send " &e/${cleanCmd} check &7- Check Discord verification status now" to player
      send " &e/${cleanCmd} relink &7- Generate a fresh code to re-link Discord" to player
      if player has permission "{@perm_admin}":
        send " &e/${cleanCmd} sync &7- Sync live config from Website Admin Panel" to player
      stop
    if arg-1 is "sync" or "reload":
      if player does not have permission "{@perm_admin}":
        send "&cYou do not have permission to sync verification config." to player
        stop
      tuSyncRemoteConfig()
      send "&a[VERIFY] Synced remote verification settings from {@api_base}." to player
      stop
    if arg-1 is "check" or "status":
      send a "GET" request to "{@api_base}/api/minecraft/status?player=%name of player%&uuid=%uuid of player%" with headers "Authorization: Bearer {@api_secret}"
      set {_res} to last http response
      if status code of {_res} is not 200:
        send "&c[VERIFY] Unable to check verification status right now (HTTP %status code of {_res}%)." to player
        stop
      map json {_res}'s body to {_st::*}
      if {_st::verified} is true:
        tuAnnounceVerified(player, "%{_st::profile::discordUsername}%", "%{_st::profile::discordSyncedNickname}%")
      else:
        send "&cNot verified yet! Open &b{@api_base}/verify &cor run &e/${cleanCmd} new&c." to player
      stop
    if arg-1 is "new" or "relink":
      tuSendVerifyCode(player, true, true)
      stop
    tuSendVerifyCode(player, false, true)`;
    }

    if (snippetTab === 'paper') {
      return `// TamilUlagamVerify.java — Paper / Purpur 1.20.4–1.21.x (Config + Adventure MiniMessage)
package in.tamilulagam.verify;

import com.google.gson.*;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.event.ClickEvent;
import net.kyori.adventure.text.event.HoverEvent;
import net.kyori.adventure.text.minimessage.MiniMessage;
import net.kyori.adventure.title.Title;
import org.bukkit.Sound;
import org.bukkit.command.*;
import org.bukkit.entity.Player;
import org.bukkit.event.*;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.scheduler.BukkitTask;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

public final class TamilUlagamVerify extends JavaPlugin implements Listener, TabExecutor {
  private final HttpClient http = HttpClient.newBuilder()
      .connectTimeout(Duration.ofSeconds(8))
      .build();
  private final MiniMessage mm = MiniMessage.miniMessage();
  private final Set<UUID> pendingPlayers = ConcurrentHashMap.newKeySet();

  private String apiBase;
  private String apiSecret;
  private String commandName;
  private String bedrockPrefix;
  private boolean autoTitleOnJoin;
  private boolean respectRemoteConfig;
  private int pollIntervalSeconds;
  private int requestTimeoutSeconds;

  private volatile Boolean remoteShowTitleOnJoin = null;
  private BukkitTask pollTask;

  @Override
  public void onEnable() {
    saveDefaultConfig();
    loadLocalConfig();

    getServer().getPluginManager().registerEvents(this, this);
    PluginCommand cmd = getCommand(commandName);
    if (cmd != null) {
      cmd.setExecutor(this);
      cmd.setTabCompleter(this);
    } else {
      getLogger().warning("Command '/" + commandName + "' is missing from plugin.yml!");
    }

    syncRemoteConfigAsync(null);
    startPollingTask();
    getLogger().info("TamilUlagamVerify enabled -> " + apiBase);
  }

  @Override
  public void onDisable() {
    if (pollTask != null) pollTask.cancel();
    pendingPlayers.clear();
  }

  private void loadLocalConfig() {
    reloadConfig();
    apiBase = getConfig().getString("api-base", "${siteUrl}").replaceAll("/+$", "");
    apiSecret = getConfig().getString("api-secret", "${pluginSecretForSnippet}").trim();
    commandName = getConfig().getString("command-name", "${cleanCmd}").replaceFirst("^/", "").trim();
    bedrockPrefix = getConfig().getString("bedrock-prefix", ".");
    autoTitleOnJoin = getConfig().getBoolean("auto-title-on-join", ${showTitleOnJoin ? 'true' : 'false'});
    respectRemoteConfig = getConfig().getBoolean("respect-remote-config", true);
    pollIntervalSeconds = Math.max(0, getConfig().getInt("poll-interval-seconds", 20));
    requestTimeoutSeconds = Math.max(3, getConfig().getInt("request-timeout-seconds", 8));
  }

  private void startPollingTask() {
    if (pollTask != null) {
      pollTask.cancel();
      pollTask = null;
    }
    if (pollIntervalSeconds <= 0) return;
    long ticks = pollIntervalSeconds * 20L;
    pollTask = getServer().getScheduler().runTaskTimerAsynchronously(this, () -> {
      for (UUID uuid : Set.copyOf(pendingPlayers)) {
        Player p = getServer().getPlayer(uuid);
        if (p == null || !p.isOnline()) {
          pendingPlayers.remove(uuid);
          continue;
        }
        checkPlayerStatus(p, false);
      }
    }, ticks, ticks);
  }

  private void syncRemoteConfigAsync(CommandSender notifyTarget) {
    getServer().getScheduler().runTaskAsynchronously(this, () -> {
      try {
        HttpRequest req = HttpRequest.newBuilder(URI.create(apiBase + "/api/minecraft/config"))
            .timeout(Duration.ofSeconds(requestTimeoutSeconds))
            .header("Authorization", "Bearer " + apiSecret)
            .GET().build();
        HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
        if (resp.statusCode() != 200) {
          getLogger().warning("Remote config sync returned HTTP " + resp.statusCode() + ". Check api-secret.");
          if (notifyTarget != null) {
            getServer().getScheduler().runTask(this, () ->
                notifyTarget.sendMessage(mm.deserialize("<red>[VERIFY] Config sync failed (HTTP " + resp.statusCode() + ").")));
          }
          return;
        }
        JsonObject obj = JsonParser.parseString(resp.body()).getAsJsonObject();
        if (obj.has("ok") && obj.get("ok").getAsBoolean() && obj.has("showTitleOnJoin")) {
          remoteShowTitleOnJoin = obj.get("showTitleOnJoin").getAsBoolean();
        }
        if (notifyTarget != null) {
          getServer().getScheduler().runTask(this, () ->
              notifyTarget.sendMessage(mm.deserialize("<green>[VERIFY] Reloaded config.yml & synced live settings from portal.")));
        }
      } catch (Exception ex) {
        getLogger().warning("Remote config sync error: " + ex.getMessage());
      }
    });
  }

  @EventHandler
  public void onJoin(PlayerJoinEvent e) {
    Player p = e.getPlayer();
    pendingPlayers.remove(p.getUniqueId());
    boolean showOnJoin = (respectRemoteConfig && remoteShowTitleOnJoin != null)
        ? remoteShowTitleOnJoin
        : autoTitleOnJoin;
    if (!showOnJoin) return;
    getServer().getScheduler().runTaskLaterAsynchronously(this, () -> {
      if (p.isOnline()) requestCode(p, false, false);
    }, 20L);
  }

  @EventHandler
  public void onQuit(PlayerQuitEvent e) {
    pendingPlayers.remove(e.getPlayer().getUniqueId());
  }

  @Override
  public boolean onCommand(CommandSender sender, Command cmd, String label, String[] args) {
    String sub = args.length > 0 ? args[0].toLowerCase(Locale.ROOT) : "";
    if (sub.equals("reload") || sub.equals("sync")) {
      if (!sender.hasPermission("tamilulagam.verify.admin")) {
        sender.sendMessage(mm.deserialize("<red>You do not have permission to reload verification config."));
        return true;
      }
      loadLocalConfig();
      startPollingTask();
      syncRemoteConfigAsync(sender);
      return true;
    }

    if (!(sender instanceof Player p)) {
      sender.sendMessage("This command can only be run in-game. Use /" + commandName + " reload from console.");
      return true;
    }

    if (sub.equals("help") || sub.equals("?")) {
      p.sendMessage(mm.deserialize("<green><bold>[VERIFY]</bold> <white>Usage: <yellow>/" + commandName + " <gray>[check|relink|help]"));
      return true;
    }

    if (sub.equals("check") || sub.equals("status")) {
      getServer().getScheduler().runTaskAsynchronously(this, () -> checkPlayerStatus(p, true));
      return true;
    }

    boolean forceNew = sub.equals("new") || sub.equals("relink");
    getServer().getScheduler().runTaskAsynchronously(this, () -> requestCode(p, forceNew, true));
    return true;
  }

  @Override
  public List<String> onTabComplete(CommandSender sender, Command cmd, String alias, String[] args) {
    if (args.length != 1) return List.of();
    List<String> opts = new ArrayList<>(List.of("check", "relink", "help"));
    if (sender.hasPermission("tamilulagam.verify.admin")) opts.add("reload");
    String prefix = args[0].toLowerCase(Locale.ROOT);
    return opts.stream().filter(o -> o.startsWith(prefix)).toList();
  }

  private void requestCode(Player p, boolean forceNew, boolean notifyAlready) {
    try {
      String edition = (!bedrockPrefix.isEmpty() && p.getName().startsWith(bedrockPrefix)) ? "bedrock" : "java";
      JsonObject body = new JsonObject();
      body.addProperty("minecraftName", p.getName());
      body.addProperty("minecraftUuid", p.getUniqueId().toString());
      body.addProperty("edition", edition);
      body.addProperty("forceNew", forceNew);

      HttpRequest req = HttpRequest.newBuilder(URI.create(apiBase + "/api/minecraft/code"))
          .timeout(Duration.ofSeconds(requestTimeoutSeconds))
          .header("Content-Type", "application/json")
          .header("Authorization", "Bearer " + apiSecret)
          .POST(HttpRequest.BodyPublishers.ofString(body.toString()))
          .build();

      HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
      if (resp.statusCode() != 200) {
        if (resp.statusCode() == 401) {
          getLogger().warning("API returned 401 Unauthorized. Check api-secret in config.yml!");
        }
        if (notifyAlready) {
          getServer().getScheduler().runTask(this, () -> p.sendMessage(
              mm.deserialize("<red>[VERIFY] Verification portal returned HTTP " + resp.statusCode() + ".")));
        }
        return;
      }

      JsonObject obj = JsonParser.parseString(resp.body()).getAsJsonObject();
      if (!obj.has("ok") || !obj.get("ok").getAsBoolean()) return;

      if (obj.has("alreadyVerified") && obj.get("alreadyVerified").getAsBoolean()) {
        pendingPlayers.remove(p.getUniqueId());
        if (notifyAlready) {
          JsonObject profile = obj.has("profile") && obj.get("profile").isJsonObject()
              ? obj.getAsJsonObject("profile") : null;
          String dUser = profile != null && profile.has("discordUsername")
              ? profile.get("discordUsername").getAsString() : "Discord";
          String dNick = profile != null && profile.has("discordSyncedNickname") && !profile.get("discordSyncedNickname").isJsonNull()
              ? profile.get("discordSyncedNickname").getAsString() : "";
          getServer().getScheduler().runTask(this, () -> {
            if (!p.isOnline()) return;
            p.sendMessage(mm.deserialize("<green><bold>[VERIFY]</bold> <white>Already linked with Discord <aqua>@" + mm.escapeTags(dUser) + "</aqua>."));
            if (!dNick.isEmpty()) {
              p.sendMessage(mm.deserialize("<gray>Discord Nickname: <yellow>" + mm.escapeTags(dNick)));
            }
            p.sendMessage(mm.deserialize("<gray>Run <yellow>/" + commandName + " relink</yellow> to link another Discord account."));
          });
        }
        return;
      }

      JsonObject grad = obj.getAsJsonObject("titleGradient");
      Component title = mm.deserialize(grad.get("miniMessageTitle").getAsString());
      Component subtitle = mm.deserialize(grad.get("miniMessageSubtitle").getAsString());
      String directUrl = obj.get("directVerifyUrl").getAsString();
      String code = obj.get("code").getAsString();
      int ttlMin = obj.has("codeTtlMinutes") ? obj.get("codeTtlMinutes").getAsInt() : 10;

      pendingPlayers.add(p.getUniqueId());
      getServer().getScheduler().runTask(this, () -> {
        if (!p.isOnline()) return;
        p.showTitle(Title.title(title, subtitle,
            Title.Times.times(Duration.ofMillis(400), Duration.ofSeconds(8), Duration.ofSeconds(1))));
        p.playSound(p.getLocation(), Sound.BLOCK_NOTE_BLOCK_CHIME, 1f, 1.2f);
        Component linkBtn = mm.deserialize("<aqua><underlined>[Click Here to Verify with Discord]</underlined></aqua>")
            .clickEvent(ClickEvent.openUrl(directUrl))
            .hoverEvent(HoverEvent.showText(mm.deserialize("<green>Open " + mm.escapeTags(directUrl))));
        p.sendMessage(mm.deserialize("<green><bold>[VERIFY]</bold> <white>Code: <yellow><bold>" + mm.escapeTags(code) + "</bold> <gray>(" + ttlMin + " min) ")
            .append(linkBtn));
        p.sendMessage(mm.deserialize("<gray>Run <white>/" + commandName + " check</white> after logging in on the website."));
      });
    } catch (Exception ex) {
      getLogger().warning("Code request failed for " + p.getName() + ": " + ex.getMessage());
    }
  }

  private void checkPlayerStatus(Player p, boolean notifyIfPending) {
    try {
      String qPlayer = URLEncoder.encode(p.getName(), StandardCharsets.UTF_8);
      String qUuid = URLEncoder.encode(p.getUniqueId().toString(), StandardCharsets.UTF_8);
      HttpRequest req = HttpRequest.newBuilder(
              URI.create(apiBase + "/api/minecraft/status?player=" + qPlayer + "&uuid=" + qUuid))
          .timeout(Duration.ofSeconds(requestTimeoutSeconds))
          .header("Authorization", "Bearer " + apiSecret)
          .GET().build();
      HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
      if (resp.statusCode() != 200) return;

      JsonObject obj = JsonParser.parseString(resp.body()).getAsJsonObject();
      if (obj.has("verified") && obj.get("verified").getAsBoolean()) {
        pendingPlayers.remove(p.getUniqueId());
        JsonObject profile = obj.getAsJsonObject("profile");
        String dUser = profile != null && profile.has("discordUsername")
            ? profile.get("discordUsername").getAsString() : "Discord";
        String dNick = profile != null && profile.has("discordSyncedNickname") && !profile.get("discordSyncedNickname").isJsonNull()
            ? profile.get("discordSyncedNickname").getAsString() : "";

        getServer().getScheduler().runTask(this, () -> {
          if (!p.isOnline()) return;
          p.showTitle(Title.title(
              mm.deserialize("<green><bold>VERIFIED!</bold></green>"),
              mm.deserialize("<white>Linked to Discord <aqua>@" + mm.escapeTags(dUser) + "</aqua>"),
              Title.Times.times(Duration.ofMillis(300), Duration.ofSeconds(4), Duration.ofMillis(700))));
          p.playSound(p.getLocation(), Sound.ENTITY_PLAYER_LEVELUP, 1f, 1.1f);
          p.sendMessage(mm.deserialize("<green><bold>[VERIFY]</bold> <white>Verified! Linked with Discord <aqua>@" + mm.escapeTags(dUser) + "</aqua>."));
          if (!dNick.isEmpty()) {
            p.sendMessage(mm.deserialize("<gray>Discord nickname synced to: <yellow>" + mm.escapeTags(dNick)));
          }
        });
      } else if (notifyIfPending) {
        getServer().getScheduler().runTask(this, () -> {
          if (!p.isOnline()) return;
          p.sendMessage(mm.deserialize("<red>Not verified yet! Open <aqua>" + mm.escapeTags(apiBase) + "/verify</aqua> or run <yellow>/" + commandName + " relink</yellow>."));
        });
      }
    } catch (Exception ex) {
      getLogger().warning("Status check failed for " + p.getName() + ": " + ex.getMessage());
    }
  }
}`;
    }

    if (snippetTab === 'config_yml') {
      return `# ================================================================
# Tamil Ulagam SMP — Paper Plugin Configuration (config.yml)
# Save to: plugins/TamilUlagamVerify/config.yml
# Synced with Website Admin Panel -> QR & Verify settings
# ================================================================

api-base: "${siteUrl}"
api-secret: "${pluginSecretForSnippet}"

# In-game command name (must match commands.<name> in plugin.yml)
command-name: "${cleanCmd}"

# Show RGB gradient verification title automatically when unverified players join
auto-title-on-join: ${showTitleOnJoin ? 'true' : 'false'}

# Pull live showTitleOnJoin & expiry updates from /api/minecraft/config
respect-remote-config: true

# How often (seconds) to poll online unverified players for completion (0 = off)
poll-interval-seconds: 20

# Username prefix used by Geyser/Floodgate for Bedrock accounts
bedrock-prefix: "."

# HTTP client timeout in seconds
request-timeout-seconds: 8`;
    }

    if (snippetTab === 'plugin_yml') {
      const aliasesYaml = aliasesList.length > 0 ? `\n    aliases: [${aliasesList.join(', ')}]` : '';
      return `# ================================================================
# Tamil Ulagam SMP — Paper Plugin Manifest (plugin.yml)
# Place inside: src/main/resources/plugin.yml
# ================================================================

name: TamilUlagamVerify
version: 2.0.0
main: in.tamilulagam.verify.TamilUlagamVerify
api-version: '1.21'
author: TamilUlagam
description: Links Minecraft Java & Bedrock accounts with Discord via Tamil Ulagam SMP portal.
website: ${siteUrl}/verify

commands:
  ${cleanCmd}:
    description: Verify your Minecraft account with Discord or check verification status.
    usage: /${cleanCmd} [check|relink|reload|help]${aliasesYaml}
    permission: tamilulagam.verify.use

permissions:
  tamilulagam.verify.use:
    description: Allows players to use /${cleanCmd}
    default: true
  tamilulagam.verify.admin:
    description: Allows reloading config.yml and syncing remote portal settings
    default: op`;
    }

    return `# 1. Fetch live server verification config (title settings, TTL, prefix, colors)
curl -H "Authorization: Bearer ${pluginSecretForSnippet}" \\
  "${siteUrl}/api/minecraft/config"

# 2. Issue in-game verification code + Title Gradient JSON on player join
curl -X POST "${siteUrl}/api/minecraft/code" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${pluginSecretForSnippet}" \\
  -d '{"minecraftName":"KarthikMC","minecraftUuid":"0000-uuid","edition":"java"}'

# 3. Check player link status & Discord synced nickname
curl -H "Authorization: Bearer ${pluginSecretForSnippet}" \\
  "${siteUrl}/api/minecraft/status?player=KarthikMC"

# 4. List all verified profiles synced with Discord
curl -H "Authorization: Bearer ${pluginSecretForSnippet}" \\
  "${siteUrl}/api/minecraft/profiles"`;
  }, [snippetTab, effectiveSiteUrl, pluginSecretForSnippet, serverCommandHint, showTitleOnJoin]);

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
                onClick={() => void handleSaveVerificationSettings(false)}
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
                <label className={labelClass}>Discord Client ID</label>
                <input
                  type="text"
                  value={oauthClientId}
                  onChange={(e) => setOauthClientId(e.target.value)}
                  placeholder="1234567890123456789"
                  autoComplete="off"
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className={labelClass}>
                  Discord Client Secret
                  {summary?.discordClientSecretConfigured && (
                    <span className="ml-1.5 text-[10px] text-emerald-700 dark:text-emerald-400 lowercase">
                      (saved)
                    </span>
                  )}
                </label>
                <div className="relative">
                  <input
                    type={showOAuthSecret ? 'text' : 'password'}
                    value={oauthClientSecret}
                    onChange={(e) => setOauthClientSecret(e.target.value)}
                    placeholder={
                      summary?.discordClientSecretConfigured
                        ? 'Leave blank to keep saved secret'
                        : 'Paste OAuth2 client secret'
                    }
                    autoComplete="off"
                    className={`${inputClass} font-mono pr-9`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowOAuthSecret((s) => !s)}
                    aria-label={showOAuthSecret ? 'Hide client secret' : 'Show client secret'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                  >
                    {showOAuthSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingOAuth}
                className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-[11px] font-extrabold uppercase text-white"
              >
                {savingOAuth ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Save OAuth Settings
              </button>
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
                className="cursor-pointer inline-flex items-center gap-1 text-xs font-extrabold site-accent-text shrink-0"
              >
                {copiedKey === 'mc_secret' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'mc_secret' ? 'Copied' : 'Copy'}
              </button>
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

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={verifiedWebhookEnabled}
                  onChange={(e) => setVerifiedWebhookEnabled(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                Post verified players to Discord Webhook
              </label>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => void handleSaveVerificationSettings(true)}
                  className="cursor-pointer inline-flex items-center gap-1 px-3 py-1.5 site-btn-radius bg-white dark:bg-[#1B1317] border-2 site-ink-border text-[11px] font-extrabold uppercase"
                >
                  <RefreshCw className="w-3 h-3" />
                  Rotate Key
                </button>
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => void handleSaveVerificationSettings(false)}
                  className="cursor-pointer inline-flex items-center gap-1 px-3.5 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-[11px] font-extrabold uppercase text-white"
                >
                  Save Settings
                </button>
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
                Advanced Verification Script Studio
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['skript', 'Skript (.sk)'],
                    ['paper', 'Paper Plugin (.java)'],
                    ['config_yml', 'config.yml'],
                    ['plugin_yml', 'plugin.yml'],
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

              {snippetFileMeta && (
                <button
                  type="button"
                  onClick={() => downloadTextFile(snippetFileMeta.filename, integrationSnippet)}
                  className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius bg-white dark:bg-[#1B1317] border-2 site-ink-border text-xs font-extrabold uppercase"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download {snippetFileMeta.buttonLabel}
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
                  href={`/verify?code=${encodeURIComponent(simulatedCode.code)}`}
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

        {/* Verified Profiles & Pending Codes List */}
        <div className="space-y-4 pt-2 border-t-2 border-zinc-900/10 dark:border-zinc-700">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-poster text-2xl font-extrabold uppercase inline-flex items-center gap-2">
              <Users className="w-5 h-5 site-accent-text" />
              Verified Linked Profiles ({summary?.profiles.length || 0})
            </h3>
            <div className="flex flex-wrap gap-2">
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

          {loadingSummary ? (
            <div className="py-6 flex items-center gap-2 text-sm font-bold text-zinc-600">
              <Loader2 className="w-4 h-4 animate-spin site-accent-text" />
              Loading verification records...
            </div>
          ) : !summary || summary.profiles.length === 0 ? (
            <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border rounded-2xl p-6 text-center text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">
              No verified Minecraft + Discord player profiles yet. Generate a test code above or run{' '}
              <code className="font-mono font-bold">{serverCommandHint}</code> in-game!
            </div>
          ) : (
            <div className="overflow-x-auto border-2 site-ink-border rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="site-surface-bg dark:bg-[#241A1F] border-b-2 site-ink-border uppercase font-extrabold">
                  <tr>
                    <th className="px-4 py-3">Minecraft IGN</th>
                    <th className="px-4 py-3">Discord Account</th>
                    <th className="px-4 py-3">Bot Nickname Sync</th>
                    <th className="px-4 py-3">Clan / Mode</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-900/10 dark:divide-zinc-700">
                  {summary.profiles.map((profile) => (
                    <tr key={profile.id} className="hover:bg-zinc-50 dark:hover:bg-[#241A1F]/60">
                      <td className="px-4 py-3 font-mono font-extrabold text-zinc-950 dark:text-white">
                        {profile.minecraftName}{' '}
                        <span className="text-[10px] uppercase opacity-60">
                          ({profile.edition})
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-bold">@{profile.discordUsername}</span>{' '}
                        <span className="font-mono opacity-65">({profile.discordId})</span>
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
                            {profile.discordNicknameSyncStatus || 'pending'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {profile.clan || '—'} · {profile.favoriteMode || 'Survival'}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2.5 whitespace-nowrap">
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
                          onClick={() => void handleDeleteProfile(profile)}
                          className="cursor-pointer inline-flex items-center gap-1 font-bold text-rose-600 hover:underline"
                        >
                          <Trash2 className="w-3 h-3" /> Unlink
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
