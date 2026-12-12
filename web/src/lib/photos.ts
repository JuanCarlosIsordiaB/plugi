// Charger and station photos (docs/api/charger-photos.md): models, client-side re-encoding, and the upload pipeline.

import { api, ApiError, errorFeedback, type FeedbackMessage } from "./client";
import type { CopyKey } from "./i18n/messages";

export type PhotoStatus = "processing" | "published" | "held" | "blocked" | "hidden";

export interface Photo {
  id: string;
  /** Null for photos of the whole station. */
  chargerId: string | null;
  stationId: string;
  status: PhotoStatus;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  width: number | null;
  height: number | null;
  createdAt: string;
  mine: boolean;
}

/** What a photo shows: one charger, or the whole station when `chargerId` is null. */
export interface PhotoSubject {
  chargerId: string | null;
  label: string;
}

export const PHOTO_PAGE_SIZE = 30;
export const PHOTO_TERMS_VERSION = "photos-2026-12";

export type PhotoReportReason = "abuse" | "spam" | "inappropriate" | "privacy" | "other";

export const PHOTO_REPORT_REASONS: readonly { value: PhotoReportReason; label: CopyKey }[] = [
  { value: "inappropriate", label: "Inappropriate content" },
  { value: "privacy", label: "Shows a face or license plate" },
  { value: "spam", label: "Spam or unrelated" },
  { value: "abuse", label: "Abuse or harassment" },
  { value: "other", label: "Something else" },
];

function photosPath(stationId: string, chargerId: string | null): string {
  return chargerId === null ? `stations/${stationId}/photos` : `stations/${stationId}/chargers/${chargerId}/photos`;
}

export async function listPhotos(stationId: string, chargerId: string | null, before?: string, signal?: AbortSignal): Promise<Photo[]> {
  const query = before ? "?before=" + encodeURIComponent(before) : "";
  const result = await api<{ photos: Photo[] }>(photosPath(stationId, chargerId) + query, { signal });
  return result.photos;
}

export function deletePhoto(stationId: string, chargerId: string | null, photoId: string): Promise<void> {
  return api(`${photosPath(stationId, chargerId)}/${photoId}`, { method: "DELETE" });
}

export function reportPhoto(photoId: string, reason: PhotoReportReason): Promise<void> {
  return api(`photos/${photoId}/reports`, { method: "POST", body: { reason } });
}

export function blockPhotoAuthor(photoId: string): Promise<void> {
  return api(`photos/${photoId}/block-author`, { method: "POST" });
}

export function acceptPhotoTerms(): Promise<void> {
  return api("account/terms", { method: "POST", body: { version: PHOTO_TERMS_VERSION } });
}

/** Copy for a completed upload, keyed by the moderation result. */
export function photoResultMessage(status: PhotoStatus): CopyKey {
  switch (status) {
    case "published": return "Photo added. Thanks for helping other drivers.";
    case "held": return "Your photo is under review. It will appear once it's approved.";
    case "blocked": return "This photo can't be published. Take a photo of the station or charger only, without people, license plates, or offensive content.";
    default: return "Your photo is being processed.";
  }
}

export function photoStatusLabel(status: PhotoStatus): CopyKey | null {
  if (status === "held") return "Under review";
  if (status === "blocked") return "Not published";
  if (status === "hidden") return "Hidden";
  if (status === "processing") return "Processing";
  return null;
}

// Client-side re-encoding. Drawing to a canvas and exporting JPEG drops EXIF, GPS, and every other
// metadata block, so the original file's location never leaves the device.

const MAX_EDGE = 2048;
const JPEG_QUALITY = 0.85;

export class UnsupportedImageError extends Error {
  constructor() {
    super("This image can't be opened here. Choose a JPEG or PNG photo, or take a new one.");
    this.name = "UnsupportedImageError";
  }
}

function canvasFor(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D; width: number; height: number } {
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new UnsupportedImageError();
  return { canvas, context, width: targetWidth, height: targetHeight };
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new UnsupportedImageError())), "image/jpeg", JPEG_QUALITY);
  });
}

