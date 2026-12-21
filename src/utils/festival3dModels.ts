import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  FestivalCornerStyle,
  FestivalGarlandStyle,
  FestivalParticleStyle,
} from '../types';

export interface Corner3DInstance {
  group: THREE.Group;
  update: (elapsedSec: number) => void;
}

export interface Garland3DItem {
  pivot: THREE.Group;
  phase: number;
  baseRotZ: number;
  pulseMat?: THREE.MeshStandardMaterial;
}

export interface Garland3DInstance {
  group: THREE.Group;
  items: Garland3DItem[];
  update: (elapsedSec: number) => void;
}

export function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function createStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return envTex;
}

export function setupStudioLighting(scene: THREE.Scene): void {
  // Warm directional key light from upper-front-right
  const key = new THREE.DirectionalLight(0xfff1d6, 2.0);
  key.position.set(5, 8, 7);
  scene.add(key);

  // Cool sky-to-warm-ground hemisphere fill for crisp 3D depth
  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x3b2618, 0.95);
  scene.add(hemi);

  // Warm rim light from opposite side to outline brass/glass silhouettes
  const rim = new THREE.DirectionalLight(0xfde68a, 0.85);
  rim.position.set(-6, 4, -4);
  scene.add(rim);
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        const std = mat as THREE.MeshStandardMaterial;
        if (std.map) std.map.dispose();
        if (std.emissiveMap) std.emissiveMap.dispose();
        if (std.roughnessMap) std.roughnessMap.dispose();
        if (std.normalMap) std.normalMap.dispose();
        mat.dispose();
      }
    }
  });
}

/* ----------------------------- PROCEDURAL TEXTURES (ZERO 404s) ----------------------------- */

function createPongalBandTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#B45309';
    ctx.fillRect(0, 0, 512, 128);

    // Subtle brushed clay streaks
    ctx.fillStyle = 'rgba(255, 237, 213, 0.08)';
    for (let y = 8; y < 128; y += 12) {
      ctx.fillRect(0, y, 512, 3);
    }

    // Traditional white & turmeric kolam scallops
    ctx.strokeStyle = '#FEF08A';
    ctx.lineWidth = 6;
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 64) {
      ctx.moveTo(x, 64);
      ctx.quadraticCurveTo(x + 32, 92, x + 64, 64);
    }
    ctx.stroke();

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let x = 0; x <= 512; x += 64) {
      ctx.moveTo(x, 48);
      ctx.quadraticCurveTo(x + 32, 22, x + 64, 48);
    }
    ctx.stroke();

    // Kumkum & haldi dots
    for (let x = 32; x < 512; x += 64) {
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.arc(x, 56, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FEF9C3';
      ctx.beginPath();
      ctx.arc(x, 34, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.45)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.18)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addContactShadow(group: THREE.Group, radius = 0.85, y = 0.01): void {
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  const mat = new THREE.MeshBasicMaterial({
    map: createContactShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  });
  const shadow = new THREE.Mesh(geo, mat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = y;
  group.add(shadow);
}

/* ----------------------------- SHARED PBR MATERIALS HELPER ----------------------------- */

function createBrassMaterial(colorHex = 0xf59e0b, roughness = 0.22): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: colorHex,
    metalness: 0.92,
    roughness,
    clearcoat: 0.45,
    clearcoatRoughness: 0.2,
  });
}

/* ----------------------- 3D CORNER MODULES (NO BELLS / LEAVES / STARS) ----------------------- */

