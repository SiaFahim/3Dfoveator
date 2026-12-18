import { describe, expect, it } from 'vitest';
import {
  fetchExternalAssetSafe,
  isAllowedContentType,
  isPrivateOrReservedIp,
  validateExternalUrl,
} from '../../server/ssrf.mjs';

describe('SSRF Protection for /api/asset-proxy', () => {
  it('identifies private, loopback, link-local, metadata, and IPv4-mapped IPv6 ranges', () => {
    const blockedIps = [
      '127.0.0.1',
      '127.255.0.1',
      '10.0.0.1',
      '172.16.5.4',
      '172.31.255.254',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '::1',
      '::',
      'fe80::1',
      'fc00::1',
      'fd12:3456::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:10.0.0.5',
      '64:ff9b::127.0.0.1',
    ];
    for (const ip of blockedIps) {
      expect(isPrivateOrReservedIp(ip), `expected ${ip} to be blocked`).toBe(true);
    }

    const publicIps = ['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946'];
    for (const ip of publicIps) {
      expect(isPrivateOrReservedIp(ip), `expected ${ip} to be public`).toBe(false);
    }
  });

  it('rejects disallowed protocols, credentials, internal hostnames, and DNS rebinding to private IPs', async () => {
    const fakePublicLookup = async () => [{ address: '93.184.216.34', family: 4 }];
    const fakePrivateLookup = async () => [{ address: '169.254.169.254', family: 4 }];

    await expect(validateExternalUrl('file:///etc/passwd', fakePublicLookup)).rejects.toThrow();
    await expect(validateExternalUrl('ftp://example.com/a.glb', fakePublicLookup)).rejects.toThrow();
    await expect(validateExternalUrl('https://user:pass@example.com/a.glb', fakePublicLookup)).rejects.toThrow();
    await expect(validateExternalUrl('http://localhost:8080/a.glb', fakePublicLookup)).rejects.toThrow();
    await expect(
      validateExternalUrl('http://metadata.google.internal/computeMetadata/v1/', fakePublicLookup)
    ).rejects.toThrow();
    await expect(
      validateExternalUrl('https://rebind.attacker.test/scene.glb', fakePrivateLookup)
    ).rejects.toThrow();

    const ok = await validateExternalUrl('https://cdn.example.com/scene.glb', fakePublicLookup);
    expect(ok.addresses).toEqual(['93.184.216.34']);
  });

  it('validates redirect hops, content types, and streaming payload size limits', async () => {
    expect(isAllowedContentType('model/gltf-binary')).toBe(true);
    expect(isAllowedContentType('image/jpeg; charset=utf-8')).toBe(true);
    expect(isAllowedContentType('text/html')).toBe(false);

    const lookup = async (host: string) =>
      host === 'public.example'
        ? [{ address: '93.184.216.34', family: 4 }]
        : [{ address: '127.0.0.1', family: 4 }];

    // Redirect to internal host must be blocked!
    const redirectToInternalFetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1/secret' },
      });

    await expect(
      fetchExternalAssetSafe('https://public.example/model.glb', {
        fetchImpl: redirectToInternalFetch,
        lookupFn: lookup,
      })
    ).rejects.toThrow(/Blocked/);

    // Valid public GLB fetch succeeds cleanly
    const glbBytes = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 0x02, 0x00, 0x00, 0x00]);
    const okFetch = async () =>
      new Response(glbBytes, {
        status: 200,
        headers: { 'content-type': 'model/gltf-binary' },
      });

    const asset = await fetchExternalAssetSafe('https://public.example/model.glb', {
      fetchImpl: okFetch,
      lookupFn: lookup,
      maxBytes: 1024,
    });
    expect(asset.buffer.byteLength).toBe(8);
    expect(asset.contentType).toBe('model/gltf-binary');

    // Oversized stream rejected even without Content-Length header
    const bigFetch = async () =>
      new Response(new Uint8Array(2048), {
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
      });
    await expect(
      fetchExternalAssetSafe('https://public.example/huge.glb', {
        fetchImpl: bigFetch,
        lookupFn: lookup,
        maxBytes: 512,
      })
    ).rejects.toThrow(/limit/);
  });
});
