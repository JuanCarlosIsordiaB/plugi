import type { PoolClient } from 'pg';
import { storageUnavailable, type PhotoStorage } from './photo-storage.js';

export type PhotoStatus =
  'processing' | 'published' | 'held' | 'blocked' | 'hidden';

/** What a photo shows: one charger, or the whole station when chargerId is null. */
export interface PhotoSubject {
  stationId: string;
  chargerId: string | null;
}

export interface PhotoRow {
  id: string;
  charger_id: string | null;
  station_id: string;
  author_id: string;
  status: PhotoStatus;
  content_type: string;
  declared_bytes: number;
  width: number | null;
  height: number | null;
  created_at: Date;
}

/** The station of photo `p`: its own for station photos, its charger's otherwise. */
export const photoStation = `coalesce(p.station_id,
  (SELECT c.station_id FROM station_chargers c WHERE c.id = p.charger_id))`;

export const photoColumns = `p.id, p.charger_id, ${photoStation} AS station_id, p.author_id, p.status,
  p.content_type, p.declared_bytes, p.width, p.height, p.created_at`;

export interface Photo {
  id: string;
  chargerId: string | null;
  stationId: string;
  status: PhotoStatus;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  width: number | null;
  height: number | null;
  createdAt: Date;
  mine: boolean;
}

export const derivativeSizes = [1600, 400] as const;

/** Published derivatives live under the public photos/ prefix; all others under held/. */
export function derivativeKey(
  id: string,
  size: (typeof derivativeSizes)[number],
  published: boolean,
): string {
  return (published ? 'photos/' : 'held/') + id + '/' + size + '.webp';
}

export const uploadKey = (id: string) => 'uploads/' + id;

/** Serializes a photo without exposing its author. */
export async function toPhoto(
  storage: PhotoStorage,
  row: PhotoRow,
  viewerId: string | undefined,
): Promise<Photo> {
  let imageUrl: string | null = null;
  let thumbnailUrl: string | null = null;
  if (row.status === 'published') {
    imageUrl = storage.publicUrl(derivativeKey(row.id, 1600, true));
    thumbnailUrl = storage.publicUrl(derivativeKey(row.id, 400, true));
  } else if (row.status !== 'processing') {
    [imageUrl, thumbnailUrl] = await Promise.all([
      storage.signedViewUrl(derivativeKey(row.id, 1600, false)),
      storage.signedViewUrl(derivativeKey(row.id, 400, false)),
    ]);
  }
  return {
    id: row.id,
    chargerId: row.charger_id,
    stationId: row.station_id,
    status: row.status,
    imageUrl,
    thumbnailUrl,
    width: row.width,
    height: row.height,
    createdAt: row.created_at,
    mine: viewerId !== undefined && row.author_id === viewerId,
  };
}

/**
 * Moves both derivatives between the public and held prefixes. All copies finish
 * before any source is deleted, and a size whose source is gone but whose
 * destination exists counts as moved, so a retry after a partial failure succeeds.
 */
export async function moveDerivatives(
  storage: PhotoStorage,
  id: string,
  toPublic: boolean,
): Promise<void> {
  const moves = derivativeSizes.map((size) => ({
    from: derivativeKey(id, size, !toPublic),
    to: derivativeKey(id, size, toPublic),
  }));
  for (const { from, to } of moves) {
    if (await storage.head(from)) await storage.copy(from, to);
    else if (!(await storage.head(to))) storageUnavailable();
  }
  for (const { from } of moves) await storage.delete(from);
}

/** Transaction lock that serializes completions with suspensions of the same author. */
export async function lockAuthorPhotos(
  client: PoolClient,
  authorId: string,
): Promise<void> {
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('photo-author:' || $1::text, 0))",
    [authorId],
  );
}

export async function isUploadSuspended(
  client: PoolClient,
  userId: string,
): Promise<boolean> {
  const { rowCount } = await client.query(
    'SELECT 1 FROM photo_upload_suspensions WHERE user_id=$1',
    [userId],
  );
  return !!rowCount;
}
