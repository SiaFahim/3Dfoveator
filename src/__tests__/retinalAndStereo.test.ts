import { describe, expect, it } from 'vitest';
import {
  applyRetinalColorModel,
  combineRetinalAndDofLod,
  computeAccommodationLod,
  computeAsymmetricStereoFrustum,
  computeBandwidthTelemetry,
  computeBinocularDisparityDeg,
  computeVergenceAngleDeg,
  corticalMagnification,
  LMS_TO_RGB,
  opponentConeGains,
  retinalEccentricityLod,
  RGB_TO_LMS,
  stepAccommodation,
} from '../optics/retinalMath';

describe('Stereo Vergence, Disparity & Asymmetric Off-Axis Frustum', () => {
  it('computes accurate human vergence angles at 63mm IPD', () => {
    const v1m = computeVergenceAngleDeg(63, 1.0);
    const v3m = computeVergenceAngleDeg(63, 3.0);
    const v20m = computeVergenceAngleDeg(63, 20.0);
    // 2 * atan(0.063 / 2) in deg ~= 3.608 deg
    expect(v1m).toBeCloseTo(3.608, 2);
    expect(v3m).toBeCloseTo(1.203, 2);
    expect(v20m).toBeCloseTo(0.1805, 3);
    expect(v1m).toBeGreaterThan(v3m);
    expect(v3m).toBeGreaterThan(v20m);
  });

  it('produces zero disparity at fixation, crossed (+) in foreground, uncrossed (-) in background', () => {
    expect(computeBinocularDisparityDeg(63, 3.0, 3.0)).toBeCloseTo(0, 6);
    expect(computeBinocularDisparityDeg(63, 3.0, 1.5)).toBeGreaterThan(0);
    expect(computeBinocularDisparityDeg(63, 3.0, 10.0)).toBeLessThan(0);
  });

  it('projects a point on the convergence plane to identical NDC X in left and right asymmetric frustums', () => {
    const ipdMm = 63;
    const conv = 3.5;
    const near = 0.12;
    const far = 120;
    const fovDeg = 60;
    const aspect = 16 / 9;

    const leftF = computeAsymmetricStereoFrustum({
      eye: 'left',
      ipdMm,
      fovDeg,
      aspect,
      near,
      far,
      convergenceM: conv,
    });
    const rightF = computeAsymmetricStereoFrustum({
      eye: 'right',
      ipdMm,
      fovDeg,
      aspect,
      near,
      far,
      convergenceM: conv,
    });

    const projectX = (
      worldX: number,
      worldZ: number,
      f: ReturnType<typeof computeAsymmetricStereoFrustum>
    ) => {
      const eyeX = worldX - f.eyeOffsetX;
      const z = -worldZ; // positive depth
      const xNear = (eyeX * f.near) / z;
      return (2 * xNear - (f.left + f.right)) / (f.right - f.left);
    };

    // Any point at depth = conv has EXACT zero horizontal disparity between eyes!
    expect(projectX(0.45, -conv, leftF)).toBeCloseTo(projectX(0.45, -conv, rightF), 6);
    expect(projectX(-0.9, -conv, leftF)).toBeCloseTo(projectX(-0.9, -conv, rightF), 6);

    // Foreground point (depth < conv) has crossed disparity (x_left > x_right)
    expect(projectX(0, -1.5, leftF)).toBeGreaterThan(projectX(0, -1.5, rightF));
    // Background point (depth > conv) has uncrossed disparity (x_left < x_right)
    expect(projectX(0, -10.0, leftF)).toBeLessThan(projectX(0, -10.0, rightF));
  });
});

