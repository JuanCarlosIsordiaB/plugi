import { callWithSession, jsonResponse } from "@/lib/server/backend";
import { clearTokens, readTokens } from "@/lib/server/cookies";
import { forbiddenOrigin, isSameOrigin } from "@/lib/server/request";

/** Revokes the server session when possible and always clears the session cookies. */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return forbiddenOrigin();
  const { access, refresh } = await readTokens();
  let revoked = false;
  if (access || refresh) {
    try {
      const response = await callWithSession(request, "auth/logout", { method: "POST" });
      revoked = response.ok;
    } catch {
      revoked = false;
    }
  }
  const { store } = await readTokens();
  clearTokens(store);
  return jsonResponse({ signedOut: true, revoked });
}
