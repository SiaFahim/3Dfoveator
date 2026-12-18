import { useRef } from 'react';
import { sourceToScreenUV } from '../optics/curvatureMath';
import type { SimulationConfig, TelemetrySnapshot } from '../types';

interface ReticleOverlayProps {
  config: SimulationConfig;
  telemetry: TelemetrySnapshot;
  onChangeSplitPos: (pos: number) => void;
}

export function ReticleOverlay({ config, telemetry, onChangeSplitPos }: ReticleOverlayProps) {
  const draggingSplitRef = useRef(false);

  const handleSplitPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    draggingSplitRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleSplitPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingSplitRef.current) return;
    e.stopPropagation();
    const nx = Math.max(0.08, Math.min(0.92, e.clientX / Math.max(1, window.innerWidth)));
    onChangeSplitPos(nx);
  };

  const handleSplitPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingSplitRef.current) return;
    e.stopPropagation();
    draggingSplitRef.current = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  // Convert bottom-left UV to top-left CSS percentage
  const mainLeftPct = telemetry.gazeScreenUV.x * 100;
  const mainTopPct = (1 - telemetry.gazeScreenUV.y) * 100;

  // For Dual-Eye Stereo Split, project each eye's independent fovea back through curvature
  const leftScreen = sourceToScreenUV(
    telemetry.leftGazeUV.x,
    telemetry.leftGazeUV.y,
    telemetry.curvatureSigned
  );
  const rightScreen = sourceToScreenUV(
    telemetry.rightGazeUV.x,
    telemetry.rightGazeUV.y,
    telemetry.curvatureSigned
  );

  const isCross = config.stereoArrangement === 'cross-eye';
  const leftHalfX = (isCross ? rightScreen.x : leftScreen.x) * 50;
  const leftHalfY = (1 - (isCross ? rightScreen.y : leftScreen.y)) * 100;
  const rightHalfX = 50 + (isCross ? leftScreen.x : rightScreen.x) * 50;
  const rightHalfY = (1 - (isCross ? leftScreen.y : rightScreen.y)) * 100;

  return (
    <div className="reticle-layer" aria-hidden="true">
      {config.viewMode === 'stereo-split' && (
        <>
          <div className="stereo-eye-tag is-left">
            {isCross ? 'RIGHT EYE (CROSS)' : 'LEFT EYE'} · IPD {config.ipdMm.toFixed(0)}mm
          </div>
          <div className="stereo-eye-tag is-right">
            {isCross ? 'LEFT EYE (CROSS)' : 'RIGHT EYE'} · VERG {telemetry.vergenceDeg.toFixed(2)}°
          </div>

          {config.showReticle && (
            <>
              <div
                className="reticle-ring"
                style={{ left: `${leftHalfX}%`, top: `${leftHalfY}%` }}
              >
                <span className="reticle-dot" />
                <span className="reticle-readout">L {telemetry.focalDistanceM.toFixed(2)}m</span>
              </div>
              <div
                className="reticle-ring"
                style={{ left: `${rightHalfX}%`, top: `${rightHalfY}%` }}
              >
                <span className="reticle-dot" />
                <span className="reticle-readout">R {telemetry.focalDistanceM.toFixed(2)}m</span>
              </div>
            </>
          )}
        </>
      )}

      {config.viewMode !== 'stereo-split' && config.showReticle && (
        <div className="reticle-ring" style={{ left: `${mainLeftPct}%`, top: `${mainTopPct}%` }}>
          <span className="reticle-dot" />
          <span className="reticle-readout">
            {telemetry.focalDistanceM.toFixed(2)}m · {telemetry.vergenceDeg.toFixed(1)}°
          </span>
        </div>
      )}

      {config.viewMode === 'split-compare' && (
        <>
          <div className="split-badge is-raw">RAW FULL-RES 3D (100% BW)</div>
          <div className="split-badge is-fov">
            FOVEATED RETINA ({telemetry.effectiveSamplesPct.toFixed(1)}% BW)
          </div>
          <div
            className="split-handle"
            style={{ left: `${config.splitPos * 100}%` }}
            onPointerDown={handleSplitPointerDown}
            onPointerMove={handleSplitPointerMove}
            onPointerUp={handleSplitPointerUp}
          >
            <div className="split-handle-knob">◂▸</div>
          </div>
        </>
      )}
    </div>
  );
}
