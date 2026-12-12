import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { page, pageSize, unknownCursor } from '../admin/admin-input.js';
import { Sessions } from '../auth/session.service.js';
import { requireAdmin } from '../stations/stations.service.js';
import type {
  ComplaintCategory,
  ComplaintFilter,
  ComplaintInput,
} from './complaint-input.js';

export interface AdminComplaint {
  id: string;
  category: ComplaintCategory;
  message: string;
  createdAt: Date;
  author: { id: string; name: string; email: string };
  station: { id: string; name: string } | null;
  resolvedAt: Date | null;
  resolutionNote: string | null;
}

@Injectable()
export class Complaints {
  constructor(@Inject(Sessions) private readonly sessions: Sessions) {}

  create(
    header: string | undefined,
    { category, message, stationId }: ComplaintInput,
  ) {
    return this.sessions.authenticated(header, async (client, user) => {
      if (stationId) {
        const station = await client.query(
          'SELECT 1 FROM charging_stations WHERE id = $1 FOR KEY SHARE',
          [stationId],
        );
        if (!station.rowCount)
          throw new NotFoundException('Station unavailable.');
      }
      // Sessions.authenticated locks the user, serializing quota checks across all of their sessions.
      const quota = await client.query<{ hits: number }>(
        `SELECT count(*)::int AS hits FROM complaints
         WHERE author_id = $1 AND created_at > statement_timestamp() - interval '24 hours'`,
        [user.id],
      );
      if (quota.rows[0].hits >= 5)
        throw new HttpException(
          'Complaint limit reached. Try again later.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      const { rows } = await client.query<{ id: string; createdAt: Date }>(
        `INSERT INTO complaints (id, author_id, category, station_id, message)
         VALUES ($1, $2, $3, $4, $5) RETURNING id, created_at AS "createdAt"`,
        [randomUUID(), user.id, category, stationId, message],
      );
      return rows[0];
    });
  }

  list(header: string | undefined, { resolved, before }: ComplaintFilter) {
    return this.sessions.authenticated(header, async (client, user) => {
      requireAdmin(user);
      if (before) {
        // An open-queue cursor stays valid after its complaint is resolved, so
        // administrators can keep paging while they work through the queue.
        const cursor = await client.query(
          'SELECT 1 FROM complaints WHERE id = $1 AND (NOT $2 OR resolved_at IS NOT NULL)',
          [before, resolved],
        );
        if (!cursor.rowCount) unknownCursor();
      }
      const [filter, column, after, direction] = resolved
        ? ['IS NOT NULL', 'resolved_at', '<', 'DESC']
        : ['IS NULL', 'created_at', '>', 'ASC'];
      const { rows } = await client.query<AdminComplaint>(
        `SELECT k.id, k.category, k.message, k.created_at AS "createdAt",
           jsonb_build_object('id', u.id, 'name', u.name, 'email', u.email) AS author,
           CASE WHEN s.id IS NOT NULL THEN jsonb_build_object('id', s.id, 'name', s.name) END AS station,
           k.resolved_at AS "resolvedAt", k.resolution_note AS "resolutionNote"
         FROM complaints k JOIN auth_users u ON u.id = k.author_id
         LEFT JOIN charging_stations s ON s.id = k.station_id
         WHERE k.resolved_at ${filter} AND ($1::uuid IS NULL OR (k.${column}, k.id) ${after}
           (SELECT b.${column}, b.id FROM complaints b WHERE b.id = $1))
         ORDER BY k.${column} ${direction}, k.id ${direction} LIMIT ${pageSize + 1}`,
        [before],
      );
      const { items, nextCursor } = page(rows);
      return { complaints: items, nextCursor };
    });
  }

  async resolve(
    header: string | undefined,
    id: string,
    note: string | null,
  ): Promise<void> {
    await this.sessions.authenticated(header, async (client, user) => {
      requireAdmin(user);
      // A concurrent resolution waits here, then no longer matches and gets 409.
      const { rowCount } = await client.query(
        `UPDATE complaints SET resolved_at = clock_timestamp(), resolved_by = $2, resolution_note = $3
         WHERE id = $1 AND resolved_at IS NULL`,
        [id, user.id, note],
      );
      if (rowCount) return;
      const existing = await client.query(
        'SELECT 1 FROM complaints WHERE id = $1',
        [id],
      );
      if (!existing.rowCount)
        throw new NotFoundException('Complaint unavailable.');
      throw new ConflictException('Complaint already resolved.');
    });
  }
}
