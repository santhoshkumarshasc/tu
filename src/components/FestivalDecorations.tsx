import React, { useMemo } from 'react';
import { DEFAULT_FESTIVAL_CONFIG, type FestivalCornerStyle, type SeasonalFestivalConfig } from '../types';
import {
  getSeasonalScheduleStatus,
  resolveEffectiveCornerStyle,
  resolveEffectiveGarlandStyle,
  resolveEffectiveParticleStyle,
} from '../utils/festivalUtils';

interface FestivalDecorationsProps {
  config?: SeasonalFestivalConfig;
  previewMode?: boolean;
}

interface ParticleSpec {
  left: string;
  size: number;
  durationSec: number;
  delaySec: number;
  driftPx: number;
}

/* ----------------------------- 2D VECTOR PARTICLES (NO BELLS / LEAVES / STARS) ----------------------------- */

const Snowflake2D: React.FC<{ size: number; variant: number }> = ({ size, variant }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className="drop-shadow-sm">
    <g
      stroke={variant % 2 === 0 ? '#FFFFFF' : '#BAE6FD'}
      strokeWidth="2"
      strokeLinecap="round"
    >
      <line x1="16" y1="3" x2="16" y2="29" />
      <line x1="4.7" y1="9.5" x2="27.3" y2="22.5" />
      <line x1="27.3" y1="9.5" x2="4.7" y2="22.5" />
      <polyline points="12.5,6.5 16,9.5 19.5,6.5" />
      <polyline points="12.5,25.5 16,22.5 19.5,25.5" />
      <polyline points="7,14 10,12.5 9,9" />
      <polyline points="25,18 22,19.5 23,23" />
    </g>
    <circle cx="16" cy="16" r="2.2" fill="#E0F2FE" />
  </svg>
);

const MarigoldPetal2D: React.FC<{ size: number; variant: number }> = ({ size, variant }) => {
  const fill = variant % 3 === 0 ? '#F59E0B' : variant % 3 === 1 ? '#FB923C' : '#FACC15';
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none">
      <g transform="translate(14 14)">
        {[0, 60, 120, 180, 240, 300].map((deg) => (
          <ellipse
            key={deg}
            cx="0"
            cy="-6"
            rx="3.2"
            ry="5.5"
            fill={fill}
            opacity="0.92"
            transform={`rotate(${deg})`}
          />
        ))}
        <circle cx="0" cy="0" r="3" fill="#B45309" />
      </g>
    </svg>
  );
};

const Blossom2D: React.FC<{ size: number; variant: number }> = ({ size, variant }) => {
  const fill = variant % 3 === 0 ? '#F472B6' : variant % 3 === 1 ? '#FBCFE8' : '#FB7185';
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none">
      <g transform="translate(14 14)">
        {[0, 72, 144, 216, 288].map((deg) => (
          <circle
            key={deg}
            cx="0"
            cy="-6"
            r="4.2"
            fill={fill}
            opacity="0.9"
            transform={`rotate(${deg})`}
          />
        ))}
        <circle cx="0" cy="0" r="2.8" fill="#FACC15" />
      </g>
    </svg>
  );
};

const GlowingEmber2D: React.FC<{ size: number; variant: number }> = ({ size, variant }) => {
  const outer = variant % 2 === 0 ? '#F59E0B' : '#FB923C';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="7" fill={outer} opacity="0.28" />
      <circle cx="12" cy="12" r="3.6" fill="#FDE047" opacity="0.95" />
      <circle cx="12" cy="12" r="1.6" fill="#FFFBEB" />
    </svg>
  );
};

const LightOrb2D: React.FC<{ size: number; variant: number }> = ({ size, variant }) => {
  const ring = variant % 3 === 0 ? '#FDBA74' : variant % 3 === 1 ? '#7DD3FC' : '#FDE047';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="8" fill={ring} opacity="0.22" />
      <circle cx="12" cy="12" r="4.5" fill={ring} opacity="0.82" />
      <circle cx="10.6" cy="10.6" r="1.5" fill="#FFFFFF" opacity="0.7" />
    </svg>
  );
};

