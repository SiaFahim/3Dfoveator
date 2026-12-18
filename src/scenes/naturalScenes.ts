import * as THREE from 'three';
import type { ObstacleBox } from '../engine/fpsController';
import type { SceneMetadata } from '../types';
import {
  createBotanicalBookTexture,
  createConiferBoughTexture,
  createFernFrondTexture,
  createForestFloorTexture,
  createGraniteRockTexture,
  createHarborChalkboardTexture,
  createMapleFoliageTexture,
  createMediterraneanStoneTexture,
  createRakedGravelTextures,
  createRedwoodBarkTextures,
  createSoftParticleTexture,
  createTatamiTexture,
  createTrailheadSignTexture,
  createWildflowerClusterTexture,
  createWoodGrainTexture,
} from './naturalTextures';

export interface NaturalBuiltScene {
  scene: THREE.Scene;
  metadata: SceneMetadata;
  obstacles: ObstacleBox[];
  update: (elapsedSec: number, dtSec: number) => void;
  dispose: () => void;
}

export const NATURAL_SCENE_CATALOG: Record<'forest' | 'zenstudio' | 'harbor', SceneMetadata> = {
  forest: {
    id: 'forest',
    name: 'Redwood Forest Clearing',
    subtitle: 'Golden-hour old-growth redwoods, flowing mountain stream, ferns & trail map',
    spawnPos: { x: 0, y: 1.68, z: 4.5 },
    spawnYaw: 0,
    spawnPitch: -0.02,
    bounds: { minX: -12, maxX: 12, minZ: -20, maxZ: 9, minY: 0.9, maxY: 5.5 },
  },
  zenstudio: {
    id: 'zenstudio',
    name: 'Kyoto Zen Study & Garden',
    subtitle: 'Hinoki cedar veranda, open botanical journal, raked gravel & crimson maples',
    spawnPos: { x: 0, y: 1.48, z: 2.65 },
    spawnYaw: 0,
    spawnPitch: -0.06,
    bounds: { minX: -5.2, maxX: 5.2, minZ: -12.5, maxZ: 4.2, minY: 0.85, maxY: 4.0 },
  },
  harbor: {
    id: 'harbor',
    name: 'Mediterranean Harbor',
    subtitle: 'Sunlit coastal promenade, market citrus, moored boats & cliffside lighthouse',
    spawnPos: { x: -1.4, y: 1.68, z: 5.4 },
    spawnYaw: -0.08,
    spawnPitch: -0.02,
    bounds: { minX: -4.2, maxX: 3.4, minZ: -15.5, maxZ: 8.5, minY: 0.9, maxY: 5.0 },
  },
};

function tagLabel(obj: THREE.Object3D, label: string): void {
  obj.traverse((child) => {
    if (!child.userData.label) child.userData.label = label;
  });
}

