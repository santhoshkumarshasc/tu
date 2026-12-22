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
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { RuntimeEnvKey, RuntimeEnvVarStatus } from '../../types';
import {
  applyAdminEnvConfig,
  clearAdminEnvConfigKey,
  fetchAdminEnvConfig,
  type AdminEnvConfigResponse,
} from '../../services/firestoreService';

interface LiveEnvConfigCardProps {
  onEnvUpdated?: (response: AdminEnvConfigResponse, action: 'apply' | 'reset') => void;
}

function generateSecureHexSecret(bytes = 24): string {
  const buffer = new Uint8Array(bytes);
  window.crypto.getRandomValues(buffer);
  return Array.from(buffer, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const LiveEnvConfigCard: React.FC<LiveEnvConfigCardProps> = ({ onEnvUpdated }) => {
  const [vars, setVars] = useState<RuntimeEnvVarStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [drafts, setDrafts] = useState<Partial<Record<RuntimeEnvKey, string>>>({});
  const [revealed, setRevealed] = useState<Partial<Record<RuntimeEnvKey, boolean>>>({});
  const [savingKey, setSavingKey] = useState<RuntimeEnvKey | 'all' | null>(null);
  const [clearingKey, setClearingKey] = useState<RuntimeEnvKey | null>(null);
  const [autoConnectBot, setAutoConnectBot] = useState(true);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadConfig = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setLoading(true);
    setNotice(null);
    try {
      const data = await fetchAdminEnvConfig();
      setVars(data.vars || []);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load live environment config.',
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig(false);
  }, [loadConfig]);

  const setDraft = (key: RuntimeEnvKey, value: string) => {
    setDrafts((prev) => ({ ...prev, [key]: value }));
  };

  const toggleReveal = (key: RuntimeEnvKey) => {
    setRevealed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleApplyKeys = async (keys: RuntimeEnvKey[]) => {
    const payload: Partial<Record<RuntimeEnvKey, string>> = {};
    for (const key of keys) {
      const val = (drafts[key] || '').trim();
      if (val) payload[key] = val;
    }
    const entries = Object.keys(payload) as RuntimeEnvKey[];
    if (entries.length === 0) {
      setNotice({
        type: 'error',
        text: 'Enter a value before applying.',
      });
      return;
    }

    setSavingKey(entries.length === 1 ? entries[0] : 'all');
    setNotice(null);
    try {
      const res = await applyAdminEnvConfig(payload, autoConnectBot);
      setVars(res.vars || []);
      setDrafts((prev) => {
        const next = { ...prev };
        for (const k of entries) delete next[k];
        return next;
      });
      if (res.botConnectError) {
        setNotice({
          type: 'error',
          text: `Applied ${entries.join(', ')}, but Discord Bot could not connect: ${res.botConnectError}`,
        });
      } else {
        setNotice({
          type: 'success',
          text: `Applied ${entries.join(', ')} live in server memory — no restart needed.`,
        });
      }
      onEnvUpdated?.(res, 'apply');
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to apply environment variable.',
      });
    } finally {
      setSavingKey(null);
    }
  };

  const handleResetOverride = async (key: RuntimeEnvKey) => {
    setClearingKey(key);
    setNotice(null);
    try {
      const res = await clearAdminEnvConfigKey(key);
      setVars(res.vars || []);
      setNotice({
        type: 'success',
        text: `Cleared live override for ${key}. Server reverted to host environment or saved default.`,
      });
      onEnvUpdated?.(res, 'reset');
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : `Failed to reset ${key}.`,
      });
    } finally {
      setClearingKey(null);
    }
  };

  const configuredCount = vars.filter((v) => v.configured).length;
  const enteredKeys = vars
    .map((v) => v.key)
    .filter((key) => Boolean((drafts[key] || '').trim()));

  return (
    <section
      id="live-env-config"
      className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-600 site-card-radius p-5 sm:p-6 shadow-[0_6px_0_var(--ink-color)] space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-zinc-900/15 dark:border-zinc-700">
        <div className="space-y-1 max-w-2xl">
          <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase flex items-center gap-2.5">
            <KeyRound className="w-6 h-6 site-accent-text shrink-0" />
            Live Environment &amp; Runtime Config
          </h3>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400">
            Update Discord Bot, OAuth, Guild, Webhook, Minecraft Plugin Secret, and Public App URL
            in real time without restarting the server.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 site-surface-bg dark:bg-[#241A1F] text-xs font-extrabold uppercase font-mono tabular-nums">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            {configuredCount}/{vars.length || 7} Configured
          </span>
          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => void loadConfig(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#241A1F] text-xs font-extrabold uppercase hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            disabled={enteredKeys.length === 0 || savingKey !== null}
            onClick={() => void handleApplyKeys(enteredKeys)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white shadow-[0_2px_0_var(--ink-color)] hover:-translate-y-0.5 disabled:opacity-50 transition-transform"
          >
            {savingKey === 'all' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Zap className="w-3.5 h-3.5" />
            )}
            Apply All ({enteredKeys.length})
          </button>
        </div>
      </div>

      <div className="site-btn-radius border border-emerald-700/30 bg-emerald-50/70 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs text-emerald-950 dark:text-emerald-100 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 text-emerald-700 dark:text-emerald-300 shrink-0 mt-0.5" />
          <span>
            Overrides apply <strong>instantly in server memory</strong> and are never written to
            plaintext files. For values to persist across server restarts or redeployments, also
            save them in your hosting environment secrets (or save your Bot Token &amp; Webhook in
            the form below).
          </span>
        </div>
        <label className="inline-flex items-center gap-2 font-bold cursor-pointer select-none shrink-0">
          <input
            type="checkbox"
            checked={autoConnectBot}
            onChange={(e) => setAutoConnectBot(e.target.checked)}
            className="w-4 h-4 accent-emerald-700"
          />
          Auto-connect bot on token apply
        </label>
      </div>

      {notice && (
        <div
          className={`site-btn-radius border-2 px-4 py-2.5 text-xs font-bold flex items-center justify-between gap-3 ${
            notice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-600 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/60 border-rose-600 text-rose-900 dark:text-rose-200'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div className="py-10 text-center text-xs font-bold text-zinc-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading live environment status…
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {vars.map((envVar) => {
            const draft = drafts[envVar.key] || '';
            const isRevealed = Boolean(revealed[envVar.key]);
            const isSaving = savingKey === envVar.key || savingKey === 'all';
            const isClearing = clearingKey === envVar.key;
            const badgeClass =
              envVar.source === 'admin_runtime'
                ? 'bg-sky-100 text-sky-900 border-sky-400 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-700'
                : envVar.source === 'host_env'
                ? 'bg-emerald-100 text-emerald-900 border-emerald-400 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-700'
                : 'bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700';
            const badgeLabel =
              envVar.source === 'admin_runtime'
                ? 'Admin Live'
                : envVar.source === 'host_env'
                ? 'Host Env'
                : 'Unset';

            return (
              <div
                key={envVar.key}
                className="site-btn-radius border-2 border-zinc-900/15 dark:border-zinc-700 site-surface-bg dark:bg-[#241A1F] p-4 space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-zinc-900 dark:text-zinc-100">
                        {envVar.label}
                      </p>
                      <p className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                        {envVar.key}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-extrabold uppercase tracking-wide shrink-0 ${badgeClass}`}
                    >
                      {badgeLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-snug">
                    {envVar.description}
                  </p>
                  {envVar.configured && envVar.preview && (
                    <p className="text-[10px] font-mono text-zinc-700 dark:text-zinc-300 truncate bg-white/80 dark:bg-[#1B1317] px-2 py-1 rounded border border-zinc-900/10 dark:border-zinc-700">
                      Active: {envVar.preview}
                    </p>
                  )}
                </div>

                <div className="space-y-2 pt-1">
                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1 min-w-0">
                      <input
                        type={envVar.isSecret && !isRevealed ? 'password' : 'text'}
                        value={draft}
                        onChange={(e) => setDraft(envVar.key, e.target.value)}
                        placeholder={envVar.placeholder}
                        autoComplete="off"
                        className="w-full site-btn-radius border-2 site-ink-border dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-1.5 pr-9 text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                      {envVar.isSecret && (
                        <button
                          type="button"
                          onClick={() => toggleReveal(envVar.key)}
                          aria-label={isRevealed ? `Hide ${envVar.label}` : `Show ${envVar.label}`}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                        >
                          {isRevealed ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={!draft.trim() || savingKey !== null}
                      onClick={() => void handleApplyKeys([envVar.key])}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 site-btn-radius site-accent-bg border-2 site-ink-border text-[11px] font-extrabold uppercase text-white disabled:opacity-40 shrink-0"
                    >
                      {isSaving ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Save className="w-3 h-3" />
                      )}
                      Apply
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {envVar.key === 'APP_URL' && typeof window !== 'undefined' && (
                        <button
                          type="button"
                          onClick={() => setDraft('APP_URL', window.location.origin)}
                          className="inline-flex items-center gap-1 text-[10px] font-bold site-accent-text hover:underline"
                        >
                          <Globe className="w-3 h-3" />
                          Use Current Origin
                        </button>
                      )}
                      {envVar.key === 'MINECRAFT_PLUGIN_SECRET' && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = generateSecureHexSecret(24);
                            setDraft('MINECRAFT_PLUGIN_SECRET', next);
                            setRevealed((prev) => ({ ...prev, MINECRAFT_PLUGIN_SECRET: true }));
                          }}
                          className="inline-flex items-center gap-1 text-[10px] font-bold site-accent-text hover:underline"
                        >
                          <Sparkles className="w-3 h-3" />
                          Generate Secret
                        </button>
                      )}
                    </div>

                    {envVar.source === 'admin_runtime' && (
                      <button
                        type="button"
                        disabled={isClearing}
                        onClick={() => void handleResetOverride(envVar.key)}
                        className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700 dark:text-rose-300 hover:underline disabled:opacity-50"
                      >
                        {isClearing ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3 h-3" />
                        )}
                        Reset Override
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
