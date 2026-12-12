"use client";

import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect } from "react";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { copy, type CopyKey } from "@/lib/i18n/messages";

const CONTROL_LABELS = [
  [".maplibregl-ctrl-attrib-button", "Toggle attribution"],
  [".maplibregl-ctrl-zoom-in", "Zoom in"],
  [".maplibregl-ctrl-zoom-out", "Zoom out"],
] as const satisfies readonly (readonly [string, CopyKey])[];

/** Update MapLibre's control labels without recreating the map or losing its camera. */
export function useMapLabels(map: MapLibreMap | undefined) {
  const { language } = useLanguage();

  useEffect(() => {
    if (!map) return;

    map.getCanvas().setAttribute("aria-label", copy(language, "Map"));
    const container = map.getContainer();
    for (const [selector, label] of CONTROL_LABELS) {
      const control = container.querySelector<HTMLElement>(selector);
      if (control) {
        control.title = copy(language, label);
        control.setAttribute("aria-label", control.title);
      }
    }
  }, [map, language]);
}
