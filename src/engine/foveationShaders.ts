import { MAX_MEMORY_ANCHORS } from '../memory/perceptualMemory';

/**
 * Fullscreen triangle / quad vertex shader in GLSL ES 3.00 (Three.js RawShaderMaterial / GLSL3).
 */
export const FULLSCREEN_VERTEX_GLSL3 = /* glsl */ `
in vec3 position;
in vec2 uv;
out vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Separable 9-tap Gaussian Pyramid Downsample Fragment Shader (GLSL ES 3.00).
 * Operates strictly in linear light (RGBA16F or RGBA8 fallback).
 * Supports horizontal pass (uDirection = (1, 0)) and vertical pass (uDirection = (0, 1)).
 */
export const GAUSSIAN_9TAP_FRAGMENT_GLSL3 = /* glsl */ `
precision highp float;

uniform sampler2D uSource;
uniform vec2 uTexelSize;
uniform vec2 uDirection;

in vec2 vUv;
out vec4 fragColor;

void main() {
  // Normalized 9-tap Gaussian kernel (sigma ~ 1.85) for alias-free pyramid downsampling
  const float w0 = 0.214607;
  const float w1 = 0.189879;
  const float w2 = 0.131514;
  const float w3 = 0.071303;
  const float w4 = 0.030255;
  const float norm = w0 + 2.0 * (w1 + w2 + w3 + w4);

  vec2 stepUv = uTexelSize * uDirection;
  vec4 acc = texture(uSource, vUv) * w0;
  acc += (texture(uSource, vUv + stepUv * 1.0) + texture(uSource, vUv - stepUv * 1.0)) * w1;
  acc += (texture(uSource, vUv + stepUv * 2.0) + texture(uSource, vUv - stepUv * 2.0)) * w2;
  acc += (texture(uSource, vUv + stepUv * 3.0) + texture(uSource, vUv - stepUv * 3.0)) * w3;
  acc += (texture(uSource, vUv + stepUv * 4.0) + texture(uSource, vUv - stepUv * 4.0)) * w4;

  fragColor = acc / norm;
}
`;

/**
 * Master Binocular Retinal Foveation, Accommodation DoF, HPE LMS Opponent Cone Pathways,
 * Scotopic Purkinje Shift, World-Locked Bouma's Law Crowding, 3D Perceptual Scene Memory,
 * Dual Signed Curvature (Concave Dome / Retinal V1), and Multi-Mode Stereo Compositor.
 */
export const RETINAL_EYE_FRAGMENT_GLSL3 = /* glsl */ `
precision highp float;

#define MAX_ANCHORS ${MAX_MEMORY_ANCHORS}

// 7-level linear-light Gaussian pyramid
uniform sampler2D uPyr0;
uniform sampler2D uPyr1;
uniform sampler2D uPyr2;
uniform sampler2D uPyr3;
uniform sampler2D uPyr4;
uniform sampler2D uPyr5;
uniform sampler2D uPyr6;
uniform sampler2D uDepthTex;

uniform vec2 uResolution;
uniform vec2 uGazeSrcUV;       // Fovea center in source eye UV [0..1]
uniform vec2 uHalfFovDeg;      // (halfFovH, halfFovV) in degrees
uniform float uE2Deg;          // Cortical magnification E2 (default 2.3 deg)
uniform float uNear;
uniform float uFar;
uniform float uFocusDistM;     // Smoothly accommodated focal distance (m)
uniform float uPupilMm;        // Pupil aperture diameter (mm)
uniform float uDofStrength;    // Optical DoF multiplier
uniform float uChromaticStr;   // HPE LMS opponent falloff strength
uniform float uPurkinjeStr;    // Scotopic ~498nm Purkinje shift strength
uniform float uCrowdingStr;    // World-locked Bouma's Law crowding strength
uniform float uSignedCurvature;// [-1 = Concave Dome, 0 = Flat, +1 = Retinal/V1]
uniform float uSplitPos;       // Split compare divider [0..1]
uniform int uRenderMode;       // 0=foveated, 1=memory-map, 2=split-compare, 3=raw
uniform int uMemoryEnabled;    // 0=off, 1=on
uniform int uMemoryMode;       // 0=world-anchored, 1=pov-locked
uniform int uMemCount;
uniform vec3 uCameraPos;
uniform mat4 uInvViewProj;

uniform vec4 uMemPosRad[MAX_ANCHORS];
uniform vec4 uMemNormAcuity[MAX_ANCHORS];
uniform vec4 uMemViewColor[MAX_ANCHORS];
uniform vec4 uMemMeta[MAX_ANCHORS];

