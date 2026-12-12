import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Sessions } from '../auth/session.service.js';
import { requireAdmin } from '../stations/stations.service.js';
import type {
  ModeratedStatus,
  ResolveAction,
  ReviewAction,
} from './photo-input.js';
import {
  lockAuthorPhotos,
  moveDerivatives,
  photoColumns,
  toPhoto,
  type PhotoRow,
} from './photo-records.js';
import { PhotoStorage } from './photo-storage.js';

// A stable pseudonym lets moderators group an author's photos without identifying them.
const adminColumns = `${photoColumns},
  'Author ' || left(md5(p.author_id::text), 8) AS author_label,
  (SELECT count(*)::int FROM photo_reports r WHERE r.photo_id = p.id AND r.resolution IS NULL) AS open_reports`;

type AdminRow = PhotoRow & { author_label: string; open_reports: number };

@Injectable()
export class PhotoModeration {
  constructor(
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(PhotoStorage) private readonly storage: PhotoStorage,
  ) {}

  private async adminPhoto(row: AdminRow) {
    return {
      ...(await toPhoto(this.storage, row, undefined)),
      authorLabel: row.author_label,
      reportCount: row.open_reports,
    };
  }

  list(
    header: string | undefined,
    filter: { status: ModeratedStatus | null; reported: boolean },
  ) {
    return this.sessions.authenticated(header, async (client, user) => {
      requireAdmin(user);
      const { rows } = await client.query<AdminRow>(
        `SELECT ${adminColumns} FROM charger_photos p
         JOIN station_chargers c ON c.id = p.charger_id
         WHERE p.status <> 'processing' AND ($1::text IS NULL OR p.status = $1)
           AND (NOT $2 OR EXISTS (SELECT 1 FROM photo_reports r
                 WHERE r.photo_id = p.id AND r.resolution IS NULL))
         ORDER BY p.created_at DESC, p.id DESC LIMIT 100`,
        [filter.status, filter.reported],
      );
      return {
        photos: await Promise.all(rows.map((row) => this.adminPhoto(row))),
      };
    });
  }

  review(
    header: string | undefined,
    photoId: string,
    action: ReviewAction,
    note: string | null,
  ) {
    return this.sessions.authenticated(header, async (client, user) => {
      requireAdmin(user);
      if (action === 'suspend_author') {
        const { rows } = await client.query<{ author_id: string }>(
          'SELECT author_id FROM charger_photos WHERE id = $1',
          [photoId],
        );
        if (!rows[0]) throw new NotFoundException('Photo unavailable.');
        await this.lockAuthor(client, rows[0].author_id);
      }
      const row = await this.lockPhoto(client, photoId);
      if (row.status === 'processing')
        throw new ConflictException('Photo is still processing.');
      if (action === 'publish') {
        if (row.status !== 'published')
          await moveDerivatives(this.storage, photoId, true);
        await client.query(
          `UPDATE charger_photos SET status = 'published', moderated_at = clock_timestamp(),
             moderation_note = $2 WHERE id = $1`,
          [photoId, note],
        );
      } else {
        await this.hide(client, row, note);
        await this.resolveOpen(client, photoId, action, user.id);
        if (action === 'suspend_author')
          await this.suspendAuthor(client, row.author_id, user.id, note);
      }
      return this.adminPhoto(await this.lockPhoto(client, photoId));
    });
  }

  reports(header: string | undefined) {
    return this.sessions.authenticated(header, async (client, user) => {
      requireAdmin(user);
      const { rows } = await client.query<
        AdminRow & { report_id: string; reason: string; reported_at: Date }
      >(
        `SELECT r.id AS report_id, r.reason, r.created_at AS reported_at, ${adminColumns}
         FROM photo_reports r JOIN charger_photos p ON p.id = r.photo_id
         JOIN station_chargers c ON c.id = p.charger_id
         WHERE r.resolution IS NULL ORDER BY r.created_at, r.id LIMIT 100`,
      );
      return {
        reports: await Promise.all(
          rows.map(async (row) => ({
            id: row.report_id,
            reason: row.reason,
            createdAt: row.reported_at,
            photo: await this.adminPhoto(row),
          })),
        ),
      };
    });
  }

