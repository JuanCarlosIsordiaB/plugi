import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { consumeLimit, type Queryable } from '../auth/limits.js';
import { Sessions } from '../auth/session.service.js';
import { DatabaseService } from '../database/database.service.js';
import { PhotoCleanup } from './photo-cleanup.service.js';
import { PhotoFilter } from './photo-filter.js';
import { InvalidImage, photoDerivatives, sniffImage } from './photo-image.js';
import {
  maxPhotoBytes,
  photoTermsVersion,
  type reportReasons,
} from './photo-input.js';
import {
  derivativeKey,
  derivativeSizes,
  isUploadSuspended,
  lockAuthorPhotos,
  moveDerivatives,
  photoColumns,
  photoStation,
  toPhoto,
  uploadKey,
  type Photo,
  type PhotoRow,
  type PhotoSubject,
} from './photo-records.js';
import {
  ObjectTooLarge,
  PhotoStorage,
  uploadUrlSeconds,
} from './photo-storage.js';

const pageSize = 30;
// A completion that has not finished within this window may be retried.
const completionClaimSeconds = 120;

function photoNotFound(): never {
  throw new NotFoundException('Photo unavailable.');
}

export interface PhotoSummary {
  photoCount: number;
  latestPhotoThumbnailUrl: string | null;
}

