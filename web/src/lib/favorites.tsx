"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "./client";
import { useSession } from "./session";

interface FavoritesValue {
  ids: ReadonlySet<string>;
  isFavorite: (id: string) => boolean;
  /** Optimistically toggles a saved station; reverts and rethrows on failure. */
  toggle: (id: string) => Promise<void>;
}

const FavoritesContext = createContext<FavoritesValue | null>(null);
const EMPTY: ReadonlySet<string> = new Set();

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const { status, session } = useSession();
  const userId = status === "signedIn" ? session?.user.id : undefined;
  const [loaded, setLoaded] = useState<{ userId: string; ids: ReadonlySet<string> } | null>(null);
  const userRef = useRef(userId);
  useEffect(() => {
    userRef.current = userId;
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    api<{ id: string }[]>("stations/favorites", { signal: controller.signal })
      .then((list) => setLoaded({ userId, ids: new Set(list.map((item) => item.id)) }))
      .catch(() => {});
    return () => controller.abort();
  }, [userId]);

  const ids = userId && loaded?.userId === userId ? loaded.ids : EMPTY;

  const update = useCallback((owner: string, change: (next: Set<string>) => void) => {
    setLoaded((previous) => {
      const next = new Set(previous?.userId === owner ? previous.ids : []);
      change(next);
      return { userId: owner, ids: next };
    });
  }, []);

  const toggle = useCallback(async (id: string) => {
    const owner = userRef.current;
    if (!owner) return;
    const wasFavorite = ids.has(id);
    update(owner, (next) => (wasFavorite ? next.delete(id) : next.add(id)));
    try {
      await api("stations/" + id + "/favorite", { method: wasFavorite ? "DELETE" : "POST" });
    } catch (error) {
      update(owner, (next) => (wasFavorite ? next.add(id) : next.delete(id)));
      throw error;
    }
  }, [ids, update]);

  const value = useMemo(() => ({ ids, isFavorite: (id: string) => ids.has(id), toggle }), [ids, toggle]);
  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>;
}

export function useFavorites(): FavoritesValue {
  const value = useContext(FavoritesContext);
  if (!value) throw new Error("useFavorites must be used inside FavoritesProvider.");
  return value;
}
