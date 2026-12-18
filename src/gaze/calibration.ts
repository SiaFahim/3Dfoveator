import type {
  CalibrationErrorVector,
  CalibrationModelSummary,
  CalibrationTarget,
  Vec2,
  VerificationReport,
} from '../types';
import { GAZE_FEATURE_DIM, RBF_PRIMARY_FEATURE_INDICES } from './faceFeatures';

export interface TargetCluster {
  id: string;
  targetX: number;
  targetY: number;
  samples: number[][];
}

export interface TrainedGazeModel {
  mean: number[];
  std: number[];
  weightsX: number[];
  weightsY: number[];
  biasX: number;
  biasY: number;
  lambdaX: number;
  lambdaY: number;
  rbf: {
    enabled: boolean;
    centers: number[][];
    alphaX: number[];
    alphaY: number[];
    sigma: number;
  };
  lotoErrorNorm: number;
  passIndex: number;
  sampleCount: number;
  targetCount: number;
}

const LAMBDA_GRID = [0.003, 0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 100];
const RBF_SIGMA_GRID = [0.85, 1.35, 2.1, 3.2];
const RBF_DAMP_GRID = [0.15, 0.5, 1.5, 4.0];

export const CO_CAL_COLS = 6;
export const CO_CAL_ROWS = 4;
export const CO_CAL_TOTAL_ZONES = CO_CAL_COLS * CO_CAL_ROWS; // 24 zones
const CO_CAL_MAX_SAMPLES_PER_ZONE = 18;

/** Pass 1: 9 balanced training targets spanning full viewport */
export function getInitialCalibrationTargets(): CalibrationTarget[] {
  const xs = [0.09, 0.5, 0.91];
  const ys = [0.11, 0.5, 0.89];
  const list: CalibrationTarget[] = [];
  let idx = 0;
  for (const y of ys) {
    for (const x of xs) {
      list.push({ id: `p1-${idx++}`, x, y, kind: 'train' });
    }
  }
  return list;
}

/** 5 independent held-out cyan verification targets distinct from the Pass-1 grid */
export function getHeldOutTestTargets(): CalibrationTarget[] {
  return [
    { id: 'test-0', x: 0.27, y: 0.28, kind: 'test' },
    { id: 'test-1', x: 0.73, y: 0.28, kind: 'test' },
    { id: 'test-2', x: 0.5, y: 0.5, kind: 'test' },
    { id: 'test-3', x: 0.27, y: 0.72, kind: 'test' },
    { id: 'test-4', x: 0.73, y: 0.72, kind: 'test' },
  ];
}

/**
 * Generates 6 adaptive refinement targets focused on the highest-error screen zones
 * observed during held-out verification (for Passes 2 and 3).
 */
export function generateAdaptiveTargets(
  report: VerificationReport,
  passIndex: number
): CalibrationTarget[] {
  const sorted = [...report.vectors].sort((a, b) => b.errorPx - a.errorPx);
  const targets: CalibrationTarget[] = [];
  const clamp = (v: number) => Math.max(0.07, Math.min(0.93, v));

  // Focus 4 points directly around the 2 worst error zones (shifted slightly toward error direction & perimeter)
  for (let i = 0; i < Math.min(2, sorted.length); i++) {
    const v = sorted[i];
    const dirX = v.targetX >= 0.5 ? 1 : -1;
    const dirY = v.targetY >= 0.5 ? 1 : -1;
    targets.push({
      id: `p${passIndex}-adapt-${targets.length}`,
      x: clamp(v.targetX + dirX * 0.12),
      y: clamp(v.targetY - dirY * 0.06),
      kind: 'adaptive',
    });
    targets.push({
      id: `p${passIndex}-adapt-${targets.length}`,
      x: clamp(v.targetX - dirX * 0.08),
      y: clamp(v.targetY + dirY * 0.12),
      kind: 'adaptive',
    });
  }

  // Remaining 2 points on 3rd & 4th worst held-out regions for balanced global anchoring
  for (let i = 2; i < Math.min(4, sorted.length) && targets.length < 6; i++) {
    const v = sorted[i];
    const shift = passIndex === 2 ? 0.07 : -0.07;
    targets.push({
      id: `p${passIndex}-adapt-${targets.length}`,
      x: clamp(v.targetX + shift),
      y: clamp(v.targetY - shift * 0.8),
      kind: 'adaptive',
    });
  }

  // Safety fill if fewer than 6 vectors were provided
  const fallbackCoords: Array<[number, number]> = [
    [0.2, 0.5],
    [0.8, 0.5],
    [0.5, 0.2],
    [0.5, 0.8],
    [0.18, 0.2],
    [0.82, 0.8],
  ];
  let fb = 0;
  while (targets.length < 6) {
    const [fx, fy] = fallbackCoords[fb++ % fallbackCoords.length];
    targets.push({ id: `p${passIndex}-adapt-${targets.length}`, x: fx, y: fy, kind: 'adaptive' });
  }
  return targets;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? 0.5 * (s[mid - 1] + s[mid]) : s[mid];
}

