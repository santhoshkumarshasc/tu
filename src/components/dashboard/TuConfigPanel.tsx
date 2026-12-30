import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  KeyRound,
  RefreshCw,
  Save,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
  Wallet,
} from 'lucide-react';
import { auth } from '../../firebase';

type PaymentProvider =
  | 'tu_pay'
  | 'none'
  | 'razorpay'
  | 'stripe'
  | 'paypal'
  | 'cashfree'
  | 'custom_hmac';

type SecretKeyName =
  | 'pluginSigningSecret'
  | 'idCodePepper'
  | 'adminPasswordHash'
  | 'adminSessionSecret'
  | 'paymentWebhookSecret';

type GeneratableSecretKey =
  | 'pluginSigningSecret'
  | 'idCodePepper'
  | 'adminSessionSecret'
  | 'paymentWebhookSecret';

interface SecretStatus {
  configured: boolean;
  source: 'admin_panel' | 'env' | 'unset';
  preview: string;
}

interface RuntimeSettings {
  storeEnabled: boolean;
  defaultCurrency: string;
  cosmeticNoticeText: string;
  paymentProvider: PaymentProvider;
  allowOrdersWhenCheckoutPending: boolean;
  gatewayDisplayName: string;
  gatewayUpiId: string;
  gatewayPayeeName: string;
  gatewayQrImageUrl: string;
  gatewayInstructions: string;
  gatewaySupportNote: string;
  externalCheckoutUrl: string;
  baseApiUrl: string;
  livePollSeconds: number;
  liveStaleSeconds: number;
  idVerifyRateLimitPerMin: number;
  playerCardRateLimitPerMin: number;
  maxFailureAttempts: number;
  storePageTitle: string;
  idPageTitle: string;
  cardPageTitle: string;
  showStoreNav: boolean;
  showCardNav: boolean;
  showIdNav: boolean;
  showLiveStripOnHome: boolean;
}

interface AdminConfigPayload {
  settings: RuntimeSettings;
  checkoutConfigured: boolean;
  secrets: Record<SecretKeyName, SecretStatus>;
  localSaved?: boolean;
  cloudSaved?: boolean;
  cloudWarning?: string;
  savedAt?: string;
}

const SECRET_META: Array<{
  key: SecretKeyName;
  inputField: 'pluginSigningSecret' | 'idCodePepper' | 'adminPassword' | 'adminSessionSecret' | 'paymentWebhookSecret';
  label: string;
  description: string;
  generatable?: GeneratableSecretKey;
  placeholder: string;
}> = [
  {
    key: 'pluginSigningSecret',
    inputField: 'pluginSigningSecret',
    label: 'Plugin HMAC Signing Secret',
    description: 'Shared secret authenticating all /api/plugin/* requests from the Paper plugin.',
    generatable: 'pluginSigningSecret',
    placeholder: 'Paste or generate (min 16 chars)',
  },
  {
    key: 'idCodePepper',
    inputField: 'idCodePepper',
    label: 'ID Code Verification Pepper',
    description: 'Server-side HMAC-SHA256 pepper used to hash player verification codes.',
    generatable: 'idCodePepper',
    placeholder: 'Paste or generate (min 16 chars)',
  },
  {
    key: 'paymentWebhookSecret',
    inputField: 'paymentWebhookSecret',
    label: 'Payment Webhook Signing Secret',
    description: 'HMAC secret verifying paid and refund webhooks at /api/store/webhook/:provider.',
    generatable: 'paymentWebhookSecret',
    placeholder: 'Paste or generate webhook secret',
  },
  {
    key: 'adminSessionSecret',
    inputField: 'adminSessionSecret',
    label: 'Admin Session Cookie Secret',
    description: 'Signs HttpOnly session cookies for optional password-based admin logins.',
    generatable: 'adminSessionSecret',
    placeholder: 'Paste or generate (min 16 chars)',
  },
  {
    key: 'adminPasswordHash',
    inputField: 'adminPassword',
    label: 'Backup Admin Password (scrypt hashed)',
    description: 'Plaintext is immediately hashed with scrypt and never stored or shown again.',
    placeholder: 'Enter new backup password (min 8 chars)',
  },
];

async function adminFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = await auth.currentUser?.getIdToken().catch(() => undefined);
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(url, { ...init, headers, credentials: 'include' });
}

