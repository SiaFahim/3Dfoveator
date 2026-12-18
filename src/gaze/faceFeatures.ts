import type { GazeFeatureSample } from '../types';

export interface Landmark3D {
  x: number;
  y: number;
  z: number;
}

export interface BlendshapeEntry {
  categoryName: string;
  score: number;
}

export interface FaceLandmarkerFrame {
  faceLandmarks?: Landmark3D[][];
  faceBlendshapes?: Array<{ categories: BlendshapeEntry[] }>;
  facialTransformationMatrixes?: Array<{ data: Float32Array | number[] }>;
}

export const GAZE_FEATURE_DIM = 18;
/** Indices of primary geometric + neural features used by the Gaussian RBF local residual kernel */
export const RBF_PRIMARY_FEATURE_INDICES = [0, 1, 4, 5, 9, 10] as const;

function averageLandmarks(pts: Landmark3D[], indices: number[]): Landmark3D {
  let x = 0;
  let y = 0;
  let z = 0;
  let count = 0;
  for (const idx of indices) {
    const p = pts[idx];
    if (p) {
      x += p.x;
      y += p.y;
      z += p.z;
      count += 1;
    }
  }
  if (count === 0) return { x: 0.5, y: 0.5, z: 0 };
  return { x: x / count, y: y / count, z: z / count };
}

function getBlendshape(map: Map<string, number>, name: string): number {
  return map.get(name) ?? 0;
}

/**
 * Extracts roll- and eyelid-droop-invariant binocular canthal iris vectors,
 * inter-eye asymmetry, 3D head pose (yaw, pitch), face position (faceX, faceY),
 * camera-to-eye scale (faceScale), and neural eye-look blendshapes from MediaPipe
 * FaceLandmarker output.
 *
 * Key biological invariant:
 * Measuring iris centers relative to the RIGID medial & lateral canthi (eye corners
 * 33, 133, 362, 263) projected onto the inter-canthal baseline (u_canth, v_canth)
 * eliminates both head-roll rotation error AND vertical eyelid-droop contamination
 * when looking downward on a MacBook Pro display.
 */
