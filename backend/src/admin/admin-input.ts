import { BadRequestException } from '@nestjs/common';
import { bodyFields, uuidField } from '../auth/input.js';

export const pageSize = 50;

/** Splits a query that fetched one row past the page size into a page and its cursor. */
export function page<Row extends { id: string }>(rows: Row[]) {
  const items = rows.slice(0, pageSize);
  return {
    items,
    nextCursor: rows.length > pageSize ? items[pageSize - 1].id : null,
  };
}

export function unknownCursor(): never {
  throw new BadRequestException('Unknown cursor.');
}

export function cursorField(value: unknown): string | null {
  return value === undefined ? null : uuidField(value, 'cursor');
}

export function searchInput(input: unknown) {
  const { q, before } = bodyFields(input, ['q', 'before']);
  const search = q === undefined ? '' : q;
  if (
    typeof search !== 'string' ||
    search.trim().length > 100 ||
    /[\p{Cc}\p{Cs}]/u.test(search)
  )
    throw new BadRequestException('Invalid search.');
  return { search: search.trim(), before: cursorField(before) };
}
export type SearchInput = ReturnType<typeof searchInput>;

export function suspensionInput(input: unknown) {
  const { scope, suspended } = bodyFields(input, ['scope', 'suspended']);
  if (scope !== 'contact' && scope !== 'photos')
    throw new BadRequestException('Invalid suspension scope.');
  if (typeof suspended !== 'boolean')
    throw new BadRequestException('Invalid suspended value.');
  return { scope, suspended } as {
    scope: 'contact' | 'photos';
    suspended: boolean;
  };
}
export type SuspensionInput = ReturnType<typeof suspensionInput>;
