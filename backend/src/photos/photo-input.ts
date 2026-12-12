import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { bodyFields } from '../auth/input.js';
import { heicSupported, type PhotoContentType } from './photo-image.js';

export const maxPhotoBytes = 10 * 1024 * 1024;
export const photoTermsVersion = 'photos-2026-12';

function invalid(field: string): never {
  throw new BadRequestException('Invalid ' + field + '.');
}

const contentTypes = new Set<PhotoContentType>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
]);

export function uploadInput(input: unknown) {
  const { contentType, bytes } = bodyFields(input, ['contentType', 'bytes']);
  if (!contentTypes.has(contentType as PhotoContentType))
    invalid(
      'content type (use image/jpeg, image/png, image/webp, or image/heic)',
    );
  if (contentType === 'image/heic' && !heicSupported)
    throw new BadRequestException(
      'HEIC photos are not supported. Upload JPEG, PNG, or WebP.',
    );
  if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 1)
    invalid('bytes');
  if (bytes > maxPhotoBytes)
    throw new PayloadTooLargeException('Photos are limited to 10 MiB.');
  return { contentType: contentType as PhotoContentType, bytes };
}

export const reportReasons = [
  'abuse',
  'spam',
  'inappropriate',
  'privacy',
  'other',
] as const;

export function photoReportInput(input: unknown) {
  const { reason } = bodyFields(input, ['reason']);
  if (!reportReasons.includes(reason as (typeof reportReasons)[number]))
    invalid('report reason');
  return reason as (typeof reportReasons)[number];
}

export function termsInput(input: unknown) {
  const { version } = bodyFields(input, ['version']);
  if (version !== photoTermsVersion) invalid('terms version');
  return version;
}

export type ReviewAction = 'publish' | 'hide' | 'suspend_author';
export function reviewInput(input: unknown) {
  const { action, note } = bodyFields(input, ['action', 'note']);
  if (action !== 'publish' && action !== 'hide' && action !== 'suspend_author')
    invalid('review action');
  if (
    note !== undefined &&
    (typeof note !== 'string' ||
      note.length > 500 ||
      /[\p{Cc}\p{Cs}]/u.test(note.replace(/\n/g, '')))
  )
    invalid('note');
  return { action: action as ReviewAction, note: note?.trim() || null };
}

export type ResolveAction = 'dismiss' | 'hide' | 'suspend_author';
export function resolveInput(input: unknown): ResolveAction {
  const { action } = bodyFields(input, ['action']);
  if (action !== 'dismiss' && action !== 'hide' && action !== 'suspend_author')
    invalid('resolve action');
  return action;
}

export type ModeratedStatus = 'held' | 'blocked' | 'hidden' | 'published';
export function adminPhotoFilter(input: unknown) {
  const { status, reported } = bodyFields(input, ['status', 'reported']);
  if (
    status !== undefined &&
    status !== 'held' &&
    status !== 'blocked' &&
    status !== 'hidden' &&
    status !== 'published'
  )
    invalid('status');
  if (reported !== undefined && reported !== 'true' && reported !== 'false')
    invalid('reported (use true or false)');
  return {
    status: (status as ModeratedStatus | undefined) ?? null,
    reported: reported === 'true',
  };
}