in vec2 vUv;
out vec4 fragColor;

const float PI = 3.14159265359;
const float DEG_TO_RAD = 0.01745329252;

// Exact D65-normalized Hunt-Pointer-Estevez matrices (linear sRGB <-> LMS)
const mat3 RGB_TO_LMS = mat3(
  0.31399022, 0.15537241, 0.01775239,
  0.63951294, 0.75789446, 0.10944209,
  0.04649684, 0.08673313, 0.87280552
);

const mat3 LMS_TO_RGB = mat3(
   5.47221536, -1.12524293,  0.02979362,
  -4.64198155,  2.29317750, -0.19312879,
   0.16976619, -0.16793457,  1.16333517
);

// Mirror of src/optics/curvatureMath.ts screenToSourceUV
struct CurveSample {
  vec2 uv;
  bool inside;
  float edgeMetric;
  float cupDepth;
};

CurveSample applyCurvatureMap(vec2 screenUv, float signedK) {
  CurveSample res;
  float k = clamp(signedK, -1.0, 1.0);
  if (abs(k) < 0.0002) {
    res.uv = screenUv;
    res.inside = true;
    res.edgeMetric = max(abs(screenUv.x * 2.0 - 1.0), abs(screenUv.y * 2.0 - 1.0));
    res.cupDepth = 0.0;
    return res;
  }

  float x = screenUv.x * 2.0 - 1.0;
  float y = screenUv.y * 2.0 - 1.0;

  if (k < 0.0) {
    float a = -k;
    float s = 1.0 + a * 2.05;
    float pad = 1.0 + a * 0.05;
    float xp = x * pad;
    float yp = y * pad;

    float xWrap = asinh(xp * s) / asinh(s);
    float xSrc = mix(x, xWrap, a);

    float wingFactor = 1.0 + a * 0.22 * (1.0 - min(1.2, xp * xp));
    float sy = 1.0 + a * 0.9;
    float yWrap = asinh(yp * sy) / asinh(sy);
    float ySrc = mix(y, yWrap, a) * wingFactor;

    res.uv = vec2(xSrc, ySrc) * 0.5 + 0.5;
    res.inside = abs(xSrc) <= 1.0 && abs(ySrc) <= 1.0;
    res.edgeMetric = max(abs(xSrc), abs(ySrc));
    // Concave cup shading metric: deeper at center, flared bright near outer wings
    res.cupDepth = a * clamp(1.0 - (xp * xp * 0.72 + yp * yp * 0.35), 0.0, 1.0);
    return res;
  }

  // Retinal / V1 Map (k > 0)
  float a = k;
  float b = max(0.001, a * 1.55);
  float pad = 1.0 + a * 0.08;
  float xp = x * pad;
  float yp = y * pad;
  float r = length(vec2(xp, yp));

  float scale = 1.0;
  if (r > 0.0001) {
    float rWarp = sinh(r * b) / sinh(b);
    float rSrc = mix(r, rWarp, a);
    scale = rSrc / r;
  } else {
    scale = mix(1.0, b / sinh(b), a);
  }

  float xSrc = xp * scale;
  float ySrc = yp * scale;
  float radialEdge = length(vec2(xSrc, ySrc) * 0.92);
  float boxEdge = max(abs(xSrc), abs(ySrc));

  res.uv = vec2(xSrc, ySrc) * 0.5 + 0.5;
  res.inside = abs(xSrc) <= 1.0 && abs(ySrc) <= 1.0 && radialEdge <= 1.18;
  res.edgeMetric = mix(boxEdge, max(boxEdge, radialEdge / 1.18), a * 0.55);
  res.cupDepth = -a * clamp(r * r * 0.55, 0.0, 1.0);
  return res;
}

vec3 samplePyramidLevel(int idx, vec2 uv) {
  vec2 cUv = clamp(uv, vec2(0.0005), vec2(0.9995));
  if (idx <= 0) return texture(uPyr0, cUv).rgb;
  if (idx == 1) return texture(uPyr1, cUv).rgb;
  if (idx == 2) return texture(uPyr2, cUv).rgb;
  if (idx == 3) return texture(uPyr3, cUv).rgb;
  if (idx == 4) return texture(uPyr4, cUv).rgb;
  if (idx == 5) return texture(uPyr5, cUv).rgb;
  return texture(uPyr6, cUv).rgb;
}