const ConfettiRibbon2D: React.FC<{ size: number; variant: number }> = ({ size, variant }) => {
  const colors = ['#FACC15', '#38BDF8', '#F472B6', '#A7F3D0'];
  const fill = colors[variant % colors.length];
  return variant % 2 === 0 ? (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="5" fill={fill} opacity="0.9" />
      <circle cx="12" cy="12" r="2.2" fill="#FFFFFF" opacity="0.45" />
    </svg>
  ) : (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <rect x="6" y="4" width="12" height="6" rx="2.5" fill={fill} transform="rotate(24 12 12)" />
    </svg>
  );
};

/* ----------------------------- 2D VECTOR CORNER MODULES (NO BELLS / LEAVES / STARS) ----------------------------- */

const PongalPotModule2D: React.FC<{ flip?: boolean; compact?: boolean }> = ({
  flip = false,
  compact = false,
}) => (
  <svg
    viewBox="0 0 110 110"
    className={`${compact ? 'w-11 h-11' : 'w-16 h-16 sm:w-20 sm:h-20'} drop-shadow-[0_6px_14px_rgba(0,0,0,0.28)] ${
      flip ? '-scale-x-100' : ''
    }`}
    fill="none"
  >
    <ellipse cx="55" cy="94" rx="26" ry="6" fill="rgba(0,0,0,0.22)" />
    <path d="M31 54 C25 76 35 94 55 94 C75 94 85 76 79 54 Z" fill="#B45309" />
    <path d="M35 60 C35 74 42 86 55 86 C68 86 75 74 75 60 Z" fill="#D97706" opacity="0.55" />
    <path d="M32 69 Q43 76 55 69 Q67 76 78 69" stroke="#FEF08A" strokeWidth="2.4" fill="none" />
    <rect x="37" y="44" width="36" height="10" rx="4" fill="#92400E" />
    <path d="M35 48 C43 53 67 53 75 48" stroke="#FACC15" strokeWidth="2.8" strokeLinecap="round" />
    <path
      d="M37 45 C39 36 47 34 55 36 C63 34 71 36 73 45 C71 50 66 57 62 53 C58 49 53 59 48 52 C43 48 40 54 37 45 Z"
      fill="#FFFBEB"
    />
    <circle cx="50" cy="40" r="2.2" fill="#FDE68A" />
    <circle cx="60" cy="41" r="2" fill="#FDE68A" />
  </svg>
);

const DiyaLampModule2D: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <svg
    viewBox="0 0 96 96"
    className={`${compact ? 'w-11 h-11' : 'w-14 h-14 sm:w-18 sm:h-18'} drop-shadow-[0_8px_16px_rgba(245,158,11,0.38)]`}
    fill="none"
  >
    <circle cx="48" cy="40" r="28" fill="#F59E0B" opacity="0.2" className="festival-twinkle" />
    <g opacity="0.9">
      {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
        <ellipse
          key={deg}
          cx="48"
          cy="74"
          rx="18"
          ry="4.5"
          fill="#EC4899"
          opacity="0.35"
          transform={`rotate(${deg} 48 74)`}
        />
      ))}
    </g>
    <path d="M22 60 C24 76 38 82 48 82 C58 82 72 76 74 60 Z" fill="#B45309" />
    <ellipse cx="48" cy="60" rx="26" ry="7" fill="#D97706" />
    <ellipse cx="48" cy="60" rx="20" ry="4.5" fill="#78350F" />
    <g className="festival-flame">
      <path d="M48 24 C56 36 57 49 48 56 C39 49 40 36 48 24 Z" fill="#F97316" />
      <path d="M48 32 C53 40 53 49 48 54 C43 49 43 40 48 32 Z" fill="#FACC15" />
      <ellipse cx="48" cy="48" rx="2.5" ry="4" fill="#FFFBEB" />
    </g>
  </svg>
);