/**
 * Per-target MAD (Median Absolute Deviation) outlier trimming in feature space.
 * Removes saccade entry/exit tails and transient landmark slips before fitting.
 */
export function trimClusterOutliersMAD(samples: number[][], threshold = 2.5): number[][] {
  if (samples.length <= 4) return samples;
  const dim = samples[0].length;
  const med = new Array<number>(dim);
  const mad = new Array<number>(dim);

  for (let j = 0; j < dim; j++) {
    const col = samples.map((s) => s[j]);
    const m = median(col);
    med[j] = m;
    const absDevs = col.map((v) => Math.abs(v - m));
    mad[j] = Math.max(1e-4, 1.4826 * median(absDevs));
  }

  // Score each frame by robust distance over primary gaze features
  const scored = samples.map((s) => {
    let distSq = 0;
    for (const j of RBF_PRIMARY_FEATURE_INDICES) {
      if (j < dim) {
        const z = (s[j] - med[j]) / mad[j];
        distSq += z * z;
      }
    }
    return { sample: s, score: Math.sqrt(distSq / RBF_PRIMARY_FEATURE_INDICES.length) };
  });

  const kept = scored.filter((item) => item.score <= threshold).map((item) => item.sample);
  if (kept.length >= Math.max(3, Math.floor(samples.length * 0.45))) {
    return kept;
  }
  // If threshold was too strict, keep the closest 65%
  scored.sort((a, b) => a.score - b.score);
  return scored.slice(0, Math.max(3, Math.ceil(samples.length * 0.65))).map((item) => item.sample);
}

/**
 * Solves dense symmetric positive-definite linear system A * x = b via
 * Gaussian elimination with partial pivoting (numerically rock-solid for D <= 64).
 */
function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = Math.abs(M[col][col]) < 1e-10 ? 1e-10 : M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-14) continue;
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }
  return M.map((row) => row[n]);
}

function fitRidgeSingleAxis(
  X: number[][],
  y: number[],
  lambda: number
): { weights: number[]; bias: number } {
  const n = X.length;
  const d = X[0].length;
  // Augment with unregularized intercept as last column
  const p = d + 1;
  const XtX: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const Xty = new Array<number>(p).fill(0);

  for (let i = 0; i < n; i++) {
    const row = X[i];
    const yi = y[i];
    for (let a = 0; a < d; a++) {
      const xa = row[a];
      Xty[a] += xa * yi;
      for (let b = a; b < d; b++) {
        XtX[a][b] += xa * row[b];
      }
      XtX[a][d] += xa;
    }
    XtX[d][d] += 1;
    Xty[d] += yi;
  }

  for (let a = 0; a < p; a++) {
    for (let b = 0; b < a; b++) {
      XtX[a][b] = XtX[b][a];
    }
    if (a < d) {
      XtX[a][a] += lambda;
    } else {
      XtX[a][a] += 1e-8;
    }
  }

  const sol = solveLinearSystem(XtX, Xty);
  return {
    weights: sol.slice(0, d),
    bias: sol[d],
  };
}

