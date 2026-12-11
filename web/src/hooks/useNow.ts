"use client";

import { useSyncExternalStore } from "react";

// One shared clock for every countdown on screen, so hundreds of pins do not each run a timer.
const listeners = new Set<() => void>();
const hasWindow = typeof window !== "undefined";
let monotonic = hasWindow ? performance.now() : 0;
let wall = hasWindow ? Date.now() : 0;
let timer: ReturnType<typeof setInterval> | undefined;

function tick() {
  monotonic = performance.now();
  wall = Date.now();
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    tick();
    timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = undefined;
      document.removeEventListener("visibilitychange", tick);
    }
  };
}

const zero = () => 0;

/** performance.now(), updated once per second while any component is subscribed. 0 during server rendering. */
export function useNow(): number {
  return useSyncExternalStore(subscribe, () => monotonic, zero);
}

/** Date.now(), updated once per second. 0 during server rendering. */
export function useWallClock(): number {
  return useSyncExternalStore(subscribe, () => wall, zero);
}
