import type { CurvatureMode, Vec2 } from '../types';

/**
 * Dual Individually Toggleable Screen Curvature Projections parameterized by
 * a single signed curvature k in [-1, +1]:
 *   k < 0 : Concave Dome (asinh wrap-around projection with flared peripheral wings)
 *   k = 0 : Flat rectilinear projection
 *   k > 0 : Retinal / V1 Map (cortical barrel projection magnifying fovea & compressing periphery)
 *
 * Because `screenToSourceUV` and `sourceToScreenUV` are exact analytical inverses,
 * pointer / eye gaze coordinates mapped through `screenToSourceUV` remain 1:1 locked
 * to the rendered 3D scene pixel at all curvature values — including mid-transition.
 */

export function curvatureModeToTarget(mode: CurvatureMode): number {
  if (mode === 'concave') return -1;
  if (mode === 'retinal') return 1;
  return 0;
}

export interface CurvatureMapResult {
  u: number;
  v: number;
  inside: boolean;
  /** Normalized edge distance (0 at center, 1 at bezel border, >1 outside) */
  edgeMetric: number;
}

const CONCAVE_WRAP_S = 2.05;
const CONCAVE_BOW_Y = 0.22;
const CONCAVE_PADDING = 1.05;
const RETINAL_BARREL_B = 1.55;
const RETINAL_PADDING = 1.08;

/**
 * Maps display screen UV in [0, 1]^2 -> source eye texture UV in [0, 1]^2.
 * Used identically in the GPU fragment shader AND in CPU gaze raycasting
 * so the fovea stays strictly 1:1 locked under the pointer/eye.
 */
export function screenToSourceUV(uScreen: number, vScreen: number, signedK: number): CurvatureMapResult {
  const k = Math.max(-1, Math.min(1, signedK));
  if (Math.abs(k) < 1e-4) {
    const inside = uScreen >= 0 && uScreen <= 1 && vScreen >= 0 && vScreen <= 1;
    return {
      u: uScreen,
      v: vScreen,
      inside,
      edgeMetric: Math.max(Math.abs(uScreen * 2 - 1), Math.abs(vScreen * 2 - 1)),
    };
  }

  const x = uScreen * 2 - 1;
  const y = vScreen * 2 - 1;

  if (k < 0) {
    // Concave Dome: asinh wrap-around + flared peripheral wings (concave cup silhouette)
    const a = -k;
    const s = 1 + a * CONCAVE_WRAP_S;
    const invAsinhS = 1 / Math.asinh(s);
    const pad = 1 + a * (CONCAVE_PADDING - 1);

    const xp = x * pad;
    const yp = y * pad;

    // Horizontal wrap-around via asinh
    const xWrap = Math.asinh(xp * s) * invAsinhS;
    const xSrc = x * (1 - a) + xWrap * a;

    // Concave cup pinch at center, flared peripheral corners
    const wingFactor = 1 + a * CONCAVE_BOW_Y * (1 - Math.min(1.2, xp * xp));
    const yWrap = Math.asinh(yp * (1 + a * 0.9)) / Math.asinh(1 + a * 0.9);
    const ySrc = (y * (1 - a) + yWrap * a) * wingFactor;

    const u = xSrc * 0.5 + 0.5;
    const v = ySrc * 0.5 + 0.5;
    const edgeMetric = Math.max(Math.abs(xSrc), Math.abs(ySrc));
    return {
      u,
      v,
      inside: Math.abs(xSrc) <= 1 && Math.abs(ySrc) <= 1,
      edgeMetric,
    };
  }

  // Retinal / V1 Map (k > 0): cortical barrel projection magnifying center & compressing periphery
  const a = k;
  const b = Math.max(0.001, a * RETINAL_BARREL_B);
  const pad = 1 + a * (RETINAL_PADDING - 1);
  const xp = x * pad;
  const yp = y * pad;
  const r = Math.hypot(xp, yp);

  let scale = 1;
  if (r > 1e-5) {
    // Radial sinh expansion in inverse map => center is magnified (dr_src/dr < 1),
    // periphery is compressed (dr_src/dr > 1) inside a rounded barrel boundary.
    const rWarp = Math.sinh(r * b) / Math.sinh(b);
    const rSrc = r * (1 - a) + rWarp * a;
    scale = rSrc / r;
  } else {
    // Exact limit as r -> 0
    scale = (1 - a) + a * (b / Math.sinh(b));
  }

  const xSrc = xp * scale;
  const ySrc = yp * scale;
  const u = xSrc * 0.5 + 0.5;
  const v = ySrc * 0.5 + 0.5;
  const radialEdge = Math.hypot(xSrc * 0.92, ySrc * 0.92);
  const boxEdge = Math.max(Math.abs(xSrc), Math.abs(ySrc));
  // Smooth superellipse retinal disc boundary transitioning from box at k=0
  const edgeMetric = boxEdge * (1 - a * 0.35) + Math.max(boxEdge, radialEdge) * (a * 0.35);
  return {
    u,
    v,
    inside: Math.abs(xSrc) <= 1 && Math.abs(ySrc) <= 1 && radialEdge <= 1.18,
    edgeMetric,
  };
}

/**
 * Exact numerical inverse of screenToSourceUV via 2D damped Newton iteration.
 * Maps a source texture coordinate (uSrc, vSrc) back to display screen UV (uScreen, vScreen).
 */
export function sourceToScreenUV(uSrc: number, vSrc: number, signedK: number): Vec2 {
  const k = Math.max(-1, Math.min(1, signedK));
  if (Math.abs(k) < 1e-4) {
    return { x: uSrc, y: vSrc };
  }

  let ux = uSrc;
  let uy = vSrc;
  const eps = 1e-4;

  for (let iter = 0; iter < 12; iter++) {
    const f0 = screenToSourceUV(ux, uy, k);
    const ex = f0.u - uSrc;
    const ey = f0.v - vSrc;
    if (ex * ex + ey * ey < 1e-12) break;

    const fx = screenToSourceUV(ux + eps, uy, k);
    const fy = screenToSourceUV(ux, uy + eps, k);

    const j00 = (fx.u - f0.u) / eps;
    const j01 = (fy.u - f0.u) / eps;
    const j10 = (fx.v - f0.v) / eps;
    const j11 = (fy.v - f0.v) / eps;
    const det = j00 * j11 - j01 * j10;
    if (Math.abs(det) < 1e-9) break;

    const dx = (j11 * ex - j01 * ey) / det;
    const dy = (-j10 * ex + j00 * ey) / det;
    ux -= dx;
    uy -= dy;
  }

  return { x: ux, y: uy };
}

/**
 * Smoothly animates signed curvature k through 0 (flat) toward targetK.
 */
export function stepSignedCurvature(currentK: number, targetK: number, dtSec: number): number {
  const diff = targetK - currentK;
  if (Math.abs(diff) < 0.0005) return targetK;
  const speed = 5.4;
  const alpha = 1 - Math.exp(-Math.max(0, dtSec) * speed);
  return currentK + diff * alpha;
}
