import { useEffect, useRef, useState } from 'react';
import { attachDialogPlatformBehavior, closeDialogWithTransition } from './platform';

interface AssetModalProps {
  open: boolean;
  onClose: () => void;
  onLoadFile: (file: File) => Promise<void>;
  onLoadUrl: (url: string) => Promise<void>;
}

export function AssetModal({ open, onClose, onLoadFile, onLoadUrl }: AssetModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    return attachDialogPlatformBehavior(dlg, onClose);
  }, [onClose]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setError(null);
      dlg.showModal();
    } else if (!open && dlg.open) {
      void closeDialogWithTransition(dlg);
    }
  }, [open]);

  const handleCloseClick = () => {
    const dlg = dialogRef.current;
    if (dlg) void closeDialogWithTransition(dlg);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      await onLoadFile(file);
      handleCloseClick();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load asset file');
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      await onLoadUrl(trimmed);
      handleCloseClick();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch asset through proxy');
    } finally {
      setLoading(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      id="custom-asset-dialog"
      className="opt-dialog"
      aria-labelledby="asset-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="dialog-head">
        <h1 id="asset-dialog-title">Load 3D Scene or 360° Panorama</h1>
        <button
          type="button"
          className="opt-btn is-compact"
          onClick={handleCloseClick}
          aria-label="Close dialog"
        >
          ✕
        </button>
      </div>

      <div className="dialog-body">
        <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          Import a local <code style={{ fontFamily: 'var(--font-mono)' }}>.glb</code> /{' '}
          <code style={{ fontFamily: 'var(--font-mono)' }}>.gltf</code> 3D scene or a 360°
          equirectangular panorama (<code style={{ fontFamily: 'var(--font-mono)' }}>.jpg</code>,{' '}
          <code style={{ fontFamily: 'var(--font-mono)' }}>.png</code>,{' '}
          <code style={{ fontFamily: 'var(--font-mono)' }}>.webp</code>). You can also drag and drop
          directly onto the 3D viewport.
        </p>

        {error && <div className="error-banner">{error}</div>}

        <div className="control-row">
          <span className="section-heading">Local File Upload</span>
          <input
            ref={fileInputRef}
            type="file"
            accept=".glb,.gltf,.jpg,.jpeg,.png,.webp,.avif"
            style={{ display: 'none' }}
            onChange={handleFileChange}
          />
          <button
            type="button"
            className="opt-btn"
            style={{ justifyContent: 'flex-start', padding: '10px 12px' }}
            disabled={loading}
            onClick={() => fileInputRef.current?.click()}
          >
            {loading ? 'Loading scene…' : 'Choose .glb / .gltf / 360° Panorama from disk…'}
          </button>
        </div>

        <form onSubmit={handleUrlSubmit} className="control-row" style={{ gap: '8px' }}>
          <label htmlFor="asset-url-input" className="section-heading">
            Remote HTTPS URL (via SSRF-Protected /api/asset-proxy)
          </label>
          <input
            id="asset-url-input"
            type="url"
            className="opt-input"
            placeholder="https://example.com/scene.glb or panorama.jpg"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            autoFocus
            required
          />
          <div className="dialog-actions">
            <button type="button" className="opt-btn" onClick={handleCloseClick}>
              Cancel
            </button>
            <button type="submit" className="opt-btn is-primary" disabled={loading}>
              {loading ? 'Fetching…' : 'Load URL'}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
