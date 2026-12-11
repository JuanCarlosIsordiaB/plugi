import { validChallengeId, validCode } from "@/lib/server/request";
import { exchange, invalid, sessionInput } from "@/lib/server/session";

export async function POST(request: Request): Promise<Response> {
  const input = await sessionInput(request);
  if (input instanceof Response) return input;
  const { code, challengeId } = input;
  if (!validCode(code)) return invalid("Enter the six-digit code.");
  if (!validChallengeId(challengeId)) return invalid("The verification session is invalid. Sign in again.");
  return exchange(request, "auth/2fa/sign-in/" + code, { method: "POST", headers: { "x-challenge-id": challengeId } });
}