export function extractGazeFeatures(
  result: FaceLandmarkerFrame,
  timestampMs: number
): GazeFeatureSample | null {
  const landmarks = result.faceLandmarks?.[0];
  if (!landmarks || landmarks.length < 474) {
    return null;
  }

  // Rigid orbital eye corners (medial & lateral canthi)
  const leftOuter = landmarks[33];
  const leftInner = landmarks[133];
  const rightInner = landmarks[362];
  const rightOuter = landmarks[263];

  // Refined iris centers (average of center + 4 iris perimeter points when present)
  const leftIris =
    landmarks.length >= 478
      ? averageLandmarks(landmarks, [468, 469, 470, 471, 472])
      : landmarks[468];
  const rightIris =
    landmarks.length >= 478
      ? averageLandmarks(landmarks, [473, 474, 475, 476, 477])
      : landmarks[473];

  // Rigid inter-canthal axis (head-roll invariant basis)
  const dxCanth = rightOuter.x - leftOuter.x;
  const dyCanth = rightOuter.y - leftOuter.y;
  const faceScale = Math.hypot(dxCanth, dyCanth);
  if (faceScale < 0.025) {
    return null;
  }

  const ux = dxCanth / faceScale;
  const uy = dyCanth / faceScale;
  // Orthogonal down-axis in image coordinates (rotates cleanly with head roll!)
  const vx = -uy;
  const vy = ux;

  // Left eye canthal midpoint & rigid horizontal width
  const leftMidX = 0.5 * (leftOuter.x + leftInner.x);
  const leftMidY = 0.5 * (leftOuter.y + leftInner.y);
  const leftWidth = Math.max(0.008, Math.hypot(leftInner.x - leftOuter.x, leftInner.y - leftOuter.y));

  // Right eye canthal midpoint & rigid horizontal width
  const rightMidX = 0.5 * (rightInner.x + rightOuter.x);
  const rightMidY = 0.5 * (rightInner.y + rightOuter.y);
  const rightWidth = Math.max(0.008, Math.hypot(rightOuter.x - rightInner.x, rightOuter.y - rightInner.y));

  // Roll-invariant & eyelid-droop-invariant normalized iris offsets
  const ldx = leftIris.x - leftMidX;
  const ldy = leftIris.y - leftMidY;
  const lx = (ldx * ux + ldy * uy) / leftWidth;
  const ly = (ldx * vx + ldy * vy) / leftWidth;

  const rdx = rightIris.x - rightMidX;
  const rdy = rightIris.y - rightMidY;
  const rx = (rdx * ux + rdy * uy) / rightWidth;
  const ry = (rdx * vx + rdy * vy) / rightWidth;

  const irisX = 0.5 * (lx + rx);
  const irisY = 0.5 * (ly + ry);
  const asymX = lx - rx;
  const asymY = ly - ry;

  // Head position in camera frame
  const faceX = 0.5 * (leftOuter.x + rightOuter.x) - 0.5;
  const faceY = 0.5 * (leftOuter.y + rightOuter.y) - 0.5;

  // 3D Head Pose (yaw, pitch) from facialTransformationMatrix with geometric fallback
  let yaw = 0;
  let pitch = 0;
  const mat = result.facialTransformationMatrixes?.[0]?.data;
  if (mat && mat.length >= 16) {
    // Column-major 4x4 rotation matrix from MediaPipe
    const r02 = mat[8];
    const r12 = mat[9];
    const r22 = mat[10];
    yaw = Math.atan2(r02, r22);
    pitch = Math.asin(Math.max(-1, Math.min(1, -r12)));
  } else {
    // Fallback geometric estimate from nose tip (1) relative to eye bridge & chin (152)
    const nose = landmarks[1];
    const bridgeX = 0.5 * (leftInner.x + rightInner.x);
    const bridgeY = 0.5 * (leftInner.y + rightInner.y);
    yaw = ((nose.x - bridgeX) / faceScale) * 2.2;
    pitch = ((nose.y - bridgeY) / faceScale - 0.34) * 2.2;
  }

  // Eyelid Eye Aspect Ratio (EAR) solely for blink detection (never used as vertical iris reference!)
  const lTop = landmarks[159];
  const lBot = landmarks[145];
  const rTop = landmarks[386];
  const rBot = landmarks[374];
  const earL = Math.hypot(lTop.x - lBot.x, lTop.y - lBot.y) / leftWidth;
  const earR = Math.hypot(rTop.x - rBot.x, rTop.y - rBot.y) / rightWidth;
  const ear = 0.5 * (earL + earR);

  // Neural MediaPipe eye-look & blink blendshapes
  const bsMap = new Map<string, number>();
  const cats = result.faceBlendshapes?.[0]?.categories ?? [];
  for (const c of cats) {
    bsMap.set(c.categoryName, c.score);
  }

  const blinkL = getBlendshape(bsMap, 'eyeBlinkLeft');
  const blinkR = getBlendshape(bsMap, 'eyeBlinkRight');
  const blinkScore = Math.max(blinkL, blinkR);
  const isBlink = blinkScore > 0.44 || ear < 0.145;

  // Consistent horizontal & vertical neural look signals
  const lookOutL = getBlendshape(bsMap, 'eyeLookOutLeft');
  const lookInL = getBlendshape(bsMap, 'eyeLookInLeft');
  const lookInR = getBlendshape(bsMap, 'eyeLookInRight');
  const lookOutR = getBlendshape(bsMap, 'eyeLookOutRight');
  const lookUpL = getBlendshape(bsMap, 'eyeLookUpLeft');
  const lookDownL = getBlendshape(bsMap, 'eyeLookDownLeft');
  const lookUpR = getBlendshape(bsMap, 'eyeLookUpRight');
  const lookDownR = getBlendshape(bsMap, 'eyeLookDownRight');

  const lookH = 0.5 * ((lookInL - lookOutL) + (lookOutR - lookInR));
  const lookV = 0.5 * ((lookDownL - lookUpL) + (lookDownR - lookUpR));

  // 18-dimensional physics-grounded feature vector
  const features = [
    irisX,              // 0: mean binocular canthal iris X
    irisY,              // 1: mean binocular canthal iris Y
    asymX,              // 2: inter-eye horizontal asymmetry
    asymY,              // 3: inter-eye vertical asymmetry
    yaw,                // 4: 3D head yaw
    pitch,              // 5: 3D head pitch
    faceX,              // 6: head X in webcam frame
    faceY,              // 7: head Y in webcam frame
    faceScale,          // 8: camera-to-eye scale
    lookH,              // 9: neural horizontal eye look
    lookV,              // 10: neural vertical eye look
    irisX * yaw,        // 11: horizontal gaze-head coupling
    irisY * pitch,      // 12: vertical gaze-head coupling
    irisX * irisY,      // 13: corneal curvature cross-term
    irisX * irisX,      // 14: horizontal nonlinear curvature
    irisY * irisY,      // 15: vertical nonlinear curvature
    yaw * faceX,        // 16: parallax offset coupling X
    pitch * faceY,      // 17: parallax offset coupling Y
  ];

  return {
    features,
    timestamp: timestampMs,
    isBlink,
    blinkScore,
    ear,
    yaw,
    pitch,
    faceX,
    faceY,
    faceScale,
    faceDetected: true,
  };
}
