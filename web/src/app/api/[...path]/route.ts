import type { NextRequest } from "next/server";
import { matchRoute } from "@/lib/server/allowlist";
import { callBackend, callWithSession, jsonResponse, relay, unavailable } from "@/lib/server/backend";
import { clearTokens, readTokens } from "@/lib/server/cookies";
import { forbiddenOrigin, isSameOrigin, readJsonBody, validChallengeId } from "@/lib/server/request";

type Context = RouteContext<"/api/[...path]">;

async function proxy(request: NextRequest, context: Context): Promise<Response> {
  const method = request.method.toUpperCase();
  const { path: segments } = await context.params;
  const match = matchRoute(segments, method);
  if (match === "not-found") return jsonResponse({ message: "Not found." }, 404);
  if (match === "method") return jsonResponse({ message: "Method not allowed." }, 405);

  const mutating = method !== "GET";
  if (mutating && !isSameOrigin(request)) return forbiddenOrigin();

  const { path, rule } = match;
  const headers: Record<string, string> = {};
  if (rule.challenge) {
    const challenge = request.headers.get("x-challenge-id");
    if (challenge !== null) {
      if (!validChallengeId(challenge)) return jsonResponse({ message: "The verification session is invalid." }, 400);
      headers["x-challenge-id"] = challenge;
    }
  }

  let body: string | undefined;
  if (mutating) {
    const parsed = await readJsonBody(request, false);
    if (parsed instanceof Response) return parsed;
    body = parsed.text;
  }

  const search = request.nextUrl.search;
  if (search.length > 1024) return jsonResponse({ message: "The request query is too long." }, 414);
  const init = { method, body, headers, search };
  try {
    const response = rule.session ? await callWithSession(request, path, init, { publicRead: rule.publicRead }) : await callBackend(request, path, init);
    if (response.ok && rule.endsSession) {
      const { store } = await readTokens();
      clearTokens(store);
    }
    return await relay(response);
  } catch {
    return unavailable();
  }
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const DELETE = proxy;