export const TuConfigPanel: React.FC<{ onSaved?: () => void }> = ({ onSaved }) => {
  const [settings, setSettings] = useState<RuntimeSettings | null>(null);
  const [secrets, setSecrets] = useState<Record<SecretKeyName, SecretStatus> | null>(null);
  const [checkoutConfigured, setCheckoutConfigured] = useState(false);
  const [secretInputs, setSecretInputs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [revealedOnce, setRevealedOnce] = useState<{ label: string; value: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [snippetTab, setSnippetTab] = useState<'yaml' | 'node' | 'java' | 'endpoints'>('yaml');

  const loadConfig = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    try {
      const res = await adminFetch(`/api/admin/tu/config${forceRefresh ? '?refresh=1' : ''}`);
      const data = (await res.json()) as AdminConfigPayload & { error?: string };
      if (!res.ok) {
        setNotice({ kind: 'err', text: data.error || 'Failed to load configuration.' });
        return;
      }
      setSettings(data.settings);
      setSecrets(data.secrets);
      setCheckoutConfigured(Boolean(data.checkoutConfigured));
    } catch {
      setNotice({ kind: 'err', text: 'Network error loading configuration.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const copyText = async (id: string, value: string): Promise<boolean> => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
      } else {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedKey(id);
      window.setTimeout(() => setCopiedKey((prev) => (prev === id ? null : prev)), 1800);
      return true;
    } catch {
      return false;
    }
  };

  const handleCopySecret = async (key: GeneratableSecretKey, label: string) => {
    setBusyKey(`copy:${key}`);
    setNotice(null);
    try {
      const res = await adminFetch('/api/admin/tu/config/reveal-secret', {
        method: 'POST',
        body: JSON.stringify({ key }),
      });
      const data = (await res.json().catch(() => ({}))) as { secret?: string; error?: string };
      if (!res.ok || !data.secret) {
        setNotice({ kind: 'err', text: data.error || `Could not fetch ${label}.` });
        return;
      }
      const ok = await copyText(`secret:${key}`, data.secret);
      setNotice({
        kind: ok ? 'ok' : 'err',
        text: ok
          ? `Copied ${label} to clipboard.`
          : 'Clipboard blocked. Use Generate or copy manually.',
      });
      if (!ok) {
        setRevealedOnce({ label, value: data.secret });
      }
    } catch {
      setNotice({ kind: 'err', text: `Network error copying ${label}.` });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCopyPluginYamlWithSecret = async (yamlTemplate: string) => {
    setBusyKey('copy:yaml-live');
    setNotice(null);
    try {
      let secretVal = 'REPLACE_WITH_PLUGIN_SIGNING_SECRET';
      if (secrets?.pluginSigningSecret?.configured) {
        const res = await adminFetch('/api/admin/tu/config/reveal-secret', {
          method: 'POST',
          body: JSON.stringify({ key: 'pluginSigningSecret' }),
        });
        const data = (await res.json().catch(() => ({}))) as { secret?: string };
        if (res.ok && data.secret) {
          secretVal = data.secret;
        }
      }
      const filled = yamlTemplate.replace('YOUR_PLUGIN_SIGNING_SECRET', secretVal);
      const ok = await copyText('yaml-live', filled);
      setNotice({
        kind: ok ? 'ok' : 'err',
        text: ok
          ? secrets?.pluginSigningSecret?.configured
            ? 'Copied config.yml with your active Plugin HMAC Signing Secret!'
            : 'Copied config.yml (generate a Plugin HMAC Signing Secret first).'
          : 'Could not copy config.yml automatically.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleQrFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !settings) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setNotice({ kind: 'err', text: 'QR code image must be a PNG, JPG, or WEBP file.' });
      return;
    }
    if (file.size > 250 * 1024) {
      setNotice({ kind: 'err', text: 'QR code image must be smaller than 250 KB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (result.startsWith('data:image/')) {
        setSettings((prev) => (prev ? { ...prev, gatewayQrImageUrl: result } : prev));
        setNotice({ kind: 'ok', text: 'QR code loaded. Click "Save All Configuration" to publish it.' });
      }
    };
    reader.onerror = () => {
      setNotice({ kind: 'err', text: 'Could not read the selected QR image file.' });
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSettingsAndSecrets = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setNotice(null);

    const normalizedBaseUrl = settings.baseApiUrl.trim().replace(/\/+$/, '');
    const normalizedCheckoutUrl = settings.externalCheckoutUrl.trim();
    const normalizedCurrency = (settings.defaultCurrency.trim() || 'INR').toUpperCase();
    const normalizedDisplayName = settings.gatewayDisplayName.trim() || 'Tamil Ulagam Direct Pay';
    const normalizedCosmeticNotice = settings.cosmeticNoticeText.trim();

    if (!/^https?:\/\/[^\s/]+/i.test(normalizedBaseUrl)) {
      setNotice({ kind: 'err', text: 'Public Base URL must start with https:// or http://.' });
      return;
    }
    if (normalizedCheckoutUrl && !/^https:\/\/[^\s]+$/i.test(normalizedCheckoutUrl)) {
      setNotice({ kind: 'err', text: 'External Ranks Checkout URL must start with https://.' });
      return;
    }
    if (!normalizedCosmeticNotice) {
      setNotice({ kind: 'err', text: 'Cosmetic-Only Notice Text cannot be empty.' });
      return;
    }
    if (normalizedCurrency.length < 3 || normalizedCurrency.length > 8) {
      setNotice({ kind: 'err', text: 'Default Currency must be 3 to 8 characters (e.g. INR, USD).' });
      return;
    }

    const sanitizedSettings: RuntimeSettings = {
      ...settings,
      baseApiUrl: normalizedBaseUrl,
      externalCheckoutUrl: normalizedCheckoutUrl,
      defaultCurrency: normalizedCurrency,
      gatewayDisplayName: normalizedDisplayName,
      gatewayUpiId: settings.gatewayUpiId.trim(),
      gatewayPayeeName: settings.gatewayPayeeName.trim(),
      gatewayQrImageUrl: settings.gatewayQrImageUrl.trim(),
      gatewayInstructions: settings.gatewayInstructions.trim(),
      gatewaySupportNote: settings.gatewaySupportNote.trim(),
      cosmeticNoticeText: normalizedCosmeticNotice,
      storePageTitle: settings.storePageTitle.trim() || 'Cosmetic Rank Store',
      idPageTitle: settings.idPageTitle.trim() || 'Player ID Verification',
      cardPageTitle: settings.cardPageTitle.trim() || 'Public Player Card',
      livePollSeconds: Math.min(60, Math.max(3, Math.round(settings.livePollSeconds || 10))),
      liveStaleSeconds: Math.min(300, Math.max(10, Math.round(settings.liveStaleSeconds || 30))),
      idVerifyRateLimitPerMin: Math.min(120, Math.max(3, Math.round(settings.idVerifyRateLimitPerMin || 15))),
      playerCardRateLimitPerMin: Math.min(300, Math.max(5, Math.round(settings.playerCardRateLimitPerMin || 30))),
      maxFailureAttempts: Math.min(20, Math.max(1, Math.round(settings.maxFailureAttempts || 5))),
    };

    const secretUpdates: Record<string, string> = {};
    for (const meta of SECRET_META) {
      const raw = (secretInputs[meta.inputField] || '').trim();
      if (raw) {
        secretUpdates[meta.inputField] = raw;
      }
    }

    setSaving(true);
    try {
      const res = await adminFetch('/api/admin/tu/config', {
        method: 'PUT',
        body: JSON.stringify({
          settings: sanitizedSettings,
          secrets: Object.keys(secretUpdates).length > 0 ? secretUpdates : undefined,
        }),
      });
      const data = (await res.json()) as AdminConfigPayload & { error?: string };
      if (!res.ok) {
        setNotice({ kind: 'err', text: data.error || 'Failed to save configuration.' });
        return;
      }
      setSettings(data.settings);
      setSecrets(data.secrets);
      setCheckoutConfigured(Boolean(data.checkoutConfigured));
      setSecretInputs({});
      window.dispatchEvent(new Event('tu-config-updated'));
      if (data.cloudWarning) {
        setNotice({
          kind: 'err',
          text: `Saved locally, but Cloud Firestore sync failed: ${data.cloudWarning}`,
        });
      } else {
        setNotice({
          kind: 'ok',
          text: data.cloudSaved
            ? 'All settings saved to server & Cloud Firestore and applied live immediately.'
            : 'All settings saved to server and applied live immediately.',
        });
      }
      onSaved?.();
    } catch {
      setNotice({ kind: 'err', text: 'Network error while saving configuration.' });
    } finally {
      setSaving(false);
    }
  };

  const handleGenerate = async (key: GeneratableSecretKey, label: string) => {
    setBusyKey(key);
    setNotice(null);
    setRevealedOnce(null);
    try {
      const res = await adminFetch('/api/admin/tu/config/generate-secret', {
        method: 'POST',
        body: JSON.stringify({ key }),
      });
      const data = (await res.json()) as AdminConfigPayload & { secret?: string; error?: string };
      if (!res.ok || !data.secret) {
        setNotice({ kind: 'err', text: data.error || 'Could not generate secret.' });
        return;
      }
      setSettings(data.settings);
      setSecrets(data.secrets);
      setCheckoutConfigured(Boolean(data.checkoutConfigured));
      setRevealedOnce({ label, value: data.secret });
      window.dispatchEvent(new Event('tu-config-updated'));
      if (data.cloudWarning) {
        setNotice({
          kind: 'err',
          text: `Generated new ${label} locally, but Cloud Firestore sync failed: ${data.cloudWarning}`,
        });
      } else {
        setNotice({
          kind: 'ok',
          text: data.cloudSaved
            ? `Generated and synced new ${label} to Cloud Firestore. Copy it now.`
            : `Generated new ${label}. Copy it now.`,
        });
      }
      onSaved?.();
    } catch {
      setNotice({ kind: 'err', text: 'Network error generating secret.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleClear = async (key: SecretKeyName, label: string) => {
    setBusyKey(`clear:${key}`);
    setNotice(null);
    try {
      const res = await adminFetch('/api/admin/tu/config/clear-secret', {
        method: 'POST',
        body: JSON.stringify({ key }),
      });
      const data = (await res.json()) as AdminConfigPayload & { error?: string };
      if (!res.ok) {
        setNotice({ kind: 'err', text: data.error || 'Could not clear secret.' });
        return;
      }
      setSettings(data.settings);
      setSecrets(data.secrets);
      setCheckoutConfigured(Boolean(data.checkoutConfigured));
      window.dispatchEvent(new Event('tu-config-updated'));
      setNotice({
        kind: data.cloudWarning ? 'err' : 'ok',
        text: data.cloudWarning
          ? `Cleared local override for ${label}, but Cloud Firestore sync failed: ${data.cloudWarning}`
          : `Cleared Admin Panel override for ${label}.`,
      });
      onSaved?.();
    } catch {
      setNotice({ kind: 'err', text: 'Network error clearing secret.' });
    } finally {
      setBusyKey(null);
    }
  };

  if (loading && !settings) {
    return (
      <div className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 rounded-2xl p-8 text-center text-sm font-bold">
        Loading configuration...
      </div>
    );
  }

  if (!settings || !secrets) {
    return (
      <div className="bg-white dark:bg-[#1B1317] border-2 border-red-700 rounded-2xl p-6 text-sm text-red-700 dark:text-red-300">
        {notice?.text || 'Unable to load configuration.'}
      </div>
    );
  }

  const cleanBaseUrl = settings.baseApiUrl.replace(/\/+$/, '');
  const webhookUrl = `${cleanBaseUrl}/api/store/webhook/${
    settings.paymentProvider === 'none' || settings.paymentProvider === 'tu_pay'
      ? '<provider>'
      : settings.paymentProvider
  }`;

  const pluginYamlSnippet = `# Tamil Ulagam SMP - Paper Plugin config.yml
website:
  base-url: "${cleanBaseUrl}"
  signing-secret: "YOUR_PLUGIN_SIGNING_SECRET"
  snapshot-interval-seconds: ${settings.livePollSeconds}
  max-order-failures: ${settings.maxFailureAttempts}
  timeout-seconds: 10

endpoints:
  ranks: "/api/plugin/ranks"
  orders: "/api/plugin/orders?status=paid,revoked"
  snapshot: "/api/plugin/snapshot"
  cards: "/api/plugin/cards"
  live: "/api/live"

store:
  currency: "${settings.defaultCurrency}"
  provider: "${settings.paymentProvider}"`;

  const nodeHmacSnippet = `// Node.js / TypeScript - Sign any /api/plugin/* request
import crypto from 'node:crypto';

export function buildTuPluginHeaders(params: {
  secret: string;
  method: string;       // e.g. "POST" or "GET"
  pathAndQuery: string; // e.g. "/api/plugin/orders?status=paid,revoked"
  rawBody: string;      // "" for GET requests
}) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomUUID();
  const bodyHash = crypto.createHash('sha256').update(params.rawBody).digest('hex');
  const canonical = [
    params.method.toUpperCase(),
    params.pathAndQuery,
    timestamp,
    nonce,
    bodyHash,
  ].join('\\n');

  const signature = crypto
    .createHmac('sha256', params.secret)
    .update(canonical)
    .digest('hex');

  return {
    'X-TU-Timestamp': timestamp,
    'X-TU-Nonce': nonce,
    'X-TU-Signature': signature,
    'Content-Type': 'application/json',
  };
}`;

  const javaHmacSnippet = `// Paper Plugin (Java 17+) - Sign any /api/plugin/* request
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.UUID;

public static String[] sign(String secret, String method, String pathAndQuery, String body) throws Exception {
    String timestamp = String.valueOf(Instant.now().getEpochSecond());
    String nonce = UUID.randomUUID().toString();
    String bodyHash = HexFormat.of().formatHex(
        MessageDigest.getInstance("SHA-256").digest(body.getBytes(StandardCharsets.UTF_8))
    );
    String canonical = method.toUpperCase() + "\\n" + pathAndQuery + "\\n" + timestamp + "\\n" + nonce + "\\n" + bodyHash;
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
    String sig = HexFormat.of().formatHex(mac.doFinal(canonical.getBytes(StandardCharsets.UTF_8)));
    // Headers: X-TU-Timestamp, X-TU-Nonce, X-TU-Signature
    return new String[] { timestamp, nonce, sig };
}`;

  const apiEndpoints = [
    { label: 'Rank Store Page', method: 'PAGE', url: `${cleanBaseUrl}/store` },
    ...(settings.externalCheckoutUrl
      ? [{ label: 'Ranks Checkout URL', method: 'EXT', url: settings.externalCheckoutUrl }]
      : []),
    { label: 'ID Verification Page', method: 'PAGE', url: `${cleanBaseUrl}/id` },
    { label: 'Public Player Card', method: 'PAGE', url: `${cleanBaseUrl}/card` },
    { label: 'Live Status (Public)', method: 'GET', url: `${cleanBaseUrl}/api/live` },
    { label: 'Verify ID (Public)', method: 'POST', url: `${cleanBaseUrl}/api/id/verify` },
    { label: 'Player Card API', method: 'GET', url: `${cleanBaseUrl}/api/players/<name>` },
    { label: 'Plugin Ranks (Signed)', method: 'GET', url: `${cleanBaseUrl}/api/plugin/ranks` },
    {
      label: 'Plugin Orders Queue (Signed)',
      method: 'GET',
      url: `${cleanBaseUrl}/api/plugin/orders?status=paid,revoked`,
    },
    { label: 'Plugin Snapshot (Signed)', method: 'POST', url: `${cleanBaseUrl}/api/plugin/snapshot` },
    { label: 'Plugin Cards Upsert (Signed)', method: 'POST', url: `${cleanBaseUrl}/api/plugin/cards` },
  ];

  return (
    <form onSubmit={(e) => void handleSaveSettingsAndSecrets(e)} noValidate className="space-y-6">
      {notice && (
        <div
          role="alert"
          className={`rounded-xl border-2 px-4 py-3 text-xs font-bold ${
            notice.kind === 'ok'
              ? 'bg-[#DCFCE7] border-[#052E16] text-[#052E16]'
              : 'bg-red-100 border-red-800 text-red-900'
          }`}
        >
          {notice.text}
        </div>
      )}

      {revealedOnce && (
        <div className="rounded-xl border-2 site-ink-border site-header-bg text-white p-4 space-y-2 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="font-poster text-sm tracking-wide uppercase">
              Copy New {revealedOnce.label} (Shown Once)
            </p>
            <button
              type="button"
              onClick={() => setRevealedOnce(null)}
              className="cursor-pointer text-[11px] font-bold uppercase text-white/80 hover:text-white"
            >
              Dismiss
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <code className="flex-1 min-w-[200px] rounded-lg bg-black/30 px-3 py-2 text-xs font-mono break-all select-all">
              {revealedOnce.value}
            </code>
            <button
              type="button"
              onClick={() => void copyText('revealed', revealedOnce.value)}
              className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white text-[#052E16] text-xs font-extrabold uppercase hover:opacity-90"
            >
              {copiedKey === 'revealed' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'revealed' ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      )}

      {/* SECTION 1: SECRETS & SECURITY KEYS */}
      <section className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-poster text-lg tracking-wide uppercase flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#15803D] dark:text-emerald-400" />
            Plugin, ID &amp; Security Secrets
          </h3>
          <button
            type="button"
            onClick={() => void loadConfig(true)}
            className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-400 dark:border-zinc-600 text-[11px] font-bold uppercase"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        <p className="text-xs opacity-80">
          Secrets configured here are stored securely server-side with restricted permissions and
          masked previews. Leave any box blank to keep its current value.
        </p>

        <div className="space-y-4">
          {SECRET_META.map((meta) => {
            const st = secrets[meta.key];
            return (
              <div
                key={meta.key}
                className="rounded-xl border border-zinc-300 dark:border-zinc-700 p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold uppercase">{meta.label}</p>
                    <p className="text-[11px] opacity-75">{meta.description}</p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                      st.configured
                        ? 'bg-emerald-100 text-emerald-900'
                        : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {st.configured
                      ? st.source === 'admin_panel'
                        ? `Set (${st.preview})`
                        : `Host Env (${st.preview})`
                      : 'Not Set'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={secretInputs[meta.inputField] || ''}
                    onChange={(e) =>
                      setSecretInputs((prev) => ({ ...prev, [meta.inputField]: e.target.value }))
                    }
                    placeholder={meta.placeholder}
                    className="flex-1 min-w-[200px] rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-transparent px-3 py-2 text-xs font-mono"
                  />
                  {meta.generatable && (
                    <>
                      {st.configured && (
                        <button
                          type="button"
                          disabled={busyKey === `copy:${meta.generatable}`}
                          onClick={() => void handleCopySecret(meta.generatable!, meta.label)}
                          className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border-2 site-ink-border dark:border-zinc-500 text-[11px] font-bold uppercase disabled:opacity-60 hover:opacity-85"
                        >
                          {copiedKey === `secret:${meta.generatable}` ? (
                            <Check className="w-3.5 h-3.5 text-[#15803D] dark:text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedKey === `secret:${meta.generatable}` ? 'Copied' : 'Copy'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyKey === meta.generatable}
                        onClick={() => void handleGenerate(meta.generatable!, meta.label)}
                        className="site-deep-btn cursor-pointer px-3.5 py-2 rounded-lg text-[11px] font-bold uppercase disabled:opacity-60"
                      >
                        Generate
                      </button>
                    </>
                  )}
                  {st.source === 'admin_panel' && (
                    <button
                      type="button"
                      disabled={busyKey === `clear:${meta.key}`}
                      onClick={() => void handleClear(meta.key, meta.label)}
                      title="Clear Admin Panel override"
                      className="cursor-pointer px-2.5 py-2 rounded-lg border border-red-400 text-red-700 dark:text-red-400 text-[11px] font-bold uppercase"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 2: PAYMENT PROVIDER & STORE CONFIG */}
      <section className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 rounded-2xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-poster text-lg tracking-wide uppercase flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#15803D] dark:text-emerald-400" />
            Store &amp; Payment Gateway
          </h3>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
              checkoutConfigured
                ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-300'
                : 'bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200'
            }`}
          >
            {checkoutConfigured
              ? settings.paymentProvider === 'tu_pay'
                ? 'Direct Pay Ready'
                : 'Webhook Ready'
              : settings.paymentProvider === 'tu_pay'
                ? 'Add UPI ID or QR'
                : 'Reserve Mode'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-[11px] font-bold uppercase mb-1">Payment Provider</label>
            <select
              value={settings.paymentProvider}
              onChange={(e) =>
                setSettings({ ...settings, paymentProvider: e.target.value as PaymentProvider })
              }
              className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#271C21] px-3 py-2 text-sm"
            >
              <option value="tu_pay">Tamil Ulagam Direct Pay (Own Gateway)</option>
              <option value="none">None (Reserve Orders Only)</option>
              <option value="razorpay">Razorpay</option>
              <option value="stripe">Stripe</option>
              <option value="paypal">PayPal</option>
              <option value="cashfree">Cashfree</option>
              <option value="custom_hmac">Custom HMAC Gateway</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase mb-1">Default Currency</label>
            <input
              type="text"
              maxLength={8}
              value={settings.defaultCurrency}
              onChange={(e) =>
                setSettings({ ...settings, defaultCurrency: e.target.value.toUpperCase() })
              }
              className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm font-mono uppercase"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase mb-1">Public Base URL</label>
            <input
              type="url"
              value={settings.baseApiUrl}
              onChange={(e) => setSettings({ ...settings, baseApiUrl: e.target.value })}
              className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm font-mono"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-[11px] font-bold uppercase mb-1">
              External Ranks Checkout URL (HTTPS)
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                type="url"
                value={settings.externalCheckoutUrl}
                onChange={(e) =>
                  setSettings({ ...settings, externalCheckoutUrl: e.target.value })
                }
                placeholder="https://tamilulagamsmpranks.vercel.app/checkout"
                className="flex-1 min-w-[220px] rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm font-mono"
              />
              {settings.externalCheckoutUrl && (
                <button
                  type="button"
                  onClick={() => void copyText('ext-checkout', settings.externalCheckoutUrl)}
                  className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-400 dark:border-zinc-600 text-[11px] font-bold uppercase"
                >
                  {copiedKey === 'ext-checkout' ? (
                    <Check className="w-3.5 h-3.5 text-[#15803D]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedKey === 'ext-checkout' ? 'Copied' : 'Copy'}
                </button>
              )}
            </div>
            <p className="text-[11px] opacity-70 mt-1">
              Used for Ranks Checkout buttons on <code className="font-mono">/store</code> (appends{' '}
              <code className="font-mono">?orderId=&amp;rank=&amp;username=&amp;amount=&amp;currency=</code>{' '}
              when available).
            </p>
          </div>
        </div>

        {/* Own Payment Gateway (tu_pay) Setup */}
        <div className="rounded-xl border-2 border-emerald-700/25 dark:border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-extrabold uppercase text-[#052E16] dark:text-emerald-300">
                Tamil Ulagam Direct Pay Settings
              </p>
              <p className="text-[11px] opacity-75">
                Buyers pay via your UPI ID or QR code and submit their UTR / Transaction ID for
                staff approval in the Orders tab. Orders are never marked paid automatically by the
                buyer.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase mb-1">Gateway Name</label>
              <input
                type="text"
                maxLength={60}
                value={settings.gatewayDisplayName}
                onChange={(e) =>
                  setSettings({ ...settings, gatewayDisplayName: e.target.value })
                }
                placeholder="Tamil Ulagam Direct Pay"
                className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase mb-1">UPI ID</label>
              <input
                type="text"
                maxLength={120}
                value={settings.gatewayUpiId}
                onChange={(e) => setSettings({ ...settings, gatewayUpiId: e.target.value })}
                placeholder="tamilulagam@upi"
                className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-2 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase mb-1">Payee Name</label>
              <input
                type="text"
                maxLength={80}
                value={settings.gatewayPayeeName}
                onChange={(e) => setSettings({ ...settings, gatewayPayeeName: e.target.value })}
                placeholder="Tamil Ulagam SMP"
                className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-8 space-y-2">
              <label className="block text-[11px] font-bold uppercase">
                QR Code Image (HTTPS URL or Upload PNG/JPG/WEBP under 250 KB)
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={
                    settings.gatewayQrImageUrl.startsWith('data:image/')
                      ? ''
                      : settings.gatewayQrImageUrl
                  }
                  onChange={(e) =>
                    setSettings({ ...settings, gatewayQrImageUrl: e.target.value.trim() })
                  }
                  placeholder={
                    settings.gatewayQrImageUrl.startsWith('data:image/')
                      ? 'Uploaded image stored — paste HTTPS URL to replace'
                      : 'https://example.com/upi-qr.png'
                  }
                  className="flex-1 min-w-[200px] rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-2 text-xs font-mono"
                />
                <label className="site-deep-btn cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-[11px] font-bold uppercase">
                  <Upload className="w-3.5 h-3.5" />
                  Upload QR
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleQrFileUpload}
                    className="sr-only"
                  />
                </label>
                {settings.gatewayQrImageUrl && (
                  <button
                    type="button"
                    onClick={() => setSettings({ ...settings, gatewayQrImageUrl: '' })}
                    className="cursor-pointer inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-red-400 text-red-700 dark:text-red-400 text-[11px] font-bold uppercase"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear
                  </button>
                )}
              </div>
              <p className="text-[11px] opacity-70">
                Even without a QR image, entering your UPI ID enables instant copy &amp; mobile UPI
                deep-link checkout.
              </p>
            </div>

            <div className="lg:col-span-4 flex items-center justify-center">
              {settings.gatewayQrImageUrl ? (
                <div className="bg-white border-2 border-zinc-300 rounded-xl p-2 shadow-sm">
                  <img
                    src={settings.gatewayQrImageUrl}
                    alt="Payment QR preview"
                    className="w-28 h-28 object-contain"
                  />
                </div>
              ) : (
                <div className="w-28 h-28 rounded-xl border-2 border-dashed border-zinc-400 dark:border-zinc-600 flex items-center justify-center text-[10px] font-bold uppercase opacity-60 text-center px-2">
                  No QR Uploaded
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase mb-1">
                Payment Instructions
              </label>
              <textarea
                rows={2}
                maxLength={500}
                value={settings.gatewayInstructions}
                onChange={(e) =>
                  setSettings({ ...settings, gatewayInstructions: e.target.value })
                }
                className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase mb-1">Support Note</label>
              <textarea
                rows={2}
                maxLength={240}
                value={settings.gatewaySupportNote}
                onChange={(e) =>
                  setSettings({ ...settings, gatewaySupportNote: e.target.value })
                }
                className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-white dark:bg-[#1B1317] px-3 py-2 text-xs"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4">
          {settings.paymentProvider !== 'tu_pay' && (
            <div>
              <label className="block text-[11px] font-bold uppercase mb-1">
                Verified Webhook Endpoint
              </label>
              <div className="flex flex-wrap gap-2">
                <code className="flex-1 min-w-[220px] rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-xs font-mono break-all">
                  {webhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void copyText('webhook', webhookUrl)}
                  className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-400 text-[11px] font-bold uppercase"
                >
                  {copiedKey === 'webhook' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'webhook' ? 'Copied' : 'Copy URL'}
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold uppercase mb-1">
              Cosmetic-Only Notice Text
            </label>
            <textarea
              rows={2}
              value={settings.cosmeticNoticeText}
              onChange={(e) => setSettings({ ...settings, cosmeticNoticeText: e.target.value })}
              className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-transparent px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-5 text-xs font-bold">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.storeEnabled}
              onChange={(e) => setSettings({ ...settings, storeEnabled: e.target.checked })}
            />
            Store Enabled
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.allowOrdersWhenCheckoutPending}
              onChange={(e) =>
                setSettings({ ...settings, allowOrdersWhenCheckoutPending: e.target.checked })
              }
            />
            Allow Reserve Orders Before Payment Gateway Is Active
          </label>
        </div>
      </section>

      {/* SECTION 3: LIVE STATUS, RATE LIMITS & NAV TOGGLES */}
      <section className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 rounded-2xl p-5 space-y-4">
        <h3 className="font-poster text-lg tracking-wide uppercase flex items-center gap-2">
          <Sliders className="w-4 h-4 text-[#15803D] dark:text-emerald-400" />
          Live Status, Limits &amp; Page Controls
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-bold uppercase mb-1">Live Poll (sec)</label>
            <input
              type="number"
              min={3}
              max={60}
              value={settings.livePollSeconds}
              onChange={(e) =>
                setSettings({ ...settings, livePollSeconds: Number(e.target.value) || 10 })
              }
              className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase mb-1">Offline After (sec)</label>
            <input
              type="number"
              min={10}
              max={300}
              value={settings.liveStaleSeconds}
              onChange={(e) =>
                setSettings({ ...settings, liveStaleSeconds: Number(e.target.value) || 30 })
              }
              className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase mb-1">ID Limit (/min)</label>
            <input
              type="number"
              min={3}
              max={120}
              value={settings.idVerifyRateLimitPerMin}
              onChange={(e) =>
                setSettings({ ...settings, idVerifyRateLimitPerMin: Number(e.target.value) || 15 })
              }
              className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase mb-1">Card Limit (/min)</label>
            <input
              type="number"
              min={5}
              max={300}
              value={settings.playerCardRateLimitPerMin}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  playerCardRateLimitPerMin: Number(e.target.value) || 30,
                })
              }
              className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase mb-1">Fail Threshold</label>
            <input
              type="number"
              min={1}
              max={20}
              value={settings.maxFailureAttempts}
              onChange={(e) =>
                setSettings({ ...settings, maxFailureAttempts: Number(e.target.value) || 5 })
              }
              className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-bold uppercase mb-1">Store Page Title</label>
            <input
              type="text"
              value={settings.storePageTitle}
              onChange={(e) => setSettings({ ...settings, storePageTitle: e.target.value })}
              className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase mb-1">ID Verify Title</label>
            <input
              type="text"
              value={settings.idPageTitle}
              onChange={(e) => setSettings({ ...settings, idPageTitle: e.target.value })}
              className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase mb-1">Player Card Title</label>
            <input
              type="text"
              value={settings.cardPageTitle}
              onChange={(e) => setSettings({ ...settings, cardPageTitle: e.target.value })}
              className="w-full rounded-lg border-2 border-zinc-300 dark:border-zinc-600 bg-transparent px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-5 text-xs font-bold">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.showLiveStripOnHome}
              onChange={(e) =>
                setSettings({ ...settings, showLiveStripOnHome: e.target.checked })
              }
            />
            Show Live Status Strip on Home
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.showStoreNav}
              onChange={(e) => setSettings({ ...settings, showStoreNav: e.target.checked })}
            />
            Show Store Link in Nav
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.showCardNav}
              onChange={(e) => setSettings({ ...settings, showCardNav: e.target.checked })}
            />
            Show Card Link in Nav
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.showIdNav}
              onChange={(e) => setSettings({ ...settings, showIdNav: e.target.checked })}
            />
            Show ID Verify Link in Nav
          </label>
        </div>
      </section>

      {/* SECTION 4: COPYABLE CODE & INTEGRATION SNIPPETS */}
      <section className="bg-white dark:bg-[#1B1317] border-2 site-ink-border dark:border-zinc-700 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-poster text-lg tracking-wide uppercase flex items-center gap-2">
            <Code2 className="w-4 h-4 text-[#15803D] dark:text-emerald-400" />
            Copyable Code &amp; Endpoints
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['yaml', 'config.yml'],
                ['node', 'Node.js HMAC'],
                ['java', 'Java HMAC'],
                ['endpoints', 'API & Links'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSnippetTab(id)}
                className={`cursor-pointer px-3 py-1.5 rounded-lg border-2 text-[11px] font-bold uppercase transition-colors ${
                  snippetTab === id
                    ? 'site-accent-bg text-white site-ink-border'
                    : 'border-zinc-300 dark:border-zinc-700 hover:opacity-85'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {snippetTab === 'yaml' && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs opacity-75">
                Ready-to-paste Paper plugin configuration matching your current Admin Panel URL,
                poll interval, and retry threshold.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copyText('yaml-template', pluginYamlSnippet)}
                  className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 site-ink-border dark:border-zinc-600 text-[11px] font-bold uppercase"
                >
                  {copiedKey === 'yaml-template' ? (
                    <Check className="w-3.5 h-3.5 text-[#15803D]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedKey === 'yaml-template' ? 'Copied' : 'Copy Template'}
                </button>
                <button
                  type="button"
                  disabled={busyKey === 'copy:yaml-live'}
                  onClick={() => void handleCopyPluginYamlWithSecret(pluginYamlSnippet)}
                  className="site-deep-btn cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase disabled:opacity-60"
                >
                  {copiedKey === 'yaml-live' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedKey === 'yaml-live' ? 'Copied!' : 'Copy With Live Secret'}
                </button>
              </div>
            </div>
            <pre className="rounded-xl bg-[#0F1F15] text-emerald-100 border-2 site-ink-border p-4 text-xs font-mono overflow-x-auto leading-relaxed select-all">
              <code>{pluginYamlSnippet}</code>
            </pre>
          </div>
        )}

        {snippetTab === 'node' && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs opacity-75">
                Reference HMAC-SHA256 signer matching <code className="font-mono">/api/plugin/*</code>.
              </p>
              <button
                type="button"
                onClick={() => void copyText('node-hmac', nodeHmacSnippet)}
                className="site-deep-btn cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase"
              >
                {copiedKey === 'node-hmac' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'node-hmac' ? 'Copied!' : 'Copy Code'}
              </button>
            </div>
            <pre className="rounded-xl bg-[#0F1F15] text-emerald-100 border-2 site-ink-border p-4 text-xs font-mono overflow-x-auto leading-relaxed select-all">
              <code>{nodeHmacSnippet}</code>
            </pre>
          </div>
        )}

        {snippetTab === 'java' && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs opacity-75">
                Java 17+ HMAC-SHA256 helper for your Paper plugin.
              </p>
              <button
                type="button"
                onClick={() => void copyText('java-hmac', javaHmacSnippet)}
                className="site-deep-btn cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase"
              >
                {copiedKey === 'java-hmac' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'java-hmac' ? 'Copied!' : 'Copy Code'}
              </button>
            </div>
            <pre className="rounded-xl bg-[#0F1F15] text-emerald-100 border-2 site-ink-border p-4 text-xs font-mono overflow-x-auto leading-relaxed select-all">
              <code>{javaHmacSnippet}</code>
            </pre>
          </div>
        )}

        {snippetTab === 'endpoints' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {apiEndpoints.map((ep) => (
              <div
                key={ep.url}
                className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-900/50 px-3 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-[#052E16] text-white text-[9px] font-bold uppercase">
                      {ep.method}
                    </span>
                    <span className="text-[11px] font-bold truncate">{ep.label}</span>
                  </div>
                  <p className="font-mono text-[11px] opacity-80 truncate mt-0.5">{ep.url}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void copyText(`ep:${ep.url}`, ep.url)}
                  className="cursor-pointer shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-400 dark:border-zinc-600 text-[10px] font-bold uppercase"
                >
                  {copiedKey === `ep:${ep.url}` ? (
                    <Check className="w-3 h-3 text-[#15803D]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  {copiedKey === `ep:${ep.url}` ? 'Copied' : 'Copy'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[11px] opacity-75 flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-[#15803D]" />
          All changes are logged in the Audit Log without recording secret values.
        </p>
        <button
          type="submit"
          disabled={saving}
          className="site-deep-btn cursor-pointer inline-flex items-center gap-2 px-6 py-3 rounded-xl font-poster text-base tracking-wide uppercase disabled:opacity-60 transition-transform"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save All Configuration'}
        </button>
      </div>
    </form>
  );
};
