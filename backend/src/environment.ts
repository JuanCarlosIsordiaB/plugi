import { isIP } from 'node:net';
import { loadEnvFile } from 'node:process';
import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface.js';

export function loadBackendEnv(): void {
  try {
    loadEnvFile(new URL('../.env', import.meta.url));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new Error('Could not load backend/.env.');
    }
  }
}

/** Fails startup when production would run with a development shortcut. */
export function assertProductionEnv(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV === 'production' && env.SKIP_EMAIL_VERIFICATION === 'true')
    throw new Error(
      'SKIP_EMAIL_VERIFICATION must not be true in production: anyone could register any email address.',
    );
}

export function readLocalWebCors(env: NodeJS.ProcessEnv): CorsOptions | false {
  const origin = env.WEB_ORIGIN;
  if (!origin || env.NODE_ENV === 'production') return false;

  const url = URL.parse(origin);
  if (
    !url ||
    url.protocol !== 'http:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.origin !== origin
  ) {
    throw new Error(
      'WEB_ORIGIN must be an exact loopback HTTP origin such as http://localhost:8081.',
    );
  }
  return {
    origin: [origin],
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'x-challenge-id'],
    credentials: false,
  };
}

const trustProxyNames = new Set(['loopback', 'linklocal', 'uniquelocal']);

function isProxyAddress(value: string): boolean {
  if (trustProxyNames.has(value)) return true;
  const [address, prefix, ...rest] = value.split('/');
  const family = isIP(address);
  if (!family || rest.length) return false;
  if (prefix === undefined) return true;
  if (!/^\d{1,3}$/.test(prefix)) return false;
  return Number(prefix) <= (family === 4 ? 32 : 128);
}

/**
 * Reads TRUST_PROXY for Express `trust proxy`. Unset or empty keeps the default
 * (the socket address is the client IP). Accepts a positive hop count or a
 * comma-separated list of `loopback`, `linklocal`, `uniquelocal`, IPs or CIDRs.
 * Production must choose explicitly, with `none` for clients that connect directly:
 * behind an unconfigured proxy every client would share one rate-limit bucket.
 * `true` is rejected because it would trust any client-supplied X-Forwarded-For.
 */
export function readTrustProxy(
  env: NodeJS.ProcessEnv,
): string | number | undefined {
  const value = env.TRUST_PROXY?.trim();
  if (value === 'none') return undefined;
  if (!value) {
    if (env.NODE_ENV === 'production')
      throw new Error(
        'Set TRUST_PROXY in production: the proxies in front of the API, or none if clients connect directly.',
      );
    return undefined;
  }
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    if (hops >= 1 && hops <= 10) return hops;
  } else {
    const entries = value.split(',').map((entry) => entry.trim());
    if (entries.every(isProxyAddress)) return entries.join(',');
  }
  throw new Error(
    'TRUST_PROXY must be none, loopback, linklocal, uniquelocal, a comma-separated list of IP addresses or CIDR ranges, or a hop count from 1 to 10.',
  );
}
