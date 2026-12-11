"use client";

import { useMapLabels } from "@/hooks/useMapLabels";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { Map as MapIcon, Zap } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cx } from "@/lib/cx";
import { chargerCoordinate, type Charger } from "@/lib/stations";
import { MapMarker, type MapHandle } from "./MapMarker";
import { applyPalette, loadMapLibre, mapStyleUrl } from "./mapStyle";
import styles from "./home.module.css";

interface ChargerMapProps {
  name: string;
  latitude: number;
  longitude: number;
  chargers: Charger[] | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const SPAN = 0.008;

function openInMaps(name: string, latitude: number, longitude: number) {
  const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
  const query = encodeURIComponent(name);
  const url = apple
    ? `https://maps.apple.com/?ll=${latitude},${longitude}&q=${query}`
    : `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
  window.open(url, "_blank", "noopener,noreferrer");
}

/** The 240-point station map from StationDetailView.chargerMap, with numbered charger pins. */
export function ChargerMap({ name, latitude, longitude, chargers, selectedId, onSelect }: ChargerMapProps) {
  const { t } = useLanguage();
  const container = useRef<HTMLDivElement>(null);
  const [handle, setHandle] = useState<MapHandle | null>(null);
  useMapLabels(handle?.map);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let disposed = false;
    let created: MapHandle["map"] | undefined;
    loadMapLibre().then((lib) => {
      if (disposed) return;
      const half = SPAN / 2;
      const map = new lib.Map({
        container: element,
        style: mapStyleUrl(),
        bounds: [[longitude - half, latitude - half], [longitude + half, latitude + half]],
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
      created = map;
      // "Open in Maps" sits bottom-right like the iOS overlay, so attribution moves to the left.
      map.addControl(new lib.AttributionControl({ compact: true }), "bottom-left");
      map.touchZoomRotate.disableRotation();
      map.on("style.load", () => applyPalette(map));
      map.on("load", () => {
        if (disposed) return;
        element.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
        setHandle({ lib, map });
      });
    }).catch(() => {});
    return () => {
      disposed = true;
      created?.remove();
    };
  }, [latitude, longitude]);

  const mapped = (chargers ?? []).map((charger, index) => ({ charger, index, coordinate: chargerCoordinate(charger) }))
    .filter((item): item is { charger: Charger; index: number; coordinate: [number, number] } => !!item.coordinate);

  return (
    <div className={styles.chargerMap}>
      <div ref={container} className={styles.chargerMapCanvas} role="region" aria-label={t("Charger map")} />
      {handle && mapped.length === 0 && (
        <MapMarker handle={handle} coordinate={[longitude, latitude]}>
          <span className={cx(styles.balloon, styles.balloonAvailable)} role="img" aria-label={name}>
            <Zap size={13} fill="currentColor" strokeWidth={0} aria-hidden />
          </span>
        </MapMarker>
      )}
      {handle && mapped.map(({ charger, index, coordinate }) => (
        <MapMarker key={charger.id} handle={handle} coordinate={coordinate} zIndex={selectedId === charger.id ? 2 : 1}>
          <button
            type="button"
            className={cx(styles.balloon, charger.status === "available" && styles.balloonAvailable, selectedId === charger.id && styles.balloonSelected)}
            onClick={() => onSelect(charger.id)}
            aria-label={`${index + 1} · ${charger.label}`}
            aria-pressed={selectedId === charger.id}
          >
            {index + 1}
          </button>
        </MapMarker>
      ))}
      <button type="button" className={styles.openInMaps} onClick={() => openInMaps(name, latitude, longitude)}>
        <MapIcon size={13} strokeWidth={2.4} aria-hidden />
        {t("Open in Maps")}
      </button>
    </div>
  );
}
