import { exchange, invalid, sessionInput, text } from "@/lib/server/session";

export async function POST(request: Request): Promise<Response> {
  const input = await sessionInput(request);
  if (input instanceof Response) return input;
  const { identityToken } = input;
  if (!text(identityToken, 16384)) return invalid("Google sign-in did not return a credential. Try again.");
  return exchange(request, "auth/providers/google", { method: "POST", body: JSON.stringify({ identityToken }) });
}
