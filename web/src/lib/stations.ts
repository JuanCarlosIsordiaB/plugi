// Station models and status rules ported from swift/Plugi/StationAPI.swift and StationMapView.swift.

import { copy, feedbackCopy, localeFor, type CopyKey, type Language } from "./i18n/messages";

export type ChargerStatus = "available" | "occupied" | "out_of_service" | "unreported";

export interface ChargerCounts {
  available: number;
  occupied: number;
  out_of_service: number;
  unreported: number;
}

export interface Charger {
  id: string;
  label: string;
  connectorTypes: string[];
  status: ChargerStatus;
  latestReportAt: string | null;
  occupiedUntil: string | null;
  latitude: number | null;
  longitude: number | null;
  availableByTimer: boolean;
  /** Published photos (station detail only; absent from older API responses). */
  photoCount?: number;
  latestPhotoThumbnailUrl?: string | null;
}

export interface Station {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  counts: ChargerCounts;
  latestReportAt: string | null;
  nextStatusChangeAt: string | null;
  statusAsOf: string;
  chargers?: Charger[];
}

export interface StationDetail extends Station {
  chargers: Charger[];
  /** Published photos of the station itself; charger photos are counted on each charger. */
  photoCount?: number;
  latestPhotoThumbnailUrl?: string | null;
}

export interface Viewport {
  south: number;
  west: number;
  north: number;
  east: number;
}

export const STATION_LIMIT = 200;

export function stationsQuery(viewport: Viewport, includeChargers: boolean): string {
  const params = new URLSearchParams({
    south: String(viewport.south),
    west: String(viewport.west),
    north: String(viewport.north),
    east: String(viewport.east),
    limit: String(STATION_LIMIT),
  });
  if (includeChargers) params.set("includeChargers", "true");
  return "stations?" + params.toString();
}

export const STATUS_TITLES: Record<ChargerStatus, CopyKey> = {
  available: "Available",
  occupied: "Occupied",
  out_of_service: "Out of service",
  unreported: "Unreported",
};

const SHORT_LABELS: Record<string, string> = {
  j1772: "J1772",
  type_2: "Type 2",
  ccs1: "CCS1",
  ccs2: "CCS2",
  chademo: "CHAdeMO",
  nacs: "NACS",
  gbt_ac: "GB/T AC",
  gbt_dc: "GB/T DC",
  household_outlet: "Outlet",
  nema_14_50: "14-50",
};

const CONNECTOR_LABELS: Record<string, string> = {
  j1772: "Type 1 (J1772)",
  type_2: "Type 2 (Mennekes)",
  ccs1: "CCS Combo 1",
  ccs2: "CCS Combo 2",
  chademo: "CHAdeMO",
  nacs: "NACS (J3400)",
  gbt_ac: "GB/T AC",
  gbt_dc: "GB/T DC",
  household_outlet: "Household outlet",
  nema_14_50: "NEMA 14-50",
};

/** Display name for a connector type ID, falling back to the ID. */
export function connectorLabel(type: string, language: Language, fallback = type): string {
  const label = CONNECTOR_LABELS[type];
  return label ? feedbackCopy(language, label) : fallback;
}

export function connectorsText(charger: Charger, language: Language): string {
  if (charger.connectorTypes.length === 0) return copy(language, "Connector types unavailable");
  return charger.connectorTypes.map((type) => connectorLabel(type, language)).join(", ");
}

export function connectorShortLabels(charger: Charger, language: Language): string[] {
  return charger.connectorTypes.map((type) => feedbackCopy(language, SHORT_LABELS[type] ?? connectorLabel(type, language)));
}

export function totalChargers(counts: ChargerCounts): number {
  return counts.available + counts.occupied + counts.out_of_service + counts.unreported;
}

export function combineCounts(list: readonly ChargerCounts[]): ChargerCounts {
  return list.reduce<ChargerCounts>((sum, counts) => ({
    available: sum.available + counts.available,
    occupied: sum.occupied + counts.occupied,
    out_of_service: sum.out_of_service + counts.out_of_service,
    unreported: sum.unreported + counts.unreported,
  }), { available: 0, occupied: 0, out_of_service: 0, unreported: 0 });
}

export function countChargers(chargers: readonly Charger[]): ChargerCounts {
  const counts: ChargerCounts = { available: 0, occupied: 0, out_of_service: 0, unreported: 0 };
  for (const charger of chargers) counts[charger.status] += 1;
  return counts;
}

