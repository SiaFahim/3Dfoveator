import * as THREE from 'three';

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for procedural texture');
  }
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  srgb = true,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 16;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Rain-slicked basalt paving stones: returns albedo, roughness (wet puddles), and bump textures.
 */
export function createWetBasaltTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const [cCol, gCol] = createCanvas(size, size);
  const [cRgh, gRgh] = createCanvas(size, size);
  const [cBmp, gBmp] = createCanvas(size, size);

  gCol.fillStyle = '#0d1117';
  gCol.fillRect(0, 0, size, size);
  gRgh.fillStyle = '#383838';
  gRgh.fillRect(0, 0, size, size);
  gBmp.fillStyle = '#141414';
  gBmp.fillRect(0, 0, size, size);

  const rows = 8;
  const cols = 4;
  const cellW = size / cols;
  const cellH = size / rows;

  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cellW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * cellW + offset;
      const y = r * cellH;
      const shade = 20 + Math.floor(rand() * 20);
      const blueTint = shade + 6 + Math.floor(rand() * 8);
      gCol.fillStyle = `rgb(${shade}, ${shade + 2}, ${blueTint})`;
      gCol.fillRect(x + 3, y + 3, cellW - 6, cellH - 6);

      // Subtle stone grain
      for (let k = 0; k < 22; k++) {
        const gx = x + 4 + rand() * (cellW - 8);
        const gy = y + 4 + rand() * (cellH - 8);
        const gs = 10 + Math.floor(rand() * 25);
        gCol.fillStyle = `rgba(${gs},${gs + 2},${gs + 6},0.28)`;
        gCol.fillRect(gx, gy, 4 + rand() * 8, 2 + rand() * 4);
      }

      // Roughness: mix damp stone & glossy wet patches
      const rgh = 36 + Math.floor(rand() * 72);
      gRgh.fillStyle = `rgb(${rgh},${rgh},${rgh})`;
      gRgh.fillRect(x + 3, y + 3, cellW - 6, cellH - 6);

      const bmp = 175 + Math.floor(rand() * 55);
      gBmp.fillStyle = `rgb(${bmp},${bmp},${bmp})`;
      gBmp.fillRect(x + 4, y + 4, cellW - 8, cellH - 8);
    }
  }

  // Glossy rain puddles (very low roughness)
  for (let p = 0; p < 5; p++) {
    const px = rand() * size;
    const py = rand() * size;
    const rad = 55 + rand() * 85;
    const grad = gRgh.createRadialGradient(px, py, rad * 0.15, px, py, rad);
    grad.addColorStop(0, 'rgba(6, 6, 6, 0.96)');
    grad.addColorStop(0.65, 'rgba(18, 18, 18, 0.78)');
    grad.addColorStop(1, 'rgba(80, 80, 80, 0)');
    gRgh.fillStyle = grad;
    gRgh.beginPath();
    gRgh.arc(px, py, rad, 0, Math.PI * 2);
    gRgh.fill();
  }

  return {
    map: finalizeTexture(cCol, true, 7, 16),
    roughnessMap: finalizeTexture(cRgh, false, 7, 16),
    bumpMap: finalizeTexture(cBmp, false, 7, 16),
  };
}

/**
 * High-DPI architectural wayfinding / neon marquee sign texture.
 */
