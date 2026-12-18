import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ObstacleBox } from '../engine/fpsController';
import type { SceneId, SceneMetadata } from '../types';
import {
  buildMediterraneanHarborScene,
  buildRedwoodForestScene,
  buildZenStudyScene,
  NATURAL_SCENE_CATALOG,
} from './naturalScenes';
import {
  createArchitecturalSignTexture,
  createBotanicalPlaqueTexture,
  createChromaticOpponentChart,
  createFarFieldCalibrationWall,
  createMetricFloorTexture,
  createSnellenChartTexture,
  createTravertineTexture,
  createVernierOpticalChart,
  createWetBasaltTextures,
} from './proceduralTextures';

export interface BuiltScene {
  scene: THREE.Scene;
  metadata: SceneMetadata;
  obstacles: ObstacleBox[];
  update: (elapsedSec: number, dtSec: number) => void;
  dispose: () => void;
}

export const SCENE_CATALOG: Record<Exclude<SceneId, 'custom'>, SceneMetadata> = {
  courtyard: {
    id: 'courtyard',
    name: 'Twilight Neon Courtyard',
    subtitle: 'Multi-depth signage, wet basalt reflections & warm/cool atrium corridors',
    spawnPos: { x: 0, y: 1.68, z: 4.4 },
    spawnYaw: 0,
    spawnPitch: -0.02,
    bounds: { minX: -7.2, maxX: 7.2, minZ: -21.5, maxZ: 7.5, minY: 0.9, maxY: 4.6 },
  },
  glasshouse: {
    id: 'glasshouse',
    name: 'Botanical Glasshouse',
    subtitle: 'Red–green & blue–yellow opponent foliage across vaulted conservatory planes',
    spawnPos: { x: 0, y: 1.68, z: 4.8 },
    spawnYaw: 0,
    spawnPitch: -0.02,
    bounds: { minX: -6.8, maxX: 6.8, minZ: -19.5, maxZ: 7.2, minY: 0.9, maxY: 5.2 },
  },
  calibration: {
    id: 'calibration',
    name: 'Optical Calibration Range',
    subtitle: 'Metric 1m / 3m / 8m / 20m vernier grids, prisms & stereo disparity targets',
    spawnPos: { x: 0, y: 1.68, z: 0.0 },
    spawnYaw: 0,
    spawnPitch: -0.01,
    bounds: { minX: -5.4, maxX: 5.4, minZ: -18.5, maxZ: 3.5, minY: 0.85, maxY: 4.2 },
  },
  forest: NATURAL_SCENE_CATALOG.forest,
  zenstudio: NATURAL_SCENE_CATALOG.zenstudio,
  harbor: NATURAL_SCENE_CATALOG.harbor,
};

function createSkyDome(topHex: number, horizonHex: number, bottomHex: number): THREE.Mesh {
  const geom = new THREE.SphereGeometry(75, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color(topHex) },
      uHorizon: { value: new THREE.Color(horizonHex) },
      uBottom: { value: new THREE.Color(bottomHex) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      uniform vec3 uBottom;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 col = h >= 0.0
          ? mix(uHorizon, uTop, pow(clamp(h, 0.0, 1.0), 0.58))
          : mix(uHorizon, uBottom, clamp(-h * 3.0, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.userData.label = 'Sky Horizon';
  mesh.userData.nonInteractive = true;
  return mesh;
}

function tagLabel(obj: THREE.Object3D, label: string): void {
  obj.traverse((child) => {
    if (!child.userData.label) {
      child.userData.label = label;
    }
  });
}

function disposeSceneResources(scene: THREE.Scene): void {
  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        for (const val of Object.values(m)) {
          if (val && typeof val === 'object' && 'isTexture' in val) {
            (val as THREE.Texture).dispose();
          }
        }
        m.dispose();
      }
    }
  });
}

/* ============================================================================
 * SCENE 1: TWILIGHT NEON COURTYARD / ARCHITECTURAL ATRIUM
 * ========================================================================== */
