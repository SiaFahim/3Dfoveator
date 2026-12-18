import { useEffect, useRef } from 'react';
import { attachDialogPlatformBehavior, closeDialogWithTransition } from './platform';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    return attachDialogPlatformBehavior(dlg, onClose);
  }, [onClose]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
    } else if (!open && dlg.open) {
      void closeDialogWithTransition(dlg);
    }
  }, [open]);

  const handleCloseClick = () => {
    const dlg = dialogRef.current;
    if (dlg) void closeDialogWithTransition(dlg);
  };

  return (
    <dialog
      ref={dialogRef}
      id="shortcuts-dialog"
      className="opt-dialog"
      aria-labelledby="shortcuts-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="dialog-head">
        <h1 id="shortcuts-dialog-title">3Dfoveator Controls & Optical Reference</h1>
        <button
          type="button"
          className="opt-btn is-compact"
          onClick={handleCloseClick}
          aria-label="Close shortcuts guide"
          autoFocus
        >
          ✕
        </button>
      </div>

      <div className="dialog-body">
        <table className="shortcuts-table">
          <tbody>
            <tr>
              <td>W A S D / Arrows</td>
              <td>Walk and strafe through the 3D environment</td>
            </tr>
            <tr>
              <td>Shift / Q / E</td>
              <td>Sprint (`Shift`), crouch down (`Q`), elevate up (`E`)</td>
            </tr>
            <tr>
              <td>Drag / FPS Look</td>
              <td>Turn head POV without losing decoupled eye-gaze control</td>
            </tr>
            <tr>
              <td>Pointer / Webcam</td>
              <td>Move foveal fixation independently across the 3D scene</td>
            </tr>
            <tr>
              <td>Hold Space</td>
              <td>Temporarily bypass foveation & DoF (Raw Unprocessed 3D)</td>
            </tr>
            <tr>
              <td>C / V</td>
              <td>Toggle Concave Dome (`C`) or Retinal / V1 Map (`V`) curvature</td>
            </tr>
            <tr>
              <td>M / R</td>
              <td>Toggle 3D Perceptual Scene Memory (`M`) or clear memory (`R`)</td>
            </tr>
            <tr>
              <td>T</td>
              <td>Toggle Free-Flow Pointer + Gaze Co-Calibration over live 3D</td>
            </tr>
            <tr>
              <td>1 – 6</td>
              <td>Switch Redwood, Zen Garden, Harbor, Courtyard, Glasshouse, or Optical Lab</td>
            </tr>
          </tbody>
        </table>

        <div className="dialog-actions">
          <button type="button" className="opt-btn is-primary" onClick={handleCloseClick}>
            Done
          </button>
        </div>
      </div>
    </dialog>
  );
}