function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function extractPrimary(zFeat: number[]): number[] {
  return RBF_PRIMARY_FEATURE_INDICES.map((idx) => zFeat[idx] ?? 0);
}

function rbfKernel(a: number[], b: number[], sigma: number): number {
  let d2 = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    d2 += diff * diff;
  }
  return Math.exp(-d2 / (2 * sigma * sigma));
}

function fitRbfWeights(
  centers: number[][],
  residuals: number[],
  sigma: number,
  damp: number
): number[] {
  const m = centers.length;
  const K: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(0));
  for (let i = 0; i < m; i++) {
    for (let j = i; j < m; j++) {
      const v = rbfKernel(centers[i], centers[j], sigma);
      K[i][j] = v;
      K[j][i] = v;
    }
    K[i][i] += damp;
  }
  return solveLinearSystem(K, residuals);
}

function predictRbf(
  point: number[],
  centers: number[][],
  alphas: number[],
  sigma: number
): number {
  let sum = 0;
  for (let i = 0; i < centers.length; i++) {
    sum += alphas[i] * rbfKernel(point, centers[i], sigma);
  }
  return sum;
}

/**
 * Fits a complete gaze model from labeled target clusters:
 * 1. Per-target MAD outlier trimming
 * 2. Z-score feature standardization
 * 3. Leave-One-Target-Out Cross-Validated (LOTO-CV) dual-axis Ridge Regression
 * 4. Auto-validated Gaussian RBF local residual layer (enabled ONLY if LOTO-CV proves improvement!)
 */
