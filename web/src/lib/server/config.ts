// Server-only configuration. Never import this module from client components.

const DEFAULT_API_URL = "http://localhost:3000/api/v1";

let cachedBase: string | undefined;

/** Absolute base URL of the NestJS API, without a trailing slash. */
export function apiBaseUrl(): string {
  if (cachedBase) return cachedBase;
  const raw = process.env.PLUGI_API_URL?.trim() || DEFAULT_API_URL;
  const url = URL.parse(raw);
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || url.search || url.hash) {
    throw new Error("PLUGI_API_URL must be an absolute HTTP(S) URL without credentials, query, or fragment.");
  }
  cachedBase = url.href.replace(/\/+$/, "");
  return cachedBase;
}

export const isProduction = process.env.NODE_ENV === "production";

/**
 * Number of reverse proxies in front of this Next.js server that append to X-Forwarded-For and set
 * X-Forwarded-Host (BFF_TRUSTED_PROXY_HOPS, 0 to 10, default 0). With 0 those headers are treated as
 * client-controlled and ignored, because Next.js only fills them in when the request does not carry them.
 */
export function trustedProxyHops(): number {
  return configuredHops() ?? 0;
}

function configuredHops(): number | undefined {
  const raw = process.env.BFF_TRUSTED_PROXY_HOPS?.trim();
  return raw && /^(\d|10)$/.test(raw) ? Number(raw) : undefined;
}

/** Production must state its proxy count: a silent 0 makes every user share one API rate-limit bucket. */
export function assertProxyHops(): void {
  if (configuredHops() === undefined) {
    throw new Error("Set BFF_TRUSTED_PROXY_HOPS to the number of proxies in front of this server (0 to 10).");
  }
}
