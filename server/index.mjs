import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchExternalAssetSafe } from './ssrf.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const PORT = Number(process.env.PORT || 8080);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
}

async function handleAssetProxy(reqUrl, res) {
  const target = reqUrl.searchParams.get('url');
  if (!target) {
    sendJson(res, 400, { error: 'Missing required ?url= query parameter' });
    return;
  }

  try {
    const asset = await fetchExternalAssetSafe(target);
    setSecurityHeaders(res);
    res.writeHead(200, {
      'Content-Type': asset.contentType,
      'Content-Length': asset.buffer.byteLength,
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(asset.buffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Asset proxy error';
    const isBlocked =
      message.includes('Blocked') ||
      message.includes('Disallowed') ||
      message.includes('Invalid URL') ||
      message.includes('Credentials') ||
      message.includes('Too many redirects');
    sendJson(res, isBlocked ? 403 : 502, { error: message });
  }
}

async function serveStatic(pathname, res) {
  const decoded = decodeURIComponent(pathname);
  const safePath = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(distDir, safePath === '/' ? 'index.html' : safePath);

  if (!filePath.startsWith(distDir)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  let stat;
  try {
    stat = await fs.stat(filePath);
    if (stat.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
      stat = await fs.stat(filePath);
    }
  } catch {
    // SPA fallback for client routes (not /api or /mediapipe assets)
    if (decoded.startsWith('/api/') || decoded.startsWith('/mediapipe/')) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    filePath = path.join(distDir, 'index.html');
    try {
      stat = await fs.stat(filePath);
    } catch {
      sendJson(res, 503, { error: 'Application build not found. Run npm run build first.' });
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const isImmutable =
    filePath.includes(`${path.sep}assets${path.sep}`) ||
    filePath.includes(`${path.sep}mediapipe${path.sep}`);
  const cacheControl =
    ext === '.html'
      ? 'no-cache'
      : isImmutable
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=3600';

  const data = await fs.readFile(filePath);
  setSecurityHeaders(res);
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': data.byteLength,
    'Cache-Control': cacheControl,
  });
  res.end(data);
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(res, 405, { error: 'Method not allowed' });
        return;
      }

      if (reqUrl.pathname === '/api/health') {
        sendJson(res, 200, { status: 'ok', service: '3Dfoveator' });
        return;
      }

      if (reqUrl.pathname === '/api/asset-proxy') {
        await handleAssetProxy(reqUrl, res);
        return;
      }

      await serveStatic(reqUrl.pathname, res);
    } catch (err) {
      console.error('[server] unhandled error:', err);
      sendJson(res, 500, { error: 'Internal server error' });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createServer();
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[3Dfoveator] Server listening on http://0.0.0.0:${PORT}`);
  });
}
