"use client";

import { useMapLabels } from "@/hooks/useMapLabels";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { Position } from "@/hooks/useGeolocation";
import type { PinGroup, Viewport } from "@/lib/stations";
import { MapMarker, type MapHandle } from "./MapMarker";
import { applyPalette, loadMapLibre, mapStyleUrl } from "./mapStyle";
import { PinLabel } from "./PinLabel";
import styles from "./home.module.css";

export interface MapRegionChange {
  viewport: Viewport;
  centerLatitude: number;
  longitudeDelta: number;
  width: number;
  moved: boolean;
}

export interface StationMapApi {
  /** Zooms toward a coordinate, scaling the visible span by factor (0.3 = closer). */
  zoom: (center: [number, number], factor: number) => void;
  /** Shows a square span (in degrees) around a coordinate; waits for the map when it is still loading. */
  show: (center: [number, number], span: number) => void;
}

interface StationMapProps {
  ref?: Ref<StationMapApi>;
  initialViewport: Viewport;
  groups: PinGroup[];
  selectedId: string | null;
  includeChargers: boolean;
  receivedAt: number;
  userPosition: Position | null;
  reduceMotion: boolean;
  /** Height in px hidden behind the bottom drawer; the camera and reported viewport exclude it. */
  bottomInset: number;
  onRegionChange: (change: MapRegionChange) => void;
  onSelect: (group: PinGroup) => void;
}

type Bounds = [[number, number], [number, number]];

const round = (value: number) => Math.round(value * 1e6) / 1e6;

export function StationMap(props: StationMapProps) {
  const { t } = useLanguage();
  const { ref, initialViewport, groups, selectedId, includeChargers, receivedAt, userPosition, reduceMotion, bottomInset, onRegionChange, onSelect } = props;
  const container = useRef<HTMLDivElement>(null);
  const [handle, setHandle] = useState<MapHandle | null>(null);
  useMapLabels(handle?.map);
  const [failed, setFailed] = useState(false);
  const pendingBounds = useRef<Bounds | null>(null);
  const lastCenter = useRef<[number, number] | null>(null);
  const motion = useRef(reduceMotion);
  useEffect(() => {
    motion.current = reduceMotion;
  }, [reduceMotion]);

  const emitRegion = useEffectEvent((map: MapHandle["map"]) => {
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    // Only report the area above the drawer; rotation is disabled, so two corners define the bounds.
    const southWest = map.unproject([0, Math.max(0, height - (map.getPadding().bottom ?? 0))]);
    const northEast = map.unproject([width, 0]);
    const bounds = {
      getSouth: () => southWest.lat,
      getWest: () => southWest.lng,
      getNorth: () => northEast.lat,
      getEast: () => northEast.lng,
    };
    const center = map.getCenter();
    let longitudeDelta = bounds.getEast() - bounds.getWest();
    if (longitudeDelta <= 0) longitudeDelta += 360;
    const wraps = longitudeDelta >= 360;
    const wrap = (value: number) => ((((value + 180) % 360) + 360) % 360) - 180;
    const viewport: Viewport = {
      south: round(Math.max(-90, bounds.getSouth())),
      west: wraps ? -180 : round(wrap(bounds.getWest())),
      north: round(Math.min(90, bounds.getNorth())),
      east: wraps ? 180 : round(wrap(bounds.getEast())),
    };
    const previous = lastCenter.current;
    const moved = !previous || Math.abs(previous[0] - center.lng) > 0.00001 || Math.abs(previous[1] - center.lat) > 0.00001;
    lastCenter.current = [center.lng, center.lat];
    onRegionChange({ viewport, centerLatitude: center.lat, longitudeDelta: Math.min(360, longitudeDelta), width, moved });
  });

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let disposed = false;
    let created: MapHandle["map"] | undefined;
    loadMapLibre().then((lib) => {
      if (disposed) return;
      const { south, west, north, east } = initialViewport;
      const map = new lib.Map({
        container: element,
        style: mapStyleUrl(),
        bounds: [[west, south], [east, north]],
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        maxPitch: 0,
      });
      created = map;
      map.touchZoomRotate.disableRotation();
      map.keyboard.disableRotation();
      map.on("style.load", () => applyPalette(map));
      let ready = false;
      map.on("load", () => {
        if (disposed) return;
        ready = true;
        // Start with the compact attribution collapsed to its info button, like the iOS "Legal" link.
        element.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
        setHandle({ lib, map });
        if (pendingBounds.current) map.fitBounds(pendingBounds.current, { duration: 0, padding: 0 });
        pendingBounds.current = null;
        emitRegion(map);
      });
      map.on("moveend", () => {
        if (ready) emitRegion(map);
      });
      map.on("error", () => {
        // A style failure before the first load leaves a blank map; the station list keeps working.
        if (!ready && !disposed) setFailed(true);
      });
    }).catch(() => setFailed(true));
    return () => {
      disposed = true;
      created?.remove();
      setHandle(null);
    };
    // The map is created once; later viewport changes come from the user or the imperative API.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = handle?.map;
    if (!map || map.getPadding().bottom === bottomInset) return;
    // Keeps the center in the visible area, like resizing the map above the drawer did.
    map.jumpTo({ padding: { top: 0, right: 0, bottom: bottomInset, left: 0 } });
  }, [handle, bottomInset]);

  useImperativeHandle(ref, () => ({
    zoom(center, factor) {
      const map = handle?.map;
      if (!map) return;
      const zoom = Math.min(map.getMaxZoom(), map.getZoom() + Math.log2(1 / factor));
      map.easeTo({ center, zoom, duration: motion.current ? 0 : 300 });
    },
    show(center, span) {
      const half = span / 2;
      const bounds: Bounds = [[center[0] - half, center[1] - half], [center[0] + half, center[1] + half]];
      const map = handle?.map;
      if (!map) {
        pendingBounds.current = bounds;
        return;
      }
      map.fitBounds(bounds, {
        duration: motion.current ? 0 : 300,
        padding: 0,
      });
    },
  }), [handle]);

  return (
    <div className={styles.mapCanvas} ref={container} role="region" aria-label={t("Charging station map")}>
      {failed && !handle && (
        <div className={styles.mapUnavailable} role="status">{t("The map could not load. The station list still works.")}</div>
      )}
      {handle && userPosition && (
        <MapMarker handle={handle} coordinate={[userPosition.longitude, userPosition.latitude]} anchor="center" zIndex={1}>
          <span className={styles.userDot} role="img" aria-label={t("Your location")} />
        </MapMarker>
      )}
      {handle && groups.map((group) => {
        const selected = group.pins.some((pin) => pin.stationId === selectedId);
        return (
          <MapMarker key={group.id} handle={handle} coordinate={group.coordinate} zIndex={selected ? 3 : 2}>
            <PinLabel
              group={group}
              selected={selected}
              includeChargers={includeChargers}
              receivedAt={receivedAt}
              onSelect={onSelect}
            />
          </MapMarker>
        );
      })}
    </div>
  );
}
