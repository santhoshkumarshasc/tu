import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AtSign,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  Palette,
  QrCode,
  RefreshCw,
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
  botTokenConfigured: boolean;
  missingEnv: string[];
  pluginSecret: string;
  secretFromEnv: boolean;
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
  const [snippetTab, setSnippetTab] = useState<'skript' | 'paper' | 'curl'>('skript');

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

  const integrationSnippet = useMemo(() => {
    const cleanCmd = (serverCommandHint || '/verify').replace(/^\//, '').split(' ')[0] || 'verify';
    const siteUrl = origin || 'https://tamilulagam.in';

    if (snippetTab === 'skript') {
      return `# ================================================================
# Tamil Ulagam SMP — Advanced Verification Script (PaperMC Skript)
# Requirements: Skript 2.7+ & reqn (or Skript-Reflect)
# Features:
#   - Auto-checks verification status when player joins server
#   - Displays TRUE RGB Title Gradient code on join (uses /minecraft:title JSON)
#   - Clickable /verify link to website + Discord Bot nickname sync
#   - /verify & /verify check commands + level-up sound on verify
# ================================================================

options:
  api_base: ${siteUrl}
  api_secret: ${pluginSecretForSnippet}
  auto_title_on_join: ${showTitleOnJoin ? 'true' : 'false'}

function tuSendVerifyCode(p: player, forceNew: boolean):
  set {_body} to "{""minecraftName"":""%name of {_p}%"",""minecraftUuid"":""%uuid of {_p}%"",""edition"":""java"",""forceNew"":%{_forceNew}%}"
  send a "POST" request to "{@api_base}/api/minecraft/code" with headers "Content-Type: application/json" and "Authorization: Bearer {@api_secret}" and body {_body}
  set {_res} to last http response
  set {_json} to {_res}'s body
  map json {_json} to {_data::*}
  if {_data::alreadyVerified} is true:
    delete {tu::unverified::%uuid of {_p}%}
    stop
  set {_code} to {_data::code}
  set {_url} to {_data::directVerifyUrl}
  set {_rawTitle} to {_data::titleGradient::rawJsonTitle}
  set {_rawSub} to {_data::titleGradient::rawJsonSubtitle}
  if {_code} is set:
    set {tu::unverified::%uuid of {_p}%} to true
    execute console command "minecraft:title %name of {_p}% times 10 160 20"
    execute console command "minecraft:title %name of {_p}% subtitle %{_rawSub}%"
    execute console command "minecraft:title %name of {_p}% title %{_rawTitle}%"
    play sound "block.note_block.chime" with volume 1 and pitch 1.2 to {_p}
    send "" to {_p}
    send "&a&l[VERIFY] &fYour one-time code is &e&l%{_code}%&f." to {_p}
    send formatted "<link:%{_url}%>&b&nClick here to verify on website &7(%{_url}%)" to {_p}
    send "&7Then run &f/${cleanCmd} check &7after verifying on the website!" to {_p}
    send "" to {_p}

on join:
  if {@auto_title_on_join} is true:
    wait 1 second
    if player is online:
      tuSendVerifyCode(player, false)

every 20 seconds:
  loop all players:
    if {tu::unverified::%uuid of loop-player%} is true:
      send a "GET" request to "{@api_base}/api/minecraft/status?player=%name of loop-player%" with headers "Authorization: Bearer {@api_secret}"
      set {_res} to last http response
      map json {_res}'s body to {_st::*}
      if {_st::verified} is true:
        delete {tu::unverified::%uuid of loop-player%}
        send title "&a&lVERIFIED!" with subtitle "&fLinked to Discord &b@%{_st::profile::discordUsername}%" to loop-player for 4 seconds
        play sound "entity.player.levelup" with volume 1 and pitch 1.1 to loop-player
        send "&a&l[VERIFY] &fDiscord linked! Nickname updated to &e%{_st::profile::discordSyncedNickname}%" to loop-player

command /${cleanCmd} [<text>]:
  trigger:
    if arg-1 is "check":
      send a "GET" request to "{@api_base}/api/minecraft/status?player=%player%" with headers "Authorization: Bearer {@api_secret}"
      map json last http response's body to {_st::*}
      if {_st::verified} is true:
        delete {tu::unverified::%uuid of player%}
        send title "&a&lVERIFIED!" with subtitle "&fWelcome &e%player%" to player for 4 seconds
        play sound "entity.player.levelup" with volume 1 and pitch 1 to player
      else:
        send "&cNot verified yet! Open &b{@api_base}/verify &cto enter your code." to player
      stop
    tuSendVerifyCode(player, true)`;
    }

    if (snippetTab === 'paper') {
      return `// TamilUlagamVerify.java — Paper / Purpur 1.20+ (Native Adventure MiniMessage Title Gradient)
package in.tamilulagam.verify;

import com.google.gson.*;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.event.ClickEvent;
import net.kyori.adventure.text.minimessage.MiniMessage;
import net.kyori.adventure.title.Title;
import org.bukkit.*;
import org.bukkit.command.*;
import org.bukkit.entity.Player;
import org.bukkit.event.*;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.plugin.java.JavaPlugin;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;

public final class TamilUlagamVerify extends JavaPlugin implements Listener, CommandExecutor {
  private static final String API_BASE = "${siteUrl}";
  private static final String SECRET = "${pluginSecretForSnippet}";
  private final HttpClient http = HttpClient.newHttpClient();
  private final MiniMessage mm = MiniMessage.miniMessage();

  @Override public void onEnable() {
    getServer().getPluginManager().registerEvents(this, this);
    if (getCommand("${cleanCmd}") != null) getCommand("${cleanCmd}").setExecutor(this);
  }

  @EventHandler public void onJoin(PlayerJoinEvent e) {
    if (${showTitleOnJoin ? 'true' : 'false'}) {
      getServer().getScheduler().runTaskLaterAsynchronously(this, () -> requestAndShowGradient(e.getPlayer(), false), 20L);
    }
  }

  @Override public boolean onCommand(CommandSender s, Command c, String l, String[] a) {
    if (s instanceof Player p) {
      getServer().getScheduler().runTaskAsynchronously(this, () -> requestAndShowGradient(p, true));
    }
    return true;
  }

  private void requestAndShowGradient(Player p, boolean forceNew) {
    try {
      String jsonBody = String.format("{\\"minecraftName\\":\\"%s\\",\\"minecraftUuid\\":\\"%s\\",\\"edition\\":\\"java\\",\\"forceNew\\":%s}",
          p.getName(), p.getUniqueId(), forceNew);
      HttpRequest req = HttpRequest.newBuilder(URI.create(API_BASE + "/api/minecraft/code"))
          .header("Content-Type", "application/json")
          .header("Authorization", "Bearer " + SECRET)
          .POST(HttpRequest.BodyPublishers.ofString(jsonBody)).build();
      HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
      JsonObject obj = JsonParser.parseString(resp.body()).getAsJsonObject();
      if (!obj.get("ok").getAsBoolean() || obj.get("alreadyVerified").getAsBoolean()) return;

      JsonObject grad = obj.getAsJsonObject("titleGradient");
      Component title = mm.deserialize(grad.get("miniMessageTitle").getAsString());
      Component subtitle = mm.deserialize(grad.get("miniMessageSubtitle").getAsString());
      String directUrl = obj.get("directVerifyUrl").getAsString();
      String code = obj.get("code").getAsString();

      getServer().getScheduler().runTask(this, () -> {
        if (!p.isOnline()) return;
        p.showTitle(Title.title(title, subtitle, Title.Times.times(Duration.ofMillis(400), Duration.ofSeconds(8), Duration.ofSeconds(1))));
        p.playSound(p.getLocation(), Sound.BLOCK_NOTE_BLOCK_CHIME, 1f, 1.2f);
        p.sendMessage(mm.deserialize("<green><bold>[VERIFY]</bold> <white>Code: <yellow><bold>" + code + "</bold> ")
            .append(Component.text("[Click Here to Verify]").clickEvent(ClickEvent.openUrl(directUrl))));
      });
    } catch (Exception ignored) {}
  }
}`;
    }

    return `# 1. Fetch server config (join title settings, prefix, colors)
curl -H "Authorization: Bearer ${pluginSecretForSnippet}" \\
  "${siteUrl}/api/minecraft/config"

# 2. Issue in-game verification code + Title Gradient JSON on player join
curl -X POST "${siteUrl}/api/minecraft/code" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${pluginSecretForSnippet}" \\
  -d '{"minecraftName":"KarthikMC","minecraftUuid":"0000-uuid","edition":"java"}'

# 3. Check player link status & Discord synced nickname
curl -H "Authorization: Bearer ${pluginSecretForSnippet}" \\
  "${siteUrl}/api/minecraft/status?player=KarthikMC"`;
  }, [snippetTab, origin, pluginSecretForSnippet, serverCommandHint, showTitleOnJoin]);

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
          <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider site-accent-text">
                Discord OAuth Redirect URI
              </span>
              <span
                className={`text-[11px] font-mono font-bold uppercase ${
                  summary?.oauthConfigured ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {summary?.oauthConfigured ? 'Configured' : 'Needs Env Vars'}
              </span>
            </div>
            <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
              Add this callback URL under <strong>Discord Developer Portal → OAuth2 → Redirects</strong> and ensure the Bot has <strong>Manage Nicknames</strong> permission enabled.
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
            {summary && !summary.oauthConfigured && summary.missingEnv.length > 0 && (
              <p className="text-[11px] font-mono font-bold text-amber-800 dark:text-amber-300">
                Missing on server: {summary.missingEnv.join(', ')}
              </p>
            )}
          </div>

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
                {!summary?.secretFromEnv && (
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() => void handleSaveVerificationSettings(true)}
                    className="cursor-pointer inline-flex items-center gap-1 px-3 py-1.5 site-btn-radius bg-white dark:bg-[#1B1317] border-2 site-ink-border text-[11px] font-extrabold uppercase"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Rotate Key
                  </button>
                )}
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
              <div className="flex gap-1.5">
                {(
                  [
                    ['skript', 'Advanced Skript (.sk)'],
                    ['paper', 'Paper Plugin (.java)'],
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
                {copiedKey === 'snippet' ? 'Copied Script' : 'Copy Full Script'}
              </button>

              {snippetTab !== 'curl' && (
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      snippetTab === 'skript' ? 'tamilulagam-verify.sk' : 'TamilUlagamVerify.java',
                      integrationSnippet
                    )
                  }
                  className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius bg-white dark:bg-[#1B1317] border-2 site-ink-border text-xs font-extrabold uppercase"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download {snippetTab === 'skript' ? '.sk File' : '.java File'}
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
