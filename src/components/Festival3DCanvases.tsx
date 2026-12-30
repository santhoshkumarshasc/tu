import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type {
  FestivalCornerStyle,
  FestivalGarlandStyle,
  FestivalParticleStyle,
} from '../types';
import {
  buildCornerModule3D,
  buildGarland3D,
  buildParticle3DMesh,
  createStudioEnvironment,
  detectSoftwareWebGL,
  disposeObject3D,
  setupStudioLighting,
  type Corner3DInstance,
  type Garland3DInstance,
} from '../utils/festival3dModels';

interface FloatingParticleItem {
  group: THREE.Group;
  vx: number;
  vy: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  swayPhase: number;
  swayAmp: number;
  baseScale: number;
}

function createFloatingParticleSet(
  style: Exclude<FestivalParticleStyle, 'auto'>,
  count: number,
  speed: 'slow' | 'normal' | 'fast',
  size: 'small' | 'medium' | 'large',
  opacityPct: number,
  halfW: number,
  halfH: number,
  scaleFactor = 1
): { container: THREE.Group; items: FloatingParticleItem[] } {
  const container = new THREE.Group();
  const items: FloatingParticleItem[] = [];
  const safeCount = Math.max(0, Math.min(32, Math.round(count)));
  const speedMul = speed === 'slow' ? 0.55 : speed === 'fast' ? 1.65 : 1;
  const sizeMul = (size === 'small' ? 0.65 : size === 'large' ? 1.38 : 1) * scaleFactor;
  const opacityNorm = Math.max(0.2, Math.min(1, opacityPct / 100));
  const rises = style === 'embers';

  for (let i = 0; i < safeCount; i++) {
    const meshGroup = buildParticle3DMesh(style, i);
    const depthScale = 0.72 + Math.random() * 0.65;
    const baseScale = sizeMul * depthScale;
    meshGroup.scale.setScalar(baseScale);

    meshGroup.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.material) {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (opacityNorm < 0.99) {
            mat.transparent = true;
            mat.opacity = Math.min(mat.opacity ?? 1, opacityNorm);
          }
        }
      }
    });

    meshGroup.position.set(
      (Math.random() * 2 - 1) * halfW,
      (Math.random() * 2 - 1) * halfH,
      -1.2 + Math.random() * 1.4
    );
    meshGroup.rotation.set(
      Math.random() * Math.PI * 2,
      Math.random() * Math.PI * 2,
      Math.random() * Math.PI * 2
    );

    container.add(meshGroup);

    const vyMag =
      (style === 'orbs' ? 0.25 + Math.random() * 0.3 : 0.45 + Math.random() * 0.55) *
      speedMul *
      scaleFactor;

    items.push({
      group: meshGroup,
      vx: ((Math.random() - 0.5) * 0.35 + (style === 'confetti' ? 0.12 : 0)) * speedMul * scaleFactor,
      vy: rises ? vyMag : -vyMag,
      spinX: (Math.random() - 0.5) * 0.85 * speedMul,
      spinY: (Math.random() - 0.5) * 1.1 * speedMul,
      spinZ: (Math.random() - 0.5) * 0.65 * speedMul,
      swayPhase: Math.random() * Math.PI * 2,
      swayAmp: (0.18 + Math.random() * 0.28) * scaleFactor,
      baseScale,
    });
  }

  return { container, items };
}

