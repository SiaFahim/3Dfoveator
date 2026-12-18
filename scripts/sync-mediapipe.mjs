import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicMpDir = path.join(rootDir, 'public', 'mediapipe');
const wasmTargetDir = path.join(publicMpDir, 'wasm');
const wasmSourceDir = path.join(rootDir, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const modelTargetPath = path.join(publicMpDir, 'face_landmarker.task');
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

async function fileExistsWithMinSize(filePath, minBytes) {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile() && stat.size >= minBytes;
  } catch {
    return false;
  }
}

async function copyWasmRuntime() {
  try {
    await fs.access(wasmSourceDir);
  } catch {
    console.warn('[sync-mediapipe] @mediapipe/tasks-vision/wasm not found yet; skipping.');
    return;
  }
  await fs.mkdir(wasmTargetDir, { recursive: true });
  const entries = await fs.readdir(wasmSourceDir);
  for (const name of entries) {
    const src = path.join(wasmSourceDir, name);
    const dst = path.join(wasmTargetDir, name);
    const st = await fs.stat(src);
    if (st.isFile()) {
      await fs.copyFile(src, dst);
    }
  }
  console.log(`[sync-mediapipe] Synced ${entries.length} WASM runtime files.`);
}

async function ensureFaceLandmarkerModel() {
  await fs.mkdir(publicMpDir, { recursive: true });
  if (await fileExistsWithMinSize(modelTargetPath, 1_000_000)) {
    console.log('[sync-mediapipe] face_landmarker.task already present.');
    return;
  }
  console.log('[sync-mediapipe] Downloading face_landmarker.task from official MediaPipe storage...');
  const res = await fetch(MODEL_URL, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Failed to download face_landmarker.task: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength < 1_000_000) {
    throw new Error(`Downloaded face_landmarker.task unexpectedly small (${buf.byteLength} bytes).`);
  }
  await fs.writeFile(modelTargetPath, buf);
  console.log(`[sync-mediapipe] Saved face_landmarker.task (${(buf.byteLength / 1e6).toFixed(2)} MB).`);
}

await copyWasmRuntime();
await ensureFaceLandmarkerModel();
