"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError, errorFeedback, type FeedbackMessage } from "./client";

export interface AccountProfile {
  id: string;
  name: string;
  email: string;
  lastName: string | null;
  avatar: string | null;
  country: string | null;
  language: string | null;
  twoFactorEnabled: boolean;
  canChangePassword?: boolean;
  /** Only decides whether the Administration entry is shown; the API checks the role on every admin request. */
  isAdmin?: boolean;
}

export interface CurrentSession {
  id: string;
  createdAt: string;
  lastUsedAt: string;
  user: AccountProfile;
}

export type SessionStatus = "loading" | "signedIn" | "signedOut";

interface SessionValue {
  status: SessionStatus;
  session: CurrentSession | null;
  /** Message when the session could not be checked (for example, the API is unreachable). */
  error: FeedbackMessage | null;
  refresh: () => Promise<SessionStatus>;
  signOut: () => Promise<void>;
  /** Marks the session as ended locally after a server call revoked it. */
  ended: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

type SessionCheck =
  | { kind: "signedIn"; session: CurrentSession }
  | { kind: "signedOut" }
  | { kind: "unknown"; message: FeedbackMessage };

async function checkSession(): Promise<SessionCheck> {
  try {
    return { kind: "signedIn", session: await api<CurrentSession>("auth/session") };
  } catch (reason) {
    if (reason instanceof ApiError && (reason.status === 401 || reason.status === 403)) return { kind: "signedOut" };
    return { kind: "unknown", message: errorFeedback(reason) };
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [session, setSession] = useState<CurrentSession | null>(null);
  const [error, setError] = useState<FeedbackMessage | null>(null);
  const generation = useRef(0);
  const statusRef = useRef<SessionStatus>("loading");
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const apply = useCallback((result: SessionCheck, attempt: number): SessionStatus => {
    if (attempt !== generation.current) return statusRef.current;
    if (result.kind === "signedIn") {
      setSession(result.session);
      setStatus("signedIn");
      setError(null);
      return "signedIn";
    }
    if (result.kind === "signedOut") {
      setSession(null);
      setStatus("signedOut");
      setError(null);
      return "signedOut";
    }
    // Keep a known session on connectivity failures; protected screens can retry.
    setError(result.message);
    const next: SessionStatus = statusRef.current === "signedIn" ? "signedIn" : "signedOut";
    setStatus(next);
    return next;
  }, []);

  const refresh = useCallback(async (): Promise<SessionStatus> => {
    const attempt = ++generation.current;
    return apply(await checkSession(), attempt);
  }, [apply]);

  const ended = useCallback(() => {
    generation.current++;
    setSession(null);
    setStatus("signedOut");
  }, []);

  const signOut = useCallback(async () => {
    await api("session/logout", { method: "POST" });
    ended();
  }, [ended]);

  useEffect(() => {
    const attempt = ++generation.current;
    void checkSession().then((result) => apply(result, attempt));
    function onVisible() {
      if (document.visibilityState === "visible") void refresh();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [apply, refresh]);

  const value = useMemo(() => ({ status, session, error, refresh, signOut, ended }), [status, session, error, refresh, signOut, ended]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside SessionProvider.");
  return value;
}
