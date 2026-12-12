"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { ApiError, errorFeedback, type FeedbackMessage } from "@/lib/client";
import { useSession } from "@/lib/session";

interface AdminAccess {
  denied: boolean;
  /** Turns a failed call into feedback. A 403 marks the whole area as forbidden and returns null. */
  failure: (reason: unknown) => FeedbackMessage | null;
  /** Clears the forbidden state so the screen asks the API again. */
  retry: () => void;
}

const AccessContext = createContext<AdminAccess | null>(null);

/** Remembers which account the API refused, so switching accounts starts clean. */
export function AdminAccessProvider({ children }: { children: ReactNode }) {
  const { status, session, refresh } = useSession();
  const userId = session?.user.id ?? null;
  const [deniedUser, setDeniedUser] = useState<string | null>(null);

  const failure = useCallback((reason: unknown) => {
    if (reason instanceof ApiError && reason.status === 403) {
      setDeniedUser(userId);
      return null;
    }
    // The session ended: checking it again makes AccountGate hide the data and open sign in.
    if (reason instanceof ApiError && reason.status === 401) void refresh();
    return errorFeedback(reason);
  }, [userId, refresh]);
  const retry = useCallback(() => setDeniedUser(null), []);

  const denied = status === "signedIn" && userId !== null && deniedUser === userId;
  const value = useMemo(() => ({ denied, failure, retry }), [denied, failure, retry]);
  return <AccessContext.Provider value={value}>{children}</AccessContext.Provider>;
}

export function useAdminAccess(): AdminAccess {
  const value = useContext(AccessContext);
  if (!value) throw new Error("useAdminAccess must be used inside AdminAccessProvider.");
  return value;
}