export function createArchitecturalSignTexture(options: {
  width?: number;
  height?: number;
  bg: string;
  border: string;
  accent: string;
  secondaryAccent?: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  lines: string[];
  distanceTag: string;
}): THREE.CanvasTexture {
  const w = options.width ?? 1024;
  const h = options.height ?? 512;
  const [canvas, ctx] = createCanvas(w, h);

  // Dark anodized surface with subtle vertical gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, options.bg);
  grad.addColorStop(1, '#07090d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle calibration gridlines
  ctx.strokeStyle = 'rgba(255,255,255,0.045)';
  ctx.lineWidth = 1;
  for (let x = 32; x < w; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 32; y < h; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Outer calibrated frame
  ctx.strokeStyle = options.border;
  ctx.lineWidth = 5;
  ctx.strokeRect(14, 14, w - 28, h - 28);

  // Top accent bar
  ctx.fillStyle = options.accent;
  ctx.fillRect(28, 28, w - 56, 6);

  // Distance badge top-right
  ctx.fillStyle = options.accent;
  ctx.font = '600 28px "IBM Plex Mono", ui-monospace, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(options.distanceTag, w - 42, 78);

  // Eyebrow
  ctx.fillStyle = options.secondaryAccent ?? '#98b6d4';
  ctx.font = '500 24px "IBM Plex Mono", ui-monospace, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(options.eyebrow, 42, 78);

  // Main headline
  ctx.fillStyle = '#f4f7fb';
  ctx.font = '700 64px "Inter", -apple-system, sans-serif';
  ctx.fillText(options.title, 42, 162);

  // Subtitle
  ctx.fillStyle = options.accent;
  ctx.font = '500 32px "Inter", -apple-system, sans-serif';
  ctx.fillText(options.subtitle, 42, 214);

  // Divider
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(42, 240);
  ctx.lineTo(w - 42, 240);
  ctx.stroke();

  // Crisp multi-scale readable copy lines (designed to test foveal acuity!)
  const sizes = [26, 22, 18, 15, 13];
  let y = 282;
  options.lines.forEach((line, idx) => {
    const px = sizes[Math.min(idx, sizes.length - 1)];
    ctx.fillStyle = idx % 2 === 0 ? '#dbe3ec' : '#a9b6c7';
    ctx.font = `500 ${px}px "IBM Plex Mono", ui-monospace, monospace`;
    ctx.fillText(line, 42, y);
    y += px + 18;
  });

  // Bottom chromatic bar (Red-Green vs Blue-Yellow reference chips)
  const barY = h - 46;
  const chips = ['#e23b3b', '#27b863', '#2d74ff', '#f0c430', options.accent];
  chips.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(42 + i * 56, barY, 44, 14);
  });

  // Corner registration ticks
  ctx.strokeStyle = options.accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w - 130, barY + 7);
  ctx.lineTo(w - 42, barY + 7);
  ctx.stroke();

  return finalizeTexture(canvas, true);
}

/**
 * Precision 1.0m Vernier Acuity Grid, Landolt-C optotypes, and Siemens Star resolution chart.
 */
