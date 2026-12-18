/**
 * Biologically grounded human retinal foveation, stereo vergence,
 * crystalline lens accommodation, Hunt-Pointer-Estevez LMS opponent
 * cone pathways, and real-time bandwidth compression math.
 */

export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;

/**
 * D65-normalized Hunt-Pointer-Estevez RGB(linear sRGB) -> LMS matrix.
 * Row-normalized so D65 white (1, 1, 1) maps identically to LMS = (1, 1, 1),
 * guaranteeing zero chromatic shift on achromatic grays.
 */
export const RGB_TO_LMS: readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
] = [
  [0.31399022, 0.63951294, 0.04649684],
  [0.15537241, 0.75789446, 0.08673313],
  [0.01775239, 0.10944209, 0.87280552],
];

/** Exact analytical inverse of RGB_TO_LMS (LMS -> linear sRGB) */
export const LMS_TO_RGB: readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
] = [
  [5.47221536, -4.64198155, 0.16976619],
  [-1.12524293, 2.2931775, -0.16793457],
  [0.02979362, -0.19312879, 1.16333517],
];

/** Luminance weights in normalized LMS (wL + wM = 1) */
export const LMS_LUM_L = 0.6372;
export const LMS_LUM_M = 0.3628;

/** Scotopic Purkinje rod luminance weights peaking ~498nm */
export const ROD_WEIGHTS = { r: 0.062, g: 0.608, b: 0.33 } as const;

/**
 * Cortical magnification factor M(e) / M0 = 1 / (1 + e / E2).
 * Returns relative spatial acuity in (0, 1].
 */
export function corticalMagnification(eccentricityDeg: number, e2Deg = 2.3): number {
  const e = Math.max(0, eccentricityDeg);
  const e2 = Math.max(0.5, e2Deg);
  return 1 / (1 + e / e2);
}

/**
 * Continuous Gaussian pyramid LOD corresponding to retinal eccentricity.
 * At e = 0 -> LOD 0 (full resolution). At e = E2 -> LOD 1 (half linear res).
 */
export function retinalEccentricityLod(eccentricityDeg: number, e2Deg = 2.3): number {
  const scale = 1 + Math.max(0, eccentricityDeg) / Math.max(0.5, e2Deg);
  return Math.log2(scale);
}

/**
 * Opponent cone pathway attenuation gains as a function of eccentricity (degrees).
 * Red-green (L - M) drops steeply (E_RG ~ 6.5°); blue-yellow (S - (L+M)/2)
 * persists far into the periphery (E_BY ~ 16.5°).
 */
export function opponentConeGains(eccentricityDeg: number): { rgGain: number; byGain: number } {
  const e = Math.max(0, eccentricityDeg);
  const rgGain = 1 / (1 + Math.pow(e / 6.5, 1.65));
  const byGain = 1 / (1 + Math.pow(e / 16.5, 1.35));
  return { rgGain, byGain };
}

/**
 * Apply HPE LMS opponent chromatic attenuation + subtle Purkinje rod luminance shift
 * to a linear sRGB color at a given retinal eccentricity.
 */
