import { describe, expect, it } from 'vitest';
import {
  curvatureModeToTarget,
  screenToSourceUV,
  sourceToScreenUV,
  stepSignedCurvature,
} from '../optics/curvatureMath';

describe('Dual Signed Screen Curvature (Concave Dome & Retinal / V1 Map)', () => {
  it('maintains exact 1:1 round-trip invertibility across flat, concave, and retinal modes', () => {
    const ks = [-1.0, -0.5, 0.0, 0.5, 1.0];
    const pts: Array<[number, number]> = [
      [0.5, 0.5],
      [0.32, 0.44],
      [0.71, 0.63],
      [0.22, 0.74],
      [0.78, 0.29],
    ];

    for (const k of ks) {
      for (const [u, v] of pts) {
        const mapped = screenToSourceUV(u, v, k);
        expect(mapped.inside).toBe(true);
        const recovered = sourceToScreenUV(mapped.u, mapped.v, k);
        expect(recovered.x).toBeCloseTo(u, 4);
        expect(recovered.y).toBeCloseTo(v, 4);
      }
    }
  });

  it('magnifies the central foveal region in Retinal / V1 mode (k = +1) and compresses periphery', () => {
    const centerA = screenToSourceUV(0.5, 0.5, 1.0);
    const centerB = screenToSourceUV(0.55, 0.5, 1.0);
    const edgeA = screenToSourceUV(0.8, 0.5, 1.0);
    const edgeB = screenToSourceUV(0.85, 0.5, 1.0);

    const dSrcCenter = Math.abs(centerB.u - centerA.u);
    const dSrcEdge = Math.abs(edgeB.u - edgeA.u);
    // Smaller source step per screen step near center = higher foveal magnification!
    expect(dSrcCenter).toBeLessThan(0.05);
    expect(dSrcEdge).toBeGreaterThan(dSrcCenter);
  });

  it('curves Concave Dome (k = -1) with flared peripheral corners and smooth transition through flat', () => {
    // At top-center vs top-corner, concave cup bows inward in center -> center hits top border earlier
    const topCenter = screenToSourceUV(0.5, 0.94, -1.0);
    const topCorner = screenToSourceUV(0.92, 0.94, -1.0);
    expect(topCenter.v).toBeGreaterThan(topCorner.v);

    // Smoothly animates from Concave (-1) through Flat (0) to Retinal (+1)
    let k = curvatureModeToTarget('concave');
    const target = curvatureModeToTarget('retinal');
    let crossedZero = false;
    for (let i = 0; i < 60; i++) {
      const prev = k;
      k = stepSignedCurvature(k, target, 0.016);
      if (prev < 0 && k >= 0) crossedZero = true;
    }
    expect(crossedZero).toBe(true);
    expect(k).toBeGreaterThan(0.95);
  });
});
