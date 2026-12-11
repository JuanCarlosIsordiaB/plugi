// Shapes and rules for vehicles and driver messaging, ported from ContactModels.swift and PrivateVehicle.swift.
// The server validates every field again; these checks only keep obviously invalid requests from being sent.

/** A driver-contact registration. Plate fields are all null or all set; at least one of vin and plate is set. */
export interface ContactVehicle {
  id: string;
  vin: string | null;
  plate: string | null;
  plateCountry: string | null;
  plateRegion: string | null;
}

export interface ContactLookup {
  registered: boolean;
  contactToken?: string;
}

export interface ConversationSummary {
  id: string;
  updatedAt: string;
  latestMessage: { body: string; mine: boolean } | null;
}

export interface ContactMessage {
  id: string;
  body: string;
  mine: boolean;
  createdAt: string;
}

export interface ContactThread {
  id: string;
  messages: ContactMessage[];
}

export interface PrivateVehicle {
  make: string;
  model: string;
  plate: string | null;
  vin: string | null;
}

export interface VehicleCatalog {
  makes: { name: string; models: string[] }[];
}

/** Server page sizes: a full page means older items may exist. */
export const INBOX_PAGE = 50;
export const THREAD_PAGE = 100;
export const MESSAGE_LIMIT = 500;
export const SUGGESTED_MESSAGE = "Hello! How much longer will you be charging?";
export const REPORT_REASONS = ["abuse", "spam", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const VEHICLE_PRIVACY_NOTICE =
  "These details are stored privately in your account. Saving this profile does not register your EV for driver contact. Manage driver contact registrations separately.";

export type IdentifierKind = "plate" | "vin";

export const IDENTIFIER_LABEL: Record<IdentifierKind, string> = { plate: "License plate", vin: "VIN" };
export const IDENTIFIER_HINT: Record<IdentifierKind, string> = {
  plate: "Use 1 to 12 letters or numbers. Spaces and hyphens are allowed.",
  vin: "Enter the 17-character VIN. The letters I, O and Q are excluded.",
};

/** Mirrors normalized() in backend/src/vehicle-contact/input.ts. Returns null for values the API rejects. */
export function normalizeIdentifier(kind: IdentifierKind, input: string): string | null {
  const raw = input.trim();
  if (raw.length > 48 || !/^[a-z0-9 -]+$/i.test(raw)) return null;
  const value = raw.toUpperCase().replace(/[ -]/g, "");
  const pattern = kind === "plate" ? /^[A-Z0-9]{1,12}$/ : /^[A-HJ-NPR-Z0-9]{17}$/;
  return pattern.test(value) ? value : null;
}

export function vinEnding(vin: string): string {
  return "VIN ending in " + vin.slice(-4);
}

/** Row title for a registration: its plate, or the VIN ending for VIN-only rows. */
export function contactVehicleTitle(vehicle: ContactVehicle): string {
  if (vehicle.plate) return vehicle.plate;
  return vehicle.vin ? vinEnding(vehicle.vin) : "Vehicle";
}

export interface ContactIdentifier {
  kind: IdentifierKind;
  value: string;
}

/** Partially hides an identifier for confirmation copy: "Plate ABC•••" or "VIN ending in 1234". */
export function maskedIdentifier({ kind, value }: ContactIdentifier): string {
  // Show at most half of a short plate so the mask never reveals the whole value.
  return kind === "plate" ? "Plate " + value.slice(0, Math.min(3, Math.ceil(value.length / 2))) + "•••" : vinEnding(value);
}

/**
 * The private EV's identifier that can be offered for one-tap driver contact registration, or null when the
 * profile has no identifier or a registration already uses the same normalized value.
 */
export function contactOptIn(vehicle: PrivateVehicle | null, registered: readonly ContactVehicle[]): ContactIdentifier | null {
  const kind: IdentifierKind | null = vehicle?.plate ? "plate" : vehicle?.vin ? "vin" : null;
  if (!kind || !vehicle) return null;
  const value = normalizeIdentifier(kind, vehicle[kind] ?? "");
  if (!value) return null;
  // Private plates are Mexican, so only Mexican registrations can make a plate offer redundant.
  const taken = registered.some((item) => {
    if (kind === "plate" && item.plateCountry !== "MX") return false;
    const existing = item[kind];
    return existing !== null && normalizeIdentifier(kind, existing) === value;
  });
  return taken ? null : { kind, value };
}

/** String length is UTF-16 units, matching the server's length checks. */
export function validMessage(value: string): boolean {
  return value.trim().length > 0 && value.length <= MESSAGE_LIMIT;
}

const timestamp = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });
const timeOnly = new Intl.DateTimeFormat("en-US", { timeStyle: "short" });
const dateOnly = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

export function contactTimestamp(raw: string): string {
  const time = Date.parse(raw);
  return Number.isFinite(time) ? timestamp.format(new Date(time)) : raw;
}

/** Today shows the time, yesterday shows "Yesterday", older dates show the day (ConversationRow.inboxTimestamp). */
export function inboxTimestamp(raw: string, now: number): string {
  const time = Date.parse(raw);
  if (!Number.isFinite(time)) return raw;
  const date = new Date(time);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const startOfDay = today.getTime();
  if (time >= startOfDay && time < startOfDay + 86_400_000) return timeOnly.format(date);
  if (time >= startOfDay - 86_400_000 && time < startOfDay) return "Yesterday";
  return dateOnly.format(date);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
