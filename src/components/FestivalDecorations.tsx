import React from 'react';
import { DEFAULT_FESTIVAL_CONFIG, type SeasonalFestivalConfig } from '../types';
import {
  getSeasonalScheduleStatus,
  resolveEffectiveCornerStyle,
  resolveEffectiveGarlandStyle,
  resolveEffectiveParticleStyle,
} from '../utils/festivalUtils';
import {
  AdminPreview3DCanvas,
  Garland3DCanvas,
  ViewportOverlay3DCanvas,
} from './Festival3DCanvases';

interface FestivalDecorationsProps {
  config?: SeasonalFestivalConfig;
  previewMode?: boolean;
  animated?: boolean;
  nowMs?: number;
}

export const FestivalDecorations: React.FC<FestivalDecorationsProps> = ({
  config = DEFAULT_FESTIVAL_CONFIG,
  previewMode = false,
  animated = true,
  nowMs,
}) => {
  const [internalNowMs, setInternalNowMs] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (previewMode || nowMs !== undefined || config.scheduleMode !== 'scheduled') return;
    const timer = window.setInterval(() => setInternalNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [previewMode, nowMs, config.scheduleMode, config.activeStartIso, config.activeEndIso]);

  const schedule = getSeasonalScheduleStatus(config, nowMs ?? internalNowMs);
  const seasonalDecorOn = config.enabled && config.theme !== 'none';
  const shouldRender = previewMode ? seasonalDecorOn : schedule.isActive && seasonalDecorOn;

  if (!shouldRender) return null;

  const effectiveGarland = resolveEffectiveGarlandStyle(config.garlandStyle, config.theme);
  const effectiveLeftCorner = resolveEffectiveCornerStyle(config.cornerLeftStyle, config.theme);
  const effectiveRightCorner = resolveEffectiveCornerStyle(config.cornerRightStyle, config.theme);
  const effectiveParticle = resolveEffectiveParticleStyle(config.particleStyle, config.theme);

  const resolvedBanner = config.bannerText.trim();
  const resolvedSubtext = config.bannerSubtext.trim();
  const resolvedLinkUrl = config.bannerLinkUrl.trim();
  const showBannerStrip = Boolean(config.showBanner && resolvedBanner);

  const hasGarland3D = config.showTopGarland && effectiveGarland !== 'none';
  const hasCorners3D =
    config.showCornerOrnaments &&
    (effectiveLeftCorner !== 'none' || effectiveRightCorner !== 'none');
  const hasParticles3D = Boolean(config.showFloatingParticles && config.particleCount > 0);

  if (previewMode) {
    return (
      <>
        <div
          aria-hidden="true"
          className="relative z-20 w-full overflow-visible pointer-events-none select-none"
        >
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
              {resolvedSubtext && (
                <span className="underline underline-offset-2 opacity-90">{resolvedSubtext}</span>
              )}
            </div>
          )}
        </div>

        {(hasGarland3D || hasCorners3D || hasParticles3D) && (
          <AdminPreview3DCanvas
            showGarland={hasGarland3D}
            garlandStyle={effectiveGarland}
            hasBannerOffset={showBannerStrip}
            showCorners={hasCorners3D}
            leftCornerStyle={effectiveLeftCorner}
            rightCornerStyle={effectiveRightCorner}
            showParticles={hasParticles3D}
            particleStyle={effectiveParticle}
            particleCount={config.particleCount}
            particleSpeed={config.particleSpeed}
            particleSize={config.particleSize}
            particleOpacity={config.particleOpacity}
            animated={animated}
          />
        )}
      </>
    );
  }

  return (
    <>
      {/* Top Festive Ribbon + Zero-Height Overflow 3D Garland Overlay */}
      {(showBannerStrip || hasGarland3D) && (
        <div
          aria-hidden="true"
          className={`relative z-20 w-full overflow-visible pointer-events-none ${
            showBannerStrip ? '' : 'h-0'
          }`}
        >
          {showBannerStrip && (
            <div
              className={`pointer-events-auto text-[11px] sm:text-xs font-extrabold uppercase tracking-[0.14em] py-1 px-4 text-center shadow-sm flex flex-wrap items-center justify-center gap-x-3 gap-y-1 ${
                config.bannerBgColor ? '' : 'site-accent-bg'
              }`}
              style={{
                ...(config.bannerBgColor ? { backgroundColor: config.bannerBgColor } : {}),
                color: config.bannerTextColor || '#FFFFFF',
              }}
            >
              <span>{resolvedBanner}</span>
              {resolvedSubtext &&
                (resolvedLinkUrl ? (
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

          {hasGarland3D && (
            <Garland3DCanvas
              styleMode={effectiveGarland}
              opacityPct={config.garlandOpacity}
              animated={animated}
              className={`!w-full pointer-events-none absolute inset-x-0 ${
                showBannerStrip ? 'top-full' : 'top-0'
              } h-14 sm:h-16 -mt-px`}
            />
          )}
        </div>
      )}

      {/* Unified Full-Viewport 3D Corner Modules & Floating Seasonal Particles */}
      {(hasCorners3D || hasParticles3D) && (
        <ViewportOverlay3DCanvas
          showCorners={hasCorners3D}
          cornerShowOnMobile={config.cornerShowOnMobile}
          leftCornerStyle={effectiveLeftCorner}
          rightCornerStyle={effectiveRightCorner}
          showParticles={hasParticles3D}
          particleStyle={effectiveParticle}
          particleCount={config.particleCount}
          particleSpeed={config.particleSpeed}
          particleSize={config.particleSize}
          particleOpacity={config.particleOpacity}
          animated={animated}
        />
      )}
    </>
  );
};