  async resolve(
    header: string | undefined,
    reportId: string,
    action: ResolveAction,
  ): Promise<void> {
    await this.sessions.authenticated(header, async (client, user) => {
      requireAdmin(user);
      if (action === 'suspend_author') {
        const reported = await client.query<{ author_id: string }>(
          `SELECT p.author_id FROM photo_reports r JOIN charger_photos p ON p.id = r.photo_id
           WHERE r.id = $1`,
          [reportId],
        );
        if (!reported.rows[0]) throw new NotFoundException('Report not found.');
        await this.lockAuthor(client, reported.rows[0].author_id);
      }
      const { rows } = await client.query<{ photo_id: string }>(
        'SELECT photo_id FROM photo_reports WHERE id = $1 AND resolution IS NULL FOR UPDATE',
        [reportId],
      );
      if (!rows[0]) throw new NotFoundException('Report not found.');
      const photoId = rows[0].photo_id;
      if (action === 'dismiss') {
        await client.query(
          `UPDATE photo_reports SET resolution = 'dismiss', resolved_at = clock_timestamp(),
             resolved_by = $2 WHERE id = $1`,
          [reportId, user.id],
        );
        return;
      }
      const row = await this.lockPhoto(client, photoId);
      await this.hide(client, row, null);
      await this.resolveOpen(client, photoId, action, user.id);
      if (action === 'suspend_author')
        await this.suspendAuthor(client, row.author_id, user.id, null);
    });
  }

  private async lockPhoto(client: PoolClient, photoId: string) {
    const { rows } = await client.query<AdminRow>(
      `SELECT ${adminColumns} FROM charger_photos p
       JOIN station_chargers c ON c.id = p.charger_id WHERE p.id = $1 FOR UPDATE OF p`,
      [photoId],
    );
    if (!rows[0]) throw new NotFoundException('Photo unavailable.');
    return rows[0];
  }

  /** Removes a photo from the public prefix before the status change commits. */
  private async hide(client: PoolClient, row: PhotoRow, note: string | null) {
    if (row.status === 'processing') return;
    if (row.status === 'published')
      await moveDerivatives(this.storage, row.id, false);
    await client.query(
      `UPDATE charger_photos SET status = 'hidden', moderated_at = clock_timestamp(),
         moderation_note = COALESCE($2, moderation_note) WHERE id = $1`,
      [row.id, note],
    );
  }

  private async resolveOpen(
    client: PoolClient,
    photoId: string,
    action: 'hide' | 'suspend_author',
    adminId: string,
  ) {
    await client.query(
      `UPDATE photo_reports SET resolution = $2, resolved_at = clock_timestamp(), resolved_by = $3
       WHERE photo_id = $1 AND resolution IS NULL`,
      [photoId, action, adminId],
    );
  }

  /**
   * Locks the author before any of their photos: account row, author lock, then
   * photo rows. Account deletion and photo completion use the same order.
   */
  private async lockAuthor(client: PoolClient, authorId: string) {
    const { rowCount } = await client.query(
      'SELECT 1 FROM auth_users WHERE id = $1 FOR KEY SHARE',
      [authorId],
    );
    if (!rowCount) throw new NotFoundException('User unavailable.');
    await lockAuthorPhotos(client, authorId);
  }

  /**
   * Suspends uploads and hides every published photo by the author. Runs in the
   * caller's transaction, which must not hold other authors' photo locks.
   */
  async suspendAuthor(
    client: PoolClient,
    authorId: string,
    adminId: string,
    note: string | null,
  ) {
    await this.lockAuthor(client, authorId);
    await client.query(
      `INSERT INTO photo_upload_suspensions (user_id, suspended_by, note) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO NOTHING`,
      [authorId, adminId, note],
    );
    const { rows } = await client.query<PhotoRow>(
      `SELECT ${photoColumns} FROM charger_photos p
       JOIN station_chargers c ON c.id = p.charger_id
       WHERE p.author_id = $1 AND p.status = 'published' FOR UPDATE OF p`,
      [authorId],
    );
    for (const row of rows) await this.hide(client, row, note);
  }

  /** Restores uploads; photos hidden by the suspension stay hidden until reviewed. */
  async liftSuspension(client: PoolClient, authorId: string) {
    await this.lockAuthor(client, authorId);
    await client.query(
      'DELETE FROM photo_upload_suspensions WHERE user_id = $1',
      [authorId],
    );
  }
}
