import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatCompactNumber } from '../utils/smpFeatures';

interface AnimatedLeaderboardValueProps {
  /** Target numeric value to display on the rolling reel. */
  value: number;
  /** Optional externally tracked previous value (keeps animation intact across re-sorts/rank swaps). */
  previousValue?: number;
  /** Formatter applied to the numeric value (e.g., compact "1.2K" or full "12,500 coins"). */
  formatter?: (val: number) => string;
  /** Visual tone: 'dark' for white/light cards, 'light' for dark podium cards. */
  tone?: 'dark' | 'light';
  /** Where to anchor the floating delta indicator so it doesn't crowd nearby text. */
  deltaPosition?: 'top-right' | 'left';
  /** Show floating +delta / -delta badge & color flash when value changes (default true). */
  showDelta?: boolean;
  /** Optional wrapper classes applied to the displayed number text. */
  className?: string;
}

interface ChangeFlash {
  direction: 'up' | 'down';
  delta: number;
  seq: number;
}

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
const CELL_HEIGHT_EM = 1.08;
const REEL_DURATION_MS = 700;
const FLASH_HOLD_MS = 1400;

/**
 * Single vertical 0-9-0-9 digit reel modeled after YouTube Live Sub Count odometers.
 * Rolls smoothly upward on increases (including 9 -> 0 wrap) and downward on decreases (including 0 -> 9 wrap).
 */
