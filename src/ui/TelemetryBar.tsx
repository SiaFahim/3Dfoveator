import type { SceneId, TelemetrySnapshot } from '../types';

interface TelemetryBarProps {
  sceneId: SceneId;
  customSceneName: string | null;
  telemetry: TelemetrySnapshot;
  drawerOpen: boolean;
  onSelectScene: (id: Exclude<SceneId, 'custom'>) => void;
  onOpenAssetModal: () => void;
  onToggleDrawer: () => void;
  onOpenShortcuts: () => void;
}

const PRESET_SCENES: Array<{ id: Exclude<SceneId, 'custom'>; label: string; title: string }> = [
  { id: 'forest', label: 'Redwood', title: 'Redwood Forest Clearing & Mountain Stream (1)' },
  { id: 'zenstudio', label: 'Zen Garden', title: 'Sunlit Kyoto Cedar Study & Zen Garden (2)' },
  { id: 'harbor', label: 'Harbor', title: 'Mediterranean Cliffside Harbor & Market (3)' },
  { id: 'courtyard', label: 'Courtyard', title: 'Twilight Neon Courtyard Atrium (4)' },
  { id: 'glasshouse', label: 'Glasshouse', title: 'Botanical Glasshouse Conservatory (5)' },
  { id: 'calibration', label: 'Optical Lab', title: 'Precision 1m/3m/8m/20m Calibration Range (6)' },
];

export function TelemetryBar({
  sceneId,
  customSceneName,
  telemetry,
  drawerOpen,
  onSelectScene,
  onOpenAssetModal,
  onToggleDrawer,
  onOpenShortcuts,
}: TelemetryBarProps) {
  return (
    <header className="top-instrument-bar" aria-label="Optical telemetry and scene controls">
      <div className="glass-capsule">
        <div className="brand-mark">
          <span className="brand-dot" aria-hidden="true" />
          <span className="brand-name">3Dfoveator</span>
          <span className="brand-badge" title="Linear-light render target format">
            {telemetry.renderFormat}
          </span>
        </div>

        <div className="scene-pills" role="group" aria-label="3D Environment">
          {PRESET_SCENES.map((s) => (
            <button
              key={s.id}
              type="button"
              className="opt-btn is-compact is-scene-pill"
              aria-pressed={sceneId === s.id}
              title={s.title}
              onClick={() => onSelectScene(s.id)}
            >
              {s.label}
            </button>
          ))}
          <button
            type="button"
            className="opt-btn is-compact is-scene-pill"
            aria-pressed={sceneId === 'custom'}
            onClick={onOpenAssetModal}
            title="Load custom .glb, .gltf, or 360° panorama"
          >
            {sceneId === 'custom' && customSceneName ? customSceneName.slice(0, 12) : '+ Asset'}
          </button>
        </div>
      </div>

      <div className="glass-capsule telemetry-strip" aria-label="Real-time optical metrics">
        <div className="telemetry-cell is-primary" title="Effective stereo pixel/shading bandwidth saved via biological foveation">
          <span className="telemetry-label">BW Saved</span>
          <span className="telemetry-value is-amber">
            {telemetry.bandwidthSavedPct.toFixed(1)}%
          </span>
        </div>
        <div className="telemetry-cell" title="Accommodated 3D focal distance">
          <span className="telemetry-label">Focus</span>
          <span className="telemetry-value">{telemetry.focalDistanceM.toFixed(2)} m</span>
        </div>
        <div className="telemetry-cell" title="Binocular vergence angle">
          <span className="telemetry-label">Vergence</span>
          <span className="telemetry-value">{telemetry.vergenceDeg.toFixed(2)}°</span>
        </div>
        <div className="telemetry-cell" title="Interpupillary distance">
          <span className="telemetry-label">IPD</span>
          <span className="telemetry-value">{telemetry.ipdMm.toFixed(0)} mm</span>
        </div>
        <div className="telemetry-cell" title="Perceptual 3D scene memory coverage">
          <span className="telemetry-label">Memory</span>
          <span className="telemetry-value">{telemetry.memoryCoveragePct.toFixed(0)}%</span>
        </div>
        <div className="telemetry-cell" title="Real-time WebGL2 frame rate">
          <span className="telemetry-label">FPS</span>
          <span className="telemetry-value">{telemetry.fps}</span>
        </div>
      </div>

      <div className="glass-capsule">
        <span className="telemetry-target-pill" title={`Fixated 3D object: ${telemetry.hitLabel}`}>
          ◎ {telemetry.hitLabel}
        </span>
        <button
          type="button"
          className="opt-btn is-compact"
          aria-pressed={drawerOpen}
          aria-controls="optical-settings-drawer"
          onClick={onToggleDrawer}
        >
          Optics
        </button>
        <button
          type="button"
          className="opt-btn is-compact"
          onClick={onOpenShortcuts}
          aria-label="Keyboard shortcuts and instrument guide"
          title="Keyboard shortcuts (?)"
        >
          ?
        </button>
      </div>
    </header>
  );
}
