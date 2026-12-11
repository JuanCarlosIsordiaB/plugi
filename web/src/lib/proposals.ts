// Station proposal shapes from backend/src/stations (station-input.ts and station-proposals.service.ts).

export interface ConnectorType {
  id: string;
  label: string;
}

export interface ProposedCharger {
  label: string;
  connectorTypes: string[];
  latitude: number | null;
  longitude: number | null;
}

export interface ProposedStation {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  chargers: ProposedCharger[];
}

export type ProposalStatus = "pending" | "approved" | "rejected";

export interface Proposal {
  id: string;
  status: ProposalStatus;
  station: ProposedStation;
  stationId: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export const MAX_CHARGERS = 32;
export const MAX_CONNECTORS = 16;
export const NAME_LIMIT = 120;
export const ADDRESS_LIMIT = 300;
export const LABEL_LIMIT = 80;

export function statusLabel(status: string): string {
  if (status === "pending") return "Pending review";
  return status ? status[0].toUpperCase() + status.slice(1) : status;
}

export function statusTone(status: string): "available" | "failure" | "occupied" {
  if (status === "approved") return "available";
  if (status === "rejected") return "failure";
  return "occupied";
}

const dateTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

export function dateLabel(raw: string): string {
  const time = Date.parse(raw);
  return Number.isFinite(time) ? dateTime.format(new Date(time)) : raw;
}

/** Parses a typed coordinate. Returns null when it is empty, not a number, or outside ±bound. */
export function parseCoordinate(raw: string, bound: number): number | null {
  const text = raw.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) && Math.abs(value) <= bound ? value : null;
}

/** Six decimals (about 0.1 m) keeps picked coordinates readable without losing useful precision. */
export function formatCoordinate(value: number): string {
  return String(Math.round(value * 1e6) / 1e6);
}
