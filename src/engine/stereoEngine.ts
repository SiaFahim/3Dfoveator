import * as THREE from 'three';
import { MAX_MEMORY_ANCHORS, PerceptualSceneMemory } from '../memory/perceptualMemory';
import {
  curvatureModeToTarget,
  screenToSourceUV,
  stepSignedCurvature,
} from '../optics/curvatureMath';
import {
  computeAsymmetricStereoFrustum,
  computeBandwidthTelemetry,
  computeVergenceAngleDeg,
  DEG_TO_RAD,
  RAD_TO_DEG,
  stepAccommodation,
} from '../optics/retinalMath';
import { buildCustomAssetScene, buildPresetScene, type BuiltScene } from '../scenes/sceneFactory';
import {
  DEFAULT_CONFIG,
  type SceneId,
  type SimulationConfig,
  type TelemetrySnapshot,
  type Vec2,
} from '../types';
import {
  FULLSCREEN_VERTEX_GLSL3,
  GAUSSIAN_9TAP_FRAGMENT_GLSL3,
  RETINAL_EYE_FRAGMENT_GLSL3,
  STEREO_COMPOSITE_FRAGMENT_GLSL3,
} from './foveationShaders';
import { FpsObserverController } from './fpsController';

const PYRAMID_LEVELS = 7;

interface EyePyramidPipeline {
  width: number;
  height: number;
  pyr: THREE.WebGLRenderTarget[];
  tempH: THREE.WebGLRenderTarget[];
  foveatedOut: THREE.WebGLRenderTarget;
  dispose: () => void;
}

function createEyePipeline(
  width: number,
  height: number,
  texType: THREE.TextureDataType
): EyePyramidPipeline {
  const w0 = Math.max(64, Math.floor(width));
  const h0 = Math.max(64, Math.floor(height));

  const depthTex = new THREE.DepthTexture(w0, h0);
  depthTex.format = THREE.DepthFormat;
  depthTex.type = THREE.UnsignedIntType;
  depthTex.minFilter = THREE.NearestFilter;
  depthTex.magFilter = THREE.NearestFilter;

  const level0 = new THREE.WebGLRenderTarget(w0, h0, {
    type: texType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: true,
    stencilBuffer: false,
    depthTexture: depthTex,
  });

  const pyr: THREE.WebGLRenderTarget[] = [level0];
  const tempH: THREE.WebGLRenderTarget[] = [];

  let prevW = w0;
  let prevH = h0;
  for (let level = 1; level < PYRAMID_LEVELS; level++) {
    const nextW = Math.max(2, Math.floor(prevW / 2));
    const nextH = Math.max(2, Math.floor(prevH / 2));

    const hTarget = new THREE.WebGLRenderTarget(nextW, prevH, {
      type: texType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    });
    const vTarget = new THREE.WebGLRenderTarget(nextW, nextH, {
      type: texType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    });

    tempH.push(hTarget);
    pyr.push(vTarget);
    prevW = nextW;
    prevH = nextH;
  }

  const foveatedOut = new THREE.WebGLRenderTarget(w0, h0, {
    type: THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false,
  });

  return {
    width: w0,
    height: h0,
    pyr,
    tempH,
    foveatedOut,
    dispose: () => {
      depthTex.dispose();
      pyr.forEach((rt) => rt.dispose());
      tempH.forEach((rt) => rt.dispose());
      foveatedOut.dispose();
    },
  };
}

function makeVec4Array(count: number): THREE.Vector4[] {
  return Array.from({ length: count }, () => new THREE.Vector4());
}

