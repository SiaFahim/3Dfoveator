import { useEffect, useRef } from 'react';
import type {
  CalibrationModelSummary,
  CurvatureMode,
  MemoryMode,
  SimulationConfig,
  StereoSplitArrangement,
  ViewMode,
} from '../types';
import { attachToolbarRovingFallback } from './platform';
import type { WebcamStatus } from '../gaze/webcamTracker';

interface ControlDockProps {
  config: SimulationConfig;
  webcamStatus: WebcamStatus;
  calSummary: CalibrationModelSummary;
  coCalActive: boolean;
  onSetViewMode: (mode: ViewMode) => void;
  onSetStereoArrangement: (arr: StereoSplitArrangement) => void;
  onToggleCurvature: (target: Exclude<CurvatureMode, 'flat'>) => void;
  onToggleMemory: () => void;
  onSetMemoryMode: (mode: MemoryMode) => void;
  onResetMemory: () => void;
  onToggleWebcamGaze: () => void;
  onOpenCalibration: () => void;
  onToggleCoCalibration: () => void;
  onTogglePointerLock: () => void;
  onResetPov: () => void;
}

const VIEW_MODES: Array<{ id: ViewMode; label: string }> = [
  { id: 'binocular', label: 'Binocular' },
  { id: 'stereo-split', label: 'Stereo L|R' },
  { id: 'anaglyph', label: 'Anaglyph' },
  { id: 'memory-map', label: 'Acuity Map' },
  { id: 'split-compare', label: 'Split' },
  { id: 'raw', label: 'Raw' },
];

const STEREO_ARRANGEMENTS: Array<{ id: StereoSplitArrangement; label: string }> = [
  { id: 'parallel', label: 'Parallel' },
  { id: 'cross-eye', label: 'Cross-Eye' },
  { id: 'vr-preview', label: 'VR Lens' },
];

export function ControlDock({
  config,
  webcamStatus,
  calSummary,
  coCalActive,
  onSetViewMode,
  onSetStereoArrangement,
  onToggleCurvature,
  onToggleMemory,
  onSetMemoryMode,
  onResetMemory,
  onToggleWebcamGaze,
  onOpenCalibration,
  onToggleCoCalibration,
  onTogglePointerLock,
  onResetPov,
}: ControlDockProps) {
  const toolbarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = toolbarRef.current;
    if (!el) return;
    return attachToolbarRovingFallback(el);
  }, []);

  return (
    <div className="bottom-dock-wrap">
      <div className="sub-bar-row">
        {config.viewMode === 'stereo-split' && (
          <div className="glass-capsule" role="group" aria-label="Stereo split arrangement">
            <span className="telemetry-label" style={{ paddingInline: '4px' }}>
              STEREO LAYOUT
            </span>
            {STEREO_ARRANGEMENTS.map((arr) => (
              <button
                key={arr.id}
                type="button"
                className="opt-btn is-compact"
                aria-pressed={config.stereoArrangement === arr.id}
                onClick={() => onSetStereoArrangement(arr.id)}
              >
                {arr.label}
              </button>
            ))}
          </div>
        )}

        <div className="nav-hint-pill">
          WASD Walk · Drag / Lock Turn Head · Pointer Moves Fovea · Hold Space Raw
          {calSummary.verifiedMeanErrorDeg !== null
            ? ` · Eye Cal ±${calSummary.verifiedMeanErrorDeg.toFixed(2)}°`
            : ''}
        </div>
      </div>

      <div
        ref={toolbarRef}
        role="toolbar"
        aria-label="Primary optical instrumentation dock"
        aria-controls="stereo-viewport-canvas"
        className="glass-capsule dock-toolbar"
        {...({ focusgroup: 'toolbar wrap' } as Record<string, string>)}
      >
        <div className="toolbar-group" role="group" aria-label="Stereo and analytical view modes">
          {VIEW_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className="opt-btn"
              aria-pressed={config.viewMode === m.id}
              onClick={() => onSetViewMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>

        <span className="toolbar-sep" role="separator" aria-orientation="vertical" />

        <div className="toolbar-group" role="group" aria-label="Dual screen curvature">
          <button
            type="button"
            className="opt-btn"
            aria-pressed={config.curvatureMode === 'concave'}
            onClick={() => onToggleCurvature('concave')}
            title="Concave Dome asinh wrap-around curvature (C)"
          >
            Concave <span className="kbd-hint">C</span>
          </button>
          <button
            type="button"
            className="opt-btn"
            aria-pressed={config.curvatureMode === 'retinal'}
            onClick={() => onToggleCurvature('retinal')}
            title="Retinal / V1 cortical magnification curvature (V)"
          >
            Retinal V1 <span className="kbd-hint">V</span>
          </button>
        </div>

        <span className="toolbar-sep" role="separator" aria-orientation="vertical" />

        <div className="toolbar-group" role="group" aria-label="Perceptual 3D scene memory">
          <button
            type="button"
            className="opt-btn"
            aria-pressed={config.memoryEnabled}
            onClick={onToggleMemory}
            title="Toggle trans-saccadic 3D perceptual scene memory (M)"
          >
            Memory <span className="kbd-hint">M</span>
          </button>
          <button
            type="button"
            className="opt-btn is-compact"
            aria-pressed={config.memoryMode === 'world-anchored'}
            onClick={() =>
              onSetMemoryMode(
                config.memoryMode === 'world-anchored' ? 'pov-locked' : 'world-anchored'
              )
            }
            title="Toggle 3D World-Anchored vs Strict POV-Locked memory reprojection"
          >
            {config.memoryMode === 'world-anchored' ? '3D World' : 'POV Strict'}
          </button>
          <button
            type="button"
            className="opt-btn is-compact"
            onClick={onResetMemory}
            title="Clear perceptual scene memory (R)"
          >
            Reset <span className="kbd-hint">R</span>
          </button>
        </div>

        <span className="toolbar-sep" role="separator" aria-orientation="vertical" />

        <div className="toolbar-group" role="group" aria-label="Webcam eye gaze and calibration">
          <button
            type="button"
            className="opt-btn is-cyan"
            aria-pressed={config.gazeSource === 'webcam'}
            onClick={onToggleWebcamGaze}
            title="Enable MacBook Pro HD webcam MediaPipe eye tracking"
          >
            {webcamStatus === 'starting' ? 'Camera…' : 'Eye Gaze'}
          </button>
          <button
            type="button"
            className="opt-btn is-compact"
            onClick={onOpenCalibration}
            title="Launch Closed-Loop 3-Pass Calibration (Collect -> Verify -> Refine)"
          >
            3-Pass Cal
          </button>
          <button
            type="button"
            className="opt-btn is-cyan is-compact"
            aria-pressed={coCalActive}
            onClick={onToggleCoCalibration}
            title="Toggle Free-Flow Pointer + Gaze Co-Calibration over live 3D scene (T)"
          >
            Co-Cal <span className="kbd-hint">T</span>
          </button>
        </div>

        <span className="toolbar-sep" role="separator" aria-orientation="vertical" />

        <div className="toolbar-group" role="group" aria-label="First-person camera controls">
          <button
            type="button"
            className="opt-btn is-compact"
            aria-pressed={config.pointerLockLook}
            onClick={onTogglePointerLock}
            title="Toggle Pointer-Lock FPS head look (Esc to unlock)"
          >
            FPS Look
          </button>
          <button
            type="button"
            className="opt-btn is-compact"
            onClick={onResetPov}
            title="Return observer to scene origin"
          >
            Origin
          </button>
        </div>
      </div>
    </div>
  );
}
