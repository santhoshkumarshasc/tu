import React, { useEffect, useRef, useState } from 'react';
import { formatCompactNumber } from '../utils/smpFeatures';

interface AnimatedLeaderboardValueProps {
  /** Target numeric value to animate toward. */
  value: number;
  /** Optional externally tracked previous value (keeps animation intact across re-sorts/rank swaps). */
  previousValue?: number;
  /** Formatter applied to the interpolated numeric value during animation and at rest. */
  formatter?: (val: number) => string;
  /** Visual tone: 'dark' for white/light cards, 'light' for dark podium cards. */
  tone?: 'dark' | 'light';
  /** Where to anchor the floating delta indicator so it doesn't crowd nearby text. */
  deltaPosition?: 'top-right' | 'left';
  /** Optional wrapper classes applied to the displayed number text. */
  className?: string;
}

interface ChangeFlash {
  direction: 'up' | 'down';
  delta: number;
  seq: number;
}

const ANIMATION_DURATION_MS = 650;
const FLASH_HOLD_MS = 1650;

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Displays a numeric leaderboard stat (Balance, Playtime, Kills, Builds, Events, etc.)
 * that smoothly counts up or down with a directional color flash and floating delta badge
 * whenever the value increases or decreases.
 */
export const AnimatedLeaderboardValue: React.FC<AnimatedLeaderboardValueProps> = ({
  value,
  previousValue,
  formatter = formatCompactNumber,
  tone = 'dark',
  deltaPosition = 'top-right',
  className = '',
}) => {
  const safeValue = Number.isFinite(value) ? value : 0;
  const [displayValue, setDisplayValue] = useState<number>(safeValue);
  const [flash, setFlash] = useState<ChangeFlash | null>(null);

  const prevValueRef = useRef<number>(safeValue);
  const rafRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const seqRef = useRef<number>(0);

  // Trigger count animation on mount if caller passed an explicit different previousValue
  const initialHandledRef = useRef<boolean>(false);
  const initialPrevRef = useRef<number | undefined>(previousValue);

  useEffect(() => {
    const mountPrev = initialPrevRef.current;
    const fromVal = !initialHandledRef.current
      ? typeof mountPrev === 'number' &&
        Number.isFinite(mountPrev) &&
        mountPrev !== safeValue
        ? mountPrev
        : safeValue
      : prevValueRef.current;

    initialHandledRef.current = true;
    prevValueRef.current = safeValue;

    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const delta = safeValue - fromVal;
    if (Math.abs(delta) < 1e-6) {
      setDisplayValue(safeValue);
      return;
    }

    const direction: 'up' | 'down' = delta > 0 ? 'up' : 'down';
    seqRef.current += 1;
    setFlash({ direction, delta: Math.abs(delta), seq: seqRef.current });

    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setFlash(null);
      flashTimerRef.current = null;
    }, FLASH_HOLD_MS);

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setDisplayValue(safeValue);
      return;
    }

    const isIntegerTarget = Number.isInteger(safeValue) && Number.isInteger(fromVal);
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / ANIMATION_DURATION_MS);
      const eased = easeOutCubic(progress);
      const nextRaw = fromVal + delta * eased;
      const nextValue =
        progress >= 1
          ? safeValue
          : isIntegerTarget
            ? Math.round(nextRaw)
            : Math.round(nextRaw * 10) / 10;

      setDisplayValue(nextValue);

      if (progress < 1) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [safeValue]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  const valueColorClass =
    flash?.direction === 'up'
      ? tone === 'light'
        ? '!text-emerald-300'
        : '!text-emerald-600'
      : flash?.direction === 'down'
        ? tone === 'light'
          ? '!text-rose-300'
          : '!text-rose-600'
        : '';

  const motionClass =
    flash?.direction === 'up'
      ? 'lb-stat-increase'
      : flash?.direction === 'down'
        ? 'lb-stat-decrease'
        : '';

  const deltaColorClass =
    flash?.direction === 'up'
      ? tone === 'light'
        ? 'text-emerald-300'
        : 'text-emerald-600'
      : tone === 'light'
        ? 'text-rose-300'
        : 'text-rose-600';

  const deltaPosClass =
    deltaPosition === 'left'
      ? 'right-full mr-1.5 top-1/2 -translate-y-1/2'
      : 'left-1/2 -translate-x-1/2 -top-3.5';

  return (
    <span className="relative inline-flex items-baseline tabular-nums">
      {flash && (
        <span
          key={flash.seq}
          aria-hidden="true"
          className={`pointer-events-none select-none absolute ${deltaPosClass} font-mono text-[10px] sm:text-[11px] font-extrabold tracking-tight whitespace-nowrap ${deltaColorClass} ${
            flash.direction === 'up' ? 'lb-delta-up' : 'lb-delta-down'
          }`}
        >
          {flash.direction === 'up' ? '▲ +' : '▼ -'}
          {formatCompactNumber(flash.delta)}
        </span>
      )}
      <span
        key={flash ? `val-${flash.seq}` : 'val-static'}
        className={`inline-block transition-colors duration-300 ${valueColorClass} ${motionClass} ${className}`}
      >
        {formatter(displayValue)}
      </span>
    </span>
  );
};
