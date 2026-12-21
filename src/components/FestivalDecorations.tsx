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
}

export const FestivalDecorations: React.FC<FestivalDecorationsProps> = ({
  config = DEFAULT_FESTIVAL_CONFIG,
  previewMode = false,
  animated = true,
}) => {
  const schedule = getSeasonalScheduleStatus(config);
  const shouldRender = previewMode ? config.enabled && config.theme !== 'none' : schedule.isActive;

  if (!shouldRender) return null;

  const effectiveGarland = resolveEffectiveGarlandStyle(config.garlandStyle, config.theme);
  const effectiveParticle = resolveEffectiveParticleStyle(config.particleStyle, config.theme);
  const effectiveLeftCorner = resolveEffectiveCornerStyle(config.cornerLeftStyle, config.theme);
  const effectiveRightCorner = resolveEffectiveCornerStyle(config.cornerRightStyle, config.theme);

  const count = previewMode
    ? Math.min(config.particleCount, 12)
    : Math.max(0, Math.min(32, config.particleCount));

  const resolvedBanner = config.bannerText.trim();
  const resolvedSubtext = config.bannerSubtext.trim();
  const resolvedLinkUrl = config.bannerLinkUrl.trim();
  const showBannerStrip = Boolean(config.showBanner && resolvedBanner);

  const hasGarland3D = config.showTopGarland && effectiveGarland !== 'none';
  const hasCorners3D =
    config.showCornerOrnaments &&
    (effectiveLeftCorner !== 'none' || effectiveRightCorner !== 'none');
  const hasParticles3D = config.showFloatingParticles && count > 0;

  if (previewMode) {
    return (
      <>
        <div
          aria-hidden="true"
          className="relative z-20 w-full overflow-hidden pointer-events-none select-none"
        >
          {config.showAmbientLights && (
            <div className="pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-amber-300/20 via-amber-200/5 to-transparent" />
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
              {resolvedSubtext && (
                <span className="underline underline-offset-2 opacity-90">{resolvedSubtext}</span>
              )}
            </div>
          )}
        </div>

        {(hasGarland3D || hasParticles3D || hasCorners3D) && (
          <AdminPreview3DCanvas
            showGarland={hasGarland3D}
            garlandStyle={effectiveGarland}
            hasBannerOffset={showBannerStrip}
            showParticles={hasParticles3D}
            particleStyle={effectiveParticle}
            particleCount={count}
            particleSpeed={config.particleSpeed}
            particleSize={config.particleSize}
            showCorners={hasCorners3D}
            leftCornerStyle={effectiveLeftCorner}
            rightCornerStyle={effectiveRightCorner}
            animated={animated}
          />
        )}
      </>
    );
  }

  return (
    <>
      {/* Top Festive Ribbon + Ambient Glow + 3D Garland Strip */}
      <div aria-hidden="true" className="relative z-20 w-full overflow-hidden">
        {config.showAmbientLights && (
          <div className="pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-amber-300/20 via-amber-200/5 to-transparent" />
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
            className="h-14 sm:h-16 -mt-px"
          />
        )}
      </div>

      {/* Unified Full-Viewport 3D Overlay (Particles + Corner 3D Modules) */}
      {(hasParticles3D || hasCorners3D) && (
        <ViewportOverlay3DCanvas
          showParticles={hasParticles3D}
          particleStyle={effectiveParticle}
          particleCount={count}
          particleSpeed={config.particleSpeed}
          particleSize={config.particleSize}
          particleOpacity={config.particleOpacity}
          showCorners={hasCorners3D}
          cornerShowOnMobile={config.cornerShowOnMobile}
          leftCornerStyle={effectiveLeftCorner}
          rightCornerStyle={effectiveRightCorner}
        />
      )}
    </>
  );
};