const KolamBowlModule2D: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <svg
    viewBox="0 0 96 96"
    className={`${compact ? 'w-11 h-11' : 'w-14 h-14 sm:w-18 sm:h-18'} drop-shadow-[0_6px_14px_rgba(219,39,119,0.28)]`}
    fill="none"
  >
    <ellipse cx="48" cy="80" rx="28" ry="6" fill="rgba(0,0,0,0.2)" />
    <path d="M18 52 C20 72 34 80 48 80 C62 80 76 72 78 52 Z" fill="#B45309" />
    <ellipse cx="48" cy="52" rx="30" ry="9" fill="#F59E0B" />
    <ellipse cx="48" cy="52" rx="25" ry="6.5" fill="#0284C7" opacity="0.65" />
    {[0, 60, 120, 180, 240, 300].map((deg) => (
      <circle
        key={deg}
        cx={48 + Math.cos((deg * Math.PI) / 180) * 11}
        cy={51 + Math.sin((deg * Math.PI) / 180) * 3.6}
        r="4"
        fill={deg % 120 === 0 ? '#F472B6' : '#FACC15'}
      />
    ))}
    <circle cx="48" cy="51" r="3.5" fill="#FFFBEB" />
  </svg>
);

const LanternPairModule2D: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <svg
    viewBox="0 0 96 96"
    className={`${compact ? 'w-11 h-11' : 'w-14 h-14 sm:w-18 sm:h-18'} drop-shadow-[0_8px_16px_rgba(245,158,11,0.34)]`}
    fill="none"
  >
    <g className="festival-sway" style={{ transformOrigin: '32px 10px' }}>
      <line x1="32" y1="8" x2="32" y2="26" stroke="#FDE047" strokeWidth="2" />
      <rect x="20" y="26" width="24" height="32" rx="10" fill="#DC2626" stroke="#FACC15" strokeWidth="1.8" />
      <circle cx="32" cy="42" r="5" fill="#FEF08A" className="festival-twinkle" />
      <line x1="32" y1="58" x2="32" y2="70" stroke="#F59E0B" strokeWidth="2.2" />
    </g>
    <g className="festival-sway" style={{ transformOrigin: '64px 10px', animationDelay: '0.6s' }}>
      <line x1="64" y1="8" x2="64" y2="34" stroke="#FDE047" strokeWidth="2" />
      <rect x="53" y="34" width="22" height="28" rx="9" fill="#D97706" stroke="#FEF08A" strokeWidth="1.8" />
      <circle cx="64" cy="48" r="4.5" fill="#FFFBEB" className="festival-twinkle" />
      <line x1="64" y1="62" x2="64" y2="74" stroke="#FACC15" strokeWidth="2.2" />
    </g>
  </svg>
);

const GiftStackModule2D: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <svg
    viewBox="0 0 96 96"
    className={`${compact ? 'w-11 h-11' : 'w-14 h-14 sm:w-18 sm:h-18'} drop-shadow-[0_6px_14px_rgba(0,0,0,0.28)]`}
    fill="none"
  >
    <ellipse cx="48" cy="84" rx="30" ry="6" fill="rgba(0,0,0,0.2)" />
    {/* Lower gift box */}
    <rect x="18" y="48" width="44" height="34" rx="5" fill="#DC2626" />
    <rect x="16" y="42" width="48" height="9" rx="3" fill="#B91C1C" />
    <rect x="37" y="42" width="6" height="40" fill="#FACC15" />
    <rect x="18" y="61" width="44" height="5" fill="#FACC15" />
    {/* Upper smaller gift box */}
    <rect x="46" y="28" width="32" height="26" rx="4" fill="#0284C7" />
    <rect x="44" y="23" width="36" height="7" rx="3" fill="#0369A1" />
    <rect x="60" y="23" width="5" height="31" fill="#FDE047" />
    <circle cx="58" cy="20" r="4" fill="#FACC15" />
    <circle cx="66" cy="20" r="4" fill="#FACC15" />
  </svg>
);