export function fitCalibrationModel(
  rawClusters: TargetCluster[],
  options: { passIndex?: number; allowRbf?: boolean } = {}
): TrainedGazeModel {
  const passIndex = options.passIndex ?? 1;
  const allowRbf = options.allowRbf ?? passIndex >= 2;

  // 1. MAD trim per target cluster
  const trimmedClusters = rawClusters
    .filter((c) => c.samples.length > 0)
    .map((c) => ({
      ...c,
      samples: trimClusterOutliersMAD(c.samples),
    }));

  if (trimmedClusters.length < 3) {
    throw new Error('At least 3 calibration targets are required to fit a gaze model');
  }

  const dim = trimmedClusters[0].samples[0].length || GAZE_FEATURE_DIM;
  const allSamples: number[][] = [];
  for (const c of trimmedClusters) {
    for (const s of c.samples) allSamples.push(s);
  }

  // 2. Z-score standardization stats
  const mean = new Array<number>(dim).fill(0);
  const std = new Array<number>(dim).fill(0);
  for (const s of allSamples) {
    for (let j = 0; j < dim; j++) mean[j] += s[j];
  }
  for (let j = 0; j < dim; j++) mean[j] /= allSamples.length;

  for (const s of allSamples) {
    for (let j = 0; j < dim; j++) {
      const diff = s[j] - mean[j];
      std[j] += diff * diff;
    }
  }
  for (let j = 0; j < dim; j++) {
    const sd = Math.sqrt(std[j] / Math.max(1, allSamples.length));
    std[j] = sd > 1e-5 ? sd : 1;
  }

  const standardize = (s: number[]) => s.map((v, j) => (v - mean[j]) / std[j]);

  // Build standardized cluster centroids (balanced target weighting so dense targets never dominate!)
  const zClusters = trimmedClusters.map((c) => {
    const zSamples = c.samples.map(standardize);
    const centroid = new Array<number>(dim).fill(0);
    for (const z of zSamples) {
      for (let j = 0; j < dim; j++) centroid[j] += z[j];
    }
    for (let j = 0; j < dim; j++) centroid[j] /= zSamples.length;
    return {
      targetX: c.targetX,
      targetY: c.targetY,
      zSamples,
      centroid,
      primary: extractPrimary(centroid),
    };
  });

  const numTargets = zClusters.length;

  // 3. True Leave-One-Target-Out Cross-Validation (LOTO-CV) independently for X and Y
  const evaluateLotoAxis = (axis: 'x' | 'y', lambda: number): number => {
    let sqErr = 0;
    for (let hold = 0; hold < numTargets; hold++) {
      const trainX: number[][] = [];
      const trainY: number[] = [];
      for (let t = 0; t < numTargets; t++) {
        if (t === hold) continue;
        // Include centroid + up to 4 representative samples for balanced within-target variance
        const zc = zClusters[t];
        const yVal = axis === 'x' ? zc.targetX : zc.targetY;
        trainX.push(zc.centroid);
        trainY.push(yVal);
      }
      const fit = fitRidgeSingleAxis(trainX, trainY, lambda);
      const held = zClusters[hold];
      const pred = dot(fit.weights, held.centroid) + fit.bias;
      const truth = axis === 'x' ? held.targetX : held.targetY;
      const err = pred - truth;
      sqErr += err * err;
    }
    return Math.sqrt(sqErr / numTargets);
  };

  let bestLambdaX = 1.0;
  let bestErrX = Infinity;
  let bestLambdaY = 1.0;
  let bestErrY = Infinity;

  for (const lam of LAMBDA_GRID) {
    const ex = evaluateLotoAxis('x', lam);
    if (ex < bestErrX) {
      bestErrX = ex;
      bestLambdaX = lam;
    }
    const ey = evaluateLotoAxis('y', lam);
    if (ey < bestErrY) {
      bestErrY = ey;
      bestLambdaY = lam;
    }
  }

  // Fit final Ridge model on all targets
  const allCentroids = zClusters.map((c) => c.centroid);
  const allY_x = zClusters.map((c) => c.targetX);
  const allY_y = zClusters.map((c) => c.targetY);
  const finalX = fitRidgeSingleAxis(allCentroids, allY_x, bestLambdaX);
  const finalY = fitRidgeSingleAxis(allCentroids, allY_y, bestLambdaY);
  const ridgeLotoRmse = Math.hypot(bestErrX, bestErrY);

  // 4. Auto-Validated Gaussian RBF Local Residual Layer (passes 2-3 or dense >= 10 targets)
  let rbfConfig: TrainedGazeModel['rbf'] = {
    enabled: false,
    centers: [],
    alphaX: [],
    alphaY: [],
    sigma: 1.5,
  };
  let bestCombinedLoto = ridgeLotoRmse;

  if (allowRbf && numTargets >= 8) {
    let chosenSigma = 1.5;
    let chosenDamp = 0.5;
    let bestRbfLoto = ridgeLotoRmse;

    for (const sigma of RBF_SIGMA_GRID) {
      for (const damp of RBF_DAMP_GRID) {
        let sqErr2D = 0;
        for (let hold = 0; hold < numTargets; hold++) {
          const trainCentroids: number[][] = [];
          const trainPrimary: number[][] = [];
          const tx: number[] = [];
          const ty: number[] = [];
          for (let t = 0; t < numTargets; t++) {
            if (t === hold) continue;
            trainCentroids.push(zClusters[t].centroid);
            trainPrimary.push(zClusters[t].primary);
            tx.push(zClusters[t].targetX);
            ty.push(zClusters[t].targetY);
          }

          const rxFit = fitRidgeSingleAxis(trainCentroids, tx, bestLambdaX);
          const ryFit = fitRidgeSingleAxis(trainCentroids, ty, bestLambdaY);
          const resX = trainCentroids.map((c, idx) => tx[idx] - (dot(rxFit.weights, c) + rxFit.bias));
          const resY = trainCentroids.map((c, idx) => ty[idx] - (dot(ryFit.weights, c) + ryFit.bias));

          const aX = fitRbfWeights(trainPrimary, resX, sigma, damp);
          const aY = fitRbfWeights(trainPrimary, resY, sigma, damp);

          const held = zClusters[hold];
          const predX =
            dot(rxFit.weights, held.centroid) +
            rxFit.bias +
            predictRbf(held.primary, trainPrimary, aX, sigma);
          const predY =
            dot(ryFit.weights, held.centroid) +
            ryFit.bias +
            predictRbf(held.primary, trainPrimary, aY, sigma);

          const dx = predX - held.targetX;
          const dy = predY - held.targetY;
          sqErr2D += dx * dx + dy * dy;
        }
        const rmse2D = Math.sqrt(sqErr2D / numTargets);
        if (rmse2D < bestRbfLoto * 0.985) {
          // Require genuine >= 1.5% LOTO-CV improvement before activating RBF!
          bestRbfLoto = rmse2D;
          chosenSigma = sigma;
          chosenDamp = damp;
        }
      }
    }

    if (bestRbfLoto < ridgeLotoRmse * 0.985) {
      const centers = zClusters.map((c) => c.primary);
      const resX = zClusters.map(
        (c) => c.targetX - (dot(finalX.weights, c.centroid) + finalX.bias)
      );
      const resY = zClusters.map(
        (c) => c.targetY - (dot(finalY.weights, c.centroid) + finalY.bias)
      );
      rbfConfig = {
        enabled: true,
        centers,
        alphaX: fitRbfWeights(centers, resX, chosenSigma, chosenDamp),
        alphaY: fitRbfWeights(centers, resY, chosenSigma, chosenDamp),
        sigma: chosenSigma,
      };
      bestCombinedLoto = bestRbfLoto;
    }
  }

  return {
    mean,
    std,
    weightsX: finalX.weights,
    weightsY: finalY.weights,
    biasX: finalX.bias,
    biasY: finalY.bias,
    lambdaX: bestLambdaX,
    lambdaY: bestLambdaY,
    rbf: rbfConfig,
    lotoErrorNorm: bestCombinedLoto,
    passIndex,
    sampleCount: allSamples.length,
    targetCount: numTargets,
  };
}

