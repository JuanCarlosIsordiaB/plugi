"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface Position {
  latitude: number;
  longitude: number;
}

interface LocationState {
  position: Position | null;
  locating: boolean;
  message: string | null;
}

/** Browser port of MapLocation (StationMapView.swift): one-shot fix with a 12-second timeout. */
export function useGeolocation(onLocated?: (position: Position) => void) {
  const [state, setState] = useState<LocationState>({ position: null, locating: false, message: null });
  const busy = useRef(false);
  const located = useRef(onLocated);
  useEffect(() => {
    located.current = onLocated;
  }, [onLocated]);

  const locate = useCallback(() => {
    if (busy.current) return;
    if (typeof navigator === "undefined" || !("geolocation" in navigator) || !window.isSecureContext) {
      setState((previous) => ({ ...previous, message: "Location is unavailable in this browser. Move the map to choose an area." }));
      return;
    }
    busy.current = true;
    setState((previous) => ({ ...previous, locating: true, message: null }));
    navigator.geolocation.getCurrentPosition(
      (result) => {
        busy.current = false;
        const position = { latitude: result.coords.latitude, longitude: result.coords.longitude };
        setState({ position, locating: false, message: null });
        located.current?.(position);
      },
      (error) => {
        busy.current = false;
        const message = error.code === error.PERMISSION_DENIED
          ? "Location access is off. Allow it in your browser settings or move the map."
          : error.code === error.TIMEOUT
            ? "Location timed out. Try again or move the map."
            : "Your location is unavailable. Try again or move the map.";
        setState((previous) => ({
          position: error.code === error.PERMISSION_DENIED ? null : previous.position,
          locating: false,
          message,
        }));
      },
      { enableHighAccuracy: false, timeout: 12_000, maximumAge: 60_000 },
    );
  }, []);

  return { ...state, locate };
}
