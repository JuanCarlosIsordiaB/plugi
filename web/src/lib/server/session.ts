import { callBackend, jsonResponse, readJson, relay, unavailable, type BackendInit } from "./backend";
import { isTokenPair, readTokens, storeTokens } from "./cookies";
import { forbiddenOrigin, isSameOrigin, readJsonBody } from "./request";

/** What the browser learns about a sign-in step. Tokens are never included. */
export type SessionStepReply =
  | { signedIn: true; newAccount?: true }
  | { requiresTwoFactor: true; challengeId: string }
  | { challengeId: string };

/**
 * Sends a token-issuing auth request and converts the API reply: token pairs become httpOnly cookies,
 * challenge replies pass through, and errors keep their status and message.
 */
export async function exchange(request: Request, path: string, init: BackendInit): Promise<Response> {
  let response: Response;
  try {
    response = await callBackend(request, path, init);
  } catch {
    return unavailable();
  }
  if (!response.ok) return relay(response);

  const body = await readJson(response);
  if (isTokenPair(body)) {
    const { store } = await readTokens();
    storeTokens(store, body);
    const newAccount = (body as { newAccount?: unknown }).newAccount === true;
    const reply: SessionStepReply = newAccount ? { signedIn: true, newAccount: true } : { signedIn: true };
    return jsonResponse(reply);
  }
  if (body && typeof body === "object") {
    const { requiresTwoFactor, challengeId } = body as Record<string, unknown>;
    if (typeof challengeId === "string") {
      const reply: SessionStepReply = requiresTwoFactor === true ? { requiresTwoFactor: true, challengeId } : { challengeId };
      return jsonResponse(reply);
    }
  }
  return jsonResponse({ message: "The buscaPila server returned an unexpected response." }, 502);
}

/** Shared guard for session POST handlers: same-origin check and a parsed JSON object body. */
export async function sessionInput(request: Request): Promise<Record<string, unknown> | Response> {
  if (!isSameOrigin(request)) return forbiddenOrigin();
  const parsed = await readJsonBody(request, true);
  if (parsed instanceof Response) return parsed;
  if (!parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
    return jsonResponse({ message: "The request body must be a JSON object." }, 400);
  }
  return parsed.value as Record<string, unknown>;
}

export function invalid(message: string): Response {
  return jsonResponse({ message }, 400);
}

export function text(value: unknown, max = 1024): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}
