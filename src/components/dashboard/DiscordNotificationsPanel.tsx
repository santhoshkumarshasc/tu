import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Bot,
  CheckCircle2,
  Eye,
  EyeOff,
  History,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_DISCORD_CONFIG,
  type DiscordBotActivityType,
  type DiscordBotGatewayState,
  type DiscordBotPresenceStatus,
  type DiscordBotSavedStatus,
  type DiscordNotificationConfig,
} from '../../types';
import {
  bringDiscordBotOnline,
  deleteDiscordBotPreviousStatus,
  fetchDiscordBotGatewayStatus,
  saveDiscordConfig,
  sendTestDiscordDmNotification,
  sendTestDiscordNotification,
  syncCustomDiscordMediaToServer,
  syncDiscordBotInfo,
  takeDiscordBotOffline,
  updateDiscordBotPresence,
  warmDiscordServerRelay,
  type DiscordRelayStatusInfo,
  type SyncedDiscordBotProfile,
} from '../../services/firestoreService';
import { normalizeDiscordBotToken } from '../../validation/schemas';
import { loadCustomPortalMedia, saveCustomPortalMedia } from '../../utils/imageUpload';
import { ImageUploadField } from '../ImageUploadField';
import { CustomDiscordDmCard } from './CustomDiscordDmCard';
import { CustomDiscordChannelCard } from './CustomDiscordChannelCard';

interface DiscordNotificationsPanelProps {
  channelName: string;
  discordConfig: DiscordNotificationConfig | null;
}

