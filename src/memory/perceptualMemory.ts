import type { MemoryMode, Vec2, Vec3 } from '../types';

export const MAX_MEMORY_ANCHORS = 40;

export interface MemoryAnchor {
  id: number;
  /** 3D world-space position of inspected surface */
  position: Vec3;
  /** 3D world-space surface normal */
  normal: Vec3;
  /** Unit vector from surface toward observer at inspection time */
  viewDir: Vec3;
  /** Distance from observer to surface when inspected (caps recalled resolution!) */
  inspectDist: number;
  /** World-space patch radius covering the foveal glimpse */
  radius: number;
  /** Screen UV at inspection time (for POV-locked mode) */
  screenUV: Vec2;
  /** Current memory trace strength in [0, 1] */
  strength: number;
  /** Consolidation level in [0, 1]: revisiting increases retained acuity & slows forgetting */
  consolidation: number;
  /** Distinct revisit counter */
  visits: number;
  /** Last timestamp (seconds) the user gazed at this anchor */
  lastVisitedSec: number;
  /** Whether the user is currently dwelling on this anchor */
  currentlyFixated: boolean;
}

export interface MemoryUpdateInput {
  enabled: boolean;
  mode: MemoryMode;
  persistence: number;
  dtSec: number;
  elapsedSec: number;
  hitPos: Vec3 | null;
  hitNormal: Vec3;
  observerPos: Vec3;
  gazeScreenUV: Vec2;
  fovDeg: number;
  povPositionDelta: number;
  povRotationDelta: number;
}

