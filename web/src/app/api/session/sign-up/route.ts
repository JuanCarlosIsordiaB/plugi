import { exchange, invalid, sessionInput, text } from "@/lib/server/session";

export async function POST(request: Request): Promise<Response> {
  const input = await sessionInput(request);
  if (input instanceof Response) return input;
  const { name, email, password } = input;
  if (!text(name, 256) || !text(email, 320) || !text(password, 1024)) return invalid("Enter your name, email, and password.");
  return exchange(request, "auth/sign-up", { method: "POST", body: JSON.stringify({ name, email, password }) });
}
