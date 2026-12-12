import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Sessions, type UserRow } from '../auth/session.service.js';
import { PhotoModeration } from '../photos/photo-moderation.service.js';
import { requireAdmin } from '../stations/stations.service.js';
import {
  page,
  pageSize,
  unknownCursor,
  type SearchInput,
  type SuspensionInput,
} from './admin-input.js';

export interface Overview {
  users: { total: number; newLast7Days: number; suspended: number };
  stations: number;
  chargers: number;
  statusReportsLast24Hours: number;
  pending: {
    proposals: number;
    complaints: number;
    messageReports: number;
    photoReports: number;
    heldPhotos: number;
  };
}

export interface AdminUserSummary {
  id: string;
  name: string;
  lastName: string | null;
  email: string;
  isAdmin: boolean;
  createdAt: Date;
  lastActiveAt: Date | null;
  suspensions: { contact: boolean; photos: boolean };
}

export interface AdminUserDetail extends AdminUserSummary {
  country: string | null;
  language: string | null;
  twoFactorEnabled: boolean;
  signInMethods: ('password' | 'google' | 'apple')[];
  counts: {
    activeSessions: number;
    statusReports: number;
    proposals: number;
    photos: number;
    contactVehicles: number;
    complaints: number;
  };
}

export interface AdminStation {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  accessType: 'public' | 'private' | 'restricted' | 'unknown';
  pricingType: 'free' | 'paid' | 'mixed' | 'unknown';
  chargerCount: number;
  counts: {
    available: number;
    occupied: number;
    out_of_service: number;
    unreported: number;
  };
  latestReportAt: Date | null;
  sources: { provider: string; sourceUrl: string }[];
  openComplaints: number;
}

// Explicit columns keep password hashes and two-factor secrets out of responses.
const summaryColumns = `u.id, u.name, u.last_name AS "lastName", u.email,
  u.is_admin AS "isAdmin", u.created_at AS "createdAt",
  (SELECT max(s.last_used_at) FROM auth_sessions s
   WHERE s.user_id = u.id AND s.expires_at > statement_timestamp()) AS "lastActiveAt",
  jsonb_build_object(
    'contact', EXISTS (SELECT 1 FROM contact_suspensions x WHERE x.user_id = u.id),
    'photos', EXISTS (SELECT 1 FROM photo_upload_suspensions x WHERE x.user_id = u.id)
  ) AS suspensions`;

// Provider identities are stored in two tables, one per sign-in route.
const hasProvider = (provider: 'google' | 'apple') => `(
  EXISTS (SELECT 1 FROM auth_provider_identities i WHERE i.user_id = u.id AND i.provider = '${provider}')
  OR EXISTS (SELECT 1 FROM auth_social_identities i WHERE i.user_id = u.id AND i.provider = '${provider}'))`;

const detailColumns = `${summaryColumns}, u.country, u.language,
  u.totp_enabled AS "twoFactorEnabled",
  array_remove(ARRAY[
    CASE WHEN u.password_hash IS NOT NULL THEN 'password' END,
    CASE WHEN ${hasProvider('google')} THEN 'google' END,
    CASE WHEN ${hasProvider('apple')} THEN 'apple' END
  ], NULL) AS "signInMethods",
  jsonb_build_object(
    'activeSessions', (SELECT count(*) FROM auth_sessions x
      WHERE x.user_id = u.id AND x.expires_at > statement_timestamp()),
    'statusReports', (SELECT count(*) FROM charger_reports x WHERE x.reporter_id = u.id),
    'proposals', (SELECT count(*) FROM station_proposals x WHERE x.author_id = u.id),
    'photos', (SELECT count(*) FROM charger_photos x
      WHERE x.author_id = u.id AND x.status <> 'processing'),
    'contactVehicles', (SELECT count(*) FROM contact_vehicles x WHERE x.owner_id = u.id),
    'complaints', (SELECT count(*) FROM complaints x WHERE x.author_id = u.id)
  ) AS counts`;

@Injectable()
export class Admin {
  constructor(
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(PhotoModeration) private readonly photos: PhotoModeration,
  ) {}

  private asAdmin<T>(
    header: string | undefined,
    work: (client: PoolClient, admin: UserRow) => Promise<T>,
  ) {
    return this.sessions.authenticated(header, (client, user) => {
      requireAdmin(user);
      return work(client, user);
    });
  }

  overview(header?: string) {
    return this.asAdmin(header, async (client) => {
      const { rows } = await client.query<Overview>(
        `SELECT
          (SELECT jsonb_build_object(
            'total', count(*),
            'newLast7Days', count(*) FILTER (WHERE created_at > statement_timestamp() - interval '7 days'),
            'suspended', (SELECT count(*) FROM (
              SELECT user_id FROM contact_suspensions UNION SELECT user_id FROM photo_upload_suspensions
            ) suspended)
          ) FROM auth_users) AS users,
          (SELECT count(*)::int FROM charging_stations) AS stations,
          (SELECT count(*)::int FROM station_chargers) AS chargers,
          (SELECT count(*)::int FROM charger_reports
           WHERE reported_at > statement_timestamp() - interval '24 hours') AS "statusReportsLast24Hours",
          jsonb_build_object(
            'proposals', (SELECT count(*) FROM station_proposals WHERE status = 'pending'),
            'complaints', (SELECT count(*) FROM complaints WHERE resolved_at IS NULL),
            'messageReports', (SELECT count(*) FROM contact_reports WHERE resolution IS NULL),
            'photoReports', (SELECT count(*) FROM photo_reports WHERE resolution IS NULL),
            'heldPhotos', (SELECT count(*) FROM charger_photos WHERE status = 'held')
          ) AS pending`,
      );
      return rows[0];
    });
  }

