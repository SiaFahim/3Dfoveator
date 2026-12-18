import { describe, expect, it } from 'vitest';
import {
  generateAdaptiveTargets,
  getHeldOutTestTargets,
  getInitialCalibrationTargets,
  predictGaze,
  trimClusterOutliersMAD,
  UnifiedCalibrationSession,
  type TargetCluster,
} from '../gaze/calibration';
import { extractGazeFeatures, GAZE_FEATURE_DIM, type Landmark3D } from '../gaze/faceFeatures';
import { GazeStabilizer } from '../gaze/oneEuro';

/**
 * Generates synthetic 478 MediaPipe landmarks with configurable iris gaze offset,
 * head roll angle, and upper-eyelid droop to test biological feature invariance!
 */
function makeSyntheticFace(params: {
  irisOffX: number;
  irisOffY: number;
  rollRad?: number;
  eyelidDroop?: number;
}) {
  const pts: Landmark3D[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  const roll = params.rollRad ?? 0;
  const droop = params.eyelidDroop ?? 0;
  const cx = 0.5;
  const cy = 0.5;
  const cos = Math.cos(roll);
  const sin = Math.sin(roll);

  const rot = (x: number, y: number): Landmark3D => ({
    x: cx + x * cos - y * sin,
    y: cy + x * sin + y * cos,
    z: 0,
  });

  // Rigid canthi (left outer 33, left inner 133, right inner 362, right outer 263)
  pts[33] = rot(-0.14, 0);
  pts[133] = rot(-0.06, 0);
  pts[362] = rot(0.06, 0);
  pts[263] = rot(0.14, 0);

  // Eyelids (droop moves upper lids 159/386 downward, must NOT affect vertical iris vector!)
  pts[159] = rot(-0.1, -0.024 + droop);
  pts[145] = rot(-0.1, 0.024);
  pts[386] = rot(0.1, -0.024 + droop);
  pts[374] = rot(0.1, 0.024);

  // Nose tip
  pts[1] = rot(0, 0.08);

  // Irises (468..472 left, 473..477 right)
  const eyeW = 0.08;
  const lx = -0.1 + params.irisOffX * eyeW;
  const ly = params.irisOffY * eyeW;
  const rx = 0.1 + params.irisOffX * eyeW;
  const ry = params.irisOffY * eyeW;
  for (let i = 468; i <= 472; i++) pts[i] = rot(lx, ly);
  for (let i = 473; i <= 477; i++) pts[i] = rot(rx, ry);

  return { faceLandmarks: [pts] };
}

/**
 * Realistic nonlinear webcam eye-to-screen physics simulator for calibration benchmarks.
 */
function synthesizeFeaturesForTarget(
  tx: number,
  ty: number,
  noiseSeed: number,
  includeOutlier = false
): number[] {
  let s = noiseSeed >>> 0;
  const randn = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    const u1 = Math.max(1e-6, s / 0xffffffff);
    s = (s * 1664525 + 1013904223) >>> 0;
    const u2 = s / 0xffffffff;
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };

  const nx = tx - 0.5;
  const ny = ty - 0.5;
  // Smooth nonlinear optical & corneal warp + subtle quadrant distortion
  const localWarpX = 0.04 * Math.sin(nx * 4.5) * Math.cos(ny * 3.0);
  const localWarpY = 0.045 * Math.sin(ny * 4.2) + 0.03 * nx * ny;
  const irisX = (nx + localWarpX) * 0.36 + randn() * 0.004 + (includeOutlier ? 0.22 : 0);
  const irisY = (ny + localWarpY) * 0.32 + randn() * 0.004 + (includeOutlier ? -0.19 : 0);
  const yaw = nx * 0.14 + randn() * 0.005;
  const pitch = ny * 0.1 + randn() * 0.005;
  const faceX = 0.02 + randn() * 0.003;
  const faceY = -0.01 + randn() * 0.003;
  const faceScale = 0.28 + randn() * 0.002;
  const lookH = nx * 0.72 + randn() * 0.015;
  const lookV = ny * 0.68 + randn() * 0.015;

  return [
    irisX,
    irisY,
    0.01 * nx + randn() * 0.002,
    0.01 * ny + randn() * 0.002,
    yaw,
    pitch,
    faceX,
    faceY,
    faceScale,
    lookH,
    lookV,
    irisX * yaw,
    irisY * pitch,
    irisX * irisY,
    irisX * irisX,
    irisY * irisY,
    yaw * faceX,
    pitch * faceY,
  ];
}

