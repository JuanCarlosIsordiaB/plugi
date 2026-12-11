// Browser access to the same-origin BFF routes under /api. Session tokens live in httpOnly cookies.

import { feedbackCopy, hasTranslatedCopy, type CopyKey, type Language } from "./i18n/messages";

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

export const NETWORK_MESSAGE = "Cannot reach Plugi. Check your connection and try again.";

const REQUEST_FAILED = "The request could not be completed. Try again.";

function fallbackMessage(status: number): CopyKey {
  if (status === 401) return "Sign in again to continue.";
  if (status === 403) return "You don't have access to this action.";
  if (status === 404) return "This item is no longer available.";
  if (status === 429) return "Too many attempts. Wait a moment and try again.";
  if (status >= 500) return "The Plugi server is unavailable. Try again shortly.";
  return REQUEST_FAILED;
}

function messageFrom(body: unknown): string | undefined {
  if (!body || typeof body !== "object") return undefined;
  const { message } = body as { message?: unknown };
  if (typeof message === "string" && message.trim()) return message;
  if (Array.isArray(message)) {
    const parts = message.filter((part): part is string => typeof part === "string");
    if (parts.length) return parts.join("\n");
  }
  return undefined;
}

export interface ApiInit {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/** Calls /api/<path>. Resolves with parsed JSON, plain text, or undefined for empty replies. */
export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json", ...init.headers };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  let response: Response;
  try {
    response = await fetch("/api/" + path.replace(/^\/+/, ""), {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      credentials: "same-origin",
      cache: "no-store",
      signal: init.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, NETWORK_MESSAGE);
  }

  const raw = await response.text();
  let body: unknown = raw || undefined;
  if (raw && (response.headers.get("content-type") ?? "").includes("json")) {
    try {
      body = JSON.parse(raw);
    } catch {
      body = undefined;
    }
  }
  if (!response.ok) throw new ApiError(response.status, messageFrom(body) ?? fallbackMessage(response.status));
  return body as T;
}

export type FeedbackMessage = string | ApiError;

/** Retain API details until rendering so an open error can follow a language change. */
export function errorFeedback(error: unknown): FeedbackMessage {
  return error instanceof ApiError ? error : REQUEST_FAILED;
}

export function formatFeedback(language: Language, feedback: FeedbackMessage): string {
  if (typeof feedback === "string") return feedbackCopy(language, feedback);
  if (language === "en") return feedback.message;

  const lines = feedback.message.split("\n");
  const known = lines.filter(hasTranslatedCopy);
  if (known.length < lines.length) known.push(fallbackMessage(feedback.status));
  return feedbackCopy(language, known.join("\n"));
}

export function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

// Placeholder origin for resolving return paths; any result on another origin is rejected.
const RETURN_BASE = "https://return.plugi.invalid";

/**
 * Accepts only same-origin paths as post-sign-in destinations. Rejects control characters, whitespace
 * and backslashes (URL parsers strip or reinterpret them, e.g. "/\t/evil.example"), anything that
 * resolves to another origin, and the BFF's /api routes. Returns the normalized path, query and fragment.
 */
export function safeReturnPath(raw: string | null | undefined, fallback = "/"): string {
  if (!raw || raw.length > 512 || !raw.startsWith("/")) return fallback;
  if (/[\u0000-\u0020\u007f-\u009f\\]/.test(raw)) return fallback;
  // `new URL` rather than `URL.parse`: the latter is missing in Safari < 18 and is not polyfilled by Next.
  let url: URL;
  try {
    url = new URL(raw, RETURN_BASE);
  } catch {
    return fallback;
  }
  if (url.origin !== RETURN_BASE) return fallback;
  const path = url.pathname + url.search + url.hash;
  if (!path.startsWith("/") || path.startsWith("//") || /^\/api(?:\/|$)/i.test(url.pathname)) return fallback;
  return path;
}
