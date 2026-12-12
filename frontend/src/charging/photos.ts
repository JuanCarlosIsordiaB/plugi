import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { type Message, localizedError } from '../i18n/language';
import { ApiError, authenticated, jsonRequest, request } from './api';

// Contract: docs/api/charger-photos.md

export type PhotoStatus = 'processing' | 'published' | 'held' | 'blocked' | 'hidden';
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
/** What a photo shows: one charger, or the whole station when chargerId is null. */
export interface PhotoSubject { chargerId: string | null; label: string }
export type PhotoReportReason = 'abuse' | 'spam' | 'inappropriate' | 'privacy' | 'other';
export const photoReportReasons: { value: PhotoReportReason; label: Message }[] = [
  { value: 'inappropriate', label: 'Inappropriate content' },
  { value: 'privacy', label: 'Shows private information' },
  { value: 'abuse', label: 'Harassment or abuse' },
  { value: 'spam', label: 'Spam or unrelated' },
  { value: 'other', label: 'Something else' },
];
export const photoTermsVersion = 'photos-2026-12';
export const maxPhotoBytes = 10 * 1024 * 1024;

const photosPath = (stationId: string, chargerId: string | null) =>
  '/stations/' + encodeURIComponent(stationId) + (chargerId === null ? '' : '/chargers/' + encodeURIComponent(chargerId)) + '/photos';

export function listPhotos(stationId: string, chargerId: string | null, signedIn: boolean, signal?: AbortSignal) {
  const path = photosPath(stationId, chargerId);
  // Signed-in viewers also receive their own non-published photos and exclude blocked authors.
  return (signedIn ? authenticated<{ photos: Photo[] }>(path, { signal }) : request<{ photos: Photo[] }>(path, { signal }))
    .then(body => body.photos);
}

export interface PreparedImage { uri: string; width: number; height: number }

/** Re-encodes to JPEG (max 2048 px, quality 0.85) so original EXIF and GPS metadata never leave the device. */
export async function prepareImage(uri: string, width: number, height: number): Promise<PreparedImage> {
  const context = ImageManipulator.manipulate(uri);
  const longest = Math.max(width, height);
  if (longest > 2048) context.resize(width >= height ? { width: 2048 } : { height: 2048 });
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
  return { uri: saved.uri, width: saved.width, height: saved.height };
}

/**
 * Uploads a prepared JPEG: request a presigned URL, PUT the bytes (without the bearer token), then complete.
 * Throws ApiError 428 when the photo terms must be accepted first.
 */
export async function uploadPhoto(stationId: string, chargerId: string | null, image: PreparedImage): Promise<Photo> {
  let blob: Blob;
  try { blob = await (await fetch(image.uri)).blob(); }
  catch { throw localizedError('The photo could not be read. Take it again.'); }
  if (blob.size < 1) throw localizedError('The photo could not be read. Take it again.');
  if (blob.size > maxPhotoBytes) throw localizedError('The photo is larger than 10 MB.');
  const path = photosPath(stationId, chargerId);
  const upload = await authenticated<{ photoId: string; uploadUrl: string; uploadHeaders: Record<string, string>; expiresAt: string }>(
    path + '/uploads', jsonRequest('POST', { contentType: 'image/jpeg', bytes: blob.size }),
  );
  let response: Response;
  try {
    response = await fetch(upload.uploadUrl, { method: 'PUT', headers: upload.uploadHeaders, body: blob, credentials: 'omit' });
  } catch {
    throw localizedError('The photo upload failed. Check your connection and try again.');
  }
  if (!response.ok) throw localizedError('The photo upload failed. Try again.');
  return authenticated<Photo>(path + '/' + encodeURIComponent(upload.photoId) + '/complete', { method: 'POST' });
}

export function deletePhoto(stationId: string, chargerId: string | null, photoId: string) {
  return authenticated<void>(photosPath(stationId, chargerId) + '/' + encodeURIComponent(photoId), { method: 'DELETE' });
}
export function reportPhoto(photoId: string, reason: PhotoReportReason) {
  return authenticated<void>('/photos/' + encodeURIComponent(photoId) + '/reports', jsonRequest('POST', { reason }));
}
export function blockPhotoAuthor(photoId: string) {
  return authenticated<void>('/photos/' + encodeURIComponent(photoId) + '/block-author', { method: 'POST' });
}
export function acceptPhotoTerms() {
  return authenticated<void>('/account/terms', jsonRequest('POST', { version: photoTermsVersion }));
}

export interface BlockedUser { id: string; label: string; blockedAt: string }
export function listBlockedUsers(signal?: AbortSignal) {
  return authenticated<{ blocked: BlockedUser[] }>('/account/blocked-users', { signal }).then(body => body.blocked);
}
export function unblockUser(blockId: string) {
  return authenticated<void>('/account/blocked-users/' + encodeURIComponent(blockId), { method: 'DELETE' });
}
export function usesTwoFactor(signal?: AbortSignal) {
  return authenticated<{ twoFactorEnabled: boolean }>('/account/profile', { signal }).then(profile => profile.twoFactorEnabled);
}
export function deleteAccount(password: string, code: string) {
  // Password accounts send the password; provider-only accounts rely on a sign-in within the last 10 minutes.
  return authenticated<void>('/account/delete', jsonRequest('POST', { password: password || undefined, code: code || undefined }));
}

export function photoStatusNote(status: PhotoStatus): Message | null {
  if (status === 'processing') return 'Processing';
  if (status === 'held') return 'Under review · only you can see this';
  if (status === 'blocked') return 'Not published · it did not pass the content filter';
  if (status === 'hidden') return 'Hidden by moderation';
  return null;
}

/** Replaces photo-specific API failures with clearer copy; show the result with errorMessage. */
export function photoError(cause: unknown): unknown {
  if (cause instanceof ApiError) {
    if (cause.status === 403) return localizedError('Photo uploads are not available for your account.');
    if (cause.status === 413) return localizedError('The photo is larger than 10 MB.');
    if (cause.status === 429) return localizedError('You have reached the photo limit for today. Try again tomorrow.');
    if (cause.status === 503) return localizedError('Photo storage is unavailable right now. Try again later.');
  }
  return cause;
}