describe('Webcam Eye Features, One-Euro Stabilizer & Dual Calibration Benchmarks', () => {
  it('extracts binocular canthal iris vectors invariant to head roll AND eyelid droop', () => {
    const base = extractGazeFeatures(
      makeSyntheticFace({ irisOffX: 0.22, irisOffY: -0.14, rollRad: 0, eyelidDroop: 0 }),
      100
    )!;
    const rolledAndDrooped = extractGazeFeatures(
      makeSyntheticFace({
        irisOffX: 0.22,
        irisOffY: -0.14,
        rollRad: (18 * Math.PI) / 180,
        eyelidDroop: 0.016,
      }),
      133
    )!;

    expect(base.features.length).toBe(GAZE_FEATURE_DIM);
    expect(rolledAndDrooped.features[0]).toBeCloseTo(base.features[0], 4);
    expect(rolledAndDrooped.features[1]).toBeCloseTo(base.features[1], 4);
  });

  it('suppresses blinks, rejects single-frame spikes, and tracks confirmed fast saccades', () => {
    const stab = new GazeStabilizer({ spikeThreshold: 0.25, blinkRecoveryMs: 100 });
    let out = stab.update({ x: 0.3, y: 0.3 }, 0, false);
    out = stab.update({ x: 0.3, y: 0.3 }, 33, false);
    expect(out.x).toBeCloseTo(0.3, 3);

    // Isolated 1-frame spike must be ignored
    const spiked = stab.update({ x: 0.85, y: 0.85 }, 66, false);
    expect(spiked.x).toBeCloseTo(0.3, 2);

    // Returning next frame keeps stability
    const back = stab.update({ x: 0.31, y: 0.3 }, 99, false);
    expect(back.x).toBeLessThan(0.35);

    // Blink holds last valid position
    const blinked = stab.update({ x: 0.65, y: 0.9 }, 132, true);
    expect(blinked.x).toBeLessThan(0.35);

    // Confirmed 2-frame saccade after blink recovery smoothly moves toward target
    stab.update({ x: 0.78, y: 0.72 }, 260, false);
    const saccade = stab.update({ x: 0.78, y: 0.72 }, 293, false);
    expect(saccade.x).toBeGreaterThan(0.45);
  });

  it('trims MAD outliers cleanly and runs full 3-Pass Closed-Loop Calibration with < 2° verified error', () => {
    const noisyCluster: number[][] = [];
    for (let i = 0; i < 20; i++) {
      noisyCluster.push(synthesizeFeaturesForTarget(0.5, 0.5, 100 + i, i < 3));
    }
    const trimmed = trimClusterOutliersMAD(noisyCluster, 2.5);
    expect(trimmed.length).toBeLessThan(noisyCluster.length);
    expect(trimmed.length).toBeGreaterThanOrEqual(14);

    const session = new UnifiedCalibrationSession();
    const makeClusters = (
      targets: ReturnType<typeof getInitialCalibrationTargets>,
      seedOffset: number
    ): TargetCluster[] =>
      targets.map((t, idx) => ({
        id: t.id,
        targetX: t.x,
        targetY: t.y,
        samples: Array.from({ length: 18 }, (_, k) =>
          synthesizeFeaturesForTarget(t.x, t.y, seedOffset + idx * 97 + k, k === 0)
        ),
      }));

    // Pass 1: 9 targets -> fit -> verify on 5 independent held-out cyan targets
    session.addTrainingClusters(makeClusters(getInitialCalibrationTargets(), 1000));
    const m1 = session.refit(1, false)!;
    const testClusters = makeClusters(getHeldOutTestTargets(), 5000);
    const v1 = session.verifyAndSelectBest(m1, testClusters, 1440, 900, 62);
    expect(v1.report.vectors.length).toBe(5);
    expect(v1.report.meanErrorDeg).toBeLessThan(2.5);

    // Pass 2: 6 adaptive refinement targets focused on highest-error zones + auto-validated RBF
    const adapt2 = generateAdaptiveTargets(v1.report, 2);
    expect(adapt2.length).toBe(6);
    session.addTrainingClusters(makeClusters(adapt2, 9000));
    const m2 = session.refit(2, true)!;
    const v2 = session.verifyAndSelectBest(m2, testClusters, 1440, 900, 62);

    // Strictly retains best verified model across passes
    const best = session.getBestReport()!;
    expect(best.meanErrorPx).toBeLessThanOrEqual(Math.min(v1.report.meanErrorPx, v2.report.meanErrorPx) + 1e-6);
    expect(best.meanErrorDeg).toBeLessThan(2.0);
  });

  it('fills 24-zone balanced Free-Flow Pointer+Gaze Co-Calibration and seeds 3-Pass verifier', () => {
    const session = new UnifiedCalibrationSession();
    let seed = 700;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 6; c++) {
        const px = (c + 0.5) / 6;
        const py = (r + 0.5) / 4;
        for (let k = 0; k < 5; k++) {
          const feat = synthesizeFeaturesForTarget(px, py, seed++);
          session.ingestCoCalibrationSample(px, py, feat);
        }
      }
    }

    expect(session.getSummary().coCalZonesCovered).toBe(24);
    const model = session.refit(1, true)!;
    expect(model).not.toBeNull();

    const pred = predictGaze(model, synthesizeFeaturesForTarget(0.25, 0.75, 99999));
    expect(Math.hypot(pred.x - 0.25, pred.y - 0.75)).toBeLessThan(0.06);
  });
});
