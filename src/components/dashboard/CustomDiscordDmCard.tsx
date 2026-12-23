import React, { useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  MessageSquare,
  Send,
  UserPlus,
} from 'lucide-react';
import { auth } from '../../firebase';
import { sendCustomDiscordDm } from '../../services/firestoreService';
import { loadCustomPortalMedia } from '../../utils/imageUpload';
import { ImageUploadField } from '../ImageUploadField';

interface VerifiedDiscordRecipient {
  id: string;
  minecraftName: string;
  discordId: string;
  discordUsername: string;
  discordGlobalName: string;
}

interface CustomDiscordDmCardProps {
  channelName: string;
  defaultEmbedColor: string;
  botUsername: string;
  botAvatarUrl: string;
  botTokenOverride?: string;
}

function appendRecipientId(currentRaw: string, newId: string): string {
  const existing = currentRaw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (existing.includes(newId)) return existing.join(', ');
  if (existing.length >= 10) return existing.join(', ');
  return [...existing, newId].join(', ');
}

export const CustomDiscordDmCard: React.FC<CustomDiscordDmCardProps> = ({
  channelName,
  defaultEmbedColor,
  botUsername,
  botAvatarUrl,
  botTokenOverride,
}) => {
  const [recipientUserIds, setRecipientUserIds] = useState('');
  const [mode, setMode] = useState<'embed' | 'plain'>('embed');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [embedColor, setEmbedColor] = useState(defaultEmbedColor || '#15803D');
  const [footerText, setFooterText] = useState('');
  const [includeBanner, setIncludeBanner] = useState(false);
  const [customThumbnailUrl, setCustomThumbnailUrl] = useState('');
  const [customImageUrl, setCustomImageUrl] = useState('');
  const [previewThumbFailed, setPreviewThumbFailed] = useState(false);
  const [previewBannerFailed, setPreviewBannerFailed] = useState(false);

  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [loadingRecipients, setLoadingRecipients] = useState(false);
  const [verifiedRecipients, setVerifiedRecipients] = useState<VerifiedDiscordRecipient[] | null>(
    null
  );
  const [pickerSearch, setPickerSearch] = useState('');

  const handleLoadVerifiedPlayers = async () => {
    setLoadingRecipients(true);
    setFeedback(null);
    try {
      const caller = auth.currentUser;
      if (!caller) throw new Error('Verified administrator sign-in is required.');
      const token = await caller.getIdToken();
      const resp = await fetch('/api/admin/verification/summary', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        profiles?: VerifiedDiscordRecipient[];
      };
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'Could not load verified Discord players.');
      }
      const discordOnly = (json.profiles || []).filter((p) => /^\d{15,24}$/.test(p.discordId));
      setVerifiedRecipients(discordOnly);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load verified players.',
      });
    } finally {
      setLoadingRecipients(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!recipientUserIds.trim()) {
      setFeedback({ type: 'error', text: 'Enter at least one Discord User ID.' });
      return;
    }
    if (!message.trim()) {
      setFeedback({ type: 'error', text: 'Enter a DM message to send.' });
      return;
    }

    setSending(true);
    try {
      const result = await sendCustomDiscordDm({
        recipientUserIds: recipientUserIds.trim(),
        mode,
        title: title.trim(),
        message: message.trim(),
        embedColor,
        footerText: footerText.trim(),
        includeBanner,
        embedThumbnailUrl: mode === 'embed' ? customThumbnailUrl.trim() || undefined : undefined,
        embedImageUrl: mode === 'embed' ? customImageUrl.trim() || undefined : undefined,
        botToken: botTokenOverride?.trim() || undefined,
        channelName,
      });
      setFeedback({ type: 'success', text: result.message });
      if (result.failedIds.length === 0) {
        setMessage('');
        setTitle('');
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to send custom Discord DM.',
      });
    } finally {
      setSending(false);
    }
  };

  const filteredRecipients = (verifiedRecipients || []).filter((p) => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      p.minecraftName.toLowerCase().includes(q) ||
      p.discordUsername.toLowerCase().includes(q) ||
      p.discordGlobalName.toLowerCase().includes(q) ||
      p.discordId.includes(q)
    );
  });

  const savedMedia = loadCustomPortalMedia();
  const effectiveTitle = title.trim() || (mode === 'embed' ? `Message from ${channelName}` : '');
  const effectiveFooter = footerText.trim() || `${channelName} · Staff Direct Message`;
  const effectiveMessage =
    message.trim() || 'Your custom direct message preview will appear here...';
  const effectiveThumbnailUrl =
    mode === 'embed'
      ? customThumbnailUrl.trim() || (includeBanner ? savedMedia.discordEmbedThumbnailUrl || '' : '')
      : '';
  const effectiveBannerUrl =
    mode === 'embed'
      ? customImageUrl.trim() || (includeBanner ? savedMedia.discordEmbedBannerUrl || '' : '')
      : '';

  return (
    <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 sm:p-6 shadow-[0_6px_0_var(--ink-color)] space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] site-accent-text">
            Direct Bot Messaging
          </p>
          <h4 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase leading-none mt-0.5 flex items-center gap-2">
            <MessageSquare className="w-5 h-5 site-accent-text" />
            Send Custom DM to Discord User
          </h4>
          <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
            Send a custom direct message or rich embed straight from your Discord Bot to up to 10 users.
          </p>
        </div>

        <button
          type="button"
          disabled={loadingRecipients}
          onClick={() => void handleLoadVerifiedPlayers()}
          className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-zinc-50 dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
        >
          {loadingRecipients ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <UserPlus className="w-3.5 h-3.5 site-accent-text" />
          )}
          Pick Verified Player
        </button>
      </div>

      {verifiedRecipients && (
        <div className="rounded-xl border-2 site-ink-border/20 dark:border-zinc-700 bg-zinc-50 dark:bg-[#241A1F] p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
              Verified Discord Players ({verifiedRecipients.length})
            </span>
            <input
              type="search"
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
              placeholder="Filter IGN or @username..."
              className="rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-2.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          {filteredRecipients.length === 0 ? (
            <p className="text-xs text-zinc-500">
              No verified Discord-linked players match your filter. You can still type any numeric Discord User ID below.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
              {filteredRecipients.map((p) => {
                const selected = recipientUserIds.includes(p.discordId);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setRecipientUserIds((prev) => appendRecipientId(prev, p.discordId))}
                    className={`cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                      selected
                        ? 'site-accent-bg border-emerald-800 text-white'
                        : 'bg-white dark:bg-[#1B1317] border-zinc-300 dark:border-zinc-600 text-zinc-800 dark:text-zinc-200 hover:border-emerald-600'
                    }`}
                  >
                    <span>{p.minecraftName}</span>
                    <span className="font-mono opacity-80">@{p.discordUsername}</span>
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
              Recipient Discord User ID(s)
            </label>
            <input
              type="text"
              required
              value={recipientUserIds}
              onChange={(e) => setRecipientUserIds(e.target.value)}
              placeholder="e.g. 123456789012345678, 987654321098765432"
              className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] px-3.5 py-2 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mr-1">
              Format:
            </span>
            <button
              type="button"
              onClick={() => setMode('embed')}
              className={`cursor-pointer px-3 py-1.5 site-btn-radius border-2 text-xs font-extrabold uppercase ${
                mode === 'embed'
                  ? 'site-accent-bg border-emerald-900 text-white'
                  : 'bg-white dark:bg-[#241A1F] site-ink-border dark:border-zinc-600 text-zinc-800 dark:text-zinc-200'
              }`}
            >
              Rich Embed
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
              Plain Text
            </button>
          </div>

          <div>
            <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200 mb-1">
              {mode === 'embed' ? 'Embed Title (Optional)' : 'Heading (Optional)'}
            </label>
            <input
              type="text"
              maxLength={180}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={`Message from ${channelName}`}
              className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] px-3.5 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-800 dark:text-zinc-200">
                Message Content
              </label>
              <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
                {message.length}/1800
              </span>
            </div>
            <textarea
              required
              rows={4}
              maxLength={1800}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your custom Discord DM here (supports **bold**, *italic*, links, and line breaks)..."
              className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {mode === 'embed' && (
            <div className="space-y-3">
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
                    placeholder={`${channelName} · Staff Direct Message`}
                    className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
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

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-xl border border-zinc-900/15 dark:border-zinc-700 bg-zinc-50 dark:bg-[#241A1F] p-3">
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
            disabled={sending || !recipientUserIds.trim() || !message.trim()}
            className="cursor-pointer inline-flex items-center gap-2 px-5 py-2.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase tracking-wider text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 disabled:opacity-50 transition-transform"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {sending ? 'Sending DM...' : 'Send Custom DM'}
          </button>
        </form>

        {/* Live Discord DM Preview */}
        <div className="lg:col-span-5">
          <div className="rounded-xl bg-[#313338] text-[#DBDEE1] p-4 space-y-2.5 font-sans text-xs h-full">
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#949BA4]">
              DM Preview
            </p>
            <div className="flex items-start gap-2.5">
              {botAvatarUrl ? (
                <img
                  src={botAvatarUrl}
                  alt={botUsername || 'Bot'}
                  className="w-8 h-8 rounded-full object-cover bg-[#5865F2] shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-[#5865F2] flex items-center justify-center text-white font-bold text-[11px] shrink-0">
                  {(botUsername || 'MB').slice(0, 2).toUpperCase()}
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

                {mode === 'plain' ? (
                  <div className="whitespace-pre-wrap break-words text-[#DBDEE1] leading-relaxed">
                    {effectiveTitle && (
                      <p className="font-bold text-white mb-1">{effectiveTitle}</p>
                    )}
                    <p>{effectiveMessage}</p>
                  </div>
                ) : (
                  <div
                    className="bg-[#2B2D31] rounded p-3 space-y-2 border border-white/10"
                    style={{ boxShadow: `inset 4px 0 0 ${embedColor}` }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <p className="font-bold text-white text-sm break-words">{effectiveTitle}</p>
                        <p className="text-[#DBDEE1]/90 whitespace-pre-wrap break-words leading-relaxed">
                          {effectiveMessage}
                        </p>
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
