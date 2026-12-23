import React, { useState } from 'react';
import {
  CheckCircle2,
  Hash,
  Loader2,
  Megaphone,
  Plus,
  Send,
  Trash2,
} from 'lucide-react';
import {
  fetchDiscordGuildChannels,
  sendCustomDiscordChannelMessage,
  type DiscordChannelGuildOption,
  type DiscordGuildChannelOption,
} from '../../services/firestoreService';
import { loadCustomPortalMedia } from '../../utils/imageUpload';
import { ImageUploadField } from '../ImageUploadField';

interface EmbedFieldDraft {
  id: string;
  name: string;
  value: string;
  inline: boolean;
}

interface CustomDiscordChannelCardProps {
  channelName: string;
  defaultEmbedColor: string;
  botUsername: string;
  botAvatarUrl: string;
  botTokenOverride?: string;
}

function appendChannelId(currentRaw: string, newId: string): string {
  const existing = currentRaw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (existing.includes(newId)) {
    return existing.filter((id) => id !== newId).join(', ');
  }
  if (existing.length >= 5) return existing.join(', ');
  return [...existing, newId].join(', ');
}

export const CustomDiscordChannelCard: React.FC<CustomDiscordChannelCardProps> = ({
  channelName,
  defaultEmbedColor,
  botUsername,
  botAvatarUrl,
  botTokenOverride,
}) => {
  const [channelIds, setChannelIds] = useState('');
  const [mode, setMode] = useState<'embed_and_text' | 'embed' | 'plain'>('embed_and_text');
  const [mentionType, setMentionType] = useState<'none' | 'everyone' | 'here' | 'role'>('none');
  const [mentionRoleId, setMentionRoleId] = useState('');
  const [textContent, setTextContent] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [fields, setFields] = useState<EmbedFieldDraft[]>([]);
  const [embedColor, setEmbedColor] = useState(defaultEmbedColor || '#15803D');
  const [footerText, setFooterText] = useState('');
  const [includeBanner, setIncludeBanner] = useState(false);
  const [customThumbnailUrl, setCustomThumbnailUrl] = useState('');
  const [customImageUrl, setCustomImageUrl] = useState('');
  const [previewThumbFailed, setPreviewThumbFailed] = useState(false);
  const [previewBannerFailed, setPreviewBannerFailed] = useState(false);

  const [guilds, setGuilds] = useState<DiscordChannelGuildOption[]>([]);
  const [selectedGuildId, setSelectedGuildId] = useState('');
  const [channels, setChannels] = useState<DiscordGuildChannelOption[] | null>(null);
  const [loadingChannels, setLoadingChannels] = useState(false);

  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleLoadChannels = async (overrideGuildId?: string) => {
    setLoadingChannels(true);
    setFeedback(null);
    try {
      const result = await fetchDiscordGuildChannels({
        guildId: overrideGuildId || selectedGuildId || undefined,
        botToken: botTokenOverride?.trim() || undefined,
      });
      setGuilds(result.guilds);
      setSelectedGuildId(result.activeGuildId);
      setChannels(result.channels);
      if (result.channels.length > 0 && !channelIds.trim()) {
        setChannelIds(result.channels[0].id);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load Discord server channels.',
      });
    } finally {
      setLoadingChannels(false);
    }
  };

  const handleAddField = () => {
    if (fields.length >= 8) return;
    setFields((prev) => [
      ...prev,
      {
        id: `fld-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: '',
        value: '',
        inline: true,
      },
    ]);
  };

  const handleUpdateField = (
    id: string,
    patch: Partial<Pick<EmbedFieldDraft, 'name' | 'value' | 'inline'>>
  ) => {
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const handleRemoveField = (id: string) => {
    setFields((prev) => prev.filter((f) => f.id !== id));
  };

  const cleanFields = fields
    .map((f) => ({ name: f.name.trim(), value: f.value.trim(), inline: f.inline }))
    .filter((f) => f.name && f.value);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!channelIds.trim()) {
      setFeedback({ type: 'error', text: 'Select or enter at least one Discord Channel ID.' });
      return;
    }
    if (mentionType === 'role' && !/^\d{15,24}$/.test(mentionRoleId.trim())) {
      setFeedback({
        type: 'error',
        text: 'Enter a valid 15–24 digit Role Snowflake ID for Role Mention.',
      });
      return;
    }

    const hasTopText = Boolean(textContent.trim());
    const hasEmbedBody = Boolean(title.trim() || description.trim() || cleanFields.length > 0);
    if (mode === 'plain' && !hasTopText && !title.trim()) {
      setFeedback({ type: 'error', text: 'Enter message text to post in Plain Text mode.' });
      return;
    }
    if (mode === 'embed' && !hasEmbedBody) {
      setFeedback({
        type: 'error',
        text: 'Enter an embed title, description, or at least one field.',
      });
      return;
    }
    if (mode === 'embed_and_text' && !hasTopText && !hasEmbedBody) {
      setFeedback({
        type: 'error',
        text: 'Enter top message text or embed content before posting.',
      });
      return;
    }

    setSending(true);
    try {
      const result = await sendCustomDiscordChannelMessage({
        channelIds: channelIds.trim(),
        mode,
        textContent: textContent.trim(),
        mentionType,
        mentionRoleId: mentionType === 'role' ? mentionRoleId.trim() : '',
        title: title.trim(),
        description: description.trim(),
        embedColor,
        fields: mode === 'plain' ? [] : cleanFields,
        footerText: footerText.trim(),
        includeBanner,
        embedThumbnailUrl: mode !== 'plain' ? customThumbnailUrl.trim() || undefined : undefined,
        embedImageUrl: mode !== 'plain' ? customImageUrl.trim() || undefined : undefined,
        botToken: botTokenOverride?.trim() || undefined,
        channelName,
      });
      setFeedback({ type: 'success', text: result.message });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to post custom Discord channel message.',
      });
    } finally {
      setSending(false);
    }
  };

  const savedMedia = loadCustomPortalMedia();
  const showTextModule = mode === 'embed_and_text' || mode === 'plain';
  const showEmbedModule = mode === 'embed_and_text' || mode === 'embed';

  const mentionChip =
    mentionType === 'everyone'
      ? '@everyone'
      : mentionType === 'here'
        ? '@here'
        : mentionType === 'role'
          ? `@Role(${mentionRoleId.trim() || 'RoleID'})`
          : '';

  const firstSelectedChannel = channelIds
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .find(Boolean);
  const matchedChannelName =
    channels?.find((c) => c.id === firstSelectedChannel)?.name ||
    (firstSelectedChannel ? `channel-${firstSelectedChannel.slice(-4)}` : 'announcements');

  const effectiveEmbedTitle = title.trim();
  const effectiveEmbedDesc =
    description.trim() ||
    (mode === 'embed' ? 'Your custom rich embed description will preview here...' : '');
  const effectiveFooter = footerText.trim() || `${channelName} · Announcement`;
  const effectiveThumbnailUrl = showEmbedModule
    ? customThumbnailUrl.trim() || (includeBanner ? savedMedia.discordEmbedThumbnailUrl || '' : '')
    : '';
  const effectiveBannerUrl = showEmbedModule
    ? customImageUrl.trim() || (includeBanner ? savedMedia.discordEmbedBannerUrl || '' : '')
    : '';

  return (
    <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 sm:p-6 shadow-[0_6px_0_var(--ink-color)] space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] site-accent-text">
            Channel Broadcast Module
          </p>
          <h4 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase leading-none mt-0.5 flex items-center gap-2">
            <Megaphone className="w-5 h-5 site-accent-text" />
            Custom Embed &amp; Text in Discord Channel
          </h4>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
            Publish announcements, top message pings, and custom rich embeds from your Discord Bot directly into 1–5 server channels.
          </p>
        </div>

        <button
          type="button"
          disabled={loadingChannels}
          onClick={() => void handleLoadChannels()}
          className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-zinc-50 dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
        >
          {loadingChannels ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Hash className="w-3.5 h-3.5 site-accent-text" />
          )}
          Load Server Channels
        </button>
      </div>

      {channels && (
        <div className="rounded-xl border-2 site-ink-border/20 dark:border-zinc-700 bg-zinc-50 dark:bg-[#241A1F] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
              Pick Text Channel(s) ({channels.length})
            </span>
            {guilds.length > 1 && (
              <select
                value={selectedGuildId}
                onChange={(e) => {
                  const nextGuild = e.target.value;
                  setSelectedGuildId(nextGuild);
                  void handleLoadChannels(nextGuild);
                }}
                className="rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {guilds.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          {channels.length === 0 ? (
            <p className="text-xs text-zinc-500">
              No text or announcement channels found in this server. Make sure the bot has View Channel permission.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
              {channels.map((ch) => {
                const selected = channelIds
                  .split(/[\s,;]+/)
                  .map((s) => s.trim())
                  .includes(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setChannelIds((prev) => appendChannelId(prev, ch.id))}
                    className={`cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                      selected
                        ? 'site-accent-bg border-emerald-800 text-white'
                        : 'bg-white dark:bg-[#1B1317] border-zinc-300 dark:border-zinc-600 text-zinc-800 dark:text-zinc-200 hover:border-emerald-600'
                    }`}
                  >
                    <Hash className="w-3 h-3 opacity-80" />
                    <span>{ch.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl border-2 px-3.5 py-2.5 text-xs font-bold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'border-emerald-700 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200'
              : 'border-rose-700 bg-rose-50 text-rose-900 dark:bg-rose-950/50 dark:text-rose-200'
          }`}
        >
          {feedback.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form onSubmit={(e) => void handleSend(e)} className="lg:col-span-7 space-y-3.5">
          <div>
            <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200 mb-1">
              Target Discord Channel ID(s) (1–5)
            </label>
            <input
              type="text"
              required
              value={channelIds}
              onChange={(e) => setChannelIds(e.target.value)}
              placeholder="e.g. 123456789012345678 (or click #channel above)"
              className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] px-3.5 py-2 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mr-1">
              Module:
            </span>
            <button
              type="button"
              onClick={() => setMode('embed_and_text')}
              className={`cursor-pointer px-3 py-1.5 site-btn-radius border-2 text-xs font-extrabold uppercase ${
                mode === 'embed_and_text'
                  ? 'site-accent-bg border-emerald-900 text-white'
                  : 'bg-white dark:bg-[#241A1F] site-ink-border dark:border-zinc-600 text-zinc-800 dark:text-zinc-200'
              }`}
            >
              Text + Embed
            </button>
            <button
              type="button"
              onClick={() => setMode('embed')}
              className={`cursor-pointer px-3 py-1.5 site-btn-radius border-2 text-xs font-extrabold uppercase ${
                mode === 'embed'
                  ? 'site-accent-bg border-emerald-900 text-white'
                  : 'bg-white dark:bg-[#241A1F] site-ink-border dark:border-zinc-600 text-zinc-800 dark:text-zinc-200'
              }`}
            >
              Rich Embed Only
            </button>
            <button
              type="button"
              onClick={() => setMode('plain')}
              className={`cursor-pointer px-3 py-1.5 site-btn-radius border-2 text-xs font-extrabold uppercase ${
                mode === 'plain'
                  ? 'site-accent-bg border-emerald-900 text-white'
                  : 'bg-white dark:bg-[#241A1F] site-ink-border dark:border-zinc-600 text-zinc-800 dark:text-zinc-200'
              }`}
            >
              Plain Text Only
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200 mb-1">
                Optional Ping / Mention
              </label>
              <select
                value={mentionType}
                onChange={(e) =>
                  setMentionType(e.target.value as 'none' | 'everyone' | 'here' | 'role')
                }
                className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] px-3 py-2 text-xs font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="none">No Ping</option>
                <option value="everyone">@everyone</option>
                <option value="here">@here</option>
                <option value="role">Specific Role ID</option>
              </select>
            </div>
            {mentionType === 'role' && (
              <div>
                <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200 mb-1">
                  Mention Role ID
                </label>
                <input
                  type="text"
                  value={mentionRoleId}
                  onChange={(e) => setMentionRoleId(e.target.value)}
                  placeholder="15–24 digit Role ID"
                  className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] px-3 py-2 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            )}
          </div>

          {showTextModule && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200">
                  {mode === 'embed_and_text'
                    ? 'Top Message Text Module (Above Embed)'
                    : 'Channel Message Text'}
                </label>
                <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
                  {textContent.length}/1900
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={1900}
                value={textContent}
                onChange={(e) => setTextContent(e.target.value)}
                placeholder="Write text that appears above the embed (e.g. Server event starts in 15 mins! **Join now!**)"
                className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          )}

          {showEmbedModule && (
            <div className="space-y-3 rounded-xl border-2 site-ink-border/20 dark:border-zinc-700 bg-zinc-50/70 dark:bg-[#241A1F]/70 p-3.5">
              <p className="text-[11px] font-extrabold uppercase tracking-wider site-accent-text">
                Rich Embed Builder
              </p>

              <div>
                <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200 mb-1">
                  Embed Title
                </label>
                <input
                  type="text"
                  maxLength={256}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={`Announcement — ${channelName}`}
                  className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200">
                    Embed Description
                  </label>
                  <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
                    {description.length}/2000
                  </span>
                </div>
                <textarea
                  rows={4}
                  maxLength={2000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Write rich embed body text (**bold**, *italic*, [links](https://...), bullet lists)..."
                  className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              {/* Optional Embed Fields */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200">
                    Embed Fields ({fields.length}/8)
                  </span>
                  <button
                    type="button"
                    disabled={fields.length >= 8}
                    onClick={handleAddField}
                    className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-[11px] font-extrabold uppercase hover:border-emerald-600 disabled:opacity-50"
                  >
                    <Plus className="w-3 h-3" />
                    Add Field
                  </button>
                </div>

                {fields.map((fld) => (
                  <div
                    key={fld.id}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white dark:bg-[#1B1317] p-2 rounded-lg border border-zinc-200 dark:border-zinc-700"
                  >
                    <input
                      type="text"
                      maxLength={100}
                      value={fld.name}
                      onChange={(e) => handleUpdateField(fld.id, { name: e.target.value })}
                      placeholder="Field title"
                      className="sm:col-span-4 rounded border border-zinc-300 dark:border-zinc-600 bg-transparent px-2.5 py-1.5 text-xs font-bold"
                    />
                    <input
                      type="text"
                      maxLength={500}
                      value={fld.value}
                      onChange={(e) => handleUpdateField(fld.id, { value: e.target.value })}
                      placeholder="Field value"
                      className="sm:col-span-5 rounded border border-zinc-300 dark:border-zinc-600 bg-transparent px-2.5 py-1.5 text-xs"
                    />
                    <label className="sm:col-span-2 inline-flex items-center gap-1.5 text-[11px] font-bold cursor-pointer justify-center">
                      <input
                        type="checkbox"
                        checked={fld.inline}
                        onChange={(e) => handleUpdateField(fld.id, { inline: e.target.checked })}
                        className="w-3.5 h-3.5 accent-emerald-700"
                      />
                      Inline
                    </label>
                    <button
                      type="button"
                      onClick={() => handleRemoveField(fld.id)}
                      aria-label="Remove field"
                      className="sm:col-span-1 cursor-pointer inline-flex items-center justify-center p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200 mb-1">
                    Footer Text (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={footerText}
                    onChange={(e) => setFooterText(e.target.value)}
                    placeholder={`${channelName} · Announcement`}
                    className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div className="flex items-end gap-3">
                  <div>
                    <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200 mb-1">
                      Color
                    </label>
                    <input
                      type="color"
                      value={embedColor}
                      onChange={(e) => setEmbedColor(e.target.value)}
                      className="h-9 w-14 rounded-lg border-2 site-ink-border cursor-pointer bg-white p-0.5"
                    />
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-700 dark:text-zinc-300 pb-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeBanner}
                      onChange={(e) => setIncludeBanner(e.target.checked)}
                      className="w-4 h-4 accent-emerald-700"
                    />
                    Fallback to saved images
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-xl border border-zinc-900/15 dark:border-zinc-700 bg-white dark:bg-[#1B1317] p-3">
                <ImageUploadField
                  label="Custom Thumbnail (Corner Icon)"
                  value={customThumbnailUrl}
                  onChange={(url) => {
                    setPreviewThumbFailed(false);
                    setCustomThumbnailUrl(url);
                  }}
                  placeholder="Upload image or paste https:// URL..."
                  previewShape="square"
                  compact
                  compressOptions={{
                    maxWidth: 256,
                    maxHeight: 256,
                    quality: 0.88,
                    maxDataUrlLength: 85_000,
                  }}
                />
                <ImageUploadField
                  label="Custom Embed Image (Full Banner)"
                  value={customImageUrl}
                  onChange={(url) => {
                    setPreviewBannerFailed(false);
                    setCustomImageUrl(url);
                  }}
                  placeholder="Upload banner or paste https:// URL..."
                  previewShape="banner"
                  compact
                  compressOptions={{
                    maxWidth: 800,
                    maxHeight: 420,
                    quality: 0.84,
                    maxDataUrlLength: 150_000,
                  }}
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={sending || !channelIds.trim()}
            className="cursor-pointer inline-flex items-center gap-2 px-5 py-2.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase tracking-wider text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 disabled:opacity-50 transition-transform"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {sending ? 'Posting to Channel...' : 'Post to Discord Channel'}
          </button>
        </form>

        {/* Live Discord Channel Message Preview */}
        <div className="lg:col-span-5">
          <div className="rounded-xl bg-[#313338] text-[#DBDEE1] p-4 space-y-2.5 font-sans text-xs h-full">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="text-[11px] font-bold text-[#DBDEE1] flex items-center gap-1">
                <Hash className="w-3.5 h-3.5 text-[#949BA4]" />
                {matchedChannelName}
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#949BA4]">
                Channel Preview
              </span>
            </div>

            <div className="flex items-start gap-2.5 pt-1">
              {botAvatarUrl ? (
                <img
                  src={botAvatarUrl}
                  alt={botUsername || 'Bot'}
                  className="w-8 h-8 rounded-full object-cover bg-[#5865F2] shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-[#5865F2] flex items-center justify-center text-white font-bold text-[11px] shrink-0">
                  {(botUsername || 'TU').slice(0, 2).toUpperCase()}
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-white text-sm truncate">
                    {botUsername || 'Tamil Ulagam Bot'}
                  </span>
                  <span className="bg-[#5865F2] text-white text-[9px] font-bold px-1.5 py-0.5 rounded uppercase shrink-0">
                    APP
                  </span>
                  <span className="text-[10px] text-[#949BA4] shrink-0">Now</span>
                </div>

                {(showTextModule || mentionChip) && (
                  <div className="whitespace-pre-wrap break-words text-[#DBDEE1] leading-relaxed">
                    {mentionChip && (
                      <span className="inline-block bg-[#5865F2]/30 text-[#C9CDFB] font-semibold px-1 rounded mr-1">
                        {mentionChip}
                      </span>
                    )}
                    {mode === 'plain' && effectiveEmbedTitle && (
                      <p className="font-bold text-white mt-0.5">{effectiveEmbedTitle}</p>
                    )}
                    <span>
                      {textContent.trim() ||
                        (mode === 'embed_and_text'
                          ? 'Your top message text will appear above the embed...'
                          : mode === 'plain'
                            ? 'Your plain channel message will preview here...'
                            : '')}
                    </span>
                  </div>
                )}

                {showEmbedModule && (
                  <div
                    className="bg-[#2B2D31] rounded p-3 space-y-2 border border-white/10"
                    style={{ boxShadow: `inset 4px 0 0 ${embedColor}` }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        {effectiveEmbedTitle && (
                          <p className="font-bold text-white text-sm break-words">
                            {effectiveEmbedTitle}
                          </p>
                        )}
                        {effectiveEmbedDesc && (
                          <p className="text-[#DBDEE1]/90 whitespace-pre-wrap break-words leading-relaxed">
                            {effectiveEmbedDesc}
                          </p>
                        )}
                      </div>
                      {effectiveThumbnailUrl && !previewThumbFailed && (
                        <img
                          src={effectiveThumbnailUrl}
                          alt="Embed thumbnail preview"
                          referrerPolicy="no-referrer"
                          onError={() => setPreviewThumbFailed(true)}
                          className="w-16 h-16 rounded-lg object-cover shrink-0 border border-white/15 bg-[#1E1F22]"
                        />
                      )}
                    </div>

                    {cleanFields.length > 0 && (
                      <div className="grid grid-cols-12 gap-2 pt-1">
                        {cleanFields.map((fld, idx) => (
                          <div
                            key={`${fld.name}-${idx}`}
                            className={fld.inline ? 'col-span-6' : 'col-span-12'}
                          >
                            <p className="text-[11px] font-bold text-white truncate">{fld.name}</p>
                            <p className="text-[11px] text-[#DBDEE1]/90 break-words">{fld.value}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {effectiveBannerUrl && !previewBannerFailed && (
                      <img
                        src={effectiveBannerUrl}
                        alt="Embed banner preview"
                        referrerPolicy="no-referrer"
                        onError={() => setPreviewBannerFailed(true)}
                        className="w-full max-h-44 rounded-lg object-cover border border-white/15 bg-[#1E1F22]"
                      />
                    )}
                    <p className="text-[10px] text-[#949BA4] pt-1 border-t border-white/10 truncate">
                      {effectiveFooter}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
