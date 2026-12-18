import type { Vec2 } from '../types';

/**
 * Velocity-adaptive One-Euro low-pass filter (Casiez et al.) tuned for eye gaze:
 * silky smooth during steady fixation, near-zero lag during fast saccades.
 */
export class OneEuroFilter1D {
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;
  private xPrev: number | null = null;
  private dxPrev = 0;
  private tPrevSec: number | null = null;

  constructor(minCutoff = 1.15, beta = 2.4, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  public reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrevSec = null;
  }

  private static smoothingFactor(te: number, cutoff: number): number {
    const r = 2 * Math.PI * cutoff * te;
    return r / (r + 1);
  }

  public filter(value: number, timestampSec: number): number {
    if (this.xPrev === null || this.tPrevSec === null) {
      this.xPrev = value;
      this.dxPrev = 0;
      this.tPrevSec = timestampSec;
      return value;
    }

    const te = Math.max(1 / 240, timestampSec - this.tPrevSec);
    this.tPrevSec = timestampSec;

    const dx = (value - this.xPrev) / te;
    const aD = OneEuroFilter1D.smoothingFactor(te, this.dCutoff);
    const dxHat = aD * dx + (1 - aD) * this.dxPrev;
    this.dxPrev = dxHat;

    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const a = OneEuroFilter1D.smoothingFactor(te, cutoff);
    const xHat = a * value + (1 - a) * this.xPrev;
    this.xPrev = xHat;
    return xHat;
  }
}

export interface GazeStabilizerOptions {
  minCutoff?: number;
  beta?: number;
  dCutoff?: number;
  /** Maximum single-frame jump allowed before waiting 1 frame to confirm saccade */
  spikeThreshold?: number;
  /** Post-blink recovery hold in ms so eyelid rebound does not kick gaze */
  blinkRecoveryMs?: number;
}

/**
 * Full gaze output stabilizer combining:
 * 1. Blink hold suppression + post-blink recovery window
 * 2. Single-frame spike guard (rejects isolated 1-frame landmark glitches while allowing real saccades)
 * 3. Velocity-adaptive One-Euro 2D filtering
 */
export class GazeStabilizer {
  private readonly fx: OneEuroFilter1D;
  private readonly fy: OneEuroFilter1D;
  private readonly spikeThreshold: number;
  private readonly blinkRecoveryMs: number;

  private lastValid: Vec2 | null = null;
  private pendingSpike: Vec2 | null = null;
  private lastBlinkEndMs = -1e9;

  constructor(options: GazeStabilizerOptions = {}) {
    this.fx = new OneEuroFilter1D(
      options.minCutoff ?? 1.15,
      options.beta ?? 2.4,
      options.dCutoff ?? 1.0
    );
    this.fy = new OneEuroFilter1D(
      options.minCutoff ?? 1.15,
      options.beta ?? 2.4,
      options.dCutoff ?? 1.0
    );
    this.spikeThreshold = options.spikeThreshold ?? 0.26;
    this.blinkRecoveryMs = options.blinkRecoveryMs ?? 110;
  }

  public reset(): void {
    this.fx.reset();
    this.fy.reset();
    this.lastValid = null;
    this.pendingSpike = null;
    this.lastBlinkEndMs = -1e9;
  }

  public update(raw: Vec2, timestampMs: number, isBlink: boolean): Vec2 {
    const clamped: Vec2 = {
      x: Math.max(0.005, Math.min(0.995, raw.x)),
      y: Math.max(0.005, Math.min(0.995, raw.y)),
    };

    if (isBlink) {
      this.lastBlinkEndMs = timestampMs;
      this.pendingSpike = null;
      return this.lastValid ?? clamped;
    }

    // Hold last steady gaze briefly during post-blink eyelid rebound
    if (timestampMs - this.lastBlinkEndMs < this.blinkRecoveryMs && this.lastValid) {
      return this.lastValid;
    }

    // Single-frame spike guard: hold isolated 1-frame outlier; accept if confirmed on next frame
    if (this.lastValid) {
      const jump = Math.hypot(clamped.x - this.lastValid.x, clamped.y - this.lastValid.y);
      if (jump > this.spikeThreshold) {
        if (!this.pendingSpike) {
          this.pendingSpike = clamped;
          return this.lastValid;
        }
        const confirmDist = Math.hypot(
          clamped.x - this.pendingSpike.x,
          clamped.y - this.pendingSpike.y
        );
        if (confirmDist > this.spikeThreshold * 0.65) {
          // Second frame went elsewhere => first was a glitch, re-arm spike guard
          this.pendingSpike = clamped;
          return this.lastValid;
        }
        // Sustained jump confirmed => genuine fast saccade!
        this.pendingSpike = null;
      } else {
        this.pendingSpike = null;
      }
    }

    const tSec = timestampMs * 0.001;
    const out: Vec2 = {
      x: Math.max(0.005, Math.min(0.995, this.fx.filter(clamped.x, tSec))),
      y: Math.max(0.005, Math.min(0.995, this.fy.filter(clamped.y, tSec))),
    };
    this.lastValid = out;
    return out;
  }
}