/**
 * Runs forward inference on a single feature vector -> normalized viewport coords [0..1]^2.
 */
export function predictGaze(model: TrainedGazeModel, features: number[]): Vec2 {
  const z = new Array<number>(model.mean.length);
  for (let j = 0; j < model.mean.length; j++) {
    z[j] = ((features[j] ?? 0) - model.mean[j]) / model.std[j];
  }

  let px = dot(model.weightsX, z) + model.biasX;
  let py = dot(model.weightsY, z) + model.biasY;

  if (model.rbf.enabled && model.rbf.centers.length > 0) {
    const primary = extractPrimary(z);
    px += predictRbf(primary, model.rbf.centers, model.rbf.alphaX, model.rbf.sigma);
    py += predictRbf(primary, model.rbf.centers, model.rbf.alphaY, model.rbf.sigma);
  }

  return {
    x: Math.max(0.0, Math.min(1.0, px)),
    y: Math.max(0.0, Math.min(1.0, py)),
  };
}

/**
 * Evaluates a fitted model on independent held-out cyan test clusters, computing exact
 * pixel and angular (°) error vectors.
 */
export function evaluateVerificationClusters(
  model: TrainedGazeModel,
  testClusters: TargetCluster[],
  viewportW: number,
  viewportH: number,
  fovDeg = 62
): VerificationReport {
  const vectors: CalibrationErrorVector[] = [];
  const degPerPx = fovDeg / Math.max(240, viewportH);

  for (const cluster of testClusters) {
    const trimmed = trimClusterOutliersMAD(cluster.samples);
    if (trimmed.length === 0) continue;

    // Predict on each trimmed sample and take robust median prediction
    const predsX: number[] = [];
    const predsY: number[] = [];
    for (const s of trimmed) {
      const p = predictGaze(model, s);
      predsX.push(p.x);
      predsY.push(p.y);
    }
    const predX = median(predsX);
    const predY = median(predsY);

    const dxPx = (predX - cluster.targetX) * viewportW;
    const dyPx = (predY - cluster.targetY) * viewportH;
    const errorPx = Math.hypot(dxPx, dyPx);
    const errorDeg = errorPx * degPerPx;

    vectors.push({
      targetX: cluster.targetX,
      targetY: cluster.targetY,
      predX,
      predY,
      errorPx,
      errorDeg,
    });
  }

  const errs = vectors.map((v) => v.errorPx);
  const meanErrorPx = errs.length > 0 ? errs.reduce((a, b) => a + b, 0) / errs.length : 999;
  const medianErrorPx = median(errs);
  const maxErrorPx = errs.length > 0 ? Math.max(...errs) : 999;
  const meanErrorDeg = meanErrorPx * degPerPx;

  return {
    passIndex: model.passIndex,
    meanErrorPx,
    medianErrorPx,
    maxErrorPx,
    meanErrorDeg,
    usedRbf: model.rbf.enabled,
    lambdaX: model.lambdaX,
    lambdaY: model.lambdaY,
    vectors,
  };
}

