import dns from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

const ALLOWED_CONTENT_TYPES = [
  'model/gltf-binary',
  'model/gltf+json',
  'application/octet-stream',
  'binary/octet-stream',
  'application/json',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
];

export const MAX_PROXY_BYTES = 50 * 1024 * 1024;
export const MAX_REDIRECTS = 3;
export const PROXY_TIMEOUT_MS = 15_000;

/**
 * Parse a dotted-quad IPv4 address into a 32-bit unsigned integer, or null.
 */
function parseIPv4(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const val = Number(part);
    if (val < 0 || val > 255) return null;
    num = ((num << 8) | val) >>> 0;
  }
  return num;
}

function inCidrV4(ipNum, baseStr, prefixLen) {
  const base = parseIPv4(baseStr);
  if (base === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipNum & mask) === (base & mask);
}

/**
 * Expand an IPv6 string into 8 16-bit unsigned integer groups, or null.
 */
function parseIPv6(rawIp) {
  let ip = rawIp.toLowerCase();
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);

  // Handle trailing dotted IPv4 (e.g. ::ffff:127.0.0.1)
  const lastColon = ip.lastIndexOf(':');
  if (lastColon !== -1 && ip.slice(lastColon + 1).includes('.')) {
    const v4Part = ip.slice(lastColon + 1);
    const v4Num = parseIPv4(v4Part);
    if (v4Num === null) return null;
    const hi = ((v4Num >>> 16) & 0xffff).toString(16);
    const lo = (v4Num & 0xffff).toString(16);
    ip = `${ip.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (halves.length === 1 && left.length !== 8) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 0) return null;

  const groups = [
    ...left,
    ...Array(missing).fill('0'),
    ...right,
  ];
  if (groups.length !== 8) return null;
  const out = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    out.push(parseInt(g, 16));
  }
  return out;
}

/**
 * Returns true if the IP (v4 or v6) is private, loopback, link-local,
 * multicast, reserved, or otherwise non-public.
 */
export function isPrivateOrReservedIp(ip) {
  const clean = ip.replace(/^\[|\]$/g, '').trim();
  const version = net.isIP(clean);
  if (version === 4) {
    const n = parseIPv4(clean);
    if (n === null) return true;
    const blockedRanges = [
      ['0.0.0.0', 8],
      ['10.0.0.0', 8],
      ['100.64.0.0', 10],
      ['127.0.0.0', 8],
      ['169.254.0.0', 16],
      ['172.16.0.0', 12],
      ['192.0.0.0', 24],
      ['192.0.2.0', 24],
      ['192.88.99.0', 24],
      ['192.168.0.0', 16],
      ['198.18.0.0', 15],
      ['198.51.100.0', 24],
      ['203.0.113.0', 24],
      ['224.0.0.0', 4],
      ['240.0.0.0', 4],
    ];
    return blockedRanges.some(([base, prefix]) => inCidrV4(n, base, prefix));
  }

  if (version === 6) {
    const g = parseIPv6(clean);
    if (!g) return true;
    const allZero = g.every((x) => x === 0);
    if (allZero) return true; // ::
    const isLoopback = g.slice(0, 7).every((x) => x === 0) && g[7] === 1;
    if (isLoopback) return true; // ::1

    // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::/96
    const isV4Mapped =
      g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff;
    const isV4Compat =
      g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0;
    if (isV4Mapped || isV4Compat) {
      const v4 = `${(g[6] >>> 8) & 0xff}.${g[6] & 0xff}.${(g[7] >>> 8) & 0xff}.${g[7] & 0xff}`;
      return isPrivateOrReservedIp(v4);
    }

    // NAT64 64:ff9b::/96
    if (g[0] === 0x0064 && g[1] === 0xff9b && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
      const v4 = `${(g[6] >>> 8) & 0xff}.${g[6] & 0xff}.${(g[7] >>> 8) & 0xff}.${g[7] & 0xff}`;
      return isPrivateOrReservedIp(v4);
    }

    // ULA fc00::/7
    if ((g[0] & 0xfe00) === 0xfc00) return true;
    // Link-local fe80::/10
    if ((g[0] & 0xffc0) === 0xfe80) return true;
    // Site-local deprecated fec0::/10
    if ((g[0] & 0xffc0) === 0xfec0) return true;
    // Multicast ff00::/8
    if ((g[0] & 0xff00) === 0xff00) return true;
    // Documentation 2001:db8::/32
    if (g[0] === 0x2001 && g[1] === 0x0db8) return true;
    return false;
  }

  // Unrecognized IP format => reject conservatively
  return true;
}

export function isAllowedContentType(contentTypeHeader) {
  if (!contentTypeHeader) return true; // some static CDNs omit content-type on .glb
  const mime = contentTypeHeader.split(';')[0].trim().toLowerCase();
  return ALLOWED_CONTENT_TYPES.includes(mime);
}

/**
 * Validates that a URL is strictly external HTTP(S), contains no credentials,
 * does not reference blocked hostnames, and resolves solely to public IPs.
 */
export async function validateExternalUrl(rawUrl, lookupFn = dns.lookup) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Disallowed protocol: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in URL are not allowed');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new Error('Missing hostname');
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localdomain')
  ) {
    throw new Error(`Blocked internal hostname: ${hostname}`);
  }

  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error(`Blocked private or reserved IP: ${hostname}`);
    }
    return { url: parsed, addresses: [hostname] };
  }

  let records;
  try {
    records = await lookupFn(hostname, { all: true, verbatim: true });
  } catch {
    throw new Error(`DNS resolution failed for ${hostname}`);
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new Error(`No DNS records found for ${hostname}`);
  }

  const addresses = [];
  for (const rec of records) {
    const addr = typeof rec === 'string' ? rec : rec.address;
    if (!addr || isPrivateOrReservedIp(addr)) {
      throw new Error(`Blocked private/reserved resolved IP: ${addr}`);
    }
    addresses.push(addr);
  }

  return { url: parsed, addresses };
}

/**
 * Performs an SSRF-safe fetch with hop-by-hop redirect validation, timeout,
 * content-type checks, and streaming size enforcement.
 */
export async function fetchExternalAssetSafe(rawUrl, options = {}) {
  const {
    fetchImpl = fetch,
    lookupFn = dns.lookup,
    maxBytes = MAX_PROXY_BYTES,
    maxRedirects = MAX_REDIRECTS,
    timeoutMs = PROXY_TIMEOUT_MS,
  } = options;

  let currentUrl = rawUrl;
  let hops = 0;

  while (true) {
    await validateExternalUrl(currentUrl, lookupFn);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': '3Dfoveator-AssetProxy/1.0',
          Accept: 'model/gltf-binary,model/gltf+json,image/*,application/octet-stream,*/*;q=0.5',
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error('Redirect response missing Location header');
      }
      if (hops >= maxRedirects) {
        throw new Error('Too many redirects');
      }
      currentUrl = new URL(location, currentUrl).toString();
      hops += 1;
      continue;
    }

    if (!response.ok) {
      throw new Error(`Upstream returned HTTP ${response.status}`);
    }

    const contentType = response.headers.get('content-type') || 'application/octet-stream';
    if (!isAllowedContentType(contentType)) {
      throw new Error(`Disallowed upstream Content-Type: ${contentType}`);
    }

    const declaredLength = Number(response.headers.get('content-length') || '0');
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new Error(`Asset exceeds ${Math.round(maxBytes / (1024 * 1024))} MB size limit`);
    }

    const chunks = [];
    let totalBytes = 0;
    if (response.body) {
      const reader = response.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel();
          throw new Error(`Asset stream exceeded ${Math.round(maxBytes / (1024 * 1024))} MB limit`);
        }
        chunks.push(Buffer.from(value));
      }
    }

    return {
      status: response.status,
      contentType,
      buffer: Buffer.concat(chunks),
      finalUrl: currentUrl,
    };
  }
}