function buildPongalPot3D(maxAnisotropy: number, mirrorX: boolean): Corner3DInstance {
  const group = new THREE.Group();
  addContactShadow(group, 0.9, 0.01);

  // 1. Lathe terracotta/brass belly pot grounded at y=0
  const points = [
    new THREE.Vector2(0.0, 0.02),
    new THREE.Vector2(0.32, 0.02),
    new THREE.Vector2(0.56, 0.24),
    new THREE.Vector2(0.64, 0.56),
    new THREE.Vector2(0.54, 0.86),
    new THREE.Vector2(0.36, 1.05),
    new THREE.Vector2(0.42, 1.18),
    new THREE.Vector2(0.51, 1.24),
    new THREE.Vector2(0.45, 1.26),
    new THREE.Vector2(0.34, 1.18),
  ];
  const potGeo = new THREE.LatheGeometry(points, 32);
  const potMat = new THREE.MeshStandardMaterial({
    map: createPongalBandTexture(maxAnisotropy),
    roughness: 0.42,
    metalness: 0.14,
  });
  const potMesh = new THREE.Mesh(potGeo, potMat);
  group.add(potMesh);

  // 2. Decorative brushed brass neck collar
  const brassMat = createBrassMaterial(0xfbbf24, 0.2);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.045, 14, 32), brassMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.05;
  group.add(collar);

  // 3. Brass top rim bead
  const rimRing = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.036, 12, 32), brassMat);
  rimRing.rotation.x = Math.PI / 2;
  rimRing.position.y = 1.24;
  group.add(rimRing);

  // 4. Sculpted overflowing Pongal milk-foam crown (pure organic foam spheres, no leaves!)
  const foamMat = new THREE.MeshPhysicalMaterial({
    color: 0xfffbeb,
    roughness: 0.26,
    metalness: 0.02,
    clearcoat: 0.6,
    clearcoatRoughness: 0.25,
    emissive: 0xfef3c7,
    emissiveIntensity: 0.18,
  });
  const foamGroup = new THREE.Group();
  const crownCenter = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 16), foamMat);
  crownCenter.scale.set(1.05, 0.62, 1.05);
  crownCenter.position.set(0, 1.32, 0);
  foamGroup.add(crownCenter);

  const foamOffsets: Array<[number, number, number, number]> = [
    [0.28, 1.24, 0.18, 0.17],
    [-0.27, 1.22, 0.2, 0.16],
    [0.08, 1.25, 0.31, 0.18],
    [-0.12, 1.23, -0.28, 0.15],
    [0.24, 1.21, -0.2, 0.14],
    [0.39, 1.12, 0.16, 0.11], // spilling droplet
    [-0.36, 1.08, 0.22, 0.1],
  ];
  foamOffsets.forEach(([x, y, z, r]) => {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), foamMat);
    puff.position.set(x, y, z);
    foamGroup.add(puff);
  });
  group.add(foamGroup);

  // 5. Golden shimmer pearls rising above foam
  const pearlMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.65,
    roughness: 0.2,
    metalness: 0.4,
  });
  const pearls: THREE.Mesh[] = [];
  [
    [-0.16, 1.56, 0.08],
    [0.14, 1.62, -0.05],
    [0.0, 1.68, 0.12],
  ].forEach(([x, y, z]) => {
    const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), pearlMat);
    pearl.position.set(x, y, z);
    pearl.userData.baseY = y;
    group.add(pearl);
    pearls.push(pearl);
  });

  if (mirrorX) {
    group.rotation.y = -0.35;
  } else {
    group.rotation.y = 0.35;
  }

  return {
    group,
    update: (t: number) => {
      group.rotation.y = (mirrorX ? -0.35 : 0.35) + Math.sin(t * 0.9) * 0.14;
      const foamPulse = 1 + Math.sin(t * 2.4) * 0.04;
      foamGroup.scale.set(foamPulse, 1 + Math.sin(t * 2.4 + 0.5) * 0.05, foamPulse);
      pearls.forEach((p, idx) => {
        p.position.y = (p.userData.baseY as number) + Math.sin(t * 2.2 + idx * 1.4) * 0.06;
      });
    },
  };
}

