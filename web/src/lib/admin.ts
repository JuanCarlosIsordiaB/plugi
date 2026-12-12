// Administration and complaint shapes from docs/api/admin.md, plus the message report queue (docs/api/vehicle-contact.md).

import type { CopyKey } from "./i18n/messages";
import type { ChargerCounts } from "./stations";

export interface AdminOverview {
  users: { total: number; newLast7Days: number; suspended: number };
  stations: number;
  chargers: number;
  statusReportsLast24Hours: number;
  pending: {
    proposals: number;
    complaints: number;
    messageReports: number;
    photoReports: number;
    heldPhotos: number;
  };
}

export interface AdminUserSummary {
  id: string;
  name: string;
  lastName: string | null;
  email: string;
  isAdmin: boolean;
  createdAt: string;
  lastActiveAt: string | null;
  suspensions: { contact: boolean; photos: boolean };
}

export type SignInMethod = "password" | "google" | "apple";
export type SuspensionScope = "contact" | "photos";

export interface AdminUserDetail extends AdminUserSummary {
  country: string | null;
  language: string | null;
  twoFactorEnabled: boolean;
  signInMethods: SignInMethod[];
  counts: {
    activeSessions: number;
    statusReports: number;
    proposals: number;
    photos: number;
    contactVehicles: number;
    complaints: number;
  };
}

export interface AdminStation {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  accessType: "public" | "private" | "restricted" | "unknown";
  pricingType: "free" | "paid" | "mixed" | "unknown";
  chargerCount: number;
  counts: ChargerCounts;
  latestReportAt: string | null;
  sources: { provider: string; sourceUrl: string }[];
  openComplaints: number;
}

export const COMPLAINT_CATEGORIES = ["station", "account", "app", "other"] as const;
export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number];
export type ComplaintStatus = "open" | "resolved";

export const COMPLAINT_CATEGORY_LABELS: Record<ComplaintCategory, CopyKey> = {
  station: "A station",
  account: "My account",
  app: "The app",
  other: "Something else",
};

/** Shorter names for administrators, who read complaints about someone else's account. */
export const COMPLAINT_TOPICS: Record<ComplaintCategory, CopyKey> = {
  station: "Station",
  account: "Account",
  app: "App",
  other: "Other",
};

export const COMPLAINT_LIMIT = 2000;
export const NOTE_LIMIT = 500;
export const SEARCH_LIMIT = 100;
/** The proposal and message report queues return at most this many items and have no cursor. */
export const QUEUE_LIMIT = 100;

export interface AdminComplaint {
  id: string;
  category: ComplaintCategory;
  message: string;
  createdAt: string;
  author: { id: string; name: string; email: string };
  station: { id: string; name: string } | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
}

export interface MessageReport {
  id: string;
  message: string;
  reason: string;
  createdAt: string;
}

/** Trimmed plain text: normalizes line breaks and replaces other control characters, which the API rejects. */
export function plainText(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, " ").trim();
}

export function fullName(user: { name: string; lastName: string | null }): string {
  return [user.name, user.lastName].filter(Boolean).join(" ");
}

export function mailto(email: string): string {
  return "mailto:" + encodeURIComponent(email).replace(/%40/g, "@");
}

/** Returns a normalized http(s) URL, or null for any other scheme or an invalid value. */
export function webUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}
