import React, { useEffect, useRef } from 'react';
import type { WeatherAnimationMode, WeatherIntensity, WeatherWindStrength } from '../types';

export interface WeatherAnimationOverlayProps {
  mode?: Exclude<WeatherAnimationMode, 'auto'>;
  intensity?: WeatherIntensity;
  wind?: WeatherWindStrength;
  opacity?: number;
  showClouds?: boolean;
  showLightning?: boolean;
  enabled?: boolean;
  contained?: boolean;
  animated?: boolean;
}

interface DropParticle {
  x: number;
  y: number;
  size: number;
  depth: number;
  speedY: number;
  speedX: number;
  alpha: number;
  phase: number;
  spin: number;
}

interface CloudBand {
  x: number;
  y: number;
  rx: number;
  ry: number;
  speed: number;
  alpha: number;
}

export const WeatherAnimationOverlay: React.FC<WeatherAnimationOverlayProps> = ({
  mode = 'clear',
  intensity = 'moderate',
  wind = 'breeze',
  opacity = 82,
  showClouds = false,
  showLightning = true,
  enabled = true,
  contained = false,
  animated = true,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const flashRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!enabled || mode === 'clear') {
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const shouldAnimate = animated && !prefersReducedMotion;

    const parent = canvas.parentElement;
    let width = Math.max(1, contained && parent ? parent.clientWidth : window.innerWidth);
    let height = Math.max(1, contained && parent ? parent.clientHeight : window.innerHeight);

    const applySize = () => {
      const nextW = Math.max(1, contained && parent ? parent.clientWidth : window.innerWidth);
      const nextH = Math.max(1, contained && parent ? parent.clientHeight : window.innerHeight);
      width = nextW;
      height = nextH;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(nextW * dpr);
      canvas.height = Math.round(nextH * dpr);
      canvas.style.width = `${nextW}px`;
      canvas.style.height = `${nextH}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    applySize();

    const areaScale = contained ? Math.max(0.32, (width * height) / (1280 * 720)) : 1;
    const baseCount =
      mode === 'thunderstorm'
        ? intensity === 'light'
          ? 75
          : intensity === 'heavy'
          ? 190
          : 125
        : mode === 'rain'
        ? intensity === 'light'
          ? 45
          : intensity === 'heavy'
          ? 150
          : 90
        : mode === 'snow'
        ? intensity === 'light'
          ? 38
          : intensity === 'heavy'
          ? 135
          : 78
        : mode === 'fireflies'
        ? intensity === 'light'
          ? 18
          : intensity === 'heavy'
          ? 56
          : 34
        : mode === 'sunbeams'
        ? intensity === 'light'
          ? 18
          : intensity === 'heavy'
          ? 52
          : 32
        : intensity === 'light'
        ? 5
        : intensity === 'heavy'
        ? 12
        : 8;

    const count = Math.max(mode === 'mist' ? 4 : 10, Math.round(baseCount * areaScale));
    const windSpeed =
      wind === 'calm' ? 0.15 : wind === 'gale' ? (mode === 'rain' || mode === 'thunderstorm' ? 4.8 : 2.6) : 1.05;

    const particles: DropParticle[] = [];
    for (let i = 0; i < count; i++) {
      const depth = 0.45 + Math.random() * 0.75;
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        depth,
        size:
          mode === 'snow'
            ? (1.6 + Math.random() * 3.1) * depth
            : mode === 'rain' || mode === 'thunderstorm'
            ? (0.9 + Math.random() * 1.1) * depth
            : mode === 'fireflies'
            ? 2.2 + Math.random() * 2.4
            : mode === 'sunbeams'
            ? 1.2 + Math.random() * 2.4
            : Math.max(width * 0.28, 120) * (0.7 + Math.random() * 0.8),
        speedY:
          mode === 'snow'
            ? (0.55 + Math.random() * 1.1) * depth
            : mode === 'thunderstorm'
            ? (12 + Math.random() * 7) * depth
            : mode === 'rain'
            ? (8.5 + Math.random() * 5.5) * depth
            : mode === 'fireflies'
            ? (Math.random() - 0.5) * 0.55
            : mode === 'sunbeams'
            ? -(0.12 + Math.random() * 0.25)
            : (Math.random() - 0.5) * 0.08,
        speedX:
          mode === 'fireflies'
            ? (Math.random() - 0.5) * 0.65 + windSpeed * 0.12
            : mode === 'mist'
            ? (0.28 + Math.random() * 0.35) * (0.5 + windSpeed * 0.35)
            : mode === 'sunbeams'
            ? (Math.random() - 0.5) * 0.2 + windSpeed * 0.15
            : mode === 'rain' || mode === 'thunderstorm'
            ? windSpeed * (1.2 + depth * 0.4)
            : (Math.random() - 0.5) * 0.45 + windSpeed * 0.42 * depth,
        alpha: 0.32 + Math.random() * 0.58,
        phase: Math.random() * Math.PI * 2,
        spin: 0.008 + Math.random() * 0.02,
      });
    }

    const cloudBands: CloudBand[] = showClouds
      ? Array.from({ length: contained ? 4 : 6 }, (_, i) => ({
          x: (i / (contained ? 4 : 6)) * width,
          y: height * (0.04 + (i % 3) * 0.045),
          rx: Math.max(120, width * (0.16 + Math.random() * 0.12)),
          ry: Math.max(32, height * (contained ? 0.12 : 0.065)),
          speed: (0.16 + Math.random() * 0.22) * (0.6 + windSpeed * 0.25),
          alpha: mode === 'thunderstorm' ? 0.26 : mode === 'rain' ? 0.2 : 0.14,
        }))
      : [];

    let animationFrameId: number | null = null;
    let lightningResetTimeout: number | null = null;
    let lightningCooldown = 140 + Math.random() * 220;
    let elapsed = 0;

    const triggerLightning = () => {
      if (!flashRef.current) return;
      flashRef.current.style.opacity = '0.32';
      if (lightningResetTimeout !== null) {
        window.clearTimeout(lightningResetTimeout);
      }
      lightningResetTimeout = window.setTimeout(() => {
        if (flashRef.current) flashRef.current.style.opacity = '0';
      }, 130);
    };

    const drawFrame = (advance: boolean) => {
      ctx.clearRect(0, 0, width, height);
      if (advance) elapsed += 0.016;

      ctx.save();
      const masterAlpha = Math.max(0.2, Math.min(1, opacity / 100));
      ctx.globalAlpha = masterAlpha;

      // Optional atmospheric cloud bands along the top edge
      if (cloudBands.length > 0) {
        for (const c of cloudBands) {
          if (advance) {
            c.x += c.speed;
            if (c.x - c.rx > width + 40) c.x = -c.rx - 40;
          }
          const grad = ctx.createRadialGradient(c.x, c.y, c.ry * 0.2, c.x, c.y, c.rx);
          const rgb = mode === 'thunderstorm' ? '30, 41, 59' : mode === 'rain' ? '148, 163, 184' : '241, 245, 249';
          grad.addColorStop(0, `rgba(${rgb}, ${c.alpha})`);
          grad.addColorStop(1, `rgba(${rgb}, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.ellipse(c.x, c.y, c.rx, c.ry, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Diagonal golden volumetric rays for sunbeams mode
      if (mode === 'sunbeams') {
        const rayCount = contained ? 3 : 5;
        for (let r = 0; r < rayCount; r++) {
          const basePos = (r / rayCount) * width * 0.85 + width * 0.05;
          const sway = Math.sin(elapsed * 0.45 + r * 1.3) * 18;
          const rayW = Math.max(48, width * 0.11);
          const pulse = 0.08 + Math.sin(elapsed * 0.7 + r * 1.7) * 0.035;
          const grad = ctx.createLinearGradient(basePos + sway, 0, basePos + width * 0.18 + sway, height * 0.9);
          grad.addColorStop(0, `rgba(254, 240, 138, ${pulse})`);
          grad.addColorStop(0.55, `rgba(253, 224, 71, ${pulse * 0.55})`);
          grad.addColorStop(1, 'rgba(254, 240, 138, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(basePos + sway, 0);
          ctx.lineTo(basePos + rayW + sway, 0);
          ctx.lineTo(basePos + rayW * 2.15 + width * 0.16 + sway, height);
          ctx.lineTo(basePos + width * 0.12 + sway, height);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Thunderstorm lightning scheduler
      if (advance && mode === 'thunderstorm' && showLightning) {
        lightningCooldown -= 1;
        if (lightningCooldown <= 0) {
          triggerLightning();
          lightningCooldown = 160 + Math.random() * 260;
        }
      }

      // Particles / Mist bands
      for (const p of particles) {
        if (advance) {
          p.x += p.speedX;
          p.y += p.speedY;
          p.phase += p.spin;
        }

        if (mode === 'mist') {
          if (p.x - p.size > width + 60) p.x = -p.size - 60;
          const bandH = Math.max(55, height * 0.18);
          const grad = ctx.createRadialGradient(p.x, p.y, bandH * 0.15, p.x, p.y, p.size);
          grad.addColorStop(0, `rgba(226, 232, 240, ${p.alpha * 0.24})`);
          grad.addColorStop(0.55, `rgba(203, 213, 225, ${p.alpha * 0.12})`);
          grad.addColorStop(1, 'rgba(203, 213, 225, 0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, p.size, bandH, 0, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }

        // Wrap around viewport edges
        if (p.y > height + 20) {
          p.y = -18;
          p.x = Math.random() * width;
        } else if (p.y < -20) {
          p.y = height + 18;
          p.x = Math.random() * width;
        }
        if (p.x > width + 20) p.x = -18;
        else if (p.x < -20) p.x = width + 18;

        if (mode === 'snow') {
          const swayX = Math.sin(p.phase) * (2.5 * p.depth);
          ctx.beginPath();
          ctx.arc(p.x + swayX, p.y, p.size, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.95, p.alpha * 1.15)})`;
          ctx.fill();
        } else if (mode === 'rain' || mode === 'thunderstorm') {
          const streakLen = (mode === 'thunderstorm' ? 18 : 13) * p.depth;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - windSpeed * 2.2, p.y + streakLen);
          ctx.strokeStyle =
            mode === 'thunderstorm'
              ? `rgba(191, 219, 254, ${Math.min(0.88, p.alpha * 1.1)})`
              : `rgba(186, 230, 253, ${Math.min(0.76, p.alpha * 0.95)})`;
          ctx.lineWidth = p.size;
          ctx.lineCap = 'round';
          ctx.stroke();
        } else if (mode === 'fireflies') {
          const glowAlpha = (0.28 + 0.72 * ((Math.sin(p.phase * 1.6) + 1) / 2)) * p.alpha;
          const haloGrad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 4.2);
          haloGrad.addColorStop(0, `rgba(254, 240, 138, ${glowAlpha})`);
          haloGrad.addColorStop(0.35, `rgba(250, 204, 21, ${glowAlpha * 0.5})`);
          haloGrad.addColorStop(1, 'rgba(250, 204, 21, 0)');
          ctx.fillStyle = haloGrad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 4.2, 0, Math.PI * 2);
          ctx.fill();
        } else if (mode === 'sunbeams') {
          const moteAlpha = (0.25 + 0.55 * ((Math.sin(p.phase) + 1) / 2)) * p.alpha;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(254, 249, 195, ${moteAlpha * 0.75})`;
          ctx.fill();
        }
      }

      ctx.restore();
    };

    const tick = () => {
      if (!document.hidden) {
        drawFrame(true);
      }
      animationFrameId = window.requestAnimationFrame(tick);
    };

    // Always draw one frame immediately
    drawFrame(false);
    if (shouldAnimate) {
      animationFrameId = window.requestAnimationFrame(tick);
    }

    let resizeObserver: ResizeObserver | null = null;
    if (contained && parent && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        applySize();
        if (!shouldAnimate) drawFrame(false);
      });
      resizeObserver.observe(parent);
    } else {
      window.addEventListener('resize', applySize);
    }

    return () => {
      if (animationFrameId !== null) window.cancelAnimationFrame(animationFrameId);
      if (lightningResetTimeout !== null) window.clearTimeout(lightningResetTimeout);
      if (flashRef.current) flashRef.current.style.opacity = '0';
      if (resizeObserver) resizeObserver.disconnect();
      else window.removeEventListener('resize', applySize);
    };
  }, [mode, intensity, wind, opacity, showClouds, showLightning, enabled, contained, animated]);

  if (!enabled || mode === 'clear') {
    return null;
  }

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={`${
          contained ? 'absolute inset-0 z-[15]' : 'fixed inset-0 z-[21]'
        } pointer-events-none select-none w-full h-full overflow-hidden`}
      />
      {mode === 'thunderstorm' && showLightning && (
        <div
          ref={flashRef}
          aria-hidden="true"
          className={`${
            contained ? 'absolute inset-0 z-[16]' : 'fixed inset-0 z-[22]'
          } pointer-events-none bg-white transition-opacity duration-100`}
          style={{ opacity: 0 }}
        />
      )}
    </>
  );
};
