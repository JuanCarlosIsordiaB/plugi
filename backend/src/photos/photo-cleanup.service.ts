import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { PhotoStorage } from './photo-storage.js';

const intervalMs = 60_000;
const batchSize = 100;

/**
 * Retry worker for the storage_deletions queue. It also purges abandoned uploads
 * after 24 hours and hidden or blocked photos after the 90-day audit period; the
 * charger_photos delete trigger queues their objects.
 */
@Injectable()
export class PhotoCleanup
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(PhotoCleanup.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(PhotoStorage) private readonly storage: PhotoStorage,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => this.kick(), intervalMs);
    this.timer.unref();
  }

  async onApplicationShutdown() {
    clearInterval(this.timer);
    await this.running;
  }

  /** Starts a pass in the background unless one is already running. */
  kick(): void {
    this.running ??= this.runOnce()
      .then(() => undefined)
      .catch(() => {
        this.logger.error('Photo storage cleanup pass failed.');
      })
      .finally(() => {
        this.running = undefined;
      });
  }

  /** One pass; returns how many queued objects were confirmed deleted. */
  async runOnce(): Promise<number> {
    await this.db.query(
      `DELETE FROM charger_photos WHERE id IN (
        SELECT id FROM charger_photos
        WHERE (status IN ('hidden','blocked') AND moderated_at < now() - interval '90 days')
           OR (status = 'processing' AND created_at < now() - interval '24 hours')
        LIMIT 500)`,
    );
    const { rows } = await this.db.query<{ id: string; object_key: string }>(
      `UPDATE storage_deletions SET attempts = attempts + 1,
         next_attempt_at = clock_timestamp() + least(power(2, attempts), 1440) * interval '1 minute'
       WHERE id IN (
         SELECT id FROM storage_deletions WHERE next_attempt_at <= clock_timestamp()
         ORDER BY next_attempt_at, id LIMIT ${batchSize} FOR UPDATE SKIP LOCKED)
       RETURNING id, object_key`,
    );
    let deleted = 0;
    for (const row of rows) {
      try {
        await this.storage.delete(row.object_key);
      } catch {
        continue; // Retried after the backoff stored above.
      }
      await this.db.query('DELETE FROM storage_deletions WHERE id=$1', [
        row.id,
      ]);
      deleted++;
    }
    if (deleted < rows.length)
      this.logger.warn(
        `Photo storage cleanup will retry ${rows.length - deleted} object deletions.`,
      );
    return deleted;
  }
}
