// Shapes and rules for vehicles and driver messaging, ported from ContactModels.swift and PrivateVehicle.swift.
// The server validates every field again; these checks only keep obviously invalid requests from being sent.

export interface ContactVehicle {
  id: string;
  vin: string;
  plate: string;
  plateCountry: string;
  plateRegion: string;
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
