import type { Map as MapLibreMap } from "maplibre-gl";

type PaintProperty = Parameters<MapLibreMap["setPaintProperty"]>[1];

export const DEFAULT_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

export function mapStyleUrl(): string {
  const override = process.env.NEXT_PUBLIC_MAP_STYLE_URL?.trim();
  return override && /^https:\/\//.test(override) ? override : DEFAULT_STYLE_URL;
}

let loaded: Promise<typeof import("maplibre-gl")> | undefined;

/** Loads MapLibre only in the browser and points it at the same-origin worker copied by scripts/copy-maplibre-worker.mjs. */
export function loadMapLibre() {
  loaded ??= import("maplibre-gl").then((lib) => {
    lib.setWorkerUrl(`/maplibre/maplibre-gl-worker.mjs?v=${lib.getVersion()}`);
    return lib;
  });
  return loaded;
}

// Approximates MapKit's flat, muted standard style with the buscaPila palette.
const LAND = "#f3f2eb";
const PARK = "#e3ecd2";
const WATER = "#cfe1e6";
const BUILDING = "#e9e8df";
const ROAD = "#ffffff";
const ROAD_CASING = "#dfe1d6";
const MAJOR_ROAD = "#fdfbf1";
const LABEL = "#586058";
const HALO = "#f8f7f2";

function set(map: MapLibreMap, layer: string, property: PaintProperty, value: string | number) {
  try {
    map.setPaintProperty(layer, property, value);
  } catch {
    // Third-party styles vary; skip properties a layer does not support.
  }
}

function hide(map: MapLibreMap, layer: string) {
  try {
    map.setLayoutProperty(layer, "visibility", "none");
  } catch {
    // Ignore layers that cannot be hidden.
  }
}

/** Recolors the loaded vector style and hides clutter while keeping place and road labels. */
export function applyPalette(map: MapLibreMap): void {
  const layers = map.getStyle()?.layers ?? [];
  for (const layer of layers) {
    const id = layer.id.toLowerCase();
    if (layer.type === "background") {
      set(map, layer.id, "background-color", LAND);
      continue;
    }
    if (layer.type === "symbol") {
      const keep = /place|road|highway|street|transportation_name|water_name|city|town|village|country|state/.test(id)
        && !/shield|poi|housenumber|oneway|aerodrome|airport|rail|transit|station/.test(id);
      if (!keep) {
        hide(map, layer.id);
        continue;
      }
      set(map, layer.id, "text-color", LABEL);
      set(map, layer.id, "text-halo-color", HALO);
      set(map, layer.id, "text-halo-width", 1.4);
      continue;
    }
    if (layer.type === "fill") {
      if (/water|ocean|lake|river/.test(id)) set(map, layer.id, "fill-color", WATER);
      else if (/park|wood|forest|grass|landcover|green|cemetery|golf|pitch|garden/.test(id)) set(map, layer.id, "fill-color", PARK);
      else if (/building/.test(id)) set(map, layer.id, "fill-color", BUILDING);
      else if (/residential|landuse|industrial|commercial/.test(id)) set(map, layer.id, "fill-color", LAND);
      continue;
    }
    if (layer.type === "fill-extrusion") {
      hide(map, layer.id);
      continue;
    }
    if (layer.type === "line") {
      if (/boundary|admin/.test(id)) {
        set(map, layer.id, "line-color", "#c9ccc0");
        set(map, layer.id, "line-opacity", 0.55);
      } else if (/water|river|stream|canal/.test(id)) set(map, layer.id, "line-color", WATER);
      else if (/casing|outline/.test(id)) set(map, layer.id, "line-color", ROAD_CASING);
      else if (/motorway|trunk|primary|major/.test(id)) set(map, layer.id, "line-color", MAJOR_ROAD);
      else if (/road|highway|street|minor|secondary|tertiary|service|path|track/.test(id)) set(map, layer.id, "line-color", ROAD);
      else if (/rail|transit/.test(id)) hide(map, layer.id);
    }
  }
}