function stepFloatingParticles(
  items: FloatingParticleItem[],
  dt: number,
  elapsed: number,
  halfW: number,
  halfH: number
): void {
  const padX = halfW + 0.9;
  const padY = halfH + 0.9;
  for (const p of items) {
    p.group.position.x += (p.vx + Math.sin(elapsed * 0.9 + p.swayPhase) * p.swayAmp) * dt;
    p.group.position.y += p.vy * dt;
    p.group.rotation.x += p.spinX * dt;
    p.group.rotation.y += p.spinY * dt;
    p.group.rotation.z += p.spinZ * dt;

    if (p.vy < 0 && p.group.position.y < -padY) {
      p.group.position.y = padY;
      p.group.position.x = (Math.random() * 2 - 1) * halfW;
    } else if (p.vy > 0 && p.group.position.y > padY) {
      p.group.position.y = -padY;
      p.group.position.x = (Math.random() * 2 - 1) * halfW;
    }
    if (p.group.position.x > padX) p.group.position.x = -padX;
    else if (p.group.position.x < -padX) p.group.position.x = padX;
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function createSafeRenderer(isSoftwareGl: boolean): THREE.WebGLRenderer | null {
  try {
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    return renderer;
  } catch {
    return null;
  }
}

/* ----------------------------- 1. ANIMATED TOP 3D GARLAND STRIP CANVAS ----------------------------- */

export const Garland3DCanvas: React.FC<{
  styleMode: Exclude<FestivalGarlandStyle, 'auto' | 'none'>;
  opacityPct: number;
  animated?: boolean;
  className?: string;
}> = ({ styleMode, opacityPct, animated = true, className = '' }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const styleRef = useRef(styleMode);
  styleRef.current = styleMode;
  const animatedRef = useRef(animated);
  animatedRef.current = animated;
  const rebuildRef = useRef<(() => void) | null>(null);
  const syncAnimRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = createSafeRenderer(isSoftwareGl);
    if (!renderer) return;

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    const envTex = createStudioEnvironment(renderer);
    scene.environment = envTex;
    setupStudioLighting(scene);

    const camera = new THREE.OrthographicCamera(-6, 6, 0.5, -0.5, 0.1, 20);
    camera.position.set(0, 0, 5);

    let garlandInst: Garland3DInstance | null = null;
    let currentWidthPx = Math.max(320, container.clientWidth || 1200);
    let currentHeightPx = Math.max(44, container.clientHeight || 56);
    let rafId: number | null = null;
    const startTime = performance.now();

    const renderOnce = () => {
      renderer.render(scene, camera);
    };

    const syncViewportAndGarland = () => {
      const w = Math.max(300, container.clientWidth || 1200);
      const h = Math.max(40, container.clientHeight || 56);
      currentWidthPx = w;
      currentHeightPx = h;
      renderer.setSize(w, h, false);

      const viewHeight = 0.98;
      const aspect = w / h;
      const viewWidth = viewHeight * aspect;
      camera.left = -viewWidth / 2;
      camera.right = viewWidth / 2;
      camera.top = 0.46;
      camera.bottom = -0.52;
      camera.updateProjectionMatrix();

      if (garlandInst) {
        scene.remove(garlandInst.group);
        disposeObject3D(garlandInst.group);
        garlandInst = null;
      }

      const archCount = w < 640 ? 6 : w < 1024 ? 9 : 12;
      garlandInst = buildGarland3D(styleRef.current, viewWidth * 1.02, archCount);
      scene.add(garlandInst.group);
      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }
      renderOnce();
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const startLoop = () => {
      stopLoop();
      if (!animatedRef.current || prefersReducedMotion()) return;
      const loop = (now: number) => {
        if (!document.hidden && garlandInst) {
          garlandInst.update((now - startTime) / 1000);
          renderer.render(scene, camera);
        }
        rafId = window.requestAnimationFrame(loop);
      };
      rafId = window.requestAnimationFrame(loop);
    };

    syncViewportAndGarland();
    startLoop();

    rebuildRef.current = () => {
      syncViewportAndGarland();
    };
    syncAnimRef.current = () => {
      if (animatedRef.current && !prefersReducedMotion()) startLoop();
      else {
        stopLoop();
        renderOnce();
      }
    };

    const ro = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (Math.abs(w - currentWidthPx) > 12 || Math.abs(h - currentHeightPx) > 4) {
        syncViewportAndGarland();
      }
    });
    ro.observe(container);

    return () => {
      stopLoop();
      rebuildRef.current = null;
      syncAnimRef.current = null;
      ro.disconnect();
      if (garlandInst) {
        scene.remove(garlandInst.group);
        disposeObject3D(garlandInst.group);
      }
      envTex.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  useEffect(() => {
    rebuildRef.current?.();
  }, [styleMode]);

  useEffect(() => {
    syncAnimRef.current?.();
  }, [animated]);

  return (
    <div
      ref={mountRef}
      className={`pointer-events-none select-none w-full overflow-visible ${className}`}
      style={{ opacity: Math.max(0.2, Math.min(1, opacityPct / 100)) }}
    />
  );
};

/* ---------------- 2. FULL-VIEWPORT 3D CORNER MODULES & FLOATING PARTICLES ---------------- */

export interface Overlay3DProps {
  showCorners: boolean;
  cornerShowOnMobile: boolean;
  leftCornerStyle: Exclude<FestivalCornerStyle, 'auto'>;
  rightCornerStyle: Exclude<FestivalCornerStyle, 'auto'>;
  showParticles?: boolean;
  particleStyle?: Exclude<FestivalParticleStyle, 'auto'>;
  particleCount?: number;
  particleSpeed?: 'slow' | 'normal' | 'fast';
  particleSize?: 'small' | 'medium' | 'large';
  particleOpacity?: number;
  animated?: boolean;
}

export const ViewportOverlay3DCanvas: React.FC<Overlay3DProps> = (props) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const syncContentRef = useRef<(() => void) | null>(null);
  const syncAnimRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = createSafeRenderer(isSoftwareGl);
    if (!renderer) return;

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    const envTex = createStudioEnvironment(renderer);
    scene.environment = envTex;
    setupStudioLighting(scene);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const fov = 36;
    const camZ = 12;
    const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 40);
    camera.position.set(0, 0, camZ);

    let halfH = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * camZ;
    let halfW = halfH;

    let leftCornerInst: Corner3DInstance | null = null;
    let rightCornerInst: Corner3DInstance | null = null;
    let particleGroup: THREE.Group | null = null;
    let particleItems: FloatingParticleItem[] = [];
    let prevKeyLeft = '';
    let prevKeyRight = '';
    let prevParticlesKey = '';
    let prevSizeKey = '';
    let rafId: number | null = null;
    const startTime = performance.now();
    let lastFrameTime = startTime;

    const positionCorners = () => {
      const w = container.clientWidth || window.innerWidth;
      const mobileHide = w < 640 && !propsRef.current.cornerShowOnMobile;
      const cornerScale = w < 640 ? 0.64 : 0.82;
      const padX = w < 640 ? 0.56 : 0.8;
      const padY = w < 640 ? 0.14 : 0.18;

      if (leftCornerInst) {
        leftCornerInst.group.visible = !mobileHide;
        leftCornerInst.group.scale.setScalar(cornerScale);
        leftCornerInst.group.position.set(-halfW + padX, -halfH + padY, 0);
      }
      if (rightCornerInst) {
        rightCornerInst.group.visible = !mobileHide;
        rightCornerInst.group.scale.setScalar(cornerScale);
        rightCornerInst.group.position.set(halfW - padX, -halfH + padY, 0);
      }
    };

    const renderScene = () => {
      renderer.render(scene, camera);
    };

    const syncSize = () => {
      const w = Math.max(240, container.clientWidth || window.innerWidth);
      const h = Math.max(240, container.clientHeight || window.innerHeight);
      const key = `${w}x${h}`;
      if (key === prevSizeKey) return;
      prevSizeKey = key;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      halfH = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * camZ;
      halfW = halfH * camera.aspect;
      positionCorners();
      renderScene();
    };

    const syncContent = () => {
      const cur = propsRef.current;

      const lKey = cur.showCorners && cur.leftCornerStyle !== 'none' ? cur.leftCornerStyle : 'none';
      if (lKey !== prevKeyLeft) {
        prevKeyLeft = lKey;
        if (leftCornerInst) {
          scene.remove(leftCornerInst.group);
          disposeObject3D(leftCornerInst.group);
          leftCornerInst = null;
        }
        if (lKey !== 'none') {
          leftCornerInst = buildCornerModule3D(
            lKey as Exclude<FestivalCornerStyle, 'auto' | 'none'>,
            maxAniso,
            false
          );
          scene.add(leftCornerInst.group);
        }
      }

      const rKey = cur.showCorners && cur.rightCornerStyle !== 'none' ? cur.rightCornerStyle : 'none';
      if (rKey !== prevKeyRight) {
        prevKeyRight = rKey;
        if (rightCornerInst) {
          scene.remove(rightCornerInst.group);
          disposeObject3D(rightCornerInst.group);
          rightCornerInst = null;
        }
        if (rKey !== 'none') {
          rightCornerInst = buildCornerModule3D(
            rKey as Exclude<FestivalCornerStyle, 'auto' | 'none'>,
            maxAniso,
            true
          );
          scene.add(rightCornerInst.group);
        }
      }

      const pActive = Boolean(cur.showParticles && cur.particleStyle && (cur.particleCount ?? 0) > 0);
      const pKey = pActive
        ? `${cur.particleStyle}:${cur.particleCount}:${cur.particleSpeed}:${cur.particleSize}:${cur.particleOpacity}`
        : 'none';
      if (pKey !== prevParticlesKey) {
        prevParticlesKey = pKey;
        if (particleGroup) {
          scene.remove(particleGroup);
          disposeObject3D(particleGroup);
          particleGroup = null;
          particleItems = [];
        }
        if (pActive && cur.particleStyle) {
          const created = createFloatingParticleSet(
            cur.particleStyle,
            cur.particleCount ?? 14,
            cur.particleSpeed ?? 'normal',
            cur.particleSize ?? 'medium',
            cur.particleOpacity ?? 90,
            halfW,
            halfH,
            1
          );
          particleGroup = created.container;
          particleItems = created.items;
          scene.add(particleGroup);
        }
      }

      positionCorners();
      if (!isSoftwareGl) renderer.compile(scene, camera);
      renderScene();
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const startLoop = () => {
      stopLoop();
      if (propsRef.current.animated === false || prefersReducedMotion()) return;
      lastFrameTime = performance.now();
      const loop = (now: number) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
        lastFrameTime = now;
        if (!document.hidden) {
          const elapsed = (now - startTime) / 1000;
          if (leftCornerInst && leftCornerInst.group.visible) leftCornerInst.update(elapsed);
          if (rightCornerInst && rightCornerInst.group.visible) rightCornerInst.update(elapsed);
          if (particleItems.length > 0) {
            stepFloatingParticles(particleItems, dt, elapsed, halfW, halfH);
          }
          renderer.render(scene, camera);
        }
        rafId = window.requestAnimationFrame(loop);
      };
      rafId = window.requestAnimationFrame(loop);
    };

    syncSize();
    syncContent();
    startLoop();

    syncContentRef.current = () => {
      syncContent();
    };
    syncAnimRef.current = () => {
      if (propsRef.current.animated !== false && !prefersReducedMotion()) startLoop();
      else {
        stopLoop();
        renderScene();
      }
    };

    const ro = new ResizeObserver(() => {
      syncSize();
    });
    ro.observe(container);

    return () => {
      stopLoop();
      syncContentRef.current = null;
      syncAnimRef.current = null;
      ro.disconnect();
      if (leftCornerInst) disposeObject3D(leftCornerInst.group);
      if (rightCornerInst) disposeObject3D(rightCornerInst.group);
      if (particleGroup) disposeObject3D(particleGroup);
      envTex.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  useEffect(() => {
    syncContentRef.current?.();
  }, [
    props.showCorners,
    props.cornerShowOnMobile,
    props.leftCornerStyle,
    props.rightCornerStyle,
    props.showParticles,
    props.particleStyle,
    props.particleCount,
    props.particleSpeed,
    props.particleSize,
    props.particleOpacity,
  ]);

  useEffect(() => {
    syncAnimRef.current?.();
  }, [props.animated]);

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className="fixed inset-0 z-20 pointer-events-none select-none overflow-hidden"
    />
  );
};

