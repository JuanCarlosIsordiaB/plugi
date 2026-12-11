"use client";

import { useCallback, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
/** Values set in this tab; keeps the flag working when localStorage is unavailable. */
const memory = new Map<string, boolean>();

function read(key: string): boolean {
  const local = memory.get(key);
  if (local !== undefined) return local;
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

/**
 * A boolean preference persisted in localStorage. The server snapshot is always false, so the stored value is
 * applied right after hydration without a mismatch.
 */
export function useStoredFlag(key: string): [boolean, (value: boolean) => void] {
  const subscribe = useCallback((listener: () => void) => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key && event.key !== null) return;
      memory.delete(key);
      listener();
    };
    listeners.add(listener);
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  }, [key]);

  const value = useSyncExternalStore(subscribe, () => read(key), () => false);

  const set = useCallback((next: boolean) => {
    memory.set(key, next);
    try {
      if (next) window.localStorage.setItem(key, "1");
      else window.localStorage.removeItem(key);
    } catch {
      // Storage can be unavailable (private mode, quota); the preference then lasts until reload.
    }
    listeners.forEach((listener) => listener());
  }, [key]);

  return [value, set];
}