/** Available if any charger is; occupied or out of service only when all chargers share that status. */
export function markerStatus(counts: ChargerCounts): ChargerStatus {
  const { available, occupied, out_of_service: outOfService, unreported } = counts;
  if (available > 0) return "available";
  if (occupied > 0 && outOfService === 0 && unreported === 0) return "occupied";
  if (outOfService > 0 && occupied === 0 && unreported === 0) return "out_of_service";
  return "unreported";
}

export function availabilityLabel(counts: ChargerCounts, language: Language): string {
  switch (markerStatus(counts)) {
    case "available": return copy(language, counts.available === 1 ? "1 available" : "{0} available", counts.available);
    case "occupied": return copy(language, "Occupied");
    case "out_of_service": return copy(language, "Out of service");
    case "unreported":
      if (counts.occupied > 0 || counts.out_of_service > 0) return copy(language, "{0} available", 0);
      return copy(language, counts.unreported > 0 ? "No reports" : "No chargers");
  }
}

export type Tone = "available" | "occupied" | "failure" | "neutral";

/** Color tone for a set of counts (pins, result chips). Mixed unreported states use the occupied tone. */
export function countsTone(counts: ChargerCounts): Tone {
  switch (markerStatus(counts)) {
    case "available": return "available";
    case "occupied": return "occupied";
    case "out_of_service": return "failure";
    case "unreported": return counts.occupied > 0 || counts.out_of_service > 0 ? "occupied" : "neutral";
  }
}

export function chargerCoordinate(charger: Charger): [number, number] | undefined {
  const { latitude, longitude } = charger;
  if (latitude === null || longitude === null) return undefined;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return undefined;
  return [longitude, latitude];
}

// Countdown estimates are anchored to the server's statusAsOf to tolerate device clock skew.

export interface Estimate {
  deadline: string;
  remainingAtReceipt: number;
}

export function makeEstimate(deadline: string | null, statusAsOf: string): Estimate | undefined {
  if (!deadline) return undefined;
  const end = Date.parse(deadline);
  const asOf = Date.parse(statusAsOf);
  if (!Number.isFinite(end) || !Number.isFinite(asOf)) return undefined;
  return { deadline, remainingAtReceipt: (end - asOf) / 1000 };
}

/** Whole seconds left, given the performance.now() time the response arrived. */
export function secondsRemaining(estimate: Estimate, receivedAt: number, now: number): number {
  return Math.max(0, Math.ceil(estimate.remainingAtReceipt - (now - receivedAt) / 1000));
}

