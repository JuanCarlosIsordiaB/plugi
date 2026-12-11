import { exchange, invalid, sessionInput, text } from "@/lib/server/session";

export async function POST(request: Request): Promise<Response> {
  const input = await sessionInput(request);
  if (input instanceof Response) return input;
  const { email, password } = input;
  if (!text(email, 320) || !text(password, 1024)) return invalid("Enter your email and password.");
  return exchange(request, "auth/sign-in", { method: "POST", body: JSON.stringify({ email, password }) });
}