function buildCourtyardScene(): BuiltScene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x070a12);
  scene.fog = new THREE.FogExp2(0x080c16, 0.024);

  const obstacles: ObstacleBox[] = [];
  scene.add(createSkyDome(0x081022, 0x1d2740, 0x05070b));

  // Balanced twilight lighting: cool zenith + warm architectural bounce
  const hemi = new THREE.HemisphereLight(0x9abcf0, 0x2a221c, 1.12);
  scene.add(hemi);

  const moonDir = new THREE.DirectionalLight(0xb2cff8, 1.25);
  moonDir.position.set(8, 18, 10);
  scene.add(moonDir);

  const warmFill = new THREE.DirectionalLight(0xffb56b, 0.78);
  warmFill.position.set(-10, 8, -14);
  scene.add(warmFill);

  // Rain-slicked basalt courtyard floor
  const basalt = createWetBasaltTextures();
  const floorMat = new THREE.MeshStandardMaterial({
    map: basalt.map,
    roughnessMap: basalt.roughnessMap,
    bumpMap: basalt.bumpMap,
    bumpScale: 0.025,
    roughness: 0.42,
    metalness: 0.28,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 42), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, -9);
  floor.userData.label = 'Wet Basalt Courtyard';
  scene.add(floor);

  // Central mirror-like dark water reflecting basin
  const basinFrameMat = new THREE.MeshStandardMaterial({
    color: 0x1d222a,
    roughness: 0.55,
    metalness: 0.3,
  });
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: 0x09131d,
    roughness: 0.04,
    metalness: 0.25,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    reflectivity: 1.0,
  });
  const waterBasin = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 12.5), waterMat);
  waterBasin.rotation.x = -Math.PI / 2;
  waterBasin.position.set(0, 0.03, -8.8);
  waterBasin.userData.label = 'Reflecting Water Channel';
  scene.add(waterBasin);

  for (const sx of [-1.48, 1.48]) {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 12.8), basinFrameMat);
    curb.position.set(sx, 0.07, -8.8);
    curb.userData.label = 'Basalt Water Curb';
    scene.add(curb);
  }

  // Architectural colonnade arches along left & right walls
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x1a1f28,
    roughness: 0.72,
    metalness: 0.12,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x11151b,
    roughness: 0.34,
    metalness: 0.78,
  });
  const warmGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffc677,
    emissive: 0xf09c38,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const cyanGlowMat = new THREE.MeshStandardMaterial({
    color: 0x8beeff,
    emissive: 0x1dbde0,
    emissiveIntensity: 2.0,
    roughness: 0.2,
  });
  const coralGlowMat = new THREE.MeshStandardMaterial({
    color: 0xff8c82,
    emissive: 0xe6433e,
    emissiveIntensity: 2.1,
    roughness: 0.2,
  });

  const animatedLanterns: THREE.Object3D[] = [];

  for (let i = 0; i < 8; i++) {
    const z = 4 - i * 3.8;
    for (const side of [-1, 1]) {
      const px = side * 5.2;
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.68, 6.4, 0.68), concreteMat);
      col.position.set(px, 3.2, z);
      col.userData.label = `Atrium Column ${i + 1}`;
      scene.add(col);
      obstacles.push({ minX: px - 0.4, maxX: px + 0.4, minZ: z - 0.4, maxZ: z + 0.4 });

      // Vertical luminous neon architectural rib on inner column edge
      const ribMat = i % 2 === 0 ? warmGlowMat : cyanGlowMat;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.06, 4.8, 0.06), ribMat);
      rib.position.set(px - side * 0.36, 2.9, z);
      rib.userData.label = i % 2 === 0 ? 'Amber Neon Rib' : 'Cyan Neon Rib';
      scene.add(rib);

      // Exterior corridor wall behind columns (layered depth!)
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.35, 7.2, 3.9), concreteMat);
      wall.position.set(side * 8.4, 3.6, z);
      wall.userData.label = 'Layered Corridor Wall';
      scene.add(wall);
    }

    // Overhead steel/timber atrium pergola beam
    const beam = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.28, 0.34), darkMetalMat);
    beam.position.set(0, 6.2, z);
    beam.userData.label = 'Atrium Pergola Beam';
    scene.add(beam);

    // Suspended warm lanterns alternating left/right
    if (i > 0 && i < 7) {
      const lx = i % 2 === 0 ? -2.6 : 2.6;
      const lanternGroup = new THREE.Group();
      lanternGroup.position.set(lx, 4.65, z);
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.5, 8), darkMetalMat);
      cord.position.y = 0.78;
      lanternGroup.add(cord);

      const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.48, 12), warmGlowMat);
      lanternGroup.add(cage);

      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 12), darkMetalMat);
      cap.position.y = 0.26;
      lanternGroup.add(cap);

      tagLabel(lanternGroup, `Suspended Amber Lantern (${Math.abs(z - 4.4).toFixed(1)}m)`);
      scene.add(lanternGroup);
      animatedLanterns.push(lanternGroup);
    }
  }

  // Strategic point lights for lush reflections on wet basalt
  const lightSpecs: Array<[number, number, number, number, number, number]> = [
    [-2.5, 3.8, 1.2, 0xffaa4c, 10, 14],
    [2.6, 3.6, -2.5, 0x2ec8eb, 11, 16],
    [-2.6, 3.8, -8.5, 0xff6b52, 12, 16],
    [2.5, 3.8, -14.5, 0xffb354, 14, 18],
    [0, 5.2, -20.0, 0x3ac3f0, 18, 22],
  ];
  for (const [x, y, z, col, intensity, dist] of lightSpecs) {
    const pl = new THREE.PointLight(col, intensity, dist, 1.7);
    pl.position.set(x, y, z);
    scene.add(pl);
  }

  // ---- SIGN 1: NEAR (~2.2m ahead, slight left) ----
  const nearSignTex = createArchitecturalSignTexture({
    bg: '#131820',
    border: '#f0a83c',
    accent: '#f0a83c',
    secondaryAccent: '#78d2e6',
    eyebrow: 'ATRIUM WAYFINDING // NEAR FOCAL PLANE',
    title: 'KŌGAKU ESPRESSO',
    subtitle: 'Optics Archive & Twilight Courtyard',
    lines: [
      '01  SINGLE-ORIGIN KYOTO ROAST     $6.50',
      '02  STEREO VERGENCE VERIFICATION  2.20m',
      '03  FOVEAL LETTER LEGIBILITY TEST 18pt',
      '04  ACCOMMODATION APERTURE CHECK  5.2mm',
      '05  MICRO-PRINT: HUMAN E2 = 2.3 DEG CORTICAL SCALE',
    ],
    distanceTag: '2.2 m',
  });
  const nearGroup = new THREE.Group();
  nearGroup.position.set(-1.35, 1.62, 2.2);
  nearGroup.rotation.y = 0.24;
  const nearStand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.55, 0.1), darkMetalMat);
  nearStand.position.y = -0.82;
  nearGroup.add(nearStand);
  const nearFrame = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.76, 0.08), darkMetalMat);
  nearGroup.add(nearFrame);
  const nearFace = new THREE.Mesh(
    new THREE.PlaneGeometry(1.36, 0.68),
    new THREE.MeshStandardMaterial({
      map: nearSignTex,
      emissiveMap: nearSignTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.42,
      roughness: 0.22,
      metalness: 0.1,
    })
  );
  nearFace.position.z = 0.044;
  nearGroup.add(nearFace);
  tagLabel(nearGroup, 'Near Wayfinding Plaque (2.2m)');
  scene.add(nearGroup);
  obstacles.push({ minX: -1.9, maxX: -0.8, minZ: 1.85, maxZ: 2.55 });

  // ---- SIGN 2: MID (~6.5m ahead, right-of-center marquee) ----
  const midSignTex = createArchitecturalSignTexture({
    bg: '#16111c',
    border: '#eb564b',
    accent: '#ff6e5c',
    secondaryAccent: '#48d6eb',
    eyebrow: 'GALLERY PAVILION // MID VERGENCE ZONE',
    title: '光學回廊 GALLERY',
    subtitle: 'Binocular Disparity & Chromatic Contrast',
    lines: [
      'EXHIBITION 04 — LINEAR-LIGHT RETINAL OPTICS',
      'RED-GREEN (L-M) VS BLUE-YELLOW (S-(L+M)/2)',
      'FOCUS HERE TO BLUR NEAR PLAQUE & FAR TOWER',
      'VERGENCE ANGLE ~0.55 DEG AT 63mm IPD',
    ],
    distanceTag: '6.5 m',
  });
  const midGroup = new THREE.Group();
  midGroup.position.set(1.78, 2.35, -2.1);
  midGroup.rotation.y = -0.18;
  const midFrame = new THREE.Mesh(new THREE.BoxGeometry(2.86, 1.48, 0.14), darkMetalMat);
  midGroup.add(midFrame);
  const midFace = new THREE.Mesh(
    new THREE.PlaneGeometry(2.74, 1.37),
    new THREE.MeshStandardMaterial({
      map: midSignTex,
      emissiveMap: midSignTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.55,
      roughness: 0.2,
    })
  );
  midFace.position.z = 0.075;
  midGroup.add(midFace);
  // Coral accent trim bar
  const midTrim = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.06, 0.16), coralGlowMat);
  midTrim.position.y = 0.77;
  midGroup.add(midTrim);
  // Suspension rods
  for (const rx of [-1.1, 1.1]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 3.2, 8), darkMetalMat);
    rod.position.set(rx, 2.3, 0);
    midGroup.add(rod);
  }
  tagLabel(midGroup, 'Kōgaku Neon Marquee (6.5m)');
  scene.add(midGroup);

  // ---- SIGN 3: MID-LEFT (~10.5m, cyan kiosk) ----
  const kioskTex = createArchitecturalSignTexture({
    bg: '#0c1820',
    border: '#32cce8',
    accent: '#3fd3ed',
    secondaryAccent: '#f0a83c',
    eyebrow: 'SECTOR 02 // TRANS-SACCADIC BENCHMARK',
    title: 'MONOGRAPH KIOSK',
    subtitle: 'Perceptual 3D Memory & Crowding Test',
    lines: [
      'A. FIXATE HERE — THEN GLANCE TO NEAR SIGN',
      'B. TOGGLE MEMORY (M) TO INSPECT RETENTION',
      'C. STRAFE WITH WASD FOR 3D WORLD ANCHORS',
      'D. REVISIT TO CONSOLIDATE FINE TYPOGRAPHY',
    ],
    distanceTag: '10.5 m',
  });
  const kioskGroup = new THREE.Group();
  kioskGroup.position.set(-2.35, 2.05, -6.1);
  kioskGroup.rotation.y = 0.22;
  const kioskBase = new THREE.Mesh(new THREE.BoxGeometry(2.5, 3.6, 0.34), concreteMat);
  kioskBase.position.y = -0.25;
  kioskGroup.add(kioskBase);
  const kioskFace = new THREE.Mesh(
    new THREE.PlaneGeometry(2.34, 1.24),
    new THREE.MeshStandardMaterial({
      map: kioskTex,
      emissiveMap: kioskTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.48,
      roughness: 0.2,
    })
  );
  kioskFace.position.set(0, 0.42, 0.18);
  kioskGroup.add(kioskFace);
  tagLabel(kioskGroup, 'Monograph Cyan Kiosk (10.5m)');
  scene.add(kioskGroup);
  obstacles.push({ minX: -3.6, maxX: -1.1, minZ: -6.5, maxZ: -5.7 });

  // ---- SIGN 4: FAR (~18.0m, towering atrium observatory facade) ----
  const farTex = createArchitecturalSignTexture({
    bg: '#10141c',
    border: '#f0a83c',
    accent: '#f0a83c',
    secondaryAccent: '#4cd8f0',
    eyebrow: 'ATRIUM TOWER // FAR FIELD ACCOMMODATION',
    title: 'OBSERVATORY 09',
    subtitle: 'INFINITY VERGENCE HORIZON • 18.0 METERS',
    lines: [
      'DISTANT HIGH-CONTRAST ARCHITECTURAL BEACON',
      'BINOCULAR VERGENCE CONVERGES TOWARD PARALLEL',
      'WALK FORWARD (W) TO INSPECT SURFACE PARALLAX',
    ],
    distanceTag: '18.0 m',
  });
  const tower = new THREE.Group();
  tower.position.set(0, 0, -18.5);
  const towerBody = new THREE.Mesh(new THREE.BoxGeometry(10.8, 12.5, 2.2), concreteMat);
  towerBody.position.y = 6.25;
  tower.add(towerBody);

  const farBoard = new THREE.Mesh(
    new THREE.PlaneGeometry(7.2, 3.6),
    new THREE.MeshStandardMaterial({
      map: farTex,
      emissiveMap: farTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.58,
      roughness: 0.25,
    })
  );
  farBoard.position.set(0, 4.4, 1.14);
  tower.add(farBoard);

  // Illuminated vertical tower windows
  for (let wx = -4.2; wx <= 4.2; wx += 1.4) {
    if (Math.abs(wx) < 1.0) continue;
    const win = new THREE.Mesh(
      new THREE.PlaneGeometry(0.45, 2.1),
      Math.abs(wx) > 3 ? cyanGlowMat : warmGlowMat
    );
    win.position.set(wx, 8.8, 1.13);
    tower.add(win);
  }
  tagLabel(tower, 'Observatory Tower Facade (18.0m)');
  scene.add(tower);

  // Glowing courtyard low bollards & warm/cool geometric sculptures for near/mid depth cues
  const bollardCoords: Array<[number, number]> = [
    [-2.4, 0.2],
    [2.4, 0.2],
    [-2.4, -4.6],
    [2.4, -4.6],
    [-2.4, -10.5],
    [2.4, -10.5],
    [-2.4, -15.5],
    [2.4, -15.5],
  ];
  for (const [bx, bz] of bollardCoords) {
    const bGroup = new THREE.Group();
    bGroup.position.set(bx, 0, bz);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.82, 12), darkMetalMat);
    post.position.y = 0.41;
    bGroup.add(post);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.12, 12), warmGlowMat);
    ring.position.y = 0.72;
    bGroup.add(ring);
    tagLabel(bGroup, 'Courtyard Light Bollard');
    scene.add(bGroup);
  }

  // Sculptural warm/cool geometric prism sculpture in the reflecting basin (~9m)
  const sculpture = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.68, 0),
    new THREE.MeshPhysicalMaterial({
      color: 0xf0a83c,
      metalness: 0.65,
      roughness: 0.15,
      clearcoat: 1.0,
    })
  );
  sculpture.position.set(0, 1.55, -8.8);
  sculpture.userData.label = 'Suspended Brass Octahedron (13.2m)';
  scene.add(sculpture);

  // Subtle floating twilight dust motes
  const moteCount = 180;
  const motePositions = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    motePositions[i * 3] = (Math.random() - 0.5) * 14;
    motePositions[i * 3 + 1] = 0.4 + Math.random() * 5.2;
    motePositions[i * 3 + 2] = 5 - Math.random() * 24;
  }
  const moteGeom = new THREE.BufferGeometry();
  moteGeom.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const motes = new THREE.Points(
    moteGeom,
    new THREE.PointsMaterial({
      color: 0xf7cfa0,
      size: 0.045,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    })
  );
  motes.userData.nonInteractive = true;
  scene.add(motes);

  return {
    scene,
    metadata: SCENE_CATALOG.courtyard,
    obstacles,
    update: (elapsed) => {
      sculpture.rotation.y = elapsed * 0.45;
      sculpture.position.y = 1.55 + Math.sin(elapsed * 1.1) * 0.12;
      animatedLanterns.forEach((l, idx) => {
        l.rotation.z = Math.sin(elapsed * 0.8 + idx * 1.3) * 0.035;
      });
      motes.position.y = Math.sin(elapsed * 0.3) * 0.15;
    },
    dispose: () => disposeSceneResources(scene),
  };
}