function buildDiyaLamp3D(): Corner3DInstance {
  const group = new THREE.Group();
  addContactShadow(group, 0.95, 0.01);

  // 1. 8-petal circular floral rangoli base ring (pure smooth rose/marigold discs, zero star points)
  const petalMatA = new THREE.MeshStandardMaterial({
    color: 0xdb2777,
    roughness: 0.45,
    metalness: 0.15,
  });
  const petalMatB = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.4,
    metalness: 0.2,
  });
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const petal = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 16, 12),
      i % 2 === 0 ? petalMatA : petalMatB
    );
    petal.scale.set(1.4, 0.24, 0.72);
    petal.position.set(Math.cos(angle) * 0.58, 0.05, Math.sin(angle) * 0.58);
    petal.rotation.y = -angle;
    group.add(petal);
  }

  // 2. Sculpted brass/terracotta diya bowl via LatheGeometry
  const diyaProfile = [
    new THREE.Vector2(0.0, 0.04),
    new THREE.Vector2(0.32, 0.04),
    new THREE.Vector2(0.22, 0.16),
    new THREE.Vector2(0.3, 0.24),
    new THREE.Vector2(0.56, 0.38),
    new THREE.Vector2(0.62, 0.48),
    new THREE.Vector2(0.54, 0.49),
    new THREE.Vector2(0.46, 0.38),
    new THREE.Vector2(0.0, 0.32),
  ];
  const brassMat = createBrassMaterial(0xd97706, 0.24);
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(diyaProfile, 32), brassMat);
  group.add(bowl);

  // 3. Fluted brass rim highlight ring
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.58, 0.032, 12, 32),
    createBrassMaterial(0xfbbf24, 0.18)
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.48;
  group.add(rim);

  // 4. Glossy oil pool inside bowl
  const oilMat = new THREE.MeshPhysicalMaterial({
    color: 0x78350f,
    roughness: 0.06,
    metalness: 0.1,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const oilPool = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.42, 0.04, 28), oilMat);
  oilPool.position.y = 0.38;
  group.add(oilPool);

  // 5. Cotton wick
  const wick = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.045, 0.14, 12),
    new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.85 })
  );
  wick.position.y = 0.45;
  group.add(wick);

  // 6. Sculpted 2-layer 3D teardrop flame + warm halo
  const flamePivot = new THREE.Group();
  flamePivot.position.set(0, 0.48, 0);

  const teardropPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.14, 0.12),
    new THREE.Vector2(0.16, 0.26),
    new THREE.Vector2(0.09, 0.46),
    new THREE.Vector2(0.02, 0.62),
    new THREE.Vector2(0.0, 0.68),
  ];
  const outerFlameMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xea580c,
    emissiveIntensity: 1.4,
    roughness: 0.25,
    transparent: true,
    opacity: 0.92,
  });
  const outerFlame = new THREE.Mesh(new THREE.LatheGeometry(teardropPts, 20), outerFlameMat);
  flamePivot.add(outerFlame);

  const innerFlameMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xfef9c3,
    emissiveIntensity: 2.0,
    roughness: 0.15,
  });
  const innerFlame = new THREE.Mesh(new THREE.LatheGeometry(teardropPts, 16), innerFlameMat);
  innerFlame.scale.set(0.55, 0.64, 0.55);
  innerFlame.position.y = 0.04;
  flamePivot.add(innerFlame);

  const auraMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const aura = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), auraMat);
  aura.position.y = 0.34;
  flamePivot.add(aura);

  group.add(flamePivot);

  return {
    group,
    update: (t: number) => {
      group.rotation.y = Math.sin(t * 0.7) * 0.25;
      const flicker = 1 + Math.sin(t * 8.5) * 0.07 + Math.sin(t * 14.2) * 0.04;
      flamePivot.scale.set(0.95 + Math.sin(t * 6) * 0.05, flicker, 0.95 + Math.cos(t * 6) * 0.05);
      flamePivot.rotation.z = Math.sin(t * 5.2) * 0.08;
      auraMat.opacity = 0.18 + Math.sin(t * 7.5) * 0.05;
    },
  };
}

