import React, { useEffect, useRef, useState } from 'react';
import type { WeatherAnimationMode, WeatherIntensity, WeatherWindStrength } from '../types';

interface WeatherAnimationOverlayProps {
  mode?: WeatherAnimationMode;
  intensity?: WeatherIntensity;
  wind?: WeatherWindStrength;
  opacity?: number;
  enabled?: boolean;
}

export const WeatherAnimationOverlay: React.FC<WeatherAnimationOverlayProps> = ({
  mode = 'clear',
  intensity = 'moderate',
  wind = 'breeze',
  opacity = 80,
  enabled = true,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [lightningActive, setLightningActive] = useState(false);

  useEffect(() => {
    if (!enabled || mode === 'auto' || mode === 'clear') {
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const handleResize = () => {
      if (!canvas) return;
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', handleResize);

    // Particle configuration based on intensity & wind
    const count = intensity === 'light' ? 30 : intensity === 'heavy' ? 140 : 70;
    const windSpeed = wind === 'calm' ? 0.2 : wind === 'gale' ? 3.5 : 1.2;

    interface Particle {
      x: number;
      y: number;
      size: number;
      speedY: number;
      speedX: number;
      opacity: number;
      angle?: number;
      spin?: number;
    }

    const particles: Particle[] = [];

    for (let i = 0; i < count; i++) {
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        size:
          mode === 'snow'
            ? Math.random() * 3.5 + 1.5
            : mode === 'rain' || mode === 'thunderstorm'
            ? Math.random() * 2 + 1
            : mode === 'fireflies'
            ? Math.random() * 3 + 2
            : Math.random() * 4 + 2,
        speedY:
          mode === 'snow'
            ? Math.random() * 1.5 + 0.8
            : mode === 'rain' || mode === 'thunderstorm'
            ? Math.random() * 10 + 12
            : mode === 'fireflies'
            ? Math.random() * 0.8 - 0.4
            : Math.random() * 0.8 + 0.4,
        speedX: (Math.random() - 0.5) * 0.5 + windSpeed,
        opacity: Math.random() * 0.6 + 0.4,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.03,
      });
    }

    let lightningTimer = 0;

    const render = () => {
      ctx.clearRect(0, 0, width, height);

      if (mode === 'thunderstorm') {
        lightningTimer++;
        if (lightningTimer > Math.random() * 180 + 120) {
          setLightningActive(true);
          setTimeout(() => setLightningActive(false), 150);
          lightningTimer = 0;
        }
      }

      ctx.save();
      ctx.globalAlpha = Math.min(Math.max(opacity / 100, 0.1), 1);

      particles.forEach((p) => {
        p.y += p.speedY;
        p.x += p.speedX;

        if (p.y > height) {
          p.y = -10;
          p.x = Math.random() * width;
        }
        if (p.x > width) {
          p.x = 0;
        } else if (p.x < 0) {
          p.x = width;
        }

        if (mode === 'snow') {
          p.angle = (p.angle || 0) + (p.spin || 0.01);
          ctx.beginPath();
          ctx.arc(p.x + Math.sin(p.angle) * 2, p.y, p.size, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
          ctx.fill();
        } else if (mode === 'rain' || mode === 'thunderstorm') {
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - windSpeed * 2, p.y + p.size * 8);
          ctx.strokeStyle =
            mode === 'thunderstorm' ? 'rgba(180, 210, 255, 0.85)' : 'rgba(160, 200, 250, 0.7)';
          ctx.lineWidth = p.size * 0.8;
          ctx.stroke();
        } else if (mode === 'fireflies') {
          p.angle = (p.angle || 0) + 0.02;
          const currentAlpha = (Math.sin(p.angle) + 1) / 2 * p.opacity;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(250, 204, 21, ${currentAlpha})`;
          ctx.shadowBlur = 10;
          ctx.shadowColor = 'rgba(250, 204, 21, 0.9)';
          ctx.fill();
          ctx.shadowBlur = 0;
        } else if (mode === 'sunbeams' || mode === 'mist') {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 2, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(254, 240, 138, 0.35)';
          ctx.fill();
        }
      });

      ctx.restore();
      animationFrameId = requestAnimationFrame(render);
    };

    render();

    return () => {
      window.removeEventListener('resize', handleResize);
      cancelAnimationFrame(animationFrameId);
    };
  }, [mode, intensity, wind, opacity, enabled]);

  if (!enabled || mode === 'auto' || mode === 'clear') {
    return null;
  }

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-25 w-full h-full overflow-hidden"
      />
      {lightningActive && (
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none z-26 bg-white/35 transition-opacity duration-75"
        />
      )}
    </>
  );
};