/**
 * Unified Dual-Workflow Calibration Session Manager:
 * - Supports Free-Flow Pointer+Gaze Co-Calibration (`T`) with 24 balanced spatial zones
 *   and continuous background refitting.
 * - Supports Closed-Loop 3-Pass Calibration (`Collect -> Test -> Adaptive Refine`)
 *   seamlessly seeded by any co-calibration zones, strictly retaining the best verified model.
 */
export class UnifiedCalibrationSession {
  private trainClusters: TargetCluster[] = [];
  private coCalZones: Map<number, { sumX: number; sumY: number; count: number; samples: number[][] }> =
    new Map();
  private activeModel: TrainedGazeModel | null = null;
  private bestVerifiedModel: TrainedGazeModel | null = null;
  private bestReport: VerificationReport | null = null;
  private passHistory: VerificationReport[] = [];

  public reset(): void {
    this.trainClusters = [];
    this.coCalZones.clear();
    this.activeModel = null;
    this.bestVerifiedModel = null;
    this.bestReport = null;
    this.passHistory = [];
  }

  public addTrainingClusters(clusters: TargetCluster[]): void {
    this.trainClusters.push(...clusters);
  }

  /**
   * Ingests a velocity-gated, blink-free Pointer+Gaze co-calibration sample into the
   * balanced 6x4 (24-zone) spatial grid. Returns the zone index [0..23] and whether a new
   * sample was accepted.
   */
  public ingestCoCalibrationSample(
    pointerX: number,
    pointerY: number,
    features: number[]
  ): { zoneIndex: number; accepted: boolean; zonesCovered: number } {
    const col = Math.max(0, Math.min(CO_CAL_COLS - 1, Math.floor(pointerX * CO_CAL_COLS)));
    const row = Math.max(0, Math.min(CO_CAL_ROWS - 1, Math.floor(pointerY * CO_CAL_ROWS)));
    const zoneIndex = row * CO_CAL_COLS + col;

    let bucket = this.coCalZones.get(zoneIndex);
    if (!bucket) {
      bucket = { sumX: 0, sumY: 0, count: 0, samples: [] };
      this.coCalZones.set(zoneIndex, bucket);
    }

    if (bucket.samples.length >= CO_CAL_MAX_SAMPLES_PER_ZONE) {
      // Rolling replacement keeps recent head-pose alignment fresh while remaining balanced
      bucket.samples.shift();
      bucket.samples.push([...features]);
      bucket.sumX = bucket.sumX * 0.92 + pointerX * (bucket.count * 0.08);
      bucket.sumY = bucket.sumY * 0.92 + pointerY * (bucket.count * 0.08);
      return { zoneIndex, accepted: true, zonesCovered: this.coCalZones.size };
    }

    bucket.samples.push([...features]);
    bucket.sumX += pointerX;
    bucket.sumY += pointerY;
    bucket.count += 1;
    return { zoneIndex, accepted: true, zonesCovered: this.coCalZones.size };
  }