function buildKolamBowl3D(): Corner3DInstance {
  const group = new THREE.Group();
  addContactShadow(group, 0.95, 0.01);

  // 1. Wide hammered-brass Urli basin
  const urliPts = [
    new THREE.Vector2(0.0, 0.03),
    new THREE.Vector2(0.36, 0.03),
    new THREE.Vector2(0.58, 0.18),
    new THREE.Vector2(0.68, 0.42),
    new THREE.Vector2(0.76, 0.54),
    new THREE.Vector2(0.66, 0.56),
    new THREE.Vector2(0.58, 0.46),
    new THREE.Vector2(0.0, 0.34),
  ];
  const brassMat = createBrassMaterial(0xd97706, 0.24);
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(urliPts, 32), brassMat);
  group.add(bowl);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.71, 0.04, 14, 36),
    createBrassMaterial(0xfbbf24, 0.16)
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.54;
  group.add(rim);

  // 2. Clear glistening water surface disc inside basin
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0x0284c7,
    roughness: 0.05,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: 0.85,
  });
  const water = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.56, 0.05, 32), waterMat);
  water.position.y = 0.44;
  group.add(water);

  // 3. Floating 3D multi-petal flowers (no leaves!)
  const floatCluster = new THREE.Group();
  floatCluster.position.y = 0.48;

  const makeFlower = (petalColor: number, scale: number) => {
    const f = new THREE.Group();
    const pMat = new THREE.MeshStandardMaterial({ color: petalColor, roughness: 0.35 });
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const pet = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), pMat);
      pet.scale.set(1.25, 0.42, 0.72);
      pet.position.set(Math.cos(ang) * 0.1, 0.02, Math.sin(ang) * 0.1);
      pet.rotation.y = -ang;
      pet.rotation.z = 0.25;
      f.add(pet);
    }
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xf59e0b, emissiveIntensity: 0.35 })
    );
    core.position.y = 0.04;
    f.add(core);
    f.scale.setScalar(scale);
    return f;
  };

  // Central pink lotus
  const centerFlower = makeFlower(0xf472b6, 1.15);
  floatCluster.add(centerFlower);

  // Surrounding ring of marigold & rose blossoms
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const f = makeFlower(i % 2 === 0 ? 0xf59e0b : 0xfb7185, 0.72);
    f.position.set(Math.cos(a) * 0.38, Math.sin(i) * 0.01, Math.sin(a) * 0.38);
    floatCluster.add(f);
  }
  group.add(floatCluster);

  return {
    group,
    update: (t: number) => {
      group.rotation.y = Math.sin(t * 0.55) * 0.28;
      floatCluster.rotation.y = t * 0.24;
      floatCluster.position.y = 0.48 + Math.sin(t * 1.8) * 0.015;
    },
  };
}

function buildLanternPair3D(): Corner3DInstance {
  const group = new THREE.Group();
  addContactShadow(group, 0.9, 0.01);

  // Stand pedestal + arch crossbar so the pair is grounded in the corner
  const brassMat = createBrassMaterial(0xf59e0b, 0.22);
  const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.08, 24), brassMat);
  basePlate.position.y = 0.04;
  group.add(basePlate);

  const standMast = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.055, 1.48, 16), brassMat);
  standMast.position.set(0, 0.78, -0.08);
  group.add(standMast);

  const crossCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.44, 1.38, 0.06),
    new THREE.Vector3(0, 1.58, -0.06),
    new THREE.Vector3(0.44, 1.38, 0.06),
  ]);
  const crossArm = new THREE.Mesh(new THREE.TubeGeometry(crossCurve, 18, 0.032, 10, false), brassMat);
  group.add(crossArm);

  const buildSingleLantern = (bodyColor: number, glowColor: number, radius: number, height: number) => {
    const pivot = new THREE.Group();

    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.2, 8),
      createBrassMaterial(0xfde047, 0.25)
    );
    cord.position.y = -0.1;
    pivot.add(cord);

    const topCap = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.68, radius * 0.9, 0.09, 8), brassMat);
    topCap.position.y = -0.22;
    pivot.add(topCap);

    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: bodyColor,
      emissive: glowColor,
      emissiveIntensity: 0.75,
      roughness: 0.3,
      metalness: 0.08,
      clearcoat: 0.5,
      transparent: true,
      opacity: 0.92,
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.92, height, 8), bodyMat);
    body.position.y = -0.26 - height * 0.5;
    pivot.add(body);

    const innerOrb = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 0.45, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xfffbeb })
    );
    innerOrb.position.y = -0.26 - height * 0.5;
    pivot.add(innerOrb);

    const bottomCap = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.85, radius * 0.62, 0.08, 8),
      brassMat
    );
    bottomCap.position.y = -0.29 - height;
    pivot.add(bottomCap);

    const tassel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.042, 0.22, 10),
      createBrassMaterial(0xfde047, 0.35)
    );
    tassel.position.y = -0.42 - height;
    pivot.add(tassel);

    return pivot;
  };

  const leftLantern = buildSingleLantern(0xdc2626, 0xf97316, 0.24, 0.46);
  leftLantern.position.set(-0.42, 1.38, 0.06);
  group.add(leftLantern);

  const rightLantern = buildSingleLantern(0xd97706, 0xfbbf24, 0.2, 0.38);
  rightLantern.position.set(0.42, 1.38, 0.06);
  group.add(rightLantern);

  return {
    group,
    update: (t: number) => {
      group.rotation.y = Math.sin(t * 0.5) * 0.22;
      leftLantern.rotation.z = Math.sin(t * 1.9) * 0.1;
      leftLantern.rotation.x = Math.cos(t * 1.4) * 0.05;
      rightLantern.rotation.z = Math.sin(t * 2.1 + 1.2) * 0.11;
      rightLantern.rotation.x = Math.cos(t * 1.6 + 0.7) * 0.05;
    },
  };
}

