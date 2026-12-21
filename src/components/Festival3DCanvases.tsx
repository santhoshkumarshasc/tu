import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { FestivalCornerStyle, FestivalGarlandStyle, FestivalParticleStyle } from '../types';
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

interface ParticleRuntime {
  mesh: THREE.Group;
  xNorm: number; // -1..1
  yFrac: number; // 0..1 top to bottom
  speedFactor: number;
  driftAmp: number;
  driftFreq: number;
  phase: number;
  rotSpeedX: number;
  rotSpeedY: number;
  rotSpeedZ: number;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function createLoopScheduler(
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
  onFrame: (elapsedSec: number, dt: number) => void
): { start: () => void; renderOnce: () => void; stop: () => void } {
  let rafId = 0;
  let timerId = 0;
  let disposed = false;
  const startTime = performance.now();
  let lastTime = startTime;

  const afterDraw = (cb: () => void) => {
    if (disposed) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
      if (state === gl.UNSIGNALED) {
        timerId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        timerId = window.setTimeout(cb, 80);
      }
    };
    timerId = window.setTimeout(poll, 5);
  };

  const stepAndRender = () => {
    const now = performance.now();
    const dt = Math.min(0.08, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;
    onFrame((now - startTime) / 1000, dt);
  };

  const tick = () => {
    if (disposed) return;
    stepAndRender();
    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      rafId = requestAnimationFrame(tick);
    }
  };

  return {
    start: () => {
      if (prefersReducedMotion()) {
        onFrame(0, 0.016);
      } else if (isSoftwareGl) {
        tick();
      } else {
        rafId = requestAnimationFrame(tick);
      }
    },
    renderOnce: () => {
      if (disposed) return;
      onFrame((performance.now() - startTime) / 1000, 0.016);
    },
    stop: () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
    },
  };
}

function buildParticleBatch(
  style: Exclude<FestivalParticleStyle, 'auto'>,
  count: number,
  scaleSize: number
): { group: THREE.Group; list: ParticleRuntime[] } {
  const group = new THREE.Group();
  const list: ParticleRuntime[] = [];
  for (let i = 0; i < count; i++) {
    const mesh = buildParticle3DMesh(style, i);
    const s = scaleSize * (0.82 + (i % 4) * 0.14);
    mesh.scale.setScalar(s);
    group.add(mesh);
    list.push({
      mesh,
      xNorm: ((i / Math.max(1, count)) * 1.88 - 0.94) + ((i % 3) - 1) * 0.03,
      yFrac: (i * 0.37) % 1,
      speedFactor: 0.78 + (i % 5) * 0.14,
      driftAmp: 0.18 + (i % 3) * 0.1,
      driftFreq: 0.9 + (i % 4) * 0.25,
      phase: i * 1.13,
      rotSpeedX: (i % 2 === 0 ? 1 : -1) * (0.8 + (i % 3) * 0.35),
      rotSpeedY: (i % 3 === 0 ? 1 : -1) * (1.1 + (i % 4) * 0.3),
      rotSpeedZ: (i % 2 === 0 ? -1 : 1) * (0.55 + (i % 3) * 0.25),
    });
  }
  return { group, list };
}

/* ----------------------------- 1. TOP 3D GARLAND STRIP CANVAS ----------------------------- */

export const Garland3DCanvas: React.FC<{
  styleMode: Exclude<FestivalGarlandStyle, 'auto' | 'none'>;
  opacityPct: number;
  className?: string;
}> = ({ styleMode, opacityPct, className = '' }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const styleRef = useRef(styleMode);
  styleRef.current = styleMode;
  const rebuildRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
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
    };

    syncViewportAndGarland();

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const scheduler = createLoopScheduler(renderer, isSoftwareGl, (elapsedSec) => {
      if (garlandInst) {
        garlandInst.update(elapsedSec);
      }
      renderer.render(scene, camera);
    });

    rebuildRef.current = () => {
      syncViewportAndGarland();
      if (prefersReducedMotion()) scheduler.renderOnce();
    };

    const ro = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (Math.abs(w - currentWidthPx) > 12 || Math.abs(h - currentHeightPx) > 4) {
        syncViewportAndGarland();
        if (prefersReducedMotion()) scheduler.renderOnce();
      }
    });
    ro.observe(container);

    scheduler.start();

    return () => {
      rebuildRef.current = null;
      ro.disconnect();
      scheduler.stop();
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

  return (
    <div
      ref={mountRef}
      className={`pointer-events-none select-none w-full overflow-hidden ${className}`}
      style={{ opacity: Math.max(0.2, Math.min(1, opacityPct / 100)) }}
    />
  );
};

