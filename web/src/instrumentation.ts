import { assertProxyHops } from "@/lib/server/config";

/** Runs once when the server starts, before it accepts requests. */
export function register() {
  if (process.env.NODE_ENV === "production") assertProxyHops();
}
