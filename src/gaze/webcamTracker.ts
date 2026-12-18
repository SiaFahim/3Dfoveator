import { FilesetResolver, FaceLandmarker } from '@mediapipe/tasks-vision';
import type { GazeFeatureSample, Vec2 } from '../types';
import { extractGazeFeatures } from './faceFeatures';
import { GazeStabilizer } from './oneEuro';

export type WebcamStatus = 'idle' | 'starting' | 'ready' | 'error';

export interface WebcamFrameEvent {
  sample: GazeFeatureSample | null;
  timestampMs: number;
}

/**
 * MacBook Pro HD (1280x720) webcam eye-gaze tracker powered by strictly self-hosted
 * MediaPipe FaceLandmarker WASM + face_landmarker.task (zero third-party CDN calls).
 */
export class WebcamEyeTracker {
  private landmarker: FaceLandmarker | null = null;
  private video: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private status: WebcamStatus = 'idle';
  private errorMessage: string | null = null;
  private rafId: number | null = null;
  private lastVideoTime = -1;
  private onFrame?: (ev: WebcamFrameEvent) => void;
  private onStatus?: (status: WebcamStatus, error?: string) => void;
  public readonly stabilizer = new GazeStabilizer();

  constructor(options?: {
    onFrame?: (ev: WebcamFrameEvent) => void;
    onStatus?: (status: WebcamStatus, error?: string) => void;
  }) {
    this.onFrame = options?.onFrame;
    this.onStatus = options?.onStatus;
  }

  public getStatus(): { status: WebcamStatus; error: string | null } {
    return { status: this.status, error: this.errorMessage };
  }

  public getVideoElement(): HTMLVideoElement | null {
    return this.video;
  }

  private setStatus(status: WebcamStatus, error?: string): void {
    this.status = status;
    this.errorMessage = error ?? null;
    this.onStatus?.(status, error);
  }

  public async start(): Promise<void> {
    if (this.status === 'ready' || this.status === 'starting') return;
    this.setStatus('starting');

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Webcam API unavailable. Ensure HTTPS or localhost context.');
      }

      // 1. Initialize self-hosted MediaPipe FaceLandmarker (GPU delegate with CPU fallback)
      if (!this.landmarker) {
        const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
        try {
          this.landmarker = await FaceLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: '/mediapipe/face_landmarker.task',
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true,
            minFaceDetectionConfidence: 0.45,
            minFacePresenceConfidence: 0.45,
            minTrackingConfidence: 0.45,
          });
        } catch {
          this.landmarker = await FaceLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: '/mediapipe/face_landmarker.task',
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true,
          });
        }
      }

      // 2. Request 1280x720 HD ideal capture optimized for MacBook Pro FaceTime / Center Stage camera
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280, min: 640 },
          height: { ideal: 720, min: 480 },
          frameRate: { ideal: 30, max: 60 },
          facingMode: 'user',
        },
        audio: false,
      });
      this.stream = stream;

      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      await video.play();
      this.video = video;
      this.lastVideoTime = -1;
      this.stabilizer.reset();

      this.setStatus('ready');
      this.scheduleLoop();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to initialize webcam eye tracking';
      this.stopStreamOnly();
      this.setStatus('error', msg);
      throw err;
    }
  }

  public stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.stopStreamOnly();
    this.setStatus('idle');
  }

  private stopStreamOnly(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video = null;
    }
  }

  public stabilizePrediction(raw: Vec2, timestampMs: number, isBlink: boolean): Vec2 {
    return this.stabilizer.update(raw, timestampMs, isBlink);
  }

  private scheduleLoop(): void {
    if (this.status !== 'ready') return;
    this.rafId = requestAnimationFrame(this.tick);
  }

  private tick = (nowMs: number): void => {
    this.rafId = null;
    if (this.status !== 'ready' || !this.video || !this.landmarker) return;

    if (
      this.video.readyState >= 2 &&
      this.video.videoWidth > 0 &&
      this.video.currentTime !== this.lastVideoTime
    ) {
      this.lastVideoTime = this.video.currentTime;
      const result = this.landmarker.detectForVideo(this.video, nowMs);
      const sample = extractGazeFeatures(result, nowMs);
      this.onFrame?.({ sample, timestampMs: nowMs });
    }

    this.scheduleLoop();
  };

  public dispose(): void {
    this.stop();
    this.landmarker?.close();
    this.landmarker = null;
  }
}