/* ============================================================================
 * SCENE 2: BOTANICAL GLASSHOUSE CONSERVATORY
 * ========================================================================== */
function createPlantCluster(options: {
  x: number;
  y: number;
  z: number;
  foliageHex: number;
  bloomHex: number;
  bloomCount: number;
  scale: number;
  label: string;
}): THREE.Group {
  const group = new THREE.Group();
  group.position.set(options.x, options.y, options.z);

  const leafMat = new THREE.MeshStandardMaterial({
    color: options.foliageHex,
    roughness: 0.45,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const bloomMat = new THREE.MeshStandardMaterial({
    color: options.bloomHex,
    emissive: options.bloomHex,
    emissiveIntensity: 0.14,
    roughness: 0.38,
    metalness: 0.02,
  });
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x264f2c, roughness: 0.7 });

  // Layered arching fronds
  const frondCount = 11;
  for (let i = 0; i < frondCount; i++) {
    const angle = (i / frondCount) * Math.PI * 2 + (options.x * 0.37);
    const frondLen = (0.65 + (i % 3) * 0.22) * options.scale;
    const frond = new THREE.Mesh(
      new THREE.PlaneGeometry(0.28 * options.scale, frondLen, 2, 4),
      leafMat
    );
    // Curve the leaf vertices slightly
    const pos = frond.geometry.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const py = pos.getY(v);
      const norm = (py + frondLen * 0.5) / frondLen;
      const taper = Math.sin(norm * Math.PI);
      pos.setX(v, pos.getX(v) * (0.25 + taper * 0.95));
      pos.setZ(v, Math.sin(norm * Math.PI) * 0.14 * options.scale);
    }
    frond.geometry.computeVertexNormals();
    frond.position.set(
      Math.cos(angle) * 0.24 * options.scale,
      0.34 * options.scale + (i % 2) * 0.12 * options.scale,
      Math.sin(angle) * 0.24 * options.scale
    );
    frond.rotation.y = -angle + Math.PI * 0.5;
    frond.rotation.x = 0.55 + (i % 3) * 0.18;
    group.add(frond);
  }

  // Vivid chromatic blooms (red-green or blue-yellow opponent targets)
  for (let b = 0; b < options.bloomCount; b++) {
    const a = (b / options.bloomCount) * Math.PI * 2 + 0.4;
    const rad = (0.14 + (b % 3) * 0.14) * options.scale;
    const h = (0.52 + (b % 4) * 0.16) * options.scale;

    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015 * options.scale, 0.02 * options.scale, h, 6),
      stemMat
    );
    stem.position.set(Math.cos(a) * rad, h * 0.5, Math.sin(a) * rad);
    group.add(stem);

    const flower = new THREE.Group();
    flower.position.set(Math.cos(a) * rad, h, Math.sin(a) * rad);

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.075 * options.scale, 10, 10),
      new THREE.MeshStandardMaterial({ color: 0xf7d84b, roughness: 0.4 })
    );
    flower.add(core);

    for (let p = 0; p < 5; p++) {
      const pa = (p / 5) * Math.PI * 2;
      const petal = new THREE.Mesh(
        new THREE.SphereGeometry(0.095 * options.scale, 8, 8),
        bloomMat
      );
      petal.scale.set(1.0, 0.42, 1.35);
      petal.position.set(Math.cos(pa) * 0.1 * options.scale, 0.01, Math.sin(pa) * 0.1 * options.scale);
      petal.rotation.y = -pa;
      flower.add(petal);
    }
    group.add(flower);
  }

  tagLabel(group, options.label);
  return group;
}

