import { CO_CAL_TOTAL_ZONES } from '../gaze/calibration';
import type { Vec2 } from '../types';

interface CoCalibrationHudProps {
  active: boolean;
  zoneCounts: number[];
  zonesCovered: number;
  isSampling: boolean;
  faceDetected: boolean;
  pointerPos: Vec2;
  eyeLockPos: Vec2 | null;
  usedRbf: boolean;
  onLaunchVerify: () => void;
  onStop: () => void;
}

export function CoCalibrationHud({
  active,
  zoneCounts,
  zonesCovered,
  isSampling,
  faceDetected,
  pointerPos,
  eyeLockPos,
  usedRbf,
  onLaunchVerify,
  onStop,
}: CoCalibrationHudProps) {
  if (!active) return null;

  return (
    <>
      <aside className="cocal-hud" aria-label="Pointer and gaze co-calibration status">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '0.72rem',
              fontWeight: 600,
              color: 'var(--cyan-cal)',
            }}
          >
            CO-CALIBRATION (T)
          </span>
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '0.68rem',
              color: isSampling ? '#4fd18b' : 'var(--text-muted)',
            }}
          >
            {!faceDetected ? 'No Face' : isSampling ? '● Sampling' : 'Move & Pause'}
          </span>
        </div>

        <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
          Glide your pointer across 3D objects and pause briefly while following with your eyes.
          {usedRbf ? ' RBF active.' : ''}
        </p>

        <div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.66rem',
              color: 'var(--text-secondary)',
              marginBottom: '5px',
            }}
          >
            <span>24-ZONE COVERAGE</span>
            <span style={{ color: 'var(--cyan-cal)' }}>
              {zonesCovered} / {CO_CAL_TOTAL_ZONES}
            </span>
          </div>
          <div className="cocal-grid" aria-hidden="true">
            {zoneCounts.map((cnt, idx) => (
              <div
                key={idx}
                className={`cocal-cell ${cnt >= 6 ? 'is-filled' : cnt > 0 ? 'is-partial' : ''}`}
              />
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            type="button"
            className="opt-btn is-compact is-cyan"
            style={{ flex: 1 }}
            disabled={zonesCovered < 4}
            onClick={onLaunchVerify}
          >
            Verify in 3-Pass
          </button>
          <button type="button" className="opt-btn is-compact" onClick={onStop}>
            Done
          </button>
        </div>
      </aside>

      {/* Amber pointer target ring */}
      <div
        className="cocal-pointer-ring"
        style={{ left: `${pointerPos.x * 100}%`, top: `${pointerPos.y * 100}%` }}
        aria-hidden="true"
      />

      {/* Translucent cyan eye-lock ring converging smoothly onto the amber pointer */}
      {eyeLockPos && (
        <div
          className="cocal-eye-lock-ring"
          style={{ left: `${eyeLockPos.x * 100}%`, top: `${eyeLockPos.y * 100}%` }}
          aria-hidden="true"
        />
      )}
    </>
  );
}
