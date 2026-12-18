import { useEffect, useRef, useState } from 'react';
import {
  generateAdaptiveTargets,
  getHeldOutTestTargets,
  getInitialCalibrationTargets,
  predictGaze,
  type TargetCluster,
  type TrainedGazeModel,
  type UnifiedCalibrationSession,
} from '../gaze/calibration';
import type {
  CalibrationTarget,
  GazeFeatureSample,
  Vec2,
  VerificationReport,
} from '../types';

type CalPhase = 'intro' | 'collect' | 'verify' | 'review';

interface CalibrationOverlayProps {
  open: boolean;
  session: UnifiedCalibrationSession;
  latestSample: GazeFeatureSample | null;
  liveGazePreview: Vec2 | null;
  fovDeg: number;
  webcamReady: boolean;
  webcamError: string | null;
  onEnsureWebcam: () => Promise<void>;
  onModelUpdated: (model: TrainedGazeModel | null) => void;
  onClose: () => void;
}

const TARGET_FRAMES_REQUIRED = 26; // ~0.85s at 30fps per target after settle
const SETTLE_MS = 260;

export function CalibrationOverlay({
  open,
  session,
  latestSample,
  liveGazePreview,
  fovDeg,
  webcamReady,
  webcamError,
  onEnsureWebcam,
  onModelUpdated,
  onClose,
}: CalibrationOverlayProps) {
  const [phase, setPhase] = useState<CalPhase>('intro');
  const [passIndex, setPassIndex] = useState(1);
  const [targets, setTargets] = useState<CalibrationTarget[]>([]);
  const [targetIdx, setTargetIdx] = useState(0);
  const [collectedFrames, setCollectedFrames] = useState(0);
  const [currentReport, setCurrentReport] = useState<VerificationReport | null>(null);
  const [improvedBadge, setImprovedBadge] = useState<boolean>(true);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);

  const phaseRef = useRef<CalPhase>('intro');
  const targetStartMsRef = useRef(0);
  const currentSamplesRef = useRef<number[][]>([]);
  const passClustersRef = useRef<TargetCluster[]>([]);
  const candidateModelRef = useRef<TrainedGazeModel | null>(null);
  const lastSampleTsRef = useRef(-1);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (!open) return;
    setPhase('intro');
    setCurrentReport(session.getBestReport());
    setBusyMsg(null);
  }, [open, session]);

  const startPass = (nextPass: number, list: CalibrationTarget[], startMode: 'collect' | 'verify') => {
    setPassIndex(nextPass);
    setTargets(list);
    setTargetIdx(0);
    setCollectedFrames(0);
    currentSamplesRef.current = [];
    passClustersRef.current = [];
    targetStartMsRef.current = performance.now();
    setPhase(startMode);
  };

  const handleBeginFresh = async () => {
    setBusyMsg('Starting HD webcam & self-hosted MediaPipe FaceLandmarker…');
    try {
      await onEnsureWebcam();
      setBusyMsg(null);
      startPass(1, getInitialCalibrationTargets(), 'collect');
    } catch {
      setBusyMsg(null);
    }
  };

  const handleVerifyExisting = async () => {
    setBusyMsg('Starting HD webcam…');
    try {
      await onEnsureWebcam();
      setBusyMsg(null);
      const model = session.refit(1) ?? session.getActiveModel();
      if (!model) {
        startPass(1, getInitialCalibrationTargets(), 'collect');
        return;
      }
      candidateModelRef.current = model;
      onModelUpdated(model);
      startPass(Math.max(1, session.getPassHistory().length + 1), getHeldOutTestTargets(), 'verify');
    } catch {
      setBusyMsg(null);
    }
  };

  // Ingest live webcam frames during collect & verify phases
  useEffect(() => {
    if (!open) return;
    if (phase !== 'collect' && phase !== 'verify') return;
    if (!latestSample || !latestSample.faceDetected || latestSample.isBlink) return;
    if (latestSample.timestamp === lastSampleTsRef.current) return;
    lastSampleTsRef.current = latestSample.timestamp;

    const now = performance.now();
    if (now - targetStartMsRef.current < SETTLE_MS) return;

    currentSamplesRef.current.push([...latestSample.features]);
    const count = currentSamplesRef.current.length;
    setCollectedFrames(count);

    if (count >= TARGET_FRAMES_REQUIRED) {
      const activeTarget = targets[targetIdx];
      if (!activeTarget) return;

      passClustersRef.current.push({
        id: activeTarget.id,
        targetX: activeTarget.x,
        targetY: activeTarget.y,
        samples: currentSamplesRef.current,
      });
      currentSamplesRef.current = [];
      setCollectedFrames(0);

      if (targetIdx + 1 < targets.length) {
        setTargetIdx(targetIdx + 1);
        targetStartMsRef.current = performance.now();
        return;
      }

      // Finished all targets in this stage!
      if (phase === 'collect') {
        session.addTrainingClusters(passClustersRef.current);
        const fitted = session.refit(passIndex, passIndex >= 2);
        candidateModelRef.current = fitted;
        if (fitted) onModelUpdated(fitted);
        // Move immediately to independent 5-target held-out cyan verification!
        startPass(passIndex, getHeldOutTestTargets(), 'verify');
      } else {
        // Completed 5 held-out cyan verification targets -> measure error & keep strictly best model!
        const candidate = candidateModelRef.current ?? session.getActiveModel();
        if (candidate) {
          const res = session.verifyAndSelectBest(
            candidate,
            passClustersRef.current,
            window.innerWidth,
            window.innerHeight,
            fovDeg
          );
          setCurrentReport(res.report);
          setImprovedBadge(res.improved);
          onModelUpdated(res.bestModel);
        }
        setPhase('review');
      }
    }
  }, [open, phase, latestSample, targets, targetIdx, passIndex, session, fovDeg, onModelUpdated]);

  const handleNextAdaptivePass = () => {
    if (!currentReport) return;
    const nextPass = Math.min(3, passIndex + 1);
    const adaptive = generateAdaptiveTargets(currentReport, nextPass);
    startPass(nextPass, adaptive, 'collect');
  };

  if (!open) return null;

  const activeTarget = targets[targetIdx];
  const progress = Math.min(1, collectedFrames / TARGET_FRAMES_REQUIRED);
  const summary = session.getSummary();

  // Compute instantaneous live preview from active model during review
  let previewDot: Vec2 | null = liveGazePreview;
  if (!previewDot && latestSample?.faceDetected && session.getActiveModel()) {
    previewDot = predictGaze(session.getActiveModel()!, latestSample.features);
  }

  return (
    <div className="cal-overlay" role="region" aria-label="Closed-loop 3-pass eye-gaze calibration">
      <div className="cal-header">
        <span style={{ color: 'var(--amber)', fontWeight: 600 }}>3-PASS EYE CALIBRATION</span>
        <span>Pass {passIndex} / 3</span>
        <span>
          {phase === 'intro' && 'Ready'}
          {phase === 'collect' && `Collecting ${targetIdx + 1}/${targets.length}`}
          {phase === 'verify' && `Held-Out Cyan Verify ${targetIdx + 1}/${targets.length}`}
          {phase === 'review' && 'Verification Error Report'}
        </span>
        <span style={{ color: latestSample?.faceDetected ? '#4fd18b' : 'var(--text-muted)' }}>
          {latestSample?.faceDetected ? '● Face Locked' : '○ Searching Face'}
        </span>
        <button type="button" className="opt-btn is-compact" onClick={onClose}>
          Exit
        </button>
      </div>

      {/* Live Target Dot (Collect = Amber, Held-out Verify = Cyan) */}
      {(phase === 'collect' || phase === 'verify') && activeTarget && (
        <div
          className={`cal-target-btn ${phase === 'verify' ? 'is-test' : ''}`}
          style={{
            left: `${activeTarget.x * 100}%`,
            top: `${activeTarget.y * 100}%`,
          }}
          aria-live="polite"
        >
          <svg
            width="56"
            height="56"
            viewBox="0 0 56 56"
            style={{ position: 'absolute', inset: -2, transform: 'rotate(-90deg)' }}
          >
            <circle
              cx="28"
              cy="28"
              r="24"
              fill="none"
              stroke={phase === 'verify' ? '#38cbe8' : '#f0a83c'}
              strokeWidth="3.5"
              strokeDasharray={2 * Math.PI * 24}
              strokeDashoffset={2 * Math.PI * 24 * (1 - progress)}
            />
          </svg>
          <span className="cal-target-core" />
        </div>
      )}

      {/* Spatial Error Vector Plot on Review */}
      {phase === 'review' && currentReport && (
        <svg className="cal-svg-stage" viewBox="0 0 1000 1000" preserveAspectRatio="none">
          {currentReport.vectors.map((vec, i) => (
            <g key={i}>
              <line
                x1={vec.targetX * 1000}
                y1={vec.targetY * 1000}
                x2={vec.predX * 1000}
                y2={vec.predY * 1000}
                stroke="#f0a83c"
                strokeWidth="2.5"
                strokeDasharray="6 4"
              />
              <circle
                cx={vec.targetX * 1000}
                cy={vec.targetY * 1000}
                r="10"
                fill="rgba(56,203,232,0.22)"
                stroke="#38cbe8"
                strokeWidth="2.5"
              />
              <circle cx={vec.predX * 1000} cy={vec.predY * 1000} r="5.5" fill="#f0a83c" />
            </g>
          ))}
        </svg>
      )}

      {/* Live Cyan Gaze Preview Dot during Review */}
      {phase === 'review' && previewDot && (
        <div
          className="cal-live-dot"
          style={{ left: `${previewDot.x * 100}%`, top: `${previewDot.y * 100}%` }}
          title="Live predicted eye gaze"
        />
      )}

      {/* Intro or Review Card */}
      {phase === 'intro' && (
        <div className="cal-report-card">
          <h2 style={{ margin: 0, fontSize: '0.95rem' }}>
            Closed-Loop 3-Pass Binocular Eye Calibration
          </h2>
          <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            Pass 1 captures 9 targets with MAD outlier trimming &amp; LOTO-CV dual-axis Ridge
            regression, then verifies on 5 independent held-out cyan targets. Passes 2–3 adaptively
            refine the 6 highest-error zones with an auto-validated Gaussian RBF residual layer and
            strictly retain the best verified model.
          </p>
          {webcamError && <div className="error-banner">{webcamError}</div>}
          {busyMsg && (
            <div style={{ fontSize: '0.76rem', color: 'var(--cyan-cal)', fontFamily: 'var(--font-mono)' }}>
              {busyMsg}
            </div>
          )}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {summary.coCalZonesCovered >= 4 && (
              <button type="button" className="opt-btn is-cyan" onClick={handleVerifyExisting}>
                Verify Co-Cal Model ({summary.coCalZonesCovered}/24 Zones)
              </button>
            )}
            <button
              type="button"
              className="opt-btn is-primary"
              onClick={handleBeginFresh}
              disabled={Boolean(busyMsg)}
            >
              {webcamReady ? 'Start Pass 1 (9 Targets)' : 'Enable Camera & Start Pass 1'}
            </button>
          </div>
        </div>
      )}

      {phase === 'review' && currentReport && (
        <div className="cal-report-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: '0.88rem' }}>
              Pass {currentReport.passIndex} Verification ({currentReport.usedRbf ? 'Ridge + RBF' : 'LOTO-CV Ridge'})
            </strong>
            <span
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '0.68rem',
                color: improvedBadge ? '#4fd18b' : 'var(--amber)',
              }}
            >
              {improvedBadge ? '✓ BEST VERIFIED MODEL KEPT' : '↺ KEPT PRIOR BETTER MODEL'}
            </span>
          </div>

          <div className="cal-metrics-grid">
            <div className="cal-metric-box">
              <div className="telemetry-label">Mean Error</div>
              <div className="telemetry-value is-amber">±{currentReport.meanErrorPx.toFixed(0)} px</div>
            </div>
            <div className="cal-metric-box">
              <div className="telemetry-label">Angular Err</div>
              <div className="telemetry-value">{currentReport.meanErrorDeg.toFixed(2)}°</div>
            </div>
            <div className="cal-metric-box">
              <div className="telemetry-label">Median / Max</div>
              <div className="telemetry-value">
                {currentReport.medianErrorPx.toFixed(0)} / {currentReport.maxErrorPx.toFixed(0)} px
              </div>
            </div>
          </div>

          <p style={{ margin: 0, fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
            Cyan circles show held-out targets; dashed amber vectors show residual error; moving dot
            previews your live gaze lock.
          </p>

          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            {passIndex < 3 && (
              <button type="button" className="opt-btn is-cyan" onClick={handleNextAdaptivePass}>
                Adaptive Refine Pass {passIndex + 1} (6 Zones)
              </button>
            )}
            <button type="button" className="opt-btn is-primary" onClick={onClose}>
              Apply &amp; Return to 3D
            </button>
          </div>
        </div>
      )}

      {(phase === 'collect' || phase === 'verify') && (
        <div className="nav-hint-pill">
          Fixate steadily on the {phase === 'verify' ? 'cyan verification' : 'amber calibration'} target — keep your head comfortable and natural
        </div>
      )}
    </div>
  );
}