function buildGiftStack3D(): Corner3DInstance {
  const group = new THREE.Group();
  addContactShadow(group, 0.95, 0.01);

  const redWrap = new THREE.MeshPhysicalMaterial({
    color: 0xdc2626,
    roughness: 0.32,
    metalness: 0.08,
    clearcoat: 0.55,
  });
  const redLidMat = new THREE.MeshPhysicalMaterial({
    color: 0x991b1b,
    roughness: 0.28,
    metalness: 0.12,
    clearcoat: 0.6,
  });
  const blueWrap = new THREE.MeshPhysicalMaterial({
    color: 0x0284c7,
    roughness: 0.3,
    metalness: 0.1,
    clearcoat: 0.6,
  });
  const blueLidMat = new THREE.MeshPhysicalMaterial({
    color: 0x0369a1,
    roughness: 0.25,
    metalness: 0.15,
    clearcoat: 0.65,
  });
  const ribbonMat = createBrassMaterial(0xfacc15, 0.18);

  // Lower crimson box
  const lowerGroup = new THREE.Group();
  const baseBox = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.56, 0.86), redWrap);
  baseBox.position.y = 0.28;
  lowerGroup.add(baseBox);

  const lowerLid = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.14, 0.92), redLidMat);
  lowerLid.position.y = 0.56;
  lowerGroup.add(lowerLid);

  const ribX = new THREE.Mesh(new THREE.BoxGeometry(0.935, 0.64, 0.14), ribbonMat);
  ribX.position.y = 0.32;
  lowerGroup.add(ribX);

  const ribZ = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.64, 0.935), ribbonMat);
  ribZ.position.y = 0.32;
  lowerGroup.add(ribZ);

  lowerGroup.rotation.y = 0.26;
  group.add(lowerGroup);

  // Upper cobalt blue box
  const upperGroup = new THREE.Group();
  upperGroup.position.set(0.06, 0.63, 0.04);
  upperGroup.rotation.y = -0.35;

  const topBox = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.44, 0.56), blueWrap);
  topBox.position.y = 0.22;
  upperGroup.add(topBox);

  const topLid = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.11, 0.62), blueLidMat);
  topLid.position.y = 0.44;
  upperGroup.add(topLid);

  const uRibX = new THREE.Mesh(new THREE.BoxGeometry(0.635, 0.5, 0.1), ribbonMat);
  uRibX.position.y = 0.25;
  upperGroup.add(uRibX);

  const uRibZ = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.635), ribbonMat);
  uRibZ.position.y = 0.25;
  upperGroup.add(uRibZ);

  // Sculpted 3D ribbon bow loops
  const bowGroup = new THREE.Group();
  bowGroup.position.y = 0.51;
  for (let i = 0; i < 4; i++) {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.032, 10, 22), ribbonMat);
    const angle = (i / 4) * Math.PI * 2;
    loop.position.set(Math.cos(angle) * 0.09, 0.05, Math.sin(angle) * 0.09);
    loop.rotation.y = -angle;
    loop.rotation.z = 0.48;
    bowGroup.add(loop);
  }
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 12), ribbonMat);
  knot.position.y = 0.04;
  bowGroup.add(knot);
  upperGroup.add(bowGroup);

  group.add(upperGroup);

  return {
    group,
    update: (t: number) => {
      group.rotation.y = Math.sin(t * 0.75) * 0.3;
      group.position.y = Math.sin(t * 1.6) * 0.02;
    },
  };
}

export function buildCornerModule3D(
  style: Exclude<FestivalCornerStyle, 'auto' | 'none'>,
  maxAnisotropy: number,
  isRightCorner: boolean
): Corner3DInstance {
  switch (style) {
    case 'pongal_pot':
      return buildPongalPot3D(maxAnisotropy, isRightCorner);
    case 'diya_lamp':
      return buildDiyaLamp3D();
    case 'kolam_bowl':
      return buildKolamBowl3D();
    case 'lantern_pair':
      return buildLanternPair3D();
    case 'gift_stack':
    default:
      return buildGiftStack3D();
  }
}

/* ----------------------- 3D TOP GARLAND BUILDER (NO BELLS / LEAVES / STARS) ----------------------- */