  public getCoCalZoneCounts(): number[] {
    const arr = new Array<number>(CO_CAL_TOTAL_ZONES).fill(0);
    for (const [idx, b] of this.coCalZones.entries()) {
      arr[idx] = b.samples.length;
    }
    return arr;
  }

  public getCombinedClusters(): TargetCluster[] {
    const coClusters: TargetCluster[] = [];
    for (const [zoneIdx, b] of this.coCalZones.entries()) {
      if (b.samples.length < 2) continue;
      coClusters.push({
        id: `cocal-z${zoneIdx}`,
        targetX: b.sumX / Math.max(1, b.count),
        targetY: b.sumY / Math.max(1, b.count),
        samples: b.samples,
      });
    }
    return [...coClusters, ...this.trainClusters];
  }

  /**
   * Refits the live model (used continuously during Pointer+Gaze Co-Calibration and
   * at the end of each 3-pass collection step).
   */
  public refit(passIndex = 1, allowRbf?: boolean): TrainedGazeModel | null {
    const clusters = this.getCombinedClusters();
    if (clusters.length < 4) return null;
    const enableRbf = allowRbf ?? (passIndex >= 2 || this.coCalZones.size >= 12);
    const model = fitCalibrationModel(clusters, { passIndex, allowRbf: enableRbf });
    this.activeModel = model;
    return model;
  }

  /**
   * Verifies the newly fitted model on the 5 independent held-out cyan targets and
   * strictly retains whichever verified model achieves the lowest mean error!
   */
  public verifyAndSelectBest(
    candidate: TrainedGazeModel,
    testClusters: TargetCluster[],
    viewportW: number,
    viewportH: number,
    fovDeg = 62
  ): { report: VerificationReport; improved: boolean; bestModel: TrainedGazeModel } {
    const report = evaluateVerificationClusters(
      candidate,
      testClusters,
      viewportW,
      viewportH,
      fovDeg
    );
    this.passHistory.push(report);

    let improved = false;
    if (!this.bestReport || report.meanErrorPx < this.bestReport.meanErrorPx) {
      this.bestReport = report;
      this.bestVerifiedModel = candidate;
      this.activeModel = candidate;
      improved = true;
    } else if (this.bestVerifiedModel) {
      // Revert active model to the strictly best verified model!
      this.activeModel = this.bestVerifiedModel;
    }

    return {
      report,
      improved,
      bestModel: this.bestVerifiedModel ?? candidate,
    };
  }

  public getActiveModel(): TrainedGazeModel | null {
    return this.activeModel;
  }

  public getBestReport(): VerificationReport | null {
    return this.bestReport;
  }

  public getPassHistory(): readonly VerificationReport[] {
    return this.passHistory;
  }

  public getSummary(): CalibrationModelSummary {
    const m = this.activeModel;
    return {
      isCalibrated: m !== null,
      passCount: this.passHistory.length,
      bestPassIndex: this.bestReport?.passIndex ?? (m?.passIndex ?? 0),
      sampleCount: m?.sampleCount ?? 0,
      targetCount: m?.targetCount ?? 0,
      coCalZonesCovered: this.coCalZones.size,
      usedRbf: m?.rbf.enabled ?? false,
      verifiedMeanErrorPx: this.bestReport ? this.bestReport.meanErrorPx : null,
      verifiedMeanErrorDeg: this.bestReport ? this.bestReport.meanErrorDeg : null,
    };
  }
}
