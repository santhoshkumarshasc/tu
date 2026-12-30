import React, { useEffect, useState } from 'react';
import { Clock, Flame } from 'lucide-react';
import type { LaunchCountdownConfig } from '../types';
import { getCountdownBreakdown, padCountdownUnit } from '../utils/smpFeatures';
import { LiveSubDigitReel } from './AnimatedLeaderboardValue';

interface LaunchCountdownProps {
  config: LaunchCountdownConfig;
  centered?: boolean;
  variant?: 'hero' | 'poster_back';
  tone?: 'dark' | 'light';
  animated?: boolean;
}

export const LaunchCountdown: React.FC<LaunchCountdownProps> = ({
  config,
  centered = false,
  variant = 'hero',
  tone = 'dark',
  animated = true,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!config.enabled || !animated) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [config.enabled, config.targetIso, animated]);

  if (!config.enabled) return null;

  const countdown = getCountdownBreakdown(config.targetIso, nowMs);
  if (config.autoHide && countdown.isExpired) return null;

  const units = [
    { key: 'days', label: 'DAYS', value: padCountdownUnit(countdown.days) },
    { key: 'hours', label: 'HRS', value: padCountdownUnit(countdown.hours) },
    { key: 'minutes', label: 'MIN', value: padCountdownUnit(countdown.minutes) },
    { key: 'seconds', label: 'SEC', value: padCountdownUnit(countdown.seconds) },
  ];

  const isPosterBack = variant === 'poster_back';
  const isLight = tone === 'light';
  const textPrimary = isLight ? 'text-white' : 'site-ink-text';
  const textMuted = isLight ? 'site-on-dark-muted' : 'site-ink-muted';

  return (
    <div
      className={`${isPosterBack ? '' : 'mt-4'} ${
        centered || isPosterBack
          ? 'flex flex-col items-center'
          : 'flex flex-col items-center lg:items-start'
      }`}
      data-testid="hero-launch-countdown"
    >
      <p
        className={`inline-flex items-center gap-1.5 font-bold uppercase tracking-[0.2em] ${textMuted} ${
          isPosterBack ? 'text-[10px] sm:text-[11px] mb-1.5' : 'text-[11px] mb-1.5'
        }`}
      >
        {countdown.isExpired ? (
          <Flame className={`w-3.5 h-3.5 shrink-0 ${isLight ? 'text-amber-300' : 'text-amber-700'}`} />
        ) : (
          <Clock className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>{config.label || 'Season 1 Launch Countdown'}</span>
      </p>

      {countdown.isExpired ? (
        <div
          className={`inline-flex items-center gap-2.5 px-2 py-1 text-sm sm:text-lg font-extrabold uppercase tracking-wider ${textPrimary}`}
        >
          <span className="w-2.5 h-2.5 rounded-full bg-green-400 animate-pulse shrink-0" />
          <span>{config.liveMessage || 'Season 1 Is Now Live — Join Today!'}</span>
        </div>
      ) : (
        <div
          className={`flex items-baseline ${
            isPosterBack ? 'gap-5 sm:gap-9 lg:gap-12' : 'gap-4 sm:gap-7'
          }`}
          role="timer"
          aria-live="off"
          aria-label={`${countdown.days} days ${countdown.hours} hours ${countdown.minutes} minutes ${countdown.seconds} seconds remaining`}
        >
          {units.map((unit, unitIdx) => {
            const digits = unit.value.split('');
            return (
              <div key={unit.key} className="text-center select-none">
                <span
                  className={`inline-flex items-center justify-center font-poster font-extrabold leading-[0.88] ${textPrimary} tabular-nums tracking-tight ${
                    isPosterBack
                      ? 'text-[2.45rem] sm:text-[3.75rem] lg:text-[4.65rem]'
                      : 'text-4xl sm:text-5xl lg:text-[3.4rem]'
                  }`}
                >
                  {digits.map((ch, idx) => {
                    const posFromRight = digits.length - 1 - idx;
                    return (
                      <LiveSubDigitReel
                        key={`${unit.key}-pos-${digits.length - idx}`}
                        digit={Number(ch)}
                        direction="down"
                        staggerMs={Math.min((posFromRight + (3 - unitIdx) * 0.5) * 35, 160)}
                        animated={animated}
                      />
                    );
                  })}
                </span>
                <span
                  className={`block font-bold uppercase tracking-[0.2em] ${textMuted} mt-1 ${
                    isPosterBack ? 'text-[9px] sm:text-[11px]' : 'text-[10px]'
                  }`}
                >
                  {unit.label}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
