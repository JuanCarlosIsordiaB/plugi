"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage, isAbort } from "@/lib/client";
import type { AccountProfile } from "@/lib/session";

/** Loads GET /account/profile with retry support. */
export function useProfile() {
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<AccountProfile>("account/profile", { signal: controller.signal })
      .then((result) => {
        setProfile(result);
        setError(null);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setError(errorMessage(reason));
      });
    return () => controller.abort();
  }, [attempt]);

  const reload = useCallback(() => {
    setError(null);
    setAttempt((value) => value + 1);
  }, []);

  return { profile, setProfile, error, reload };
}
