import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Loader2,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import { auth } from '../../firebase';

export interface PollAlertConfigView {
  enabled: boolean;
  deliveryMethod: 'webhook' | 'channel' | 'both';
  webhookUrlConfigured: boolean;
  webhookUrlPreview: string;
  channelId: string;
  botUsername: string;
  avatarUrl: string;
  mentionRoleId: string;
  embedColor: string;
  mode: 'embed_and_text' | 'embed' | 'plain';
  notifyOnNewPoll: boolean;
  notifyOnVote: boolean;
  notifyOnReset: boolean;
  voteTextTemplate: string;
  newPollTextTemplate: string;
  embedTitleTemplate: string;
  updatedAt: string | null;
  lastAlertStatus: {
    attemptedAt: string;
    eventType: 'vote' | 'new_poll' | 'reset' | 'test';
    pollTitle: string;
    channelAttempted: boolean;
    channelOk: boolean | null;
    channelError?: string;
    webhookAttempted: boolean;
    webhookOk: boolean | null;
    webhookError?: string;
    overallOk: boolean;
  } | null;
}

export async function announceNewPollToDiscord(payload: {
  pollId?: string;
  slug?: string;
  question: string;
  options: string[];
  isUpdate?: boolean;
  updateNote?: string;
}): Promise<void> {
  const caller = auth.currentUser;
  if (!caller) return;
  try {
    const token = await caller.getIdToken();
    await fetch('/api/admin/polls/discord-config/announce', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-fatal background announcement
  }
}

export const PollDiscordAlertCard: React.FC = () => {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [botTokenConfigured, setBotTokenConfigured] = useState(false);
  const [config, setConfig] = useState<PollAlertConfigView | null>(null);
  const [webhookInput, setWebhookInput] = useState('');
  const [showWebhook, setShowWebhook] = useState(false);
  const [clearWebhookPending, setClearWebhookPending] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [enabled, setEnabled] = useState(false);
  const [deliveryMethod, setDeliveryMethod] = useState<'webhook' | 'channel' | 'both'>('webhook');
  const [channelId, setChannelId] = useState('');
  const [botUsername, setBotUsername] = useState('Tamil Ulagam Polls');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [mentionRoleId, setMentionRoleId] = useState('');
  const [embedColor, setEmbedColor] = useState('#22C55E');
  const [mode, setMode] = useState<'embed_and_text' | 'embed' | 'plain'>('embed_and_text');
  const [notifyOnNewPoll, setNotifyOnNewPoll] = useState(true);
  const [notifyOnVote, setNotifyOnVote] = useState(true);
  const [notifyOnReset, setNotifyOnReset] = useState(false);
  const [voteTextTemplate, setVoteTextTemplate] = useState(
    '{ACTION}: **{OPTION}** on *{POLL}* ({TOTAL} total votes)'
  );
  const [newPollTextTemplate, setNewPollTextTemplate] = useState(
    '{MENTION} New community poll is live: **{POLL}** — vote now!'
  );
  const [embedTitleTemplate, setEmbedTitleTemplate] = useState('📊 Live Poll Vote — {POLL}');

  const hydrateFromServer = useCallback((cfg: PollAlertConfigView, hasBotToken: boolean) => {
    setConfig(cfg);
    setBotTokenConfigured(hasBotToken);
    setEnabled(cfg.enabled);
    setDeliveryMethod(cfg.deliveryMethod);
    setChannelId(cfg.channelId || '');
    setBotUsername(cfg.botUsername || 'Tamil Ulagam Polls');
    setAvatarUrl(cfg.avatarUrl || '');
    setMentionRoleId(cfg.mentionRoleId || '');
    setEmbedColor(cfg.embedColor || '#22C55E');
    setMode(cfg.mode || 'embed_and_text');
    setNotifyOnNewPoll(cfg.notifyOnNewPoll);
    setNotifyOnVote(cfg.notifyOnVote);
    setNotifyOnReset(cfg.notifyOnReset);
    setVoteTextTemplate(cfg.voteTextTemplate || '{ACTION}: **{OPTION}** on *{POLL}* ({TOTAL} total votes)');
    setNewPollTextTemplate(
      cfg.newPollTextTemplate || '{MENTION} New community poll is live: **{POLL}** — vote now!'
    );
    setEmbedTitleTemplate(cfg.embedTitleTemplate || '📊 Live Poll Vote — {POLL}');
  }, []);

  const loadConfig = useCallback(async () => {
    const caller = auth.currentUser;
    if (!caller) return;
    setLoading(true);
    try {
      const token = await caller.getIdToken();
      const resp = await fetch('/api/admin/polls/discord-config', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        config?: PollAlertConfigView;
        botTokenConfigured?: boolean;
        error?: string;
      };
      if (!resp.ok || !json.ok || !json.config) {
        throw new Error(json.error || 'Could not load Poll Alert Discord config.');
      }
      hydrateFromServer(json.config, Boolean(json.botTokenConfigured));
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not load Poll Alert Discord config.',
      });
    } finally {
      setLoading(false);
    }
  }, [hydrateFromServer]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleSave = async () => {
    const caller = auth.currentUser;
    if (!caller) return;
    setSaving(true);
    setNotice(null);
    try {
      const token = await caller.getIdToken();
      const resp = await fetch('/api/admin/polls/discord-config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          enabled,
          deliveryMethod,
          ...(webhookInput.trim() ? { webhookUrl: webhookInput.trim() } : {}),
          ...(clearWebhookPending ? { clearWebhookUrl: true } : {}),
          channelId: channelId.trim(),
          botUsername: botUsername.trim() || 'Tamil Ulagam Polls',
          avatarUrl: avatarUrl.trim(),
          mentionRoleId: mentionRoleId.trim(),
          embedColor,
          mode,
          notifyOnNewPoll,
          notifyOnVote,
          notifyOnReset,
          voteTextTemplate: voteTextTemplate.trim(),
          newPollTextTemplate: newPollTextTemplate.trim(),
          embedTitleTemplate: embedTitleTemplate.trim(),
        }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        config?: PollAlertConfigView;
        botTokenConfigured?: boolean;
        error?: string;
      };
      if (!resp.ok || !json.ok || !json.config) {
        throw new Error(json.error || 'Failed to save Poll Alert Discord config.');
      }
      hydrateFromServer(json.config, Boolean(json.botTokenConfigured));
      setWebhookInput('');
      setClearWebhookPending(false);
      setNotice({ type: 'ok', text: 'Separate Poll Alert Discord Config saved!' });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save Poll Alert Discord config.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    const caller = auth.currentUser;
    if (!caller) return;
    setTesting(true);
    setNotice(null);
    try {
      const token = await caller.getIdToken();
      const resp = await fetch('/api/admin/polls/discord-config/test', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        message?: string;
        config?: PollAlertConfigView;
        error?: string;
      };
      if (json.config) {
        hydrateFromServer(json.config, botTokenConfigured);
      }
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || 'Test poll alert failed.');
      }
      setNotice({ type: 'ok', text: json.message || 'Test poll alert delivered!' });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Test poll alert failed.',
      });
    } finally {
      setTesting(false);
    }
  };

  const cardClass =
    'bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 sm:p-6 shadow-[0_6px_0_var(--ink-color)]';
  const inputClass =
    'w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2 text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-600';
  const labelClass =
    'block text-[11px] font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300 mb-1';

  const summaryLabel = !enabled
    ? 'Disabled'
    : deliveryMethod === 'both'
      ? 'Webhook + Channel'
      : deliveryMethod === 'channel'
        ? channelId
          ? `Channel #${channelId.slice(-4)}`
          : 'Channel (unset)'
        : config?.webhookUrlConfigured
          ? 'Webhook Active'
          : 'Webhook (unset)';

  return (
    <div className={cardClass} data-testid="poll-discord-alert-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl site-accent-bg border-2 site-ink-border flex items-center justify-center text-white shrink-0">
            <Bell className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-poster text-xl sm:text-2xl font-extrabold uppercase text-zinc-900 dark:text-zinc-100 leading-none">
                Poll Alert Discord Config
              </h3>
              <span
                className={`text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                  enabled
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 border-emerald-400 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                    : 'bg-zinc-100 dark:bg-zinc-800 border-zinc-300 dark:border-zinc-600 text-zinc-600 dark:text-zinc-300'
                }`}
              >
                {summaryLabel}
              </span>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-1">
              Dedicated webhook &amp; channel alerts exclusively for polls — completely separate from recruitment and verification notifications.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-85 shrink-0"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
          {expanded ? 'Hide Config' : 'Configure Alerts'}
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
      </div>

      {expanded && (
        <div className="mt-5 pt-5 border-t border-zinc-900/10 dark:border-zinc-700 space-y-4">
          {notice && (
            <div
              className={`rounded-xl border-2 px-3.5 py-2.5 text-xs font-bold flex items-center gap-2 ${
                notice.type === 'ok'
                  ? 'border-emerald-400 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                  : 'border-rose-400 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200'
              }`}
            >
              {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : null}
              <span>{notice.text}</span>
            </div>
          )}

          {/* Enable + Delivery Mode + Format */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <label className="flex items-center gap-2.5 rounded-xl border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] px-3.5 py-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              <span className="text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100">
                Enable Poll Alerts
              </span>
            </label>

            <div>
              <label className={labelClass}>Delivery Target</label>
              <select
                value={deliveryMethod}
                onChange={(e) =>
                  setDeliveryMethod(e.target.value as 'webhook' | 'channel' | 'both')
                }
                className={inputClass}
              >
                <option value="webhook">Dedicated Webhook Only</option>
                <option value="channel">Bot Channel ID Only</option>
                <option value="both">Both Webhook &amp; Channel</option>
              </select>
            </div>

            <div>
              <label className={labelClass}>Message Format</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as 'embed_and_text' | 'embed' | 'plain')}
                className={inputClass}
              >
                <option value="embed_and_text">Text + Rich Embed</option>
                <option value="embed">Rich Embed Only</option>
                <option value="plain">Plain Text Only</option>
              </select>
            </div>
          </div>

          {/* Dedicated Webhook URL */}
          {(deliveryMethod === 'webhook' || deliveryMethod === 'both') && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                  Dedicated Poll Alert Webhook URL
                </label>
                {config?.webhookUrlConfigured && !clearWebhookPending && (
                  <div className="flex items-center gap-2 text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                    <span>Saved: {config.webhookUrlPreview}</span>
                    <button
                      type="button"
                      onClick={() => setClearWebhookPending(true)}
                      className="cursor-pointer inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-sans font-bold hover:underline"
                    >
                      <Trash2 className="w-3 h-3" /> Clear
                    </button>
                  </div>
                )}
                {clearWebhookPending && (
                  <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                    Will clear saved webhook on Save{' '}
                    <button
                      type="button"
                      onClick={() => setClearWebhookPending(false)}
                      className="underline ml-1 cursor-pointer"
                    >
                      Undo
                    </button>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type={showWebhook ? 'text' : 'password'}
                  value={webhookInput}
                  onChange={(e) => {
                    setWebhookInput(e.target.value);
                    if (e.target.value.trim()) setClearWebhookPending(false);
                  }}
                  placeholder={
                    config?.webhookUrlConfigured
                      ? 'Leave blank to keep saved poll webhook, or paste a new URL'
                      : 'https://discord.com/api/webhooks/...'
                  }
                  className={`${inputClass} font-mono`}
                />
                <button
                  type="button"
                  onClick={() => setShowWebhook((v) => !v)}
                  aria-label={showWebhook ? 'Hide webhook URL' : 'Show webhook URL'}
                  className="cursor-pointer p-2.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-zinc-700 dark:text-zinc-200 shrink-0"
                >
                  {showWebhook ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          {/* Dedicated Channel ID */}
          {(deliveryMethod === 'channel' || deliveryMethod === 'both') && (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[11px] font-extrabold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                  Dedicated Poll Alert Channel ID
                </label>
                <span
                  className={`text-[11px] font-bold ${
                    botTokenConfigured
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {botTokenConfigured
                    ? 'Uses saved Discord Bot Token'
                    : 'Save a Bot Token in Discord tab to post by Channel ID'}
                </span>
              </div>
              <input
                type="text"
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
                placeholder="15–24 digit Discord Channel ID"
                className={`${inputClass} font-mono`}
              />
            </div>
          )}

          {/* Identity & Color */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-4">
              <label className={labelClass}>Poll Bot Display Name</label>
              <input
                type="text"
                maxLength={80}
                value={botUsername}
                onChange={(e) => setBotUsername(e.target.value)}
                placeholder="Tamil Ulagam Polls"
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-4">
              <label className={labelClass}>Ping Role ID (New Poll Only)</label>
              <input
                type="text"
                value={mentionRoleId}
                onChange={(e) => setMentionRoleId(e.target.value)}
                placeholder="Optional 15–24 digit Role ID"
                className={`${inputClass} font-mono`}
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Color</label>
              <input
                type="color"
                value={embedColor}
                onChange={(e) => setEmbedColor(e.target.value)}
                className="h-9 w-full rounded-lg border-2 site-ink-border cursor-pointer bg-white p-0.5"
              />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>Avatar HTTPS</label>
              <input
                type="url"
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="Optional"
                className={inputClass}
              />
            </div>
          </div>

          {/* Event Toggles */}
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyOnNewPoll}
                onChange={(e) => setNotifyOnNewPoll(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              Alert on New Poll Published
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyOnVote}
                onChange={(e) => setNotifyOnVote(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              Alert on Every Vote / Switch
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyOnReset}
                onChange={(e) => setNotifyOnReset(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              Alert on Votes Reset
            </label>
          </div>

          {/* Templates */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>
                Vote Alert Text ({'{ACTION}'}, {'{OPTION}'}, {'{POLL}'}, {'{TOTAL}'}, {'{VOTER}'})
              </label>
              <input
                type="text"
                maxLength={500}
                value={voteTextTemplate}
                onChange={(e) => setVoteTextTemplate(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>
                New Poll Announcement ({'{MENTION}'}, {'{POLL}'}, {'{OPTIONS}'}, {'{URL}'})
              </label>
              <input
                type="text"
                maxLength={500}
                value={newPollTextTemplate}
                onChange={(e) => setNewPollTextTemplate(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="lg:col-span-2">
              <label className={labelClass}>Vote Embed Title Template</label>
              <input
                type="text"
                maxLength={180}
                value={embedTitleTemplate}
                onChange={(e) => setEmbedTitleTemplate(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          {/* Last Status */}
          {config?.lastAlertStatus && (
            <div
              className={`rounded-xl border px-3 py-2 text-[11px] font-semibold ${
                config.lastAlertStatus.overallOk
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                  : 'border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
              }`}
            >
              Last poll alert ({config.lastAlertStatus.eventType.replace('_', ' ')} —{' '}
              <strong>{config.lastAlertStatus.pollTitle || 'Poll'}</strong>):{' '}
              {config.lastAlertStatus.overallOk
                ? 'Delivered successfully'
                : [
                    config.lastAlertStatus.channelAttempted && !config.lastAlertStatus.channelOk
                      ? `Channel: ${config.lastAlertStatus.channelError || 'failed'}`
                      : '',
                    config.lastAlertStatus.webhookAttempted && !config.lastAlertStatus.webhookOk
                      ? `Webhook: ${config.lastAlertStatus.webhookError || 'failed'}`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Delivery failed'}
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              disabled={testing || saving}
              onClick={() => void handleTest()}
              className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase text-zinc-900 dark:text-zinc-100 hover:opacity-85 disabled:opacity-50"
            >
              {testing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5 site-accent-text" />
              )}
              Test Poll Alert
            </button>

            <button
              type="button"
              disabled={saving || testing}
              onClick={() => void handleSave()}
              className="cursor-pointer inline-flex items-center gap-1.5 px-5 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 transition-transform disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save Poll Alert Config
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