export function createVernierOpticalChart(distanceLabel = '1.00 m'): THREE.CanvasTexture {
  const w = 1024;
  const h = 1024;
  const [canvas, ctx] = createCanvas(w, h);

  ctx.fillStyle = '#0e1116';
  ctx.fillRect(0, 0, w, h);

  // Fine millimeter background ruling
  ctx.strokeStyle = 'rgba(220, 232, 246, 0.08)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= w; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(w, i);
    ctx.stroke();
  }

  ctx.strokeStyle = '#f0a83c';
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 16, w - 32, h - 32);

  // Header
  ctx.fillStyle = '#f0a83c';
  ctx.font = '600 32px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`STATION A // VERNIER & RESOLUTION`, 44, 68);
  ctx.textAlign = 'right';
  ctx.fillText(distanceLabel, w - 44, 68);

  // Top-left: Siemens Star (36 spokes)
  const cx = 270;
  const cy = 320;
  const rad = 185;
  ctx.save();
  ctx.translate(cx, cy);
  const spokes = 36;
  for (let i = 0; i < spokes; i++) {
    const a0 = (i * 2 * Math.PI) / spokes;
    const a1 = ((i + 0.5) * 2 * Math.PI) / spokes;
    ctx.fillStyle = '#eef3f9';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, rad, a0, a1);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#f0a83c';
  ctx.beginPath();
  ctx.arc(0, 0, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Top-right: High-frequency spatial bar resolution groups (1951 USAF inspired)
  ctx.fillStyle = '#eef3f9';
  let bx = 528;
  let by = 148;
  const widths = [12, 9, 6.5, 4.5, 3.2, 2.2, 1.5];
  widths.forEach((bw, idx) => {
    const barH = 84;
    for (let k = 0; k < 5; k++) {
      ctx.fillRect(bx + k * bw * 2, by, bw, barH);
    }
    ctx.fillStyle = '#9aa8b8';
    ctx.font = '500 15px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`LP/${idx + 1} (${bw}px)`, bx, by + barH + 22);
    ctx.fillStyle = '#eef3f9';
    bx += Math.max(114, bw * 10 + 30);
    if (bx > 865) {
      bx = 528;
      by += 136;
    }
  });

  // Bottom-left: Vernier offset bars (testing hyperacuity)
  ctx.fillStyle = '#f0a83c';
  ctx.font = '500 20px "IBM Plex Mono", monospace';
  ctx.fillText('VERNIER OFFSET SCALE (ARCSEC)', 44, 576);
  const offsets = [-12, -6, -3, -1.5, 0, 1.5, 3, 6, 12];
  offsets.forEach((off, i) => {
    const vx = 70 + i * 50;
    ctx.fillStyle = '#eef3f9';
    ctx.fillRect(vx, 600, 4, 86);
    ctx.fillStyle = off === 0 ? '#f0a83c' : '#eef3f9';
    ctx.fillRect(vx + off * 0.85, 694, 4, 86);
    ctx.fillStyle = '#92a1b4';
    ctx.font = '400 14px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${off}`, vx + 2, 804);
  });

  // Bottom-right: Landolt-C rings at descending sizes
  ctx.fillStyle = '#f0a83c';
  ctx.font = '500 20px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('LANDOLT C OPTOTYPES', 560, 576);
  const cSizes = [44, 34, 26, 19, 14, 10, 7];
  const gapAngles = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5, 0, Math.PI, Math.PI * 0.5];
  let lx = 605;
  let ly = 650;
  cSizes.forEach((r, idx) => {
    const lw = Math.max(2.5, r * 0.36);
    const gap = gapAngles[idx % gapAngles.length];
    ctx.strokeStyle = '#eef3f9';
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(lx, ly, r, gap + 0.24, gap + Math.PI * 2 - 0.24);
    ctx.stroke();
    lx += r * 2.5 + 24;
    if (lx > 940) {
      lx = 605;
      ly += 105;
    }
  });

  // Bottom fine micro-typography verification line
  ctx.fillStyle = '#cfd9e6';
  ctx.font = '500 22px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('FOVEAL ACUITY CHECK: 0123456789 ABCDEFGHIJKLMNOPQRSTUVWXYZ', 44, 880);
  ctx.font = '400 16px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#9aa8b8';
  ctx.fillText('1.00m CONVERGENCE PLANE • ZERO RETINAL DISPARITY AT FIXATION • VERGENCE ~3.61° @ 63mm IPD', 44, 922);
  ctx.font = '400 12px "IBM Plex Mono", monospace';
  ctx.fillText('MICRO-VERIFY 12PX: CORTICAL MAGNIFICATION M(E) = M0 / (1 + E / 2.3°) • LINEAR RGBA16F PYRAMID', 44, 956);

  return finalizeTexture(canvas, true);
}

/**
 * 3.0m Chromatic Opponent Cone Calibration Chart (isoluminant Red-Green vs Blue-Yellow).
 */
export function createChromaticOpponentChart(distanceLabel = '3.00 m'): THREE.CanvasTexture {
  const w = 1024;
  const h = 768;
  const [canvas, ctx] = createCanvas(w, h);

  ctx.fillStyle = '#12151b';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#f0a83c';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 14, w - 28, h - 28);

  ctx.fillStyle = '#f0a83c';
  ctx.font = '600 30px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('STATION B // HPE LMS OPPONENT CONE CHANNELS', 40, 64);
  ctx.textAlign = 'right';
  ctx.fillText(distanceLabel, w - 40, 64);

  // Left block: Red-Green (L - M) isoluminant sinusoidal grating
  ctx.fillStyle = '#dce5f0';
  ctx.font = '500 22px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('L − M (RED–GREEN) • STEEP PERIPHERAL DROP', 40, 118);
  for (let x = 0; x < 450; x++) {
    const s = Math.sin((x / 450) * Math.PI * 16) * 0.5 + 0.5;
    const r = Math.round(40 + s * 195);
    const g = Math.round(185 - s * 135);
    const b = 62;
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(40 + x, 134, 2, 220);
  }

  // Right block: Blue-Yellow (S - (L+M)/2) grating
  ctx.fillStyle = '#dce5f0';
  ctx.fillText('S − (L+M)/2 (BLUE–YELLOW) • EXTENDED PERSISTENCE', 524, 118);
  for (let x = 0; x < 460; x++) {
    const s = Math.sin((x / 460) * Math.PI * 16) * 0.5 + 0.5;
    const r = Math.round(42 + s * 204);
    const g = Math.round(74 + s * 144);
    const b = Math.round(238 - s * 208);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(524 + x, 134, 2, 220);
  }

  // Lower block: 18-patch Macbeth-inspired chromatic swatch board
  ctx.fillStyle = '#9aa8b8';
  ctx.font = '500 20px "IBM Plex Mono", monospace';
  ctx.fillText('CHROMATIC CONSTANCY & SCOTOPIC PURKINJE REFERENCE (~498 nm ROD PEAK)', 40, 410);
  const swatches = [
    '#c9302c', '#e66c2c', '#e5b822', '#39a853', '#1fa69a', '#2468d8',
    '#7c3ec9', '#cf488b', '#e84848', '#22b573', '#2ea8e6', '#f2d03b',
    '#f4f6f8', '#bfc6cf', '#8c949f', '#5a616b', '#31363d', '#14171c',
  ];
  const swW = 144;
  const swH = 84;
  swatches.forEach((hex, i) => {
    const col = i % 6;
    const row = Math.floor(i / 6);
    const sx = 40 + col * (swW + 16);
    const sy = 434 + row * (swH + 16);
    ctx.fillStyle = hex;
    ctx.fillRect(sx, sy, swW, swH);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 2;
    ctx.strokeRect(sx, sy, swW, swH);
  });

  return finalizeTexture(canvas, true);
}

