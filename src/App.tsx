import { useCallback, useEffect, useRef, useState } from 'react';
import { StereoFoveationEngine } from './engine/stereoEngine';
import {
  CO_CAL_TOTAL_ZONES,
  predictGaze,
  UnifiedCalibrationSession,
  type TrainedGazeModel,
} from './gaze/calibration';
import { WebcamEyeTracker, type WebcamStatus } from './gaze/webcamTracker';
import { detectCustomAssetKind } from './scenes/sceneFactory';
import {
  DEFAULT_CONFIG,
  type CurvatureMode,
  type GazeFeatureSample,
  type MemoryMode,
  type SceneId,
  type SimulationConfig,
  type StereoSplitArrangement,
  type TelemetrySnapshot,
  type Vec2,
  type ViewMode,
} from './types';
import { AssetModal } from './ui/AssetModal';
import { CalibrationOverlay } from './ui/CalibrationOverlay';
import { CoCalibrationHud } from './ui/CoCalibrationHud';
import { ControlDock } from './ui/ControlDock';
import { ReticleOverlay } from './ui/ReticleOverlay';
import { SettingsDrawer } from './ui/SettingsDrawer';
import { ShortcutsModal } from './ui/ShortcutsModal';
import { TelemetryBar } from './ui/TelemetryBar';

const INITIAL_TELEMETRY: TelemetrySnapshot = {
  fps: 60,
  bandwidthSavedPct: 88.5,
  effectiveSamplesPct: 11.5,
  focalDistanceM: 4.2,
  targetDistanceM: 4.2,
  vergenceDeg: 0.86,
  ipdMm: 63,
  memoryCoveragePct: 0,
  activeAnchors: 0,
  hitLabel: 'Twilight Atrium',
  renderFormat: 'RGBA16F',
  curvatureSigned: 0,
  observerPos: { x: 0, y: 1.68, z: 4.4 },
  gazeScreenUV: { x: 0.5, y: 0.5 },
  leftGazeUV: { x: 0.5, y: 0.5 },
  rightGazeUV: { x: 0.5, y: 0.5 },
};

const MOVEMENT_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyQ',
  'KeyE',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight',
]);

