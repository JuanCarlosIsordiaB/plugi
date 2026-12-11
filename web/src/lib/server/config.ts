// Server-only configuration. Never import this module from client components.

const DEFAULT_API_URL = "http://localhost:3000/api/v1";

let cachedBase: string | undefined;

/** Absolute base URL of the NestJS API, without a trailing slash. */
export function apiBaseUrl(): string {
  if (cachedBase) return cachedBase;
  const raw = process.env.BUSCAPILA_API_URL?.trim() || DEFAULT_API_URL;
  const url = URL.parse(raw);
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || url.search || url.hash) {
    throw new Error("BUSCAPILA_API_URL must be an absolute HTTP(S) URL without credentials, query, or fragment.");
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
  const raw = process.env.BFF_TRUSTED_PROXY_HOPS?.trim();
  if (!raw || !/^\d{1,2}$/.test(raw)) return 0;
  const hops = Number(raw);
  return hops <= 10 ? hops : 0;
}
