import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Lock,
  Loader2,
  Share2,
} from 'lucide-react';
import type { VotingCampaign, VotingTally, VotingUserBallot } from '../types';
import { AnimatedLeaderboardValue } from './AnimatedLeaderboardValue';

interface VotingCampaignCardProps {
  campaign: VotingCampaign;
  tally?: VotingTally;
  myVote?: VotingUserBallot;
  discordConnected: boolean;
  googleConnected: boolean;
  isPreview?: boolean;
  highlighted?: boolean;
  onCastVote?: (campaignId: string, optionId: string) => Promise<void>;
  onConnectDiscord?: () => void;
  onSignInGoogle?: () => void;
}

const DISCORD_ICON = (
  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
  </svg>
);

function formatDeadline(date: Date | null): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16);
  }
}

export const VotingCampaignCard: React.FC<VotingCampaignCardProps> = ({
  campaign,
  tally,
  myVote,
  discordConnected,
  googleConnected,
  isPreview = false,
  highlighted = false,
  onCastVote,
  onConnectDiscord,
  onSignInGoogle,
}) => {
  const [selectedOptionId, setSelectedOptionId] = useState<string>(myVote?.optionId || '');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!campaign.closesAt || campaign.closesAt.getTime() <= Date.now()) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [campaign.closesAt]);

  const isExpired = Boolean(campaign.closesAt && campaign.closesAt.getTime() <= nowMs);
  const isClosed = campaign.status === 'closed' || isExpired;
  const isDraft = campaign.status === 'draft';

  const canUseAccount = useMemo(() => {
    if (campaign.loginMode === 'discord') return discordConnected;
    if (campaign.loginMode === 'google') return googleConnected;
    return discordConnected || googleConnected;
  }, [campaign.loginMode, discordConnected, googleConnected]);

  const optionCounts = tally?.optionCounts || {};
  const totalVotes = tally?.totalVotes ?? 0;
  const showResults =
    isClosed || Boolean(myVote) || campaign.showResultsBeforeVote || isPreview;

  const canVoteNow = !isPreview && !isClosed && !isDraft && canUseAccount && (!myVote || campaign.allowChangeVote);
  const effectiveSelected = selectedOptionId || myVote?.optionId || '';

  const loginRequirementLabel =
    campaign.loginMode === 'discord'
      ? 'Discord login required'
      : campaign.loginMode === 'google'
      ? 'Google login required'
      : 'Discord or Google login';

  const deadlineText = formatDeadline(campaign.closesAt);

  const handleSubmit = async () => {
    if (!onCastVote || !effectiveSelected || !canVoteNow) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await onCastVote(campaign.id, effectiveSelected);
      setFeedback({
        type: 'ok',
        text: myVote ? 'Your vote has been updated.' : 'Your vote has been recorded.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit vote.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleShare = async () => {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}/vote?id=${encodeURIComponent(campaign.id)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <article
      id={`vote-${campaign.id}`}
      className={`bg-white dark:bg-[#1B1317] border-2 site-card-radius overflow-hidden transition-shadow ${
        highlighted
          ? 'border-[#15803D] shadow-[0_10px_0_var(--ink-color)]'
          : 'site-ink-border dark:border-zinc-700 shadow-[0_8px_0_var(--ink-color)]'
      }`}
    >
      {campaign.bannerImageUrl && !bannerFailed && (
        <div className="relative h-40 sm:h-48 w-full overflow-hidden bg-zinc-900">
          <img
            src={campaign.bannerImageUrl}
            alt={campaign.title}
            referrerPolicy="no-referrer"
            onError={() => setBannerFailed(true)}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />
          <div className="absolute bottom-3 left-5 right-5 flex items-center justify-between text-xs font-semibold text-white/90">
            <span>{campaign.category || 'Community Vote'}</span>
            {isClosed ? <span>Closed</span> : isDraft ? <span>Draft</span> : <span>Open</span>}
          </div>
        </div>
      )}

      <div className="p-5 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
              <span className="font-semibold" style={{ color: campaign.accentColor }}>
                {campaign.category || 'Community Vote'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{isClosed ? 'Closed' : isDraft ? 'Draft' : 'Open'}</span>
              <span aria-hidden="true">·</span>
              <span>{loginRequirementLabel}</span>
              {campaign.pinned && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">Featured</span>
                </>
              )}
              {deadlineText && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="w-3.5 h-3.5" />
                    {isExpired ? 'Ended' : 'Ends'} {deadlineText}
                  </span>
                </>
              )}
            </div>

            <h3 className="font-poster text-2xl sm:text-3xl font-extrabold uppercase tracking-wide leading-tight text-zinc-900 dark:text-zinc-100 text-balance">
              {campaign.title}
            </h3>

            {campaign.description && (
              <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed max-w-2xl">
                {campaign.description}
              </p>
            )}
          </div>

          {!isPreview && (
            <button
              type="button"
              onClick={() => void handleShare()}
              className="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 site-btn-radius border border-zinc-300 dark:border-zinc-600 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
              aria-label="Copy vote link"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
              {copiedLink ? 'Copied Link' : 'Share'}
            </button>
          )}
        </div>

        {/* Options */}
        <div
          className={
            campaign.cardLayout === 'grid'
              ? 'grid grid-cols-1 sm:grid-cols-2 gap-3'
              : 'flex flex-col gap-2.5'
          }
        >
          {campaign.options.map((opt) => {
            const count = optionCounts[opt.id] ?? 0;
            const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
            const isSelected = effectiveSelected === opt.id;
            const isMyVotedOption = myVote?.optionId === opt.id;
            const optColor = /^#[0-9A-Fa-f]{6}$/.test(opt.color) ? opt.color : campaign.accentColor;

            return (
              <button
                key={opt.id}
                type="button"
                disabled={!canVoteNow || submitting}
                onClick={() => {
                  setSelectedOptionId(opt.id);
                  setFeedback(null);
                }}
                style={{
                  borderColor: isSelected || isMyVotedOption ? optColor : undefined,
                }}
                className={`relative overflow-hidden text-left site-btn-radius border-2 px-4 py-3.5 transition-all min-h-[54px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
                  canVoteNow ? 'cursor-pointer hover:opacity-95' : 'cursor-default'
                } ${
                  isSelected || isMyVotedOption
                    ? 'bg-zinc-50 dark:bg-[#241A1F]'
                    : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#1B1317]'
                }`}
              >
                {showResults && (
                  <div
                    className="absolute inset-y-0 left-0 opacity-15 pointer-events-none transition-transform duration-300 origin-left"
                    style={{
                      width: '100%',
                      backgroundColor: optColor,
                      transform: `scaleX(${Math.max(0, Math.min(1, pct / 100))})`,
                    }}
                  />
                )}

                <div className="relative z-10 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex items-center gap-3">
                    <span
                      className="w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center"
                      style={{
                        borderColor: optColor,
                        backgroundColor: isSelected || isMyVotedOption ? optColor : 'transparent',
                      }}
                    >
                      {(isSelected || isMyVotedOption) && (
                        <Check className="w-2.5 h-2.5 text-white stroke-[3]" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-zinc-900 dark:text-zinc-100 leading-snug">
                        {opt.label}
                      </p>
                      {opt.subtitle && (
                        <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 leading-snug">
                          {opt.subtitle}
                        </p>
                      )}
                    </div>
                  </div>

                  {showResults && (
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="font-mono text-sm font-extrabold text-zinc-900 dark:text-zinc-100">
                        <AnimatedLeaderboardValue
                          value={pct}
                          formatter={(v) => `${Math.round(v)}%`}
                          tone="dark"
                          showDelta={false}
                        />
                      </div>
                      <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                        <AnimatedLeaderboardValue
                          value={count}
                          formatter={(v) => {
                            const n = Math.round(v);
                            return `${n.toLocaleString()} ${n === 1 ? 'vote' : 'votes'}`;
                          }}
                          tone="dark"
                          showDelta={false}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Feedback */}
        {feedback && (
          <div
            className={`text-xs font-semibold flex items-center gap-2 ${
              feedback.type === 'ok'
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {feedback.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Footer / Actions */}
        <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-zinc-600 dark:text-zinc-400 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1">
            {showResults ? (
              <span className="font-semibold text-zinc-900 dark:text-zinc-200">
                <AnimatedLeaderboardValue
                  value={totalVotes}
                  formatter={(v) => {
                    const n = Math.round(v);
                    return `${n.toLocaleString()} total ${n === 1 ? 'vote' : 'votes'}`;
                  }}
                  tone="dark"
                  showDelta={false}
                />
              </span>
            ) : (
              <span className="inline-flex items-center gap-1">
                <Lock className="w-3.5 h-3.5" />
                Results reveal after voting
              </span>
            )}
            {myVote && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Voted via {myVote.provider === 'discord' ? 'Discord' : 'Google'}
                  {campaign.allowChangeVote && !isClosed ? ' (you can change)' : ' (locked)'}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isPreview && !isClosed && !isDraft && !canUseAccount && (
              <>
                {(campaign.loginMode === 'both' || campaign.loginMode === 'discord') &&
                  onConnectDiscord && (
                    <button
                      type="button"
                      onClick={onConnectDiscord}
                      className="cursor-pointer inline-flex items-center gap-2 px-4 py-2.5 site-btn-radius bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-extrabold uppercase tracking-wider transition-colors min-h-[42px]"
                    >
                      {DISCORD_ICON}
                      Sign in with Discord
                    </button>
                  )}
                {(campaign.loginMode === 'both' || campaign.loginMode === 'google') &&
                  onSignInGoogle && (
                    <button
                      type="button"
                      onClick={onSignInGoogle}
                      className="cursor-pointer inline-flex items-center gap-2 px-4 py-2.5 site-btn-radius border-2 site-ink-border bg-white hover:bg-zinc-50 text-zinc-900 text-xs font-extrabold uppercase tracking-wider transition-colors min-h-[42px]"
                    >
                      Sign in with Google
                    </button>
                  )}
              </>
            )}

            {canVoteNow && (
              <button
                type="button"
                disabled={submitting || !effectiveSelected}
                onClick={() => void handleSubmit()}
                style={{ backgroundColor: campaign.accentColor }}
                className="cursor-pointer inline-flex items-center gap-2 px-5 py-2.5 site-btn-radius text-white text-xs font-extrabold uppercase tracking-wider hover:opacity-95 transition-opacity disabled:opacity-50 min-h-[42px]"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {myVote ? 'Update Vote' : campaign.buttonLabel || 'Cast Vote'}
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
};
