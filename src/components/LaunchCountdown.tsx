import React, { useEffect, useState } from 'react';
import { Clock, Flame } from 'lucide-react';
import type { LaunchCountdownConfig } from '../types';
import { getCountdownBreakdown, padCountdownUnit } from '../utils/smpFeatures';

interface LaunchCountdownProps {
  config: LaunchCountdownConfig;
  centered?: boolean;
  variant?: 'hero' | 'poster_back';
  tone?: 'dark' | 'light';
}

export const LaunchCountdown: React.FC<LaunchCountdownProps> = ({
  config,
  centered = false,
  variant = 'hero',
  tone = 'dark',
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!config.enabled) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [config.enabled, config.targetIso]);

  if (!config.enabled) return null;

  const countdown = getCountdownBreakdown(config.targetIso, nowMs);
  const units = [
    { label: 'DAYS', value: padCountdownUnit(countdown.days) },
    { label: 'HRS', value: padCountdownUnit(countdown.hours) },
    { label: 'MIN', value: padCountdownUnit(countdown.minutes) },
    { label: 'SEC', value: padCountdownUnit(countdown.seconds) },
  ];

  const isPosterBack = variant === 'poster_back';
  const isLight = tone === 'light';
  const textPrimary = isLight ? 'text-white' : 'text-[#052E16]';
  const textMuted = isLight ? 'text-emerald-100/75' : 'text-[#052E16]/75';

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
        >
          {units.map((unit) => (
            <div key={unit.label} className="text-center select-none">
              <span
                className={`block font-poster font-extrabold leading-[0.88] ${textPrimary} tabular-nums tracking-tight ${
                  isPosterBack
                    ? 'text-[2.45rem] sm:text-[3.75rem] lg:text-[4.65rem]'
                    : 'text-4xl sm:text-5xl lg:text-[3.4rem]'
                }`}
              >
                {unit.value}
              </span>
              <span
                className={`block font-bold uppercase tracking-[0.2em] ${textMuted} mt-1 ${
                  isPosterBack ? 'text-[9px] sm:text-[11px]' : 'text-[10px]'
                }`}
              >
                {unit.label}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