export function applyRetinalColorModel(
  r: number,
  g: number,
  b: number,
  eccentricityDeg: number,
  chromaticStrength = 1.0,
  purkinjeStrength = 0.55
): [number, number, number] {
  const L = RGB_TO_LMS[0][0] * r + RGB_TO_LMS[0][1] * g + RGB_TO_LMS[0][2] * b;
  const M = RGB_TO_LMS[1][0] * r + RGB_TO_LMS[1][1] * g + RGB_TO_LMS[1][2] * b;
  const S = RGB_TO_LMS[2][0] * r + RGB_TO_LMS[2][1] * g + RGB_TO_LMS[2][2] * b;

  const A = LMS_LUM_L * L + LMS_LUM_M * M;
  const rg = L - M;
  const by = S - 0.5 * (L + M);

  const { rgGain, byGain } = opponentConeGains(eccentricityDeg);
  const effRg = rg * (1 - chromaticStrength * (1 - rgGain));
  const effBy = by * (1 - chromaticStrength * (1 - byGain));

  const La = A + LMS_LUM_M * effRg;
  const Ma = A - LMS_LUM_L * effRg;
  const Sa = effBy + 0.5 * (La + Ma);

  let outR = Math.max(0, LMS_TO_RGB[0][0] * La + LMS_TO_RGB[0][1] * Ma + LMS_TO_RGB[0][2] * Sa);
  let outG = Math.max(0, LMS_TO_RGB[1][0] * La + LMS_TO_RGB[1][1] * Ma + LMS_TO_RGB[1][2] * Sa);
  let outB = Math.max(0, LMS_TO_RGB[2][0] * La + LMS_TO_RGB[2][1] * Ma + LMS_TO_RGB[2][2] * Sa);

  // Far-peripheral scotopic Purkinje rod shift (~498 nm sensitivity)
  const tRod = smoothstep(10, 42, eccentricityDeg) * purkinjeStrength * chromaticStrength;
  if (tRod > 0) {
    const yRod = ROD_WEIGHTS.r * r + ROD_WEIGHTS.g * g + ROD_WEIGHTS.b * b;
    const rodR = yRod * 0.89;
    const rodG = yRod * 0.99;
    const rodB = yRod * 1.09;
    outR = outR * (1 - tRod) + rodR * tRod;
    outG = outG * (1 - tRod) + rodG * tRod;
    outB = outB * (1 - tRod) + rodB * tRod;
  }

  return [outR, outG, outB];
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Binocular vergence angle in degrees for a given IPD (mm) and focal distance (m).
 * theta = 2 * atan(IPD / (2 * d))
 */
export function computeVergenceAngleDeg(ipdMm: number, focalDistanceM: number): number {
  const ipdM = Math.max(0.04, ipdMm * 0.001);
  const d = Math.max(0.15, focalDistanceM);
  return 2 * Math.atan(ipdM / (2 * d)) * RAD_TO_DEG;
}

/**
 * Signed horizontal retinal disparity in degrees for an object at depth zObj (m)
 * when the eyes are converged at depth dFocus (m).
 * Positive = crossed disparity (foreground, zObj < dFocus).
 * Negative = uncrossed disparity (background, zObj > dFocus).
 * Zero when zObj === dFocus.
 */
export function computeBinocularDisparityDeg(
  ipdMm: number,
  dFocusM: number,
  zObjM: number
): number {
  const thetaObj = computeVergenceAngleDeg(ipdMm, zObjM);
  const thetaFix = computeVergenceAngleDeg(ipdMm, dFocusM);
  return thetaObj - thetaFix;
}

/**
 * Off-axis asymmetric stereo frustum boundaries at the near plane.
 * Guarantees exact zero horizontal & vertical disparity at depth = convergenceM
 * with zero keystone vertical distortion.
 */
export function computeAsymmetricStereoFrustum(params: {
  eye: 'left' | 'right';
  ipdMm: number;
  fovDeg: number;
  aspect: number;
  near: number;
  far: number;
  convergenceM: number;
}): {
  left: number;
  right: number;
  top: number;
  bottom: number;
  near: number;
  far: number;
  eyeOffsetX: number;
} {
  const { eye, ipdMm, fovDeg, aspect, near, far, convergenceM } = params;
  const halfIpdM = (ipdMm * 0.001) * 0.5;
  const sign = eye === 'left' ? -1 : 1;
  const eyeOffsetX = sign * halfIpdM;
  const conv = Math.max(near + 0.15, convergenceM);

  const top = near * Math.tan((fovDeg * DEG_TO_RAD) * 0.5);
  const bottom = -top;
  const halfWidth = top * aspect;
  const frustumShift = (eyeOffsetX * near) / conv;

  return {
    left: -halfWidth - frustumShift,
    right: halfWidth - frustumShift,
    top,
    bottom,
    near,
    far,
    eyeOffsetX,
  };
}

/**
 * Thin-lens crystalline accommodation Circle of Confusion angular diameter (radians)
 * and equivalent Gaussian pyramid LOD.
 */
export function computeAccommodationLod(params: {
  depthM: number;
  focusM: number;
  pupilMm: number;
  dofStrength: number;
  fovDeg: number;
  viewportHeightPx: number;
}): number {
  const { depthM, focusM, pupilMm, dofStrength, fovDeg, viewportHeightPx } = params;
  if (dofStrength <= 0.001) return 0;
  const z = Math.max(0.12, depthM);
  const f = Math.max(0.15, focusM);
  const apertureM = Math.max(0.0015, pupilMm * 0.001);
  // Angular blur diameter in radians
  const cocRad = apertureM * (Math.abs(z - f) / (z * f));
  const pxPerRad = viewportHeightPx / Math.max(0.1, fovDeg * DEG_TO_RAD);
  const cocPx = cocRad * pxPerRad * dofStrength * 0.55;
  return Math.min(5.2, Math.log2(1 + cocPx));
}

/**
 * Quadrature combination of retinal eccentricity LOD and optical DoF LOD:
 * sigma_total = sqrt(sigma_ret^2 + sigma_dof^2).
 */
export function combineRetinalAndDofLod(retinalLod: number, dofLod: number): number {
  const sRet = Math.max(0, Math.pow(2, retinalLod) - 1);
  const sDof = Math.max(0, Math.pow(2, dofLod) - 1);
  return Math.min(6.0, Math.log2(1 + Math.hypot(sRet, sDof)));
}

/**
 * Smooth physiological exponential step for accommodation & vergence
 * (time constant tau ~ 180-250ms).
 */
export function stepAccommodation(
  currentM: number,
  targetM: number,
  dtSec: number,
  tauMs = 210
): number {
  const safeCurrent = Math.max(0.15, currentM);
  const safeTarget = Math.max(0.15, targetM);
  // Human accommodation operates linearly in diopters (1 / distance)!
  const curDiopter = 1 / safeCurrent;
  const tgtDiopter = 1 / safeTarget;
  const tauSec = Math.max(0.04, tauMs * 0.001);
  const alpha = 1 - Math.exp(-Math.max(0, dtSec) / tauSec);
  const nextDiopter = curDiopter + (tgtDiopter - curDiopter) * alpha;
  return 1 / Math.max(0.01, nextDiopter);
}

/**
 * Computes real-time effective stereo pixel/shading sample ratio and bandwidth saved (%)
 * by integrating cortical sampling density 4^(-LOD(e)) over the visual field, accounting
 * for active scene memory coverage and stereo accommodation.
 */
export function computeBandwidthTelemetry(params: {
  fovDeg: number;
  aspect: number;
  e2Deg: number;
  gazeX: number;
  gazeY: number;
  memoryCoverageRatio: number;
  memoryEnabled: boolean;
  dofBlurFraction?: number;
  rawMode?: boolean;
}): { bandwidthSavedPct: number; effectiveSamplesPct: number } {
  if (params.rawMode) {
    return { bandwidthSavedPct: 0, effectiveSamplesPct: 100 };
  }

  const cols = 32;
  const rows = 20;
  const halfFovV = params.fovDeg * 0.5;
  const halfFovH = Math.atan(Math.tan(halfFovV * DEG_TO_RAD) * params.aspect) * RAD_TO_DEG;

  const gxDeg = (params.gazeX - 0.5) * 2 * halfFovH;
  const gyDeg = (params.gazeY - 0.5) * 2 * halfFovV;

  let densitySum = 0;
  const total = cols * rows;

  for (let r = 0; r < rows; r++) {
    const v = (r + 0.5) / rows;
    const pyDeg = (v - 0.5) * 2 * halfFovV;
    for (let c = 0; c < cols; c++) {
      const u = (c + 0.5) / cols;
      const pxDeg = (u - 0.5) * 2 * halfFovH;
      const eccDeg = Math.hypot(pxDeg - gxDeg, pyDeg - gyDeg);
      const lod = retinalEccentricityLod(eccDeg, params.e2Deg);
      // 2D pixel sample density drops as (1 / 2^lod)^2 = 4^(-lod)
      const sampleDensity = Math.pow(4, -lod);
      densitySum += sampleDensity;
    }
  }

  // Include ~4.5% realistic foveated stereo tile & mip-pyramid reconstruction overhead
  let avgDensity = 0.045 + (densitySum / total) * 0.955;

  // Out-of-focus regions require even fewer high-frequency samples
  if (params.dofBlurFraction && params.dofBlurFraction > 0) {
    avgDensity *= 1 - Math.min(0.16, params.dofBlurFraction * 0.12);
  }

  // Active Scene Memory caches elevated detail over remembered areas, increasing retained data
  if (params.memoryEnabled && params.memoryCoverageRatio > 0) {
    const memBoost = Math.min(0.45, params.memoryCoverageRatio * 0.32);
    avgDensity = Math.min(1, avgDensity + memBoost * (1 - avgDensity));
  }

  const effectiveSamplesPct = Math.max(2.0, Math.min(100, avgDensity * 100));
  const bandwidthSavedPct = Math.max(0, Math.min(98.0, 100 - effectiveSamplesPct));

  return {
    bandwidthSavedPct,
    effectiveSamplesPct,
  };
}