/* ---------------- 3. COMBINED SINGLE-CANVAS ADMIN PREVIEW 3D SCENE ---------------- */

export interface AdminPreview3DProps {
  showGarland: boolean;
  garlandStyle: Exclude<FestivalGarlandStyle, 'auto'>;
  hasBannerOffset: boolean;
  showCorners: boolean;
  leftCornerStyle: Exclude<FestivalCornerStyle, 'auto'>;
  rightCornerStyle: Exclude<FestivalCornerStyle, 'auto'>;
  showParticles?: boolean;
  particleStyle?: Exclude<FestivalParticleStyle, 'auto'>;
  particleCount?: number;
  particleSpeed?: 'slow' | 'normal' | 'fast';
  particleSize?: 'small' | 'medium' | 'large';
  particleOpacity?: number;
  animated?: boolean;
}

export const AdminPreview3DCanvas: React.FC<AdminPreview3DProps> = (props) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const syncRef = useRef<(() => void) | null>(null);
  const syncAnimRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = createSafeRenderer(isSoftwareGl);
    if (!renderer) return;

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    const envTex = createStudioEnvironment(renderer);
    scene.environment = envTex;
    setupStudioLighting(scene);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const fov = 36;
    const camZ = 8;
    const camera = new THREE.PerspectiveCamera(fov, 2.5, 0.1, 30);
    camera.position.set(0, 0, camZ);

    let halfH = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * camZ;
    let halfW = halfH * 2.5;

    let garlandInst: Garland3DInstance | null = null;
    let leftCornerInst: Corner3DInstance | null = null;
    let rightCornerInst: Corner3DInstance | null = null;
    let particleGroup: THREE.Group | null = null;
    let particleItems: FloatingParticleItem[] = [];

    let prevGarlandKey = '';
    let prevLeftKey = '';
    let prevRightKey = '';
    let prevParticlesKey = '';
    let prevDim = '';
    let rafId: number | null = null;
    const startTime = performance.now();
    let lastFrameTime = startTime;

    const layoutObjects = () => {
      if (garlandInst) {
        const yTop = propsRef.current.hasBannerOffset ? halfH - 0.65 : halfH - 0.25;
        garlandInst.group.position.set(0, yTop, 0);
        garlandInst.group.scale.setScalar(0.55);
      }
      if (leftCornerInst) {
        leftCornerInst.group.scale.setScalar(0.58);
        leftCornerInst.group.position.set(-halfW + 0.72, -halfH + 0.12, 0);
      }
      if (rightCornerInst) {
        rightCornerInst.group.scale.setScalar(0.58);
        rightCornerInst.group.position.set(halfW - 0.72, -halfH + 0.12, 0);
      }
    };

    const renderScene = () => {
      renderer.render(scene, camera);
    };

    const syncSize = () => {
      const w = Math.max(240, container.clientWidth || 560);
      const h = Math.max(120, container.clientHeight || 175);
      const dim = `${w}x${h}`;
      if (dim === prevDim) return;
      prevDim = dim;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      halfH = Math.tan(THREE.MathUtils.degToRad(fov / 2)) * camZ;
      halfW = halfH * camera.aspect;
      prevGarlandKey = '';
    };

    const syncAll = () => {
      const cur = propsRef.current;

      const gKey =
        cur.showGarland && cur.garlandStyle !== 'none'
          ? `${cur.garlandStyle}:${Math.round(halfW * 10)}`
          : 'none';
      if (gKey !== prevGarlandKey) {
        prevGarlandKey = gKey;
        if (garlandInst) {
          scene.remove(garlandInst.group);
          disposeObject3D(garlandInst.group);
          garlandInst = null;
        }
        if (gKey !== 'none') {
          garlandInst = buildGarland3D(
            cur.garlandStyle as Exclude<FestivalGarlandStyle, 'auto' | 'none'>,
            (halfW * 2) / 0.55,
            8
          );
          scene.add(garlandInst.group);
        }
      }

      const lKey = cur.showCorners && cur.leftCornerStyle !== 'none' ? cur.leftCornerStyle : 'none';
      if (lKey !== prevLeftKey) {
        prevLeftKey = lKey;
        if (leftCornerInst) {
          scene.remove(leftCornerInst.group);
          disposeObject3D(leftCornerInst.group);
          leftCornerInst = null;
        }
        if (lKey !== 'none') {
          leftCornerInst = buildCornerModule3D(
            lKey as Exclude<FestivalCornerStyle, 'auto' | 'none'>,
            maxAniso,
            false
          );
          scene.add(leftCornerInst.group);
        }
      }

      const rKey = cur.showCorners && cur.rightCornerStyle !== 'none' ? cur.rightCornerStyle : 'none';
      if (rKey !== prevRightKey) {
        prevRightKey = rKey;
        if (rightCornerInst) {
          scene.remove(rightCornerInst.group);
          disposeObject3D(rightCornerInst.group);
          rightCornerInst = null;
        }
        if (rKey !== 'none') {
          rightCornerInst = buildCornerModule3D(
            rKey as Exclude<FestivalCornerStyle, 'auto' | 'none'>,
            maxAniso,
            true
          );
          scene.add(rightCornerInst.group);
        }
      }

      const pActive = Boolean(cur.showParticles && cur.particleStyle && (cur.particleCount ?? 0) > 0);
      const previewCount = pActive ? Math.max(4, Math.min(18, Math.round((cur.particleCount ?? 14) * 0.7))) : 0;
      const pKey = pActive
        ? `${cur.particleStyle}:${previewCount}:${cur.particleSpeed}:${cur.particleSize}:${cur.particleOpacity}`
        : 'none';
      if (pKey !== prevParticlesKey) {
        prevParticlesKey = pKey;
        if (particleGroup) {
          scene.remove(particleGroup);
          disposeObject3D(particleGroup);
          particleGroup = null;
          particleItems = [];
        }
        if (pActive && cur.particleStyle) {
          const created = createFloatingParticleSet(
            cur.particleStyle,
            previewCount,
            cur.particleSpeed ?? 'normal',
            cur.particleSize ?? 'medium',
            cur.particleOpacity ?? 90,
            halfW,
            halfH,
            0.55
          );
          particleGroup = created.container;
          particleItems = created.items;
          scene.add(particleGroup);
        }
      }

      layoutObjects();
      if (!isSoftwareGl) renderer.compile(scene, camera);
      renderScene();
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const startLoop = () => {
      stopLoop();
      if (propsRef.current.animated === false || prefersReducedMotion()) return;
      lastFrameTime = performance.now();
      const loop = (now: number) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
        lastFrameTime = now;
        if (!document.hidden) {
          const elapsed = (now - startTime) / 1000;
          if (garlandInst) garlandInst.update(elapsed);
          if (leftCornerInst) leftCornerInst.update(elapsed);
          if (rightCornerInst) rightCornerInst.update(elapsed);
          if (particleItems.length > 0) {
            stepFloatingParticles(particleItems, dt, elapsed, halfW, halfH);
          }
          renderer.render(scene, camera);
        }
        rafId = window.requestAnimationFrame(loop);
      };
      rafId = window.requestAnimationFrame(loop);
    };

    syncSize();
    syncAll();
    startLoop();

    syncRef.current = () => {
      syncAll();
    };
    syncAnimRef.current = () => {
      if (propsRef.current.animated !== false && !prefersReducedMotion()) startLoop();
      else {
        stopLoop();
        renderScene();
      }
    };

    const ro = new ResizeObserver(() => {
      syncSize();
      syncAll();
    });
    ro.observe(container);

    return () => {
      stopLoop();
      syncRef.current = null;
      syncAnimRef.current = null;
      ro.disconnect();
      if (garlandInst) disposeObject3D(garlandInst.group);
      if (leftCornerInst) disposeObject3D(leftCornerInst.group);
      if (rightCornerInst) disposeObject3D(rightCornerInst.group);
      if (particleGroup) disposeObject3D(particleGroup);
      envTex.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  useEffect(() => {
    syncRef.current?.();
  }, [
    props.showGarland,
    props.garlandStyle,
    props.hasBannerOffset,
    props.showCorners,
    props.leftCornerStyle,
    props.rightCornerStyle,
    props.showParticles,
    props.particleStyle,
    props.particleCount,
    props.particleSpeed,
    props.particleSize,
    props.particleOpacity,
  ]);

  useEffect(() => {
    syncAnimRef.current?.();
  }, [props.animated]);

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className="absolute inset-0 z-10 pointer-events-none select-none overflow-hidden"
    />
  );
};