@Injectable()
export class Photos {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(PhotoStorage) private readonly storage: PhotoStorage,
    @Inject(PhotoFilter) private readonly filter: PhotoFilter,
    @Inject(PhotoCleanup) private readonly cleanup: PhotoCleanup,
  ) {}

  private async requireSubject(
    db: Queryable,
    { stationId, chargerId }: PhotoSubject,
  ) {
    if (chargerId === null) {
      const { rowCount } = await db.query(
        'SELECT 1 FROM charging_stations WHERE id=$1',
        [stationId],
      );
      if (!rowCount) throw new NotFoundException('Station unavailable.');
      return;
    }
    const { rowCount } = await db.query(
      'SELECT 1 FROM station_chargers WHERE id=$1 AND station_id=$2',
      [chargerId, stationId],
    );
    if (!rowCount)
      throw new NotFoundException('Charger unavailable at this station.');
  }

  /** Published photos newest first, plus the viewer's own non-published photos; blocked authors excluded. */
  async list(
    header: string | undefined,
    subject: PhotoSubject,
    before?: string,
  ): Promise<{ photos: Photo[] }> {
    const viewerId = await this.sessions.viewer(header);
    await this.requireSubject(this.db, subject);
    const column = subject.chargerId === null ? 'station_id' : 'charger_id';
    const subjectId = subject.chargerId ?? subject.stationId;
    let cursor: { created_at: Date; id: string } | null = null;
    if (before) {
      // Keyset paging on (created_at, id); the cursor must be a photo of this subject.
      const found = await this.db.query<{ created_at: Date; id: string }>(
        `SELECT created_at, id FROM charger_photos WHERE id = $1 AND ${column} = $2`,
        [before, subjectId],
      );
      if (!found.rows[0]) throw new BadRequestException('Unknown cursor.');
      cursor = found.rows[0];
    }
    const { rows } = await this.db.query<PhotoRow>(
      `SELECT ${photoColumns} FROM charger_photos p
       WHERE p.${column} = $1
         AND ((p.status = 'published' AND NOT EXISTS (
                SELECT 1 FROM user_blocks b WHERE b.blocker_id = $2 AND b.blocked_id = p.author_id))
              OR (p.author_id = $2 AND p.status IN ('processing', 'held', 'blocked')))
         AND ($3::timestamptz IS NULL OR (p.created_at, p.id) < ($3, $4::uuid))
       ORDER BY p.created_at DESC, p.id DESC LIMIT ${pageSize}`,
      [
        subjectId,
        viewerId ?? null,
        cursor?.created_at ?? null,
        cursor?.id ?? null,
      ],
    );
    return {
      photos: await Promise.all(
        rows.map((row) => toPhoto(this.storage, row, viewerId)),
      ),
    };
  }

  /** Published photo counts and latest thumbnails by charger or station ID, for station detail. */
  async summaries(
    subjectIds: string[],
    viewerId: string | undefined,
  ): Promise<Map<string, PhotoSummary>> {
    const { rows } = await this.db.query<{
      subject_id: string;
      count: number;
      latest: string | null;
    }>(
      `SELECT coalesce(p.charger_id, p.station_id) AS subject_id, count(*)::int AS count,
         (array_agg(p.id ORDER BY p.created_at DESC, p.id DESC))[1] AS latest
       FROM charger_photos p
       WHERE (p.charger_id = ANY($1::uuid[]) OR p.station_id = ANY($1::uuid[]))
         AND p.status = 'published'
         AND NOT EXISTS (SELECT 1 FROM user_blocks b
           WHERE b.blocker_id = $2 AND b.blocked_id = p.author_id)
       GROUP BY subject_id`,
      [subjectIds, viewerId ?? null],
    );
    return new Map(
      rows.map((row) => [
        row.subject_id,
        {
          photoCount: row.count,
          latestPhotoThumbnailUrl: row.latest
            ? this.storage.publicUrl(derivativeKey(row.latest, 400, true))
            : null,
        },
      ]),
    );
  }

  createUpload(
    header: string | undefined,
    subject: PhotoSubject,
    input: { contentType: string; bytes: number },
  ) {
    return this.sessions.authenticated(header, async (client, user) => {
      if (await isUploadSuspended(client, user.id))
        throw new ForbiddenException(
          'Photo uploads are suspended for this account.',
        );
      const terms = await client.query(
        'SELECT 1 FROM terms_acceptances WHERE user_id=$1 AND version=$2',
        [user.id, photoTermsVersion],
      );
      if (!terms.rowCount)
        throw new HttpException(
          {
            statusCode: 428,
            message: 'Accept the current photo terms first.',
            error: 'Precondition Required',
            termsVersion: photoTermsVersion,
          },
          HttpStatus.PRECONDITION_REQUIRED,
        );
      await this.requireSubject(client, subject);
      // Counted in this transaction, so rejected requests do not use quota.
      await consumeLimit(client, 'photo-upload', user.id, 20, 24 * 3600);
      const photoId = randomUUID();
      const { url, headers } = await this.storage.presignUpload(
        uploadKey(photoId),
        input.contentType,
        input.bytes,
      );
      const { rows } = await client.query<{ expiresAt: Date }>(
        `INSERT INTO charger_photos (id, charger_id, station_id, author_id, content_type, declared_bytes, upload_expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp() + $7::int * interval '1 second')
         RETURNING upload_expires_at AS "expiresAt"`,
        [
          photoId,
          subject.chargerId,
          subject.chargerId === null ? subject.stationId : null,
          user.id,
          input.contentType,
          input.bytes,
          uploadUrlSeconds,
        ],
      );
      return {
        photoId,
        uploadUrl: url,
        uploadHeaders: headers,
        expiresAt: rows[0].expiresAt,
      };
    });
  }

  async complete(
    header: string | undefined,
    { stationId, chargerId }: PhotoSubject,
    photoId: string,
  ): Promise<Photo> {
    // Claim the upload briefly; image work runs without holding a transaction.
    const { row, userId } = await this.sessions.authenticated(
      header,
      async (client, user) => {
        const { rows } = await client.query<
          PhotoRow & { completing_at: Date | null; claim_active: boolean }
        >(
          `SELECT ${photoColumns}, p.completing_at,
             p.completing_at > clock_timestamp() - $4::int * interval '1 second' AS claim_active
           FROM charger_photos p
           WHERE p.id = $1 AND p.charger_id IS NOT DISTINCT FROM $2::uuid
             AND ${photoStation} = $3
             AND p.status <> 'hidden' FOR UPDATE OF p`,
          [photoId, chargerId, stationId, completionClaimSeconds],
        );
        const found = rows[0];
        if (!found) photoNotFound();
        if (found.author_id !== user.id)
          throw new ForbiddenException(
            'Only the author can complete this photo.',
          );
        if (found.status !== 'processing' || found.claim_active)
          throw new ConflictException('Photo is already completed.');
        if (await isUploadSuspended(client, user.id))
          throw new ForbiddenException(
            'Photo uploads are suspended for this account.',
          );
        await client.query(
          'UPDATE charger_photos SET completing_at = clock_timestamp() WHERE id = $1',
          [photoId],
        );
        return { row: found, userId: user.id };
      },
    );

    let decision: 'published' | 'held' | 'blocked';
    let width: number;
    let height: number;
    try {
      const stored = await this.storage.head(uploadKey(photoId));
      if (!stored)
        throw new BadRequestException('Upload the photo before completing it.');
      if (stored.size > maxPhotoBytes) {
        await this.discard(photoId);
        throw new PayloadTooLargeException('Photos are limited to 10 MiB.');
      }
      if (stored.size !== row.declared_bytes) {
        await this.discard(photoId);
        throw new BadRequestException(
          'Uploaded size does not match the declared size.',
        );
      }
      let original: Buffer | undefined;
      try {
        original = await this.storage.read(uploadKey(photoId), maxPhotoBytes);
      } catch (error) {
        if (!(error instanceof ObjectTooLarge)) throw error;
        await this.discard(photoId);
        throw new PayloadTooLargeException('Photos are limited to 10 MiB.');
      }
      if (!original)
        throw new BadRequestException('Upload the photo before completing it.');
      if (sniffImage(original) !== row.content_type) {
        await this.discard(photoId);
        throw new BadRequestException(
          'The upload is not a valid image of the declared type.',
        );
      }
      let derivatives;
      try {
        derivatives = await photoDerivatives(original);
      } catch (error) {
        if (!(error instanceof InvalidImage)) throw error;
        await this.discard(photoId);
        throw new BadRequestException(
          'The upload is not a valid image of the declared type.',
        );
      }
      decision = await this.filter.classify(derivatives.large.data);
      const published = decision === 'published';
      await this.storage.put(
        derivativeKey(photoId, 1600, published),
        derivatives.large.data,
        'image/webp',
      );
      await this.storage.put(
        derivativeKey(photoId, 400, published),
        derivatives.thumbnail.data,
        'image/webp',
      );
      await this.storage.delete(uploadKey(photoId));
      ({ width, height } = derivatives.large);
    } catch (error) {
      // Release the claim so a retry is possible after storage or upload errors.
      await this.db.query(
        "UPDATE charger_photos SET completing_at = NULL WHERE id = $1 AND status = 'processing'",
        [photoId],
      );
      throw error;
    }

    const finished = await this.db.transaction(async (client) => {
      // Serializes with suspensions: a suspension committed before this point
      // hides the photo here; one committed after it hides the published photo.
      await lockAuthorPhotos(client, userId);
      const suspended = await isUploadSuspended(client, userId);
      const status = suspended ? 'hidden' : decision;
      const { rows } = await client.query<PhotoRow>(
        `UPDATE charger_photos p SET status = $2, width = $3, height = $4,
           completed_at = clock_timestamp(), completing_at = NULL,
           moderated_at = CASE WHEN $2 IN ('blocked', 'hidden') THEN clock_timestamp() END
         WHERE p.id = $1 AND p.status = 'processing'
         RETURNING ${photoColumns}`,
        [photoId, status, width, height],
      );
      // Moved before commit; a storage failure rolls the status change back.
      if (rows[0] && suspended && decision === 'published')
        await moveDerivatives(this.storage, photoId, false);
      return { row: rows[0] as PhotoRow | undefined, suspended };
    });
    if (!finished.row) {
      // Deleted while processing (author or account deletion). The trigger queued its
      // keys earlier, so queue the derivatives written since then again.
      await this.db.query(
        'INSERT INTO storage_deletions (object_key) SELECT unnest($1::text[])',
        [
          [true, false].flatMap((published) =>
            derivativeSizes.map((size) =>
              derivativeKey(photoId, size, published),
            ),
          ),
        ],
      );
      this.cleanup.kick();
      photoNotFound();
    }
    if (finished.suspended)
      throw new ForbiddenException(
        'Photo uploads are suspended for this account.',
      );
    return toPhoto(this.storage, finished.row, userId);
  }

  private async discard(photoId: string) {
    await this.db.query('DELETE FROM charger_photos WHERE id = $1', [photoId]);
    this.cleanup.kick();
  }

  /** Authors delete their own photos; administrators delete any photo, including hidden ones. */
  async remove(
    header: string | undefined,
    { stationId, chargerId }: PhotoSubject,
    photoId: string,
  ): Promise<void> {
    await this.sessions.authenticated(header, async (client, user) => {
      const { rows } = await client.query<{ author_id: string }>(
        `SELECT p.author_id FROM charger_photos p
         WHERE p.id = $1 AND p.charger_id IS NOT DISTINCT FROM $2::uuid
           AND ${photoStation} = $3 AND (p.status <> 'hidden' OR $4)
         FOR UPDATE OF p`,
        [photoId, chargerId, stationId, user.is_admin],
      );
      if (!rows[0]) photoNotFound();
      if (rows[0].author_id !== user.id && !user.is_admin)
        throw new ForbiddenException(
          'Only the author or an administrator can delete this photo.',
        );
      // The delete trigger queues every object key for the cleanup worker.
      await client.query('DELETE FROM charger_photos WHERE id = $1', [photoId]);
    });
    this.cleanup.kick();
  }

  /** Locks a published photo another user may act on. */
  private async publishedPhoto(
    client: PoolClient,
    photoId: string,
    userId: string,
  ) {
    const { rows } = await client.query<{ author_id: string }>(
      "SELECT author_id FROM charger_photos WHERE id = $1 AND status = 'published' FOR KEY SHARE",
      [photoId],
    );
    if (!rows[0]) photoNotFound();
    if (rows[0].author_id === userId)
      throw new ForbiddenException(
        'Authors cannot do this with their own photo.',
      );
    return rows[0].author_id;
  }

  async report(
    header: string | undefined,
    photoId: string,
    reason: (typeof reportReasons)[number],
  ): Promise<void> {
    await this.sessions.authenticated(header, async (client, user) => {
      await this.publishedPhoto(client, photoId, user.id);
      await consumeLimit(client, 'photo-report', user.id, 5, 60);
      await client.query(
        `INSERT INTO photo_reports (id, photo_id, reporter_id, reason) VALUES ($1, $2, $3, $4)
         ON CONFLICT (photo_id, reporter_id) DO NOTHING`,
        [randomUUID(), photoId, user.id, reason],
      );
    });
  }

  async blockAuthor(
    header: string | undefined,
    photoId: string,
  ): Promise<void> {
    await this.sessions.authenticated(header, async (client, user) => {
      const authorId = await this.publishedPhoto(client, photoId, user.id);
      await client.query(
        `INSERT INTO user_blocks (id, blocker_id, blocked_id) VALUES ($1, $2, $3)
         ON CONFLICT (blocker_id, blocked_id) DO NOTHING`,
        [randomUUID(), user.id, authorId],
      );
    });
  }

  blocked(header: string | undefined) {
    return this.sessions.authenticated(header, async (client, user) => {
      const { rows } = await client.query<{ id: string; blockedAt: Date }>(
        `SELECT id, created_at AS "blockedAt" FROM user_blocks
         WHERE blocker_id = $1 ORDER BY created_at DESC, id DESC`,
        [user.id],
      );
      // Never identify the blocked user; the block ID is opaque.
      return {
        blocked: rows.map((row) => ({
          id: row.id,
          label: 'Photo author',
          blockedAt: row.blockedAt,
        })),
      };
    });
  }

  async unblock(header: string | undefined, blockId: string): Promise<void> {
    await this.sessions.authenticated(header, async (client, user) => {
      const { rowCount } = await client.query(
        'DELETE FROM user_blocks WHERE id = $1 AND blocker_id = $2',
        [blockId, user.id],
      );
      if (!rowCount) throw new NotFoundException('Block not found.');
    });
  }

  async acceptTerms(
    header: string | undefined,
    version: string,
  ): Promise<void> {
    await this.sessions.authenticated(header, async (client, user) => {
      await client.query(
        `INSERT INTO terms_acceptances (user_id, version) VALUES ($1, $2)
         ON CONFLICT (user_id, version) DO NOTHING`,
        [user.id, version],
      );
    });
  }
}