export class StereoFoveationEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly texType: THREE.TextureDataType;
  private readonly renderFormat: 'RGBA16F' | 'RGBA8';

  private config: SimulationConfig = { ...DEFAULT_CONFIG };
  private builtScene: BuiltScene;
  public readonly fps = new FpsObserverController();
  public readonly memory = new PerceptualSceneMemory();

  // Virtual cyclopean + physically offset Left & Right stereo cameras
  private readonly cyclopeanCam = new THREE.PerspectiveCamera(62, 16 / 9, 0.12, 120);
  private readonly leftCam = new THREE.PerspectiveCamera(62, 16 / 9, 0.12, 120);
  private readonly rightCam = new THREE.PerspectiveCamera(62, 16 / 9, 0.12, 120);

  // Post-processing fullscreen scene & materials
  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quadMesh: THREE.Mesh;
  private readonly gaussMat: THREE.RawShaderMaterial;
  private readonly retinalMat: THREE.RawShaderMaterial;
  private readonly stereoCompMat: THREE.RawShaderMaterial;

  private leftPipe: EyePyramidPipeline | null = null;
  private rightPipe: EyePyramidPipeline | null = null;
  private currentPipeMode: 'mono' | 'split' | 'anaglyph' = 'mono';

  // Gaze & Optical Focus State (screen UV: x left->right [0..1], y bottom->top [0..1])
  private gazeScreenUV: Vec2 = { x: 0.5, y: 0.5 };
  private leftGazeUV: Vec2 = { x: 0.5, y: 0.5 };
  private rightGazeUV: Vec2 = { x: 0.5, y: 0.5 };
  private focalDistanceM = 4.2;
  private targetDistanceM = 4.2;
  private vergenceDistanceM = 4.2;
  private hitLabel = 'Observatory Horizon';
  private signedCurvature = 0;

  // Reusable math scratch objects (zero per-frame GC pressure)
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndcScratch = new THREE.Vector2();
  private readonly rightAxis = new THREE.Vector3();
  private readonly hitWorldPos = new THREE.Vector3(0, 1.68, -4);
  private readonly hitWorldNormal = new THREE.Vector3(0, 0, 1);
  private readonly normalMatrix3 = new THREE.Matrix3();
  private readonly invViewProj = new THREE.Matrix4();
  private readonly viewProj = new THREE.Matrix4();
  private readonly projScratch = new THREE.Vector3();
  private readonly memPosRadVecs = makeVec4Array(MAX_MEMORY_ANCHORS);
  private readonly memNormAcVecs = makeVec4Array(MAX_MEMORY_ANCHORS);
  private readonly memViewColVecs = makeVec4Array(MAX_MEMORY_ANCHORS);
  private readonly memMetaVecs = makeVec4Array(MAX_MEMORY_ANCHORS);

  // Lifecycle & Telemetry
  private rafId: number | null = null;
  private running = false;
  private pausedForVisibility = false;
  private lastTimeMs = 0;
  private elapsedSec = 0;
  private fpsAccumFrames = 0;
  private fpsAccumTime = 0;
  private measuredFps = 60;
  private lastTelemetryEmitMs = 0;
  private onTelemetry?: (snap: TelemetrySnapshot) => void;

  private viewportCssW = 1280;
  private viewportCssH = 720;
  private renderW = 1280;
  private renderH = 720;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, onTelemetry?: (snap: TelemetrySnapshot) => void) {
    this.onTelemetry = onTelemetry;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.autoClear = true;
    this.renderer = renderer;

    // Detect linear-light RGBA16F capability with clean RGBA8 fallback
    const gl = renderer.getContext();
    const isWebGL2 = renderer.capabilities.isWebGL2;
    const hasHalfFloatRender =
      isWebGL2 &&
      Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    const hasHalfFloatLinear =
      isWebGL2 &&
      (Boolean(gl.getExtension('OES_texture_half_float_linear')) || true);

    if (hasHalfFloatRender && hasHalfFloatLinear) {
      this.texType = THREE.HalfFloatType;
      this.renderFormat = 'RGBA16F';
    } else {
      this.texType = THREE.UnsignedByteType;
      this.renderFormat = 'RGBA8';
    }

    // Build GLSL ES 3.00 post-processing materials
    this.gaussMat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERTEX_GLSL3,
      fragmentShader: GAUSSIAN_9TAP_FRAGMENT_GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uSource: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
        uDirection: { value: new THREE.Vector2(1, 0) },
      },
    });

    this.retinalMat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERTEX_GLSL3,
      fragmentShader: RETINAL_EYE_FRAGMENT_GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uPyr0: { value: null },
        uPyr1: { value: null },
        uPyr2: { value: null },
        uPyr3: { value: null },
        uPyr4: { value: null },
        uPyr5: { value: null },
        uPyr6: { value: null },
        uDepthTex: { value: null },
        uResolution: { value: new THREE.Vector2(1280, 720) },
        uGazeSrcUV: { value: new THREE.Vector2(0.5, 0.5) },
        uHalfFovDeg: { value: new THREE.Vector2(45, 31) },
        uE2Deg: { value: this.config.e2Deg },
        uNear: { value: 0.12 },
        uFar: { value: 120 },
        uFocusDistM: { value: 4.2 },
        uPupilMm: { value: this.config.pupilMm },
        uDofStrength: { value: this.config.dofStrength },
        uChromaticStr: { value: this.config.chromaticFalloff },
        uPurkinjeStr: { value: this.config.purkinjeStrength },
        uCrowdingStr: { value: this.config.crowdingStrength },
        uSignedCurvature: { value: 0 },
        uSplitPos: { value: 0.5 },
        uRenderMode: { value: 0 },
        uMemoryEnabled: { value: 1 },
        uMemoryMode: { value: 0 },
        uMemCount: { value: 0 },
        uCameraPos: { value: new THREE.Vector3() },
        uInvViewProj: { value: new THREE.Matrix4() },
        uMemPosRad: { value: this.memPosRadVecs },
        uMemNormAcuity: { value: this.memNormAcVecs },
        uMemViewColor: { value: this.memViewColVecs },
        uMemMeta: { value: this.memMetaVecs },
      },
    });

    this.stereoCompMat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERTEX_GLSL3,
      fragmentShader: STEREO_COMPOSITE_FRAGMENT_GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uLeftEye: { value: null },
        uRightEye: { value: null },
        uCompositeMode: { value: 0 },
        uArrangement: { value: 0 },
        uResolution: { value: new THREE.Vector2(1280, 720) },
      },
    });

    this.quadMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.gaussMat);
    this.quadScene.add(this.quadMesh);

    // Load initial curated 3D environment
    this.builtScene = buildPresetScene(
      this.config.sceneId === 'custom' ? 'forest' : this.config.sceneId
    );
    this.fps.applySceneSpawn(this.builtScene.metadata, this.builtScene.obstacles);

    this.resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
  }

  public start(): void {
    if (this.running || this.disposed) return;
    this.running = true;
    this.lastTimeMs = performance.now();
    this.scheduleNextFrame();
  }

  public stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public setVisibilityPaused(paused: boolean): void {
    this.pausedForVisibility = paused;
    if (!paused && this.running && this.rafId === null) {
      this.lastTimeMs = performance.now();
      this.scheduleNextFrame();
    }
  }

  public updateConfig(next: SimulationConfig): void {
    const prevScene = this.config.sceneId;
    const prevMode = this.config.viewMode;
    this.config = { ...next };

    if (next.sceneId !== prevScene && next.sceneId !== 'custom') {
      this.loadPresetScene(next.sceneId);
    }

    if (next.viewMode !== prevMode) {
      this.ensurePipelinesForMode();
    }
  }

  public loadPresetScene(id: Exclude<SceneId, 'custom'>): void {
    this.builtScene.dispose();
    this.builtScene = buildPresetScene(id);
    this.fps.applySceneSpawn(this.builtScene.metadata, this.builtScene.obstacles);
    this.memory.reset();
    this.focalDistanceM = 4.0;
    this.vergenceDistanceM = 4.0;
    this.targetDistanceM = 4.0;
    this.config.sceneId = id;
  }

  public async loadCustomScene(source: {
    kind: 'glb' | 'panorama';
    url: string;
    name: string;
  }): Promise<void> {
    const loaded = await buildCustomAssetScene(source);
    this.builtScene.dispose();
    this.builtScene = loaded;
    this.fps.applySceneSpawn(this.builtScene.metadata, this.builtScene.obstacles);
    this.memory.reset();
    this.focalDistanceM = 5.0;
    this.vergenceDistanceM = 5.0;
    this.targetDistanceM = 5.0;
    this.config.sceneId = 'custom';
  }

  public resetView(): void {
    this.fps.applySceneSpawn(this.builtScene.metadata, this.builtScene.obstacles);
    this.memory.reset();
  }

  public resetMemory(): void {
    this.memory.reset();
  }

  /**
   * Updates gaze position in standard top-left viewport normalized coords:
   * nx in [0..1] (left->right), ny in [0..1] (top->bottom).
   */
  public setGazeNormalizedTopLeft(nx: number, ny: number): void {
    const u = Math.max(0.005, Math.min(0.995, nx));
    const v = Math.max(0.005, Math.min(0.995, 1 - ny));
    this.gazeScreenUV = { x: u, y: v };
  }

  public resize(cssWidth: number, cssHeight: number): void {
    const w = Math.max(320, Math.floor(cssWidth));
    const h = Math.max(240, Math.floor(cssHeight));
    this.viewportCssW = w;
    this.viewportCssH = h;

    // Take full advantage of MacBook Pro Retina (up to 2x DPR)
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);

    this.renderW = Math.floor(w * dpr);
    this.renderH = Math.floor(h * dpr);
    this.ensurePipelinesForMode(true);
  }

  private ensurePipelinesForMode(forceRebuild = false): void {
    const mode: 'mono' | 'split' | 'anaglyph' =
      this.config.viewMode === 'stereo-split'
        ? 'split'
        : this.config.viewMode === 'anaglyph'
          ? 'anaglyph'
          : 'mono';

    const targetW =
      mode === 'split' ? Math.max(128, Math.floor(this.renderW / 2)) : this.renderW;
    const targetH = this.renderH;

    if (
      !forceRebuild &&
      mode === this.currentPipeMode &&
      this.leftPipe &&
      this.leftPipe.width === targetW &&
      this.leftPipe.height === targetH &&
      (mode === 'mono' || this.rightPipe !== null)
    ) {
      return;
    }

    this.leftPipe?.dispose();
    this.rightPipe?.dispose();
    this.leftPipe = createEyePipeline(targetW, targetH, this.texType);
    this.rightPipe = mode === 'mono' ? null : createEyePipeline(targetW, targetH, this.texType);
    this.currentPipeMode = mode;
  }

  private scheduleNextFrame(): void {
    if (!this.running || this.pausedForVisibility || this.disposed) return;
    this.rafId = requestAnimationFrame(this.frameLoop);
  }

  private frameLoop = (nowMs: number): void => {
    this.rafId = null;
    if (!this.running || this.pausedForVisibility || this.disposed) return;

    const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - this.lastTimeMs) * 0.001));
    this.lastTimeMs = nowMs;
    this.elapsedSec += dtSec;

    this.fpsAccumFrames += 1;
    this.fpsAccumTime += dtSec;
    if (this.fpsAccumTime >= 0.35) {
      this.measuredFps = Math.round(this.fpsAccumFrames / this.fpsAccumTime);
      this.fpsAccumFrames = 0;
      this.fpsAccumTime = 0;
    }

    this.stepSimulation(dtSec);
    this.renderFrame();

    if (this.onTelemetry && nowMs - this.lastTelemetryEmitMs >= 80) {
      this.lastTelemetryEmitMs = nowMs;
      this.onTelemetry(this.getTelemetrySnapshot());
    }

    this.scheduleNextFrame();
  };

  private stepSimulation(dtSec: number): void {
    // 1. Animate active 3D environment
    this.builtScene.update(this.elapsedSec, dtSec);

    // 2. Smoothly animate signed screen curvature through flat (0)
    const targetK = curvatureModeToTarget(this.config.curvatureMode);
    this.signedCurvature = stepSignedCurvature(this.signedCurvature, targetK, dtSec);

    // 3. Update first-person observer camera pose
    const eyeAspect =
      this.config.viewMode === 'stereo-split'
        ? Math.max(0.3, (this.viewportCssW * 0.5) / this.viewportCssH)
        : Math.max(0.4, this.viewportCssW / this.viewportCssH);

    this.cyclopeanCam.fov = this.config.fovDeg;
    this.cyclopeanCam.aspect = eyeAspect;
    this.cyclopeanCam.near = 0.12;
    this.cyclopeanCam.far = 120;
    this.cyclopeanCam.updateProjectionMatrix();

    const moveRes = this.fps.update(dtSec, this.cyclopeanCam);

    // 4. Map viewport gaze through active curvature inverse so fovea stays 1:1 locked!
    const localEyeScreenUV = this.getLocalEyeScreenUV();
    const mapped = screenToSourceUV(
      localEyeScreenUV.x,
      localEyeScreenUV.y,
      this.signedCurvature
    );
    const gazeSrcU = THREE.MathUtils.clamp(mapped.u, 0.005, 0.995);
    const gazeSrcV = THREE.MathUtils.clamp(mapped.v, 0.005, 0.995);

    // 5. Cast 3D gaze ray into scene to locate exact 3D fixated object & focal distance
    this.ndcScratch.set(gazeSrcU * 2 - 1, gazeSrcV * 2 - 1);
    this.raycaster.setFromCamera(this.ndcScratch, this.cyclopeanCam);
    const hits = this.raycaster.intersectObjects(this.builtScene.scene.children, true);

    let hitFound = false;
    for (const hit of hits) {
      if (hit.object.userData?.nonInteractive) continue;
      if (hit.distance < 0.18) continue;

      this.hitWorldPos.copy(hit.point);
      this.targetDistanceM = hit.distance;
      this.hitLabel = String(hit.object.userData?.label || '3D Surface');

      if (hit.face) {
        this.normalMatrix3.getNormalMatrix(hit.object.matrixWorld);
        this.hitWorldNormal.copy(hit.face.normal).applyMatrix3(this.normalMatrix3).normalize();
      } else {
        this.hitWorldNormal.copy(this.cyclopeanCam.position).sub(hit.point).normalize();
      }
      hitFound = true;
      break;
    }

    if (!hitFound) {
      this.targetDistanceM = 24.0;
      this.hitWorldPos
        .copy(this.raycaster.ray.origin)
        .addScaledVector(this.raycaster.ray.direction, 24.0);
      this.hitWorldNormal.copy(this.raycaster.ray.direction).negate();
      this.hitLabel = 'Infinity Horizon';
    }

    // 6. Physiological crystalline lens accommodation & binocular vergence (~180-250ms)
    this.focalDistanceM = stepAccommodation(
      this.focalDistanceM,
      this.targetDistanceM,
      dtSec,
      this.config.accommodationMs
    );
    this.vergenceDistanceM = stepAccommodation(
      this.vergenceDistanceM,
      this.targetDistanceM,
      dtSec,
      Math.max(140, this.config.accommodationMs * 0.85)
    );

    // 7. Position physically offset Left & Right stereo cameras & apply off-axis vergence frustums
    this.rightAxis.set(1, 0, 0).applyQuaternion(this.cyclopeanCam.quaternion).normalize();
    const halfIpdM = (this.config.ipdMm * 0.001) * 0.5;

    this.configureStereoEyeCamera(
      this.leftCam,
      'left',
      -halfIpdM,
      eyeAspect
    );
    this.configureStereoEyeCamera(
      this.rightCam,
      'right',
      halfIpdM,
      eyeAspect
    );

    // Project 3D fixated point independently into Left and Right eye viewports
    this.leftGazeUV = this.projectPointToEyeUV(this.hitWorldPos, this.leftCam, {
      x: gazeSrcU,
      y: gazeSrcV,
    });
    this.rightGazeUV = this.projectPointToEyeUV(this.hitWorldPos, this.rightCam, {
      x: gazeSrcU,
      y: gazeSrcV,
    });

    // 8. Update 3D Perceptual Scene Memory
    this.memory.update({
      enabled: this.config.memoryEnabled,
      mode: this.config.memoryMode,
      persistence: this.config.memoryPersistence,
      dtSec,
      elapsedSec: this.elapsedSec,
      hitPos: hitFound
        ? { x: this.hitWorldPos.x, y: this.hitWorldPos.y, z: this.hitWorldPos.z }
        : null,
      hitNormal: {
        x: this.hitWorldNormal.x,
        y: this.hitWorldNormal.y,
        z: this.hitWorldNormal.z,
      },
      observerPos: this.fps.getPositionSnapshot(),
      gazeScreenUV: { x: gazeSrcU, y: gazeSrcV },
      fovDeg: this.config.fovDeg,
      povPositionDelta: moveRes.positionDelta,
      povRotationDelta: moveRes.rotationDelta,
    });
  }

  private getLocalEyeScreenUV(): Vec2 {
    if (this.config.viewMode !== 'stereo-split') {
      return this.gazeScreenUV;
    }
    // Map cursor on either left half or right half into that eye's [0..1] coordinate
    const x = this.gazeScreenUV.x < 0.5
      ? this.gazeScreenUV.x * 2
      : (this.gazeScreenUV.x - 0.5) * 2;
    return {
      x: THREE.MathUtils.clamp(x, 0.01, 0.99),
      y: this.gazeScreenUV.y,
    };
  }

  private configureStereoEyeCamera(
    cam: THREE.PerspectiveCamera,
    eye: 'left' | 'right',
    offsetSignM: number,
    aspect: number
  ): void {
    cam.position.copy(this.cyclopeanCam.position).addScaledVector(this.rightAxis, offsetSignM);
    cam.quaternion.copy(this.cyclopeanCam.quaternion);
    cam.near = this.cyclopeanCam.near;
    cam.far = this.cyclopeanCam.far;
    cam.fov = this.config.fovDeg;
    cam.aspect = aspect;
    cam.updateMatrixWorld(true);

    const frustum = computeAsymmetricStereoFrustum({
      eye,
      ipdMm: this.config.ipdMm,
      fovDeg: this.config.fovDeg,
      aspect,
      near: cam.near,
      far: cam.far,
      convergenceM: this.vergenceDistanceM,
    });
    cam.projectionMatrix.makePerspective(
      frustum.left,
      frustum.right,
      frustum.top,
      frustum.bottom,
      frustum.near,
      frustum.far
    );
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  private projectPointToEyeUV(
    worldPoint: THREE.Vector3,
    cam: THREE.PerspectiveCamera,
    fallback: Vec2
  ): Vec2 {
    this.projScratch.copy(worldPoint).project(cam);
    if (!Number.isFinite(this.projScratch.x) || !Number.isFinite(this.projScratch.y)) {
      return fallback;
    }
    return {
      x: THREE.MathUtils.clamp(this.projScratch.x * 0.5 + 0.5, 0.005, 0.995),
      y: THREE.MathUtils.clamp(this.projScratch.y * 0.5 + 0.5, 0.005, 0.995),
    };
  }

  private buildGaussianPyramid(pipe: EyePyramidPipeline): void {
    this.quadMesh.material = this.gaussMat;

    for (let level = 1; level < PYRAMID_LEVELS; level++) {
      const prev = pipe.pyr[level - 1];
      const hTarget = pipe.tempH[level - 1];
      const vTarget = pipe.pyr[level];

      // Horizontal 9-tap separable pass
      this.gaussMat.uniforms.uSource.value = prev.texture;
      this.gaussMat.uniforms.uTexelSize.value.set(1 / prev.width, 1 / prev.height);
      this.gaussMat.uniforms.uDirection.value.set(1, 0);
      this.renderer.setRenderTarget(hTarget);
      this.renderer.render(this.quadScene, this.quadCam);

      // Vertical 9-tap separable pass
      this.gaussMat.uniforms.uSource.value = hTarget.texture;
      this.gaussMat.uniforms.uTexelSize.value.set(1 / hTarget.width, 1 / hTarget.height);
      this.gaussMat.uniforms.uDirection.value.set(0, 1);
      this.renderer.setRenderTarget(vTarget);
      this.renderer.render(this.quadScene, this.quadCam);
    }
  }

  private renderFoveatedEye(
    pipe: EyePyramidPipeline,
    cam: THREE.PerspectiveCamera,
    gazeSrcUV: Vec2,
    destination: THREE.WebGLRenderTarget | null,
    renderModeInt: number
  ): void {
    // 1. Render 3D scene in linear light to pyramid Level 0 + DepthTexture
    this.renderer.setRenderTarget(pipe.pyr[0]);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.builtScene.scene, cam);

    // 2. Build 7-level linear-light separable 9-tap Gaussian pyramid
    this.buildGaussianPyramid(pipe);

    // 3. Sync packed 3D perceptual memory uniforms
    const packed = this.memory.getPackedUniforms();
    for (let i = 0; i < packed.count; i++) {
      const o = i * 4;
      this.memPosRadVecs[i].set(
        packed.posRad[o],
        packed.posRad[o + 1],
        packed.posRad[o + 2],
        packed.posRad[o + 3]
      );
      this.memNormAcVecs[i].set(
        packed.normAcuity[o],
        packed.normAcuity[o + 1],
        packed.normAcuity[o + 2],
        packed.normAcuity[o + 3]
      );
      this.memViewColVecs[i].set(
        packed.viewColor[o],
        packed.viewColor[o + 1],
        packed.viewColor[o + 2],
        packed.viewColor[o + 3]
      );
      this.memMetaVecs[i].set(
        packed.meta[o],
        packed.meta[o + 1],
        packed.meta[o + 2],
        packed.meta[o + 3]
      );
    }

    // Compute inverse View-Projection for exact 3D world-pos reconstruction in fragment shader
    this.viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.invViewProj.copy(this.viewProj).invert();

    const halfFovV = this.config.fovDeg * 0.5;
    const halfFovH = Math.atan(Math.tan(halfFovV * DEG_TO_RAD) * cam.aspect) * RAD_TO_DEG;

    const u = this.retinalMat.uniforms;
    u.uPyr0.value = pipe.pyr[0].texture;
    u.uPyr1.value = pipe.pyr[1].texture;
    u.uPyr2.value = pipe.pyr[2].texture;
    u.uPyr3.value = pipe.pyr[3].texture;
    u.uPyr4.value = pipe.pyr[4].texture;
    u.uPyr5.value = pipe.pyr[5].texture;
    u.uPyr6.value = pipe.pyr[6].texture;
    u.uDepthTex.value = pipe.pyr[0].depthTexture;
    u.uResolution.value.set(pipe.width, pipe.height);
    u.uGazeSrcUV.value.set(gazeSrcUV.x, gazeSrcUV.y);
    u.uHalfFovDeg.value.set(halfFovH, halfFovV);
    u.uE2Deg.value = this.config.e2Deg;
    u.uNear.value = cam.near;
    u.uFar.value = cam.far;
    u.uFocusDistM.value = this.focalDistanceM;
    u.uPupilMm.value = this.config.pupilMm;
    u.uDofStrength.value = this.config.dofStrength;
    u.uChromaticStr.value = this.config.chromaticFalloff;
    u.uPurkinjeStr.value = this.config.purkinjeStrength;
    u.uCrowdingStr.value = this.config.crowdingStrength;
    u.uSignedCurvature.value = this.signedCurvature;
    u.uSplitPos.value = this.config.splitPos;
    u.uRenderMode.value = renderModeInt;
    u.uMemoryEnabled.value = this.config.memoryEnabled ? 1 : 0;
    u.uMemoryMode.value = this.config.memoryMode === 'pov-locked' ? 1 : 0;
    u.uMemCount.value = this.config.memoryEnabled ? packed.count : 0;
    u.uCameraPos.value.copy(cam.position);
    u.uInvViewProj.value.copy(this.invViewProj);

    this.quadMesh.material = this.retinalMat;
    this.renderer.setRenderTarget(destination);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  private renderFrame(): void {
    this.ensurePipelinesForMode();
    if (!this.leftPipe) return;

    const effectiveRaw = this.config.rawHold || this.config.viewMode === 'raw';

    if (
      (this.config.viewMode === 'stereo-split' || this.config.viewMode === 'anaglyph') &&
      this.rightPipe
    ) {
      const eyeModeInt = effectiveRaw ? 3 : 0;
      this.renderFoveatedEye(
        this.leftPipe,
        this.leftCam,
        this.leftGazeUV,
        this.leftPipe.foveatedOut,
        eyeModeInt
      );
      this.renderFoveatedEye(
        this.rightPipe,
        this.rightCam,
        this.rightGazeUV,
        this.rightPipe.foveatedOut,
        eyeModeInt
      );

      this.stereoCompMat.uniforms.uLeftEye.value = this.leftPipe.foveatedOut.texture;
      this.stereoCompMat.uniforms.uRightEye.value = this.rightPipe.foveatedOut.texture;
      this.stereoCompMat.uniforms.uCompositeMode.value =
        this.config.viewMode === 'anaglyph' ? 1 : 0;
      this.stereoCompMat.uniforms.uArrangement.value =
        this.config.stereoArrangement === 'cross-eye'
          ? 1
          : this.config.stereoArrangement === 'vr-preview'
            ? 2
            : 0;
      this.stereoCompMat.uniforms.uResolution.value.set(this.renderW, this.renderH);

      this.quadMesh.material = this.stereoCompMat;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.quadScene, this.quadCam);
      return;
    }

    // Single-viewport modes: Binocular Fused, 3D Memory & Acuity Map, Split Compare, Raw
    const mapped = screenToSourceUV(
      this.gazeScreenUV.x,
      this.gazeScreenUV.y,
      this.signedCurvature
    );
    const gazeSrc = {
      x: THREE.MathUtils.clamp(mapped.u, 0.005, 0.995),
      y: THREE.MathUtils.clamp(mapped.v, 0.005, 0.995),
    };

    const renderModeInt = effectiveRaw
      ? 3
      : this.config.viewMode === 'memory-map'
        ? 1
        : this.config.viewMode === 'split-compare'
          ? 2
          : 0;

    this.renderFoveatedEye(this.leftPipe, this.cyclopeanCam, gazeSrc, null, renderModeInt);
  }

  public getTelemetrySnapshot(): TelemetrySnapshot {
    const aspect = Math.max(0.4, this.viewportCssW / this.viewportCssH);
    const memRatio = this.config.memoryEnabled ? this.memory.getCoverageRatio() : 0;
    const raw = this.config.rawHold || this.config.viewMode === 'raw';

    const bw = computeBandwidthTelemetry({
      fovDeg: this.config.fovDeg,
      aspect,
      e2Deg: this.config.e2Deg,
      gazeX: this.gazeScreenUV.x,
      gazeY: this.gazeScreenUV.y,
      memoryCoverageRatio: memRatio,
      memoryEnabled: this.config.memoryEnabled,
      dofBlurFraction: Math.min(1, (this.config.pupilMm / 8) * (this.config.dofStrength / 2)),
      rawMode: raw,
    });

    const vergenceDeg = computeVergenceAngleDeg(this.config.ipdMm, this.vergenceDistanceM);

    return {
      fps: this.measuredFps,
      bandwidthSavedPct: bw.bandwidthSavedPct,
      effectiveSamplesPct: bw.effectiveSamplesPct,
      focalDistanceM: this.focalDistanceM,
      targetDistanceM: this.targetDistanceM,
      vergenceDeg,
      ipdMm: this.config.ipdMm,
      memoryCoveragePct: memRatio * 100,
      activeAnchors: this.config.memoryEnabled ? this.memory.getAnchors().length : 0,
      hitLabel: this.hitLabel,
      renderFormat: this.renderFormat,
      curvatureSigned: this.signedCurvature,
      observerPos: this.fps.getPositionSnapshot(),
      gazeScreenUV: { ...this.gazeScreenUV },
      leftGazeUV: { ...this.leftGazeUV },
      rightGazeUV: { ...this.rightGazeUV },
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.builtScene.dispose();
    this.leftPipe?.dispose();
    this.rightPipe?.dispose();
    this.quadMesh.geometry.dispose();
    this.gaussMat.dispose();
    this.retinalMat.dispose();
    this.stereoCompMat.dispose();
    this.renderer.dispose();
  }
}