  users(header: string | undefined, { search, before }: SearchInput) {
    return this.asAdmin(header, async (client) => {
      if (before) {
        const cursor = await client.query(
          'SELECT 1 FROM auth_users WHERE id = $1',
          [before],
        );
        if (!cursor.rowCount) unknownCursor();
      }
      // strpos matches literally, so LIKE wildcards have no special meaning. The cursor
      // row is compared in SQL because JavaScript dates drop microseconds.
      const { rows } = await client.query<AdminUserSummary>(
        `SELECT ${summaryColumns} FROM auth_users u
         WHERE ($1 = ''
             OR strpos(lower(concat_ws(' ', u.name, u.last_name)), lower($1)) > 0
             OR strpos(lower(u.email), lower($1)) > 0)
           AND ($2::uuid IS NULL OR (u.created_at, u.id) <
             (SELECT b.created_at, b.id FROM auth_users b WHERE b.id = $2))
         ORDER BY u.created_at DESC, u.id DESC LIMIT ${pageSize + 1}`,
        [search, before],
      );
      const { items, nextCursor } = page(rows);
      return { users: items, nextCursor };
    });
  }

  user(header: string | undefined, id: string) {
    return this.asAdmin(header, (client) => this.userDetail(client, id));
  }

  suspend(
    header: string | undefined,
    id: string,
    { scope, suspended }: SuspensionInput,
  ) {
    return this.asAdmin(header, async (client, admin) => {
      // Waits for a concurrent deletion of the target and blocks a later one until
      // commit, without conflicting with the lock held by the target's own requests.
      const { rows } = await client.query<{ id: string; is_admin: boolean }>(
        'SELECT id, is_admin FROM auth_users WHERE id = $1 FOR KEY SHARE',
        [id],
      );
      const target = rows[0];
      if (!target) throw new NotFoundException('User unavailable.');
      // Lifting is always allowed: moderation queues hide who the author is, so an
      // administrator can end up suspended there.
      if (suspended && target.id === admin.id)
        throw new BadRequestException('You cannot suspend your own account.');
      if (suspended && target.is_admin)
        throw new BadRequestException(
          'Administrator accounts cannot be suspended.',
        );
      if (scope === 'photos') {
        if (suspended)
          await this.photos.suspendAuthor(client, target.id, admin.id, null);
        else await this.photos.liftSuspension(client, target.id);
      } else {
        await client.query(
          suspended
            ? 'INSERT INTO contact_suspensions (user_id) VALUES ($1) ON CONFLICT DO NOTHING'
            : 'DELETE FROM contact_suspensions WHERE user_id = $1',
          [target.id],
        );
      }
      return this.userDetail(client, target.id);
    });
  }

  stations(header: string | undefined, { search, before }: SearchInput) {
    return this.asAdmin(header, async (client) => {
      if (before) {
        const cursor = await client.query(
          'SELECT 1 FROM charging_stations WHERE id = $1',
          [before],
        );
        if (!cursor.rowCount) unknownCursor();
      }
      const { rows } = await client.query<AdminStation>(
        `WITH page AS (
           SELECT * FROM charging_stations s
           WHERE ($1 = '' OR strpos(lower(s.name), lower($1)) > 0
               OR strpos(lower(s.address), lower($1)) > 0)
             AND ($2::uuid IS NULL OR (s.name, s.id) >
               (SELECT b.name, b.id FROM charging_stations b WHERE b.id = $2))
           ORDER BY s.name, s.id LIMIT ${pageSize + 1}
         )
         SELECT page.id, page.name, page.address, page.latitude, page.longitude,
           page.access_type AS "accessType", page.pricing_type AS "pricingType", a.*,
           (SELECT coalesce(jsonb_agg(jsonb_build_object('provider', x.provider, 'sourceUrl', x.source_url)
              ORDER BY x.provider, x.external_id), '[]'::jsonb)
            FROM station_sources x WHERE x.station_id = page.id) AS sources,
           (SELECT count(*)::int FROM complaints x
            WHERE x.station_id = page.id AND x.resolved_at IS NULL) AS "openComplaints"
         FROM page CROSS JOIN LATERAL (
           SELECT count(*)::int AS "chargerCount",
             jsonb_build_object(
               'available', count(*) FILTER (WHERE c.status = 'available'),
               'occupied', count(*) FILTER (WHERE c.status = 'occupied'),
               'out_of_service', count(*) FILTER (WHERE c.status = 'out_of_service'),
               'unreported', count(*) FILTER (WHERE c.status = 'unreported')
             ) AS counts,
             max(c.reported_at) AS "latestReportAt"
           FROM charger_availability c WHERE c.station_id = page.id
         ) a ORDER BY page.name, page.id`,
        [search, before],
      );
      const { items, nextCursor } = page(rows);
      return { stations: items, nextCursor };
    });
  }

  private async userDetail(client: PoolClient, id: string) {
    const { rows } = await client.query<AdminUserDetail>(
      `SELECT ${detailColumns} FROM auth_users u WHERE u.id = $1`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('User unavailable.');
    return rows[0];
  }
}
