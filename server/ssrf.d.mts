export const MAX_PROXY_BYTES: number;
export const MAX_REDIRECTS: number;
export const PROXY_TIMEOUT_MS: number;

export function isPrivateOrReservedIp(ip: string): boolean;
export function isAllowedContentType(contentTypeHeader: string | null | undefined): boolean;

export function validateExternalUrl(
  rawUrl: string,
  lookupFn?: (
    hostname: string,
    opts: { all: true; verbatim: true }
  ) => Promise<Array<{ address: string; family: number }>>
): Promise<{ url: URL; addresses: string[] }>;

export function fetchExternalAssetSafe(
  rawUrl: string,
  options?: {
    fetchImpl?: typeof fetch;
    lookupFn?: (
      hostname: string,
      opts: { all: true; verbatim: true }
    ) => Promise<Array<{ address: string; family: number }>>;
    maxBytes?: number;
    maxRedirects?: number;
    timeoutMs?: number;
  }
): Promise<{
  status: number;
  contentType: string;
  buffer: Buffer;
  finalUrl: string;
}>;