function buildGlasshouseScene(): BuiltScene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x16222c);
  scene.fog = new THREE.FogExp2(0x1b2b33, 0.018);

  const obstacles: ObstacleBox[] = [];
  scene.add(createSkyDome(0x2d5b8c, 0x99b9c9, 0x26332c));

  // Warm sunlit conservatory illumination
  const hemi = new THREE.HemisphereLight(0xd9eeff, 0x45543c, 1.15);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffe6bd, 1.75);
  sun.position.set(10, 18, 6);
  scene.add(sun);

  const skyBounce = new THREE.DirectionalLight(0x8ec8f5, 0.65);
  skyBounce.position.set(-12, 10, -14);
  scene.add(skyBounce);

  // Travertine stone conservatory floor
  const travTex = createTravertineTexture();
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(22, 36),
    new THREE.MeshStandardMaterial({ map: travTex, roughness: 0.62, metalness: 0.06 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, -8);
  floor.userData.label = 'Travertine Conservatory Floor';
  scene.add(floor);

  // Vaulted iron-and-glass conservatory arches
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x23302b,
    roughness: 0.45,
    metalness: 0.72,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xbce3f5,
    transparent: true,
    opacity: 0.18,
    roughness: 0.08,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });

  for (let i = 0; i < 9; i++) {
    const z = 6.5 - i * 3.4;
    const arch = new THREE.Mesh(
      new THREE.TorusGeometry(7.6, 0.14, 10, 42, Math.PI),
      ironMat
    );
    arch.position.set(0, 2.2, z);
    arch.userData.label = 'Vaulted Iron Conservatory Arch';
    scene.add(arch);

    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.3, 0.24), ironMat);
      post.position.set(side * 7.6, 1.15, z);
      scene.add(post);
    }
  }

  // Translucent vaulted glass canopy
  const canopy = new THREE.Mesh(
    new THREE.CylinderGeometry(7.55, 7.55, 29, 32, 1, true, -Math.PI * 0.5, Math.PI),
    glassMat
  );
  canopy.rotation.z = Math.PI * 0.5;
  canopy.rotation.y = Math.PI * 0.5;
  canopy.position.set(0, 2.2, -7.2);
  canopy.userData.nonInteractive = true;
  scene.add(canopy);

  // Rear apse glass wall
  const apseFrame = new THREE.Mesh(new THREE.TorusGeometry(7.5, 0.18, 10, 40, Math.PI), ironMat);
  apseFrame.position.set(0, 2.2, -21.2);
  scene.add(apseFrame);

  // Raised travertine planters (left & right foreground + midground)
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6f685a, roughness: 0.78 });
  const soilMat = new THREE.MeshStandardMaterial({ color: 0x261d15, roughness: 0.95 });

  const planterSpecs: Array<{
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    label: string;
  }> = [
    { x: -2.45, z: 2.0, w: 2.2, d: 2.4, h: 0.78, label: 'Foreground Red–Green Planter' },
    { x: 2.45, z: 2.0, w: 2.2, d: 2.4, h: 0.78, label: 'Foreground Blue–Yellow Planter' },
    { x: -3.2, z: -3.2, w: 2.5, d: 3.6, h: 0.72, label: 'Midground Scarlet Foliage Bed' },
    { x: 3.2, z: -3.2, w: 2.5, d: 3.6, h: 0.72, label: 'Midground Cobalt & Gold Bed' },
    { x: -3.4, z: -10.5, w: 2.8, d: 4.5, h: 0.72, label: 'Far-Left Palm & Hibiscus Terrace' },
    { x: 3.4, z: -10.5, w: 2.8, d: 4.5, h: 0.72, label: 'Far-Right Delphinium Terrace' },
  ];

  for (const p of planterSpecs) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), stoneMat);
    box.position.set(p.x, p.h * 0.5, p.z);
    box.userData.label = p.label;
    scene.add(box);
    const soil = new THREE.Mesh(new THREE.PlaneGeometry(p.w - 0.2, p.d - 0.2), soilMat);
    soil.rotation.x = -Math.PI / 2;
    soil.position.set(p.x, p.h + 0.01, p.z);
    scene.add(soil);
    obstacles.push({
      minX: p.x - p.w * 0.5 - 0.05,
      maxX: p.x + p.w * 0.5 + 0.05,
      minZ: p.z - p.d * 0.5 - 0.05,
      maxZ: p.z + p.d * 0.5 + 0.05,
    });
  }

  // FOREGROUND RED-GREEN (L - M opponent test, ~2.8m)
  scene.add(
    createPlantCluster({
      x: -2.25,
      y: 0.78,
      z: 2.15,
      foliageHex: 0x1d8a3f,
      bloomHex: 0xe6292e,
      bloomCount: 8,
      scale: 1.25,
      label: 'Scarlet Anthurium (L−M Red–Green, 2.8m)',
    })
  );

  // FOREGROUND BLUE-YELLOW (S - (L+M)/2 opponent test, ~2.8m)
  scene.add(
    createPlantCluster({
      x: 2.25,
      y: 0.78,
      z: 2.15,
      foliageHex: 0x2f7d47,
      bloomHex: 0x2665f0,
      bloomCount: 7,
      scale: 1.2,
      label: 'Cobalt Delphinium (S−(L+M)/2 Blue–Yellow, 2.8m)',
    })
  );
  scene.add(
    createPlantCluster({
      x: 2.55,
      y: 0.78,
      z: 1.45,
      foliageHex: 0x2b753f,
      bloomHex: 0xf7ca26,
      bloomCount: 6,
      scale: 1.05,
      label: 'Golden Marigold (Blue–Yellow Axis, 3.4m)',
    })
  );

  // MIDGROUND RICH OPPONENT LAYERS (~7.5m)
  scene.add(
    createPlantCluster({
      x: -3.0,
      y: 0.72,
      z: -2.6,
      foliageHex: 0x187d36,
      bloomHex: 0xd92638,
      bloomCount: 9,
      scale: 1.55,
      label: 'Crimson Hibiscus Cluster (7.5m)',
    })
  );
  scene.add(
    createPlantCluster({
      x: 3.0,
      y: 0.72,
      z: -2.6,
      foliageHex: 0x227042,
      bloomHex: 0x3b7dff,
      bloomCount: 9,
      scale: 1.55,
      label: 'Azure Hydrangea Cluster (7.5m)',
    })
  );
  scene.add(
    createPlantCluster({
      x: 3.1,
      y: 0.72,
      z: -4.2,
      foliageHex: 0x1f6e39,
      bloomHex: 0xf5c822,
      bloomCount: 8,
      scale: 1.45,
      label: 'Sunburst Heliconia (9.1m)',
    })
  );

  // BACKGROUND CONSERVATORY CANOPY & BLOOMS (~15m)
  scene.add(
    createPlantCluster({
      x: -3.2,
      y: 0.72,
      z: -10.2,
      foliageHex: 0x156e34,
      bloomHex: 0xe33030,
      bloomCount: 10,
      scale: 2.2,
      label: 'Far Crimson Bougainvillea (15.2m)',
    })
  );
  scene.add(
    createPlantCluster({
      x: 3.2,
      y: 0.72,
      z: -10.2,
      foliageHex: 0x1d683b,
      bloomHex: 0x2a6df5,
      bloomCount: 10,
      scale: 2.2,
      label: 'Far Violet-Blue Wisteria (15.2m)',
    })
  );
  scene.add(
    createPlantCluster({
      x: 0,
      y: 0.2,
      z: -17.4,
      foliageHex: 0x1a783b,
      bloomHex: 0xf5c322,
      bloomCount: 14,
      scale: 3.1,
      label: 'Apse Golden Palm & Orchid Sanctuary (22.2m)',
    })
  );

  // Central reflecting koi/lily pond (~10m ahead)
  const pondRim = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.5, 0.36, 32), stoneMat);
  pondRim.position.set(0, 0.18, -6.4);
  pondRim.userData.label = 'Central Conservatory Lily Pond';
  scene.add(pondRim);
  const pondWater = new THREE.Mesh(
    new THREE.CircleGeometry(2.15, 32),
    new THREE.MeshPhysicalMaterial({
      color: 0x10303b,
      roughness: 0.05,
      metalness: 0.15,
      clearcoat: 1.0,
    })
  );
  pondWater.rotation.x = -Math.PI / 2;
  pondWater.position.set(0, 0.37, -6.4);
  pondWater.userData.label = 'Reflecting Lily Pond (11.2m)';
  scene.add(pondWater);
  obstacles.push({ minX: -2.4, maxX: 2.4, minZ: -8.8, maxZ: -4.0 });

  // Floating lily pads & lotus blooms
  const padMat = new THREE.MeshStandardMaterial({ color: 0x23823d, roughness: 0.45 });
  const lotusMat = new THREE.MeshStandardMaterial({ color: 0xf5567c, roughness: 0.35 });
  const lilyOffsets: Array<[number, number]> = [
    [-0.8, -0.5],
    [0.7, -0.7],
    [0.15, 0.85],
    [-0.95, 0.65],
    [1.05, 0.35],
  ];
  const floatingPads: THREE.Object3D[] = [];
  for (const [lx, lz] of lilyOffsets) {
    const padGroup = new THREE.Group();
    padGroup.position.set(lx, 0.385, -6.4 + lz);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.02, 16), padMat);
    padGroup.add(pad);
    const lotus = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.16, 7), lotusMat);
    lotus.position.y = 0.09;
    padGroup.add(lotus);
    tagLabel(padGroup, 'Floating Water Lily');
    scene.add(padGroup);
    floatingPads.push(padGroup);
  }

  // Brass specimen plaques with crisp typography (near-left & near-right)
  const plaqueLeftTex = createBotanicalPlaqueTexture(
    'Anthurium andraeanum',
    'Scarlet Flamingo Flower',
    'HPE L−M RED–GREEN CHANNEL TEST',
    '2.6 m'
  );
  const plaqueRightTex = createBotanicalPlaqueTexture(
    'Delphinium & Tagetes',
    'Cobalt Larkspur & Gold Marigold',
    'HPE S−(L+M)/2 BLUE–YELLOW PERSISTENCE',
    '2.6 m'
  );
  const plaqueConfigs = [
    { x: -1.45, z: 2.4, ry: 0.34, tex: plaqueLeftTex, label: 'Brass Plaque: Anthurium (2.6m)' },
    { x: 1.45, z: 2.4, ry: -0.34, tex: plaqueRightTex, label: 'Brass Plaque: Delphinium (2.6m)' },
  ];
  for (const pc of plaqueConfigs) {
    const stand = new THREE.Group();
    stand.position.set(pc.x, 0, pc.z);
    stand.rotation.y = pc.ry;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 1.15, 10), ironMat);
    post.position.y = 0.575;
    stand.add(post);
    const face = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 0.44, 0.04),
      new THREE.MeshStandardMaterial({ map: pc.tex, roughness: 0.35, metalness: 0.25 })
    );
    face.position.set(0, 1.18, 0);
    face.rotation.x = -0.25;
    stand.add(face);
    tagLabel(stand, pc.label);
    scene.add(stand);
  }

  // Hanging chromatic flower spheres from conservatory arches
  const hangingSpheres: THREE.Object3D[] = [];
  const hangSpecs: Array<[number, number, number, number]> = [
    [-2.1, 4.3, -0.5, 0xe83333],
    [2.1, 4.3, -0.5, 0x2c78ff],
    [-2.4, 4.5, -7.2, 0xf2c524],
    [2.4, 4.5, -7.2, 0xe63b48],
  ];
  for (const [hx, hy, hz, col] of hangSpecs) {
    const hGroup = new THREE.Group();
    hGroup.position.set(hx, hy, hz);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 2.2, 6), ironMat);
    chain.position.y = 1.1;
    hGroup.add(chain);
    const basket = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.42, 1),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.48 })
    );
    hGroup.add(basket);
    tagLabel(hGroup, 'Hanging Conservatory Bloom');
    scene.add(hGroup);
    hangingSpheres.push(hGroup);
  }

  return {
    scene,
    metadata: SCENE_CATALOG.glasshouse,
    obstacles,
    update: (elapsed) => {
      floatingPads.forEach((pad, i) => {
        pad.position.y = 0.385 + Math.sin(elapsed * 1.4 + i) * 0.012;
        pad.rotation.y = Math.sin(elapsed * 0.3 + i) * 0.15;
      });
      hangingSpheres.forEach((b, i) => {
        b.rotation.z = Math.sin(elapsed * 0.65 + i * 1.4) * 0.04;
      });
    },
    dispose: () => disposeSceneResources(scene),
  };
}