export const LiveSubDigitReel: React.FC<{
  digit: number;
  direction: 'up' | 'down';
  staggerMs?: number;
  animated?: boolean;
}> = ({ digit, direction, staggerMs = 0, animated: enableMotion = true }) => {
  const [reelIndex, setReelIndex] = useState<number>(digit);
  const [animated, setAnimated] = useState<boolean>(true);
  const prevDigitRef = useRef<number>(digit);
  const normalizeTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const prev = prevDigitRef.current;
    if (digit === prev) return;
    prevDigitRef.current = digit;

    if (normalizeTimerRef.current !== null) {
      window.clearTimeout(normalizeTimerRef.current);
      normalizeTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const prefersReduced =
      !enableMotion ||
      (typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    if (prefersReduced) {
      setAnimated(false);
      setReelIndex(digit);
      return;
    }

    if (direction === 'up') {
      const target = digit >= prev ? digit : digit + 10;
      setAnimated(true);
      setReelIndex(target);

      if (target >= 10) {
        normalizeTimerRef.current = window.setTimeout(() => {
          setAnimated(false);
          setReelIndex(digit);
          normalizeTimerRef.current = null;
        }, REEL_DURATION_MS + staggerMs + 40);
      }
    } else {
      if (digit > prev) {
        // Wrap smoothly downward (e.g. 0 -> 9): jump silently to upper band then slide down
        setAnimated(false);
        setReelIndex(prev + 10);
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = window.requestAnimationFrame(() => {
            setAnimated(true);
            setReelIndex(digit);
            rafRef.current = null;
          });
        });
      } else {
        setAnimated(true);
        setReelIndex(digit);
      }
    }
  }, [digit, direction, staggerMs, enableMotion]);

  useEffect(() => {
    return () => {
      if (normalizeTimerRef.current !== null) window.clearTimeout(normalizeTimerRef.current);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <span
      className="odometer-window relative inline-block overflow-hidden align-bottom w-[0.58em]"
      style={{ height: `${CELL_HEIGHT_EM}em`, lineHeight: `${CELL_HEIGHT_EM}em` }}
    >
      <span
        className={`flex flex-col items-center ${animated ? 'lb-reel-track' : ''}`}
        style={{
          transform: `translate3d(0, ${-reelIndex * CELL_HEIGHT_EM}em, 0)`,
          transitionDelay: animated ? `${staggerMs}ms` : '0ms',
        }}
      >
        {DIGITS.map((d, idx) => (
          <span
            key={idx}
            aria-hidden={idx !== reelIndex}
            className="flex items-center justify-center w-full shrink-0"
            style={{ height: `${CELL_HEIGHT_EM}em`, lineHeight: `${CELL_HEIGHT_EM}em` }}
          >
            {d}
          </span>
        ))}
      </span>
    </span>
  );
};

/**
 * Splits a formatted stat string (e.g., "12,500 coins" or "1.3K") into
 * anchored character slots so digits roll vertically on a YouTube Live Sub Count reel
 * while punctuation and units remain crisp and stationary.
 */
function tokenizeStatString(text: string): Array<{
  char: string;
  isDigit: boolean;
  key: string;
  posFromRight: number;
}> {
  const chars = Array.from(text);
  // Anchor digit positions from the right edge of the numeric prefix
  let lastDigitIndex = -1;
  for (let i = chars.length - 1; i >= 0; i--) {
    if (chars[i] >= '0' && chars[i] <= '9') {
      lastDigitIndex = i;
      break;
    }
  }

  let digitRank = 0;
  const result: Array<{ char: string; isDigit: boolean; key: string; posFromRight: number }> =
    new Array(chars.length);

  for (let i = chars.length - 1; i >= 0; i--) {
    const ch = chars[i];
    const isDigit = ch >= '0' && ch <= '9';
    if (isDigit) {
      result[i] = {
        char: ch,
        isDigit: true,
        key: `d-${digitRank}`,
        posFromRight: digitRank,
      };
      digitRank += 1;
    } else if (i > lastDigitIndex) {
      // Trailing unit or suffix (e.g., "K", "M", " coins", " hrs")
      result[i] = {
        char: ch,
        isDigit: false,
        key: `s-${i - lastDigitIndex}-${ch}`,
        posFromRight: 0,
      };
    } else {
      // Inline separator inside the number (e.g., "," or ".")
      result[i] = {
        char: ch,
        isDigit: false,
        key: `p-${digitRank}-${ch}`,
        posFromRight: digitRank,
      };
    }
  }

  return result;
}

/**
 * Displays a numeric leaderboard stat (Balance, Playtime, Kills, Builds, Events, etc.)
 * using a YouTube Live Sub Count–style vertical rolling odometer reel that spins upward
 * on increases and downward on decreases with a directional flash and floating delta indicator.
 */
export const AnimatedLeaderboardValue: React.FC<AnimatedLeaderboardValueProps> = ({
  value,
  previousValue,
  formatter = formatCompactNumber,
  tone = 'dark',
  deltaPosition = 'top-right',
  showDelta = true,
  className = '',
}) => {
  const safeValue = Number.isFinite(value) ? value : 0;
  const initialPrevRef = useRef<number | undefined>(previousValue);
  const hasMountDelta =
    typeof initialPrevRef.current === 'number' &&
    Number.isFinite(initialPrevRef.current) &&
    initialPrevRef.current !== safeValue;

  const [displayValue, setDisplayValue] = useState<number>(
    hasMountDelta ? (initialPrevRef.current as number) : safeValue
  );
  const [direction, setDirection] = useState<'up' | 'down'>(
    hasMountDelta && safeValue < (initialPrevRef.current as number) ? 'down' : 'up'
  );
  const [flash, setFlash] = useState<ChangeFlash | null>(null);

  const prevValueRef = useRef<number>(safeValue);
  const flashTimerRef = useRef<number | null>(null);
  const mountRafRef = useRef<number | null>(null);
  const seqRef = useRef<number>(0);
  const initialHandledRef = useRef<boolean>(false);

  useEffect(() => {
    const mountPrev = initialPrevRef.current;
    const fromVal = !initialHandledRef.current
      ? typeof mountPrev === 'number' && Number.isFinite(mountPrev) && mountPrev !== safeValue
        ? mountPrev
        : safeValue
      : prevValueRef.current;

    const isFirstMount = !initialHandledRef.current;
    initialHandledRef.current = true;
    prevValueRef.current = safeValue;

    const delta = safeValue - fromVal;
    if (Math.abs(delta) < 1e-6) {
      setDisplayValue(safeValue);
      return;
    }

    const nextDir: 'up' | 'down' = delta > 0 ? 'up' : 'down';
    setDirection(nextDir);
    seqRef.current += 1;
    setFlash({ direction: nextDir, delta: Math.abs(delta), seq: seqRef.current });

    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setFlash(null);
      flashTimerRef.current = null;
    }, FLASH_HOLD_MS);

    if (isFirstMount) {
      // Allow the reel to mount at `fromVal` first, then spin to `safeValue` on the next frame
      mountRafRef.current = window.requestAnimationFrame(() => {
        mountRafRef.current = window.requestAnimationFrame(() => {
          setDisplayValue(safeValue);
          mountRafRef.current = null;
        });
      });
    } else {
      setDisplayValue(safeValue);
    }
  }, [safeValue]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
      if (mountRafRef.current !== null) window.cancelAnimationFrame(mountRafRef.current);
    };
  }, []);

  const formattedText = useMemo(() => formatter(displayValue), [formatter, displayValue]);
  const tokens = useMemo(() => tokenizeStatString(formattedText), [formattedText]);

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
    <span className="relative inline-flex items-baseline tabular-nums" aria-label={formattedText}>
      {showDelta && flash && (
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
        className={`inline-flex items-center transition-colors duration-300 ${
          showDelta && flash?.direction === 'up'
            ? 'lb-stat-increase'
            : showDelta && flash?.direction === 'down'
              ? 'lb-stat-decrease'
              : ''
        } ${showDelta ? valueColorClass : ''} ${className}`}
      >
        {tokens.map((tok) =>
          tok.isDigit ? (
            <LiveSubDigitReel
              key={tok.key}
              digit={Number(tok.char)}
              direction={direction}
              staggerMs={Math.min(tok.posFromRight * 45, 220)}
            />
          ) : (
            <span
              key={tok.key}
              className="inline-block leading-none whitespace-pre"
              style={{ height: `${CELL_HEIGHT_EM}em`, lineHeight: `${CELL_HEIGHT_EM}em` }}
            >
              {tok.char}
            </span>
          )
        )}
      </span>
    </span>
  );
};
