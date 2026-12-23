import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  Clock,
  ExternalLink,
  Link2,
  Loader2,
  Lock,
  Pin,
  Sparkles,
  X,
} from 'lucide-react';
import type { CommunityPoll } from '../types';
import { isSafePollActionLinkUrl } from '../validation/schemas';
import {
  canSelectPollOption,
  formatOptionVoteSummary,
  formatPollCountdown,
  reconcilePendingOptionAfterSync,
  resolveNextPendingOption,
} from '../utils/pollVoting';

interface PollCardProps {
  poll: CommunityPoll;
  userVoteOptionId?: string | null;
  previewMode?: boolean;
  onVote?: (pollId: string, optionId: string) => Promise<void>;
}

function getRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 0;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function formatCloseTime(date: Date | null): string {
  if (!date) return '';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

function getAnimationTiming(speed: CommunityPoll['design']['animationSpeed']): {
  cssDuration: string;
  springStiffness: number;
  springDamping: number;
  barDuration: number;
} {
  switch (speed) {
    case 'slow':
      return { cssDuration: '4.6s', springStiffness: 220, springDamping: 24, barDuration: 0.9 };
    case 'fast':
      return { cssDuration: '1.7s', springStiffness: 460, springDamping: 20, barDuration: 0.35 };
    case 'normal':
    default:
      return { cssDuration: '2.9s', springStiffness: 340, springDamping: 22, barDuration: 0.6 };
  }
}

export const PollCard: React.FC<PollCardProps> = ({
  poll,
  userVoteOptionId = null,
  previewMode = false,
  onVote,
}) => {
  const [previewVoteId, setPreviewVoteId] = useState<string | null>(null);
  const [pendingOptionId, setPendingOptionId] = useState<string | null>(null);
  const [submittingOptionId, setSubmittingOptionId] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [bannerFailed, setBannerFailed] = useState(false);
  const [failedOptImgs, setFailedOptImgs] = useState<Record<string, boolean>>({});
  const [copiedLink, setCopiedLink] = useState(false);

  const pollSharePath = `/polls/${encodeURIComponent(poll.customSlug?.trim() || poll.id)}`;
  const safeActionUrl = (() => {
    const raw = (poll.actionLinkUrl || '').trim();
    if (!raw || !isSafePollActionLinkUrl(raw)) return '';
    return raw;
  })();
  const isExternalAction = /^https?:\/\//i.test(safeActionUrl);

  const handleCopyLink = () => {
    if (previewMode) return;
    const url = `${window.location.origin}${pollSharePath}`;
    const markCopied = () => {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    };
    const fallbackCopy = () => {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = url;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        if (ok) markCopied();
      } catch {
        // Clipboard unavailable
      }
    };
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      void navigator.clipboard.writeText(url).then(markCopied).catch(fallbackCopy);
    } else {
      fallbackCopy();
    }
  };

  const { design } = poll;
  const anim = getAnimationTiming(design.animationSpeed);

  const activeVoteId = previewMode ? previewVoteId : userVoteOptionId;

  const effectiveCounts: Record<string, number> = { ...poll.optionCounts };
  let effectiveTotal = poll.totalVotes;
  if (previewMode && previewVoteId) {
    effectiveCounts[previewVoteId] = (effectiveCounts[previewVoteId] ?? 0) + 1;
    effectiveTotal += 1;
  }

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!poll.closesAt) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [poll.closesAt]);

  const countdown = formatPollCountdown(poll.closesAt ? poll.closesAt.getTime() : null, nowMs);
  const isExpired = countdown.expired;
  const isClosed = poll.status !== 'active' || isExpired || Boolean(poll.archived);

  const shouldUseDarkText = (() => {
    if (design.textTone === 'dark') return true;
    if (design.textTone === 'light') return false;
    if (design.backgroundType === 'image' && design.bgImageUrl && !imgFailed) {
      return false;
    }
    return getRelativeLuminance(design.bgColor1) > 0.45;
  })();

  const showResults =
    isClosed ||
    poll.resultsVisibility === 'always' ||
    Boolean(activeVoteId);

  const optionIdsKey = poll.options.map((o) => o.id).join(',');

  useEffect(() => {
    setPendingOptionId((prev) =>
      reconcilePendingOptionAfterSync(prev, {
        isClosed,
        allowChangeVote: poll.allowChangeVote,
        activeVoteId,
        optionIds: poll.options.map((o) => o.id),
      })
    );
  }, [isClosed, poll.allowChangeVote, activeVoteId, optionIdsKey]);

  const canClickOption = (optId: string): boolean => {
    return canSelectPollOption({
      status: poll.status,
      closesAtMs: poll.closesAt ? poll.closesAt.getTime() : null,
      allowChangeVote: poll.allowChangeVote,
      activeVoteId,
      optionId: optId,
      submittingOptionId,
      previewMode,
    });
  };

  const handleOptionClick = (optId: string) => {
    setLocalError(null);
    if (!canClickOption(optId)) return;
    if (previewMode && previewVoteId === optId && pendingOptionId === null) {
      setPreviewVoteId(null);
      return;
    }
    setPendingOptionId((prev) =>
      resolveNextPendingOption(prev, optId, activeVoteId, previewMode)
    );
  };

  const handleCancelPending = () => {
    if (submittingOptionId !== null) return;
    setPendingOptionId(null);
    setLocalError(null);
  };

  const handleConfirmVote = async () => {
    if (!pendingOptionId) return;
    setLocalError(null);
    if (!canClickOption(pendingOptionId)) {
      setPendingOptionId(null);
      return;
    }
    const targetOptionId = pendingOptionId;
    if (previewMode) {
      setPreviewVoteId(targetOptionId);
      setPendingOptionId(null);
      return;
    }
    if (!onVote || inFlightRef.current) return;
    inFlightRef.current = true;
    setSubmittingOptionId(targetOptionId);
    try {
      await onVote(poll.id, targetOptionId);
      setPendingOptionId(null);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to record vote.');
    } finally {
      inFlightRef.current = false;
      setSubmittingOptionId(null);
    }
  };

  const pendingOption = pendingOptionId
    ? poll.options.find((opt) => opt.id === pendingOptionId) || null
    : null;

  const optionRadiusClass =
    design.optionRadius === 'pill'
      ? 'rounded-full'
      : design.optionRadius === 'sharp'
      ? 'rounded-md'
      : 'rounded-2xl';

  const cardRadiusClass =
    design.optionRadius === 'sharp' ? 'rounded-xl' : 'rounded-3xl';

  const backgroundStyle: React.CSSProperties = (() => {
    if (design.backgroundType === 'solid') {
      return { backgroundColor: design.bgColor1 };
    }
    if (design.backgroundType === 'mesh') {
      return {
        backgroundColor: design.bgColor1,
        backgroundImage: `radial-gradient(circle at 12% 14%, ${design.bgColor2}CC 0%, transparent 52%), radial-gradient(circle at 88% 82%, ${design.accentColor}55 0%, transparent 54%)`,
      };
    }
    return {
      backgroundColor: design.bgColor1,
      backgroundImage: `linear-gradient(135deg, ${design.bgColor1} 0%, ${design.bgColor2} 100%)`,
    };
  })();

  const patternOverlayStyle: React.CSSProperties | null = (() => {
    const lineColor = shouldUseDarkText ? 'rgba(5, 46, 22, 0.08)' : 'rgba(255, 255, 255, 0.08)';
    if (design.bgPattern === 'grid') {
      return {
        backgroundImage: `linear-gradient(to right, ${lineColor} 1px, transparent 1px), linear-gradient(to bottom, ${lineColor} 1px, transparent 1px)`,
        backgroundSize: '26px 26px',
      };
    }
    if (design.bgPattern === 'diagonal') {
      return {
        backgroundImage: `repeating-linear-gradient(-45deg, ${lineColor} 0px, ${lineColor} 2px, transparent 2px, transparent 14px)`,
      };
    }
    if (design.bgPattern === 'dots') {
      return {
        backgroundImage: `radial-gradient(${lineColor} 1.5px, transparent 1.5px)`,
        backgroundSize: '18px 18px',
      };
    }
    return null;
  })();

  const cardFrameStyle: React.CSSProperties = (() => {
    if (design.cardStyle === 'neon_frame') {
      return {
        border: `2px solid ${design.accentColor}`,
        boxShadow: `0 0 28px ${design.accentColor}38, 0 14px 32px rgba(0, 0, 0, 0.28)`,
      };
    }
    if (design.cardStyle === 'glass') {
      return {
        border: shouldUseDarkText
          ? '1px solid rgba(15, 23, 42, 0.16)'
          : '1px solid rgba(255, 255, 255, 0.24)',
        boxShadow: '0 16px 38px rgba(0, 0, 0, 0.18)',
      };
    }
    if (design.cardStyle === 'minimal') {
      return {
        border: shouldUseDarkText
          ? '1.5px solid rgba(5, 46, 22, 0.18)'
          : '1.5px solid rgba(255, 255, 255, 0.18)',
        boxShadow: '0 8px 22px rgba(0, 0, 0, 0.08)',
      };
    }
    // poster
    return {
      border: shouldUseDarkText
        ? '2px solid rgba(5, 46, 22, 0.85)'
        : '2px solid rgba(255, 255, 255, 0.2)',
      boxShadow: '0 14px 32px rgba(0, 0, 0, 0.2)',
    };
  })();

  const primaryTextClass = shouldUseDarkText ? 'text-zinc-900' : 'text-white';
  const mutedTextClass = shouldUseDarkText ? 'text-zinc-700' : 'text-white/80';

  const statusText =
    poll.status === 'draft'
      ? 'Draft'
      : isClosed
      ? 'Closed'
      : 'Live Now';

  return (
    <article
      style={
        {
          ...backgroundStyle,
          ...cardFrameStyle,
          '--poll-anim-duration': anim.cssDuration,
        } as React.CSSProperties
      }
      className={`relative overflow-hidden ${cardRadiusClass} p-5 sm:p-7 flex flex-col justify-between gap-5 transition-shadow`}
    >
      {/* Background Image Layer when selected */}
      {design.backgroundType === 'image' && design.bgImageUrl && !imgFailed && (
        <img
          src={design.bgImageUrl}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none"
        />
      )}

      {/* Contrast Scrim for Background Image or Glass Effect */}
      {design.backgroundType === 'image' && design.bgImageUrl && !imgFailed && (
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundColor: shouldUseDarkText
              ? `rgba(255, 255, 255, ${design.bgOverlayOpacity / 100})`
              : `rgba(5, 14, 10, ${design.bgOverlayOpacity / 100})`,
          }}
        />
      )}

      {/* Optional CSS Geometric Pattern Overlay */}
      {patternOverlayStyle && (
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={patternOverlayStyle}
        />
      )}

      {/* Glass Inner Backdrop Tint */}
      {design.cardStyle === 'glass' && (
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none backdrop-blur-md"
          style={{
            background: shouldUseDarkText
              ? 'rgba(255, 255, 255, 0.25)'
              : 'rgba(10, 18, 15, 0.24)',
          }}
        />
      )}

      {/* CARD CONTENT */}
      <div className="relative z-10 flex flex-col gap-5 h-full justify-between">
        {/* Header Metadata + Question */}
        <div className="space-y-2.5">
          <div
            className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-extrabold uppercase tracking-[0.14em] ${mutedTextClass}`}
          >
            <div className="flex flex-wrap items-center gap-2">
              {poll.category && (
                <span style={{ color: design.accentColor }}>{poll.category}</span>
              )}
              {poll.category && <span aria-hidden="true">·</span>}
              <span>{statusText}</span>
              {poll.pinned && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1" style={{ color: design.accentColor }}>
                    <Pin className="w-3 h-3" />
                    Featured
                  </span>
                </>
              )}
            </div>

            <span className="font-mono tabular-nums">
              {effectiveTotal.toLocaleString()} {effectiveTotal === 1 ? 'Vote' : 'Votes'}
            </span>
          </div>

          {design.bannerImageUrl && !bannerFailed && (
            <div className="overflow-hidden rounded-2xl border border-white/20 bg-black/15">
              <img
                src={design.bannerImageUrl}
                alt=""
                referrerPolicy="no-referrer"
                onError={() => setBannerFailed(true)}
                className="w-full max-h-48 object-cover block"
              />
            </div>
          )}

          <h3
            className={`font-poster text-2xl sm:text-3xl font-extrabold uppercase leading-[1.06] tracking-tight whitespace-pre-line break-words ${primaryTextClass}`}
          >
            {poll.question}
          </h3>

          {poll.description && (
            <p className={`text-xs sm:text-sm leading-relaxed whitespace-pre-line break-words ${mutedTextClass}`}>
              {poll.description}
            </p>
          )}

          {poll.liveUpdateNote?.trim() && (
            <div
              className={`rounded-xl border px-3 py-2 text-[11px] font-bold flex items-start gap-2 ${
                shouldUseDarkText
                  ? 'bg-emerald-50 border-emerald-600/30 text-emerald-950'
                  : 'bg-white/12 border-white/25 text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: design.accentColor }} />
              <span className="leading-snug">
                <strong className="uppercase tracking-wider mr-1">Live Update:</strong>
                {poll.liveUpdateNote.trim()}
              </span>
            </div>
          )}

          {poll.tags && poll.tags.length > 0 && (
            <p className={`text-[10px] font-mono font-bold uppercase tracking-wider ${mutedTextClass}`}>
              {poll.tags.map((t) => `#${t}`).join('  ·  ')}
            </p>
          )}
        </div>

        {/* Option Buttons */}
        <div className="space-y-2.5">
          {poll.options.map((opt) => {
            const count = effectiveCounts[opt.id] ?? 0;
            const pct =
              effectiveTotal > 0 ? Math.round((count / effectiveTotal) * 100) : 0;
            const isSelected = activeVoteId === opt.id;
            const isPending = pendingOptionId === opt.id;
            const isLoading = submittingOptionId === opt.id;
            const clickable = canClickOption(opt.id);
            const isGlow = design.buttonAnimation === 'pulse_glow';
            const isSheen = design.buttonAnimation === 'sheen_sweep';
            const isLift3d = design.buttonAnimation === 'lift_3d';
            const isBounce = design.buttonAnimation === 'bounce_pop';
            const isSlideFill = design.buttonAnimation === 'slide_fill';

            return (
              <motion.button
                key={opt.id}
                type="button"
                disabled={!clickable}
                aria-pressed={isSelected || isPending}
                onClick={() => handleOptionClick(opt.id)}
                whileHover={
                  clickable
                    ? isBounce
                      ? { scale: 1.025, y: -2 }
                      : isLift3d
                      ? { y: -3 }
                      : { scale: 1.01 }
                    : undefined
                }
                whileTap={
                  clickable
                    ? isBounce
                      ? { scale: 0.96 }
                      : isLift3d
                      ? { y: 2 }
                      : { scale: 0.985 }
                    : undefined
                }
                transition={{
                  type: 'spring',
                  stiffness: anim.springStiffness,
                  damping: anim.springDamping,
                }}
                style={{
                  borderColor:
                    isPending || isSelected
                      ? opt.color
                      : shouldUseDarkText
                      ? 'rgba(5, 46, 22, 0.2)'
                      : 'rgba(255, 255, 255, 0.22)',
                  backgroundColor: shouldUseDarkText
                    ? isPending
                      ? 'rgba(255, 255, 255, 0.98)'
                      : 'rgba(255, 255, 255, 0.85)'
                    : isPending
                    ? 'rgba(255, 255, 255, 0.19)'
                    : 'rgba(255, 255, 255, 0.1)',
                  boxShadow: isLift3d
                    ? `0 4px 0 ${isSelected || isPending ? opt.color : 'rgba(0,0,0,0.38)'}`
                    : isPending
                    ? `0 0 0 2px ${opt.color}55`
                    : undefined,
                }}
                className={`group relative w-full overflow-hidden ${optionRadiusClass} border-2 px-4 py-3 text-left transition-colors ${
                  clickable ? 'cursor-pointer' : 'cursor-default'
                }`}
              >
                {/* Animated Compositor Fill Bar (scaleX) */}
                <motion.div
                  aria-hidden="true"
                  initial={false}
                  animate={{
                    scaleX: showResults ? Math.max(pct > 0 ? 0.03 : 0, pct / 100) : 0,
                  }}
                  transition={{
                    duration: anim.barDuration,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  style={{
                    originX: 0,
                    backgroundColor: opt.color,
                    opacity: isSelected ? 0.34 : 0.22,
                  }}
                  className="absolute inset-0 pointer-events-none"
                />

                {/* Hover Slide Fill overlay when animation === slide_fill */}
                {isSlideFill && clickable && (
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: opt.color }}
                    className="absolute inset-0 opacity-0 group-hover:opacity-15 origin-left scale-x-0 group-hover:scale-x-100 transition-transform duration-300 pointer-events-none"
                  />
                )}

                {/* Sheen Sweep Animation Layer */}
                {isSheen && clickable && (
                  <span
                    aria-hidden="true"
                    className="poll-sheen-layer absolute inset-y-0 left-0 w-1/3 pointer-events-none"
                    style={{
                      background:
                        'linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.32), transparent)',
                    }}
                  />
                )}

                {/* Pulse Glow Border Aura */}
                {isGlow && (clickable || isSelected) && (
                  <span
                    aria-hidden="true"
                    className={`poll-glow-ring absolute inset-0 ${optionRadiusClass} pointer-events-none`}
                    style={{
                      boxShadow: `inset 0 0 16px ${opt.color}66`,
                    }}
                  />
                )}

                {/* Option Foreground Content */}
                <div className="relative z-10 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {opt.imageUrl && !failedOptImgs[opt.id] ? (
                      <img
                        src={opt.imageUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedOptImgs((prev) => ({ ...prev, [opt.id]: true }))
                        }
                        className="w-9 h-9 rounded-lg object-cover border border-white/30 bg-black/20 shrink-0"
                      />
                    ) : opt.emoji ? (
                      <span
                        aria-hidden="true"
                        className="text-lg leading-none shrink-0 w-7 text-center select-none"
                      >
                        {opt.emoji}
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className="w-3 h-3 rounded-full shrink-0 border border-black/20"
                        style={{ backgroundColor: opt.color }}
                      />
                    )}
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-extrabold leading-snug whitespace-pre-line break-words ${primaryTextClass}`}
                      >
                        {opt.label}
                      </p>
                      {opt.subtitle && (
                        <p className={`text-[11px] leading-snug whitespace-pre-line break-words mt-0.5 ${mutedTextClass}`}>
                          {opt.subtitle}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isLoading && (
                      <Loader2 className={`w-4 h-4 animate-spin ${primaryTextClass}`} />
                    )}
                    {isPending && !isSelected && !isLoading && (
                      <span
                        className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full text-white"
                        style={{ backgroundColor: opt.color }}
                      >
                        Selected
                      </span>
                    )}
                    {isSelected && !isLoading && (
                      <span
                        className="inline-flex items-center justify-center w-5 h-5 rounded-full text-white"
                        style={{ backgroundColor: opt.color }}
                        title="Your vote"
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </span>
                    )}
                    {showResults && (
                      <span
                        data-testid={`poll-option-count-${opt.id}`}
                        className={`font-mono text-[11px] sm:text-xs font-extrabold tabular-nums whitespace-nowrap ${primaryTextClass}`}
                      >
                        {formatOptionVoteSummary(count, pct)}
                      </span>
                    )}
                  </div>
                </div>
              </motion.button>
            );
          })}
        </div>

        {/* Vote Confirmation Bar */}
        {pendingOption && !isClosed && (
          <div
            data-testid="poll-confirm-bar"
            className={`rounded-2xl border-2 px-4 py-3 flex flex-wrap items-center justify-between gap-3 transition-all ${
              shouldUseDarkText
                ? 'bg-white/95 border-emerald-900/20 text-zinc-900'
                : 'bg-black/35 border-white/25 text-white backdrop-blur-sm'
            }`}
          >
            <div className="min-w-0 flex items-center gap-2">
              <span
                aria-hidden="true"
                className="w-3 h-3 rounded-full shrink-0 border border-white/40"
                style={{ backgroundColor: pendingOption.color }}
              />
              <p className="text-xs sm:text-sm font-extrabold truncate">
                {activeVoteId ? 'Switch vote to: ' : 'Ready to confirm: '}
                <span className="underline decoration-2 underline-offset-2">
                  {pendingOption.emoji ? `${pendingOption.emoji} ` : ''}
                  {pendingOption.label}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={submittingOptionId !== null}
                onClick={handleCancelPending}
                className={`cursor-pointer disabled:opacity-50 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-extrabold uppercase tracking-wider border transition-opacity hover:opacity-85 ${
                  shouldUseDarkText
                    ? 'border-zinc-900/20 text-zinc-700 bg-zinc-100'
                    : 'border-white/25 text-white/90 bg-white/10'
                }`}
              >
                <X className="w-3.5 h-3.5" />
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingOptionId !== null}
                onClick={() => void handleConfirmVote()}
                style={{
                  backgroundColor: pendingOption.color,
                  color: getRelativeLuminance(pendingOption.color) > 0.45 ? '#052E16' : '#FFFFFF',
                }}
                className="cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-extrabold uppercase tracking-wider shadow-md hover:brightness-105 transition-all"
              >
                {submittingOptionId !== null ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Confirming...
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                    Confirm Vote
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Optional Custom Poll Action Link */}
        {safeActionUrl && (
          <div>
            <a
              href={safeActionUrl}
              target={isExternalAction ? '_blank' : undefined}
              rel={isExternalAction ? 'noopener noreferrer' : undefined}
              style={{
                backgroundColor: design.accentColor,
                color: getRelativeLuminance(design.accentColor) > 0.45 ? '#052E16' : '#FFFFFF',
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-extrabold uppercase tracking-wider shadow-sm hover:opacity-90 transition-opacity"
            >
              <span>{poll.actionLinkLabel?.trim() || 'Open Link'}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}

        {/* Footer Hints & Error Prompt */}
        <div className="space-y-2 pt-1">
          {localError && (
            <p className="text-xs font-bold text-rose-300 bg-rose-950/75 rounded-xl px-3 py-2">
              {localError}
            </p>
          )}

          <div
            className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold ${mutedTextClass}`}
          >
            <div className="flex flex-wrap items-center gap-2">
              {isClosed ? (
                <span className="inline-flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  Voting closed
                </span>
              ) : pendingOption ? (
                <span className="inline-flex items-center gap-1">
                  <Check className="w-3 h-3" />
                  Click Confirm Vote above to lock in your choice
                </span>
              ) : previewMode ? (
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  {activeVoteId
                    ? poll.allowChangeVote
                      ? 'Preview voted · Click another option to test switch'
                      : 'Preview locked · Vote change disabled'
                    : 'Click an option above, then Confirm Vote to test'}
                </span>
              ) : activeVoteId ? (
                <span>
                  {poll.allowChangeVote
                    ? '1 vote per person/IP · Select another option to switch'
                    : '1 vote per person/IP · Vote locked in'}
                </span>
              ) : poll.resultsVisibility === 'after_vote' ? (
                <span>1 vote per person/IP · Vote to unlock live results</span>
              ) : (
                <span>1 vote per person/IP · Select an option &amp; confirm</span>
              )}
            </div>

            <div className="flex items-center gap-3">
              {!previewMode && (
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className={`inline-flex items-center gap-1 hover:opacity-100 opacity-85 transition-opacity cursor-pointer ${mutedTextClass}`}
                  title={`Copy link: ${pollSharePath}`}
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3 h-3" />
                      Copied link
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3 h-3" />
                      Copy link
                    </>
                  )}
                </button>
              )}

              {poll.closesAt ? (
                <span
                  className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                    countdown.urgent ? 'font-bold' : ''
                  }`}
                  title={`Closing date: ${formatCloseTime(poll.closesAt)}`}
                >
                  <Clock className="w-3 h-3" />
                  {countdown.label}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                  <Clock className="w-3 h-3" />
                  Open · Saved
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </article>
  );
};