/* ============================================================================
 * SCENE 3: PRECISION OPTICAL CALIBRATION RANGE (1m, 3m, 8m, 20m)
 * ========================================================================== */
function buildCalibrationRangeScene(): BuiltScene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x090b0f);
  scene.fog = new THREE.FogExp2(0x090b0f, 0.012);

  const obstacles: ObstacleBox[] = [];

  const hemi = new THREE.HemisphereLight(0xeef4ff, 0x1a1e24, 0.85);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 1.35);
  key.position.set(4, 12, 6);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xa3c9ff, 0.55);
  rim.position.set(-8, 6, -15);
  scene.add(rim);

  // Calibrated metric floor (1-meter grid)
  const floorTex = createMetricFloorTexture();
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 30),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55, metalness: 0.2 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, -10);
  floor.userData.label = 'Calibrated 1m Optical Floor Grid';
  scene.add(floor);

  // Dark lab bay walls & overhead studio softbox fixtures
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x101319, roughness: 0.82 });
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x202630,
    roughness: 0.35,
    metalness: 0.72,
  });
  const softboxMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe6edf7,
    emissiveIntensity: 1.4,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xf0a83c,
    emissive: 0xf0a83c,
    emissiveIntensity: 1.2,
  });

  for (const side of [-1, 1]) {
    const sideWall = new THREE.Mesh(new THREE.PlaneGeometry(30, 7), wallMat);
    sideWall.position.set(side * 6.5, 3.5, -10);
    sideWall.rotation.y = -side * Math.PI * 0.5;
    sideWall.userData.label = 'Optical Bay Side Wall';
    scene.add(sideWall);
  }

  for (let z = 1; z >= -20; z -= 4) {
    const gantry = new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.16, 0.18), frameMat);
    gantry.position.set(0, 5.2, z);
    scene.add(gantry);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.08, 0.42), softboxMat);
    lamp.position.set(0, 5.08, z);
    lamp.userData.label = 'Studio Linear Softbox';
    scene.add(lamp);
  }

  // Metric distance rails along floor for 1m, 3m, 8m, 20m
  const markerDepths = [1, 3, 8, 20];
  for (const d of markerDepths) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.015, 0.06), amberMat);
    bar.position.set(0, 0.01, -d);
    bar.userData.label = `Metric Floor Line (${d.toFixed(0)}m)`;
    scene.add(bar);
  }

  // ---- STATION A: 1.00 m — Vernier Acuity, Landolt C & Siemens Star ----
  const vernierTex = createVernierOpticalChart('1.00 m');
  const st1 = new THREE.Group();
  st1.position.set(-0.62, 1.58, -1.0);
  st1.rotation.y = 0.24;
  const st1Board = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.68, 0.03),
    new THREE.MeshStandardMaterial({
      map: vernierTex,
      emissiveMap: vernierTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.32,
      roughness: 0.28,
    })
  );
  st1.add(st1Board);
  const st1Pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 1.56, 12), frameMat);
  st1Pole.position.y = -0.8;
  st1.add(st1Pole);
  tagLabel(st1, 'Station A: Vernier & Siemens Star (1.0m)');
  scene.add(st1);

  // ---- STATION B: 3.00 m — Chromatic Opponent Chart + Dispersion Prism ----
  const chromTex = createChromaticOpponentChart('3.00 m');
  const st3 = new THREE.Group();
  st3.position.set(1.08, 1.66, -3.0);
  st3.rotation.y = -0.22;
  const st3Board = new THREE.Mesh(
    new THREE.BoxGeometry(1.56, 1.18, 0.05),
    new THREE.MeshStandardMaterial({
      map: chromTex,
      emissiveMap: chromTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.34,
      roughness: 0.28,
    })
  );
  st3.add(st3Board);
  const st3Pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 1.55, 12), frameMat);
  st3Pole.position.y = -0.88;
  st3.add(st3Pole);
  tagLabel(st3, 'Station B: LMS Opponent Cone Chart (3.0m)');
  scene.add(st3);

  // Suspended Optical Dispersion Prism at exact 3.00 m center-axis!
  const prismGroup = new THREE.Group();
  prismGroup.position.set(-0.08, 1.64, -3.0);
  const prismMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 0.62, 3),
    new THREE.MeshPhysicalMaterial({
      color: 0xdff4ff,
      roughness: 0.05,
      metalness: 0.08,
      transmission: 0.72,
      thickness: 0.5,
      ior: 1.52,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.88,
    })
  );
  prismGroup.add(prismMesh);

  // Subtle refractive spectral target bars behind prism
  const spectrumColors = [0xff3b3b, 0xf0a83c, 0x3bd96a, 0x2ebef0, 0x4b63ff];
  spectrumColors.forEach((hex, idx) => {
    const ray = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.56, 0.03),
      new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 1.5 })
    );
    ray.position.set(0.38 + idx * 0.065, 0, -0.18 - idx * 0.04);
    prismGroup.add(ray);
  });
  const prismPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.14, 1.28, 16), frameMat);
  prismPedestal.position.y = -1.0;
  prismGroup.add(prismPedestal);
  tagLabel(prismGroup, 'Optical Crown-Glass Prism (3.0m)');
  scene.add(prismGroup);

  // ---- STATION C: 8.00 m — Snellen / ETDRS Acuity Chart + Suspended Stereo Rings ----
  const snellenTex = createSnellenChartTexture('8.00 m');
  const st8 = new THREE.Group();
  st8.position.set(-1.32, 1.92, -8.0);
  st8.rotation.y = 0.1;
  const st8Board = new THREE.Mesh(
    new THREE.BoxGeometry(1.9, 2.38, 0.08),
    new THREE.MeshStandardMaterial({
      map: snellenTex,
      emissiveMap: snellenTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.25,
      roughness: 0.35,
    })
  );
  st8.add(st8Board);
  const st8Stand = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.4, 0.12), frameMat);
  st8Stand.position.y = -1.32;
  st8.add(st8Stand);
  tagLabel(st8, 'Station C: ETDRS Snellen Chart (8.0m)');
  scene.add(st8);

  // Suspended depth-staggered stereo disparity gimbal rings at 8.0m right
  const gimbalGroup = new THREE.Group();
  gimbalGroup.position.set(1.65, 2.05, -8.0);
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.86, 0.045, 16, 48),
    new THREE.MeshStandardMaterial({ color: 0xf0a83c, metalness: 0.8, roughness: 0.2 })
  );
  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.56, 0.04, 16, 48),
    new THREE.MeshStandardMaterial({ color: 0x3ecbe8, metalness: 0.75, roughness: 0.22 })
  );
  const coreSphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 24, 24),
    new THREE.MeshStandardMaterial({ color: 0xe6433e, metalness: 0.25, roughness: 0.22 })
  );
  gimbalGroup.add(outerRing, innerRing, coreSphere);
  tagLabel(gimbalGroup, 'Suspended Stereo Disparity Gimbal (8.0m)');
  scene.add(gimbalGroup);

  // ---- STATION D: 20.0 m — Far-Field Stereo Disparity & Infinity Reference Wall ----
  const farWallTex = createFarFieldCalibrationWall('20.0 m');
  const st20 = new THREE.Mesh(
    new THREE.PlaneGeometry(11.4, 5.7),
    new THREE.MeshStandardMaterial({
      map: farWallTex,
      emissiveMap: farWallTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.36,
      roughness: 0.35,
    })
  );
  st20.position.set(0, 2.85, -20.0);
  st20.userData.label = 'Station D: Far-Field Reference Wall (20.0m)';
  scene.add(st20);

  // Floating stereo depth reference spheres staggered at 2m, 5m, 12m, 16m
  const depthSpheres: Array<{ mesh: THREE.Mesh; baseY: number; phase: number }> = [];
  const sphereDefs: Array<[number, number, number, number, string]> = [
    [-2.5, 2.2, -2.0, 0xe84848, 'Near Reference Sphere (2.0m)'],
    [2.8, 2.5, -5.0, 0x34c77b, 'Mid Reference Sphere (5.0m)'],
    [-3.1, 2.8, -12.0, 0x3a82f6, 'Mid-Far Reference Sphere (12.0m)'],
    [3.2, 2.9, -16.0, 0xf2c830, 'Far Reference Sphere (16.0m)'],
  ];
  sphereDefs.forEach(([sx, sy, sz, hex, lbl], idx) => {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(0.22 + idx * 0.07, 24, 24),
      new THREE.MeshStandardMaterial({ color: hex, roughness: 0.25, metalness: 0.2 })
    );
    m.position.set(sx, sy, sz);
    m.userData.label = lbl;
    scene.add(m);
    depthSpheres.push({ mesh: m, baseY: sy, phase: idx * 1.4 });
  });

  return {
    scene,
    metadata: SCENE_CATALOG.calibration,
    obstacles,
    update: (elapsed) => {
      prismMesh.rotation.y = elapsed * 0.55;
      outerRing.rotation.y = elapsed * 0.38;
      innerRing.rotation.x = elapsed * 0.52;
      for (const s of depthSpheres) {
        s.mesh.position.y = s.baseY + Math.sin(elapsed * 1.15 + s.phase) * 0.1;
      }
    },
    dispose: () => disposeSceneResources(scene),
  };
}

