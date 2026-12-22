import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Wand2,
} from 'lucide-react';
import type {
  DiscordBotGatewayState,
  RuntimeEnvKey,
  RuntimeEnvVarStatus,
} from '../../types';
import {
  fetchAdminEnvConfig,
  resetAdminEnvConfigKey,
  updateAdminEnvConfig,
} from '../../services/firestoreService';

interface BotSecretEnvPanelProps {
  onEnvUpdated?: (botGateway?: DiscordBotGatewayState, updatedKeys?: RuntimeEnvKey[]) => void;
}

function generateSecurePluginSecret(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const BotSecretEnvPanel: React.FC<BotSecretEnvPanelProps> = ({ onEnvUpdated }) => {
  const [vars, setVars] = useState<RuntimeEnvVarStatus[]>([]);
  const [drafts, setDrafts] = useState<Partial<Record<RuntimeEnvKey, string>>>({});
  const [revealed, setRevealed] = useState<Partial<Record<RuntimeEnvKey, boolean>>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resettingKey, setResettingKey] = useState<RuntimeEnvKey | null>(null);
  const [autoConnectBot, setAutoConnectBot] = useState(true);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadEnvStatus = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAdminEnvConfig();
      setVars(data.vars);
      if (data.botGateway && onEnvUpdated) {
        onEnvUpdated(data.botGateway);
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load environment status.',
      });
    } finally {
      setLoading(false);
    }
  }, [onEnvUpdated]);

  useEffect(() => {
    void loadEnvStatus();
  }, [loadEnvStatus]);

  const handleDraftChange = (key: RuntimeEnvKey, value: string) => {
    setDrafts((prev) => ({ ...prev, [key]: value }));
  };

  const pendingCount = Object.values(drafts).filter((v) => typeof v === 'string' && v.trim()).length;
  const configuredCount = vars.filter((v) => v.configured).length;

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);

    const payload: Partial<Record<RuntimeEnvKey, string>> = {};
    for (const [k, v] of Object.entries(drafts) as Array<[RuntimeEnvKey, string | undefined]>) {
      if (typeof v === 'string' && v.trim()) {
        payload[k] = v.trim();
      }
    }

    if (Object.keys(payload).length === 0) {
      setNotice({
        type: 'error',
        text: 'Enter at least one new value before applying.',
      });
      return;
    }

    setSaving(true);
    try {
      const result = await updateAdminEnvConfig(payload, autoConnectBot);
      setVars(result.vars);
      setDrafts({});
      setRevealed({});
      if (onEnvUpdated) {
        onEnvUpdated(result.botGateway, result.updatedKeys);
      }
      if (result.botConnectError) {
        setNotice({
          type: 'error',
          text: `Saved ${result.updatedKeys.join(', ')}, but Discord Bot failed to connect: ${result.botConnectError}`,
        });
      } else {
        setNotice({
          type: 'success',
          text: `Applied ${result.updatedKeys.join(', ')} live on the server.${
            result.updatedKeys.includes('DISCORD_BOT_TOKEN') && result.botGateway?.connected
              ? ' Discord Bot connected online.'
              : ''
          }`,
        });
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not apply environment settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetKey = async (key: RuntimeEnvKey) => {
    setNotice(null);
    setResettingKey(key);
    try {
      const result = await resetAdminEnvConfigKey(key);
      setVars(result.vars);
      if (onEnvUpdated) {
        onEnvUpdated(result.botGateway, [key]);
      }
      setNotice({
        type: 'success',
        text: `Cleared runtime override for ${key}.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : `Could not clear ${key}.`,
      });
    } finally {
      setResettingKey(null);
    }
  };

  return (
    <section className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 sm:p-6 shadow-[0_6px_0_var(--ink-color)] space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase flex items-center gap-2.5">
            <KeyRound className="w-6 h-6 site-accent-text" />
            Bot Secret &amp; Env Config
          </h3>
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Configure Discord Bot, OAuth, Webhook, and Minecraft plugin environment values live
            without editing code. Secrets are write-only and never sent back to the browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] text-xs font-extrabold uppercase">
            <ShieldCheck className="w-3.5 h-3.5 site-accent-text" />
            {configuredCount} / {vars.length || 7} Configured
          </span>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadEnvStatus()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="site-btn-radius border-2 border-amber-500/70 bg-amber-50 dark:bg-amber-950/35 px-3.5 py-2.5 text-[11px] font-semibold text-amber-950 dark:text-amber-200">
        Values applied here take effect immediately in server memory (no restart needed). Because
        server containers can restart, also add permanent values under{' '}
        <strong>Settings → Secrets</strong> before publishing.
      </div>

      {notice && (
        <div
          className={`site-btn-radius border-2 px-3.5 py-2.5 text-xs font-bold flex items-center justify-between gap-2 ${
            notice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-600 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-600 text-rose-900 dark:text-rose-200'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline text-[11px]">
            Dismiss
          </button>
        </div>
      )}

      {loading && vars.length === 0 ? (
        <div className="py-6 flex items-center justify-center gap-2 text-xs font-bold text-zinc-500">
          <Loader2 className="w-4 h-4 animate-spin site-accent-text" />
          Loading environment configuration status…
        </div>
      ) : (
        <form onSubmit={handleApply} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {vars.map((item) => {
              const draftVal = drafts[item.key] || '';
              const isRevealed = Boolean(revealed[item.key]);
              const isResetting = resettingKey === item.key;

              return (
                <div
                  key={item.key}
                  className="site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold uppercase tracking-wide text-zinc-900 dark:text-zinc-100">
                        {item.label}
                      </p>
                      <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                        {item.key}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold uppercase border ${
                        item.source === 'admin_runtime'
                          ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 border-emerald-600/40'
                          : item.source === 'host_env'
                          ? 'bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-200 border-sky-600/40'
                          : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-400/50'
                      }`}
                    >
                      {item.configured && <CheckCircle2 className="w-3 h-3" />}
                      {item.source === 'admin_runtime'
                        ? 'Admin Live'
                        : item.source === 'host_env'
                        ? 'Host Secret'
                        : 'Unset'}
                    </span>
                  </div>

                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-snug">
                    {item.description}
                  </p>

                  {item.configured && item.preview && (
                    <p className="text-[11px] font-mono text-zinc-700 dark:text-zinc-300 truncate">
                      Active: <strong>{item.preview}</strong>
                    </p>
                  )}

                  <div className="flex items-center gap-1.5">
                    <input
                      type={item.isSecret && !isRevealed ? 'password' : 'text'}
                      value={draftVal}
                      onChange={(e) => handleDraftChange(item.key, e.target.value)}
                      autoComplete="off"
                      placeholder={
                        item.configured
                          ? 'Leave blank to keep current value, or enter replacement'
                          : item.placeholder
                      }
                      className="flex-1 min-w-0 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-1.5 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />

                    {item.isSecret && (
                      <button
                        type="button"
                        onClick={() =>
                          setRevealed((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                        }
                        aria-label={isRevealed ? `Hide ${item.key}` : `Show ${item.key}`}
                        className="p-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] hover:opacity-90 shrink-0"
                      >
                        {isRevealed ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}

                    {item.key === 'APP_URL' && (
                      <button
                        type="button"
                        onClick={() => handleDraftChange('APP_URL', window.location.origin)}
                        title="Use current app URL"
                        className="p-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] hover:opacity-90 shrink-0"
                      >
                        <Globe className="w-3.5 h-3.5 site-accent-text" />
                      </button>
                    )}

                    {item.key === 'MINECRAFT_PLUGIN_SECRET' && (
                      <button
                        type="button"
                        onClick={() => {
                          handleDraftChange(
                            'MINECRAFT_PLUGIN_SECRET',
                            generateSecurePluginSecret()
                          );
                          setRevealed((prev) => ({ ...prev, MINECRAFT_PLUGIN_SECRET: true }));
                        }}
                        title="Generate random secret"
                        className="p-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] hover:opacity-90 shrink-0"
                      >
                        <Wand2 className="w-3.5 h-3.5 site-accent-text" />
                      </button>
                    )}

                    {item.source === 'admin_runtime' && (
                      <button
                        type="button"
                        disabled={isResetting}
                        onClick={() => void handleResetKey(item.key)}
                        title="Clear admin runtime override"
                        className="p-2 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] text-rose-600 hover:opacity-90 disabled:opacity-50 shrink-0"
                      >
                        {isResetting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoConnectBot}
                onChange={(e) => setAutoConnectBot(e.target.checked)}
                className="w-4 h-4 accent-emerald-700"
              />
              Reconnect Discord Bot immediately when Bot Token is updated
            </label>

            <button
              type="submit"
              disabled={saving || pendingCount === 0}
              className="inline-flex items-center gap-2 px-5 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_3px_0_var(--ink-color)] hover:-translate-y-0.5 disabled:opacity-50 transition-transform"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Apply Env Config{pendingCount > 0 ? ` (${pendingCount})` : ''}
            </button>
          </div>
        </form>
      )}
    </section>
  );
};
