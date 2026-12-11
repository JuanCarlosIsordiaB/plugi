"use client";

import { useMapLabels } from "@/hooks/useMapLabels";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import { MapMarker, type MapHandle } from "@/components/home/MapMarker";
import { applyPalette, loadMapLibre, mapStyleUrl } from "@/components/home/mapStyle";
import { Sheet } from "@/components/ui/Sheet";
import { MapError } from "@/components/ui/controls";
import styles from "@/components/community/community.module.css";

// The iOS picker opens on San Luis Potosí with a 12 km span when no coordinate is typed yet.
const FALLBACK: [number, number] = [-100.97, 22.15];

interface LocationPickerProps {
  open: boolean;
  initial: [number, number] | null;
  onClose: () => void;
  onPick: (longitude: number, latitude: number) => void;
}

/** Port of ProposalLocationView: tap the map to choose the station location. */
export function LocationPicker({ open, initial, onClose, onPick }: LocationPickerProps) {
  const { t } = useLanguage();
  const [selected, setSelected] = useState<[number, number] | null>(null);
  return (
    <Sheet
      open={open}
      title={t("Station location")}
      onClose={() => {
        setSelected(null);
        onClose();
      }}
      action={(
        <button
          type="button"
          className={styles.inlineButton}
          style={{ fontWeight: 600, padding: "0 12px", alignSelf: "center" }}
          disabled={!selected}
          onClick={() => {
            if (!selected) return;
            onPick(selected[0], selected[1]);
            setSelected(null);
          }}
        >
          {t("Use location")}
        </button>
      )}
    >
      {open && <PickerMap initial={initial ?? FALLBACK} selected={selected} onSelect={setSelected} />}
    </Sheet>
  );
}

function PickerMap({ initial, selected, onSelect }: { initial: [number, number]; selected: [number, number] | null; onSelect: (value: [number, number]) => void }) {
  const { t } = useLanguage();
  const container = useRef<HTMLDivElement>(null);
  const [handle, setHandle] = useState<MapHandle | null>(null);
  useMapLabels(handle?.map);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const select = useRef(onSelect);
  const [longitude, latitude] = initial;

  useEffect(() => {
    select.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let disposed = false;
    let created: MapHandle["map"] | undefined;
    loadMapLibre().then((lib) => {
      if (disposed) return;
      const map = new lib.Map({
        container: element,
        style: mapStyleUrl(),
        center: [longitude, latitude],
        zoom: 12,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
      created = map;
      map.addControl(new lib.AttributionControl({ compact: true }), "top-right");
      map.addControl(new lib.NavigationControl({ showCompass: false }), "top-left");
      map.touchZoomRotate.disableRotation();
      map.on("style.load", () => applyPalette(map));
      map.on("click", (event) => select.current([event.lngLat.lng, event.lngLat.lat]));
      map.on("error", (event) => {
        // A style or tile failure before the first load leaves a blank map.
        if (!map.loaded() && event.error && !disposed) setFailed(true);
      });
      map.on("load", () => {
        if (disposed) return;
        // Start with the attribution collapsed to its info button so it does not cover the zoom controls.
        element.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
        setHandle({ lib, map });
      });
    }).catch(() => {
      if (!disposed) setFailed(true);
    });
    return () => {
      disposed = true;
      created?.remove();
      setHandle(null);
    };
  }, [longitude, latitude, attempt]);

  return (
    <div className={styles.picker}>
      <div ref={container} className={styles.pickerCanvas} role="application" aria-label={t("Map. Click to choose the station location. Use the arrow keys to pan.")} />
      {handle && selected && (
        <MapMarker handle={handle} coordinate={selected}>
          <span className={styles.pickerPin} role="img" aria-label={t("Station location")}><span /></span>
        </MapMarker>
      )}
      {failed && (
        <div style={{ position: "absolute", inset: 0, zIndex: 3, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <MapError message={t("The map could not load.")} onRetry={() => { setFailed(false); setAttempt((value) => value + 1); }} />
        </div>
      )}
      <div className={styles.pickerHint}>
        <span>{selected ? `${selected[1].toFixed(5)}, ${selected[0].toFixed(5)}` : t("Tap the map to choose a location.")}</span>
        {handle && (
          <button
            type="button"
            className={styles.inlineButton}
            style={{ display: "block", margin: "2px auto 0", minHeight: 36, alignSelf: "center" }}
            onClick={() => {
              const center = handle.map.getCenter();
              onSelect([center.lng, center.lat]);
            }}
          >
            {t("Use the map center")}
          </button>
        )}
      </div>
    </div>
  );
}
