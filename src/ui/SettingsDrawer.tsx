import { useEffect, useRef } from 'react';
import type { MemoryMode, SimulationConfig } from '../types';

interface RangeControlProps {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  displayValue: string;
  onChange: (value: number) => void;
}

function RangeControl({
  id,
  label,
  min,
  max,
  step,
  value,
  displayValue,
  onChange,
}: RangeControlProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Sync CSS custom properties for cross-browser filled track (modern-web-guidance: slider)
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.setProperty('--attr-min', String(min));
    el.style.setProperty('--attr-max', String(max));
    el.style.setProperty('--control-value', String(value));
  }, [min, max, value]);

  return (
    <div className="control-row">
      <div className="control-label-line">
        <label htmlFor={id}>{label}</label>
        <span className="control-val">{displayValue}</span>
      </div>
      <input
        ref={inputRef}
        id={id}
        type="range"
        className="opt-range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={displayValue}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

interface SettingsDrawerProps {
  open: boolean;
  config: SimulationConfig;
  onPatchConfig: (patch: Partial<SimulationConfig>) => void;
  onClose: () => void;
}

export function SettingsDrawer({ open, config, onPatchConfig, onClose }: SettingsDrawerProps) {
  const switchAttr = { switch: '' } as Record<string, string>;

  return (
    <aside
      id="optical-settings-drawer"
      className={`settings-drawer ${open ? '' : 'is-collapsed'}`}
      aria-label="Optical and retinal calibration parameters"
      aria-hidden={!open}
    >
      <div className="drawer-header">
        <h2 className="drawer-title">Optical Instrumentation</h2>
        <button
          type="button"
          className="opt-btn is-compact"
          onClick={onClose}
          aria-label="Close optical parameters panel"
        >
          ✕
        </button>
      </div>

      <div className="drawer-scroll">
        <section className="drawer-section" aria-label="Binocular stereo and lens optics">
          <div className="section-heading">Binocular Stereo & Lens</div>

          <RangeControl
            id="slider-ipd"
            label="Interpupillary Distance (IPD)"
            min={55}
            max={75}
            step={0.5}
            value={config.ipdMm}
            displayValue={`${config.ipdMm.toFixed(1)} mm`}
            onChange={(ipdMm) => onPatchConfig({ ipdMm })}
          />

          <RangeControl
            id="slider-fov"
            label="Vertical Field of View"
            min={35}
            max={90}
            step={1}
            value={config.fovDeg}
            displayValue={`${config.fovDeg.toFixed(0)}°`}
            onChange={(fovDeg) => onPatchConfig({ fovDeg })}
          />

          <RangeControl
            id="slider-pupil"
            label="Pupil Aperture (DoF)"
            min={2.0}
            max={8.0}
            step={0.2}
            value={config.pupilMm}
            displayValue={`${config.pupilMm.toFixed(1)} mm`}
            onChange={(pupilMm) => onPatchConfig({ pupilMm })}
          />

          <RangeControl
            id="slider-dof-gain"
            label="Accommodation Blur Gain"
            min={0}
            max={2.5}
            step={0.05}
            value={config.dofStrength}
            displayValue={`${config.dofStrength.toFixed(2)}×`}
            onChange={(dofStrength) => onPatchConfig({ dofStrength })}
          />

          <RangeControl
            id="slider-acc-ms"
            label="Accommodation Speed (τ)"
            min={180}
            max={250}
            step={5}
            value={config.accommodationMs}
            displayValue={`${config.accommodationMs.toFixed(0)} ms`}
            onChange={(accommodationMs) => onPatchConfig({ accommodationMs })}
          />
        </section>

        <section className="drawer-section" aria-label="Retinal physiology and cone pathways">
          <div className="section-heading">Retinal & V1 Physiology</div>

          <RangeControl
            id="slider-e2"
            label="Cortical Magnification E₂"
            min={1.2}
            max={4.5}
            step={0.1}
            value={config.e2Deg}
            displayValue={`${config.e2Deg.toFixed(1)}°`}
            onChange={(e2Deg) => onPatchConfig({ e2Deg })}
          />

          <RangeControl
            id="slider-chroma"
            label="HPE LMS Opponent Falloff"
            min={0}
            max={1}
            step={0.05}
            value={config.chromaticFalloff}
            displayValue={`${Math.round(config.chromaticFalloff * 100)}%`}
            onChange={(chromaticFalloff) => onPatchConfig({ chromaticFalloff })}
          />

          <RangeControl
            id="slider-purkinje"
            label="Purkinje Rod Shift (~498 nm)"
            min={0}
            max={1}
            step={0.05}
            value={config.purkinjeStrength}
            displayValue={`${Math.round(config.purkinjeStrength * 100)}%`}
            onChange={(purkinjeStrength) => onPatchConfig({ purkinjeStrength })}
          />

          <RangeControl
            id="slider-crowding"
            label="Bouma World-Locked Crowding"
            min={0}
            max={1}
            step={0.05}
            value={config.crowdingStrength}
            displayValue={`${Math.round(config.crowdingStrength * 100)}%`}
            onChange={(crowdingStrength) => onPatchConfig({ crowdingStrength })}
          />
        </section>

        <section className="drawer-section" aria-label="Perceptual 3D scene memory">
          <div className="section-heading">Perceptual 3D Memory</div>

          <label className="switch-row">
            <span>Scene Memory Active (M)</span>
            <input
              type="checkbox"
              {...switchAttr}
              checked={config.memoryEnabled}
              onChange={(e) => onPatchConfig({ memoryEnabled: e.target.checked })}
            />
          </label>

          <div className="segmented-pair" role="group" aria-label="Scene memory reprojection mode">
            {(['world-anchored', 'pov-locked'] as MemoryMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                className="opt-btn is-compact"
                aria-pressed={config.memoryMode === mode}
                onClick={() => onPatchConfig({ memoryMode: mode })}
              >
                {mode === 'world-anchored' ? '3D World-Anchored' : 'POV-Locked Strict'}
              </button>
            ))}
          </div>

          <RangeControl
            id="slider-mem-persist"
            label="Memory Consolidation Persistence"
            min={0.5}
            max={2.0}
            step={0.1}
            value={config.memoryPersistence}
            displayValue={`${config.memoryPersistence.toFixed(1)}×`}
            onChange={(memoryPersistence) => onPatchConfig({ memoryPersistence })}
          />
        </section>

        <section className="drawer-section" aria-label="HUD display switches">
          <div className="section-heading">Display & Reticle</div>

          <label className="switch-row">
            <span>Optical Foveal Reticle</span>
            <input
              type="checkbox"
              {...switchAttr}
              checked={config.showReticle}
              onChange={(e) => onPatchConfig({ showReticle: e.target.checked })}
            />
          </label>
        </section>
      </div>
    </aside>
  );
}
