// Server-side access to the NestJS API. Tokens stay in httpOnly cookies and never reach client JavaScript.
import { apiBaseUrl, trustedProxyHops } from "./config";
import { clearTokens, isTokenPair, readTokens, storeTokens, type TokenPair } from "./cookies";

export interface BackendInit {
  method?: string;
  /** Raw JSON request body. */
  body?: string;
  search?: string;
  headers?: Record<string, string>;
}

const TIMEOUT_MS = 20_000;

/**
 * The client address forwarded to the API for rate limiting.
 *
 * Next.js route handlers expose no socket address; Next.js copies it into X-Forwarded-For only when the
 * incoming request has no such header, so a client talking to `next start` directly can supply any value.
 * With BFF_TRUSTED_PROXY_HOPS=0 nothing is forwarded and the API sees the BFF's own address. With N trusted
 * proxies, each appending the address it received from, the N-th entry from the right is the client.
 */
function clientIp(request: Request): string | undefined {
  const hops = trustedProxyHops();
  if (hops === 0) return undefined;
  const entries = (request.headers.get("x-forwarded-for") ?? "").split(",").map((part) => part.trim()).filter(Boolean);
  const candidate = entries.at(-hops);
  if (!candidate || candidate.length > 64 || !/^[0-9A-Fa-f:.]+$/.test(candidate)) return undefined;
  return candidate;
}

/** Calls the API without session credentials. Throws only on network failure. */
export async function callBackend(request: Request, path: string, init: BackendInit = {}, token?: string): Promise<Response> {
  const headers = new Headers({ Accept: "application/json" });
  const ip = clientIp(request);
  if (ip) headers.set("X-Forwarded-For", ip);
  const agent = request.headers.get("user-agent");
  if (agent) headers.set("User-Agent", agent.slice(0, 512));
  for (const [key, value] of Object.entries(init.headers ?? {})) headers.set(key, value);
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", "Bearer " + token);

  return fetch(apiBaseUrl() + "/" + path + (init.search ?? ""), {
    method: init.method ?? "GET",
    headers,
    body: init.body,
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

type RefreshResult =
  | { kind: "ok"; tokens: TokenPair }
  | { kind: "invalid" }
  | { kind: "unavailable"; status: number; retryAfter: string | null };

const UNREACHABLE = { kind: "unavailable", status: 503, retryAfter: null } as const;

// The API rotates refresh tokens and rejects a used one with 401. Concurrent requests carrying the same
// refresh cookie share one exchange; the result stays briefly available for requests that were already in flight.
const globalRefresh = globalThis as typeof globalThis & { __bpRefresh?: Map<string, Promise<RefreshResult>> };
const refreshes = (globalRefresh.__bpRefresh ??= new Map());
const REFRESH_GRACE_MS = 30_000;

function refreshTokens(request: Request, refreshToken: string): Promise<RefreshResult> {
  const pending = refreshes.get(refreshToken);
  if (pending) return pending;
  const exchange = (async (): Promise<RefreshResult> => {
    try {
      const response = await callBackend(request, "auth/refresh", { method: "POST" }, refreshToken);
      if (response.status === 401 || response.status === 403) return { kind: "invalid" };
      if (!response.ok) {
        // Rate limits keep their status and Retry-After; anything else is a temporary outage.
        return response.status === 429
          ? { kind: "unavailable", status: 429, retryAfter: response.headers.get("retry-after") }
          : UNREACHABLE;
      }
      const body: unknown = await response.json();
      return isTokenPair(body) ? { kind: "ok", tokens: body } : UNREACHABLE;
    } catch {
      return UNREACHABLE;
    }
  })();
  refreshes.set(refreshToken, exchange);
  void exchange.finally(() => {
    setTimeout(() => refreshes.delete(refreshToken), REFRESH_GRACE_MS).unref?.();
  });
  return exchange;
}

// For these routes a 401 can mean a wrong user-supplied code or password rather than an expired access token.
const CREDENTIAL_ROUTES = /^account\/(2fa\/(verify|disable)\/\d{6}|profile\/password)$/;

/** A temporary refresh failure: the session may still be valid, so the cookies are kept. */
function refreshUnavailable(result: { status: number; retryAfter: string | null }): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (result.retryAfter && /^\d{1,6}$/.test(result.retryAfter)) headers["Retry-After"] = result.retryAfter;
  const message = result.status === 429
    ? "Too many attempts. Wait a moment and try again."
    : "The Plugi server is unavailable. Try again shortly.";
  return Response.json({ message }, { status: result.status, headers });
}

/** True when the API still accepts the access token, so a 401 was about user-supplied credentials. */
async function sessionStillValid(request: Request, token: string): Promise<boolean> {
  try {
    return (await callBackend(request, "auth/session", {}, token)).status !== 401;
  } catch {
    return true;
  }
}

/**
 * Calls the API with the session from cookies. On 401 it refreshes once, rotates both cookies, and retries.
 * Clears the cookies only when the API rejects the refresh token; temporary refresh failures (429, 5xx,
 * timeouts) return 429 or 503 and keep the cookies.
 *
 * Refreshes are de-duplicated in this process only. With several server instances, route a browser's
 * requests to one instance (sticky sessions) or concurrent refreshes may rotate the token twice and end the session.
 */
export async function callWithSession(
  request: Request,
  path: string,
  init: BackendInit = {},
  options: { publicRead?: boolean } = {},
): Promise<Response> {
  // Public reads still answer when the session cannot be refreshed right now: they fall back to an anonymous
  // request (cookies kept) instead of failing with 429/503.
  const refreshFailed = (result: { status: number; retryAfter: string | null }) =>
    options.publicRead ? callBackend(request, path, init) : Promise.resolve(refreshUnavailable(result));
  const { access, refresh, store } = await readTokens();
  const credentialRoute = CREDENTIAL_ROUTES.test(path);
  let token = access;
  let refreshed = false;

  if (!token && refresh) {
    const result = await refreshTokens(request, refresh);
    if (result.kind === "unavailable") return refreshFailed(result);
    if (result.kind === "ok") {
      storeTokens(store, result.tokens);
      token = result.tokens.accessToken;
      refreshed = true;
    } else {
      clearTokens(store);
    }
  }

  const response = await callBackend(request, path, init, token);
  if (response.status !== 401 || !token) {
    if (response.status === 401 && (access || refresh)) clearTokens(store);
    return response;
  }
  if (credentialRoute && (await sessionStillValid(request, token))) return response;
  if (refreshed || !refresh) {
    clearTokens(store);
    return response;
  }

  const result = await refreshTokens(request, refresh);
  if (result.kind === "unavailable") return refreshFailed(result);
  if (result.kind === "invalid") {
    clearTokens(store);
    return response;
  }
  storeTokens(store, result.tokens);
  const retried = await callBackend(request, path, init, result.tokens.accessToken);
  if (retried.status === 401 && !(credentialRoute && (await sessionStillValid(request, result.tokens.accessToken)))) clearTokens(store);
  return retried;
}

/** Copies an API response for the browser, keeping only safe headers. */
export async function relay(response: Response): Promise<Response> {
  const headers = new Headers({ "Cache-Control": "no-store" });
  for (const name of ["content-type", "retry-after"]) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (response.status === 204 || response.status === 304) return new Response(null, { status: response.status, headers });
  return new Response(await response.arrayBuffer(), { status: response.status, headers });
}

export function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export function unavailable(): Response {
  return jsonResponse({ message: "Cannot reach Plugi. Check your connection and try again." }, 502);
}

/** Reads a JSON response body for server-side branching, returning undefined on invalid JSON. */
export async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}