export function formatCountdown(seconds: number): string {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Seconds until the earliest status change across stations, or undefined when none is scheduled. */
export function nextRefreshDelay(stations: readonly Station[]): number | undefined {
  let delay: number | undefined;
  for (const station of stations) {
    const estimate = makeEstimate(station.nextStatusChangeAt, station.statusAsOf);
    if (!estimate) continue;
    const seconds = Math.max(1, estimate.remainingAtReceipt);
    if (delay === undefined || seconds < delay) delay = seconds;
  }
  return delay;
}

// Map pins and greedy screen-space grouping (StationMapView.swift MapPin / MapPinGroup).

export interface MapPin {
  id: string;
  stationId: string;
  label: string;
  caption: string;
  coordinate: [number, number];
  counts: ChargerCounts;
  estimate?: Estimate;
}

export function stationPins(station: Station, showChargers: boolean, language: Language): MapPin[] {
  const fallback: MapPin = {
    id: station.id,
    stationId: station.id,
    label: `${station.name}, ${availabilityLabel(station.counts, language)}`,
    caption: availabilityLabel(station.counts, language),
    coordinate: [station.longitude, station.latitude],
    counts: station.counts,
    estimate: makeEstimate(station.nextStatusChangeAt, station.statusAsOf),
  };
  if (!showChargers || !station.chargers) return [fallback];
  const mapped: MapPin[] = [];
  const unmapped: Charger[] = [];
  station.chargers.forEach((charger, index) => {
    const coordinate = chargerCoordinate(charger);
    if (!coordinate) {
      unmapped.push(charger);
      return;
    }
    const title = copy(language, STATUS_TITLES[charger.status]);
    mapped.push({
      id: charger.id,
      stationId: station.id,
      label: `${station.name}, ${charger.label}, ${title}`,
      caption: `${index + 1} · ${title}`,
      coordinate,
      counts: countChargers([charger]),
      estimate: makeEstimate(charger.occupiedUntil, station.statusAsOf),
    });
  });
  if (mapped.length === 0) return [fallback];
  if (unmapped.length > 0) {
    const remaining = countChargers(unmapped);
    const deadlines = unmapped.map((charger) => charger.occupiedUntil).filter((value): value is string => !!value).sort();
    const caption = `${chargerCount(unmapped.length, language)} · ${availabilityLabel(remaining, language)}`;
    mapped.push({
      id: station.id,
      stationId: station.id,
      label: `${station.name}, ${caption}`,
      caption,
      coordinate: [station.longitude, station.latitude],
      counts: remaining,
      estimate: makeEstimate(deadlines[0] ?? null, station.statusAsOf),
    });
  }
  return mapped;
}

export interface PinGroup {
  id: string;
  pins: MapPin[];
  coordinate: [number, number];
  counts: ChargerCounts;
  title: string;
  caption: string;
  estimate?: Estimate;
}

export interface MapRegion {
  centerLatitude: number;
  longitudeDelta: number;
}

export function wrapLongitude(longitude: number): number {
  if (longitude < -180) return longitude + 360;
  if (longitude > 180) return longitude - 360;
  return longitude;
}

function finishGroup(pins: MapPin[], language: Language): PinGroup {
  const counts = combineCounts(pins.map((pin) => pin.counts));
  const total = totalChargers(counts);
  const caption = pins.length === 1 ? pins[0].caption : chargerCount(total, language);
  const estimates = pins.map((pin) => pin.estimate).filter((value): value is Estimate => !!value);
  estimates.sort((a, b) => a.remainingAtReceipt - b.remainingAtReceipt);
  return {
    id: pins[0].id,
    pins,
    coordinate: pins[0].coordinate,
    counts,
    caption,
    title: pins.length === 1 ? pins[0].label : `${caption}, ${availabilityLabel(counts, language)}`,
    estimate: estimates[0],
  };
}

/** Greedy grouping: a pin joins the first group within 74 (106 with chargers) × 54 screen points. */
export function groupPins(pins: readonly MapPin[], width: number, region: MapRegion, showChargers: boolean, language: Language): PinGroup[] {
  if (width <= 0 || region.longitudeDelta <= 0) return [];
  const scale = width / region.longitudeDelta;
  const latitudeFactor = Math.max(0.15, Math.cos((region.centerLatitude * Math.PI) / 180));
  const horizontal = showChargers ? 106 : 74;
  const vertical = 54;
  const groups: MapPin[][] = [];
  for (const pin of pins) {
    const group = groups.find((candidate) => {
      const [longitude, latitude] = candidate[0].coordinate;
      const dx = Math.abs(wrapLongitude(longitude - pin.coordinate[0]));
      const dy = Math.abs(latitude - pin.coordinate[1]) / latitudeFactor;
      return dx * scale < horizontal && dy * scale < vertical;
    });
    if (group) group.push(pin);
    else groups.push([pin]);
  }
  return groups.map((pins) => finishGroup(pins, language));
}

/** Matches the iOS rule: chargers appear once the visible longitude span reaches street level. */
export function showsChargers(longitudeDelta: number, width: number): boolean {
  return longitudeDelta <= (360 * width) / (256 * 32_768);
}

function normalizeText(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("en-US");
}

/** Accent- and case-insensitive match over a station's name and address; a blank search matches everything. */
export function searchStations<T extends Pick<Station, "name" | "address">>(stations: readonly T[], search: string): T[] {
  const term = normalizeText(search.trim());
  return stations.filter((station) => !term || normalizeText(`${station.name} ${station.address}`).includes(term));
}

export function distanceMeters(from: { latitude: number; longitude: number }, to: { latitude: number; longitude: number }): number {
  const radius = 6_371_008.8;
  const rad = Math.PI / 180;
  const dLat = (to.latitude - from.latitude) * rad;
  const dLon = (to.longitude - from.longitude) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(from.latitude * rad) * Math.cos(to.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function chargerCount(count: number, language: Language): string {
  return copy(language, count === 1 ? "{0} charger" : "{0} chargers", count);
}

const kilometers = {
  en: new Intl.NumberFormat(localeFor("en"), { maximumFractionDigits: 1 }),
  es: new Intl.NumberFormat(localeFor("es"), { maximumFractionDigits: 1 }),
};

export function formatDistance(meters: number, language: Language): string {
  return `${kilometers[language].format(meters / 1000)} km`;
}
