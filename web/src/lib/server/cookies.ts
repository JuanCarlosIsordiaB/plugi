import { cookies } from "next/headers";
import { isProduction } from "./config";

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

// The __Host- prefix requires Secure, path=/ and no Domain, which pins the cookies to this exact origin.
export const ACCESS_COOKIE = isProduction ? "__Host-bp_at" : "bp_at";
export const REFRESH_COOKIE = isProduction ? "__Host-bp_rt" : "bp_rt";

const ACCESS_MAX_AGE = 15 * 60;
const REFRESH_MAX_AGE = 7 * 24 * 60 * 60;

const baseOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: isProduction,
  path: "/",
};

type CookieStore = Awaited<ReturnType<typeof cookies>>;

export async function readTokens(): Promise<{ access?: string; refresh?: string; store: CookieStore }> {
  const store = await cookies();
  return {
    access: store.get(ACCESS_COOKIE)?.value || undefined,
    refresh: store.get(REFRESH_COOKIE)?.value || undefined,
    store,
  };
}

export function isTokenPair(value: unknown): value is TokenPair {
  if (!value || typeof value !== "object") return false;
  const { accessToken, refreshToken } = value as Record<string, unknown>;
  return typeof accessToken === "string" && accessToken.length > 0 && accessToken.length <= 512
    && typeof refreshToken === "string" && refreshToken.length > 0 && refreshToken.length <= 512;
}

export function storeTokens(store: CookieStore, tokens: TokenPair): void {
  store.set(ACCESS_COOKIE, tokens.accessToken, { ...baseOptions, maxAge: ACCESS_MAX_AGE });
  store.set(REFRESH_COOKIE, tokens.refreshToken, { ...baseOptions, maxAge: REFRESH_MAX_AGE });
}

export function clearTokens(store: CookieStore): void {
  store.set(ACCESS_COOKIE, "", { ...baseOptions, maxAge: 0 });
  store.set(REFRESH_COOKIE, "", { ...baseOptions, maxAge: 0 });
}