// Smooth clamped Catmull-Rom cubic trilinear sampling across the 7-level pyramid
// Keeps LOD = 0 exact (100% full-res foveal crispness) with smooth C1 inter-level transitions
// and strictly prevents HDR ringing.
vec3 samplePyramidCubic(vec2 uv, float lod) {
  float cl = clamp(lod, 0.0, 6.0);
  int i = int(floor(cl));
  float t = fract(cl);
  if (t < 0.0005) return samplePyramidLevel(i, uv);

  vec3 c0 = samplePyramidLevel(max(0, i - 1), uv);
  vec3 c1 = samplePyramidLevel(i, uv);
  vec3 c2 = samplePyramidLevel(min(6, i + 1), uv);
  vec3 c3 = samplePyramidLevel(min(6, i + 2), uv);

  float t2 = t * t;
  float t3 = t2 * t;
  vec3 cr = 0.5 * (
    (2.0 * c1) +
    (-c0 + c2) * t +
    (2.0 * c0 - 5.0 * c1 + 4.0 * c2 - c3) * t2 +
    (-c0 + 3.0 * c1 - 3.0 * c2 + c3) * t3
  );
  return clamp(cr, min(c1, c2), max(c1, c2));
}

float linearizeDepth(float depthNdc) {
  float z = depthNdc * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(0.0001, (uFar + uNear - z * (uFar - uNear)));
}

vec3 reconstructWorldPos(vec2 uv, float depth01) {
  vec4 clip = vec4(uv * 2.0 - 1.0, depth01 * 2.0 - 1.0, 1.0);
  vec4 world = uInvViewProj * clip;
  return world.xyz / max(0.00001, world.w);
}

// Fast smooth 3D world-locked gradient value noise for Bouma's Law crowding
float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3D(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
    mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
    f.z
  );
}

vec3 applyOpponentConeAndPurkinje(vec3 rgbLin, float eccDeg) {
  vec3 lms = RGB_TO_LMS * rgbLin;
  float A = 0.6372 * lms.x + 0.3628 * lms.y;
  float rg = lms.x - lms.y;
  float by = lms.z - 0.5 * (lms.x + lms.y);

  // Empirical peripheral attenuation: steep L-M drop, gradual S-(L+M)/2 persistence
  float rgGain = 1.0 / (1.0 + pow(eccDeg / 6.5, 1.65));
  float byGain = 1.0 / (1.0 + pow(eccDeg / 16.5, 1.35));

  float effRg = rg * mix(1.0, rgGain, uChromaticStr);
  float effBy = by * mix(1.0, byGain, uChromaticStr);

  float La = A + 0.3628 * effRg;
  float Ma = A - 0.6372 * effRg;
  float Sa = effBy + 0.5 * (La + Ma);

  vec3 outRgb = max(vec3(0.0), LMS_TO_RGB * vec3(La, Ma, Sa));

  // Scotopic Purkinje rod shift (~498 nm peak luminance in far periphery)
  float tRod = smoothstep(10.0, 42.0, eccDeg) * uPurkinjeStr * uChromaticStr;
  if (tRod > 0.001) {
    float yRod = dot(rgbLin, vec3(0.062, 0.608, 0.330));
    vec3 rodColor = vec3(yRod * 0.89, yRod * 0.99, yRod * 1.09);
    outRgb = mix(outRgb, rodColor, tRod);
  }
  return outRgb;
}