/** Captures the current video frame as a metadata-free JPEG. */
export function captureFrame(video: HTMLVideoElement): Promise<Blob> {
  const { canvas, context, width, height } = canvasFor(video.videoWidth, video.videoHeight);
  context.drawImage(video, 0, 0, width, height);
  return toJpeg(canvas);
}

/** Decodes a picked file (honoring EXIF orientation) and re-encodes it as a metadata-free JPEG. */
export async function reencodeImage(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new UnsupportedImageError();
  }
  try {
    const { canvas, context, width, height } = canvasFor(bitmap.width, bitmap.height);
    context.drawImage(bitmap, 0, 0, width, height);
    return await toJpeg(canvas);
  } finally {
    bitmap.close();
  }
}

// Upload pipeline: POST uploads → PUT bytes straight to storage → POST complete.

export interface UploadTicket {
  photoId: string;
  uploadUrl: string;
  uploadHeaders: Record<string, string>;
  expiresAt: string;
}

export class PhotoTermsRequiredError extends Error {
  constructor() {
    super("Accept the photo rules to continue.");
    this.name = "PhotoTermsRequiredError";
  }
}

// Headers the browser computes itself and refuses to set from script.
const FORBIDDEN_HEADERS = new Set(["content-length", "host", "connection", "accept-encoding", "user-agent"]);

/** PUTs bytes to the presigned storage URL. The URL authorizes only this object; no session token is sent. */
function putObject(url: string, headers: Record<string, string>, body: Blob, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    for (const [name, value] of Object.entries(headers)) {
      if (!FORBIDDEN_HEADERS.has(name.toLowerCase())) request.setRequestHeader(name, value);
    }
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) resolve();
      else reject(new ApiError(request.status === 413 ? 413 : 503, request.status === 413
        ? "This photo is too large. Try another photo."
        : "The photo could not be uploaded. Try again."));
    };
    // Network failures and storage CORS rejections look the same to script.
    request.onerror = () => reject(new ApiError(0, "The photo could not be uploaded. Check your connection and try again."));
    request.onabort = () => reject(new DOMException("Upload aborted", "AbortError"));
    if (signal.aborted) {
      reject(new DOMException("Upload aborted", "AbortError"));
      return;
    }
    signal.addEventListener("abort", () => request.abort(), { once: true });
    request.send(body);
  });
}

/** Step 1: reserves a photo and returns the presigned upload. Throws PhotoTermsRequiredError on 428. */
export async function requestUpload(stationId: string, chargerId: string | null, jpeg: Blob, signal: AbortSignal): Promise<UploadTicket> {
  try {
    return await api<UploadTicket>(`${photosPath(stationId, chargerId)}/uploads`, {
      method: "POST",
      body: { contentType: "image/jpeg", bytes: jpeg.size },
      signal,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 428) throw new PhotoTermsRequiredError();
    throw error;
  }
}

/** Step 2: PUTs the bytes straight to storage, reporting progress from 0 to 1. */
export function uploadBytes(ticket: UploadTicket, jpeg: Blob, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<void> {
  return putObject(ticket.uploadUrl, ticket.uploadHeaders, jpeg, onProgress, signal);
}

/** Step 3: asks the API to process and moderate the uploaded bytes. Not abortable on purpose: the server finishes anyway. */
export function completeUpload(stationId: string, chargerId: string | null, photoId: string): Promise<Photo> {
  return api<Photo>(`${photosPath(stationId, chargerId)}/${photoId}/complete`, { method: "POST" });
}

/** User-facing copy for upload failures; rendered through `feedback()` so it follows the language. */
export function uploadErrorMessage(error: unknown): FeedbackMessage {
  if (error instanceof UnsupportedImageError) return error.message;
  if (error instanceof ApiError) {
    if (error.status === 403) return "Photo uploads are turned off for your account.";
    if (error.status === 413) return "This photo is too large. Try another photo.";
    if (error.status === 429) return "You've reached today's photo limit. Try again tomorrow.";
    if (error.status === 503) return "Photo storage is unavailable right now. Try again shortly.";
    return errorFeedback(error);
  }
  return "The photo could not be uploaded. Try again.";
}
