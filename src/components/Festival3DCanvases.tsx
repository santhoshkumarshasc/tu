import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { FestivalCornerStyle, FestivalGarlandStyle } from '../types';
import {
  buildCornerModule3D,
  buildGarland3D,
  createStudioEnvironment,
  detectSoftwareWebGL,
  disposeObject3D,
  setupStudioLighting,
  type Corner3DInstance,
  type Garland3DInstance,
} from '../utils/festival3dModels';

/* ----------------------------- 1. STATIC TOP 3D GARLAND STRIP CANVAS ----------------------------- */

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
      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }
      renderer.render(scene, camera);
    };

    syncViewportAndGarland();

    rebuildRef.current = () => {
      syncViewportAndGarland();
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
      rebuildRef.current = null;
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

  return (
    <div
      ref={mountRef}
      className={`pointer-events-none select-none w-full overflow-hidden ${className}`}
      style={{ opacity: Math.max(0.2, Math.min(1, opacityPct / 100)) }}
    />
  );
};

/* --------------------- 2. FULL-VIEWPORT STATIC 3D CORNER MODULES --------------------- */

export interface Overlay3DProps {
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

    let leftCornerInst: Corner3DInstance | null = null;
    let rightCornerInst: Corner3DInstance | null = null;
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

    const renderScene = () => {
      if (!isSoftwareGl) renderer.compile(scene, camera);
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
          leftCornerInst = buildCornerModule3D(lKey as Exclude<FestivalCornerStyle, 'auto' | 'none'>, maxAniso, false);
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
          rightCornerInst = buildCornerModule3D(rKey as Exclude<FestivalCornerStyle, 'auto' | 'none'>, maxAniso, true);
          scene.add(rightCornerInst.group);
        }
      }

      positionCorners();
      renderScene();
    };

    syncSize();
    syncContent();

    syncContentRef.current = () => {
      syncContent();
    };

    const ro = new ResizeObserver(() => {
      syncSize();
    });
    ro.observe(container);

    return () => {
      syncContentRef.current = null;
      ro.disconnect();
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
    />
  );
};

/* ---------------- 3. COMBINED STATIC SINGLE-CANVAS ADMIN PREVIEW 3D SCENE ---------------- */

export interface AdminPreview3DProps {
  showGarland: boolean;
  garlandStyle: Exclude<FestivalGarlandStyle, 'auto'>;
  hasBannerOffset: boolean;
  showCorners: boolean;
  leftCornerStyle: Exclude<FestivalCornerStyle, 'auto'>;
  rightCornerStyle: Exclude<FestivalCornerStyle, 'auto'>;
}

export const AdminPreview3DCanvas: React.FC<AdminPreview3DProps> = (props) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const syncRef = useRef<(() => void) | null>(null);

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
    let leftCornerInst: Corner3DInstance | null = null;
    let rightCornerInst: Corner3DInstance | null = null;

    let prevGarlandKey = '';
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

    const renderScene = () => {
      if (!isSoftwareGl) renderer.compile(scene, camera);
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
      renderScene();
    };

    syncSize();
    syncAll();

    syncRef.current = () => {
      syncAll();
    };

    const ro = new ResizeObserver(() => {
      syncSize();
      syncAll();
    });
    ro.observe(container);

    return () => {
      syncRef.current = null;
      ro.disconnect();
      if (garlandInst) disposeObject3D(garlandInst.group);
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
