import { BadRequestException } from '@nestjs/common';
import { cursorField } from '../admin/admin-input.js';
import { bodyFields, uuidField } from '../auth/input.js';

const categories = ['station', 'account', 'app', 'other'] as const;
export type ComplaintCategory = (typeof categories)[number];

function invalid(field: string): never {
  throw new BadRequestException('Invalid ' + field + '.');
}

/** Multi-line plain text: line breaks are normalized and other control characters rejected. */
function multilineText(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') invalid(field);
  const text = value.replace(/\r\n?/g, '\n').trim();
  if (
    !text ||
    text.length > max ||
    /[\p{Cc}\p{Cs}]/u.test(text.replaceAll('\n', ''))
  )
    invalid(field);
  return text;
}

export function complaintInput(input: unknown) {
  const { category, message, stationId } = bodyFields(input, [
    'category',
    'message',
    'stationId',
  ]);
  if (!categories.includes(category as ComplaintCategory)) invalid('category');
  return {
    category: category as ComplaintCategory,
    message: multilineText(message, 'message', 2000),
    stationId:
      stationId === undefined ? null : uuidField(stationId, 'station ID'),
  };
}
export type ComplaintInput = ReturnType<typeof complaintInput>;

export function complaintFilter(input: unknown) {
  const { status, before } = bodyFields(input, ['status', 'before']);
  if (status !== undefined && status !== 'open' && status !== 'resolved')
    invalid('status (use open or resolved)');
  return {
    resolved: status === 'resolved',
    before: cursorField(before),
  };
}
export type ComplaintFilter = ReturnType<typeof complaintFilter>;

export function resolutionInput(input: unknown) {
  const { note } = bodyFields(input ?? {}, ['note']);
  return note === undefined ? null : multilineText(note, 'note', 500);
}