export function buildGarland3D(
  styleMode: Exclude<FestivalGarlandStyle, 'auto' | 'none'>,
  widthWorld: number,
  count: number
): Garland3DInstance {
  const group = new THREE.Group();
  const items: Garland3DItem[] = [];

  const halfW = widthWorld * 0.5;
  const stepW = widthWorld / count;
  const topY = 0.44;
  const sagY = 0.16;

  // Build catenary swag wire across arches
  const wirePoints: THREE.Vector3[] = [];
  const totalSamples = count * 8;
  for (let s = 0; s <= totalSamples; s++) {
    const u = s / totalSamples;
    const x = -halfW + u * widthWorld;
    const archProgress = (u * count) % 1;
    const y = topY - Math.sin(archProgress * Math.PI) * sagY;
    wirePoints.push(new THREE.Vector3(x, y, 0));
  }
  const curve = new THREE.CatmullRomCurve3(wirePoints);
  const wireColor =
    styleMode === 'festoon'
      ? 0x1e293b
      : styleMode === 'baubles'
      ? 0xe2e8f0
      : 0xd97706;
  const wireMat = createBrassMaterial(wireColor, styleMode === 'festoon' ? 0.65 : 0.22);
  if (styleMode === 'festoon') wireMat.metalness = 0.2;
  const wireMesh = new THREE.Mesh(
    new THREE.TubeGeometry(curve, Math.max(48, count * 8), 0.018, 8, false),
    wireMat
  );
  group.add(wireMesh);

  // Secondary golden accent braid for rich 3D sparkle
  if (styleMode !== 'festoon') {
    const braidMat = createBrassMaterial(0xfde047, 0.2);
    const braid = new THREE.Mesh(
      new THREE.TubeGeometry(curve, Math.max(48, count * 6), 0.008, 6, false),
      braidMat
    );
    braid.position.set(0, -0.015, 0.012);
    group.add(braid);
  }

  const goldMat = createBrassMaterial(0xfacc15, 0.2);
  const silverMat = createBrassMaterial(0xe2e8f0, 0.16);

  for (let i = 0; i < count; i++) {
    const cx = -halfW + (i + 0.5) * stepW;
    const attachY = topY - sagY;

    const pivot = new THREE.Group();
    pivot.position.set(cx, attachY, 0);

    let pulseMat: THREE.MeshStandardMaterial | undefined;

    if (styleMode === 'marigold') {
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.34, 6), goldMat);
      cord.position.y = -0.17;
      pivot.add(cord);

      // Vertical stacked volumetric marigold flower pom-poms
      const colors = [0xf59e0b, 0xfacc15, 0xea580c];
      const radii = [0.11, 0.088, 0.068];
      const ys = [-0.09, -0.23, -0.35];
      for (let k = 0; k < 3; k++) {
        const flowerColor = colors[(i + k) % colors.length];
        const pomMat = new THREE.MeshStandardMaterial({
          color: flowerColor,
          roughness: 0.48,
          metalness: 0.05,
        });
        const pom = new THREE.Mesh(new THREE.DodecahedronGeometry(radii[k], 1), pomMat);
        pom.scale.set(1.05, 0.85, 1.05);
        pom.position.y = ys[k];
        pivot.add(pom);

        const core = new THREE.Mesh(
          new THREE.SphereGeometry(radii[k] * 0.42, 8, 8),
          new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.3 })
        );
        core.position.set(0, ys[k], radii[k] * 0.55);
        pivot.add(core);
      }
    } else if (styleMode === 'lanterns') {
      const lanternColors = [0xf59e0b, 0xec4899, 0x7e22ce];
      const lColor = lanternColors[i % lanternColors.length];

      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.1, 6), goldMat);
      cord.position.y = -0.05;
      pivot.add(cord);

      const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.04, 6), goldMat);
      topCap.position.y = -0.11;
      pivot.add(topCap);

      pulseMat = new THREE.MeshStandardMaterial({
        color: lColor,
        emissive: lColor,
        emissiveIntensity: 0.72,
        roughness: 0.28,
        metalness: 0.1,
      });
      const lanternBody = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.085, 0.18, 6), pulseMat);
      lanternBody.position.y = -0.21;
      pivot.add(lanternBody);

      const botCap = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.05, 0.035, 6), goldMat);
      botCap.position.y = -0.31;
      pivot.add(botCap);

      const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.025, 0.1, 6), goldMat);
      tassel.position.y = -0.37;
      pivot.add(tassel);
    } else if (styleMode === 'bunting') {
      const flagColors = [0xfacc15, 0x1e293b, 0xe2e8f0];
      const flagColor = flagColors[i % flagColors.length];

      const shape = new THREE.Shape();
      shape.moveTo(-0.14, 0);
      shape.lineTo(0.14, 0);
      shape.lineTo(0, -0.28);
      shape.closePath();

      const flagGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.02,
        bevelEnabled: true,
        bevelSize: 0.008,
        bevelThickness: 0.008,
        bevelSegments: 2,
      });
      flagGeo.center();
      const flagMat = new THREE.MeshPhysicalMaterial({
        color: flagColor,
        roughness: 0.36,
        metalness: 0.15,
        clearcoat: 0.35,
      });
      const flag = new THREE.Mesh(flagGeo, flagMat);
      flag.position.y = -0.14;
      pivot.add(flag);

      // Circular metallic emblem medallion (NOT a star)
      pulseMat = new THREE.MeshStandardMaterial({
        color: i % 3 === 1 ? 0xfacc15 : 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.4,
        metalness: 0.75,
        roughness: 0.25,
      });
      const medallion = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.035, 16), pulseMat);
      medallion.rotation.x = Math.PI / 2;
      medallion.position.set(0, -0.11, 0.008);
      pivot.add(medallion);
    } else if (styleMode === 'festoon') {
      const bulbColors = [0xfacc15, 0xfb923c, 0x38bdf8];
      const bColor = bulbColors[i % bulbColors.length];

      const cord = new THREE.Mesh(
        new THREE.CylinderGeometry(0.01, 0.01, 0.09, 6),
        new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 })
      );
      cord.position.y = -0.045;
      pivot.add(cord);

      const socket = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.048, 0.075, 12),
        createBrassMaterial(0x475569, 0.45)
      );
      socket.position.y = -0.11;
      pivot.add(socket);

      pulseMat = new THREE.MeshStandardMaterial({
        color: bColor,
        emissive: bColor,
        emissiveIntensity: 1.25,
        roughness: 0.14,
        metalness: 0.05,
        transparent: true,
        opacity: 0.94,
      });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.088, 16, 12), pulseMat);
      bulb.scale.set(1, 1.18, 1);
      bulb.position.y = -0.21;
      pivot.add(bulb);
    } else {
      // 'baubles': clearcoat glossy glass baubles with gold crown caps
      const orbColors = [0xdc2626, 0xfacc15, 0x0284c7];
      const orbColor = orbColors[i % orbColors.length];

      const string = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.11, 6), silverMat);
      string.position.y = -0.055;
      pivot.add(string);

      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.046, 0.05, 12), goldMat);
      crown.position.y = -0.125;
      pivot.add(crown);

      const baubleMat = new THREE.MeshPhysicalMaterial({
        color: orbColor,
        metalness: 0.42,
        roughness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
      });
      const bauble = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 16), baubleMat);
      bauble.position.y = -0.24;
      pivot.add(bauble);
    }

    group.add(pivot);
    items.push({
      pivot,
      phase: i * 0.65,
      baseRotZ: 0,
      pulseMat,
    });
  }

  return {
    group,
    items,
    update: (t: number) => {
      for (const item of items) {
        item.pivot.rotation.z = Math.sin(t * 1.85 + item.phase) * 0.13;
        item.pivot.rotation.y = Math.sin(t * 1.1 + item.phase) * 0.45;
        item.pivot.position.y = 0.28 + Math.sin(t * 2.1 + item.phase) * 0.018;
        if (item.pulseMat) {
          item.pulseMat.emissiveIntensity =
            styleMode === 'festoon'
              ? 1.0 + Math.sin(t * 3.1 + item.phase) * 0.4
              : 0.62 + Math.sin(t * 2.6 + item.phase) * 0.26;
        }
      }
    },
  };
}

