import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Failed to create 2D texture context');
  return [c, ctx];
}

function makeSeededRand(seedInit: number): () => number {
  let s = seedInit >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function finishTex(
  canvas: HTMLCanvasElement,
  opts: { srgb?: boolean; repeatX?: number; repeatY?: number; clamp?: boolean } = {}
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  if (!opts.clamp && ((opts.repeatX ?? 1) !== 1 || (opts.repeatY ?? 1) !== 1)) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(opts.repeatX ?? 1, opts.repeatY ?? 1);
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Furrowed Pacific Northwest Redwood / Cedar Bark (albedo + bump).
 */
export function createRedwoodBarkTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;
  const [cCol, gCol] = makeCanvas(w, h);
  const [cBmp, gBmp] = makeCanvas(w, h);
  const rand = makeSeededRand(177);

  gCol.fillStyle = '#3d2419';
  gCol.fillRect(0, 0, w, h);
  gBmp.fillStyle = '#555555';
  gBmp.fillRect(0, 0, w, h);

  // Vertical fibrous bark ridges & deep shaded furrows
  for (let i = 0; i < 190; i++) {
    const x = rand() * w;
    const ridgeW = 4 + rand() * 14;
    const isDark = rand() < 0.38;
    const r = isDark ? 28 + rand() * 22 : 66 + rand() * 38;
    const g = isDark ? 17 + rand() * 14 : 36 + rand() * 22;
    const b = isDark ? 12 + rand() * 10 : 24 + rand() * 16;
    gCol.fillStyle = `rgba(${r | 0},${g | 0},${b | 0},0.85)`;
    gBmp.fillStyle = isDark ? 'rgba(20,20,20,0.85)' : 'rgba(215,215,215,0.75)';

    gCol.beginPath();
    gBmp.beginPath();
    let cx = x;
    gCol.moveTo(cx, 0);
    gBmp.moveTo(cx, 0);
    for (let y = 0; y <= h; y += 32) {
      cx += (rand() - 0.5) * 6;
      gCol.lineTo(cx, y);
      gBmp.lineTo(cx, y);
    }
    gCol.lineTo(cx + ridgeW, h);
    gBmp.lineTo(cx + ridgeW, h);
    for (let y = h; y >= 0; y -= 32) {
      gCol.lineTo(cx + ridgeW + (rand() - 0.5) * 4, y);
      gBmp.lineTo(cx + ridgeW + (rand() - 0.5) * 4, y);
    }
    gCol.closePath();
    gBmp.closePath();
    gCol.fill();
    gBmp.fill();
  }

  // Subtle green forest moss streaks near crevices
  for (let m = 0; m < 40; m++) {
    const mx = rand() * w;
    const my = rand() * h;
    const grad = gCol.createRadialGradient(mx, my, 2, mx, my, 18 + rand() * 26);
    grad.addColorStop(0, 'rgba(68, 94, 44, 0.34)');
    grad.addColorStop(1, 'rgba(68, 94, 44, 0)');
    gCol.fillStyle = grad;
    gCol.beginPath();
    gCol.arc(mx, my, 44, 0, Math.PI * 2);
    gCol.fill();
  }

  return {
    map: finishTex(cCol, { srgb: true, repeatX: 2, repeatY: 5 }),
    bumpMap: finishTex(cBmp, { srgb: false, repeatX: 2, repeatY: 5 }),
  };
}

/**
 * Natural forest moss, pine needles & damp humus ground texture.
 */
export function createForestFloorTexture(): THREE.CanvasTexture {
  const s = 512;
  const [c, ctx] = makeCanvas(s, s);
  const rand = makeSeededRand(902);

  ctx.fillStyle = '#2d331d';
  ctx.fillRect(0, 0, s, s);

  // Soft mossy patches & earthy humus dappling
  for (let i = 0; i < 160; i++) {
    const x = rand() * s;
    const y = rand() * s;
    const r = 18 + rand() * 58;
    const mossy = rand() < 0.56;
    const col = mossy
      ? `rgba(${56 + ((rand() * 34) | 0)}, ${82 + ((rand() * 36) | 0)}, ${32 + ((rand() * 18) | 0)}, 0.42)`
      : `rgba(${68 + ((rand() * 28) | 0)}, ${48 + ((rand() * 20) | 0)}, ${30 + ((rand() * 14) | 0)}, 0.45)`;
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, col);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fallen pine needles & twigs
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 1100; i++) {
    const x = rand() * s;
    const y = rand() * s;
    const ang = rand() * Math.PI * 2;
    const len = 7 + rand() * 13;
    ctx.strokeStyle =
      rand() < 0.65
        ? `rgba(${104 + ((rand() * 35) | 0)}, ${68 + ((rand() * 22) | 0)}, ${34 + ((rand() * 16) | 0)}, 0.65)`
        : `rgba(${72 + ((rand() * 25) | 0)}, ${100 + ((rand() * 28) | 0)}, ${42 + ((rand() * 18) | 0)}, 0.55)`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  return finishTex(c, { srgb: true, repeatX: 10, repeatY: 12 });
}

/**
 * Alpha-cutout feathery conifer / redwood bough branch texture for natural tree canopies.
 */
export function createConiferBoughTexture(): THREE.CanvasTexture {
  const s = 512;
  const [c, ctx] = makeCanvas(s, s);
  const rand = makeSeededRand(311);
  ctx.clearRect(0, 0, s, s);

  const drawTwig = (x0: number, y0: number, len: number, ang: number, depth: number) => {
    const x1 = x0 + Math.cos(ang) * len;
    const y1 = y0 + Math.sin(ang) * len;

    ctx.strokeStyle = depth === 0 ? '#4a3121' : '#3d4c26';
    ctx.lineWidth = depth === 0 ? 7 : 3;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    // Dense soft pine needles radiating along twig
    const steps = depth === 0 ? 34 : 22;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const px = x0 + (x1 - x0) * t;
      const py = y0 + (y1 - y0) * t;
      for (const side of [-1, 1]) {
        const na = ang + side * (0.58 + (rand() - 0.5) * 0.35);
        const nLen = (depth === 0 ? 30 : 22) * (1 - t * 0.45) * (0.78 + rand() * 0.45);
        const green = 78 + Math.floor(rand() * 58);
        const red = 28 + Math.floor(rand() * 28);
        const blue = 26 + Math.floor(rand() * 20);
        ctx.strokeStyle = `rgb(${red},${green},${blue})`;
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(na) * nLen, py + Math.sin(na) * nLen);
        ctx.stroke();
      }
      if (depth === 0 && i % 5 === 0 && t > 0.15 && t < 0.88) {
        drawTwig(px, py, len * (0.48 - t * 0.24), ang + 0.62, 1);
        drawTwig(px, py, len * (0.48 - t * 0.24), ang - 0.62, 1);
      }
    }
  };

  drawTwig(s * 0.5, s * 0.94, s * 0.82, -Math.PI * 0.5, 0);
  return finishTex(c, { srgb: true, clamp: true });
}

