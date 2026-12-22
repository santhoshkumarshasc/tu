import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Gamepad2,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  Save,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  DEFAULT_SMP_CONFIG,
  type PlayerProfile,
  type RecruitmentConfig,
} from '../../types';

interface DiscordSessionUser {
  id: string;
  username: string;
  globalName: string;
  avatarUrl: string;
}

interface AuthStatusResponse {
  connected: boolean;
  configured: boolean;
  missingEnv: string[];
  serverCommandHint?: string;
  nicknamePrefix?: string;
  autoNicknameEnabled?: boolean;
  user: DiscordSessionUser | null;
  linkedProfile: PlayerProfile | null;
}

interface VerifyPageProps {
  config: RecruitmentConfig;
}

const DISCORD_SVG = (
  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
  </svg>
);

function MinecraftAvatar({
  ign,
  className = 'w-12 h-12 rounded-xl',
}: {
  ign: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const cleanIgn = ign.replace(/^\.+/, '').trim() || 'Steve';

  if (failed) {
    return (
      <div
        className={`${className} site-header-bg text-white flex items-center justify-center font-poster text-xl font-extrabold uppercase shrink-0`}
      >
        {cleanIgn.slice(0, 2)}
      </div>
    );
  }

  return (
    <img
      src={`https://mc-heads.net/avatar/${encodeURIComponent(cleanIgn)}/96`}
      alt={`${ign} Minecraft skin`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} object-cover bg-[#0B3B24] shrink-0`}
    />
  );
}

function formatDateShort(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Recently verified';
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const VerifyPage: React.FC<VerifyPageProps> = ({ config }) => {
  const custom = config.siteCustomization;
  const smp = useMemo(
    () => ({ ...DEFAULT_SMP_CONFIG, ...(custom.smpConfig || {}) }),
    [custom.smpConfig]
  );

  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [connectingDiscord, setConnectingDiscord] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [codeInput, setCodeInput] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [bioInput, setBioInput] = useState('');
  const [favoriteModeInput, setFavoriteModeInput] = useState('Survival SMP');
  const [clanInput, setClanInput] = useState('');
  const [playstyleInput, setPlaystyleInput] = useState('Verified Member');
  const [submittingCode, setSubmittingCode] = useState(false);
  const [verifyFeedback, setVerifyFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [profiles, setProfiles] = useState<PlayerProfile[]>([]);
  const [profilesLoading, setProfilesLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProfile, setSelectedProfile] = useState<PlayerProfile | null>(null);

  const [editingOwnProfile, setEditingOwnProfile] = useState(false);
  const [savingProfileEdit, setSavingProfileEdit] = useState(false);
  const [copiedCommand, setCopiedCommand] = useState(false);
  const [copiedIp, setCopiedIp] = useState(false);
  const [copiedProfileShare, setCopiedProfileShare] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/auth/status', { credentials: 'include' });
      const data = (await resp.json()) as AuthStatusResponse;
      setAuthStatus(data);
      if (data.linkedProfile) {
        setBioInput(data.linkedProfile.bio || '');
        setFavoriteModeInput(data.linkedProfile.favoriteMode || 'Survival SMP');
        setClanInput(data.linkedProfile.clan || '');
        setPlaystyleInput(data.linkedProfile.playstyleTag || 'Verified Member');
      }
    } catch {
      setAuthError('Could not reach the verification server right now.');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  const fetchProfiles = useCallback(async (queryText = '') => {
    try {
      const url = queryText.trim()
        ? `/api/profiles?q=${encodeURIComponent(queryText.trim())}`
        : '/api/profiles';
      const resp = await fetch(url);
      const data = (await resp.json()) as { ok: boolean; profiles?: PlayerProfile[] };
      if (data.ok && Array.isArray(data.profiles)) {
        setProfiles(data.profiles);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setProfilesLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAuthStatus();
    void fetchProfiles('');
  }, [fetchAuthStatus, fetchProfiles]);

  // Check URL query ?player=<ign> or ?code=<CODE>&t=<TOKEN> (and preserve across OAuth redirects)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const codeParam = params.get('code');
    const tokenParam = params.get('t');
    if (codeParam) {
      const cleanCode = codeParam.trim().toUpperCase();
      setCodeInput(cleanCode);
      const cleanToken = (tokenParam || '').trim();
      setVerifyToken(cleanToken);
      try {
        sessionStorage.setItem(
          'tu_verify_link_draft',
          JSON.stringify({ code: cleanCode, verifyToken: cleanToken })
        );
      } catch {
        // ignore storage restrictions
      }
    } else {
      try {
        const raw = sessionStorage.getItem('tu_verify_link_draft');
        if (raw) {
          const draft = JSON.parse(raw) as { code?: string; verifyToken?: string };
          if (draft.code) setCodeInput(String(draft.code).toUpperCase());
          if (draft.verifyToken) setVerifyToken(String(draft.verifyToken));
        }
      } catch {
        // ignore malformed draft
      }
    }
    const playerParam = params.get('player');
    if (playerParam) {
      void fetch(`/api/profiles/${encodeURIComponent(playerParam)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((res: { ok?: boolean; profile?: PlayerProfile } | null) => {
          if (res?.ok && res.profile) {
            setSelectedProfile(res.profile);
          }
        })
        .catch(() => {});
    }
  }, []);

  // Listen for OAuth popup completion postMessage
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source && event.source !== popupRef.current) return;
      const payload = event.data as { type?: string; error?: string } | null;
      if (!payload || typeof payload !== 'object') return;

      if (payload.type === 'OAUTH_AUTH_SUCCESS') {
        if (pollTimerRef.current) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setConnectingDiscord(false);
        setAuthError(null);
        void fetchAuthStatus();
        void fetchProfiles(searchQuery);
      } else if (payload.type === 'OAUTH_AUTH_ERROR') {
        if (pollTimerRef.current) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setConnectingDiscord(false);
        setAuthError(payload.error || 'Discord login failed. Please try again.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
      }
    };
  }, [fetchAuthStatus, fetchProfiles, searchQuery]);

  const handleConnectDiscord = async () => {
    setAuthError(null);
    setVerifyFeedback(null);
    setConnectingDiscord(true);

    try {
      const resp = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await resp.json()) as {
        ok?: boolean;
        url?: string;
        error?: string;
      };
      if (!resp.ok || !data.url) {
        setConnectingDiscord(false);
        setAuthError(
          data.error ||
            'Discord login is not set up yet. Ask an admin to configure Discord OAuth in Admin → QR & Verify.'
        );
        return;
      }

      const width = 500;
      const height = 700;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
      const popup = window.open(
        data.url,
        'tamil_ulagam_discord_oauth',
        `width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes`
      );

      if (!popup) {
        setConnectingDiscord(false);
        setAuthError(
          'Browser popup blocked. Allow popups for this website and click Connect Discord again.'
        );
        return;
      }

      popupRef.current = popup;
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = window.setInterval(() => {
        if (popup.closed) {
          if (pollTimerRef.current) {
            window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          setConnectingDiscord(false);
          void fetchAuthStatus();
        }
      }, 450);
    } catch {
      setConnectingDiscord(false);
      setAuthError('Could not start Discord login. Please try again.');
    }
  };

  const handleDisconnectDiscord = async () => {
    setLoggingOut(true);
    setAuthError(null);
    setVerifyFeedback(null);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
      await fetchAuthStatus();
    } catch {
      setAuthError('Could not sign out cleanly.');
    } finally {
      setLoggingOut(false);
    }
  };

  const handleCompleteVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setVerifyFeedback(null);
    setSubmittingCode(true);

    let submittedCode = codeInput.trim().toUpperCase();
    let submittedToken = verifyToken.trim();
    if (submittedCode.includes('?')) {
      try {
        const parsedUrl = new URL(
          submittedCode.startsWith('http') ? submittedCode : `https://example.invalid/${submittedCode}`
        );
        const extractedCode = parsedUrl.searchParams.get('code');
        const extractedToken = parsedUrl.searchParams.get('t');
        if (extractedCode) submittedCode = extractedCode.trim().toUpperCase();
        if (extractedToken) submittedToken = extractedToken.trim();
      } catch {
        // fall through with raw code
      }
    }

    try {
      const resp = await fetch('/api/verify/complete', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: submittedCode,
          ...(submittedToken ? { verifyToken: submittedToken } : {}),
          bio: bioInput.trim(),
          favoriteMode: favoriteModeInput.trim(),
          clan: clanInput.trim(),
          playstyleTag: playstyleInput.trim(),
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        profile?: PlayerProfile;
        discordNicknameSync?: {
          targetNickname: string;
          status: 'synced' | 'skipped' | 'failed';
          note: string;
          roleAssigned: boolean;
        };
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.profile) {
        setVerifyFeedback({
          type: 'error',
          text: data.error || 'Could not verify that code. Check your in-game chat and try again.',
        });
        return;
      }

      setCodeInput('');
      setVerifyToken('');
      try {
        sessionStorage.removeItem('tu_verify_link_draft');
      } catch {
        // ignore storage errors
      }
      setSelectedProfile(data.profile);
      const nickDetail =
        data.discordNicknameSync?.status === 'synced'
          ? ` Your Discord server nickname was updated to "${data.discordNicknameSync.targetNickname}".`
          : data.discordNicknameSync?.note
          ? ` (${data.discordNicknameSync.note})`
          : '';
      setVerifyFeedback({
        type: 'success',
        text: `Verified! Minecraft player ${data.profile.minecraftName} is now connected with Discord @${data.profile.discordUsername}.${nickDetail}`,
      });
      await Promise.all([fetchAuthStatus(), fetchProfiles(searchQuery)]);
    } catch {
      setVerifyFeedback({
        type: 'error',
        text: 'Network error while verifying your code. Please retry.',
      });
    } finally {
      setSubmittingCode(false);
    }
  };

  const handleSaveProfileUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfileEdit(true);
    setVerifyFeedback(null);
    try {
      const resp = await fetch('/api/verify/profile', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bio: bioInput.trim(),
          favoriteMode: favoriteModeInput.trim(),
          clan: clanInput.trim(),
          playstyleTag: playstyleInput.trim(),
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        profile?: PlayerProfile;
        error?: string;
      };
      if (!resp.ok || !data.ok || !data.profile) {
        setVerifyFeedback({
          type: 'error',
          text: data.error || 'Failed to update profile.',
        });
        return;
      }
      setEditingOwnProfile(false);
      setSelectedProfile(data.profile);
      setVerifyFeedback({
        type: 'success',
        text: 'Your public player profile has been updated.',
      });
      await Promise.all([fetchAuthStatus(), fetchProfiles(searchQuery)]);
    } catch {
      setVerifyFeedback({
        type: 'error',
        text: 'Could not save profile changes.',
      });
    } finally {
      setSavingProfileEdit(false);
    }
  };

  const handleCopyText = async (text: string, which: 'command' | 'ip' | 'share') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'command') {
        setCopiedCommand(true);
        window.setTimeout(() => setCopiedCommand(false), 1800);
      } else if (which === 'ip') {
        setCopiedIp(true);
        window.setTimeout(() => setCopiedIp(false), 1800);
      } else {
        setCopiedProfileShare(true);
        window.setTimeout(() => setCopiedProfileShare(false), 1800);
      }
    } catch {
      // Clipboard blocked
    }
  };

  const activeCommand = authStatus?.serverCommandHint || '/verify';
  const highlightedProfile = selectedProfile || authStatus?.linkedProfile || null;
  const isOwnHighlightedProfile = Boolean(
    highlightedProfile &&
      authStatus?.connected &&
      authStatus.user?.id === highlightedProfile.discordId
  );

  return (
    <div className="py-8 sm:py-12">
      <div className="site-container space-y-8">
        {/* HERO BANNER */}
        <section className="site-header-bg text-white rounded-3xl p-6 sm:p-10 shadow-[0_18px_40px_rgba(5,46,22,0.16)] relative overflow-hidden">
          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-8 space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.16em] site-on-dark-accent">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>{config.channelName} SMP · Account Link</span>
              </div>
              <h1 className="font-poster text-[clamp(2.2rem,5vw,4rem)] font-extrabold uppercase leading-[0.95] text-white">
                {custom.verifyPageTitle?.trim() || 'PLAYER VERIFICATION'}
              </h1>
              <p className="text-sm sm:text-base site-on-dark-text max-w-2xl leading-relaxed">
                {custom.verifyPageSubtitle?.trim() ||
                  'Log in with Discord and enter the code shown in-game on the Minecraft server to link your accounts and create your website player profile.'}
              </p>
            </div>

            <div className="lg:col-span-4 rounded-2xl bg-white/10 border border-white/15 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between text-xs font-extrabold uppercase tracking-wider site-on-dark-accent">
                <span className="inline-flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5" />
                  In-Game Command
                </span>
                <span className="font-mono text-white/80 tabular-nums">Java + Bedrock</span>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl bg-black/25 px-3.5 py-2.5">
                <code className="font-mono text-base font-bold text-white">{activeCommand}</code>
                <button
                  type="button"
                  onClick={() => void handleCopyText(activeCommand, 'command')}
                  className="cursor-pointer inline-flex items-center gap-1 text-xs font-bold text-emerald-200 hover:text-white"
                >
                  {copiedCommand ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedCommand ? 'Copied' : 'Copy'}
                </button>
              </div>

              {smp.javaIp && (
                <div className="flex items-center justify-between gap-2 text-xs text-emerald-100/90">
                  <span className="font-mono truncate">{smp.javaIp}</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyText(smp.javaIp, 'ip')}
                    className="cursor-pointer font-bold underline underline-offset-2 shrink-0 hover:text-white"
                  >
                    {copiedIp ? 'Copied IP' : 'Copy IP'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* STEP 1 & STEP 2 VERIFICATION WORKFLOW */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: 2-STEP DISCORD + IN-GAME CODE LINKING */}
          <div className="lg:col-span-7 bg-white border-[3px] site-ink-border site-card-radius p-6 sm:p-8 shadow-[0_10px_0_var(--ink-color)] space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-zinc-900/10 pb-4">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-[0.14em] site-accent-text">
                  2-Step Verification
                </p>
                <h2 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase leading-none mt-1">
                  CONNECT DISCORD &amp; MINECRAFT
                </h2>
              </div>
              <span className="font-mono text-xs font-bold uppercase text-zinc-500 tabular-nums">
                {authStatus?.connected ? 'Step 1 Complete' : 'Step 1 of 2'}
              </span>
            </div>

            {authError && (
              <div className="rounded-xl border-2 border-rose-600 bg-rose-50 px-4 py-3 text-xs sm:text-sm font-semibold text-rose-900">
                {authError}
              </div>
            )}

            {verifyFeedback && (
              <div
                className={`rounded-xl border-2 px-4 py-3 text-xs sm:text-sm font-semibold ${
                  verifyFeedback.type === 'success'
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-950'
                    : 'border-rose-600 bg-rose-50 text-rose-900'
                }`}
              >
                {verifyFeedback.text}
              </div>
            )}

            {/* STEP 1: DISCORD LOGIN */}
            <div className="site-surface-bg border-2 site-ink-border site-card-radius p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider site-accent-text">
                  <span className="w-6 h-6 rounded-lg site-accent-bg text-white inline-flex items-center justify-center font-mono">
                    1
                  </span>
                  <span>Login With Discord</span>
                </div>
                {authStatus?.connected && (
                  <span className="inline-flex items-center gap-1 text-xs font-extrabold uppercase text-emerald-800">
                    <CheckCircle2 className="w-4 h-4" />
                    Connected
                  </span>
                )}
              </div>

              {statusLoading ? (
                <div className="flex items-center gap-2 text-sm font-bold text-zinc-600 py-2">
                  <Loader2 className="w-4 h-4 animate-spin site-accent-text" />
                  Checking Discord connection...
                </div>
              ) : authStatus?.connected && authStatus.user ? (
                <div className="flex flex-wrap items-center justify-between gap-4 bg-white border-2 site-ink-border rounded-2xl p-3.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={authStatus.user.avatarUrl}
                      alt={authStatus.user.username}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-full border-2 site-ink-border object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="font-bold text-sm text-zinc-950 truncate">
                        {authStatus.user.globalName || authStatus.user.username}
                      </p>
                      <p className="font-mono text-xs text-zinc-600 truncate">
                        @{authStatus.user.username} · ID {authStatus.user.id}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={loggingOut}
                    onClick={() => void handleDisconnectDiscord()}
                    className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 site-btn-radius bg-zinc-100 hover:bg-zinc-200 border border-zinc-300 text-xs font-bold uppercase text-zinc-800 transition-colors"
                  >
                    {loggingOut ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <LogOut className="w-3.5 h-3.5" />
                    )}
                    Switch Account
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs sm:text-sm text-zinc-700 leading-relaxed">
                    Sign in with Discord first so we can verify your Discord identity and create your linked website profile.
                  </p>
                  <button
                    type="button"
                    disabled={connectingDiscord}
                    onClick={() => void handleConnectDiscord()}
                    className="cursor-pointer relative overflow-hidden admin-sheen inline-flex items-center justify-center gap-2.5 px-5 py-3 site-btn-radius bg-[#5865F2] hover:bg-[#4752C4] border-2 site-ink-border text-xs sm:text-sm font-extrabold uppercase tracking-wider text-white shadow-[0_4px_0_var(--ink-color)] hover:-translate-y-0.5 disabled:opacity-60 transition-all"
                  >
                    {connectingDiscord ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      DISCORD_SVG
                    )}
                    {connectingDiscord ? 'Waiting for Discord...' : 'Login with Discord'}
                  </button>
                </div>
              )}
            </div>

            {/* STEP 2: ENTER IN-GAME VERIFICATION CODE */}
            <form
              onSubmit={handleCompleteVerification}
              className={`border-2 site-ink-border site-card-radius p-4 sm:p-5 space-y-4 transition-opacity ${
                authStatus?.connected ? 'bg-white' : 'bg-zinc-50 opacity-75'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider site-accent-text">
                  <span className="w-6 h-6 rounded-lg site-accent-bg text-white inline-flex items-center justify-center font-mono">
                    2
                  </span>
                  <span>Enter In-Game Code &amp; Create Website Profile</span>
                </div>
                <span className="text-[11px] font-bold text-zinc-500">
                  Shown on join or via <code className="font-mono font-bold text-zinc-800">{activeCommand}</code>
                </span>
              </div>
              {authStatus?.autoNicknameEnabled && (
                <div className="rounded-xl site-surface-bg border border-zinc-900/15 px-3.5 py-2 text-xs font-semibold text-zinc-800">
                  Discord Bot Auto-Name:{' '}
                  <code className="font-mono font-extrabold site-accent-text">
                    {authStatus.nicknamePrefix || ''}YourGameName
                  </code>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-800 mb-1.5">
                    In-Game Verification Code
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      maxLength={16}
                      disabled={!authStatus?.connected || submittingCode}
                      value={codeInput}
                      onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                      placeholder="e.g. K7M9P2"
                      className="w-full site-btn-radius border-2 site-ink-border site-surface-bg pl-10 pr-4 py-3 font-mono text-base font-extrabold uppercase tracking-[0.18em] text-zinc-950 focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:opacity-60"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-800 mb-1.5">
                    Clan / Village (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={48}
                    disabled={!authStatus?.connected || submittingCode}
                    value={clanInput}
                    onChange={(e) => setClanInput(e.target.value)}
                    placeholder="e.g. Madurai"
                    className="w-full site-btn-radius border-2 site-ink-border site-surface-bg px-3.5 py-2.5 text-sm font-medium text-zinc-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-800 mb-1.5">
                    Favorite Playstyle
                  </label>
                  <select
                    disabled={!authStatus?.connected || submittingCode}
                    value={favoriteModeInput}
                    onChange={(e) => setFavoriteModeInput(e.target.value)}
                    className="w-full site-btn-radius border-2 site-ink-border site-surface-bg px-3.5 py-2.5 text-sm font-medium text-zinc-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    <option value="Survival SMP">Survival SMP</option>
                    <option value="Builder & Architect">Builder &amp; Architect</option>
                    <option value="Redstone & Farms">Redstone &amp; Farms</option>
                    <option value="Economy & Shops">Economy &amp; Shops</option>
                    <option value="PvP & Events">PvP &amp; Events</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-extrabold uppercase tracking-wider text-zinc-800 mb-1.5">
                    Profile Bio (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={220}
                    disabled={!authStatus?.connected || submittingCode}
                    value={bioInput}
                    onChange={(e) => setBioInput(e.target.value)}
                    placeholder="Building coastal temples & redstone farms in Season 1..."
                    className="w-full site-btn-radius border-2 site-ink-border site-surface-bg px-3.5 py-2.5 text-sm font-medium text-zinc-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={!authStatus?.connected || submittingCode || !codeInput.trim()}
                className="cursor-pointer w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 site-btn-radius site-accent-bg border-2 site-ink-border text-xs sm:text-sm font-extrabold uppercase tracking-wider text-white shadow-[0_4px_0_var(--ink-color)] hover:-translate-y-0.5 disabled:opacity-50 transition-all"
              >
                {submittingCode ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Link2 className="w-4 h-4" />
                )}
                {authStatus?.linkedProfile
                  ? 'Re-Link Account & Update Profile'
                  : 'Verify & Create Website Profile'}
              </button>
            </form>
          </div>

          {/* RIGHT: WEBSITE PLAYER PROFILE CARD PREVIEW / LIVE PROFILE */}
          <div className="lg:col-span-5 space-y-5">
            {highlightedProfile ? (
              <div className="bg-white border-[3px] site-ink-border site-card-radius overflow-hidden shadow-[0_10px_0_var(--ink-color)]">
                <div className="site-header-bg text-white px-6 py-5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <MinecraftAvatar
                      ign={highlightedProfile.minecraftName}
                      className="w-14 h-14 rounded-2xl border-2 border-white/30"
                    />
                    <div className="min-w-0">
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.14em] site-on-dark-accent">
                        <UserCheck className="w-3.5 h-3.5" />
                        Verified Website Profile
                      </div>
                      <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase leading-none text-white truncate mt-0.5">
                        {highlightedProfile.minecraftName}
                      </h3>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono font-bold uppercase text-emerald-200 shrink-0">
                    {highlightedProfile.edition === 'bedrock' ? 'Bedrock' : 'Java'}
                  </span>
                </div>

                <div className="p-6 space-y-4">
                  {/* Discord Link Row */}
                  <div className="flex items-center justify-between gap-3 site-surface-bg border-2 site-ink-border rounded-2xl p-3.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={highlightedProfile.discordAvatarUrl}
                        alt={highlightedProfile.discordUsername}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full border-2 site-ink-border object-cover shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold uppercase tracking-wider site-accent-text">
                          Discord Linked
                        </p>
                        <p className="text-sm font-bold text-zinc-950 truncate">
                          {highlightedProfile.discordGlobalName} (@{highlightedProfile.discordUsername})
                        </p>
                        {highlightedProfile.discordSyncedNickname && (
                          <p className="text-[11px] font-mono font-bold text-emerald-800 truncate mt-0.5">
                            Bot Name: {highlightedProfile.discordSyncedNickname}
                          </p>
                        )}
                      </div>
                    </div>
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                  </div>

                  {/* Metadata Grid */}
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-xl border border-zinc-900/15 bg-zinc-50 p-3">
                      <p className="font-extrabold uppercase tracking-wider text-zinc-500 text-[10px]">
                        Favorite Mode
                      </p>
                      <p className="font-bold text-zinc-900 mt-0.5 truncate">
                        {highlightedProfile.favoriteMode || 'Survival SMP'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-zinc-900/15 bg-zinc-50 p-3">
                      <p className="font-extrabold uppercase tracking-wider text-zinc-500 text-[10px]">
                        Clan / Team
                      </p>
                      <p className="font-bold text-zinc-900 mt-0.5 truncate">
                        {highlightedProfile.clan || 'Solo Explorer'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-zinc-900/15 bg-zinc-50 p-3">
                      <p className="font-extrabold uppercase tracking-wider text-zinc-500 text-[10px]">
                        Verified Since
                      </p>
                      <p className="font-bold text-zinc-900 mt-0.5 tabular-nums">
                        {formatDateShort(highlightedProfile.verifiedAt)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-zinc-900/15 bg-zinc-50 p-3">
                      <p className="font-extrabold uppercase tracking-wider text-zinc-500 text-[10px]">
                        Discord ID
                      </p>
                      <p className="font-mono font-bold text-zinc-900 mt-0.5 truncate tabular-nums">
                        {highlightedProfile.discordId}
                      </p>
                    </div>
                  </div>

                  {highlightedProfile.bio && (
                    <div className="rounded-xl site-surface-bg border border-zinc-900/15 p-3.5 text-xs sm:text-sm text-zinc-800 leading-relaxed">
                      {highlightedProfile.bio}
                    </div>
                  )}

                  {isOwnHighlightedProfile && editingOwnProfile && (
                    <form
                      onSubmit={handleSaveProfileUpdate}
                      className="rounded-2xl border-2 site-ink-border bg-zinc-50 p-4 space-y-3"
                    >
                      <p className="text-xs font-extrabold uppercase tracking-wider site-accent-text">
                        Edit Your Public Profile
                      </p>
                      <input
                        type="text"
                        maxLength={48}
                        value={clanInput}
                        onChange={(e) => setClanInput(e.target.value)}
                        placeholder="Clan / Village"
                        className="w-full site-btn-radius border-2 site-ink-border bg-white px-3 py-2 text-xs font-bold"
                      />
                      <select
                        value={favoriteModeInput}
                        onChange={(e) => setFavoriteModeInput(e.target.value)}
                        className="w-full site-btn-radius border-2 site-ink-border bg-white px-3 py-2 text-xs font-bold"
                      >
                        <option value="Survival SMP">Survival SMP</option>
                        <option value="Builder & Architect">Builder &amp; Architect</option>
                        <option value="Redstone & Farms">Redstone &amp; Farms</option>
                        <option value="Economy & Shops">Economy &amp; Shops</option>
                        <option value="PvP & Events">PvP &amp; Events</option>
                      </select>
                      <textarea
                        rows={2}
                        maxLength={220}
                        value={bioInput}
                        onChange={(e) => setBioInput(e.target.value)}
                        placeholder="Short player bio..."
                        className="w-full site-btn-radius border-2 site-ink-border bg-white px-3 py-2 text-xs font-medium"
                      />
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={savingProfileEdit}
                          className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius site-accent-bg border-2 site-ink-border text-xs font-extrabold uppercase text-white"
                        >
                          {savingProfileEdit ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                          Save Profile
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingOwnProfile(false)}
                          className="cursor-pointer px-3 py-2 site-btn-radius bg-white border-2 site-ink-border text-xs font-bold uppercase"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText(
                          `${window.location.origin}/verify?player=${encodeURIComponent(
                            highlightedProfile.minecraftName
                          )}`,
                          'share'
                        )
                      }
                      className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius site-surface-bg border-2 site-ink-border text-xs font-extrabold uppercase hover:opacity-85"
                    >
                      {copiedProfileShare ? (
                        <Check className="w-3.5 h-3.5 site-accent-text" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedProfileShare ? 'Copied Link' : 'Share Profile Link'}
                    </button>

                    {isOwnHighlightedProfile && !editingOwnProfile && (
                      <button
                        type="button"
                        onClick={() => setEditingOwnProfile(true)}
                        className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius bg-white border-2 site-ink-border text-xs font-extrabold uppercase hover:bg-zinc-50"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit Profile
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-white border-[3px] site-ink-border site-card-radius p-6 sm:p-7 shadow-[0_10px_0_var(--ink-color)] space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl site-accent-bg border-2 site-ink-border text-white flex items-center justify-center shrink-0">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-wider site-accent-text">
                      How Verification Works
                    </p>
                    <h3 className="font-poster text-2xl font-extrabold uppercase leading-none mt-0.5">
                      LINK &amp; PUBLISH YOUR PROFILE
                    </h3>
                  </div>
                </div>
                <ol className="space-y-3 text-xs sm:text-sm text-zinc-700 leading-relaxed">
                  <li className="flex gap-2.5">
                    <span className="font-mono font-extrabold site-accent-text">01.</span>
                    <span>
                      Enter the Minecraft server to see your one-time Title Gradient code on screen (or run{' '}
                      <code className="font-mono font-bold text-zinc-900">{activeCommand}</code> anytime).
                    </span>
                  </li>
                  <li className="flex gap-2.5">
                    <span className="font-mono font-extrabold site-accent-text">02.</span>
                    <span>Click Login with Discord on this page and authorize your Discord account.</span>
                  </li>
                  <li className="flex gap-2.5">
                    <span className="font-mono font-extrabold site-accent-text">03.</span>
                    <span>
                      Submit the code to create your website profile and automatically update your Discord server nickname.
                    </span>
                  </li>
                </ol>
              </div>
            )}
          </div>
        </div>

        {/* VERIFIED COMMUNITY PROFILES DIRECTORY */}
        <section className="bg-white border-[3px] site-ink-border site-card-radius p-6 sm:p-8 shadow-[0_10px_0_var(--ink-color)] space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.14em] site-accent-text inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                Verified Player Profiles
              </p>
              <h2 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase leading-none mt-1">
                LINKED MINECRAFT &amp; DISCORD DIRECTORY
              </h2>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  void fetchProfiles(val);
                }}
                placeholder="Search IGN, Discord, or clan..."
                className="w-full site-btn-radius border-2 site-ink-border site-surface-bg pl-10 pr-3.5 py-2 text-xs sm:text-sm font-bold text-zinc-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          {profilesLoading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-sm font-bold text-zinc-600">
              <Loader2 className="w-5 h-5 animate-spin site-accent-text" />
              Loading verified profiles...
            </div>
          ) : profiles.length === 0 ? (
            <div className="site-surface-bg border-2 site-ink-border rounded-2xl p-8 text-center space-y-2">
              <Gamepad2 className="w-8 h-8 site-accent-text mx-auto" />
              <p className="font-poster text-2xl font-extrabold uppercase">
                No Verified Player Profiles Yet
              </p>
              <p className="text-xs sm:text-sm text-zinc-600 max-w-md mx-auto">
                Be the first player to connect Discord with your in-game{' '}
                <code className="font-mono font-bold text-zinc-800">{activeCommand}</code> code
                above!
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {profiles.map((profile) => {
                const isSelected = highlightedProfile?.id === profile.id;
                return (
                  <button
                    key={profile.id}
                    type="button"
                    onClick={() => {
                      setSelectedProfile(profile);
                      window.history.replaceState(
                        {},
                        '',
                        `/verify?player=${encodeURIComponent(profile.minecraftName)}`
                      );
                    }}
                    className={`cursor-pointer text-left border-2 site-ink-border rounded-2xl p-4 transition-all hover:-translate-y-0.5 ${
                      isSelected
                        ? 'site-surface-bg shadow-[0_5px_0_var(--ink-color)]'
                        : 'bg-white hover:site-surface-bg'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <MinecraftAvatar
                          ign={profile.minecraftName}
                          className="w-12 h-12 rounded-xl border border-zinc-900/20"
                        />
                        <div className="min-w-0">
                          <h3 className="font-poster text-xl font-extrabold uppercase leading-none text-zinc-950 truncate">
                            {profile.minecraftName}
                          </h3>
                          <div className="mt-1 flex items-center gap-1.5 text-xs text-zinc-600 truncate">
                            <img
                              src={profile.discordAvatarUrl}
                              alt={profile.discordUsername}
                              referrerPolicy="no-referrer"
                              className="w-4 h-4 rounded-full object-cover shrink-0"
                            />
                            <span className="font-mono truncate">@{profile.discordUsername}</span>
                          </div>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono font-extrabold uppercase text-emerald-800 shrink-0">
                        {profile.edition === 'bedrock' ? 'PE' : 'JAVA'}
                      </span>
                    </div>

                    {profile.bio && (
                      <p className="mt-3 text-xs text-zinc-700 line-clamp-2 leading-relaxed">
                        {profile.bio}
                      </p>
                    )}

                    <div className="mt-3 pt-2.5 border-t border-zinc-900/10 flex items-center justify-between gap-2 text-[11px] font-bold text-zinc-600">
                      <span className="truncate">{profile.favoriteMode || 'Survival SMP'}</span>
                      <span className="font-mono tabular-nums shrink-0">
                        {profile.clan ? profile.clan : formatDateShort(profile.verifiedAt)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