export function buildPresetScene(id: Exclude<SceneId, 'custom'>): BuiltScene {
  switch (id) {
    case 'courtyard':
      return buildCourtyardScene();
    case 'glasshouse':
      return buildGlasshouseScene();
    case 'calibration':
      return buildCalibrationRangeScene();
    case 'forest':
      return buildRedwoodForestScene();
    case 'zenstudio':
      return buildZenStudyScene();
    case 'harbor':
      return buildMediterraneanHarborScene();
  }
}

/**
 * Loads a user-provided `.glb`/`.gltf` 3D scene OR a 360° equirectangular panorama
 * from either a local File / Blob or an external URL routed safely through `/api/asset-proxy`.
 */
export async function buildCustomAssetScene(source: {
  kind: 'glb' | 'panorama';
  url: string;
  name: string;
}): Promise<BuiltScene> {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0e14);

  const hemi = new THREE.HemisphereLight(0xf2f7ff, 0x2b303a, 1.1);
  scene.add(hemi);
  const dir1 = new THREE.DirectionalLight(0xffffff, 1.35);
  dir1.position.set(8, 14, 10);
  scene.add(dir1);
  const dir2 = new THREE.DirectionalLight(0x9bc4f5, 0.55);
  dir2.position.set(-10, 8, -10);
  scene.add(dir2);

  let spawnPos = { x: 0, y: 1.68, z: 4.5 };

  if (source.kind === 'panorama') {
    const tex = await new Promise<THREE.Texture>((resolve, reject) => {
      const loader = new THREE.TextureLoader();
      loader.setCrossOrigin('anonymous');
      loader.load(source.url, resolve, undefined, () =>
        reject(new Error('Failed to decode 360° panorama image'))
      );
    });
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.mapping = THREE.EquirectangularReflectionMapping;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(18, 64, 40),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide })
    );
    dome.scale.set(-1, 1, 1);
    dome.userData.label = `360° Panorama: ${source.name}`;
    scene.add(dome);
    spawnPos = { x: 0, y: 0, z: 0.01 };

    return {
      scene,
      metadata: {
        id: 'custom',
        name: source.name,
        subtitle: 'Custom 360° Equirectangular Panorama',
        spawnPos,
        spawnYaw: 0,
        spawnPitch: 0,
        bounds: { minX: -12, maxX: 12, minZ: -12, maxZ: 12, minY: -6, maxY: 6 },
      },
      obstacles: [],
      update: () => {},
      dispose: () => disposeSceneResources(scene),
    };
  }

  // GLB / GLTF 3D model
  const loader = new GLTFLoader();
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.load(source.url, resolve, undefined, (err) =>
      reject(new Error(err instanceof Error ? err.message : 'Failed to parse GLB/GLTF scene'))
    );
  });

  const root = gltf.scene;
  // Auto-normalize scale & center onto a human-scale navigable floor
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const targetSpan = 9.0;
  const scale = targetSpan / maxDim;
  root.scale.setScalar(scale);
  root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  tagLabel(root, source.name);
  scene.add(root);

  // Subtle dark calibrated floor below custom model
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 36),
    new THREE.MeshStandardMaterial({
      map: createMetricFloorTexture(),
      roughness: 0.65,
      metalness: 0.15,
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.01;
  floor.userData.label = 'Studio Reference Floor';
  scene.add(floor);

  return {
    scene,
    metadata: {
      id: 'custom',
      name: source.name,
      subtitle: 'Custom GLB / GLTF 3D Scene',
      spawnPos: { x: 0, y: 1.68, z: 6.2 },
      spawnYaw: 0,
      spawnPitch: -0.05,
      bounds: { minX: -14, maxX: 14, minZ: -14, maxZ: 14, minY: 0.6, maxY: 9.0 },
    },
    obstacles: [],
    update: () => {},
    dispose: () => disposeSceneResources(scene),
  };
}

export function detectCustomAssetKind(nameOrUrl: string): 'glb' | 'panorama' {
  const lower = nameOrUrl.toLowerCase().split('?')[0];
  if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
    return 'glb';
  }
  return 'panorama';
}