/**
 * Alpha-cutout serrated sword-fern frond texture.
 */
export function createFernFrondTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const [c, ctx] = makeCanvas(w, h);
  ctx.clearRect(0, 0, w, h);

  // Central rachis stem
  ctx.strokeStyle = '#477a32';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h * 0.98);
  ctx.lineTo(w * 0.5, h * 0.05);
  ctx.stroke();

  const pairs = 22;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1);
    const y = h * (0.9 - t * 0.82);
    const span = Math.sin(Math.pow(t, 0.7) * Math.PI) * (w * 0.44) + 8;
    const bladeH = 12 * (1 - t * 0.35);
    for (const side of [-1, 1]) {
      const grad = ctx.createLinearGradient(w * 0.5, y, w * 0.5 + side * span, y - 14);
      grad.addColorStop(0, '#2a6b28');
      grad.addColorStop(0.6, '#4c9934');
      grad.addColorStop(1, '#79ba47');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, y + bladeH * 0.35);
      ctx.quadraticCurveTo(w * 0.5 + side * span * 0.55, y - bladeH * 0.75, w * 0.5 + side * span, y - 12);
      ctx.quadraticCurveTo(w * 0.5 + side * span * 0.52, y + bladeH * 0.55, w * 0.5, y - bladeH * 0.25);
      ctx.closePath();
      ctx.fill();
    }
  }
  return finishTex(c, { srgb: true, clamp: true });
}

/**
 * Alpha-cutout autumn Japanese Maple (Acer palmatum) crimson/vermilion foliage spray.
 */