function disposeScene(scene: THREE.Scene): void {
  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        for (const v of Object.values(m)) {
          if (v && typeof v === 'object' && 'isTexture' in v) {
            (v as THREE.Texture).dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

/**
 * Natural daylight atmospheric sky dome with glowing solar disc & horizon scattering.
 */
function createAtmosphericSky(opts: {
  zenith: number;
  horizon: number;
  ground: number;
  sunDir: THREE.Vector3;
  sunColor: number;
  sunIntensity?: number;
}): THREE.Mesh {
  const geom = new THREE.SphereGeometry(95, 36, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: new THREE.Color(opts.zenith) },
      uHorizon: { value: new THREE.Color(opts.horizon) },
      uGround: { value: new THREE.Color(opts.ground) },
      uSunDir: { value: opts.sunDir.clone().normalize() },
      uSunCol: { value: new THREE.Color(opts.sunColor) },
      uSunInt: { value: opts.sunIntensity ?? 1.4 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      uniform float uSunInt;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = h >= 0.0
          ? mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.55))
          : mix(uHorizon, uGround, clamp(-h * 3.5, 0.0, 1.0));
        float sunDot = max(0.0, dot(d, uSunDir));
        float halo = pow(sunDot, 12.0) * 0.42 + pow(sunDot, 160.0) * 1.4;
        float disc = smoothstep(0.9985, 0.9994, sunDot) * 2.2;
        col += uSunCol * (halo + disc) * uSunInt;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.userData.nonInteractive = true;
  mesh.userData.label = 'Open Sky';
  return mesh;
}

/**
 * Animated sunlit natural water shader (flowing creek or sparkling Mediterranean sea).
 */
function createNaturalWaterMaterial(opts: {
  shallowColor: number;
  deepColor: number;
  sunDir: THREE.Vector3;
  sunColor: number;
  flowSpeed: number;
  waveScale: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uShallow: { value: new THREE.Color(opts.shallowColor) },
      uDeep: { value: new THREE.Color(opts.deepColor) },
      uSunDir: { value: opts.sunDir.clone().normalize() },
      uSunCol: { value: new THREE.Color(opts.sunColor) },
      uFlow: { value: opts.flowSpeed },
      uScale: { value: opts.waveScale },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uScale;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        wp.y += sin(wp.x * uScale * 1.3 + uTime * 1.7) * 0.025
              + cos(wp.z * uScale * 1.1 - uTime * 1.3) * 0.025;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uShallow;
      uniform vec3 uDeep;
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      uniform float uFlow;
      uniform float uScale;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      float wave(vec2 p) {
        return sin(p.x * 1.8 + uTime * uFlow) * cos(p.y * 1.6 - uTime * uFlow * 0.8)
             + 0.5 * sin(p.x * 3.7 - p.y * 2.9 + uTime * uFlow * 1.4)
             + 0.25 * cos(p.x * 7.1 + p.y * 6.3 - uTime * uFlow * 2.1);
      }

      void main() {
        vec2 p = vWorldPos.xz * uScale;
        float e = 0.08;
        float w0 = wave(p);
        float wx = wave(p + vec2(e, 0.0)) - w0;
        float wz = wave(p + vec2(0.0, e)) - w0;
        vec3 N = normalize(vec3(-wx * 1.9, 1.0, -wz * 1.9));
        vec3 V = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.2);
        vec3 baseCol = mix(uShallow, uDeep, clamp(fresnel * 0.85 + 0.2, 0.0, 1.0));
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(0.0, dot(N, H)), 140.0) * 2.4 + pow(max(0.0, dot(N, H)), 24.0) * 0.25;
        vec3 skyRefl = mix(uShallow * 1.4, uSunCol, 0.35);
        vec3 col = mix(baseCol, skyRefl, fresnel * 0.55) + uSunCol * spec;
        gl_FragColor = vec4(col, 0.90);
      }
    `,
  });
}

/* ============================================================================
 * NATURAL SCENE 1: REDWOOD FOREST CLEARING & MOUNTAIN STREAM
 * ========================================================================== */
export function buildRedwoodForestScene(): NaturalBuiltScene {
  const scene = new THREE.Scene();
  const sunDir = new THREE.Vector3(0.45, 0.36, -0.82).normalize();
  scene.background = new THREE.Color(0x9fb5ad);
  scene.fog = new THREE.FogExp2(0xa6b7aa, 0.017);

  const obstacles: ObstacleBox[] = [];
  scene.add(
    createAtmosphericSky({
      zenith: 0x3b6c94,
      horizon: 0xd9cdb3,
      ground: 0x3b452f,
      sunDir,
      sunColor: 0xffd796,
      sunIntensity: 1.5,
    })
  );

  // Warm golden-hour forest lighting
  const hemi = new THREE.HemisphereLight(0xcce2f0, 0x3b4529, 1.05);
  scene.add(hemi);
  const sunLight = new THREE.DirectionalLight(0xffe1b0, 2.2);
  sunLight.position.copy(sunDir).multiplyScalar(32);
  scene.add(sunLight);
  const coolBounce = new THREE.DirectionalLight(0x88b5d4, 0.55);
  coolBounce.position.set(-14, 10, 12);
  scene.add(coolBounce);

  // Height function: gentle meadow banks dipping into a shallow diagonal mountain creek
  const creekCenterX = (z: number) => Math.sin(z * 0.14) * 2.4 + 0.6;
  const terrainHeight = (x: number, z: number): number => {
    const dc = Math.abs(x - creekCenterX(z));
    const creekDip = dc < 2.2 ? -0.52 * Math.cos((dc / 2.2) * Math.PI * 0.5) : 0;
    const hill =
      Math.sin(x * 0.12 + 0.5) * 0.45 +
      Math.cos(z * 0.09) * 0.35 +
      Math.max(0, Math.abs(x) - 6.5) * 0.24;
    // Keep observer walking zone smooth and grounded
    const pathSmooth = Math.hypot(x, z - 4.0) < 3.6 ? 0.2 : 1.0;
    return (creekDip + hill * 0.55) * pathSmooth;
  };

  // Sculpted natural forest floor terrain
  const floorTex = createForestFloorTexture();
  const terrainGeom = new THREE.PlaneGeometry(76, 86, 68, 68);
  terrainGeom.rotateX(-Math.PI / 2);
  const posAttr = terrainGeom.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i) - 10;
    posAttr.setZ(i, z);
    posAttr.setY(i, terrainHeight(x, z));
  }
  terrainGeom.computeVertexNormals();
  const terrain = new THREE.Mesh(
    terrainGeom,
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.88, metalness: 0.02 })
  );
  terrain.userData.label = 'Mossy Forest Floor';
  scene.add(terrain);

  // Flowing mountain stream ribbon nestled inside the valley bed
  const streamWaterMat = createNaturalWaterMaterial({
    shallowColor: 0x2c6b63,
    deepColor: 0x183c47,
    sunDir,
    sunColor: 0xffe4b0,
    flowSpeed: 2.6,
    waveScale: 1.45,
  });
  const streamGeom = new THREE.PlaneGeometry(4.6, 56, 16, 48);
  streamGeom.rotateX(-Math.PI / 2);
  const sPos = streamGeom.attributes.position;
  for (let i = 0; i < sPos.count; i++) {
    const lx = sPos.getX(i);
    const z = sPos.getZ(i) - 10;
    sPos.setX(i, lx + creekCenterX(z));
    sPos.setZ(i, z);
    sPos.setY(i, -0.18);
  }
  streamGeom.computeVertexNormals();
  const stream = new THREE.Mesh(streamGeom, streamWaterMat);
  stream.userData.label = 'Alder Creek Mountain Stream';
  scene.add(stream);

  // Procedural bark, foliage, fern & rock materials
  const bark = createRedwoodBarkTextures();
  const barkMat = new THREE.MeshStandardMaterial({
    map: bark.map,
    bumpMap: bark.bumpMap,
    bumpScale: 0.09,
    roughness: 0.9,
  });
  const boughTex = createConiferBoughTexture();
  const boughMat = new THREE.MeshStandardMaterial({
    map: boughTex,
    alphaTest: 0.34,
    side: THREE.DoubleSide,
    roughness: 0.72,
  });
  const fernTex = createFernFrondTexture();
  const fernMat = new THREE.MeshStandardMaterial({
    map: fernTex,
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: 0.6,
  });
  const granite = createGraniteRockTexture();
  const rockMat = new THREE.MeshStandardMaterial({
    map: granite.map,
    bumpMap: granite.bumpMap,
    bumpScale: 0.07,
    roughness: 0.85,
  });
  const cedarWoodMat = new THREE.MeshStandardMaterial({
    map: createWoodGrainTexture('weathered'),
    roughness: 0.82,
  });

  // Helper: build an organic old-growth Redwood tree with grounded mossy root flares & layered conifer boughs
  const swayingBoughs: THREE.Object3D[] = [];
  const addRedwood = (x: number, z: number, height: number, radius: number, seed: number) => {
    const groundY = terrainHeight(x, z);
    const g = new THREE.Group();
    g.position.set(x, groundY, z);

    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.34, radius * 1.28, height + 1.8, 16),
      barkMat
    );
    trunk.position.y = height * 0.5 - 0.9;
    g.add(trunk);

    // Flared root buttresses embedded cleanly below terrain
    for (let r = 0; r < 5; r++) {
      const a = (r / 5) * Math.PI * 2 + seed;
      const root = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.16, radius * 0.56, radius * 2.4, 8),
        barkMat
      );
      root.position.set(Math.cos(a) * radius * 0.72, radius * 0.15, Math.sin(a) * radius * 0.72);
      root.rotation.z = -Math.cos(a) * 0.52;
      root.rotation.x = Math.sin(a) * 0.52;
      g.add(root);
    }

    // Layered tiers of drooping conifer bough planes
    const tiers = 7;
    for (let t = 0; t < tiers; t++) {
      const frac = t / (tiers - 1);
      const tierY = height * (0.28 + frac * 0.68);
      const boughSpan = (3.8 - frac * 2.4) * (radius / 0.65);
      const count = 6 - Math.floor(frac * 2);
      for (let b = 0; b < count; b++) {
        const ang = (b / count) * Math.PI * 2 + t * 0.85 + seed;
        const bough = new THREE.Mesh(
          new THREE.PlaneGeometry(boughSpan * 0.72, boughSpan),
          boughMat
        );
        bough.position.set(
          Math.cos(ang) * (radius * 0.5 + boughSpan * 0.42),
          tierY,
          Math.sin(ang) * (radius * 0.5 + boughSpan * 0.42)
        );
        bough.rotation.order = 'YXZ';
        bough.rotation.y = -ang + Math.PI * 0.5;
        bough.rotation.x = Math.PI * 0.42 + (t % 2) * 0.14;
        g.add(bough);
        if (t < 3 && b === 0) swayingBoughs.push(bough);
      }
    }

    tagLabel(g, `Coast Redwood (${Math.hypot(x, z - 4.5).toFixed(1)}m)`);
    scene.add(g);
    if (Math.hypot(x, z - 4.5) < 22) {
      obstacles.push({
        minX: x - radius * 1.1,
        maxX: x + radius * 1.1,
        minZ: z - radius * 1.1,
        maxZ: z + radius * 1.1,
      });
    }
  };

  // Curated redwood grove framing sunlit golden clearing & creek corridor
  const treeSpecs: Array<[number, number, number, number]> = [
    [-4.8, 1.2, 20, 0.78],
    [5.6, 0.4, 22, 0.85],
    [-6.6, -4.8, 24, 0.92],
    [6.4, -5.6, 21, 0.76],
    [-4.6, -11.4, 25, 0.95],
    [5.8, -12.6, 23, 0.88],
    [-8.5, -15.5, 24, 0.9],
    [8.2, -16.2, 24, 0.88],
    [-2.6, -18.5, 26, 0.96],
    [3.8, -21.0, 25, 0.92],
    [-10.2, 2.8, 20, 0.8],
    [10.4, -1.8, 21, 0.82],
    [-9.8, -9.8, 22, 0.86],
    [10.2, -9.2, 22, 0.84],
    [0.8, -26.5, 28, 1.05],
    [-6.4, -26.0, 26, 0.95],
    [7.5, -25.0, 26, 0.95],
  ];
  treeSpecs.forEach(([tx, tz, th, tr], idx) => addRedwood(tx, tz, th, tr, idx * 1.7));

  // Lush serrated Western Sword Fern rosettes along creek banks & foreground
  const addFernRosette = (x: number, z: number, scale: number) => {
    const g = new THREE.Group();
    g.position.set(x, terrainHeight(x, z) - 0.04, z);
    const fronds = 9;
    for (let i = 0; i < fronds; i++) {
      const a = (i / fronds) * Math.PI * 2 + x * 0.4;
      const f = new THREE.Mesh(
        new THREE.PlaneGeometry(0.42 * scale, 1.15 * scale, 1, 4),
        fernMat
      );
      const fp = f.geometry.attributes.position;
      for (let v = 0; v < fp.count; v++) {
        const py = fp.getY(v);
        const norm = (py + 0.575 * scale) / (1.15 * scale);
        fp.setZ(v, Math.sin(norm * Math.PI) * 0.24 * scale);
      }
      f.geometry.computeVertexNormals();
      f.position.set(Math.cos(a) * 0.24 * scale, 0.36 * scale, Math.sin(a) * 0.24 * scale);
      f.rotation.order = 'YXZ';
      f.rotation.y = -a + Math.PI * 0.5;
      f.rotation.x = 0.72 + (i % 3) * 0.14;
      g.add(f);
    }
    tagLabel(g, 'Western Sword Fern');
    scene.add(g);
  };

  const fernCoords: Array<[number, number, number]> = [
    [-2.4, 2.8, 1.05],
    [2.6, 2.5, 1.1],
    [-3.1, -0.4, 1.15],
    [3.2, -1.2, 1.05],
    [-1.9, -4.4, 1.2],
    [3.7, -4.6, 1.15],
    [-3.6, -7.8, 1.25],
    [2.9, -8.5, 1.1],
    [-2.7, -12.2, 1.3],
    [4.1, -13.0, 1.25],
  ];
  fernCoords.forEach(([fx, fz, fs]) => addFernRosette(fx, fz, fs));

  // Mossy river boulders & pebbles lining the stream
  const boulderSpecs: Array<[number, number, number]> = [
    [-1.1, 1.5, 0.58],
    [2.1, 0.6, 0.74],
    [-1.4, -2.5, 0.68],
    [2.4, -3.2, 0.85],
    [0.3, -5.8, 0.48],
    [-2.2, -9.2, 0.92],
    [3.4, -10.4, 1.05],
    [-0.9, -14.2, 0.78],
  ];
  for (const [rx, rz, rad] of boulderSpecs) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rad, 2), rockMat);
    rock.scale.set(1.25, 0.72, 1.05);
    rock.position.set(rx, terrainHeight(rx, rz) + rad * 0.25, rz);
    rock.rotation.set(rx * 0.4, rz * 0.6, 0.2);
    rock.userData.label = `Mossy River Granite (${Math.hypot(rx, rz - 4.5).toFixed(1)}m)`;
    scene.add(rock);
  }

  // Organic alpha-cutout meadow wildflowers & swaying grass tufts (Scarlet Paintbrush, Wild Lupine, Arnica)
  const scarletMat = new THREE.MeshStandardMaterial({
    map: createWildflowerClusterTexture('scarlet'),
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: 0.62,
  });
  const lupineMat = new THREE.MeshStandardMaterial({
    map: createWildflowerClusterTexture('lupine'),
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: 0.62,
  });
  const arnicaMat = new THREE.MeshStandardMaterial({
    map: createWildflowerClusterTexture('arnica'),
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: 0.62,
  });

  const addWildflowerPatch = (x: number, z: number, mat: THREE.Material, label: string, scale = 0.85) => {
    const g = new THREE.Group();
    g.position.set(x, terrainHeight(x, z) - 0.03, z);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI + x * 0.3;
      const card = new THREE.Mesh(new THREE.PlaneGeometry(0.75 * scale, 0.72 * scale), mat);
      card.position.set(Math.cos(a) * 0.14 * scale, 0.34 * scale, Math.sin(a) * 0.14 * scale);
      card.rotation.y = a;
      g.add(card);
    }
    tagLabel(g, label);
    scene.add(g);
  };
  addWildflowerPatch(-1.55, 2.35, scarletMat, 'Scarlet Indian Paintbrush (2.6m)', 0.9);
  addWildflowerPatch(1.85, 1.9, lupineMat, 'Wild Blue Lupine (3.2m)', 0.95);
  addWildflowerPatch(2.55, -1.8, arnicaMat, 'Mountain Arnica Blooms (6.8m)', 1.0);
  addWildflowerPatch(-2.5, -5.6, scarletMat, 'Scarlet Paintbrush Cluster (10.4m)', 1.05);
  addWildflowerPatch(3.3, 0.9, lupineMat, 'Lupine Bank Cluster (4.8m)', 0.9);

  // Fallen mossy nurse log across left bank
  const nurseLog = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 5.2, 12), barkMat);
  nurseLog.rotation.z = Math.PI * 0.48;
  nurseLog.rotation.y = 0.35;
  nurseLog.position.set(-3.4, terrainHeight(-3.4, -6.2) + 0.3, -6.2);
  nurseLog.userData.label = 'Fallen Mossy Nurse Log (11.2m)';
  scene.add(nurseLog);

  // ---- FOREGROUND LANDMARK (~2.4m): Cedar National Park Trailhead Topographic Sign ----
  const signGroup = new THREE.Group();
  const signX = -1.32;
  const signZ = 2.15;
  signGroup.position.set(signX, terrainHeight(signX, signZ) - 0.08, signZ);
  signGroup.rotation.y = 0.32;

  for (const px of [-0.74, 0.74]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.25, 10), cedarWoodMat);
    post.position.set(px, 1.08, 0);
    signGroup.add(post);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.09, 0.56), cedarWoodMat);
  roof.position.set(0, 2.22, 0);
  roof.rotation.x = 0.14;
  signGroup.add(roof);

  const mapTex = createTrailheadSignTexture();
  const signPanel = new THREE.Mesh(
    new THREE.BoxGeometry(1.36, 0.85, 0.06),
    new THREE.MeshStandardMaterial({ map: mapTex, roughness: 0.48 })
  );
  signPanel.position.set(0, 1.58, 0.01);
  signGroup.add(signPanel);
  tagLabel(signGroup, 'Alder Creek Trailhead Map (2.4m)');
  scene.add(signGroup);
  obstacles.push({ minX: signX - 0.85, maxX: signX + 0.85, minZ: signZ - 0.4, maxZ: signZ + 0.4 });

  // ---- MIDGROUND LANDMARK (~7.2m): Rustic Timber Footbridge spanning Alder Creek ----
  const bridgeGroup = new THREE.Group();
  const bridgeZ = -2.8;
  bridgeGroup.position.set(creekCenterX(bridgeZ), 0.12, bridgeZ);
  bridgeGroup.rotation.y = -0.14;

  for (let p = -6; p <= 6; p++) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, 1.75), cedarWoodMat);
    const archY = Math.cos((p / 6) * Math.PI * 0.5) * 0.24;
    plank.position.set(p * 0.35, archY, 0);
    bridgeGroup.add(plank);
  }
  for (const side of [-0.82, 0.82]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.09, 0.09), cedarWoodMat);
    rail.position.set(0, 1.05, side);
    bridgeGroup.add(rail);
    for (const px of [-2.1, -0.7, 0.7, 2.1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 1.15, 8), cedarWoodMat);
      post.position.set(px, 0.55, side);
      bridgeGroup.add(post);
    }
  }
  tagLabel(bridgeGroup, 'Timber Creek Footbridge (7.2m)');
  scene.add(bridgeGroup);

  // Sculpted continuous Pacific Northwest mountain ridgelines (natural rolling silhouettes)
  const buildRidgeBand = (zPos: number, baseH: number, amp: number, colorHex: number, seed: number, label: string) => {
    const geom = new THREE.PlaneGeometry(110, 26, 48, 8);
    const attr = geom.attributes.position;
    for (let i = 0; i < attr.count; i++) {
      const vx = attr.getX(i);
      const vy = attr.getY(i);
      if (vy > 0) {
        const ridgeProfile =
          Math.sin(vx * 0.08 + seed) * amp * 0.6 +
          Math.cos(vx * 0.19 - seed * 1.4) * amp * 0.32 +
          Math.sin(vx * 0.41 + seed * 0.7) * amp * 0.14;
        attr.setY(i, vy + baseH + ridgeProfile);
      }
      attr.setZ(i, Math.sin(vx * 0.05 + seed) * 4.0);
    }
    geom.computeVertexNormals();
    const mesh = new THREE.Mesh(
      geom,
      new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.96, side: THREE.DoubleSide })
    );
    mesh.position.set(0, -4, zPos);
    mesh.userData.label = label;
    scene.add(mesh);
  };
  buildRidgeBand(-36, 4.5, 5.2, 0x3b5347, 0.7, 'Distant Cascade Pine Ridge (40m)');
  buildRidgeBand(-52, 8.0, 7.5, 0x5d7670, 2.4, 'Misty Coastal Mountain Range (56m)');

  // Slanted translucent golden sunbeam shafts filtering through canopy
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe4ad,
    transparent: true,
    opacity: 0.055,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  for (const [bx, bz] of [
    [-0.8, -1.2],
    [1.6, -6.5],
    [-1.4, -12.0],
  ]) {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 1.9, 16, 12, 1, true), beamMat);
    shaft.position.set(bx, 6.5, bz);
    shaft.rotation.z = -0.34;
    shaft.rotation.x = 0.22;
    shaft.userData.nonInteractive = true;
    scene.add(shaft);
  }

  // Drifting golden forest pollen motes (soft circular radial sprite!)
  const pCount = 190;
  const pArr = new Float32Array(pCount * 3);
  for (let i = 0; i < pCount; i++) {
    pArr[i * 3] = (Math.random() - 0.5) * 18;
    pArr[i * 3 + 1] = 0.5 + Math.random() * 6.5;
    pArr[i * 3 + 2] = 6 - Math.random() * 24;
  }
  const pGeom = new THREE.BufferGeometry();
  pGeom.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
  const pollen = new THREE.Points(
    pGeom,
    new THREE.PointsMaterial({
      map: createSoftParticleTexture('glow'),
      color: 0xffebb8,
      size: 0.11,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    })
  );
  pollen.userData.nonInteractive = true;
  scene.add(pollen);

  return {
    scene,
    metadata: NATURAL_SCENE_CATALOG.forest,
    obstacles,
    update: (elapsed) => {
      streamWaterMat.uniforms.uTime.value = elapsed;
      pollen.position.y = Math.sin(elapsed * 0.45) * 0.16;
      pollen.position.x = Math.cos(elapsed * 0.28) * 0.22;
      swayingBoughs.forEach((b, i) => {
        b.rotation.z = Math.sin(elapsed * 0.75 + i * 1.4) * 0.03;
      });
    },
    dispose: () => disposeScene(scene),
  };
}

/* ============================================================================
 * NATURAL SCENE 2: SUNLIT KYOTO CEDAR STUDY & ZEN GARDEN VERANDA
 * ========================================================================== */
export function buildZenStudyScene(): NaturalBuiltScene {
  const scene = new THREE.Scene();
  const sunDir = new THREE.Vector3(-0.55, 0.42, -0.72).normalize();
  scene.background = new THREE.Color(0xd2dde6);
  scene.fog = new THREE.FogExp2(0xd6ded9, 0.015);

  const obstacles: ObstacleBox[] = [];
  scene.add(
    createAtmosphericSky({
      zenith: 0x4b7cb0,
      horizon: 0xeae1cf,
      ground: 0x5c5b4c,
      sunDir,
      sunColor: 0xffe2b5,
      sunIntensity: 1.35,
    })
  );

  const hemi = new THREE.HemisphereLight(0xebf4ff, 0x6b5b43, 1.1);
  scene.add(hemi);
  const sunLight = new THREE.DirectionalLight(0xffe7c4, 2.0);
  sunLight.position.copy(sunDir).multiplyScalar(26);
  scene.add(sunLight);
  // Warm paper-shoji interior bounce light on the scholar's desk
  const deskFill = new THREE.PointLight(0xffdfb0, 4.2, 8, 1.5);
  deskFill.position.set(0.3, 2.2, 1.6);
  scene.add(deskFill);

  const hinokiMat = new THREE.MeshStandardMaterial({
    map: createWoodGrainTexture('hinoki'),
    roughness: 0.56,
  });
  const walnutMat = new THREE.MeshStandardMaterial({
    map: createWoodGrainTexture('walnut'),
    roughness: 0.42,
    metalness: 0.06,
  });
  const tatamiMat = new THREE.MeshStandardMaterial({
    map: createTatamiTexture(),
    roughness: 0.84,
  });
  const gravelTex = createRakedGravelTextures();
  const gravelMat = new THREE.MeshStandardMaterial({
    map: gravelTex.map,
    bumpMap: gravelTex.bumpMap,
    bumpScale: 0.06,
    roughness: 0.92,
  });
  const granite = createGraniteRockTexture();
  const stoneMat = new THREE.MeshStandardMaterial({
    map: granite.map,
    bumpMap: granite.bumpMap,
    bumpScale: 0.06,
    roughness: 0.85,
  });
  const washiMat = new THREE.MeshStandardMaterial({
    color: 0xf7f1e3,
    emissive: 0xfff0d4,
    emissiveIntensity: 0.25,
    roughness: 0.9,
  });

  // 1. Interior Tatami Study Floor (z = 4.6m -> 0.2m) & Cedar Engawa Veranda (z = 0.2m -> -1.5m)
  const tatamiFloor = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.36, 4.6), tatamiMat);
  tatamiFloor.position.set(0, 0.18, 2.5);
  tatamiFloor.userData.label = 'Woven Tatami Floor';
  scene.add(tatamiFloor);

  const engawa = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.34, 1.8), hinokiMat);
  engawa.position.set(0, 0.17, -0.65);
  engawa.userData.label = 'Hinoki Cedar Engawa Veranda';
  scene.add(engawa);

  // Pavilion posts, overhanging cedar eaves & glowing shoji sliding screens framing the view!
  for (const px of [-4.2, -2.5, 2.5, 4.2]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.3, 0.18), hinokiMat);
    post.position.set(px, 1.9, -1.42);
    post.userData.label = 'Hinoki Veranda Pillar';
    scene.add(post);
  }
  const topBeam = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.24, 0.28), hinokiMat);
  topBeam.position.set(0, 3.25, -1.42);
  scene.add(topBeam);
  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.18, 6.8), walnutMat);
  ceiling.position.set(0, 3.55, 1.5);
  scene.add(ceiling);

  // Flanking Shoji sliding screens (left & right with traditional kumiko cedar lattice!)
  for (const sx of [-3.35, 3.35]) {
    const shoji = new THREE.Group();
    shoji.position.set(sx, 1.75, -0.2);
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 2.7), washiMat);
    shoji.add(paper);
    for (let r = -3; r <= 3; r++) {
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.032, 0.045), hinokiMat);
      hBar.position.y = r * 0.38;
      shoji.add(hBar);
    }
    for (let c = -2; c <= 2; c++) {
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.032, 2.74, 0.045), hinokiMat);
      vBar.position.x = c * 0.38;
      shoji.add(vBar);
    }
    tagLabel(shoji, 'Backlit Washi Shoji Screen');
    scene.add(shoji);
  }

  // ---- FOREGROUND (~1.5m): Oiled Walnut Scholar's Desk, Illustrated Journal, Tea & Bonsai ----
  const deskGroup = new THREE.Group();
  deskGroup.position.set(0, 0.36, 1.05);
  const deskTop = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.065, 0.86), walnutMat);
  deskTop.position.y = 0.56;
  deskGroup.add(deskTop);
  for (const [lx, lz] of [
    [-0.86, -0.34],
    [0.86, -0.34],
    [-0.86, 0.34],
    [0.86, 0.34],
  ]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.56, 0.075), walnutMat);
    leg.position.set(lx, 0.28, lz);
    deskGroup.add(leg);
  }
  tagLabel(deskGroup, 'Oiled Walnut Scholar Desk (1.6m)');
  scene.add(deskGroup);
  obstacles.push({ minX: -1.1, maxX: 1.1, minZ: 0.55, maxZ: 1.55 });

  // Open Illustrated Botanical Field Journal tilted on walnut stand (~1.55m)
  const bookTex = createBotanicalBookTexture();
  const book = new THREE.Mesh(
    new THREE.BoxGeometry(0.58, 0.025, 0.38),
    new THREE.MeshStandardMaterial({ map: bookTex, roughness: 0.62 })
  );
  book.position.set(-0.34, 1.04, 1.05);
  book.rotation.x = 0.44;
  book.rotation.y = 0.14;
  book.userData.label = 'Botanical Journal: Acer palmatum (1.6m)';
  scene.add(book);

  // Hand-thrown celadon teacup + cast-iron tetsubin teapot
  const celadonMat = new THREE.MeshPhysicalMaterial({
    color: 0x8eb8a8,
    roughness: 0.16,
    clearcoat: 1.0,
  });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x1e1f22, roughness: 0.58, metalness: 0.65 });
  const teacup = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.038, 0.085, 20), celadonMat);
  teacup.position.set(0.18, 1.0, 1.16);
  teacup.userData.label = 'Celadon Matcha Teacup (1.5m)';
  scene.add(teacup);

  // Sculpted Japanese Cast-Iron Tetsubin Teapot (body + spout + lid knob + arched handle)
  const teapotGroup = new THREE.Group();
  teapotGroup.position.set(0.36, 0.955, 0.94);
  teapotGroup.rotation.y = -0.5;
  const potBody = new THREE.Mesh(new THREE.SphereGeometry(0.095, 22, 16), ironMat);
  potBody.scale.set(1.08, 0.74, 1.08);
  potBody.position.y = 0.07;
  const potLid = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.018, 16), ironMat);
  potLid.position.y = 0.14;
  const potKnob = new THREE.Mesh(new THREE.SphereGeometry(0.015, 10, 10), ironMat);
  potKnob.position.y = 0.158;
  const potSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.022, 0.1, 10), ironMat);
  potSpout.position.set(-0.11, 0.095, 0);
  potSpout.rotation.z = 0.72;
  const potHandle = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.0085, 8, 24, Math.PI), ironMat);
  potHandle.position.y = 0.11;
  teapotGroup.add(potBody, potLid, potKnob, potSpout, potHandle);
  tagLabel(teapotGroup, 'Cast-Iron Tetsubin Teapot (1.7m)');
  scene.add(teapotGroup);

  // Sculpted Miniature Pine Bonsai on right corner of desk (~1.7m)
  const bonsaiGroup = new THREE.Group();
  bonsaiGroup.position.set(0.74, 0.955, 0.92);
  const pot = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.09, 0.24),
    new THREE.MeshStandardMaterial({ color: 0x3b4d5c, roughness: 0.35 })
  );
  pot.position.y = 0.045;
  bonsaiGroup.add(pot);
  const bTrunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.042, 0.28, 10),
    new THREE.MeshStandardMaterial({ color: 0x4f3928, roughness: 0.85 })
  );
  bTrunk.position.set(-0.02, 0.2, 0);
  bTrunk.rotation.z = -0.28;
  bonsaiGroup.add(bTrunk);
  const greenLeafTex = createMapleFoliageTexture('green');
  const bonsaiLeafMat = new THREE.MeshStandardMaterial({
    map: greenLeafTex,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.65,
  });
  for (const [cx, cy, cz, cs] of [
    [0.06, 0.34, 0.02, 0.28],
    [-0.08, 0.29, -0.04, 0.22],
    [0.12, 0.27, -0.05, 0.22],
  ]) {
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(cs, cs), bonsaiLeafMat);
    pad.position.set(cx, cy, cz);
    pad.rotation.x = -0.8;
    bonsaiGroup.add(pad);
    const pad2 = pad.clone();
    pad2.rotation.y = Math.PI * 0.5;
    bonsaiGroup.add(pad2);
  }
  tagLabel(bonsaiGroup, 'Miniature Cedar Bonsai (1.8m)');
  scene.add(bonsaiGroup);

  // ---- MIDGROUND & GARDEN (~3.5m to 18m): Karesansui Raked Gravel, Moss Islands & Tōrō Lantern ----
  const gardenBed = new THREE.Mesh(new THREE.PlaneGeometry(34, 24), gravelMat);
  gardenBed.rotation.x = -Math.PI / 2;
  gardenBed.position.set(0, 0, -11.5);
  gardenBed.userData.label = 'Raked Karesansui Gravel Garden';
  scene.add(gardenBed);

  // Stepping stones leading out from engawa veranda
  for (let i = 0; i < 6; i++) {
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.08, 12), stoneMat);
    st.position.set(Math.sin(i * 0.8) * 0.45, 0.04, -2.2 - i * 1.15);
    st.userData.label = 'Granite Garden Stepping Stone';
    scene.add(st);
  }

  // Sculpted Zen Moss Islands & Standing Granite Rocks
  const mossMat = new THREE.MeshStandardMaterial({ color: 0x456b2e, roughness: 0.92 });
  for (const [mx, mz, mr, rh] of [
    [-2.8, -5.2, 1.55, 0.95],
    [3.1, -6.8, 1.85, 1.15],
    [-1.4, -10.8, 2.2, 1.35],
  ]) {
    const island = new THREE.Mesh(new THREE.SphereGeometry(mr, 20, 12), mossMat);
    island.scale.set(1.2, 0.2, 0.95);
    island.position.set(mx, 0.02, mz);
    island.userData.label = 'Velvet Moss Zen Island';
    scene.add(island);

    const zenRock = new THREE.Mesh(new THREE.DodecahedronGeometry(rh * 0.55, 1), stoneMat);
    zenRock.scale.set(0.85, 1.45, 0.78);
    zenRock.position.set(mx, rh * 0.45, mz);
    zenRock.rotation.y = mx;
    zenRock.userData.label = `Karesansui Standing Stone (${Math.hypot(mx, mz - 2.65).toFixed(1)}m)`;
    scene.add(zenRock);
  }

  // Traditional Granite Tōrō Stone Lantern (~7.6m ahead-right) with warm candle glow
  const toroGroup = new THREE.Group();
  toroGroup.position.set(1.65, 0, -5.0);
  const tBase = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 0.25, 6), stoneMat);
  tBase.position.y = 0.125;
  const tPost = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.95, 8), stoneMat);
  tPost.position.y = 0.72;
  const tFirebox = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.22, 0.34, 6),
    new THREE.MeshStandardMaterial({
      color: 0xffd28a,
      emissive: 0xf59d31,
      emissiveIntensity: 1.9,
    })
  );
  tFirebox.position.y = 1.36;
  const tRoof = new THREE.Mesh(new THREE.ConeGeometry(0.58, 0.36, 6), stoneMat);
  tRoof.position.y = 1.72;
  toroGroup.add(tBase, tPost, tFirebox, tRoof);
  tagLabel(toroGroup, 'Granite Tōrō Stone Lantern (7.8m)');
  scene.add(toroGroup);

  // ---- AUTUMN JAPANESE CRIMSON MAPLES (Acer palmatum) — Vibrant L-M Focal Showcase ----
  const crimsonTex = createMapleFoliageTexture('crimson');
  const crimsonMat = new THREE.MeshStandardMaterial({
    map: crimsonTex,
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: 0.58,
  });

  const addJapaneseMaple = (x: number, z: number, scale: number, seed: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11 * scale, 0.22 * scale, 2.4 * scale, 10),
      walnutMat
    );
    trunk.position.y = 1.15 * scale;
    trunk.rotation.z = Math.sin(seed) * 0.18;
    g.add(trunk);

    // Sculpted spreading limbs & lush overlapping crimson maple foliage clouds
    const limbs = 5;
    for (let i = 0; i < limbs; i++) {
      const a = (i / limbs) * Math.PI * 2 + seed;
      const limb = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04 * scale, 0.09 * scale, 2.2 * scale, 7),
        walnutMat
      );
      limb.position.set(
        Math.cos(a) * 0.65 * scale,
        2.35 * scale + (i % 2) * 0.35 * scale,
        Math.sin(a) * 0.65 * scale
      );
      limb.rotation.z = -Math.cos(a) * 0.65;
      limb.rotation.x = Math.sin(a) * 0.65;
      g.add(limb);

      // Multi-angle crossed leaf sprays at limb tip
      const cx = Math.cos(a) * 1.45 * scale;
      const cy = 2.9 * scale + (i % 3) * 0.45 * scale;
      const cz = Math.sin(a) * 1.45 * scale;
      for (let k = 0; k < 3; k++) {
        const spray = new THREE.Mesh(
          new THREE.PlaneGeometry(2.1 * scale, 1.85 * scale),
          crimsonMat
        );
        spray.position.set(cx + (k - 1) * 0.25 * scale, cy + k * 0.18 * scale, cz);
        spray.rotation.set(0.35 - k * 0.25, a + k * 1.05, 0.15);
        g.add(spray);
      }
    }
    tagLabel(g, `Autumn Japanese Maple (${Math.hypot(x, z - 2.65).toFixed(1)}m)`);
    scene.add(g);
  };

  addJapaneseMaple(-2.6, -7.8, 1.25, 0.4);
  addJapaneseMaple(3.4, -10.2, 1.45, 2.1);
  addJapaneseMaple(-0.4, -13.6, 1.55, 3.8);

  // Tall green Kyoto bamboo grove along tiled earthen garden wall (~15-19m) + misty cedar hills behind
  const bambooMat = new THREE.MeshStandardMaterial({ color: 0x4b7d34, roughness: 0.42 });
  const gardenWall = new THREE.Mesh(
    new THREE.BoxGeometry(30, 2.5, 0.36),
    new THREE.MeshStandardMaterial({ color: 0xd8cfc0, roughness: 0.88 })
  );
  gardenWall.position.set(0, 1.25, -16.8);
  gardenWall.userData.label = 'Kyoto Earthen Garden Wall (19.4m)';
  scene.add(gardenWall);

  // Dark clay kawara roof coping atop Kyoto wall
  const kawaraRoof = new THREE.Mesh(
    new THREE.BoxGeometry(30.4, 0.2, 0.68),
    new THREE.MeshStandardMaterial({ color: 0x2f343a, roughness: 0.68 })
  );
  kawaraRoof.position.set(0, 2.58, -16.8);
  kawaraRoof.userData.label = 'Kawara Tiled Garden Wall Coping';
  scene.add(kawaraRoof);

  // Soft misty Higashiyama temple hills rising behind the Kyoto garden
  const kyotoHillGeom = new THREE.PlaneGeometry(80, 22, 36, 6);
  const khPos = kyotoHillGeom.attributes.position;
  for (let i = 0; i < khPos.count; i++) {
    const vx = khPos.getX(i);
    const vy = khPos.getY(i);
    if (vy > 0) {
      khPos.setY(i, vy + 3.5 + Math.sin(vx * 0.09) * 3.2 + Math.cos(vx * 0.17) * 1.6);
    }
  }
  kyotoHillGeom.computeVertexNormals();
  const kyotoHills = new THREE.Mesh(
    kyotoHillGeom,
    new THREE.MeshStandardMaterial({ color: 0x62786a, roughness: 0.95, side: THREE.DoubleSide })
  );
  kyotoHills.position.set(0, 2.0, -34);
  kyotoHills.userData.label = 'Misty Kyoto Cedar Hills (36m)';
  scene.add(kyotoHills);

  for (let b = -11; b <= 11; b += 1.05) {
    const stalk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.068, 9.5 + (Math.abs(b) % 3), 8),
      bambooMat
    );
    stalk.position.set(b + Math.sin(b) * 0.25, 4.6, -15.6 - (Math.abs(b) % 2) * 0.7);
    stalk.rotation.z = Math.sin(b * 2.1) * 0.04;
    stalk.userData.label = 'Kyoto Bamboo Grove (18.2m)';
    scene.add(stalk);
  }

  // Animated lazily drifting crimson autumn maple petals (soft petal alpha sprite!)
  const leafCount = 72;
  const leafPos = new Float32Array(leafCount * 3);
  for (let i = 0; i < leafCount; i++) {
    leafPos[i * 3] = (Math.random() - 0.5) * 12;
    leafPos[i * 3 + 1] = 0.6 + Math.random() * 5.2;
    leafPos[i * 3 + 2] = -2.0 - Math.random() * 12;
  }
  const leafGeom = new THREE.BufferGeometry();
  leafGeom.setAttribute('position', new THREE.BufferAttribute(leafPos, 3));
  const fallingLeaves = new THREE.Points(
    leafGeom,
    new THREE.PointsMaterial({
      map: createSoftParticleTexture('petal'),
      color: 0xe2422e,
      size: 0.18,
      transparent: true,
      alphaTest: 0.2,
      depthWrite: false,
    })
  );
  fallingLeaves.userData.nonInteractive = true;
  scene.add(fallingLeaves);

  return {
    scene,
    metadata: NATURAL_SCENE_CATALOG.zenstudio,
    obstacles,
    update: (elapsed, dt) => {
      const lp = leafGeom.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < leafCount; i++) {
        let y = lp.getY(i) - dt * 0.32;
        if (y < 0.08) y = 5.4;
        lp.setY(i, y);
        lp.setX(i, lp.getX(i) + Math.sin(elapsed * 0.8 + i) * dt * 0.14);
      }
      lp.needsUpdate = true;
    },
    dispose: () => disposeScene(scene),
  };
}

/* ============================================================================
 * NATURAL SCENE 3: MEDITERRANEAN CLIFFSIDE HARBOR & COASTAL MARKET
 * ========================================================================== */
export function buildMediterraneanHarborScene(): NaturalBuiltScene {
  const scene = new THREE.Scene();
  const sunDir = new THREE.Vector3(0.62, 0.44, -0.65).normalize();
  scene.background = new THREE.Color(0x9acae8);
  scene.fog = new THREE.FogExp2(0xbfd8e6, 0.0095);

  const obstacles: ObstacleBox[] = [];
  scene.add(
    createAtmosphericSky({
      zenith: 0x2266b5,
      horizon: 0xdcebf2,
      ground: 0x2c6e8f,
      sunDir,
      sunColor: 0xfff0c9,
      sunIntensity: 1.5,
    })
  );

  const hemi = new THREE.HemisphereLight(0xdff2ff, 0x8f7a5e, 1.15);
  scene.add(hemi);
  const sunLight = new THREE.DirectionalLight(0xfff0d4, 2.35);
  sunLight.position.copy(sunDir).multiplyScalar(38);
  scene.add(sunLight);

  // Shimmering Turquoise Mediterranean Sea
  const seaMat = createNaturalWaterMaterial({
    shallowColor: 0x158da1,
    deepColor: 0x0b4b78,
    sunDir,
    sunColor: 0xfff2cc,
    flowSpeed: 1.55,
    waveScale: 0.42,
  });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(140, 140, 48, 48), seaMat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(16, -1.25, -24);
  sea.userData.label = 'Mediterranean Turquoise Bay';
  scene.add(sea);

  // Sun-warmed limestone promenade deck (x = -5.5 -> +3.8, z = 10 -> -18)
  const pavingTex = createMediterraneanStoneTexture('paving');
  const stuccoTex = createMediterraneanStoneTexture('stucco');
  const pavingMat = new THREE.MeshStandardMaterial({ map: pavingTex, roughness: 0.72 });
  const limestoneMat = new THREE.MeshStandardMaterial({ color: 0xdac8ad, roughness: 0.78 });
  const woodMat = new THREE.MeshStandardMaterial({
    map: createWoodGrainTexture('weathered'),
    roughness: 0.74,
  });
  const shutterBlueMat = new THREE.MeshStandardMaterial({ color: 0x2a6696, roughness: 0.62 });
  const terracottaMat = new THREE.MeshStandardMaterial({ color: 0xb85232, roughness: 0.76 });

  const promenade = new THREE.Mesh(new THREE.BoxGeometry(9.6, 2.2, 30), pavingMat);
  promenade.position.set(-0.9, -1.1, -5.0);
  promenade.userData.label = 'Limestone Harbor Promenade';
  scene.add(promenade);

  // Coastal stone seawall parapet & classic balustrades with blooming geranium terracotta planters
  const geraniumMat = new THREE.MeshStandardMaterial({
    map: createWildflowerClusterTexture('geranium'),
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: 0.58,
  });
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.92, 30), limestoneMat);
  parapet.position.set(3.68, 0.46, -5.0);
  parapet.userData.label = 'Coastal Travertine Seawall';
  scene.add(parapet);
  for (let z = 7; z >= -17; z -= 3.8) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.58, 1.15, 0.58), limestoneMat);
    pillar.position.set(3.68, 0.58, z);
    scene.add(pillar);
    // Terracotta flower pot bursting with vivid crimson coastal geraniums!
    const potGroup = new THREE.Group();
    potGroup.position.set(3.68, 1.15, z);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.14, 0.3, 12), terracottaMat);
    pot.position.y = 0.15;
    potGroup.add(pot);
    for (let k = 0; k < 2; k++) {
      const bloom = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.56), geraniumMat);
      bloom.position.y = 0.52;
      bloom.rotation.y = k * Math.PI * 0.5 + 0.35;
      potGroup.add(bloom);
    }
    tagLabel(potGroup, 'Terracotta Geranium Planter');
    scene.add(potGroup);
  }

  // ---- FOREGROUND (~2.9m): Trattoria del Faro Chalkboard (legs cleanly behind frame!) ----
  const chalkTex = createHarborChalkboardTexture();
  const easelGroup = new THREE.Group();
  easelGroup.position.set(-2.9, 0, 2.55);
  easelGroup.rotation.y = 0.42;
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(0.84, 1.12, 0.05),
    new THREE.MeshStandardMaterial({ map: chalkTex, roughness: 0.45 })
  );
  board.position.set(0, 1.24, 0.04);
  board.rotation.x = -0.08;
  easelGroup.add(board);
  for (const lx of [-0.36, 0.36]) {
    const frontLeg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1.56, 0.055), woodMat);
    frontLeg.position.set(lx, 0.78, -0.04);
    frontLeg.rotation.x = -0.08;
    easelGroup.add(frontLeg);
    const rearLeg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.48, 0.05), woodMat);
    rearLeg.position.set(lx, 0.72, -0.32);
    rearLeg.rotation.x = 0.24;
    easelGroup.add(rearLeg);
  }
  tagLabel(easelGroup, 'Trattoria Chalkboard & Ferry Schedule (2.9m)');
  scene.add(easelGroup);
  obstacles.push({ minX: -3.4, maxX: -2.4, minZ: 2.1, maxZ: 3.0 });

  // Sunlit Mediterranean Citrus & Produce Market Stall clearly positioned along left promenade (~4.8m)
  const crateGroup = new THREE.Group();
  crateGroup.position.set(-2.05, 0, -0.45);
  crateGroup.rotation.y = 0.34;
  const stand = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.74, 2.6), woodMat);
  stand.position.y = 0.37;
  crateGroup.add(stand);

  const fruitDefs: Array<{ zOff: number; color: number; label: string }> = [
    { zOff: 0.78, color: 0xe6431c, label: 'Blood Oranges Crate (4.9m)' },
    { zOff: 0.0, color: 0xf7d21e, label: 'Amalfi Lemons Crate (5.5m)' },
    { zOff: -0.78, color: 0x3b8c32, label: 'Green Coastal Olives Crate (6.2m)' },
  ];
  for (const f of fruitDefs) {
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.24, 0.68), woodMat);
    crate.position.set(0.12, 0.86, f.zOff);
    crate.rotation.z = -0.26;
    crateGroup.add(crate);
    const fMat = new THREE.MeshStandardMaterial({ color: f.color, roughness: 0.36 });
    for (let k = 0; k < 12; k++) {
      const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.088, 10, 10), fMat);
      fruit.position.set(
        -0.12 + (k % 3) * 0.17,
        0.98 + Math.floor(k / 6) * 0.095,
        f.zOff - 0.19 + Math.floor((k % 6) / 3) * 0.22
      );
      fruit.userData.label = f.label;
      crateGroup.add(fruit);
    }
  }
  tagLabel(crateGroup, 'Amalfi Citrus Market Stall (5.5m)');
  scene.add(crateGroup);
  obstacles.push({ minX: -2.8, maxX: -1.3, minZ: -1.8, maxZ: 0.9 });

  // Sunlit Bistro Café Table on Promenade (~4.4m right-of-center)
  const bistro = new THREE.Group();
  bistro.position.set(1.45, 0, 1.35);
  const bTop = new THREE.Mesh(
    new THREE.CylinderGeometry(0.46, 0.46, 0.05, 24),
    new THREE.MeshStandardMaterial({ color: 0xf0e9dc, roughness: 0.35 })
  );
  bTop.position.y = 0.78;
  const bStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.05, 0.76, 12),
    new THREE.MeshStandardMaterial({ color: 0x262c32, metalness: 0.7, roughness: 0.4 })
  );
  bStem.position.y = 0.38;
  const bBowl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.09, 0.09, 16),
    new THREE.MeshStandardMaterial({ color: 0x27689e, roughness: 0.25 })
  );
  bBowl.position.set(-0.08, 0.85, 0.04);
  for (let o = 0; o < 3; o++) {
    const lemon = new THREE.Mesh(
      new THREE.SphereGeometry(0.052, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0xf7d21e, roughness: 0.35 })
    );
    lemon.scale.set(1.25, 0.92, 0.92);
    lemon.position.set(-0.12 + o * 0.05, 0.91, 0.02 + (o % 2) * 0.04);
    bistro.add(lemon);
  }
  bistro.add(bTop, bStem, bBowl);
  tagLabel(bistro, 'Sunlit Harbor Bistro Table (4.8m)');
  scene.add(bistro);

  // ---- MIDGROUND LEFT (~4m to 16m): Sunlit Coastal Ochre & Cream Village Facades + Bougainvillea ----
  const bougTex = createMapleFoliageTexture('bougainvillea');
  const bougMat = new THREE.MeshStandardMaterial({
    map: bougTex,
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: 0.62,
  });

  const houseColors = [0xe8c79b, 0xde9e73, 0xf2e3cc, 0xd8a87e];
  houseColors.forEach((hex, idx) => {
    const hz = 2.0 - idx * 5.2;
    const hHeight = 7.2 + (idx % 2) * 1.4;
    const house = new THREE.Group();
    house.position.set(-7.6, 0, hz);

    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, hHeight, 4.9),
      new THREE.MeshStandardMaterial({ map: stuccoTex, color: hex, roughness: 0.82 })
    );
    wall.position.y = hHeight * 0.5;
    house.add(wall);

    // Terracotta sloped roof
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.8, 1.5, 4), terracottaMat);
    roof.position.y = hHeight + 0.72;
    roof.rotation.y = Math.PI * 0.25;
    house.add(roof);

    // Coastal-blue louvered wooden shutters on upper windows
    for (const wz of [-1.2, 1.2]) {
      const win = new THREE.Mesh(
        new THREE.PlaneGeometry(0.86, 1.32),
        new THREE.MeshStandardMaterial({ color: 0x1b2630, roughness: 0.2 })
      );
      win.rotation.y = Math.PI * 0.5;
      win.position.set(2.42, 4.5, wz);
      house.add(win);

      for (const sOff of [-0.58, 0.58]) {
        const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.34, 0.34), shutterBlueMat);
        shutter.position.set(2.44, 4.5, wz + sOff);
        house.add(shutter);
      }
    }

    // Striped canvas awning over ground shopfront
    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.08, 3.8),
      new THREE.MeshStandardMaterial({
        color: idx % 2 === 0 ? 0xc7472e : 0x266394,
        roughness: 0.85,
      })
    );
    awning.position.set(3.15, 2.85, 0);
    awning.rotation.z = -0.32;
    house.add(awning);

    // Cascading crimson-magenta bougainvillea vines over terrace edge
    for (let v = 0; v < 3; v++) {
      const vine = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 1.65), bougMat);
      vine.rotation.y = Math.PI * 0.44 + v * 0.2;
      vine.position.set(2.58, 3.6 + v * 0.65, -1.2 + v * 1.15);
      house.add(vine);
    }

    tagLabel(house, `Mediterranean Village Facade ${idx + 1}`);
    scene.add(house);
  });

  // ---- HARBOR PIER & BOBBING WOODEN FISHING BOATS (~8m to 20m right) ----
  const boats: Array<{ group: THREE.Group; baseY: number; phase: number }> = [];
  const addFishingBoat = (x: number, z: number, yaw: number, trimHex: number, idx: number) => {
    const g = new THREE.Group();
    g.position.set(x, -1.05, z);
    g.rotation.y = yaw;

    const hull = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.42, 3.4, 12),
      new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.48 })
    );
    hull.rotation.x = Math.PI * 0.5;
    hull.scale.set(1.25, 1.0, 0.58);
    g.add(hull);

    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(1.52, 0.14, 3.15),
      new THREE.MeshStandardMaterial({ color: trimHex, roughness: 0.45 })
    );
    trim.position.y = 0.22;
    g.add(trim);

    // Sailboat mast on larger boats
    if (idx % 2 === 0) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.055, 5.4, 8), woodMat);
      mast.position.set(0, 2.7, -0.2);
      g.add(mast);
      const sail = new THREE.Mesh(
        new THREE.ConeGeometry(1.2, 4.4, 3),
        new THREE.MeshStandardMaterial({ color: 0xf7f2e6, roughness: 0.8, side: THREE.DoubleSide })
      );
      sail.position.set(0, 2.8, 0.25);
      sail.scale.set(0.08, 1.0, 1.0);
      g.add(sail);
    }

    tagLabel(g, `Moored Wooden Harbor Boat (${Math.hypot(x + 1.4, z - 5.4).toFixed(1)}m)`);
    scene.add(g);
    boats.push({ group: g, baseY: -1.05, phase: idx * 1.9 });
  };

  addFishingBoat(7.4, -1.8, 0.35, 0x20659e, 0);
  addFishingBoat(10.8, -8.5, -0.22, 0xc9382b, 1);
  addFishingBoat(8.5, -14.2, 0.5, 0x20659e, 2);

  // Wooden mooring pier pilings
  for (let p = 0; p < 5; p++) {
    const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.8, 10), woodMat);
    piling.position.set(5.4, -0.4, 1.5 - p * 3.8);
    piling.userData.label = 'Weathered Timber Pier Piling';
    scene.add(piling);
  }

  // ---- FAR SCULPTED ORGANIC LIMESTONE COASTAL HEADLAND & WHITEWASHED LIGHTHOUSE (~30m) ----
  const cliffRock = createGraniteRockTexture();
  const cliffMat = new THREE.MeshStandardMaterial({
    map: cliffRock.map,
    bumpMap: cliffRock.bumpMap,
    bumpScale: 0.18,
    color: 0xcab89d,
    roughness: 0.92,
  });
  const cliffGeom = new THREE.SphereGeometry(10.5, 28, 18);
  const cAttr = cliffGeom.attributes.position;
  for (let i = 0; i < cAttr.count; i++) {
    const vx = cAttr.getX(i);
    const vy = cAttr.getY(i);
    const vz = cAttr.getZ(i);
    const crag =
      1.0 +
      0.16 * Math.sin(vx * 0.45 + vz * 0.32) +
      0.09 * Math.cos(vy * 0.8 - vx * 0.55);
    cAttr.setXYZ(i, vx * 1.45 * crag, Math.max(-2.5, vy * 0.62 * crag), vz * 0.85 * crag);
  }
  cliffGeom.computeVertexNormals();
  const headland = new THREE.Mesh(cliffGeom, cliffMat);
  headland.position.set(11.2, 0.2, -29.0);
  headland.userData.label = 'Limestone Coastal Headland (36m)';
  scene.add(headland);

  // Mediterranean scrub pines on cliff slope
  const scrubMat = new THREE.MeshStandardMaterial({
    map: createMapleFoliageTexture('green'),
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: 0.72,
  });
  for (const [sx, sy, sz] of [
    [6.5, 3.6, -26.5],
    [14.2, 4.4, -27.2],
    [9.4, 5.2, -25.8],
  ]) {
    const bush = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 2.8), scrubMat);
    bush.position.set(sx, sy, sz);
    scene.add(bush);
  }

  const lhGroup = new THREE.Group();
  lhGroup.position.set(10.2, 5.1, -28.0);
  const lhTower = new THREE.Mesh(
    new THREE.CylinderGeometry(0.85, 1.35, 8.2, 16),
    new THREE.MeshStandardMaterial({ color: 0xf7f5ef, roughness: 0.65 })
  );
  lhTower.position.y = 4.1;
  const lhStripe = new THREE.Mesh(
    new THREE.CylinderGeometry(1.03, 1.15, 1.8, 16),
    new THREE.MeshStandardMaterial({ color: 0xc9382b, roughness: 0.65 })
  );
  lhStripe.position.y = 5.4;
  const lhLantern = new THREE.Mesh(
    new THREE.CylinderGeometry(0.72, 0.72, 1.1, 12),
    new THREE.MeshStandardMaterial({
      color: 0xffe4a0,
      emissive: 0xf5a938,
      emissiveIntensity: 2.2,
    })
  );
  lhLantern.position.y = 8.65;
  const lhCap = new THREE.Mesh(new THREE.ConeGeometry(0.92, 0.9, 12), shutterBlueMat);
  lhCap.position.y = 9.6;
  lhGroup.add(lhTower, lhStripe, lhLantern, lhCap);
  tagLabel(lhGroup, 'Porto Sole Cliffside Lighthouse (34m)');
  scene.add(lhGroup);

  // Graceful soaring seabirds circling high over the harbor
  const birds: THREE.Group[] = [];
  const birdMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f9, side: THREE.DoubleSide });
  for (let i = 0; i < 6; i++) {
    const bg = new THREE.Group();
    const lw = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.16), birdMat);
    lw.position.x = -0.25;
    lw.rotation.z = 0.25;
    const rw = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.16), birdMat);
    rw.position.x = 0.25;
    rw.rotation.z = -0.25;
    bg.add(lw, rw);
    bg.userData.nonInteractive = true;
    scene.add(bg);
    birds.push(bg);
  }

  return {
    scene,
    metadata: NATURAL_SCENE_CATALOG.harbor,
    obstacles,
    update: (elapsed) => {
      seaMat.uniforms.uTime.value = elapsed;
      for (const b of boats) {
        b.group.position.y = b.baseY + Math.sin(elapsed * 1.45 + b.phase) * 0.08;
        b.group.rotation.z = Math.sin(elapsed * 1.15 + b.phase) * 0.045;
      }
      birds.forEach((bird, i) => {
        const a = elapsed * 0.35 + i * 1.1;
        const rad = 7 + (i % 3) * 4;
        bird.position.set(6 + Math.cos(a) * rad, 8.5 + (i % 3) * 1.8, -12 + Math.sin(a) * rad);
        bird.rotation.y = -a;
      });
    },
    dispose: () => disposeScene(scene),
  };
}