describe('Retinal Physiology, HPE LMS Cones, Purkinje Shift & Bandwidth Telemetry', () => {
  it('enforces exact D65 RGB <-> LMS invertibility and neutral gray invariance', () => {
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        let sum = 0;
        for (let k = 0; k < 3; k++) sum += RGB_TO_LMS[i][k] * LMS_TO_RGB[k][j];
        expect(sum).toBeCloseTo(i === j ? 1 : 0, 5);
      }
    }

    // Neutral gray must stay neutral across eccentricities (when Purkinje is 0)
    const [r, g, b] = applyRetinalColorModel(0.5, 0.5, 0.5, 25, 1.0, 0.0);
    expect(r).toBeCloseTo(0.5, 4);
    expect(g).toBeCloseTo(0.5, 4);
    expect(b).toBeCloseTo(0.5, 4);
  });

  it('attenuates red-green (L-M) much more steeply than blue-yellow (S-(L+M)/2)', () => {
    const g0 = opponentConeGains(0);
    expect(g0.rgGain).toBeCloseTo(1, 6);
    expect(g0.byGain).toBeCloseTo(1, 6);

    const g15 = opponentConeGains(15);
    expect(g15.rgGain).toBeLessThan(0.25);
    expect(g15.byGain).toBeGreaterThan(0.5);
    expect(g15.byGain).toBeGreaterThan(g15.rgGain * 2);
  });

  it('exhibits scotopic Purkinje rod shift (~498 nm favoring cyan-green over deep red in far periphery)', () => {
    const [rr, rg, rb] = applyRetinalColorModel(1.0, 0.05, 0.05, 42, 1.0, 0.75);
    const [cr, cg, cb] = applyRetinalColorModel(0.05, 0.75, 0.65, 42, 1.0, 0.75);
    const redLuma = 0.2126 * rr + 0.7152 * rg + 0.0722 * rb;
    const cyanLuma = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
    expect(cyanLuma).toBeGreaterThan(redLuma * 2.5);
  });

  it('follows cortical magnification M(e) = M0 / (1 + e / E2) and quadrature DoF fusion', () => {
    expect(corticalMagnification(0, 2.3)).toBeCloseTo(1, 6);
    expect(corticalMagnification(2.3, 2.3)).toBeCloseTo(0.5, 6);
    expect(retinalEccentricityLod(0, 2.3)).toBeCloseTo(0, 6);
    expect(retinalEccentricityLod(2.3, 2.3)).toBeCloseTo(1, 6);

    const dofAtFocus = computeAccommodationLod({
      depthM: 3.0,
      focusM: 3.0,
      pupilMm: 5.5,
      dofStrength: 1.5,
      fovDeg: 60,
      viewportHeightPx: 1080,
    });
    const dofFar = computeAccommodationLod({
      depthM: 15.0,
      focusM: 1.0,
      pupilMm: 5.5,
      dofStrength: 1.5,
      fovDeg: 60,
      viewportHeightPx: 1080,
    });
    expect(dofAtFocus).toBeCloseTo(0, 6);
    expect(dofFar).toBeGreaterThan(2.0);
    expect(combineRetinalAndDofLod(0, dofFar)).toBeCloseTo(dofFar, 5);
    expect(combineRetinalAndDofLod(2, dofFar)).toBeGreaterThan(Math.max(2, dofFar));
  });

  it('accommodates smoothly in diopters (~210ms) and computes realistic bandwidth savings', () => {
    const d1 = stepAccommodation(1.0, 10.0, 0.21, 210);
    // After 1 time constant in diopters (1.0 -> 0.1), diopter ~= 0.1 + 0.9 * e^-1 = 0.431 => d ~= 2.32m
    expect(d1).toBeGreaterThan(2.1);
    expect(d1).toBeLessThan(2.6);

    const bwNoMem = computeBandwidthTelemetry({
      fovDeg: 62,
      aspect: 16 / 9,
      e2Deg: 2.3,
      gazeX: 0.5,
      gazeY: 0.5,
      memoryCoverageRatio: 0,
      memoryEnabled: true,
    });
    const bwWithMem = computeBandwidthTelemetry({
      fovDeg: 62,
      aspect: 16 / 9,
      e2Deg: 2.3,
      gazeX: 0.5,
      gazeY: 0.5,
      memoryCoverageRatio: 0.5,
      memoryEnabled: true,
    });
    const bwRaw = computeBandwidthTelemetry({
      fovDeg: 62,
      aspect: 16 / 9,
      e2Deg: 2.3,
      gazeX: 0.5,
      gazeY: 0.5,
      memoryCoverageRatio: 0,
      memoryEnabled: false,
      rawMode: true,
    });

    expect(bwNoMem.bandwidthSavedPct).toBeGreaterThan(75);
    expect(bwNoMem.bandwidthSavedPct).toBeLessThan(98);
    expect(bwWithMem.bandwidthSavedPct).toBeLessThan(bwNoMem.bandwidthSavedPct);
    expect(bwRaw.bandwidthSavedPct).toBe(0);
    expect(bwRaw.effectiveSamplesPct).toBe(100);
  });
});