/* --------------------- 2. FULL-VIEWPORT 3D PARTICLES + CORNER MODULES CANVAS --------------------- */

export interface Overlay3DProps {
  showParticles: boolean;
  particleStyle: Exclude<FestivalParticleStyle, 'auto'>;
  particleCount: number;
  particleSpeed: 'slow' | 'normal' | 'fast';
  particleSize: 'small' | 'medium' | 'large';
  particleOpacity: number;
  showCorners: boolean;
  cornerShowOnMobile: boolean;
  leftCornerStyle: Exclude<FestivalCornerStyle, 'auto'>;
  rightCornerStyle: Exclude<FestivalCornerStyle, 'auto'>;
}

export const ViewportOverlay3DCanvas: React.FC<Overlay3DProps> = (props) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const syncContentRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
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

    let particleGroup: THREE.Group | null = null;
    let particles: ParticleRuntime[] = [];
    let leftCornerInst: Corner3DInstance | null = null;
    let rightCornerInst: Corner3DInstance | null = null;
    let prevKeyParticles = '';
    let prevKeyLeft = '';
    let prevKeyRight = '';
    let prevSizeKey = '';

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
    };

    const syncContent = () => {
      const cur = propsRef.current;

      // 1. Particles
      const pKey = cur.showParticles && cur.particleCount > 0
        ? `${cur.particleStyle}:${cur.particleCount}:${cur.particleSize}`
        : 'off';
      if (pKey !== prevKeyParticles) {
        prevKeyParticles = pKey;
        if (particleGroup) {
          scene.remove(particleGroup);
          disposeObject3D(particleGroup);
          particleGroup = null;
          particles = [];
        }
        if (pKey !== 'off') {
          const baseScale = cur.particleSize === 'small' ? 0.45 : cur.particleSize === 'large' ? 0.85 : 0.64;
          const batch = buildParticleBatch(cur.particleStyle, cur.particleCount, baseScale);
          particleGroup = batch.group;
          particles = batch.list;
          scene.add(particleGroup);
        }
      }

      // 2. Left Corner 3D Module
      const lKey = cur.showCorners && cur.leftCornerStyle !== 'none' ? cur.leftCornerStyle : 'none';
      if (lKey !== prevKeyLeft) {
        prevKeyLeft = lKey;
        if (leftCornerInst) {
          scene.remove(leftCornerInst.group);
          disposeObject3D(leftCornerInst.group);
          leftCornerInst = null;
        }
        if (lKey !== 'none') {
          leftCornerInst = buildCornerModule3D(lKey as Exclude<FestivalCornerStyle, 'auto' | 'none'>, maxAniso, false);
          scene.add(leftCornerInst.group);
        }
      }

      // 3. Right Corner 3D Module
      const rKey = cur.showCorners && cur.rightCornerStyle !== 'none' ? cur.rightCornerStyle : 'none';
      if (rKey !== prevKeyRight) {
        prevKeyRight = rKey;
        if (rightCornerInst) {
          scene.remove(rightCornerInst.group);
          disposeObject3D(rightCornerInst.group);
          rightCornerInst = null;
        }
        if (rKey !== 'none') {
          rightCornerInst = buildCornerModule3D(rKey as Exclude<FestivalCornerStyle, 'auto' | 'none'>, maxAniso, true);
          scene.add(rightCornerInst.group);
        }
      }

      positionCorners();
    };

    syncSize();
    syncContent();
    if (!isSoftwareGl) renderer.compile(scene, camera);

    const scheduler = createLoopScheduler(renderer, isSoftwareGl, (elapsedSec, dt) => {
      const cur = propsRef.current;
      const speedMult = cur.particleSpeed === 'slow' ? 0.55 : cur.particleSpeed === 'fast' ? 1.55 : 1.0;

      if (particleGroup) {
        const spanY = halfH * 2 + 1.6;
        for (const p of particles) {
          p.yFrac = (p.yFrac + (dt * 0.11 * p.speedFactor * speedMult)) % 1;
          const worldY = halfH + 0.8 - p.yFrac * spanY;
          const worldX = p.xNorm * halfW + Math.sin(elapsedSec * p.driftFreq + p.phase) * p.driftAmp;
          p.mesh.position.set(worldX, worldY, Math.sin(p.phase) * 0.45);
          p.mesh.rotation.x += dt * p.rotSpeedX;
          p.mesh.rotation.y += dt * p.rotSpeedY;
          p.mesh.rotation.z += dt * p.rotSpeedZ;
        }
      }

      if (leftCornerInst && leftCornerInst.group.visible) leftCornerInst.update(elapsedSec);
      if (rightCornerInst && rightCornerInst.group.visible) rightCornerInst.update(elapsedSec);

      renderer.render(scene, camera);
    });

    syncContentRef.current = () => {
      syncContent();
      if (prefersReducedMotion()) scheduler.renderOnce();
    };

    const ro = new ResizeObserver(() => {
      syncSize();
      if (prefersReducedMotion()) scheduler.renderOnce();
    });
    ro.observe(container);

    scheduler.start();

    return () => {
      syncContentRef.current = null;
      ro.disconnect();
      scheduler.stop();
      if (particleGroup) disposeObject3D(particleGroup);
      if (leftCornerInst) disposeObject3D(leftCornerInst.group);
      if (rightCornerInst) disposeObject3D(rightCornerInst.group);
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
    props.showParticles,
    props.particleStyle,
    props.particleCount,
    props.particleSize,
    props.showCorners,
    props.cornerShowOnMobile,
    props.leftCornerStyle,
    props.rightCornerStyle,
  ]);

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className="fixed inset-0 z-20 pointer-events-none select-none overflow-hidden"
      style={{ opacity: Math.max(0.25, Math.min(1, props.particleOpacity / 100)) }}
    />
  );
};