/* ----------------------- 3D FLOATING PARTICLE BUILDER (NO BELLS / LEAVES / STARS) ----------------------- */

export function buildParticle3DMesh(
  style: Exclude<FestivalParticleStyle, 'auto'>,
  variant: number
): THREE.Group {
  const g = new THREE.Group();

  if (style === 'snowflakes') {
    // True 6-branch geometric ice crystal (3 intersecting rods + crisp branch tips, NOT a star)
    const iceMat = new THREE.MeshPhysicalMaterial({
      color: variant % 2 === 0 ? 0xffffff : 0xbae6fd,
      emissive: 0x7dd3fc,
      emissiveIntensity: 0.35,
      roughness: 0.12,
      metalness: 0.1,
      clearcoat: 1.0,
    });
    for (let b = 0; b < 3; b++) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.54, 6), iceMat);
      rod.rotation.z = (b * Math.PI) / 3;
      g.add(rod);
    }
    for (let k = 0; k < 6; k++) {
      const ang = (k * Math.PI) / 3;
      const tipX = Math.cos(ang) * 0.17;
      const tipY = Math.sin(ang) * 0.17;
      const v1 = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 5), iceMat);
      v1.position.set(tipX, tipY, 0);
      v1.rotation.z = ang + Math.PI / 4;
      g.add(v1);

      const v2 = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 5), iceMat);
      v2.position.set(tipX, tipY, 0);
      v2.rotation.z = ang - Math.PI / 4;
      g.add(v2);
    }
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), iceMat);
    g.add(core);
    return g;
  }

  if (style === 'marigold') {
    const colors = [0xf59e0b, 0xfb923c, 0xfacc15];
    const pMat = new THREE.MeshStandardMaterial({
      color: colors[variant % colors.length],
      roughness: 0.42,
      metalness: 0.06,
    });
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const pet = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), pMat);
      pet.scale.set(1.25, 0.45, 0.72);
      pet.position.set(Math.cos(ang) * 0.12, 0.01, Math.sin(ang) * 0.12);
      pet.rotation.y = -ang;
      pet.rotation.z = 0.22;
      g.add(pet);
    }
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.5 })
    );
    g.add(core);
    return g;
  }

  if (style === 'blossoms') {
    const pinks = [0xf472b6, 0xfbcfe8, 0xfb7185];
    const pMat = new THREE.MeshStandardMaterial({
      color: pinks[variant % pinks.length],
      roughness: 0.32,
      metalness: 0.04,
    });
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const pet = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), pMat);
      pet.scale.set(1.15, 0.36, 0.85);
      pet.position.set(Math.cos(ang) * 0.12, 0.02, Math.sin(ang) * 0.12);
      pet.rotation.y = -ang;
      pet.rotation.z = 0.28;
      g.add(pet);
    }
    const stamen = new THREE.Mesh(
      new THREE.SphereGeometry(0.058, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xf59e0b, emissiveIntensity: 0.35 })
    );
    stamen.position.y = 0.03;
    g.add(stamen);
    return g;
  }

  if (style === 'embers') {
    const emberMat = new THREE.MeshStandardMaterial({
      color: variant % 2 === 0 ? 0xfde047 : 0xfb923c,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), emberMat);
    core.scale.set(0.85, 1.35, 0.85);
    g.add(core);

    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 10, 8),
      new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      })
    );
    g.add(halo);
    return g;
  }

  if (style === 'orbs') {
    const orbColors = [0xfdba74, 0x7dd3fc, 0xfde047];
    const orbColor = orbColors[variant % orbColors.length];
    const orbMat = new THREE.MeshPhysicalMaterial({
      color: orbColor,
      emissive: orbColor,
      emissiveIntensity: 0.45,
      roughness: 0.08,
      metalness: 0.1,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.88,
    });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 14), orbMat);
    g.add(sphere);
    return g;
  }

  // 'confetti': metallic foil discs & twisted spiral ribbons
  const confettiColors = [0xfacc15, 0x38bdf8, 0xf472b6, 0xa7f3d0];
  const fill = confettiColors[variant % confettiColors.length];
  const cMat = new THREE.MeshPhysicalMaterial({
    color: fill,
    metalness: 0.65,
    roughness: 0.22,
    clearcoat: 0.6,
  });
  if (variant % 2 === 0) {
    const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.025, 16), cMat);
    g.add(coin);
  } else {
    const pts: THREE.Vector3[] = [];
    for (let s = 0; s <= 12; s++) {
      const a = (s / 12) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * 0.08, (s / 12 - 0.5) * 0.34, Math.sin(a) * 0.08));
    }
    const spiral = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.028, 6, false),
      cMat
    );
    g.add(spiral);
  }
  return g;
}
