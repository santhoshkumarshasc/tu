import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, LogOut, RefreshCw, Vote } from 'lucide-react';
import { signInWithPopup, type User } from 'firebase/auth';
import { auth, formatFirebaseAuthError, googleProvider, safeSignOut } from '../../firebase';
import type {
  RecruitmentConfig,
  VotingCampaign,
  VotingTally,
  VotingUserBallot,
} from '../../types';
import { castVotingBallot, fetchVotingState } from '../../services/firestoreService';
import { VotingCampaignCard } from '../VotingCampaignCard';

interface VotePageProps {
  config: RecruitmentConfig;
  campaigns: VotingCampaign[];
  campaignsLoading: boolean;
  user: User | null;
}

type VoteFilter = 'all' | 'active' | 'closed';

const DISCORD_SVG = (
  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
  </svg>
);

export const VotePage: React.FC<VotePageProps> = ({
  config,
  campaigns,
  campaignsLoading,
  user,
}) => {
  const [filter, setFilter] = useState<VoteFilter>('all');
  const [tallies, setTallies] = useState<Record<string, VotingTally>>({});
  const [myVotes, setMyVotes] = useState<Record<string, VotingUserBallot>>({});
  const [discordUser, setDiscordUser] = useState<{ connected: boolean; name: string | null }>({
    connected: false,
    name: null,
  });
  const [preferredProvider, setPreferredProvider] = useState<'discord' | 'google'>('discord');
  const [loadingState, setLoadingState] = useState(false);
  const [connectingDiscord, setConnectingDiscord] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [stateError, setStateError] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const highlightedId = useMemo(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('id')?.trim() || null;
  }, []);

  const campaignIdsKey = useMemo(
    () => campaigns.map((c) => c.id).sort().join(','),
    [campaigns]
  );

  const refreshState = useCallback(async () => {
    setLoadingState(true);
    setStateError(null);
    try {
      const ids = campaignIdsKey ? campaignIdsKey.split(',').filter(Boolean) : [];
      const res = await fetchVotingState(ids);
      setTallies(res.tallies);
      setMyVotes(res.myVotes);
      setDiscordUser({
        connected: res.auth.discordConnected,
        name: res.auth.discordName,
      });
    } catch (err) {
      setStateError(err instanceof Error ? err.message : 'Could not refresh live vote totals.');
    } finally {
      setLoadingState(false);
    }
  }, [campaignIdsKey]);

  useEffect(() => {
    void refreshState();
  }, [refreshState, user?.uid]);

  // Fast real-time sync via SSE stream (zero polling overhead) + tab focus refresh
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let source: EventSource | null = null;
    if (typeof window.EventSource === 'function') {
      source = new EventSource('/api/voting/stream');
      source.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as {
            campaignId?: string;
            optionCounts?: Record<string, number>;
            totalVotes?: number;
          };
          if (!data || !data.campaignId || !data.optionCounts || typeof data.totalVotes !== 'number') {
            return;
          }
          setTallies((prev) => ({
            ...prev,
            [data.campaignId as string]: {
              optionCounts: data.optionCounts as Record<string, number>,
              totalVotes: Math.max(0, data.totalVotes as number),
            },
          }));
        } catch {
          // ignore malformed stream packet
        }
      };
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshState();
      }
    };
    window.addEventListener('focus', handleVisibility);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      source?.close();
      window.removeEventListener('focus', handleVisibility);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [refreshState]);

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
        setPreferredProvider('discord');
        void refreshState();
      } else if (payload.type === 'OAUTH_AUTH_ERROR') {
        if (pollTimerRef.current) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        setConnectingDiscord(false);
        setAuthError(payload.error || 'Discord sign-in failed. Please try again.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    };
  }, [refreshState]);

  useEffect(() => {
    if (!highlightedId || campaigns.length === 0) return;
    const el = document.getElementById(`vote-${highlightedId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedId, campaigns.length]);

  const handleConnectDiscord = async () => {
    setAuthError(null);
    setConnectingDiscord(true);
    try {
      const resp = await fetch('/api/auth/url?returnTo=/vote', { credentials: 'include' });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        url?: string;
        error?: string;
      };
      if (!resp.ok || !data.url) {
        setConnectingDiscord(false);
        setAuthError(
          data.error ||
            'Discord login is not configured yet. Ask an admin to save Discord OAuth credentials in Admin → QR & Verify.'
        );
        return;
      }
      const width = 500;
      const height = 700;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
      const popup = window.open(
        data.url,
        'tamil_ulagam_vote_discord_oauth',
        `width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes`
      );
      if (!popup) {
        setConnectingDiscord(false);
        setAuthError('Popup was blocked. Allow popups for this site and click Sign in with Discord again.');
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
          void refreshState();
        }
      }, 450);
    } catch {
      setConnectingDiscord(false);
      setAuthError('Could not start Discord login right now.');
    }
  };

  const handleDiscordLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      setDiscordUser({ connected: false, name: null });
      void refreshState();
    } catch {
      setAuthError('Unable to sign out of Discord right now.');
    }
  };

  const handleSignInGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      setPreferredProvider('google');
    } catch (err) {
      const friendly = formatFirebaseAuthError(err);
      if (friendly) {
        setAuthError(friendly);
      }
    }
  };

  const handleCastVote = async (campaignId: string, optionId: string) => {
    const campaign = campaigns.find((c) => c.id === campaignId);
    const providerHint =
      campaign?.loginMode === 'discord'
        ? 'discord'
        : campaign?.loginMode === 'google'
        ? 'google'
        : preferredProvider;
    const res = await castVotingBallot({
      campaignId,
      optionId,
      preferredProvider: providerHint,
    });
    setTallies((prev) => ({
      ...prev,
      [campaignId]: {
        optionCounts: res.optionCounts,
        totalVotes: res.totalVotes,
      },
    }));
    setMyVotes((prev) => ({
      ...prev,
      [campaignId]: res.myVote,
    }));
  };

  const filteredCampaigns = useMemo(() => {
    const now = Date.now();
    return [...campaigns]
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0);
      })
      .filter((c) => {
        const closed = c.status === 'closed' || Boolean(c.closesAt && c.closesAt.getTime() <= now);
        if (filter === 'active') return !closed;
        if (filter === 'closed') return closed;
        return true;
      });
  }, [campaigns, filter]);

  const custom = config.siteCustomization;
  const pageTitle = custom.votePageTitle?.trim() || 'COMMUNITY VOTING';
  const pageSubtitle =
    custom.votePageSubtitle?.trim() ||
    'Sign in with Discord or Google to cast your vote on upcoming SMP features, events, and community decisions.';

  const googleConnected = Boolean(user);

  return (
    <div className="site-container py-8 sm:py-12 space-y-8">
      {/* Page Hero */}
      <section className="site-surface-bg border-2 site-ink-border site-card-radius p-6 sm:p-8 shadow-[0_10px_0_var(--ink-color)] space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <h1 className="font-poster text-4xl sm:text-5xl font-extrabold uppercase tracking-wide site-ink-text leading-none text-balance">
              {pageTitle}
            </h1>
            <p className="text-sm sm:text-base site-ink-muted leading-relaxed">
              {pageSubtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void refreshState()}
            disabled={loadingState}
            className="cursor-pointer self-start lg:self-auto inline-flex items-center gap-2 px-4 py-2.5 site-btn-radius bg-white border-2 site-ink-border text-xs font-extrabold uppercase tracking-wider site-ink-text hover:bg-zinc-50 transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingState ? 'animate-spin' : ''}`} />
            Refresh Counts
          </button>
        </div>

        {/* Account Login Strip */}
        <div className="pt-5 border-t site-ink-soft-border flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="text-xs font-medium site-ink-muted space-y-1">
            <p className="font-bold site-ink-text">
              {discordUser.connected && googleConnected
                ? `Signed in with Discord (${discordUser.name || 'Connected'}) and Google (${user?.displayName || user?.email || 'Connected'})`
                : discordUser.connected
                ? `Signed in with Discord as ${discordUser.name || 'Member'}`
                : googleConnected
                ? `Signed in with Google as ${user?.displayName || user?.email || 'Member'}`
                : 'Sign in with Discord or Google below to unlock voting.'}
            </p>
            {discordUser.connected && googleConnected && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <span>Vote as:</span>
                <button
                  type="button"
                  onClick={() => setPreferredProvider('discord')}
                  className={`cursor-pointer px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                    preferredProvider === 'discord'
                      ? 'bg-[#5865F2] text-white'
                      : 'bg-white site-ink-text border site-ink-soft-border'
                  }`}
                >
                  Discord
                </button>
                <button
                  type="button"
                  onClick={() => setPreferredProvider('google')}
                  className={`cursor-pointer px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                    preferredProvider === 'google'
                      ? 'site-accent-bg text-white'
                      : 'bg-white site-ink-text border site-ink-soft-border'
                  }`}
                >
                  Google
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {discordUser.connected ? (
              <button
                type="button"
                onClick={() => void handleDiscordLogout()}
                className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius bg-white border site-ink-soft-border text-xs font-bold site-ink-text hover:bg-zinc-50 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out Discord
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleConnectDiscord()}
                disabled={connectingDiscord}
                className="cursor-pointer inline-flex items-center gap-2 px-4 py-2.5 site-btn-radius bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-extrabold uppercase tracking-wider transition-colors disabled:opacity-60 min-h-[42px]"
              >
                {connectingDiscord ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  DISCORD_SVG
                )}
                Login with Discord
              </button>
            )}

            {googleConnected ? (
              <button
                type="button"
                onClick={() => void safeSignOut()}
                className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 site-btn-radius bg-white border site-ink-soft-border text-xs font-bold site-ink-text hover:bg-zinc-50 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out Google
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignInGoogle()}
                className="cursor-pointer inline-flex items-center gap-2 px-4 py-2.5 site-btn-radius bg-white border-2 site-ink-border hover:bg-zinc-50 site-ink-text text-xs font-extrabold uppercase tracking-wider transition-colors min-h-[42px]"
              >
                Login with Google
              </button>
            )}
          </div>
        </div>

        {(authError || stateError) && (
          <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 site-btn-radius px-3.5 py-2.5">
            {authError || stateError}
          </p>
        )}
      </section>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-white border site-ink-soft-border site-btn-radius">
          {(
            [
              { id: 'all', label: 'All Votes' },
              { id: 'active', label: 'Open Now' },
              { id: 'closed', label: 'Closed' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`cursor-pointer px-4 py-2 text-xs font-bold rounded-md transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'site-header-bg text-white'
                  : 'site-ink-text hover:bg-zinc-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <p className="text-xs font-medium site-ink-muted tabular-nums">
          {filteredCampaigns.length}{' '}
          {filteredCampaigns.length === 1 ? 'vote' : 'votes'} shown
        </p>
      </div>

      {/* Campaigns List */}
      {campaignsLoading ? (
        <div className="py-16 flex items-center justify-center gap-2 text-sm font-semibold site-ink-muted">
          <Loader2 className="w-5 h-5 animate-spin" />
          Loading voting campaigns...
        </div>
      ) : filteredCampaigns.length === 0 ? (
        <div className="bg-white border-2 site-ink-border site-card-radius p-10 text-center shadow-[0_8px_0_var(--ink-color)] space-y-2">
          <Vote className="w-8 h-8 mx-auto site-accent-text" />
          <h2 className="font-poster text-2xl font-extrabold uppercase site-ink-text">
            No Voting Campaigns Yet
          </h2>
          <p className="text-sm site-ink-muted max-w-md mx-auto">
            {filter === 'all'
              ? 'Admins can create and customize community voting campaigns anytime from the Admin Panel → Voting tab.'
              : 'Try switching the filter above to see all community votes.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6">
          {filteredCampaigns.map((campaign) => (
            <VotingCampaignCard
              key={campaign.id}
              campaign={campaign}
              tally={tallies[campaign.id]}
              myVote={myVotes[campaign.id]}
              discordConnected={discordUser.connected}
              googleConnected={googleConnected}
              highlighted={highlightedId === campaign.id}
              onCastVote={handleCastVote}
              onConnectDiscord={() => void handleConnectDiscord()}
              onSignInGoogle={() => void handleSignInGoogle()}
            />
          ))}
        </div>
      )}
    </div>
  );
};