/* ---------------- 3. COMBINED SINGLE-CANVAS ADMIN PREVIEW 3D SCENE ---------------- */

export interface AdminPreview3DProps {
  showGarland: boolean;
  garlandStyle: Exclude<FestivalGarlandStyle, 'auto'>;
  hasBannerOffset: boolean;
  showParticles: boolean;
  particleStyle: Exclude<FestivalParticleStyle, 'auto'>;
  particleCount: number;
  particleSpeed: 'slow' | 'normal' | 'fast';
  particleSize: 'small' | 'medium' | 'large';
  showCorners: boolean;
  leftCornerStyle: Exclude<FestivalCornerStyle, 'auto'>;
  rightCornerStyle: Exclude<FestivalCornerStyle, 'auto'>;
  animated?: boolean;
}

export const AdminPreview3DCanvas: React.FC<AdminPreview3DProps> = (props) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const syncRef = useRef<(() => void) | null>(null);
  const frozenElapsedRef = useRef<number>(0);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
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
    let particleGroup: THREE.Group | null = null;
    let particles: ParticleRuntime[] = [];
    let leftCornerInst: Corner3DInstance | null = null;
    let rightCornerInst: Corner3DInstance | null = null;

    let prevGarlandKey = '';
    let prevParticlesKey = '';
    let prevLeftKey = '';
    let prevRightKey = '';
    let prevDim = '';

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
      prevGarlandKey = ''; // rebuild garland span cleanly on aspect change
    };

    const syncAll = () => {
      const cur = propsRef.current;

      const gKey = cur.showGarland && cur.garlandStyle !== 'none' ? `${cur.garlandStyle}:${Math.round(halfW * 10)}` : 'none';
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

      const pCount = Math.min(12, cur.particleCount);
      const pKey = cur.showParticles && pCount > 0 ? `${cur.particleStyle}:${pCount}:${cur.particleSize}` : 'off';
      if (pKey !== prevParticlesKey) {
        prevParticlesKey = pKey;
        if (particleGroup) {
          scene.remove(particleGroup);
          disposeObject3D(particleGroup);
          particleGroup = null;
          particles = [];
        }
        if (pKey !== 'off') {
          const baseScale = cur.particleSize === 'small' ? 0.34 : cur.particleSize === 'large' ? 0.62 : 0.48;
          const batch = buildParticleBatch(cur.particleStyle, pCount, baseScale);
          particleGroup = batch.group;
          particles = batch.list;
          scene.add(particleGroup);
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
          leftCornerInst = buildCornerModule3D(lKey as Exclude<FestivalCornerStyle, 'auto' | 'none'>, maxAniso, false);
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
          rightCornerInst = buildCornerModule3D(rKey as Exclude<FestivalCornerStyle, 'auto' | 'none'>, maxAniso, true);
          scene.add(rightCornerInst.group);
        }
      }

      layoutObjects();
    };

    syncSize();
    syncAll();
    if (!isSoftwareGl) renderer.compile(scene, camera);

    const scheduler = createLoopScheduler(renderer, isSoftwareGl, (_elapsedSec, dt) => {
      const cur = propsRef.current;
      const isAnim = cur.animated !== false;
      const effectiveDt = isAnim ? dt : 0;
      if (isAnim) {
        frozenElapsedRef.current += dt;
      }
      const animElapsed = frozenElapsedRef.current;
      const speedMult = cur.particleSpeed === 'slow' ? 0.55 : cur.particleSpeed === 'fast' ? 1.55 : 1.0;

      if (garlandInst) garlandInst.update(animElapsed);
      if (leftCornerInst) leftCornerInst.update(animElapsed);
      if (rightCornerInst) rightCornerInst.update(animElapsed);

      if (particleGroup) {
        const spanY = halfH * 2 + 0.9;
        for (const p of particles) {
          if (isAnim) {
            p.yFrac = (p.yFrac + effectiveDt * 0.22 * p.speedFactor * speedMult) % 1;
            p.mesh.rotation.x += effectiveDt * p.rotSpeedX;
            p.mesh.rotation.y += effectiveDt * p.rotSpeedY;
            p.mesh.rotation.z += effectiveDt * p.rotSpeedZ;
          }
          const worldY = halfH + 0.45 - p.yFrac * spanY;
          const worldX = p.xNorm * halfW + Math.sin(animElapsed * p.driftFreq + p.phase) * p.driftAmp * 0.65;
          p.mesh.position.set(worldX, worldY, Math.sin(p.phase) * 0.25);
        }
      }

      renderer.render(scene, camera);
    });

    syncRef.current = () => {
      syncAll();
      if (prefersReducedMotion()) scheduler.renderOnce();
    };

    const ro = new ResizeObserver(() => {
      syncSize();
      syncAll();
      if (prefersReducedMotion()) scheduler.renderOnce();
    });
    ro.observe(container);

    scheduler.start();

    return () => {
      syncRef.current = null;
      ro.disconnect();
      scheduler.stop();
      if (garlandInst) disposeObject3D(garlandInst.group);
      if (particleGroup) disposeObject3D(particleGroup);
      if (leftCornerInst) disposeObject3D(leftCornerInst.group);
      if (rightCornerInst) disposeObject3D(rightCornerInst.group);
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
    props.showParticles,
    props.particleStyle,
    props.particleCount,
    props.particleSize,
    props.showCorners,
    props.leftCornerStyle,
    props.rightCornerStyle,
  ]);

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className="absolute inset-0 z-10 pointer-events-none select-none overflow-hidden"
    />
  );
};