export function App() {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<StereoFoveationEngine | null>(null);
  const trackerRef = useRef<WebcamEyeTracker | null>(null);
  const calSessionRef = useRef<UnifiedCalibrationSession>(new UnifiedCalibrationSession());
  const activeModelRef = useRef<TrainedGazeModel | null>(null);

  const [config, setConfig] = useState<SimulationConfig>(DEFAULT_CONFIG);
  const configRef = useRef(config);
  configRef.current = config;

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(INITIAL_TELEMETRY);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [assetModalOpen, setAssetModalOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [calibrationOpen, setCalibrationOpen] = useState(false);
  const [coCalActive, setCoCalActive] = useState(false);
  const coCalActiveRef = useRef(false);
  coCalActiveRef.current = coCalActive;

  const [customSceneName, setCustomSceneName] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [isDraggingHead, setIsDraggingHead] = useState(false);

  // Webcam & Calibration Live State
  const [webcamStatus, setWebcamStatus] = useState<WebcamStatus>('idle');
  const [webcamError, setWebcamError] = useState<string | null>(null);
  const [latestSample, setLatestSample] = useState<GazeFeatureSample | null>(null);
  const [liveEyePos, setLiveEyePos] = useState<Vec2 | null>(null);
  const [calSummary, setCalSummary] = useState(() => calSessionRef.current.getSummary());
  const [coCalZones, setCoCalZones] = useState<number[]>(() =>
    new Array<number>(CO_CAL_TOTAL_ZONES).fill(0)
  );
  const [coCalSampling, setCoCalSampling] = useState(false);

  // Pointer velocity gate state for Free-Flow Pointer + Gaze Co-Calibration
  const pointerPosRef = useRef<Vec2>({ x: 0.5, y: 0.5 });
  const [pointerUiPos, setPointerUiPos] = useState<Vec2>({ x: 0.5, y: 0.5 });
  const lastPointerMoveMsRef = useRef<number>(0);
  const pointerSpeedRef = useRef<number>(0);
  const lastCoCalRefitMsRef = useRef<number>(0);
  const dragStateRef = useRef<{ active: boolean; pointerId: number; lastX: number; lastY: number }>({
    active: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
  });
  const blobUrlRef = useRef<string | null>(null);

  const announce = useCallback((msg: string) => {
    setStatusMessage(msg);
  }, []);

  const patchConfig = useCallback((patch: Partial<SimulationConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  // Initialize WebGL2 Stereo Foveation Engine
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const engine = new StereoFoveationEngine(canvas, (snap) => {
      setTelemetry(snap);
    });
    engineRef.current = engine;
    engine.start();

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        engine.resize(rect.width, rect.height);
      }
    });
    ro.observe(stage);

    const onVisibility = () => {
      engine.setVisibilityPaused(document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Pause WebGL loop if content-visibility skips rendering
    const onCvChange = (ev: Event) => {
      const skipped = Boolean((ev as Event & { skipped?: boolean }).skipped);
      engine.setVisibilityPaused(skipped || document.hidden);
    };
    stage.addEventListener('contentvisibilityautostatechange', onCvChange);

    // Expose safe diagnostic read-only hooks for verification
    (window as unknown as Record<string, unknown>).__FOVEATOR3D__ = {
      getTelemetry: () => engine.getTelemetrySnapshot(),
      setGaze: (nx: number, ny: number) => engine.setGazeNormalizedTopLeft(nx, ny),
      moveStep: (dx: number, dy: number) => engine.fps.applyLookDelta(dx, dy),
    };

    return () => {
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      stage.removeEventListener('contentvisibilityautostatechange', onCvChange);
      engine.dispose();
      engineRef.current = null;
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
      }
    };
  }, []);

  // Sync React config -> WebGL2 Engine
  useEffect(() => {
    engineRef.current?.updateConfig(config);
  }, [config]);

  // Initialize Webcam Eye Tracker Controller (lazy start on demand)
  useEffect(() => {
    const tracker = new WebcamEyeTracker({
      onStatus: (status, err) => {
        setWebcamStatus(status);
        setWebcamError(err ?? null);
      },
      onFrame: ({ sample, timestampMs }) => {
        setLatestSample(sample);
        if (!sample || !sample.faceDetected) {
          setCoCalSampling(false);
          return;
        }

        // 1. Free-Flow Pointer + Gaze Co-Calibration velocity-gated, blink-free sampling
        if (coCalActiveRef.current && !sample.isBlink) {
          const idleMs = performance.now() - lastPointerMoveMsRef.current;
          const isSteady = idleMs >= 135 && pointerSpeedRef.current < 0.09;
          setCoCalSampling(isSteady);

          if (isSteady) {
            const p = pointerPosRef.current;
            const res = calSessionRef.current.ingestCoCalibrationSample(p.x, p.y, sample.features);
            if (res.accepted) {
              setCoCalZones(calSessionRef.current.getCoCalZoneCounts());
              // Background refit every ~350ms once >= 4 zones are covered
              if (res.zonesCovered >= 4 && timestampMs - lastCoCalRefitMsRef.current >= 350) {
                lastCoCalRefitMsRef.current = timestampMs;
                const fitted = calSessionRef.current.refit(1, res.zonesCovered >= 12);
                if (fitted) {
                  activeModelRef.current = fitted;
                  setCalSummary(calSessionRef.current.getSummary());
                }
              }
            }
          }
        } else {
          setCoCalSampling(false);
        }

        // 2. Live eye-gaze inference when calibrated
        const model = activeModelRef.current;
        if (model) {
          const rawPred = predictGaze(model, sample.features);
          const smooth = tracker.stabilizePrediction(rawPred, timestampMs, sample.isBlink);
          setLiveEyePos(smooth);

          if (configRef.current.gazeSource === 'webcam' && !coCalActiveRef.current) {
            engineRef.current?.setGazeNormalizedTopLeft(smooth.x, smooth.y);
          }
        }
      },
    });
    trackerRef.current = tracker;
    return () => {
      tracker.dispose();
      trackerRef.current = null;
    };
  }, []);

  const ensureWebcamRunning = useCallback(async () => {
    const tracker = trackerRef.current;
    if (!tracker) return;
    if (tracker.getStatus().status === 'ready') return;
    await tracker.start();
  }, []);

  const handleToggleWebcamGaze = useCallback(async () => {
    if (configRef.current.gazeSource === 'webcam') {
      patchConfig({ gazeSource: 'pointer' });
      announce('Switched to pointer gaze');
      return;
    }
    try {
      await ensureWebcamRunning();
      if (!activeModelRef.current) {
        setCalibrationOpen(true);
      }
      patchConfig({ gazeSource: 'webcam' });
      announce('Webcam eye gaze enabled');
    } catch {
      patchConfig({ gazeSource: 'pointer' });
    }
  }, [ensureWebcamRunning, patchConfig, announce]);

  const handleToggleCoCalibration = useCallback(async () => {
    if (coCalActiveRef.current) {
      setCoCalActive(false);
      setCoCalSampling(false);
      announce('Pointer + Gaze co-calibration paused');
      return;
    }
    try {
      await ensureWebcamRunning();
      setCoCalActive(true);
      announce('Pointer + Gaze co-calibration started');
    } catch {
      setCalibrationOpen(true);
    }
  }, [ensureWebcamRunning, announce]);

  const handleToggleCurvature = useCallback(
    (target: Exclude<CurvatureMode, 'flat'>) => {
      setConfig((prev) => ({
        ...prev,
        curvatureMode: prev.curvatureMode === target ? 'flat' : target,
      }));
    },
    []
  );

  const handleTogglePointerLock = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (document.pointerLockElement === canvas) {
      document.exitPointerLock();
    } else {
      canvas.requestPointerLock?.();
    }
  }, []);

  // Track pointer lock changes
  useEffect(() => {
    const onPlChange = () => {
      const locked = document.pointerLockElement === canvasRef.current;
      patchConfig({ pointerLockLook: locked });
    };
    document.addEventListener('pointerlockchange', onPlChange);
    return () => document.removeEventListener('pointerlockchange', onPlChange);
  }, [patchConfig]);

  // Global keyboard handler (FPS WASD/Arrows + Optical Hotkeys)
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || assetModalOpen || shortcutsOpen || calibrationOpen) return;

      if (MOVEMENT_KEYS.has(e.code)) {
        engineRef.current?.fps.setKeyState(e.code, true);
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) patchConfig({ rawHold: true });
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      switch (e.key.toLowerCase()) {
        case 'c':
          handleToggleCurvature('concave');
          break;
        case 'v':
          handleToggleCurvature('retinal');
          break;
        case 'm':
          setConfig((prev) => ({ ...prev, memoryEnabled: !prev.memoryEnabled }));
          break;
        case 'r':
          engineRef.current?.resetMemory();
          announce('Scene memory cleared');
          break;
        case 't':
          void handleToggleCoCalibration();
          break;
        case '1':
          patchConfig({ sceneId: 'forest' });
          break;
        case '2':
          patchConfig({ sceneId: 'zenstudio' });
          break;
        case '3':
          patchConfig({ sceneId: 'harbor' });
          break;
        case '4':
          patchConfig({ sceneId: 'courtyard' });
          break;
        case '5':
          patchConfig({ sceneId: 'glasshouse' });
          break;
        case '6':
          patchConfig({ sceneId: 'calibration' });
          break;
        case '?':
          setShortcutsOpen(true);
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (MOVEMENT_KEYS.has(e.code)) {
        engineRef.current?.fps.setKeyState(e.code, false);
      }
      if (e.code === 'Space') {
        patchConfig({ rawHold: false });
      }
    };

    const onBlur = () => {
      engineRef.current?.fps.clearKeys();
      patchConfig({ rawHold: false });
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    assetModalOpen,
    shortcutsOpen,
    calibrationOpen,
    patchConfig,
    handleToggleCurvature,
    handleToggleCoCalibration,
    announce,
  ]);

  // Decoupled Head-Drag Look vs Independent Viewport Fovea Gaze
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      lastX: e.clientX,
      lastY: e.clientY,
    };
    setIsDraggingHead(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    // 1. Pointer-Lock FPS head look
    if (document.pointerLockElement === canvas) {
      engineRef.current?.fps.applyLookDelta(e.movementX, e.movementY, 0.0024);
      // In Pointer-Lock FPS mode without webcam eye gaze, keep fovea centered on optical axis
      if (configRef.current.gazeSource !== 'webcam') {
        engineRef.current?.setGazeNormalizedTopLeft(0.5, 0.5);
      }
      return;
    }

    // 2. Mouse-drag head look (keeps camera rotation cleanly decoupled from normal hover gaze!)
    if (dragStateRef.current.active && dragStateRef.current.pointerId === e.pointerId) {
      const dx = e.clientX - dragStateRef.current.lastX;
      const dy = e.clientY - dragStateRef.current.lastY;
      dragStateRef.current.lastX = e.clientX;
      dragStateRef.current.lastY = e.clientY;
      engineRef.current?.fps.applyLookDelta(dx, dy, 0.003);
      return;
    }

    // 3. Normal pointer hover moves foveal gaze freely without rotating the 3D head/camera!
    const nx = Math.max(0.005, Math.min(0.995, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0.005, Math.min(0.995, (e.clientY - rect.top) / rect.height));
    const now = performance.now();
    const dtSec = Math.max(0.004, (now - lastPointerMoveMsRef.current) * 0.001);
    const dist = Math.hypot(nx - pointerPosRef.current.x, ny - pointerPosRef.current.y);
    pointerSpeedRef.current = pointerSpeedRef.current * 0.55 + (dist / dtSec) * 0.45;
    pointerPosRef.current = { x: nx, y: ny };
    lastPointerMoveMsRef.current = now;

    if (coCalActiveRef.current) {
      setPointerUiPos({ x: nx, y: ny });
    }

    if (configRef.current.gazeSource === 'pointer' || coCalActiveRef.current) {
      engineRef.current?.setGazeNormalizedTopLeft(nx, ny);
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragStateRef.current.active || dragStateRef.current.pointerId !== e.pointerId) return;
    dragStateRef.current.active = false;
    setIsDraggingHead(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
  };

  // Custom .glb / .gltf / 360° Panorama Loading (File, Drag-and-Drop, or SSRF-Safe Proxy URL)
  const loadCustomFile = useCallback(
    async (file: File) => {
      const kind = detectCustomAssetKind(file.name);
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
      }
      const url = URL.createObjectURL(file);
      blobUrlRef.current = url;
      await engineRef.current?.loadCustomScene({ kind, url, name: file.name });
      setCustomSceneName(file.name);
      patchConfig({ sceneId: 'custom' });
      announce(`Loaded ${file.name}`);
    },
    [patchConfig, announce]
  );

  const loadCustomUrl = useCallback(
    async (rawUrl: string) => {
      const kind = detectCustomAssetKind(rawUrl);
      const proxiedUrl = `/api/asset-proxy?url=${encodeURIComponent(rawUrl)}`;
      const parsedName = rawUrl.split('/').pop()?.split('?')[0] || 'Remote Asset';
      // Probe through our SSRF-protected proxy so errors surface cleanly in the dialog
      const probe = await fetch(proxiedUrl);
      if (!probe.ok) {
        let msg = `Proxy rejected URL (HTTP ${probe.status})`;
        try {
          const data = (await probe.json()) as { error?: string };
          if (data.error) msg = data.error;
        } catch {
          // keep fallback
        }
        throw new Error(msg);
      }
      const blob = await probe.blob();
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
      const localUrl = URL.createObjectURL(blob);
      blobUrlRef.current = localUrl;
      await engineRef.current?.loadCustomScene({ kind, url: localUrl, name: parsedName });
      setCustomSceneName(parsedName);
      patchConfig({ sceneId: 'custom' });
      announce(`Loaded remote asset ${parsedName}`);
    },
    [patchConfig, announce]
  );

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void loadCustomFile(file);
    }
  };

  return (
    <main
      className="lab-shell"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={handleDrop}
    >
      <div ref={stageRef} className="viewport-stage">
        <canvas
          ref={canvasRef}
          id="stereo-viewport-canvas"
          className={`stereo-canvas ${isDraggingHead ? 'is-dragging' : ''} ${config.pointerLockLook ? 'is-pointer-locked' : ''}`}
          aria-label="3Dfoveator interactive binocular stereo 3D viewport"
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={handleCanvasPointerUp}
        />
      </div>

      {dragOver && (
        <div className="drop-veil">
          <div className="drop-veil-inner">
            <div className="drop-veil-title">DROP 3D SCENE OR 360° PANORAMA</div>
            <div className="drop-veil-sub">.glb · .gltf · .jpg · .png · .webp</div>
          </div>
        </div>
      )}

      <ReticleOverlay
        config={config}
        telemetry={telemetry}
        onChangeSplitPos={(splitPos) => patchConfig({ splitPos })}
      />

      <TelemetryBar
        sceneId={config.sceneId}
        customSceneName={customSceneName}
        telemetry={telemetry}
        drawerOpen={drawerOpen}
        onSelectScene={(id: Exclude<SceneId, 'custom'>) => {
          patchConfig({ sceneId: id });
          announce(`Switched environment to ${id}`);
        }}
        onOpenAssetModal={() => setAssetModalOpen(true)}
        onToggleDrawer={() => setDrawerOpen((v) => !v)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <SettingsDrawer
        open={drawerOpen}
        config={config}
        onPatchConfig={patchConfig}
        onClose={() => setDrawerOpen(false)}
      />

      <CoCalibrationHud
        active={coCalActive}
        zoneCounts={coCalZones}
        zonesCovered={coCalZones.filter((n) => n > 0).length}
        isSampling={coCalSampling}
        faceDetected={Boolean(latestSample?.faceDetected)}
        pointerPos={pointerUiPos}
        eyeLockPos={liveEyePos}
        usedRbf={calSummary.usedRbf}
        onLaunchVerify={() => {
          setCoCalActive(false);
          setCalibrationOpen(true);
        }}
        onStop={() => setCoCalActive(false)}
      />

      <ControlDock
        config={config}
        webcamStatus={webcamStatus}
        calSummary={calSummary}
        coCalActive={coCalActive}
        onSetViewMode={(viewMode: ViewMode) => patchConfig({ viewMode })}
        onSetStereoArrangement={(stereoArrangement: StereoSplitArrangement) =>
          patchConfig({ stereoArrangement })
        }
        onToggleCurvature={handleToggleCurvature}
        onToggleMemory={() =>
          setConfig((prev) => ({ ...prev, memoryEnabled: !prev.memoryEnabled }))
        }
        onSetMemoryMode={(memoryMode: MemoryMode) => patchConfig({ memoryMode })}
        onResetMemory={() => {
          engineRef.current?.resetMemory();
          announce('Perceptual 3D memory cleared');
        }}
        onToggleWebcamGaze={() => void handleToggleWebcamGaze()}
        onOpenCalibration={() => {
          setCoCalActive(false);
          setCalibrationOpen(true);
        }}
        onToggleCoCalibration={() => void handleToggleCoCalibration()}
        onTogglePointerLock={handleTogglePointerLock}
        onResetPov={() => {
          engineRef.current?.resetView();
          announce('Returned observer to scene origin');
        }}
      />

      <AssetModal
        open={assetModalOpen}
        onClose={() => setAssetModalOpen(false)}
        onLoadFile={loadCustomFile}
        onLoadUrl={loadCustomUrl}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <CalibrationOverlay
        open={calibrationOpen}
        session={calSessionRef.current}
        latestSample={latestSample}
        liveGazePreview={liveEyePos}
        fovDeg={config.fovDeg}
        webcamReady={webcamStatus === 'ready'}
        webcamError={webcamError}
        onEnsureWebcam={ensureWebcamRunning}
        onModelUpdated={(model) => {
          activeModelRef.current = model;
          setCalSummary(calSessionRef.current.getSummary());
          if (model) {
            patchConfig({ gazeSource: 'webcam' });
          }
        }}
        onClose={() => setCalibrationOpen(false)}
      />

      {/* Screen-reader live status region outside toolbar */}
      <p role="status" className="sr-status">
        {statusMessage}
      </p>
    </main>
  );
}

export default App;
