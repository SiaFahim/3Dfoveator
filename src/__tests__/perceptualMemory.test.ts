import { describe, expect, it } from 'vitest';
import { PerceptualSceneMemory } from '../memory/perceptualMemory';

describe('3D Perceptual Scene Memory (Trans-Saccadic Consolidation & Reprojection)', () => {
  const observer = { x: 0, y: 1.68, z: 4.0 };
  const pointA = { x: -1.5, y: 1.68, z: 0.0 };
  const pointB = { x: 1.8, y: 1.68, z: -2.0 };
  const normalFront = { x: 0, y: 0, z: 1 };

  it('retains vivid color & softer acuity on first glance, consolidates on revisit, and decays when neglected', () => {
    const mem = new PerceptualSceneMemory();
    let t = 0;

    // Brief glance at A (0.4s)
    for (let i = 0; i < 8; i++) {
      t += 0.05;
      mem.update({
        enabled: true,
        mode: 'world-anchored',
        persistence: 1.0,
        dtSec: 0.05,
        elapsedSec: t,
        hitPos: pointA,
        hitNormal: normalFront,
        observerPos: observer,
        gazeScreenUV: { x: 0.3, y: 0.5 },
        fovDeg: 62,
        povPositionDelta: 0,
        povRotationDelta: 0,
      });
    }

    const firstGlance = mem.evaluateWorldPoint(pointA, normalFront, observer);
    expect(firstGlance.color).toBeGreaterThan(0.85);
    expect(firstGlance.acuity).toBeGreaterThan(0.55);
    expect(firstGlance.acuity).toBeLessThan(0.78); // Softer than live fovea on first glance!

    // Shift gaze to B for 1.0s
    for (let i = 0; i < 20; i++) {
      t += 0.05;
      mem.update({
        enabled: true,
        mode: 'world-anchored',
        persistence: 1.0,
        dtSec: 0.05,
        elapsedSec: t,
        hitPos: pointB,
        hitNormal: normalFront,
        observerPos: observer,
        gazeScreenUV: { x: 0.72, y: 0.5 },
        fovDeg: 62,
        povPositionDelta: 0,
        povRotationDelta: 0,
      });
    }

    // Revisit A twice -> consolidation should push retained acuity distinctly higher!
    for (let visit = 0; visit < 3; visit++) {
      for (let i = 0; i < 10; i++) {
        t += 0.05;
        mem.update({
          enabled: true,
          mode: 'world-anchored',
          persistence: 1.0,
          dtSec: 0.05,
          elapsedSec: t,
          hitPos: pointA,
          hitNormal: normalFront,
          observerPos: observer,
          gazeScreenUV: { x: 0.3, y: 0.5 },
          fovDeg: 62,
          povPositionDelta: 0,
          povRotationDelta: 0,
        });
      }
      // Brief look away to B so next look at A counts as distinct revisit
      for (let i = 0; i < 10; i++) {
        t += 0.05;
        mem.update({
          enabled: true,
          mode: 'world-anchored',
          persistence: 1.0,
          dtSec: 0.05,
          elapsedSec: t,
          hitPos: pointB,
          hitNormal: normalFront,
          observerPos: observer,
          gazeScreenUV: { x: 0.72, y: 0.5 },
          fovDeg: 62,
          povPositionDelta: 0,
          povRotationDelta: 0,
        });
      }
    }

    const consolidated = mem.evaluateWorldPoint(pointA, normalFront, observer);
    expect(consolidated.consolidation).toBeGreaterThan(0.5);
    expect(consolidated.acuity).toBeGreaterThan(firstGlance.acuity + 0.12);

    // Neglect A for 75 seconds while gazing at B -> gradual forgetting
    for (let i = 0; i < 750; i++) {
      t += 0.1;
      mem.update({
        enabled: true,
        mode: 'world-anchored',
        persistence: 1.0,
        dtSec: 0.1,
        elapsedSec: t,
        hitPos: pointB,
        hitNormal: normalFront,
        observerPos: observer,
        gazeScreenUV: { x: 0.72, y: 0.5 },
        fovDeg: 62,
        povPositionDelta: 0,
        povRotationDelta: 0,
      });
    }
    const decayed = mem.evaluateWorldPoint(pointA, normalFront, observer);
    expect(decayed.acuity).toBeLessThan(consolidated.acuity * 0.65);
  });

  it('handles 3D World-Anchored parallax, occlusion/angle invalidation vs POV-Locked strict decay', () => {
    const worldMem = new PerceptualSceneMemory();
    const povMem = new PerceptualSceneMemory();

    for (let i = 0; i < 12; i++) {
      const input = {
        enabled: true,
        persistence: 1.0,
        dtSec: 0.05,
        elapsedSec: i * 0.05,
        hitPos: pointA,
        hitNormal: normalFront,
        observerPos: observer,
        gazeScreenUV: { x: 0.35, y: 0.5 },
        fovDeg: 62,
        povPositionDelta: 0,
        povRotationDelta: 0,
      };
      worldMem.update({ ...input, mode: 'world-anchored' });
      povMem.update({ ...input, mode: 'pov-locked' });
    }

    // Subtle lateral head parallax (+0.6m right) preserves 3D World-Anchored memory!
    const parallaxObs = { x: 0.6, y: 1.68, z: 4.0 };
    const worldParallax = worldMem.evaluateWorldPoint(pointA, normalFront, parallaxObs);
    expect(worldParallax.acuity).toBeGreaterThan(0.45);

    // Steeply rotated rear viewpoint invalidates 3D World-Anchored memory!
    const behindObs = { x: -1.5, y: 1.68, z: -4.0 };
    const worldBehind = worldMem.evaluateWorldPoint(pointA, normalFront, behindObs);
    expect(worldBehind.acuity).toBe(0);

    // Perpendicular surface normal does not receive leaked memory!
    const perpNormal = { x: 1, y: 0, z: 0 };
    expect(worldMem.evaluateWorldPoint(pointA, perpNormal, observer).acuity).toBe(0);

    // Large POV shift strictly decays POV-Locked memory!
    const beforeStrict = povMem.getAnchors()[0].strength;
    povMem.update({
      enabled: true,
      mode: 'pov-locked',
      persistence: 1.0,
      dtSec: 0.05,
      elapsedSec: 1.0,
      hitPos: null,
      hitNormal: normalFront,
      observerPos: { x: 2.0, y: 1.68, z: 4.0 },
      gazeScreenUV: { x: 0.5, y: 0.5 },
      fovDeg: 62,
      povPositionDelta: 1.2,
      povRotationDelta: 0.6,
    });
    expect(povMem.getAnchors().length === 0 || povMem.getAnchors()[0].strength < beforeStrict * 0.1).toBe(true);
  });
});