// ACES Filmic tone mapping + exact linear -> sRGB transfer
vec3 acesFilmic(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

void main() {
  CurveSample cs = applyCurvatureMap(vUv, uSignedCurvature);

  // Outside curved display bezel -> calibrated obsidian graphite void + crisp 1px optical rim
  if (!cs.inside) {
    float rim = smoothstep(1.03, 1.0, cs.edgeMetric);
    vec3 voidCol = vec3(0.028, 0.033, 0.042);
    vec3 rimCol = uSignedCurvature < 0.0
      ? vec3(0.94, 0.66, 0.24) * 0.42
      : vec3(0.32, 0.78, 0.92) * 0.42;
    fragColor = vec4(mix(voidCol, rimCol, rim), 1.0);
    return;
  }

  vec2 uv = cs.uv;
  float depth01 = texture(uDepthTex, uv).r;
  float depthM = linearizeDepth(depth01);
  vec3 worldPos = reconstructWorldPos(uv, depth01);

  // Exact geometric surface normal from screen-space derivatives of world position
  vec3 dPdx = dFdx(worldPos);
  vec3 dPdy = dFdy(worldPos);
  vec3 rawNormal = cross(dPdx, dPdy);
  float rawNLen = length(rawNormal);
  vec3 fragNormal = rawNLen > 1e-12 ? rawNormal / rawNLen : vec3(0.0, 1.0, 0.0);

  // Raw unprocessed mode or left half of Split Compare
  if (uRenderMode == 3 || (uRenderMode == 2 && vUv.x < uSplitPos)) {
    vec3 rawLin = texture(uPyr0, uv).rgb;
    vec3 outCol = linearToSrgb(acesFilmic(rawLin));
    // Subtle split divider line
    if (uRenderMode == 2 && abs(vUv.x - uSplitPos) < 1.5 / max(1.0, uResolution.x)) {
      outCol = vec3(0.94, 0.66, 0.24);
    }
    fragColor = vec4(outCol, 1.0);
    return;
  }

  // Visual angle eccentricity in degrees relative to this eye's projected fixation center
  vec2 deltaDeg = (uv - uGazeSrcUV) * 2.0 * uHalfFovDeg;
  float eccDeg = length(deltaDeg);

  // ---- Perceptual 3D Scene Memory Evaluation ----
  float memAcuity = 0.0;
  float memColor = 0.0;
  float memCons = 0.0;

  if (uMemoryEnabled == 1 && uMemCount > 0) {
    for (int i = 0; i < MAX_ANCHORS; i++) {
      if (i >= uMemCount) break;
      vec4 posRad = uMemPosRad[i];
      vec4 normAc = uMemNormAcuity[i];
      vec4 viewCol = uMemViewColor[i];
      vec4 meta = uMemMeta[i];

      if (uMemoryMode == 1) {
        // Strict POV-Locked screen-space memory field (generous flat-top parafoveal plateau)
        vec2 duvDeg = (uv - meta.xy) * 2.0 * uHalfFovDeg;
        float eMem = length(duvDeg);
        float plateauDeg = 9.5 + meta.w * 4.5;
        float env = exp(-pow(eMem / plateauDeg, 3.0) * 0.85);
        memAcuity = max(memAcuity, normAc.w * env);
        memColor = max(memColor, viewCol.w * env);
        memCons = max(memCons, meta.w * env);
      } else {
        // 3D World-Anchored reprojection with automatic occlusion, normal, angle & distance-res checks
        vec3 toFrag = worldPos - posRad.xyz;
        float dWorld = length(toFrag);
        float rad = max(0.15, posRad.w);
        if (dWorld > rad * 1.9) continue;

        float nAlign = abs(dot(fragNormal, normAc.xyz));
        float normalW = smoothstep(0.15, 0.70, nAlign);

        vec3 curView = normalize(uCameraPos - posRad.xyz);
        float angleW = smoothstep(0.28, 0.82, dot(curView, viewCol.xyz));

        float curDist = max(0.2, length(uCameraPos - posRad.xyz));
        float distCap = clamp((meta.z * 1.15) / curDist, 0.0, 1.0);

        // Flat-top super-Gaussian spatial envelope so inspected signs & blooms stay uniformly clear
        float radialW = exp(-pow(dWorld / rad, 3.0) * 0.85);
        float w = radialW * normalW * angleW;

        memAcuity = max(memAcuity, normAc.w * w * distCap);
        memColor = max(memColor, viewCol.w * w);
        memCons = max(memCons, meta.w * w);
      }
    }
  }

  // ---- Retinal Cortical Magnification LOD + Crystalline Lens Accommodation DoF ----
  float retLodBase = log2(1.0 + eccDeg / max(0.5, uE2Deg));

  // Thin-lens Circle of Confusion tied smoothly to fixated object's distance
  float dofLod = 0.0;
  if (uDofStrength > 0.001 && depth01 < 0.9997) {
    float apertureM = max(0.0015, uPupilMm * 0.001);
    float z = max(0.15, depthM);
    float f = max(0.18, uFocusDistM);
    float cocRad = apertureM * abs(z - f) / (z * f);
    float pxPerRad = uResolution.y / max(0.15, uHalfFovDeg.y * 2.0 * DEG_TO_RAD);
    float cocPx = cocRad * pxPerRad * uDofStrength * 0.55;
    dofLod = min(5.2, log2(1.0 + cocPx));
  }

  // Baseline unremembered quadrature blur (retinal eccentricity + lens accommodation DoF)
  float sRetBase = max(0.0, exp2(retLodBase) - 1.0);
  float sDofBase = max(0.0, exp2(dofLod) - 1.0);
  float baselineLod = clamp(log2(1.0 + length(vec2(sRetBase, sDofBase))), 0.0, 6.0);

  // Perceptual 3D Scene Memory cortical reconstruction:
  // - 1st glance (memCons ~ 0.06): clearly readable elevated detail (LOD ~ 1.15, softer than live fovea 0.0)
  // - Repeated revisits (memCons -> 1.0): consolidates resolution finer and finer (down to LOD ~ 0.18)
  // - Naturally overrides both peripheral retinal blur AND transient lens-accommodation blur on remembered surfaces,
  //   while decaying smoothly back toward baselineLod as memory fades!
  float memTargetLod = mix(1.18, 0.18, clamp(memCons, 0.0, 1.0));
  float memPull = smoothstep(0.04, 0.68, memAcuity);
  float totalLod = mix(baselineLod, min(baselineLod, memTargetLod), memPull);

  // ---- World-Locked Bouma's Law Radial Peripheral Crowding ----
  vec2 sampleUv = uv;
  if (uCrowdingStr > 0.001 && eccDeg > 3.2) {
    float crowdFactor = smoothstep(3.2, 28.0, eccDeg) * uCrowdingStr * (1.0 - memPull * 0.92);
    vec2 radialDir = normalize(uv - uGazeSrcUV + vec2(0.00001));
    vec2 tangentDir = vec2(-radialDir.y, radialDir.x);

    // Distance-normalized 3D world coordinates keep crowding strictly world-anchored
    // with smooth organic feature pooling (no pixel-scale grain on distant edges)
    float worldFreq = 2.0 / max(1.0, depthM * 0.45);
    vec3 wCoord = worldPos * worldFreq;
    float nRad = (noise3D(wCoord) - 0.5) * 2.0;
    float nTan = (noise3D(wCoord + vec3(19.7, 7.3, 41.1)) - 0.5) * 2.0;

    // Bouma's Law anisotropy: radial crowding extent ~2.2x tangential extent
    float amp = crowdFactor * 0.0078;
    sampleUv += radialDir * (nRad * amp) + tangentDir * (nTan * amp * 0.42);
    sampleUv = clamp(sampleUv, vec2(0.001), vec2(0.999));
  }

  // Sample 7-level linear-light Gaussian pyramid with smooth cubic interpolation
  vec3 blurredLin = samplePyramidCubic(sampleUv, totalLod);

  // Apply HPE LMS opponent cone falloff + Purkinje rod shift (vivid remembered color restored!)
  float colorPull = smoothstep(0.04, 0.65, memColor);
  float colorEcc = eccDeg * (1.0 - colorPull * 0.96);
  vec3 retinalLin = applyOpponentConeAndPurkinje(blurredLin, colorEcc);

  // Concave dome / Retinal V1 subtle optical surface depth cue
  if (abs(uSignedCurvature) > 0.01) {
    float edgeHighlight = smoothstep(0.96, 1.0, cs.edgeMetric) * 0.14;
    if (uSignedCurvature < 0.0) {
      // Subtle concave cup depth shading (gently deeper bowl center, bright curved wings)
      retinalLin *= (1.0 - cs.cupDepth * 0.11);
      retinalLin += vec3(0.94, 0.66, 0.24) * edgeHighlight * 0.32;
    } else {
      // Retinal V1 barrel subtle vignette & cyan-graphite cortical edge cue
      retinalLin *= (1.0 + cs.cupDepth * 0.14);
      retinalLin += vec3(0.32, 0.78, 0.92) * edgeHighlight * 0.28;
    }
  }

  vec3 finalSrgb = linearToSrgb(acesFilmic(retinalLin));

  // ---- Analytical View Mode: 3D Memory & Acuity Map ----
  if (uRenderMode == 1) {
    float luma = dot(finalSrgb, vec3(0.299, 0.587, 0.114));
    vec3 baseMono = vec3(luma * 0.42, luma * 0.45, luma * 0.50);

    // Live foveal acuity field (calibrated amber)
    float foveaBand = exp(-pow(eccDeg / (uE2Deg * 2.1), 2.0));
    vec3 colMap = baseMono + vec3(0.95, 0.66, 0.24) * foveaBand * 0.68;

    // 3D World-Anchored Memory zones (emerald -> warm gold by consolidation)
    vec3 memTint = mix(vec3(0.14, 0.86, 0.72), vec3(0.98, 0.78, 0.28), memCons);
    colMap = mix(colMap, colMap * 0.35 + memTint * 0.95, clamp(memAcuity * 1.15, 0.0, 0.92));

    // Iso-eccentricity calibration rings at 5°, 15°, 30°
    float ring5 = smoothstep(0.16, 0.0, abs(eccDeg - 5.0));
    float ring15 = smoothstep(0.22, 0.0, abs(eccDeg - 15.0));
    float ring30 = smoothstep(0.28, 0.0, abs(eccDeg - 30.0));
    colMap += vec3(0.94, 0.66, 0.24) * (ring5 * 0.55 + ring15 * 0.35 + ring30 * 0.22);

    // DoF blur contour hint (cool cobalt tint for out-of-focus depth zones)
    colMap += vec3(0.18, 0.45, 0.88) * clamp(dofLod / 4.5, 0.0, 0.42);
    finalSrgb = clamp(colMap, 0.0, 1.0);
  }

  // Split compare hairline divider
  if (uRenderMode == 2 && abs(vUv.x - uSplitPos) < 1.5 / max(1.0, uResolution.x)) {
    finalSrgb = vec3(0.94, 0.66, 0.24);
  }

  fragColor = vec4(finalSrgb, 1.0);
}
`;

/**
 * Stereo Compositor Fragment Shader (GLSL ES 3.00):
 * Combines pre-foveated Left Eye and Right Eye textures for:
 *   0 = Dual-Eye Stereo Split (Parallel / Cross-Eye / VR-Preview subtle barrel)
 *   1 = Dubois Half-Color Anaglyph Stereo (Red/Cyan with minimal retinal rivalry)
 */
export const STEREO_COMPOSITE_FRAGMENT_GLSL3 = /* glsl */ `
precision highp float;

uniform sampler2D uLeftEye;
uniform sampler2D uRightEye;
uniform int uCompositeMode; // 0 = split, 1 = anaglyph
uniform int uArrangement;   // 0 = parallel, 1 = cross-eye, 2 = vr-preview
uniform vec2 uResolution;

in vec2 vUv;
out vec4 fragColor;

void main() {
  if (uCompositeMode == 1) {
    // Dubois optimized half-color Red/Cyan anaglyph matrix
    vec3 L = texture(uLeftEye, vUv).rgb;
    vec3 R = texture(uRightEye, vUv).rgb;

    mat3 mLeft = mat3(
       0.456100, -0.0400822, -0.0152161,
       0.500484, -0.0378246, -0.0205971,
       0.176381, -0.0157589, -0.00546856
    );
    mat3 mRight = mat3(
      -0.0434706,  0.378476, -0.0721527,
      -0.0879388,  0.733640, -0.1129610,
      -0.00155529, -0.0184503, 1.2264000
    );

    vec3 outCol = clamp(mLeft * L + mRight * R, 0.0, 1.0);
    fragColor = vec4(outCol, 1.0);
    return;
  }

  // Dual-Eye Stereo Split (Left half | Right half)
  bool isRightHalf = vUv.x >= 0.5;
  vec2 eyeUv = vec2(isRightHalf ? (vUv.x - 0.5) * 2.0 : vUv.x * 2.0, vUv.y);

  // Subtle VR HMD lens distortion mask when arrangement == 2 (vr-preview)
  if (uArrangement == 2) {
    vec2 p = eyeUv * 2.0 - 1.0;
    float r2 = dot(p, p);
    vec2 distUv = (p * (1.0 + 0.16 * r2 + 0.06 * r2 * r2)) * 0.5 + 0.5;
    if (distUv.x < 0.0 || distUv.x > 1.0 || distUv.y < 0.0 || distUv.y > 1.0) {
      float rim = smoothstep(0.03, 0.0, max(abs(distUv.x - 0.5), abs(distUv.y - 0.5)) - 0.5);
      fragColor = vec4(mix(vec3(0.025, 0.029, 0.036), vec3(0.94, 0.66, 0.24) * 0.28, rim), 1.0);
      return;
    }
    eyeUv = distUv;
  }

  // Center calibrated optical divider
  float divPx = abs(vUv.x - 0.5) * uResolution.x;
  if (divPx < 1.0) {
    fragColor = vec4(0.94, 0.66, 0.24, 1.0) * 0.55;
    return;
  }

  // Cross-eye swaps left/right halves
  bool sampleRight = uArrangement == 1 ? !isRightHalf : isRightHalf;
  vec3 col = sampleRight ? texture(uRightEye, eyeUv).rgb : texture(uLeftEye, eyeUv).rgb;
  fragColor = vec4(col, 1.0);
}
`;