export const DiscordNotificationsPanel: React.FC<DiscordNotificationsPanelProps> = ({
  channelName,
  discordConfig,
}) => {
  const active = discordConfig || { ...DEFAULT_DISCORD_CONFIG, updatedAt: null };
  const initialCustomMedia = useMemo(() => loadCustomPortalMedia(), []);

  const [enabled, setEnabled] = useState(active.enabled);
  const [webhookUrl, setWebhookUrl] = useState(active.webhookUrl);
  const [showWebhook, setShowWebhook] = useState(false);
  const [botUsername, setBotUsername] = useState(active.botUsername);
  const [avatarUrl, setAvatarUrl] = useState(
    active.avatarUrl || initialCustomMedia.discordAvatarUrl || ''
  );
  const [embedImageUrl, setEmbedImageUrl] = useState(
    initialCustomMedia.discordEmbedBannerUrl || ''
  );
  const [embedThumbnailUrl, setEmbedThumbnailUrl] = useState(
    initialCustomMedia.discordEmbedThumbnailUrl || ''
  );
  const [mentionRoleId, setMentionRoleId] = useState(active.mentionRoleId);
  const [embedColor, setEmbedColor] = useState(active.embedColor);
  const [notifyOnSubmitted, setNotifyOnSubmitted] = useState(active.notifyOnSubmitted);
  const [notifyOnStatusChange, setNotifyOnStatusChange] = useState(active.notifyOnStatusChange);
  const [notifyOnAdminInvite, setNotifyOnAdminInvite] = useState(active.notifyOnAdminInvite);
  const [dmEnabled, setDmEnabled] = useState(Boolean(active.dmEnabled));
  const [dmRecipientUserIds, setDmRecipientUserIds] = useState(active.dmRecipientUserIds || '');
  const [botToken, setBotToken] = useState(active.botToken || '');
  const [notifyApplicantStatusDm, setNotifyApplicantStatusDm] = useState(
    Boolean(active.notifyApplicantStatusDm ?? true)
  );
  const [showBotToken, setShowBotToken] = useState(false);

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testingDm, setTestingDm] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [relayInfo, setRelayInfo] = useState<DiscordRelayStatusInfo | null>(null);

  // Synced Discord Bot Information state
  const [botProfile, setBotProfile] = useState<SyncedDiscordBotProfile | null>(null);
  const [syncingBot, setSyncingBot] = useState(false);
  const [botSyncError, setBotSyncError] = useState<string | null>(null);
  const [autoApplyBotIdentity, setAutoApplyBotIdentity] = useState(true);
  const lastSyncedTokenRef = useRef<string>('');
  const userEditedTokenRef = useRef<boolean>(false);

  // Live Discord Gateway presence state
  const [gatewayState, setGatewayState] = useState<DiscordBotGatewayState | null>(null);
  const [presenceStatus, setPresenceStatus] = useState<DiscordBotPresenceStatus>(
    active.botPresence?.status ?? 'online'
  );
  const [activityType, setActivityType] = useState<DiscordBotActivityType>(
    active.botPresence?.activityType ?? 'playing'
  );
  const [activityText, setActivityText] = useState(
    active.botPresence?.activityText ?? 'Tamil Ulagam SMP'
  );
  const [streamUrl, setStreamUrl] = useState(active.botPresence?.streamUrl ?? '');
  const [autoConnect, setAutoConnect] = useState(active.botPresence?.autoConnect ?? true);
  const [togglingOnline, setTogglingOnline] = useState(false);
  const [updatingPresence, setUpdatingPresence] = useState(false);
  const [restoringHistoryIndex, setRestoringHistoryIndex] = useState<number | null>(null);
  const hydratedPresenceRef = useRef(false);
  const presenceDirtyRef = useRef(false);

  const hydratePresenceForm = useCallback((state: DiscordBotGatewayState) => {
    setGatewayState(state);
    if (!presenceDirtyRef.current && (!hydratedPresenceRef.current || state.presenceUpdatedAt)) {
      hydratedPresenceRef.current = true;
      setPresenceStatus(state.presence.status);
      setActivityType(state.presence.activityType);
      setActivityText(state.presence.activityText);
      setStreamUrl(state.presence.streamUrl);
      setAutoConnect(state.presence.autoConnect);
    }
  }, []);

  useEffect(() => {
    if (!discordConfig?.botPresence || presenceDirtyRef.current) return;
    setPresenceStatus(discordConfig.botPresence.status);
    setActivityType(discordConfig.botPresence.activityType);
    setActivityText(discordConfig.botPresence.activityText);
    setStreamUrl(discordConfig.botPresence.streamUrl);
    setAutoConnect(discordConfig.botPresence.autoConnect);
  }, [
    discordConfig?.botPresence?.updatedAt,
    discordConfig?.botPresence?.status,
    discordConfig?.botPresence?.activityType,
    discordConfig?.botPresence?.activityText,
    discordConfig?.botPresence?.streamUrl,
    discordConfig?.botPresence?.autoConnect,
  ]);

  const buildDiscordFingerprint = (cfg: {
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
  }) => JSON.stringify(cfg);

  const lastSyncedDiscordFpRef = useRef<string>(
    buildDiscordFingerprint({
      enabled: active.enabled,
      webhookUrl: active.webhookUrl,
      botUsername: active.botUsername,
      avatarUrl: active.avatarUrl || initialCustomMedia.discordAvatarUrl || '',
      mentionRoleId: active.mentionRoleId,
      embedColor: active.embedColor,
      notifyOnSubmitted: active.notifyOnSubmitted,
      notifyOnStatusChange: active.notifyOnStatusChange,
      notifyOnAdminInvite: active.notifyOnAdminInvite,
      dmEnabled: Boolean(active.dmEnabled),
      dmRecipientUserIds: active.dmRecipientUserIds || '',
      botToken: active.botToken || '',
      notifyApplicantStatusDm: Boolean(active.notifyApplicantStatusDm ?? true),
    })
  );
  const discordDraftFpRef = useRef<string>(lastSyncedDiscordFpRef.current);
  discordDraftFpRef.current = buildDiscordFingerprint({
    enabled,
    webhookUrl,
    botUsername,
    avatarUrl,
    mentionRoleId,
    embedColor,
    notifyOnSubmitted,
    notifyOnStatusChange,
    notifyOnAdminInvite,
    dmEnabled,
    dmRecipientUserIds,
    botToken,
    notifyApplicantStatusDm,
  });

  useEffect(() => {
    if (!discordConfig) return;
    const savedMedia = loadCustomPortalMedia();
    const resolvedAvatar = discordConfig.avatarUrl || savedMedia.discordAvatarUrl || '';
    const nextFp = buildDiscordFingerprint({
      enabled: discordConfig.enabled,
      webhookUrl: discordConfig.webhookUrl,
      botUsername: discordConfig.botUsername,
      avatarUrl: resolvedAvatar,
      mentionRoleId: discordConfig.mentionRoleId,
      embedColor: discordConfig.embedColor,
      notifyOnSubmitted: discordConfig.notifyOnSubmitted,
      notifyOnStatusChange: discordConfig.notifyOnStatusChange,
      notifyOnAdminInvite: discordConfig.notifyOnAdminInvite,
      dmEnabled: Boolean(discordConfig.dmEnabled),
      dmRecipientUserIds: discordConfig.dmRecipientUserIds || '',
      botToken: discordConfig.botToken || '',
      notifyApplicantStatusDm: Boolean(discordConfig.notifyApplicantStatusDm ?? true),
    });

    if (nextFp === lastSyncedDiscordFpRef.current) return;

    const currentDraftFp = discordDraftFpRef.current;
    if (currentDraftFp !== lastSyncedDiscordFpRef.current) {
      if (nextFp === currentDraftFp) {
        lastSyncedDiscordFpRef.current = nextFp;
        userEditedTokenRef.current = false;
      }
      return;
    }

    lastSyncedDiscordFpRef.current = nextFp;
    setEnabled(discordConfig.enabled);
    setWebhookUrl(discordConfig.webhookUrl);
    setBotUsername(discordConfig.botUsername);
    setAvatarUrl(resolvedAvatar);
    setMentionRoleId(discordConfig.mentionRoleId);
    setEmbedColor(discordConfig.embedColor);
    setNotifyOnSubmitted(discordConfig.notifyOnSubmitted);
    setNotifyOnStatusChange(discordConfig.notifyOnStatusChange);
    setNotifyOnAdminInvite(discordConfig.notifyOnAdminInvite);
    setDmEnabled(Boolean(discordConfig.dmEnabled));
    setDmRecipientUserIds(discordConfig.dmRecipientUserIds || '');
    setBotToken(discordConfig.botToken || '');
    setNotifyApplicantStatusDm(Boolean(discordConfig.notifyApplicantStatusDm ?? true));
    userEditedTokenRef.current = false;
  }, [discordConfig]);

  const handleAvatarChange = (val: string) => {
    setAvatarUrl(val);
    saveCustomPortalMedia({ discordAvatarUrl: val });
  };

  const handleEmbedBannerChange = (val: string) => {
    setEmbedImageUrl(val);
    saveCustomPortalMedia({ discordEmbedBannerUrl: val });
    void syncCustomDiscordMediaToServer({ embedImageUrl: val });
  };

  const handleEmbedThumbnailChange = (val: string) => {
    setEmbedThumbnailUrl(val);
    saveCustomPortalMedia({ discordEmbedThumbnailUrl: val });
    void syncCustomDiscordMediaToServer({ embedThumbnailUrl: val });
  };

  const performBotInfoSync = useCallback(
    async (options: {
      tokenOverride?: string;
      applyIdentity?: boolean;
      showSuccessBanner?: boolean;
      silentError?: boolean;
    }) => {
      const cleanToken =
        options.tokenOverride !== undefined
          ? normalizeDiscordBotToken(options.tokenOverride)
          : undefined;

      setSyncingBot(true);
      setBotSyncError(null);
      try {
        const profile = await syncDiscordBotInfo(cleanToken);
        setBotProfile(profile);
        if (cleanToken) {
          lastSyncedTokenRef.current = cleanToken;
        }
        if (options.applyIdentity) {
          const syncedName = (profile.displayName || profile.username || '').trim();
          if (syncedName) {
            setBotUsername(syncedName.slice(0, 60));
          }
          if (profile.avatarUrl) {
            setAvatarUrl(profile.avatarUrl);
            saveCustomPortalMedia({ discordAvatarUrl: profile.avatarUrl });
          }
        }
        if (options.showSuccessBanner) {
          setBanner({
            type: 'success',
            text: `Synced Discord Bot "${profile.displayName}" (@${profile.tag}) · Connected to ${profile.guildCount} server(s).`,
          });
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to sync Discord bot information.';
        if (!options.silentError) {
          setBotSyncError(msg);
          setBotProfile(null);
        }
      } finally {
        setSyncingBot(false);
      }
    },
    []
  );

  // Warm relay on mount / config update and sync saved or server-env bot info silently
  useEffect(() => {
    void warmDiscordServerRelay().then((info) => {
      if (info) {
        setRelayInfo(info);
        if (info.botGateway) {
          hydratePresenceForm(info.botGateway);
        }
        const savedToken = normalizeDiscordBotToken(discordConfig?.botToken || '');
        if (savedToken.length >= 25 || info.dmBotConfigured) {
          void performBotInfoSync({
            tokenOverride: savedToken || undefined,
            applyIdentity: false,
            showSuccessBanner: false,
            silentError: true,
          });
        }
      }
    });
  }, [discordConfig?.updatedAt, discordConfig?.botToken, performBotInfoSync, hydratePresenceForm]);

  // Poll live Discord Gateway connection state every 8 seconds while viewing this panel
  useEffect(() => {
    let active = true;
    const poll = () => {
      void fetchDiscordBotGatewayStatus().then((state) => {
        if (active && state) {
          hydratePresenceForm(state);
        }
      });
    };
    poll();
    const timer = window.setInterval(poll, 8000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [hydratePresenceForm]);

  // Automatically sync Discord Bot information ~600ms after the user enters or pastes a bot token
  useEffect(() => {
    if (!userEditedTokenRef.current) return;
    const clean = normalizeDiscordBotToken(botToken);
    if (!clean) {
      setBotProfile(null);
      setBotSyncError(null);
      lastSyncedTokenRef.current = '';
      return;
    }
    if (clean.length < 25 || /\s/.test(clean)) {
      return;
    }
    if (clean === lastSyncedTokenRef.current) {
      return;
    }

    const timer = window.setTimeout(() => {
      void performBotInfoSync({
        tokenOverride: clean,
        applyIdentity: autoApplyBotIdentity,
        showSuccessBanner: false,
        silentError: false,
      });
    }, 600);

    return () => window.clearTimeout(timer);
  }, [botToken, autoApplyBotIdentity, performBotInfoSync]);

  const handleApplySyncedBotIdentity = () => {
    if (!botProfile) return;
    const syncedName = (botProfile.displayName || botProfile.username || '').trim();
    if (syncedName) {
      setBotUsername(syncedName.slice(0, 60));
    }
    if (botProfile.avatarUrl) {
      setAvatarUrl(botProfile.avatarUrl);
      saveCustomPortalMedia({ discordAvatarUrl: botProfile.avatarUrl });
    }
    setBanner({
      type: 'success',
      text: `Applied bot display name "${syncedName}" and avatar URL from Discord.`,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setSaving(true);
    try {
      await saveDiscordConfig({
        enabled,
        webhookUrl,
        botUsername,
        avatarUrl,
        embedImageUrl,
        embedThumbnailUrl,
        mentionRoleId,
        embedColor,
        notifyOnSubmitted,
        notifyOnStatusChange,
        notifyOnAdminInvite,
        dmEnabled,
        dmRecipientUserIds,
        botToken,
        notifyApplicantStatusDm,
      });
      lastSyncedDiscordFpRef.current = buildDiscordFingerprint({
        enabled,
        webhookUrl,
        botUsername,
        avatarUrl,
        mentionRoleId,
        embedColor,
        notifyOnSubmitted,
        notifyOnStatusChange,
        notifyOnAdminInvite,
        dmEnabled,
        dmRecipientUserIds,
        botToken,
        notifyApplicantStatusDm,
      });
      userEditedTokenRef.current = false;
      setBanner({
        type: 'success',
        text: 'Discord webhook, custom embed images & DM notification settings saved securely.',
      });
      void warmDiscordServerRelay().then((status) => {
        if (status) {
          setRelayInfo(status);
          if (status.botGateway) setGatewayState(status.botGateway);
        }
      });
      if (normalizeDiscordBotToken(botToken)) {
        void performBotInfoSync({
          tokenOverride: normalizeDiscordBotToken(botToken),
          applyIdentity: false,
          showSuccessBanner: false,
          silentError: true,
        });
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save Discord settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestPing = async () => {
    setBanner(null);
    setTesting(true);
    try {
      const res = await sendTestDiscordNotification({
        webhookUrl: webhookUrl.trim() || undefined,
        botUsername,
        avatarUrl: avatarUrl.trim() || undefined,
        embedImageUrl: embedImageUrl.trim() || undefined,
        embedThumbnailUrl: embedThumbnailUrl.trim() || undefined,
        mentionRoleId,
        embedColor: embedColor.trim() || undefined,
        channelName: channelName.trim() || 'Tamil Ulagam',
      });
      setBanner({
        type: 'success',
        text: res.message || 'Test ping delivered to your Discord channel!',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Test Discord alert failed.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleTestDm = async () => {
    setBanner(null);
    setTestingDm(true);
    try {
      const cleanToken = normalizeDiscordBotToken(botToken);
      const res = await sendTestDiscordDmNotification({
        botToken: cleanToken || undefined,
        dmRecipientUserIds: dmRecipientUserIds.trim() || undefined,
        embedImageUrl: embedImageUrl.trim() || undefined,
        embedThumbnailUrl: embedThumbnailUrl.trim() || undefined,
        channelName: channelName.trim() || 'Tamil Ulagam',
      });
      setBanner({
        type: 'success',
        text: res.message || 'Test Direct Message delivered on Discord!',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Test Discord DM failed.',
      });
    } finally {
      setTestingDm(false);
    }
  };

  const handleGoOnline = async (forceReconnect = false) => {
    setBanner(null);
    setTogglingOnline(true);
    try {
      const cleanToken = normalizeDiscordBotToken(botToken);
      const next = await bringDiscordBotOnline({
        botToken: cleanToken || undefined,
        forceReconnect,
      });
      setGatewayState(next);
      setAutoConnect(next.presence.autoConnect);
      setBanner({
        type: 'success',
        text: next.connected
          ? `Discord Bot ${next.botUser ? `@${next.botUser.tag} ` : ''}is now ONLINE (${next.guildCount} server(s))!`
          : 'Connecting Discord Bot to Gateway… status will update shortly.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to bring Discord Bot online.',
      });
      const refreshed = await fetchDiscordBotGatewayStatus();
      if (refreshed) setGatewayState(refreshed);
    } finally {
      setTogglingOnline(false);
    }
  };

  const handleGoOffline = async () => {
    setBanner(null);
    setTogglingOnline(true);
    try {
      const next = await takeDiscordBotOffline(true);
      setGatewayState(next);
      setAutoConnect(next.presence.autoConnect);
      setBanner({
        type: 'success',
        text: 'Discord Bot disconnected cleanly and set to offline.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to disconnect Discord Bot.',
      });
    } finally {
      setTogglingOnline(false);
    }
  };

  const handleUpdatePresence = async () => {
    setBanner(null);
    setUpdatingPresence(true);
    try {
      const cleanToken = normalizeDiscordBotToken(botToken);
      const {
        botGateway: next,
        liveUpdated,
        persistedToFirestore,
        persistenceWarning,
      } = await updateDiscordBotPresence({
        status: presenceStatus,
        activityType,
        activityText: activityText.trim(),
        streamUrl: streamUrl.trim(),
        autoConnect,
        botToken: cleanToken || undefined,
      });
      presenceDirtyRef.current = false;
      setGatewayState(next);
      const savedNote =
        persistedToFirestore === false
          ? ` Warning: saved on server only (${persistenceWarning || 'Firestore sync failed'}).`
          : ' Saved permanently to database.';
      setBanner({
        type: persistedToFirestore === false ? 'error' : 'success',
        text: liveUpdated
          ? `Bot status updated live on Discord!${next.presence.autoConnect ? ' Keep-live-forever is ON.' : ''}${savedNote}`
          : next.connected
          ? `Bot status saved and synced.${savedNote}`
          : `Bot status saved.${next.presence.autoConnect ? ' Keep-live-forever is ON — it will auto-connect as soon as a valid Bot Token is available.' : ' Click "Go Online" to push it live on Discord.'}${savedNote}`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update Discord Bot status.',
      });
    } finally {
      setUpdatingPresence(false);
    }
  };

  const handleRestorePreviousStatus = async (target: DiscordBotSavedStatus, index = 0) => {
    setBanner(null);
    setRestoringHistoryIndex(index);
    presenceDirtyRef.current = false;
    setPresenceStatus(target.status);
    setActivityType(target.activityType);
    setActivityText(target.activityText);
    setStreamUrl(target.streamUrl);
    try {
      const cleanToken = normalizeDiscordBotToken(botToken);
      const { botGateway: next, liveUpdated } = await updateDiscordBotPresence({
        status: target.status,
        activityType: target.activityType,
        activityText: target.activityText,
        streamUrl: target.streamUrl,
        autoConnect,
        botToken: cleanToken || undefined,
      });
      setGatewayState(next);
      setBanner({
        type: 'success',
        text: liveUpdated
          ? `Restored previous status "${target.activityText || target.status}" live on Discord and saved!`
          : `Restored previous status "${target.activityText || target.status}" and saved!`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to restore previous Discord Bot status.',
      });
    } finally {
      setRestoringHistoryIndex(null);
    }
  };

  const handleDeletePreviousStatus = async (index?: number) => {
    setBanner(null);
    try {
      const next = await deleteDiscordBotPreviousStatus(index);
      setGatewayState(next);
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to remove saved bot status.',
      });
    }
  };

  const previewAvatarUrl = avatarUrl.trim() || botProfile?.avatarUrl || gatewayState?.botUser?.avatarUrl || '';
  const effectiveStatus: DiscordBotPresenceStatus = presenceStatus;
  const statusDotClass =
    effectiveStatus === 'online'
      ? 'bg-emerald-500'
      : effectiveStatus === 'idle'
      ? 'bg-amber-400'
      : effectiveStatus === 'dnd'
      ? 'bg-rose-500'
      : 'bg-zinc-400';
  const activityPrefixLabel =
    activityType === 'playing'
      ? 'Playing'
      : activityType === 'watching'
      ? 'Watching'
      : activityType === 'listening'
      ? 'Listening to'
      : activityType === 'competing'
      ? 'Competing in'
      : activityType === 'streaming'
      ? 'Streaming'
      : '';
  const previewActivityLine = activityText.trim()
    ? activityPrefixLabel
      ? `${activityPrefixLabel} ${activityText.trim()}`
      : activityText.trim()
    : '';
  const isGatewayOnline = gatewayState?.connectionState === 'online';
  const isGatewayConnecting = gatewayState?.connectionState === 'connecting';
  const savedPreviousStatuses: DiscordBotSavedStatus[] =
    gatewayState?.previousStatuses && gatewayState.previousStatuses.length > 0
      ? gatewayState.previousStatuses
      : discordConfig?.previousBotStatuses || [];
  const latestPreviousStatus: DiscordBotSavedStatus | null =
    gatewayState?.previousStatus ?? savedPreviousStatuses[0] ?? null;

  const formatActivitySummary = (item: Pick<DiscordBotSavedStatus, 'activityType' | 'activityText' | 'status'>) => {
    const prefix =
      item.activityType === 'playing'
        ? 'Playing'
        : item.activityType === 'watching'
        ? 'Watching'
        : item.activityType === 'listening'
        ? 'Listening to'
        : item.activityType === 'competing'
        ? 'Competing in'
        : item.activityType === 'streaming'
        ? 'Streaming'
        : 'Custom';
    return item.activityText.trim() ? `${prefix} ${item.activityText.trim()}` : `${prefix} (${item.status})`;
  };

  const getStatusDotColor = (status: DiscordBotPresenceStatus) => {
    if (status === 'online') return 'bg-emerald-500';
    if (status === 'idle') return 'bg-amber-400';
    if (status === 'dnd') return 'bg-rose-500';
    return 'bg-zinc-400';
  };

  const formatSavedTimestamp = (iso: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  const statusPresets: Array<{
    label: string;
    type: DiscordBotActivityType;
    text: string;
  }> = [
    { label: 'Tamil Ulagam SMP', type: 'playing', text: 'Tamil Ulagam SMP' },
    { label: 'Season 1 Live', type: 'watching', text: 'Season 1 Live' },
    { label: '/verify to Join', type: 'watching', text: '/verify to Join' },
    { label: 'play.tamilulagam.in', type: 'playing', text: 'play.tamilulagam.in' },
  ];

  return (
    <div className="space-y-6">
      {banner && (
        <div
          className={`site-btn-radius border-2 px-4 py-3 text-xs sm:text-sm font-bold flex items-center justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-600 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-600 text-rose-900 dark:text-rose-200'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="underline text-xs shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Discord Bot Online & Live Status Control */}
      <section className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 sm:p-6 shadow-[0_6px_0_var(--ink-color)] space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase flex items-center gap-2.5">
              <Radio className="w-6 h-6 site-accent-text" />
              Bot Online &amp; Live Status
            </h3>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Connects your Discord Bot to Discord Gateway v10 so it shows online with your custom
              activity status right inside your server.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] text-xs font-extrabold uppercase">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  isGatewayOnline
                    ? statusDotClass
                    : isGatewayConnecting
                    ? 'bg-amber-400 animate-pulse'
                    : gatewayState?.connectionState === 'error'
                    ? 'bg-rose-600'
                    : 'bg-zinc-400'
                }`}
              />
              <span>
                {isGatewayOnline
                  ? `Online${gatewayState?.pingMs ? ` · ${gatewayState.pingMs}ms` : ''}`
                  : isGatewayConnecting
                  ? gatewayState?.lastError
                    ? 'Reconnecting…'
                    : 'Connecting…'
                  : gatewayState?.connectionState === 'error'
                  ? 'Connection Error'
                  : 'Offline'}
              </span>
            </div>

            {isGatewayOnline && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[11px] font-bold">
                <Server className="w-3.5 h-3.5 site-accent-text" />
                {gatewayState?.guildCount ?? 0} Server{(gatewayState?.guildCount ?? 0) === 1 ? '' : 's'}
              </span>
            )}

            <button
              type="button"
              disabled={togglingOnline}
              onClick={() => void handleGoOnline(isGatewayOnline)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_2px_0_var(--ink-color)] hover:-translate-y-0.5 disabled:opacity-50 transition-transform"
            >
              {togglingOnline ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isGatewayOnline ? (
                <RefreshCw className="w-3.5 h-3.5" />
              ) : (
                <Power className="w-3.5 h-3.5" />
              )}
              {isGatewayOnline ? 'Reconnect' : 'Go Online'}
            </button>

            {(isGatewayOnline || isGatewayConnecting) && (
              <button
                type="button"
                disabled={togglingOnline}
                onClick={() => void handleGoOffline()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:opacity-90 disabled:opacity-50"
              >
                Go Offline
              </button>
            )}
          </div>
        </div>

        {gatewayState?.lastError && (
          <div
            className={`site-btn-radius border-2 px-3.5 py-2.5 text-xs font-bold ${
              isGatewayConnecting
                ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
                : 'border-rose-600 bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200'
            }`}
          >
            {gatewayState.lastError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-3">
            <label className="block text-[11px] font-bold uppercase tracking-wider mb-1">
              Presence Status
            </label>
            <select
              value={presenceStatus}
              onChange={(e) => {
                presenceDirtyRef.current = true;
                setPresenceStatus(e.target.value as DiscordBotPresenceStatus);
              }}
              className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3 py-2 text-xs font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="online">🟢 Online</option>
              <option value="idle">🌙 Idle</option>
              <option value="dnd">⛔ Do Not Disturb</option>
              <option value="invisible">⚫ Invisible</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-bold uppercase tracking-wider mb-1">
              Activity Type
            </label>
            <select
              value={activityType}
              onChange={(e) => {
                presenceDirtyRef.current = true;
                setActivityType(e.target.value as DiscordBotActivityType);
              }}
              className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3 py-2 text-xs font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              <option value="playing">Playing</option>
              <option value="watching">Watching</option>
              <option value="listening">Listening to</option>
              <option value="competing">Competing in</option>
              <option value="streaming">Streaming</option>
              <option value="custom">Custom Status</option>
            </select>
          </div>

          <div className="md:col-span-6">
            <label className="block text-[11px] font-bold uppercase tracking-wider mb-1">
              Status Text
            </label>
            <input
              type="text"
              maxLength={128}
              value={activityText}
              onChange={(e) => {
                presenceDirtyRef.current = true;
                setActivityText(e.target.value);
              }}
              placeholder="Tamil Ulagam SMP"
              className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        </div>

        {activityType === 'streaming' && (
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider mb-1">
              Stream URL (https:// twitch.tv or youtube.com)
            </label>
            <input
              type="url"
              value={streamUrl}
              onChange={(e) => setStreamUrl(e.target.value)}
              placeholder="https://www.youtube.com/@TamilUlagamSMP"
              className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Presets:
            </span>
            {statusPresets.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  presenceDirtyRef.current = true;
                  setActivityType(preset.type);
                  setActivityText(preset.text);
                }}
                className="px-2.5 py-1 site-btn-radius border border-zinc-900/20 dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] text-[11px] font-bold hover:border-emerald-600 transition-colors"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoConnect}
                onChange={(e) => {
                  presenceDirtyRef.current = true;
                  setAutoConnect(e.target.checked);
                }}
                className="w-4 h-4 accent-emerald-700"
              />
              Keep bot live forever (auto-reconnect &amp; auto-start)
            </label>
            {latestPreviousStatus && (
              <button
                type="button"
                disabled={updatingPresence || restoringHistoryIndex !== null}
                onClick={() => void handleRestorePreviousStatus(latestPreviousStatus, 0)}
                title={`Restore previous status: ${formatActivitySummary(latestPreviousStatus)}`}
                className="inline-flex items-center gap-1.5 px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:border-emerald-600 disabled:opacity-50 transition-colors"
              >
                {restoringHistoryIndex === 0 ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5 site-accent-text" />
                )}
                Restore Previous
              </button>
            )}
            <button
              type="button"
              disabled={updatingPresence || restoringHistoryIndex !== null}
              onClick={() => void handleUpdatePresence()}
              className="inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 disabled:opacity-50 transition-transform"
            >
              {updatingPresence ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Activity className="w-3.5 h-3.5" />
              )}
              {isGatewayOnline ? 'Save & Update Live' : 'Save & Go Live'}
            </button>
          </div>
        </div>

        {savedPreviousStatuses.length > 0 && (
          <div className="pt-3 border-t border-zinc-900/10 dark:border-zinc-700/80 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
                <History className="w-3.5 h-3.5 site-accent-text" />
                Saved Previous Statuses ({savedPreviousStatuses.length})
              </span>
              <button
                type="button"
                onClick={() => void handleDeletePreviousStatus()}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-zinc-500 hover:text-rose-600 dark:text-zinc-400 dark:hover:text-rose-400 transition-colors"
              >
                <Trash2 className="w-3 h-3" />
                Clear History
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {savedPreviousStatuses.map((saved, idx) => (
                <div
                  key={`${saved.status}-${saved.activityType}-${saved.activityText}-${idx}`}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 site-btn-radius border border-zinc-900/20 dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] text-left group hover:border-emerald-600 transition-colors"
                >
                  <button
                    type="button"
                    disabled={restoringHistoryIndex !== null || updatingPresence}
                    onClick={() => void handleRestorePreviousStatus(saved, idx)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left disabled:opacity-50"
                    title="Click to restore and apply this status to the bot"
                  >
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${getStatusDotColor(saved.status)}`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-extrabold text-zinc-900 dark:text-zinc-100 truncate">
                        {formatActivitySummary(saved)}
                      </p>
                      {saved.savedAt && (
                        <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                          {restoringHistoryIndex === idx
                            ? 'Restoring…'
                            : formatSavedTimestamp(saved.savedAt)}
                        </p>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeletePreviousStatus(idx)}
                    aria-label="Remove saved status"
                    className="p-1 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Configuration Form */}
        <form
          onSubmit={handleSave}
          noValidate
          className="lg:col-span-7 bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-6 shadow-[0_6px_0_var(--ink-color)] space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-900/15 dark:border-zinc-700">
            <div>
              <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-none flex items-center gap-2">
                <Bell className="w-5 h-5 site-accent-text shrink-0" />
                Discord Webhook &amp; Embed Studio
              </h3>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 mt-1">
                Webhook URLs &amp; Bot Tokens are stored in admin-only storage and never exposed to
                public applicants.
              </p>
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] text-xs font-extrabold uppercase">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              {enabled ? 'Enabled' : 'Disabled'}
            </label>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider mb-1.5">
              Discord Channel Webhook URL
            </label>
            <div className="flex gap-2">
              <input
                type={showWebhook ? 'text' : 'password'}
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder="https://discord.com/api/webhooks/123456789/abcdef..."
                className="flex-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 font-mono text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="button"
                onClick={() => setShowWebhook((s) => !s)}
                aria-label={showWebhook ? 'Hide webhook URL' : 'Show webhook URL'}
                className="px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-bold"
              >
                {showWebhook ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
              In Discord: Server Settings → Integrations → Webhooks → Copy Webhook URL.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider mb-1.5">
                Bot Display Name
              </label>
              <input
                type="text"
                value={botUsername}
                onChange={(e) => setBotUsername(e.target.value)}
                placeholder="Tamil Ulagam Bot"
                className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider mb-1.5">
                Embed Accent Color
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={/^#[0-9A-Fa-f]{6}$/.test(embedColor) ? embedColor : '#047857'}
                  onChange={(e) => setEmbedColor(e.target.value.toUpperCase())}
                  className="w-10 h-9 rounded border-2 site-ink-border cursor-pointer bg-transparent"
                />
                <input
                  type="text"
                  value={embedColor}
                  placeholder="#047857"
                  onChange={(e) => setEmbedColor(e.target.value.toUpperCase())}
                  className="flex-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3 py-2 font-mono text-xs text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider mb-1.5">
                Optional Mention Role ID
              </label>
              <input
                type="text"
                value={mentionRoleId}
                onChange={(e) => setMentionRoleId(e.target.value)}
                placeholder="18-digit Discord Role ID"
                className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 font-mono text-xs sm:text-sm text-zinc-900 dark:text-zinc-100"
              />
            </div>
          </div>

          {/* Custom Images for Discord Embed & Bot Avatar (Local File Upload + URL) */}
          <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-btn-radius p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-wider site-accent-text flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4" />
                  Custom Discord Embed &amp; Avatar Images (Local File Upload or URL)
                </p>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                  Upload local PNG, JPG, WEBP, or GIF files directly from your computer or paste an
                  image URL. Local files are automatically uploaded as native Discord embed
                  attachments.
                </p>
              </div>
            </div>

            <ImageUploadField
              label="Bot Avatar Image (Local File or URL)"
              value={avatarUrl}
              onChange={handleAvatarChange}
              placeholder="Upload a local bot icon or paste https:// URL..."
              previewShape="circle"
              compact
              compressOptions={{ maxWidth: 256, maxHeight: 256, quality: 0.88, maxDataUrlLength: 85_000 }}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <ImageUploadField
                label="Discord Embed Thumbnail (Corner Badge)"
                value={embedThumbnailUrl}
                onChange={handleEmbedThumbnailChange}
                placeholder="Upload local thumbnail or paste https:// URL..."
                previewShape="square"
                compact
                compressOptions={{ maxWidth: 256, maxHeight: 256, quality: 0.88, maxDataUrlLength: 85_000 }}
              />

              <ImageUploadField
                label="Discord Embed Banner Image (Full Graphic)"
                value={embedImageUrl}
                onChange={handleEmbedBannerChange}
                placeholder="Upload local banner image or paste https:// URL..."
                previewShape="banner"
                compact
                compressOptions={{ maxWidth: 800, maxHeight: 420, quality: 0.84, maxDataUrlLength: 150_000 }}
              />
            </div>
          </div>

          <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-btn-radius p-4 space-y-2.5">
            <p className="text-xs font-extrabold uppercase tracking-wider site-accent-text">
              Alert Triggers
            </p>
            <label className="flex items-center gap-2.5 text-xs sm:text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={notifyOnSubmitted}
                onChange={(e) => setNotifyOnSubmitted(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              <span>Notify when a verified applicant submits a new application</span>
            </label>
            <label className="flex items-center gap-2.5 text-xs sm:text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={notifyOnStatusChange}
                onChange={(e) => setNotifyOnStatusChange(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              <span>Notify when an application moves status (Review / Shortlisted / Accepted / Rejected)</span>
            </label>
            <label className="flex items-center gap-2.5 text-xs sm:text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={notifyOnAdminInvite}
                onChange={(e) => setNotifyOnAdminInvite(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              <span>Notify when a new admin team invitation is generated</span>
            </label>
            <label className="flex items-center gap-2.5 text-xs sm:text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={notifyApplicantStatusDm}
                onChange={(e) => setNotifyApplicantStatusDm(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              <span>
                Allow Bot DM status updates directly to Applicants (via Discord User ID or shared
                server username)
              </span>
            </label>
          </div>

          {/* Discord Direct Message (DM) Alert Option */}
          <div className="site-surface-bg dark:bg-[#241A1F] border-2 site-ink-border dark:border-zinc-600 site-btn-radius p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-wider site-accent-text">
                  Discord Bot Direct Message (DM) Option
                </p>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-400 mt-0.5">
                  Send private Discord DMs to listed reviewer User IDs using your Discord Bot Token.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer px-3 py-1 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-xs font-extrabold uppercase">
                <input
                  type="checkbox"
                  checked={dmEnabled}
                  onChange={(e) => setDmEnabled(e.target.checked)}
                  className="w-4 h-4 accent-emerald-600"
                />
                {dmEnabled ? 'DM On' : 'DM Off'}
              </label>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="block text-[11px] font-bold uppercase tracking-wider">
                  Discord Bot Token
                </label>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-zinc-600 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoApplyBotIdentity}
                    onChange={(e) => setAutoApplyBotIdentity(e.target.checked)}
                    className="w-3.5 h-3.5 accent-emerald-600"
                  />
                  Auto-sync Bot Name &amp; Avatar on enter
                </label>
              </div>
              <div className="flex flex-wrap sm:flex-nowrap gap-2">
                <input
                  type={showBotToken ? 'text' : 'password'}
                  value={botToken}
                  onChange={(e) => {
                    userEditedTokenRef.current = true;
                    setBotToken(e.target.value);
                  }}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="MTIzNDU2Nzg5MDEyMzQ1Njc4.XXXXXX.YYYYYYYYYYYYYYYY"
                  className="flex-1 min-w-[200px] site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3.5 py-2 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <button
                  type="button"
                  onClick={() => setShowBotToken((s) => !s)}
                  aria-label={showBotToken ? 'Hide Discord bot token' : 'Show Discord bot token'}
                  className="px-3 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-xs font-bold"
                >
                  {showBotToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  disabled={syncingBot}
                  onClick={() =>
                    void performBotInfoSync({
                      tokenOverride: botToken.trim() ? botToken : undefined,
                      applyIdentity: autoApplyBotIdentity,
                      showSuccessBanner: true,
                      silentError: false,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-xs font-extrabold uppercase hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                >
                  {syncingBot ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin site-accent-text" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 site-accent-text" />
                  )}
                  Sync Bot Info
                </button>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                Paste your bot token to automatically sync the live Discord Bot username, avatar,
                ID, and connected servers.
              </p>

              {/* Syncing status / error / live synced bot profile card */}
              {syncingBot && !botProfile && (
                <div className="mt-2.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-zinc-700 dark:text-zinc-200">
                  <Loader2 className="w-4 h-4 animate-spin site-accent-text shrink-0" />
                  <span>Syncing Discord Bot profile &amp; server membership from Discord API...</span>
                </div>
              )}

              {botSyncError && (
                <div className="mt-2.5 site-btn-radius border-2 border-rose-600 bg-rose-50 dark:bg-rose-950/50 px-3.5 py-2.5 text-xs font-bold text-rose-900 dark:text-rose-200 flex items-center justify-between gap-2">
                  <span>{botSyncError}</span>
                  <button
                    type="button"
                    onClick={() => setBotSyncError(null)}
                    className="underline text-[11px] shrink-0"
                  >
                    Hide
                  </button>
                </div>
              )}

              {botProfile && (
                <div className="mt-3 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={botProfile.avatarUrl}
                        alt={botProfile.displayName}
                        className="w-11 h-11 rounded-full border-2 site-ink-border object-cover shrink-0 bg-[#5865F2]"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-extrabold text-sm text-zinc-900 dark:text-zinc-100 truncate">
                            {botProfile.displayName}
                          </span>
                          <span className="inline-flex items-center gap-1 bg-[#5865F2] text-white text-[10px] font-extrabold px-1.5 py-0.5 rounded uppercase">
                            <Bot className="w-3 h-3" />
                            {botProfile.verified ? 'Verified Bot' : 'Bot'}
                          </span>
                          <span className="inline-flex items-center gap-1 bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 border border-emerald-600/40 text-[10px] font-extrabold px-1.5 py-0.5 rounded uppercase">
                            <CheckCircle2 className="w-3 h-3" />
                            Synced Live
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400 truncate mt-0.5">
                          @{botProfile.tag} · Bot ID: {botProfile.id}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleApplySyncedBotIdentity}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] text-[11px] font-extrabold uppercase hover:opacity-90 shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5 site-accent-text" />
                      Apply Name &amp; Avatar
                    </button>
                  </div>

                  <div className="pt-2 border-t border-zinc-900/10 dark:border-zinc-700/70 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-extrabold uppercase tracking-wider text-zinc-600 dark:text-zinc-300 flex items-center gap-1">
                        <Server className="w-3.5 h-3.5 site-accent-text" />
                        Connected Discord Servers ({botProfile.guildCount})
                      </span>
                      <span className="font-mono text-[10px] text-zinc-500">
                        Source:{' '}
                        {botProfile.tokenSource === 'input'
                          ? 'Entered Token'
                          : botProfile.tokenSource === 'saved_admin'
                          ? 'Saved Admin Token'
                          : 'Server Env Token'}
                      </span>
                    </div>

                    {botProfile.guilds.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {botProfile.guilds.map((g) => (
                          <span
                            key={g.id}
                            className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-zinc-900/20 dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] text-[11px] font-bold text-zinc-800 dark:text-zinc-200"
                            title={`Server ID: ${g.id}`}
                          >
                            {g.iconUrl ? (
                              <img
                                src={g.iconUrl}
                                alt={g.name}
                                className="w-4 h-4 rounded-full object-cover"
                              />
                            ) : (
                              <span className="w-4 h-4 rounded-full bg-zinc-700 text-white text-[9px] flex items-center justify-center font-extrabold">
                                {g.name.slice(0, 1).toUpperCase()}
                              </span>
                            )}
                            <span className="truncate max-w-[160px]">{g.name}</span>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300 font-semibold">
                        This bot is not in any Discord servers yet. Invite the bot to a server
                        shared with your recipients so DMs can be delivered.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider mb-1">
                Recipient Discord User IDs (Comma-Separated Snowflakes)
              </label>
              <input
                type="text"
                value={dmRecipientUserIds}
                onChange={(e) => setDmRecipientUserIds(e.target.value)}
                placeholder="123456789012345678, 987654321098765432"
                className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3.5 py-2 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                Enable Discord Developer Mode → right-click your profile → Copy User ID. Tokens stay
                restricted to verified administrators.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={testing}
                onClick={handleTestPing}
                className="inline-flex items-center gap-2 px-4 py-2.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
              >
                {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                Test Webhook
              </button>
              <button
                type="button"
                disabled={testingDm}
                onClick={handleTestDm}
                className="inline-flex items-center gap-2 px-4 py-2.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
              >
                {testingDm ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <MessageSquare className="w-4 h-4 site-accent-text" />
                )}
                Send Test DM
              </button>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-6 py-2.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 disabled:opacity-50 transition-transform whitespace-nowrap"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Discord Config
            </button>
          </div>
        </form>

        {/* Right: Live Discord Embed Preview + Server Relay Details */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 shadow-[0_6px_0_var(--ink-color)] space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-poster text-2xl font-extrabold uppercase flex items-center gap-2">
                <MessageSquare className="w-5 h-5 site-accent-text" />
                Live Discord Preview
              </h4>
              <span className="text-[11px] font-mono text-zinc-500">Embed Mockup</span>
            </div>

            {/* Discord Dark Surface Mockup */}
            <div className="rounded-xl bg-[#313338] text-[#DBDEE1] p-4 space-y-2.5 font-sans text-xs">
              <div className="flex items-center gap-2.5">
                <div className="relative shrink-0">
                  {previewAvatarUrl ? (
                    <img
                      src={previewAvatarUrl}
                      alt={botUsername || 'Bot Avatar'}
                      className="w-8 h-8 rounded-full object-cover bg-[#5865F2]"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-red-600 flex items-center justify-center text-white font-bold text-[11px]">
                      {botUsername.slice(0, 2).toUpperCase() || 'MB'}
                    </div>
                  )}
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#313338] ${statusDotClass}`}
                    title={`Status: ${effectiveStatus}`}
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-white text-sm truncate">
                      {botUsername || 'Tamil Ulagam Bot'}
                    </span>
                    <span className="bg-[#5865F2] text-white text-[9px] font-bold px-1.5 py-0.5 rounded uppercase shrink-0">
                      APP
                    </span>
                    <span className="text-[10px] text-[#949BA4] shrink-0">Today at 12:00 PM</span>
                  </div>
                  {previewActivityLine && (
                    <p className="text-[10px] text-[#B5BAC1] truncate">{previewActivityLine}</p>
                  )}
                </div>
              </div>

              {mentionRoleId && (
                <p className="text-[#C9CDFB] font-medium">@Role_{mentionRoleId.slice(-4)}</p>
              )}

              <div
                className="bg-[#2B2D31] rounded p-3 space-y-2.5 border border-white/10"
                style={{ boxShadow: `inset 4px 0 0 ${embedColor}` }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <p className="font-bold text-white text-sm">
                      New YouTube Moderator Application
                    </p>
                    <p className="text-[#DBDEE1]/90 leading-relaxed">
                      <strong>Alex Rivera</strong> (@alexstreams) just submitted an application to{' '}
                      <strong>{channelName}</strong>.
                    </p>
                    <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                      <div>
                        <span className="font-bold text-white block">Application ID</span>
                        <span className="font-mono text-[#B5BAC1]">YTMOD-2026-8K4M2P</span>
                      </div>
                      <div>
                        <span className="font-bold text-white block">Role Track</span>
                        <span className="text-[#B5BAC1]">Livestream Moderator</span>
                      </div>
                    </div>
                  </div>

                  {embedThumbnailUrl.trim() && (
                    <img
                      src={embedThumbnailUrl}
                      alt="Embed Thumbnail"
                      className="w-16 h-16 rounded-lg object-cover shrink-0 border border-white/15 bg-[#1E1F22]"
                    />
                  )}
                </div>

                {embedImageUrl.trim() && (
                  <div className="pt-1">
                    <img
                      src={embedImageUrl}
                      alt="Embed Banner"
                      className="w-full max-h-44 rounded-lg object-cover border border-white/15 bg-[#1E1F22]"
                    />
                  </div>
                )}

                <p className="text-[10px] text-[#949BA4] pt-1 border-t border-white/10">
                  {channelName} · New Application
                </p>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 space-y-3 text-xs">
            <p className="font-bold uppercase tracking-wider site-accent-text flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              Server Relay Readiness
            </p>
            <div className="space-y-2 text-zinc-700 dark:text-zinc-300">
              <p className="flex items-center justify-between gap-2">
                <span>Webhook Relay:</span>
                <strong className="font-mono flex items-center gap-1">
                  {relayInfo?.webhookSource === 'admin_runtime' ||
                  relayInfo?.webhookSource === 'firestore' ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Saved in Admin
                    </>
                  ) : relayInfo?.webhookSource === 'host_env' || (enabled && webhookUrl) ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Active
                    </>
                  ) : webhookUrl ? (
                    'Saved (Off)'
                  ) : (
                    'Not Set'
                  )}
                </strong>
              </p>
              <p className="flex items-center justify-between gap-2">
                <span>Discord Bot Token:</span>
                <strong className="font-mono flex items-center gap-1">
                  {relayInfo?.botTokenSource === 'admin_runtime' ||
                  relayInfo?.botTokenSource === 'firestore' ||
                  botToken.trim() ||
                  relayInfo?.firestoreBotTokenConfigured ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Saved in Admin
                    </>
                  ) : relayInfo?.botTokenSource === 'host_env' ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Active
                    </>
                  ) : (
                    'Not Set'
                  )}
                </strong>
              </p>
              <p className="flex items-center justify-between gap-2">
                <span>Synced Discord Bot Profile:</span>
                <strong className="font-mono flex items-center gap-1">
                  {botProfile ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> @{botProfile.tag} (
                      {botProfile.guildCount} srv)
                    </>
                  ) : syncingBot ? (
                    'Syncing...'
                  ) : (
                    'Awaiting Token Sync'
                  )}
                </strong>
              </p>
              <p className="flex items-center justify-between gap-2">
                <span>Custom Embed Images:</span>
                <strong className="font-mono">
                  {embedImageUrl.trim() || embedThumbnailUrl.trim()
                    ? [
                        embedThumbnailUrl.trim() ? 'Thumbnail' : '',
                        embedImageUrl.trim() ? 'Banner' : '',
                      ]
                        .filter(Boolean)
                        .join(' + ')
                    : 'None Set'}
                </strong>
              </p>
              <p className="flex items-center justify-between gap-2">
                <span>Webhook Relay Memory:</span>
                <strong className="font-mono">
                  {relayInfo?.relayWarm ? 'Active in Memory' : 'Saves on Next Sync'}
                </strong>
              </p>
              <p className="flex items-center justify-between gap-2">
                <span>DM Bot Relay Memory:</span>
                <strong className="font-mono">
                  {relayInfo?.dmRelayWarm ? 'Active in Memory' : 'Not Active'}
                </strong>
              </p>
              <p className="flex items-center justify-between gap-2">
                <span>Env Fallback (`DISCORD_WEBHOOK_URL`):</span>
                <strong className="font-mono flex items-center gap-1">
                  {relayInfo?.envConfigured ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Configured
                    </>
                  ) : (
                    'Optional / Unset'
                  )}
                </strong>
              </p>
              <p className="flex items-center justify-between gap-2">
                <span>Env Fallback (`DISCORD_BOT_TOKEN`):</span>
                <strong className="font-mono flex items-center gap-1">
                  {relayInfo?.dmBotEnvConfigured ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Configured
                    </>
                  ) : (
                    'Optional / Unset'
                  )}
                </strong>
              </p>
            </div>
          </div>
        </div>
      </div>

      <CustomDiscordChannelCard
        channelName={channelName}
        defaultEmbedColor={embedColor}
        botUsername={botUsername}
        botAvatarUrl={previewAvatarUrl}
        botTokenOverride={botToken}
      />

      <CustomDiscordDmCard
        channelName={channelName}
        defaultEmbedColor={embedColor}
        botUsername={botUsername}
        botAvatarUrl={previewAvatarUrl}
        botTokenOverride={botToken}
      />
    </div>
  );
};