/**
 * 8.0m Snellen / ETDRS LogMAR Visual Acuity Chart.
 */
export function createSnellenChartTexture(distanceLabel = '8.00 m'): THREE.CanvasTexture {
  const w = 1024;
  const h = 1280;
  const [canvas, ctx] = createCanvas(w, h);

  ctx.fillStyle = '#f2f4f7';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#141820';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  ctx.fillStyle = '#0e1116';
  ctx.fillRect(18, 18, w - 36, 92);
  ctx.fillStyle = '#f0a83c';
  ctx.font = '600 34px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText('STATION C // ETDRS ACUITY', 48, 76);
  ctx.textAlign = 'right';
  ctx.fillText(distanceLabel, w - 48, 76);

  const rows: Array<{ letters: string; size: number; label: string }> = [
    { letters: 'E', size: 170, label: '20/200' },
    { letters: 'F P', size: 132, label: '20/100' },
    { letters: 'T O Z', size: 102, label: '20/70' },
    { letters: 'L P E D', size: 80, label: '20/50' },
    { letters: 'P E C F D', size: 64, label: '20/40' },
    { letters: 'E D F C Z P', size: 50, label: '20/30' },
    { letters: 'F E L O P Z D', size: 38, label: '20/25' },
    { letters: 'D E F P O T E C', size: 30, label: '20/20' },
    { letters: 'L E F O D P C T H', size: 23, label: '20/15' },
  ];

  let y = 264;
  rows.forEach((row, idx) => {
    ctx.fillStyle = '#0d1015';
    ctx.font = `700 ${row.size}px "IBM Plex Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(row.letters, w * 0.5, y);

    ctx.fillStyle = '#5a6472';
    ctx.font = '600 22px "IBM Plex Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(row.label, w - 44, y - row.size * 0.25);

    if (idx === 5) {
      ctx.fillStyle = '#22a455';
      ctx.fillRect(60, y + 14, w - 120, 6);
    } else if (idx === 7) {
      ctx.fillStyle = '#d63333';
      ctx.fillRect(60, y + 12, w - 120, 5);
    }

    y += row.size * 1.18 + 26;
  });

  return finalizeTexture(canvas, true);
}

/**
 * 20.0m Far-Field Stereo Disparity & Alignment Reference Wall.
 */
export function createFarFieldCalibrationWall(distanceLabel = '20.0 m'): THREE.CanvasTexture {
  const w = 1536;
  const h = 768;
  const [canvas, ctx] = createCanvas(w, h);

  ctx.fillStyle = '#0c0f14';
  ctx.fillRect(0, 0, w, h);

  // Precision crosshair grid
  ctx.strokeStyle = 'rgba(240, 168, 60, 0.22)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Concentric alignment target center
  const cx = w / 2;
  const cy = h / 2 + 20;
  [260, 195, 130, 65].forEach((r, i) => {
    ctx.strokeStyle = i % 2 === 0 ? '#eef3f9' : '#f0a83c';
    ctx.lineWidth = i === 0 ? 8 : 5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  });

  // High-contrast alignment chevrons left & right
  ctx.strokeStyle = '#eef3f9';
  ctx.lineWidth = 10;
  for (const side of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      const bx = cx + side * (360 + k * 70);
      ctx.beginPath();
      ctx.moveTo(bx, cy - 120);
      ctx.lineTo(bx + side * 40, cy);
      ctx.lineTo(bx, cy + 120);
      ctx.stroke();
    }
  }

  ctx.fillStyle = '#f0a83c';
  ctx.font = '700 68px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`FAR-FIELD REFERENCE • ${distanceLabel}`, cx, 92);

  ctx.fillStyle = '#b6c4d6';
  ctx.font = '500 32px "IBM Plex Mono", monospace';
  ctx.fillText('VERGENCE ~0.18° @ 63mm IPD • INFINITY ACCOMMODATION BASELINE', cx, h - 42);

  return finalizeTexture(canvas, true);
}

/**
 * Calibrated optical floor texture with metric 1-meter markings.
 */
export function createMetricFloorTexture(): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = createCanvas(size, size);

  ctx.fillStyle = '#11151b';
  ctx.fillRect(0, 0, size, size);

  // 10cm subgrid
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= size; i += size / 10) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // 1m major border
  ctx.strokeStyle = 'rgba(240, 168, 60, 0.34)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  // Center tick cross
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(size / 2 - 18, size / 2);
  ctx.lineTo(size / 2 + 18, size / 2);
  ctx.moveTo(size / 2, size / 2 - 18);
  ctx.lineTo(size / 2, size / 2 + 18);
  ctx.stroke();

  return finalizeTexture(canvas, true, 16, 30);
}

/**
 * Brass botanical plaque texture for the Glasshouse Conservatory.
 */
export function createBotanicalPlaqueTexture(
  latinName: string,
  commonName: string,
  channelNote: string,
  distanceTag: string
): THREE.CanvasTexture {
  const w = 640;
  const h = 320;
  const [canvas, ctx] = createCanvas(w, h);

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#2a2216');
  grad.addColorStop(1, '#14110b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#d4a653';
  ctx.lineWidth = 6;
  ctx.strokeRect(12, 12, w - 24, h - 24);

  ctx.fillStyle = '#e5be74';
  ctx.font = 'italic 600 42px Georgia, serif';
  ctx.textAlign = 'left';
  ctx.fillText(latinName, 36, 84);

  ctx.fillStyle = '#f2ede2';
  ctx.font = '600 28px "Inter", sans-serif';
  ctx.fillText(commonName, 36, 136);

  ctx.fillStyle = '#b9ab8d';
  ctx.font = '500 22px "IBM Plex Mono", monospace';
  ctx.fillText(channelNote, 36, 198);

  ctx.fillStyle = '#f0a83c';
  ctx.font = '600 24px "IBM Plex Mono", monospace';
  ctx.fillText(`SPECIMEN PLANE • ${distanceTag}`, 36, 260);

  return finalizeTexture(canvas, true);
}

/**
 * Limestone travertine floor texture for the Botanical Glasshouse.
 */
export function createTravertineTexture(): THREE.CanvasTexture {
  const size = 512;
  const [canvas, ctx] = createCanvas(size, size);
  ctx.fillStyle = '#3b372e';
  ctx.fillRect(0, 0, size, size);

  let seed = 109;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  const tiles = 4;
  const s = size / tiles;
  for (let r = 0; r < tiles; r++) {
    for (let c = 0; c < tiles; c++) {
      const base = 76 + Math.floor(rand() * 24);
      ctx.fillStyle = `rgb(${base + 14}, ${base + 8}, ${base - 4})`;
      ctx.fillRect(c * s + 3, r * s + 3, s - 6, s - 6);
      for (let k = 0; k < 18; k++) {
        ctx.fillStyle = `rgba(255,245,225,${0.05 + rand() * 0.08})`;
        ctx.fillRect(c * s + 4 + rand() * (s - 18), r * s + 4 + rand() * (s - 8), 16, 3);
      }
    }
  }
  return finalizeTexture(canvas, true, 8, 16);
}