function renderCornerModuleSvg(style: Exclude<FestivalCornerStyle, 'auto'>, flip: boolean, compact: boolean) {
  switch (style) {
    case 'pongal_pot':
      return <PongalPotModule2D flip={flip} compact={compact} />;
    case 'diya_lamp':
      return <DiyaLampModule2D compact={compact} />;
    case 'kolam_bowl':
      return <KolamBowlModule2D compact={compact} />;
    case 'lantern_pair':
      return <LanternPairModule2D compact={compact} />;
    case 'gift_stack':
      return <GiftStackModule2D compact={compact} />;
    case 'none':
    default:
      return null;
  }
}

/* -------------------------- FULL-WIDTH TOP 2D GARLAND (NO BELLS / LEAVES / STARS) -------------------------- */

const TopGarlandStrip: React.FC<{
  styleMode: Exclude<SeasonalFestivalConfig['garlandStyle'], 'auto'>;
  opacityPct: number;
  compact?: boolean;
}> = ({ styleMode, opacityPct, compact = false }) => {
  if (styleMode === 'none') return null;
  const garlandCount = 12;

  return (
    <div
      className={`relative w-full ${compact ? 'h-9' : 'h-11 sm:h-14'} -mt-px overflow-hidden`}
      style={{ opacity: Math.max(0.2, Math.min(1, opacityPct / 100)) }}
    >
      <svg viewBox="0 0 1200 64" preserveAspectRatio="none" className="w-full h-full block">
        <path
          d="M0,4 Q50,28 100,4 T200,4 T300,4 T400,4 T500,4 T600,4 T700,4 T800,4 T900,4 T1000,4 T1100,4 T1200,4"
          fill="none"
          stroke={styleMode === 'baubles' ? '#E2E8F0' : '#B45309'}
          strokeWidth="2.4"
          opacity="0.88"
        />
        <path
          d="M0,4 Q50,28 100,4 T200,4 T300,4 T400,4 T500,4 T600,4 T700,4 T800,4 T900,4 T1000,4 T1100,4 T1200,4"
          fill="none"
          stroke="#FDE047"
          strokeWidth="1.5"
          strokeDasharray="4 4"
          opacity="0.85"
        />

        {Array.from({ length: garlandCount }, (_, i) => {
          const cx = i * 100 + 50;
          if (styleMode === 'marigold') {
            return (
              <g key={i}>
                <circle cx={cx} cy="16" r="7" fill={i % 2 === 0 ? '#F59E0B' : '#EA580C'} />
                <circle cx={cx} cy="16" r="3.4" fill="#FEF08A" />
                <circle cx={cx} cy="29" r="5.5" fill={i % 2 === 0 ? '#FACC15' : '#F59E0B'} />
                <circle cx={cx} cy="40" r="4" fill="#EA580C" />
              </g>
            );
          }

          if (styleMode === 'lanterns') {
            const lanternFill = i % 3 === 0 ? '#F59E0B' : i % 3 === 1 ? '#EC4899' : '#7E22CE';
            return (
              <g
                key={i}
                className="festival-sway"
                style={{ transformOrigin: `${cx}px 14px`, animationDelay: `${(i % 4) * 0.45}s` }}
              >
                <line x1={cx} y1="14" x2={cx} y2="22" stroke="#FDE047" strokeWidth="1.5" />
                <polygon
                  points={`${cx - 8},26 ${cx},20 ${cx + 8},26 ${cx + 10},38 ${cx},44 ${cx - 10},38`}
                  fill={lanternFill}
                  stroke="#FDE047"
                  strokeWidth="1.2"
                />
                <circle cx={cx} cy="32" r="3.5" fill="#FEF9C3" className="festival-twinkle" />
                <line x1={cx} y1="44" x2={cx} y2="54" stroke="#F59E0B" strokeWidth="2" />
              </g>
            );
          }

          if (styleMode === 'bunting') {
            const flagColor = i % 3 === 0 ? '#FACC15' : i % 3 === 1 ? '#1E293B' : '#E2E8F0';
            return (
              <g key={i}>
                <polygon
                  points={`${cx - 16},14 ${cx + 16},14 ${cx},40`}
                  fill={flagColor}
                  stroke="#CA8A04"
                  strokeWidth="1.2"
                />
                <circle
                  cx={cx}
                  cy="24"
                  r="3.2"
                  fill={i % 3 === 1 ? '#FACC15' : '#0F172A'}
                  className="festival-twinkle"
                />
              </g>
            );
          }

          if (styleMode === 'festoon') {
            const bulbColor = i % 3 === 0 ? '#FACC15' : i % 3 === 1 ? '#FB923C' : '#38BDF8';
            return (
              <g key={i}>
                <line x1={cx} y1="14" x2={cx} y2="23" stroke="#334155" strokeWidth="2" />
                <rect x={cx - 3.5} y="21" width="7" height="5" rx="1" fill="#475569" />
                <circle cx={cx} cy="33" r="8" fill={bulbColor} opacity="0.26" className="festival-twinkle" />
                <circle cx={cx} cy="33" r="5" fill={bulbColor} />
                <circle cx={cx - 1.5} cy="31" r="1.6" fill="#FFFFFF" opacity="0.7" />
              </g>
            );
          }

          const orbColor = i % 3 === 0 ? '#DC2626' : i % 3 === 1 ? '#FACC15' : '#0284C7';
          return (
            <g
              key={i}
              className="festival-sway"
              style={{ transformOrigin: `${cx}px 14px`, animationDelay: `${(i % 5) * 0.35}s` }}
            >
              <line x1={cx} y1="14" x2={cx} y2="24" stroke="#E2E8F0" strokeWidth="1.4" />
              <rect x={cx - 3.5} y="22" width="7" height="4" rx="1" fill="#FDE047" />
              <circle cx={cx} cy="34" r="9.5" fill={orbColor} />
              <circle cx={cx - 3} cy="31" r="2.6" fill="#FFFFFF" opacity="0.5" />
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const FestivalDecorations: React.FC<FestivalDecorationsProps> = ({
  config = DEFAULT_FESTIVAL_CONFIG,
  previewMode = false,
}) => {
  const schedule = getSeasonalScheduleStatus(config);
  const shouldRender = previewMode ? config.enabled && config.theme !== 'none' : schedule.isActive;

  const effectiveGarland = resolveEffectiveGarlandStyle(config.garlandStyle, config.theme);
  const effectiveParticle = resolveEffectiveParticleStyle(config.particleStyle, config.theme);
  const effectiveLeftCorner = resolveEffectiveCornerStyle(config.cornerLeftStyle, config.theme);
  const effectiveRightCorner = resolveEffectiveCornerStyle(config.cornerRightStyle, config.theme);

  const count = previewMode
    ? Math.min(config.particleCount, 10)
    : Math.max(0, Math.min(32, config.particleCount));

  const baseSize =
    config.particleSize === 'small' ? 11 : config.particleSize === 'large' ? 20 : 14;
  const speedMultiplier =
    config.particleSpeed === 'slow' ? 1.45 : config.particleSpeed === 'fast' ? 0.65 : 1;

  const particles = useMemo<ParticleSpec[]>(
    () =>
      Array.from({ length: count }, (_, idx) => ({
        left: `${((idx * (100 / Math.max(1, count)) + (idx % 3) * 1.3) % 97).toFixed(1)}%`,
        size: baseSize + (idx % 4) * 3,
        durationSec: Number(((8.5 + (idx % 5) * 2) * speedMultiplier).toFixed(1)),
        delaySec: Number((-(idx * 1.6) % 10).toFixed(1)),
        driftPx: idx % 2 === 0 ? 26 : -26,
      })),
    [count, baseSize, speedMultiplier]
  );

  if (!shouldRender) return null;

  const renderParticle2D = (size: number, idx: number) => {
    switch (effectiveParticle) {
      case 'marigold':
        return <MarigoldPetal2D size={size} variant={idx} />;
      case 'blossoms':
        return <Blossom2D size={size} variant={idx} />;
      case 'embers':
        return <GlowingEmber2D size={size} variant={idx} />;
      case 'orbs':
        return <LightOrb2D size={size} variant={idx} />;
      case 'confetti':
        return <ConfettiRibbon2D size={size} variant={idx} />;
      case 'snowflakes':
      default:
        return <Snowflake2D size={size} variant={idx} />;
    }
  };

  const resolvedBanner = config.bannerText.trim();
  const resolvedSubtext = config.bannerSubtext.trim();
  const resolvedLinkUrl = config.bannerLinkUrl.trim();
  const showBannerStrip = Boolean(config.showBanner && resolvedBanner);

  const leftCornerNode = config.showCornerOrnaments
    ? renderCornerModuleSvg(effectiveLeftCorner, false, previewMode)
    : null;
  const rightCornerNode = config.showCornerOrnaments
    ? renderCornerModuleSvg(effectiveRightCorner, true, previewMode)
    : null;

  const cornerMobileClass = previewMode
    ? 'block'
    : config.cornerShowOnMobile
    ? 'block'
    : 'hidden sm:block';

  return (
    <>
      {/* Top 2D Garland + Optional Ambient Glow + Festive Ribbon */}
      <div
        aria-hidden={previewMode ? undefined : 'true'}
        className={`relative z-20 w-full overflow-hidden ${
          previewMode ? 'pointer-events-none select-none' : ''
        }`}
      >
        {config.showAmbientLights && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-amber-300/20 via-amber-200/5 to-transparent"
          />
        )}

        {showBannerStrip && (
          <div
            className={`text-[11px] sm:text-xs font-extrabold uppercase tracking-[0.14em] py-1.5 px-4 text-center shadow-sm flex flex-wrap items-center justify-center gap-x-3 gap-y-1 ${
              config.bannerBgColor ? '' : 'site-accent-bg'
            }`}
            style={{
              ...(config.bannerBgColor ? { backgroundColor: config.bannerBgColor } : {}),
              color: config.bannerTextColor || '#FFFFFF',
            }}
          >
            <span>{resolvedBanner}</span>
            {resolvedSubtext &&
              (resolvedLinkUrl && !previewMode ? (
                <a
                  href={resolvedLinkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 font-extrabold opacity-95 hover:opacity-100"
                >
                  {resolvedSubtext}
                </a>
              ) : (
                <span className="underline underline-offset-2 opacity-90">{resolvedSubtext}</span>
              ))}
          </div>
        )}

        {config.showTopGarland && (
          <div className="pointer-events-none select-none">
            <TopGarlandStrip
              styleMode={effectiveGarland}
              opacityPct={config.garlandOpacity}
              compact={previewMode}
            />
          </div>
        )}
      </div>

      {/* Corner 2D Illustrated Modules */}
      {leftCornerNode && (
        <div
          aria-hidden="true"
          className={`pointer-events-none select-none ${cornerMobileClass} ${
            previewMode ? 'absolute left-2 bottom-2 z-20' : 'fixed left-3 bottom-3 z-20'
          } opacity-95`}
        >
          {leftCornerNode}
        </div>
      )}
      {rightCornerNode && (
        <div
          aria-hidden="true"
          className={`pointer-events-none select-none ${cornerMobileClass} ${
            previewMode ? 'absolute right-2 bottom-2 z-20' : 'fixed right-3 bottom-3 z-20'
          } opacity-95`}
        >
          {rightCornerNode}
        </div>
      )}

      {/* Floating 2D SVG Particles */}
      {config.showFloatingParticles && count > 0 && (
        <div
          aria-hidden="true"
          className={`pointer-events-none select-none ${
            previewMode ? 'absolute inset-0 z-10' : 'fixed inset-0 z-30'
          } overflow-hidden`}
          style={{ opacity: Math.max(0.2, Math.min(1, config.particleOpacity / 100)) }}
        >
          {particles.map((p, idx) => (
            <span
              key={idx}
              className="festival-particle absolute top-0"
              style={
                {
                  left: p.left,
                  animationDuration: `${p.durationSec}s`,
                  animationDelay: `${p.delaySec}s`,
                  '--festival-drift': `${p.driftPx}px`,
                } as React.CSSProperties
              }
            >
              {renderParticle2D(p.size, idx)}
            </span>
          ))}
        </div>
      )}
    </>
  );
};
