import { validChallengeId } from "@/lib/server/request";
import { exchange, invalid, sessionInput, text } from "@/lib/server/session";

/** Signs in with the one-time recovery code, which also turns two-factor authentication off. */
export async function POST(request: Request): Promise<Response> {
  const input = await sessionInput(request);
  if (input instanceof Response) return input;
  const { code, challengeId } = input;
  if (!text(code, 64)) return invalid("Enter your recovery code.");
  if (!validChallengeId(challengeId)) return invalid("The verification session is invalid. Sign in again.");
  return exchange(request, "auth/2fa/recover", {
    method: "POST",
    headers: { "x-challenge-id": challengeId },
    body: JSON.stringify({ code }),
  });
}
