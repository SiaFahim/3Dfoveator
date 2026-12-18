export type SceneId =
  | 'courtyard'
  | 'glasshouse'
  | 'calibration'
  | 'forest'
  | 'zenstudio'
  | 'harbor'
  | 'custom';

export type ViewMode =
  | 'binocular'
  | 'stereo-split'
  | 'anaglyph'
  | 'memory-map'
  | 'split-compare'
  | 'raw';

export type StereoSplitArrangement = 'parallel' | 'cross-eye' | 'vr-preview';

export type CurvatureMode = 'flat' | 'concave' | 'retinal';

export type MemoryMode = 'world-anchored' | 'pov-locked';

export type GazeSource = 'pointer' | 'webcam';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SimulationConfig {
  sceneId: SceneId;
  viewMode: ViewMode;
  stereoArrangement: StereoSplitArrangement;
  curvatureMode: CurvatureMode;
  /** Vertical field of view in degrees (35..90) */
  fovDeg: number;
  /** Interpupillary distance in millimeters (55..75, default 63) */
  ipdMm: number;
  /** Cortical magnification E2 half-resolution eccentricity in degrees (default 2.3) */
  e2Deg: number;
  /** Pupil aperture diameter in millimeters for accommodation DoF (2.0..8.0, default 5.2) */
  pupilMm: number;
  /** Optical DoF strength multiplier (0..2.5, default 1.35) */
  dofStrength: number;
  /** Accommodation & vergence response time constant in ms (180..250, default 210) */
  accommodationMs: number;
  /** Chromatic LMS opponent cone attenuation strength (0..1, default 1.0) */
  chromaticFalloff: number;
  /** Scotopic Purkinje rod shift strength in far periphery (0..1, default 0.55) */
  purkinjeStrength: number;
  /** Bouma's Law world-locked radial crowding strength (0..1, default 0.65) */
  crowdingStrength: number;
  /** Perceptual 3D Scene Memory active toggle */
  memoryEnabled: boolean;
  /** Strict POV-locked vs 3D world-anchored memory reprojection */
  memoryMode: MemoryMode;
  /** Memory decay half-life multiplier (0.5..2.0, default 1.0) */
  memoryPersistence: number;
  /** Split comparison divider position in [0.1, 0.9] */
  splitPos: number;
  /** Show subtle optical foveal reticle */
  showReticle: boolean;
  /** Hold-Space raw override */
  rawHold: boolean;
  /** Pointer-lock FPS look active */
  pointerLockLook: boolean;
  /** Gaze input source */
  gazeSource: GazeSource;
}

export const DEFAULT_CONFIG: SimulationConfig = {
  sceneId: 'forest',
  viewMode: 'binocular',
  stereoArrangement: 'parallel',
  curvatureMode: 'flat',
  fovDeg: 62,
  ipdMm: 63,
  e2Deg: 2.3,
  pupilMm: 5.2,
  dofStrength: 1.35,
  accommodationMs: 210,
  chromaticFalloff: 1.0,
  purkinjeStrength: 0.55,
  crowdingStrength: 0.65,
  memoryEnabled: true,
  memoryMode: 'world-anchored',
  memoryPersistence: 1.0,
  splitPos: 0.5,
  showReticle: true,
  rawHold: false,
  pointerLockLook: false,
  gazeSource: 'pointer',
};

export interface TelemetrySnapshot {
  fps: number;
  bandwidthSavedPct: number;
  effectiveSamplesPct: number;
  focalDistanceM: number;
  targetDistanceM: number;
  vergenceDeg: number;
  ipdMm: number;
  memoryCoveragePct: number;
  activeAnchors: number;
  hitLabel: string;
  renderFormat: 'RGBA16F' | 'RGBA8';
  curvatureSigned: number;
  observerPos: Vec3;
  gazeScreenUV: Vec2;
  leftGazeUV: Vec2;
  rightGazeUV: Vec2;
}

export interface GazeFeatureSample {
  /** 18-dimensional physics-grounded feature vector */
  features: number[];
  /** Timestamp in milliseconds */
  timestamp: number;
  /** True while blinking or in post-blink recovery */
  isBlink: boolean;
  /** Raw blink score [0..1] */
  blinkScore: number;
  /** Eye Aspect Ratio average */
  ear: number;
  /** Head pose yaw/pitch in radians */
  yaw: number;
  pitch: number;
  /** Normalized face center & inter-canthal scale */
  faceX: number;
  faceY: number;
  faceScale: number;
  /** Face detected flag */
  faceDetected: boolean;
}

export interface CalibrationTarget {
  id: string;
  x: number;
  y: number;
  kind: 'train' | 'test' | 'adaptive';
}

export interface CalibrationErrorVector {
  targetX: number;
  targetY: number;
  predX: number;
  predY: number;
  errorPx: number;
  errorDeg: number;
}

export interface VerificationReport {
  passIndex: number;
  meanErrorPx: number;
  medianErrorPx: number;
  maxErrorPx: number;
  meanErrorDeg: number;
  usedRbf: boolean;
  lambdaX: number;
  lambdaY: number;
  vectors: CalibrationErrorVector[];
}

export interface CalibrationModelSummary {
  isCalibrated: boolean;
  passCount: number;
  bestPassIndex: number;
  sampleCount: number;
  targetCount: number;
  coCalZonesCovered: number;
  usedRbf: boolean;
  verifiedMeanErrorPx: number | null;
  verifiedMeanErrorDeg: number | null;
}

export interface SceneMetadata {
  id: SceneId;
  name: string;
  subtitle: string;
  spawnPos: Vec3;
  spawnYaw: number;
  spawnPitch: number;
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    minY: number;
    maxY: number;
  };
}
