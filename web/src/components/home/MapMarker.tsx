"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import type { Map as MapLibreMap, Marker } from "maplibre-gl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export interface MapHandle {
  lib: typeof import("maplibre-gl");
  map: MapLibreMap;
}

interface MapMarkerProps {
  handle: MapHandle;
  coordinate: [number, number];
  anchor?: "bottom" | "center";
  zIndex?: number;
  children: ReactNode;
}

/** Renders React content inside a MapLibre HTML marker. */
export function MapMarker({ handle, coordinate, anchor = "bottom", zIndex = 0, children }: MapMarkerProps) {
  const { t } = useLanguage();
  const [element] = useState(() => document.createElement("div"));
  const marker = useRef<Marker | null>(null);
  const [longitude, latitude] = coordinate;

  useEffect(() => {
    const created = new handle.lib.Marker({ element, anchor }).setLngLat([longitude, latitude]).addTo(handle.map);
    marker.current = created;
    return () => {
      created.remove();
      marker.current = null;
    };
    // The marker is created once per element; position changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, element, anchor]);

  useEffect(() => {
    marker.current?.setLngLat([longitude, latitude]);
  }, [longitude, latitude]);

  useEffect(() => {
    const target = marker.current?.getElement();
    if (target) target.style.zIndex = String(zIndex);
  }, [zIndex, handle]);

  const label = t("Map marker");
  useEffect(() => {
    element.setAttribute("aria-label", label);
  }, [element, label]);

  return createPortal(children, element);
}