export interface MemoryPackedUniforms {
  count: number;
  /** vec4[MAX]: xyz = worldPos, w = radius */
  posRad: Float32Array;
  /** vec4[MAX]: xyz = worldNormal, w = retainedAcuity [0..1] */
  normAcuity: Float32Array;
  /** vec4[MAX]: xyz = storedViewDir, w = retainedColor [0..1] */
  viewColor: Float32Array;
  /** vec4[MAX]: x = screenU, y = screenV, z = inspectDist, w = consolidation */
  meta: Float32Array;
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function normalize3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-6) return { x: 0, y: 1, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * Biologically grounded trans-saccadic 3D Perceptual Scene Memory:
 * - Gazing at 3D point A yields peak foveal detail and seeds/strengthens an anchor.
 * - Shifting gaze to B leaves A vividly colored with elevated acuity (softer than live fovea
 *   on a brief single glance).
 * - Revisiting A repeatedly consolidates it, pushing retained resolution finer and slowing decay.
 * - Neglecting A gradually decays its trace back to baseline eccentricity foveation.
 * - Supports both Strict POV-Locked decay on camera motion AND 3D World-Anchored reprojection
 *   with surface normal, occlusion, viewing-angle, and inspection-distance checks.
 */
export class PerceptualSceneMemory {
  private anchors: MemoryAnchor[] = [];
  private nextId = 1;
  private lastFixatedAnchorId: number | null = null;
  private packed: MemoryPackedUniforms;

  constructor() {
    this.packed = {
      count: 0,
      posRad: new Float32Array(MAX_MEMORY_ANCHORS * 4),
      normAcuity: new Float32Array(MAX_MEMORY_ANCHORS * 4),
      viewColor: new Float32Array(MAX_MEMORY_ANCHORS * 4),
      meta: new Float32Array(MAX_MEMORY_ANCHORS * 4),
    };
  }

  public reset(): void {
    this.anchors = [];
    this.lastFixatedAnchorId = null;
    this.packed.count = 0;
  }

  public getAnchors(): readonly MemoryAnchor[] {
    return this.anchors;
  }

  /**
   * Retained sharpness/acuity fraction [0..1] for an anchor.
   * First glance retains ~0.70 acuity (clearly legible & vivid, noticeably softer than live fovea);
   * repeated consolidation visits push retained acuity toward ~0.96!
   */
  public static retainedAcuity(anchor: MemoryAnchor): number {
    const cap = 0.7 + 0.26 * anchor.consolidation;
    return Math.max(0, Math.min(0.96, anchor.strength * cap));
  }

  /**
   * Retained chromatic vividness [0..1] — human visual memory preserves color gist
   * strongly even on a single glance!
   */
  public static retainedColor(anchor: MemoryAnchor): number {
    return Math.max(0, Math.min(1, Math.pow(anchor.strength, 0.55) * (0.92 + 0.08 * anchor.consolidation)));
  }

  /**
   * Pure CPU evaluation of a single 3D World-Anchored memory sample at fragment (fragPos, fragNormal)
   * from current observer position (mirrors the GPU shader logic for unit verification!).
   */
  public evaluateWorldPoint(
    fragPos: Vec3,
    fragNormal: Vec3,
    observerPos: Vec3
  ): { acuity: number; color: number; consolidation: number } {
    let bestAcuity = 0;
    let bestColor = 0;
    let bestCons = 0;
    const nFrag = normalize3(fragNormal);

    for (const a of this.anchors) {
      const d = dist3(fragPos, a.position);
      const maxR = a.radius * 1.85;
      if (d > maxR) continue;

      // Reject strictly perpendicular 90° corners while smoothly supporting curved petals/sculptures
      const nAlign = Math.abs(dot3(nFrag, a.normal));
      if (nAlign < 0.15) continue;
      const normalWeight = Math.min(1, (nAlign - 0.15) / 0.55);

      // Current view direction vs stored inspection view direction
      const curView = normalize3({
        x: observerPos.x - a.position.x,
        y: observerPos.y - a.position.y,
        z: observerPos.z - a.position.z,
      });
      const vDot = dot3(curView, a.viewDir);
      if (vDot < 0.28) continue;
      const angleWeight = Math.min(1, (vDot - 0.28) / 0.54);

      // Resolution cap if observer walked much closer than when they originally glanced at it
      const currDist = Math.max(0.2, dist3(observerPos, a.position));
      const distResCap = Math.min(1, (a.inspectDist * 1.15) / currDist);

      // Flat-top super-Gaussian spatial plateau across the inspected surface
      const radial = Math.exp(-Math.pow(d / Math.max(0.15, a.radius), 3.0) * 0.85);
      const weight = radial * normalWeight * angleWeight;

      const ac = PerceptualSceneMemory.retainedAcuity(a) * weight * distResCap;
      const col = PerceptualSceneMemory.retainedColor(a) * weight;

      if (ac > bestAcuity) bestAcuity = ac;
      if (col > bestColor) bestColor = col;
      if (a.consolidation * weight > bestCons) bestCons = a.consolidation * weight;
    }

    return { acuity: bestAcuity, color: bestColor, consolidation: bestCons };
  }

  public update(input: MemoryUpdateInput): void {
    const dt = Math.min(0.1, Math.max(0.0001, input.dtSec));
    if (!input.enabled) {
      this.packed.count = 0;
      return;
    }

    // 1. POV-Locked Strict mode decays/clears remembered acuity proportionally to POV change
    if (input.mode === 'pov-locked') {
      const motionMag = input.povPositionDelta * 4.8 + input.povRotationDelta * 5.2;
      if (motionMag > 0.001) {
        const survival = Math.exp(-motionMag);
        for (const a of this.anchors) {
          a.strength *= survival;
          a.consolidation *= Math.pow(survival, 0.55);
        }
      }
    }

    // 2. Mark all anchors not currently fixated before checking live fixation
    for (const a of this.anchors) {
      a.currentlyFixated = false;
    }

    // 3. Ingest current 3D gaze fixation hit
    if (input.hitPos) {
      const inspectDist = Math.max(0.25, dist3(input.observerPos, input.hitPos));
      const viewDir = normalize3({
        x: input.observerPos.x - input.hitPos.x,
        y: input.observerPos.y - input.hitPos.y,
        z: input.observerPos.z - input.hitPos.z,
      });
      const norm = normalize3(input.hitNormal);

      // Generous parafoveal/object-gist world radius (~9.5° visual angle) so full inspected signs & blooms stay coherent
      const baseRadius = Math.max(0.48, Math.min(5.2, inspectDist * Math.tan((9.5 * Math.PI) / 180)));

      // Search for an existing nearby anchor on the same surface (or nearby screenUV in POV-locked)
      let matched: MemoryAnchor | null = null;
      let bestScore = Infinity;

      for (const a of this.anchors) {
        const dWorld = dist3(a.position, input.hitPos);
        const mergeDist = Math.max(a.radius, baseRadius) * 0.72;
        const sameFace = Math.abs(dot3(a.normal, norm)) > 0.35;
        const dScreen = Math.hypot(a.screenUV.x - input.gazeScreenUV.x, a.screenUV.y - input.gazeScreenUV.y);

        if (input.mode === 'pov-locked') {
          if (dScreen < 0.085 && dScreen < bestScore) {
            bestScore = dScreen;
            matched = a;
          }
        } else if (dWorld < mergeDist && sameFace && dWorld < bestScore) {
          bestScore = dWorld;
          matched = a;
        }
      }

      if (matched) {
        const isRevisit =
          this.lastFixatedAnchorId !== matched.id &&
          input.elapsedSec - matched.lastVisitedSec > 0.3;

        matched.currentlyFixated = true;
        matched.lastVisitedSec = input.elapsedSec;
        // Blend anchor metadata slightly toward newest inspection
        const blend = Math.min(0.22, dt * 2.6);
        matched.position.x += (input.hitPos.x - matched.position.x) * blend;
        matched.position.y += (input.hitPos.y - matched.position.y) * blend;
        matched.position.z += (input.hitPos.z - matched.position.z) * blend;
        matched.normal = normalize3({
          x: matched.normal.x + (norm.x - matched.normal.x) * blend,
          y: matched.normal.y + (norm.y - matched.normal.y) * blend,
          z: matched.normal.z + (norm.z - matched.normal.z) * blend,
        });
        matched.viewDir = normalize3({
          x: matched.viewDir.x + (viewDir.x - matched.viewDir.x) * blend,
          y: matched.viewDir.y + (viewDir.y - matched.viewDir.y) * blend,
          z: matched.viewDir.z + (viewDir.z - matched.viewDir.z) * blend,
        });
        matched.inspectDist = Math.min(matched.inspectDist, inspectDist);
        matched.screenUV = { ...input.gazeScreenUV };

        // Fast encoding up to full trace strength (~180ms glance fills trace!)
        matched.strength = Math.min(1, matched.strength + dt * 4.5);

        if (isRevisit) {
          matched.visits += 1;
          // Distinct revisit jump in consolidation -> noticeably sharper retained detail & much slower decay!
          matched.consolidation = Math.min(1, matched.consolidation + 0.28 * (1 - matched.consolidation * 0.4));
        } else {
          // Gentle sustained-dwell consolidation
          matched.consolidation = Math.min(1, matched.consolidation + dt * 0.16 * (1 - matched.consolidation));
        }
        matched.radius = Math.max(matched.radius, baseRadius * (1 + matched.consolidation * 0.32));
        this.lastFixatedAnchorId = matched.id;
      } else {
        const created: MemoryAnchor = {
          id: this.nextId++,
          position: { ...input.hitPos },
          normal: norm,
          viewDir,
          inspectDist,
          radius: baseRadius,
          screenUV: { ...input.gazeScreenUV },
          strength: Math.min(1, 0.58 + dt * 4.2),
          consolidation: 0.06,
          visits: 1,
          lastVisitedSec: input.elapsedSec,
          currentlyFixated: true,
        };
        this.anchors.push(created);
        this.lastFixatedAnchorId = created.id;
      }
    }

    // 4. Temporal forgetting of non-fixated anchors (first glance ~12s half-life; consolidated up to ~60s!)
    const persistenceScale = Math.max(0.3, Math.min(3.0, input.persistence));
    const baseDecayRate = 0.058 / persistenceScale;
    for (const a of this.anchors) {
      if (a.currentlyFixated) continue;
      // Consolidated traces persist up to 5x longer!
      const effectiveRate = baseDecayRate / (1 + 4.4 * a.consolidation);
      a.strength *= Math.exp(-effectiveRate * dt);
    }

    // 5. Prune forgotten traces and keep top MAX_MEMORY_ANCHORS by salience
    this.anchors = this.anchors.filter((a) => a.strength >= 0.035);
    if (this.anchors.length > MAX_MEMORY_ANCHORS) {
      this.anchors.sort(
        (a, b) =>
          (b.strength * (1 + b.consolidation)) - (a.strength * (1 + a.consolidation))
      );
      this.anchors.length = MAX_MEMORY_ANCHORS;
    }

    this.packUniforms();
  }

  public getPackedUniforms(): MemoryPackedUniforms {
    return this.packed;
  }

  /**
   * Estimates approximate fraction [0..1] of the visual field currently backed by
   * active perceptual scene memory.
   */
  public getCoverageRatio(): number {
    if (this.anchors.length === 0) return 0;
    let sum = 0;
    for (const a of this.anchors) {
      const areaWeight = 0.045 * (1 + 0.55 * a.consolidation);
      sum += a.strength * areaWeight;
    }
    return Math.min(0.95, 1 - Math.exp(-sum));
  }

  private packUniforms(): void {
    const count = Math.min(MAX_MEMORY_ANCHORS, this.anchors.length);
    this.packed.count = count;

    for (let i = 0; i < count; i++) {
      const a = this.anchors[i];
      const o = i * 4;
      this.packed.posRad[o] = a.position.x;
      this.packed.posRad[o + 1] = a.position.y;
      this.packed.posRad[o + 2] = a.position.z;
      this.packed.posRad[o + 3] = a.radius;

      this.packed.normAcuity[o] = a.normal.x;
      this.packed.normAcuity[o + 1] = a.normal.y;
      this.packed.normAcuity[o + 2] = a.normal.z;
      this.packed.normAcuity[o + 3] = PerceptualSceneMemory.retainedAcuity(a);

      this.packed.viewColor[o] = a.viewDir.x;
      this.packed.viewColor[o + 1] = a.viewDir.y;
      this.packed.viewColor[o + 2] = a.viewDir.z;
      this.packed.viewColor[o + 3] = PerceptualSceneMemory.retainedColor(a);

      this.packed.meta[o] = a.screenUV.x;
      this.packed.meta[o + 1] = a.screenUV.y;
      this.packed.meta[o + 2] = a.inspectDist;
      this.packed.meta[o + 3] = a.consolidation;
    }
  }
}
