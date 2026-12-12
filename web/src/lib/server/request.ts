import { jsonResponse } from "./backend";
import { trustedProxyHops } from "./config";

const MAX_BODY_BYTES = 64 * 1024;

/**
 * CSRF guard for state-changing requests. Browsers send Sec-Fetch-Site on every fetch; older clients
 * fall back to comparing Origin with the Host the request was sent to.
 */
export function isSameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("origin");
  // X-Forwarded-Host is client-controlled unless a trusted proxy sets it (see trustedProxyHops).
  const forwardedHost = trustedProxyHops() > 0 ? request.headers.get("x-forwarded-host")?.split(",").at(-1)?.trim() : undefined;
  const host = forwardedHost || request.headers.get("host");
  if (!origin || !host) return false;
  return URL.parse(origin)?.host === host;
}

export function forbiddenOrigin(): Response {
  return jsonResponse({ message: "This request must come from the Plugi web app." }, 403);
}

/** Reads the body as text, stopping as soon as it exceeds the limit. Undefined means it is too large. */
async function readLimitedText(request: Request): Promise<string | undefined> {
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return undefined;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    bytes += chunk.value.byteLength;
    if (bytes > MAX_BODY_BYTES) {
      await reader.cancel();
      return undefined;
    }
    text += decoder.decode(chunk.value, { stream: true });
  }
  return text + decoder.decode();
}

/**
 * Reads a JSON request body as text. Returns a Response describing the problem when the body is
 * missing a JSON content type, too large, or not valid JSON.
 */
export async function readJsonBody(request: Request, required: boolean): Promise<{ text?: string; value?: unknown } | Response> {
  const text = await readLimitedText(request);
  if (text === undefined) return jsonResponse({ message: "The request body is too large." }, 413);
  if (!text) {
    return required ? jsonResponse({ message: "A JSON request body is required." }, 400) : {};
  }
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type)) return jsonResponse({ message: "Send the request body as JSON." }, 415);
  try {
    return { text, value: JSON.parse(text) as unknown };
  } catch {
    return jsonResponse({ message: "The request body is not valid JSON." }, 400);
  }
}

const CHALLENGE_ID = /^[0-9a-fA-F-]{8,64}$/;

export function validChallengeId(value: unknown): value is string {
  return typeof value === "string" && CHALLENGE_ID.test(value);
}

export function validCode(value: unknown): value is string {
  return typeof value === "string" && /^\d{6}$/.test(value);
}