export function createMapleFoliageTexture(palette: 'crimson' | 'green' | 'bougainvillea' = 'crimson'): THREE.CanvasTexture {
  const s = 512;
  const [c, ctx] = makeCanvas(s, s);
  const rand = makeSeededRand(palette === 'crimson' ? 501 : palette === 'green' ? 502 : 503);
  ctx.clearRect(0, 0, s, s);

  // Fine dark twig skeleton
  ctx.strokeStyle = '#3a271f';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(s * 0.5, s * 0.94);
  ctx.quadraticCurveTo(s * 0.48, s * 0.55, s * 0.52, s * 0.16);
  ctx.stroke();

  const colors =
    palette === 'crimson'
      ? ['#c92420', '#de3b21', '#e85a2a', '#a8191c', '#f07c2e']
      : palette === 'bougainvillea'
        ? ['#c71c5a', '#e02d73', '#a3164a', '#2e7d3b', '#3a8f45']
        : ['#2b7838', '#3c8f40', '#4fa346', '#1f612e', '#6cb34b'];

  const drawLeaf = (cx: number, cy: number, rad: number, rot: number, hex: string) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.fillStyle = hex;
    const lobes = palette === 'crimson' ? 7 : 5;
    ctx.beginPath();
    for (let i = 0; i < lobes * 2; i++) {
      const a = (i / (lobes * 2)) * Math.PI * 2;
      const r = i % 2 === 0 ? rad : rad * 0.34;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  for (let i = 0; i < 68; i++) {
    const a = rand() * Math.PI * 2;
    const dist = Math.pow(rand(), 0.6) * (s * 0.42);
    const lx = s * 0.5 + Math.cos(a) * dist;
    const ly = s * 0.48 + Math.sin(a) * dist;
    const rad = 24 + rand() * 34;
    drawLeaf(lx, ly, rad, rand() * Math.PI * 2, colors[Math.floor(rand() * colors.length)]);
  }

  return finishTex(c, { srgb: true, clamp: true });
}

/**
 * Natural mossy river granite boulder texture.
 */
export function createGraniteRockTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const s = 512;
  const [c, ctx] = makeCanvas(s, s);
  const [cb, btx] = makeCanvas(s, s);
  const rand = makeSeededRand(707);

  ctx.fillStyle = '#5c605e';
  ctx.fillRect(0, 0, s, s);
  btx.fillStyle = '#808080';
  btx.fillRect(0, 0, s, s);

  for (let i = 0; i < 1800; i++) {
    const x = rand() * s;
    const y = rand() * s;
    const r = 2 + rand() * 12;
    const v = 55 + Math.floor(rand() * 95);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 1},0.36)`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    const bv = 30 + Math.floor(rand() * 190);
    btx.fillStyle = `rgba(${bv},${bv},${bv},0.35)`;
    btx.beginPath();
    btx.arc(x, y, r, 0, Math.PI * 2);
    btx.fill();
  }

  // Subtle green lichen spots
  for (let k = 0; k < 28; k++) {
    const x = rand() * s;
    const y = rand() * s;
    const r = 12 + rand() * 28;
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, 'rgba(92, 118, 66, 0.42)');
    grad.addColorStop(1, 'rgba(92, 118, 66, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  return {
    map: finishTex(c, { srgb: true, repeatX: 2, repeatY: 2 }),
    bumpMap: finishTex(cb, { srgb: false, repeatX: 2, repeatY: 2 }),
  };
}

/**
 * Warm Hinoki Cedar / Walnut natural wood grain texture.
 */
export function createWoodGrainTexture(tone: 'hinoki' | 'walnut' | 'weathered' = 'hinoki'): THREE.CanvasTexture {
  const s = 512;
  const [c, ctx] = makeCanvas(s, s);
  const rand = makeSeededRand(tone === 'hinoki' ? 21 : tone === 'walnut' ? 22 : 23);

  const base =
    tone === 'hinoki' ? [184, 146, 102] : tone === 'walnut' ? [88, 56, 36] : [118, 102, 86];
  ctx.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
  ctx.fillRect(0, 0, s, s);

  for (let y = 0; y < s; y += 2) {
    const wave = Math.sin(y * 0.045) * 10 + Math.sin(y * 0.13) * 4;
    const delta = Math.round(wave + (rand() - 0.5) * 14);
    ctx.fillStyle = `rgba(${Math.max(0, base[0] + delta)},${Math.max(0, base[1] + delta * 0.8)},${Math.max(0, base[2] + delta * 0.65)},0.55)`;
    ctx.fillRect(0, y, s, 2);
  }

  // Plank join seams
  ctx.strokeStyle = 'rgba(20,12,6,0.34)';
  ctx.lineWidth = 2;
  for (let p = 1; p < 4; p++) {
    ctx.beginPath();
    ctx.moveTo(0, (s / 4) * p);
    ctx.lineTo(s, (s / 4) * p);
    ctx.stroke();
  }

  return finishTex(c, { srgb: true, repeatX: 2, repeatY: 2 });
}

/**
 * Woven Tatami reed mat texture with dark indigo brocade borders.
 */
export function createTatamiTexture(): THREE.CanvasTexture {
  const s = 512;
  const [c, ctx] = makeCanvas(s, s);
  const rand = makeSeededRand(404);

  ctx.fillStyle = '#c4b885';
  ctx.fillRect(0, 0, s, s);

  for (let y = 0; y < s; y += 3) {
    const shift = Math.floor((rand() - 0.5) * 18);
    ctx.fillStyle = `rgb(${194 + shift}, ${182 + shift}, ${130 + shift})`;
    ctx.fillRect(0, y, s, 2);
  }

  // Subtle vertical weave
  ctx.fillStyle = 'rgba(92, 86, 52, 0.08)';
  for (let x = 0; x < s; x += 6) {
    ctx.fillRect(x, 0, 1, s);
  }

  // Traditional indigo cotton edge binding (heri)
  ctx.fillStyle = '#242e3b';
  ctx.fillRect(0, 0, s, 22);
  ctx.fillRect(0, s - 22, s, 22);
  ctx.strokeStyle = 'rgba(200, 185, 130, 0.28)';
  ctx.lineWidth = 1;
  ctx.strokeRect(2, 22, s - 4, s - 44);

  return finishTex(c, { srgb: true, repeatX: 3, repeatY: 2 });
}

/**
 * Zen Karesansui raked white granite gravel ripples (albedo + bump).
 */
export function createRakedGravelTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const s = 512;
  const [c, ctx] = makeCanvas(s, s);
  const [cb, btx] = makeCanvas(s, s);
  const rand = makeSeededRand(808);

  for (let y = 0; y < s; y++) {
    const ridge = Math.sin((y / s) * Math.PI * 2 * 14) * 0.5 + 0.5;
    const v = Math.round(168 + ridge * 52);
    ctx.fillStyle = `rgb(${v},${v - 2},${v - 7})`;
    ctx.fillRect(0, y, s, 1);

    const bv = Math.round(45 + ridge * 195);
    btx.fillStyle = `rgb(${bv},${bv},${bv})`;
    btx.fillRect(0, y, s, 1);
  }

  // Fine mineral granite grains
  for (let i = 0; i < 6000; i++) {
    const x = rand() * s;
    const y = rand() * s;
    const dark = rand() < 0.45;
    ctx.fillStyle = dark ? 'rgba(62,64,68,0.28)' : 'rgba(248,246,240,0.26)';
    ctx.fillRect(x, y, 2, 2);
  }

  return {
    map: finishTex(c, { srgb: true, repeatX: 5, repeatY: 5 }),
    bumpMap: finishTex(cb, { srgb: false, repeatX: 5, repeatY: 5 }),
  };
}

/**
 * Sun-warmed Mediterranean limestone stucco & cobble textures.
 */
export function createMediterraneanStoneTexture(variant: 'stucco' | 'paving'): THREE.CanvasTexture {
  const s = 512;
  const [c, ctx] = makeCanvas(s, s);
  const rand = makeSeededRand(variant === 'stucco' ? 611 : 612);

  if (variant === 'stucco') {
    ctx.fillStyle = '#e5ccb0';
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 900; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const r = 4 + rand() * 28;
      const shift = Math.floor((rand() - 0.5) * 26);
      ctx.fillStyle = `rgba(${228 + shift},${200 + shift},${170 + shift},0.22)`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    return finishTex(c, { srgb: true, repeatX: 2, repeatY: 2 });
  }

  // Sunlit coastal limestone paving slabs
  ctx.fillStyle = '#8b8071';
  ctx.fillRect(0, 0, s, s);
  const rows = 6;
  const cols = 4;
  const cw = s / cols;
  const ch = s / rows;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const x = col * cw + off;
      const y = r * ch;
      const v = 166 + Math.floor(rand() * 34);
      ctx.fillStyle = `rgb(${v + 12}, ${v + 4}, ${v - 14})`;
      ctx.fillRect(x + 3, y + 3, cw - 6, ch - 6);
    }
  }
  return finishTex(c, { srgb: true, repeatX: 6, repeatY: 10 });
}

/**
 * High-DPI weathered cedar National Park Trailhead Topographic Sign (for Redwood Forest).
 */
export function createTrailheadSignTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 640;
  const [c, ctx] = makeCanvas(w, h);

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#f3ebd8');
  grad.addColorStop(1, '#e4d7bd');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Header band (Forest Service dark pine green)
  ctx.fillStyle = '#233b28';
  ctx.fillRect(0, 0, w, 108);
  ctx.fillStyle = '#e7c178';
  ctx.font = '600 24px "IBM Plex Mono", monospace';
  ctx.fillText('PACIFIC REDWOOD PRESERVE // ELEV 412 m', 36, 44);
  ctx.fillStyle = '#f5f2e8';
  ctx.font = '700 44px Georgia, serif';
  ctx.fillText('ALDER CREEK OLD-GROWTH TRAIL', 36, 92);

  // Left half: crisp topographic contour map
  ctx.save();
  ctx.strokeStyle = '#a89674';
  ctx.lineWidth = 2;
  for (let k = 1; k <= 9; k++) {
    ctx.beginPath();
    ctx.ellipse(250, 360, k * 28, k * 19, -0.25, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Blue creek path
  ctx.strokeStyle = '#2c779e';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(70, 560);
  ctx.bezierCurveTo(180, 440, 290, 390, 440, 180);
  ctx.stroke();
  // Red dashed trail route
  ctx.strokeStyle = '#c43628';
  ctx.lineWidth = 5;
  ctx.setLineDash([12, 8]);
  ctx.beginPath();
  ctx.moveTo(95, 520);
  ctx.quadraticCurveTo(250, 340, 420, 240);
  ctx.stroke();
  ctx.setLineDash([]);
  // You are here marker
  ctx.fillStyle = '#c43628';
  ctx.beginPath();
  ctx.arc(178, 425, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1f2b1f';
  ctx.font = '600 18px "IBM Plex Mono", monospace';
  ctx.fillText('YOU ARE HERE (2.4m)', 198, 432);
  ctx.restore();

  // Right half: readable natural history & trail milestones (cleanly inset inside frame)
  ctx.fillStyle = '#1e2b1f';
  ctx.font = '700 25px Georgia, serif';
  ctx.fillText('OLD-GROWTH CANOPY ECOLOGY', 492, 166);
  const lines = [
    '• Sequoia sempervirens (Coast Redwood)',
    '• Polystichum munitum (Sword Fern)',
    '• Castilleja miniata (Paintbrush L−M)',
    '• Lupinus polyphyllus (Blue Lupine S)',
    '',
    'TRAIL DISTANCES FROM CLEARING:',
    '  Timber Footbridge .......... 7.2 m',
    '  Mossy Nurse Log ........... 11.8 m',
    '  Fern Ridge Summit ......... 4.6 km',
    '',
    'FIELD NOTE: Inspect crisp topography',
    'at fovea vs sunbeams & creek motion.',
  ];
  ctx.font = '500 18px "IBM Plex Mono", monospace';
  let y = 214;
  for (const line of lines) {
    ctx.fillStyle = line.startsWith('TRAIL') ? '#7d3b1c' : '#2c3329';
    ctx.fillText(line, 492, y);
    y += 30;
  }

  ctx.strokeStyle = '#3d2817';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, w - 10, h - 10);

  return finishTex(c, { srgb: true, clamp: true });
}

/**
 * High-DPI open illustrated Japanese Botanical Field Journal (for Zen Study desk, ~1.5m).
 */
export function createBotanicalBookTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 640;
  const [c, ctx] = makeCanvas(w, h);

  // Warm handmade washi paper spread
  ctx.fillStyle = '#f4ede0';
  ctx.fillRect(0, 0, w, h);

  // Center spine shadow
  const spine = ctx.createLinearGradient(w * 0.45, 0, w * 0.55, 0);
  spine.addColorStop(0, 'rgba(60,45,30,0)');
  spine.addColorStop(0.5, 'rgba(60,45,30,0.22)');
  spine.addColorStop(1, 'rgba(60,45,30,0)');
  ctx.fillStyle = spine;
  ctx.fillRect(w * 0.45, 0, w * 0.1, h);

  // Left page: watercolor crimson maple illustration
  ctx.strokeStyle = '#5c4b3a';
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, 430, 568);
  ctx.fillStyle = '#733828';
  ctx.font = 'italic 600 28px Georgia, serif';
  ctx.fillText('Plate IV — Acer palmatum', 60, 86);

  // Drawn 7-lobe crimson maple leaf specimen
  ctx.save();
  ctx.translate(250, 325);
  ctx.fillStyle = '#c42e22';
  ctx.beginPath();
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 - Math.PI * 0.5;
    const r = i % 2 === 0 ? 155 : 46;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#631710';
  ctx.lineWidth = 3;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 - Math.PI * 0.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * 135, Math.sin(a) * 135);
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = '#473c32';
  ctx.font = '500 18px "IBM Plex Mono", monospace';
  ctx.fillText('Kyoto Autumn Specimen • 1.5 m Focal Plane', 60, 560);

  // Right page: crisp serif & mono calligraphy notes
  ctx.strokeStyle = '#5c4b3a';
  ctx.strokeRect(558, 36, 430, 568);
  ctx.fillStyle = '#241e18';
  ctx.font = '700 34px Georgia, serif';
  ctx.fillText('秋楓観察記', 586, 94);
  ctx.font = '600 22px Georgia, serif';
  ctx.fillText('Notes on Light & Vergence', 586, 136);

  const notes = [
    'When focusing on ink strokes 1.5 meters',
    'away, the raked gravel garden and crimson',
    'maple boughs beyond the engawa soften into',
    'natural binocular depth of field.',
    '',
    '1. Fixate on this fine serif typography.',
    '2. Lift gaze through the shoji frame to',
    '   the stone lantern (7.5 m) & maple (12 m).',
    '3. Notice vergence relax from ~2.4° to',
    '   ~0.3° while desk memory persists.',
    '',
    'FOVEAL MICRO-LINE: 0123456789 ACER PALMATUM',
  ];
  ctx.font = '400 18px Georgia, serif';
  let ny = 196;
  notes.forEach((line, idx) => {
    ctx.font = idx === notes.length - 1 ? '600 14px "IBM Plex Mono", monospace' : '400 18px Georgia, serif';
    ctx.fillStyle = idx === notes.length - 1 ? '#8c3123' : '#2e2720';
    ctx.fillText(line, 586, ny);
    ny += 30;
  });

  return finishTex(c, { srgb: true, clamp: true });
}

/**
 * Hand-lettered Mediterranean Harbor Café & Ferry Schedule Chalkboard (for Harbor scene).
 */
export function createHarborChalkboardTexture(): THREE.CanvasTexture {
  const w = 768;
  const h = 1024;
  const [c, ctx] = makeCanvas(w, h);

  ctx.fillStyle = '#1b2024';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#c89b62';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, w - 22, h - 22);

  ctx.strokeStyle = 'rgba(244, 237, 224, 0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(42, 42, w - 84, h - 84);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#f2be5c';
  ctx.font = '600 28px "IBM Plex Mono", monospace';
  ctx.fillText('PORTO SOLE // AMALFI PROMENADE', w * 0.5, 108);

  ctx.fillStyle = '#f7f3eb';
  ctx.font = 'italic 700 66px Georgia, serif';
  ctx.fillText('Trattoria del Faro', w * 0.5, 192);

  ctx.fillStyle = '#7ec8e3';
  ctx.font = '500 24px "IBM Plex Mono", monospace';
  ctx.fillText('FRESH CATCH • CITRUS • HARBOR FERRIES', w * 0.5, 242);

  ctx.textAlign = 'left';
  const menu = [
    ['Blood Orange Granita', '€4.50'],
    ['Amalfi Lemon Sorbetto', '€5.00'],
    ['Grilled Sea Bream & Herbs', '€19.00'],
    ['Caprese — Vine Tomatoes', '€11.50'],
    ['Espresso Doppio', '€3.00'],
  ];
  let y = 330;
  for (const [item, price] of menu) {
    ctx.fillStyle = '#f2ede4';
    ctx.font = '500 30px Georgia, serif';
    ctx.fillText(item, 76, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#f2be5c';
    ctx.font = '600 28px "IBM Plex Mono", monospace';
    ctx.fillText(price, w - 76, y);
    ctx.textAlign = 'left';
    y += 66;
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath();
  ctx.moveTo(76, y + 6);
  ctx.lineTo(w - 76, y + 6);
  ctx.stroke();

  y += 62;
  ctx.fillStyle = '#7ec8e3';
  ctx.font = '600 26px "IBM Plex Mono", monospace';
  ctx.fillText('FERRY DEPARTURES (PIER 02)', 76, y);
  const ferries = [
    '16:30  CAPRI MARINA GRANDE .... GATE A',
    '17:15  POSITANO COASTAL ....... GATE B',
    '18:00  ISCHIA SUNSET EXPRESS .. GATE A',
    'LIGHTHOUSE POINT DISTANCE: 28.0 METERS',
  ];
  y += 46;
  ctx.font = '500 22px "IBM Plex Mono", monospace';
  for (const f of ferries) {
    ctx.fillStyle = '#d8e1ea';
    ctx.fillText(f, 76, y);
    y += 42;
  }

  return finishTex(c, { srgb: true, clamp: true });
}

/**
 * Alpha-cutout organic meadow wildflower & grass spray (zero low-poly cones!).
 */
export function createWildflowerClusterTexture(
  palette: 'scarlet' | 'lupine' | 'arnica' | 'geranium'
): THREE.CanvasTexture {
  const s = 256;
  const [c, ctx] = makeCanvas(s, s);
  const rand = makeSeededRand(
    palette === 'scarlet' ? 911 : palette === 'lupine' ? 912 : palette === 'arnica' ? 913 : 914
  );
  ctx.clearRect(0, 0, s, s);

  // Arching grass blades & slender stems
  for (let i = 0; i < 16; i++) {
    const bx = s * 0.5 + (rand() - 0.5) * 60;
    const tipX = bx + (rand() - 0.5) * 110;
    const tipY = 38 + rand() * 88;
    ctx.strokeStyle = `rgb(${38 + ((rand() * 28) | 0)}, ${92 + ((rand() * 44) | 0)}, ${32 + ((rand() * 18) | 0)})`;
    ctx.lineWidth = 3 + rand() * 2.5;
    ctx.beginPath();
    ctx.moveTo(bx, s - 4);
    ctx.quadraticCurveTo((bx + tipX) * 0.5, s * 0.55, tipX, tipY);
    ctx.stroke();
  }

  const petalPalette =
    palette === 'scarlet'
      ? ['#d92c20', '#ef4b2c', '#b51e18', '#f57c3a']
      : palette === 'lupine'
        ? ['#365ee8', '#5278ff', '#6d4ce0', '#2b47b8']
        : palette === 'geranium'
          ? ['#dc2446', '#f24162', '#b81838', '#ff697e']
          : ['#f2c424', '#ffd845', '#e0a214', '#fff08a'];

  // Organic multi-blossom flower spikes / umbels
  for (let k = 0; k < 5; k++) {
    const sx = s * (0.24 + k * 0.13) + (rand() - 0.5) * 14;
    const sy = 42 + rand() * 52;
    ctx.strokeStyle = '#336b2a';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(s * 0.5 + (k - 2) * 12, s - 4);
    ctx.quadraticCurveTo(sx, s * 0.62, sx, sy);
    ctx.stroke();

    const blooms = palette === 'lupine' ? 14 : 9;
    for (let b = 0; b < blooms; b++) {
      const oy = sy + b * (palette === 'lupine' ? 7 : 5) + (rand() - 0.5) * 10;
      const ox = sx + (rand() - 0.5) * (palette === 'lupine' ? 18 : 26);
      ctx.fillStyle = petalPalette[Math.floor(rand() * petalPalette.length)];
      ctx.beginPath();
      ctx.ellipse(ox, oy, 7 + rand() * 5, 5 + rand() * 4, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return finishTex(c, { srgb: true, clamp: true });
}

/**
 * Soft circular radial sprite texture for realistic pollen motes & drifting petals (no square points!).
 */
export function createSoftParticleTexture(shape: 'glow' | 'petal'): THREE.CanvasTexture {
  const s = 64;
  const [c, ctx] = makeCanvas(s, s);
  ctx.clearRect(0, 0, s, s);
  if (shape === 'glow') {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255, 248, 224, 1)');
    grad.addColorStop(0.45, 'rgba(255, 232, 172, 0.55)');
    grad.addColorStop(1, 'rgba(255, 232, 172, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);
  } else {
    ctx.fillStyle = '#d93826';
    ctx.beginPath();
    ctx.ellipse(32, 32, 20, 11, 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
  return finishTex(c, { srgb: true, clamp: true });
}
