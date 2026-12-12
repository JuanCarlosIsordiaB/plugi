import { randomBytes, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { AuthMail } from '../src/auth/auth-mail.service.js';
import { hashPassword } from '../src/auth/credentials.js';
import { Sessions } from '../src/auth/session.service.js';
import { readPostgresConfig } from '../src/database/database.config.js';
import { DatabaseService } from '../src/database/database.service.js';
import { loadBackendEnv } from '../src/environment.js';
import { PhotoStorage } from '../src/photos/photo-storage.js';

const schema = 'admin_test_' + randomUUID().replaceAll('-', '');
const isoTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Tracks object keys only; image processing is covered by the photo suite. */
class KeyStorage {
  readonly keys = new Set<string>();
  publicUrl(key: string) {
    return 'https://cdn.test/' + key;
  }
  presignUpload(key: string) {
    return Promise.resolve({ url: 'memory://' + key, headers: {} });
  }
  signedViewUrl(key: string) {
    return Promise.resolve('https://signed.test/' + key);
  }
  head(key: string) {
    return Promise.resolve(
      this.keys.has(key) ? { size: 1, contentType: 'image/webp' } : undefined,
    );
  }
  copy(_from: string, to: string) {
    this.keys.add(to);
    return Promise.resolve();
  }
  delete(key: string) {
    this.keys.delete(key);
    return Promise.resolve();
  }
}

describe.runIf(process.env.AUTH_TEST_POSTGRES === '1')(
  'administration and complaints over HTTP and PostgreSQL',
  () => {
    let adminPool: Pool;
    let pool: Pool;
    let app: INestApplication<App>;
    let server: App;
    let storage: KeyStorage;
    let admin: { id: string; token: string };

    const as = (
      token: string | undefined,
      method: 'get' | 'post',
      path: string,
    ) => {
      const call = request(server)[method]('/api/v1/' + path);
      return token ? call.auth(token, { type: 'bearer' }) : call;
    };
    const list = async (path: string) =>
      (await as(admin.token, 'get', path).expect(200)).body;

    async function account(
      fields: {
        admin?: boolean;
        name?: string;
        lastName?: string;
        email?: string;
        passwordHash?: string;
      } = {},
    ) {
      const id = randomUUID();
      const token = await app
        .get(DatabaseService)
        .transaction(async (client) => {
          await client.query(
            'INSERT INTO auth_users (id,email,name,last_name,password_hash,is_admin) VALUES ($1,$2,$3,$4,$5,$6)',
            [
              id,
              fields.email ?? id + '@example.test',
              fields.name ?? 'Fixture',
              fields.lastName ?? null,
              fields.passwordHash ?? null,
              !!fields.admin,
            ],
          );
          return (await app.get(Sessions).issue(client, id)).accessToken;
        });
      return { id, token };
    }

    async function station(name = 'Lot', address = '1 Street') {
      const id = randomUUID();
      const chargerId = randomUUID();
      await pool.query(
        'INSERT INTO charging_stations (id,name,address,latitude,longitude) VALUES ($1,$2,$3,19.4,-99.1)',
        [id, name, address],
      );
      await pool.query(
        "INSERT INTO station_chargers (id,station_id,position,label) VALUES ($1,$2,0,'Bay 1')",
        [chargerId, id],
      );
      return { id, chargerId };
    }

    async function photo(
      authorId: string,
      chargerId: string,
      status = 'published',
    ) {
      const id = randomUUID();
      const processing = status === 'processing';
      await pool.query(
        `INSERT INTO charger_photos (id,charger_id,author_id,status,content_type,declared_bytes,width,height,upload_expires_at,completed_at)
         VALUES ($1,$2,$3,$4,'image/jpeg',10,$5,$5,now(),$6)`,
        [
          id,
          chargerId,
          authorId,
          status,
          processing ? null : 100,
          processing ? null : new Date(),
        ],
      );
      if (!processing)
        for (const size of [1600, 400])
          storage.keys.add(
            `${status === 'published' ? 'photos' : 'held'}/${id}/${size}.webp`,
          );
      return id;
    }

    const suspend = (
      id: string,
      scope: string,
      suspended: boolean,
      token = admin.token,
    ) =>
      as(token, 'post', 'admin/users/' + id + '/suspensions').send({
        scope,
        suspended,
      });

    /** Follows nextCursor to the end and returns the page sizes and all IDs. */
    async function drain(path: string, key: string) {
      const sizes: number[] = [];
      const ids: string[] = [];
      let cursor: string | null = null;
      do {
        const body = (await list(
          path +
            (cursor
              ? (path.includes('?') ? '&' : '?') + 'before=' + cursor
              : ''),
        )) as { nextCursor: string | null } & Record<string, { id: string }[]>;
        sizes.push(body[key].length);
        ids.push(...body[key].map((item) => item.id));
        cursor = body.nextCursor;
      } while (cursor && sizes.length < 10);
      return { sizes, ids };
    }

    beforeAll(async () => {
      loadBackendEnv();
      const config = readPostgresConfig(process.env);
      adminPool = new Pool(config);
      await adminPool.query('CREATE SCHEMA ' + schema);
      pool = new Pool({ ...config, options: '-c search_path=' + schema });
      const directory = new URL('../migrations/', import.meta.url);
      for (const file of (await readdir(directory)).sort())
        await pool.query(await readFile(new URL(file, directory), 'utf8'));
      vi.stubEnv('AUTH_ENCRYPTION_KEY', randomBytes(32).toString('hex'));
      vi.stubEnv('PHOTO_FILTER', 'stub');
      storage = new KeyStorage();
      const fixture = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(DatabaseService)
        .useValue(new DatabaseService(pool))
        .overrideProvider(AuthMail)
        .useValue({ send: vi.fn() })
        .overrideProvider(PhotoStorage)
        .useValue(storage)
        .compile();
      app = fixture.createNestApplication();
      await app.listen(0, '127.0.0.1');
      server = app.getHttpServer();
    });

    afterAll(async () => {
      vi.unstubAllEnvs();
      if (app) await app.close();
      else if (pool) await pool.end();
      if (adminPool) {
        try {
          await adminPool.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
        } finally {
          await adminPool.end();
        }
      }
    });

    beforeEach(async () => {
      await pool.query(
        'TRUNCATE auth_users, auth_rate_limits, charging_stations, storage_deletions, apple_token_revocations CASCADE',
      );
      storage.keys.clear();
      admin = await account({ admin: true, name: 'Moderator' });
    });

    it('requires a session and the administrator role on every admin route', async () => {
      const member = await account();
      const id = randomUUID();
      const routes = [
        ['get', 'admin/overview'],
        ['get', 'admin/users'],
        ['get', 'admin/users/' + id],
        [
          'post',
          'admin/users/' + id + '/suspensions',
          { scope: 'contact', suspended: true },
        ],
        ['get', 'admin/stations'],
        ['get', 'admin/complaints'],
        ['post', 'admin/complaints/' + id + '/resolve', {}],
      ] as const;
      for (const [method, path, body] of routes) {
        await as(undefined, method, path).send(body).expect(401);
        await as('x'.repeat(43), method, path).send(body).expect(401);
        const denied = await as(member.token, method, path)
          .send(body)
          .expect(403);
        expect(denied.headers['cache-control']).toBe('no-store');
      }
      // Revoking the role takes effect on the next request of the same session.
      await as(admin.token, 'get', 'admin/overview').expect(200);
      await pool.query('UPDATE auth_users SET is_admin=false WHERE id=$1', [
        admin.id,
      ]);
      await as(admin.token, 'get', 'admin/overview').expect(403);
    });

    it('exposes the administrator flag in the session profile', async () => {
      const member = await account();
      for (const [token, isAdmin] of [
        [admin.token, true],
        [member.token, false],
      ] as const)
        expect(
          (await as(token, 'get', 'account/profile').expect(200)).body,
        ).toMatchObject({ isAdmin });
    });

    it('summarizes accounts, stations, and pending work', async () => {
      const member = await account();
      const other = await account();
      await pool.query(
        "UPDATE auth_users SET created_at=now()-interval '8 days' WHERE id=$1",
        [other.id],
      );
      const { chargerId } = await station();
      await photo(member.id, chargerId, 'held');
      const reported = await photo(member.id, chargerId);
      await pool.query(
        "INSERT INTO photo_reports (id,photo_id,reporter_id,reason) VALUES ($1,$2,$3,'spam')",
        [randomUUID(), reported, other.id],
      );
      await pool.query(
        "INSERT INTO charger_reports (charger_id,reporter_id,status,reported_at) VALUES ($1,$2,'available',now()),($1,$2,'available',now()-interval '25 hours')",
        [chargerId, member.id],
      );
      await pool.query(
        "INSERT INTO station_proposals (id,author_id,station) VALUES ($1,$2,'{}')",
        [randomUUID(), member.id],
      );
      await as(member.token, 'post', 'complaints')
        .send({ category: 'app', message: 'Slow' })
        .expect(201);
      // Both suspensions on one account count once.
      await suspend(member.id, 'contact', true).expect(200);
      await pool.query(
        'INSERT INTO photo_upload_suspensions (user_id) VALUES ($1),($2)',
        [member.id, other.id],
      );
      const overview = await as(admin.token, 'get', 'admin/overview').expect(
        200,
      );
      expect(overview.headers['cache-control']).toBe('no-store');
      expect(overview.body).toEqual({
        users: { total: 3, newLast7Days: 2, suspended: 2 },
        stations: 1,
        chargers: 1,
        statusReportsLast24Hours: 1,
        pending: {
          proposals: 1,
          complaints: 1,
          messageReports: 0,
          photoReports: 1,
          heldPhotos: 1,
        },
      });
    });

    it('searches users literally by name, last name, full name, and email', async () => {
      const percent = await account({ name: '100% Ana', lastName: 'López' });
      const underscore = await account({
        name: 'Bob',
        lastName: 'Stone',
        email: 'bob_stone@mail.test',
      });
      const plain = await account({
        name: 'Bobby',
        email: 'bobxstone@mail.test',
      });
      const search = async (q: string) =>
        (
          (await list('admin/users?q=' + encodeURIComponent(q))) as {
            users: { id: string }[];
          }
        ).users
          .map((user) => user.id)
          .sort();
      expect(await search('%')).toEqual([percent.id]);
      expect(await search('b_s')).toEqual([underscore.id]);
      expect(await search('  BOB STONE ')).toEqual([underscore.id]);
      expect(await search('LÓPEZ')).toEqual([percent.id]);
      expect(await search('bob')).toEqual([underscore.id, plain.id].sort());
      expect(await search('\\')).toEqual([]);
      expect(await search("' OR true --")).toEqual([]);
      expect(await search('   ')).toHaveLength(4);

      for (const query of [
        'q=' + 'a'.repeat(101),
        'q=a%00b',
        'q=a&q=b',
        'before=',
        'before=1',
        'before=' + randomUUID(),
        'limit=5',
      ])
        for (const path of ['admin/users?', 'admin/stations?'])
          await as(admin.token, 'get', path + query).expect(400);
    });

    it('pages users past 50 with tied and sub-millisecond timestamps', async () => {
      await pool.query(
        `INSERT INTO auth_users (id,email,name,created_at)
         SELECT gen_random_uuid(), 'bulk' || n || '@example.test', 'Bulk',
           CASE WHEN n <= 60 THEN timestamptz '2026-01-01 00:00:00.123456'
                ELSE timestamptz '2026-01-02 00:00:00.5' + n * interval '1 microsecond' END
         FROM generate_series(1,120) n`,
      );
      const { rows } = await pool.query<{ id: string }>(
        "SELECT id FROM auth_users WHERE name='Bulk' ORDER BY created_at DESC, id DESC",
      );
      const { sizes, ids } = await drain('admin/users?q=bulk', 'users');
      expect(sizes).toEqual([50, 50, 20]);
      expect(ids).toEqual(rows.map((row) => row.id));
      // An exactly full page is the last one.
      await pool.query(
        "DELETE FROM auth_users WHERE name='Bulk' AND id <> ALL($1::uuid[])",
        [ids.slice(0, 50)],
      );
      expect((await drain('admin/users?q=bulk', 'users')).sizes).toEqual([50]);
    });

    it('returns user detail without credentials, tokens, or vehicle identifiers', async () => {
      const member = await account({
        lastName: 'Driver',
        passwordHash: 'hash-marker',
      });
      const { id: stationId, chargerId } = await station();
      await photo(member.id, chargerId, 'held');
      await photo(member.id, chargerId, 'processing');
      await pool.query(
        "UPDATE auth_users SET totp_secret='totp-marker', totp_enabled=true, country='MX', language='es' WHERE id=$1",
        [member.id],
      );
      // The same provider in both identity tables is listed once.
      for (const table of [
        'auth_provider_identities',
        'auth_social_identities',
      ])
        await pool.query(
          `INSERT INTO ${table} (provider,subject,user_id) VALUES ('google','subject-marker',$1)`,
          [member.id],
        );
      await pool.query(
        "INSERT INTO auth_social_identities (provider,subject,user_id) VALUES ('apple','subject-marker',$1)",
        [member.id],
      );
      await pool.query(
        "INSERT INTO contact_vehicles (id,owner_id,vin,plate,plate_country,plate_region) VALUES ($1,$2,'VIN-MARKER','PLATE-MARKER','MX','')",
        [randomUUID(), member.id],
      );
      // An expired session affects neither the count nor the latest activity.
      await pool.query(
        `INSERT INTO auth_sessions (id,user_id,access_hash,refresh_hash,access_expires_at,expires_at,last_used_at)
         VALUES ($1,$2,'access-marker','refresh-marker',now(),now()-interval '1 minute','2999-01-01')`,
        [randomUUID(), member.id],
      );
      await as(member.token, 'post', 'complaints')
        .send({ category: 'station', message: 'Broken', stationId })
        .expect(201);

      const summary = {
        id: member.id,
        name: 'Fixture',
        lastName: 'Driver',
        email: member.id + '@example.test',
        isAdmin: false,
        createdAt: expect.stringMatching(isoTimestamp),
        lastActiveAt: expect.stringMatching(/^2(?!999)\d{3}-/),
        suspensions: { contact: false, photos: false },
      };
      const detail = await list('admin/users/' + member.id);
      expect(detail).toEqual({
        ...summary,
        country: 'MX',
        language: 'es',
        twoFactorEnabled: true,
        signInMethods: ['password', 'google', 'apple'],
        counts: {
          activeSessions: 1,
          statusReports: 0,
          proposals: 0,
          photos: 1,
          contactVehicles: 1,
          complaints: 1,
        },
      });
      const users = await list('admin/users?q=driver');
      expect(users).toEqual({ users: [summary], nextCursor: null });
      const everything = JSON.stringify([
        detail,
        users,
        await list('admin/stations'),
        await list('admin/complaints'),
      ]);
      expect(everything).not.toMatch(/marker|hash|secret|token/i);

      await as(admin.token, 'get', 'admin/users/' + randomUUID()).expect(404);
      await as(admin.token, 'get', 'admin/users/1').expect(400);
      await pool.query('DELETE FROM auth_sessions WHERE user_id=$1', [
        member.id,
      ]);
      expect(await list('admin/users/' + member.id)).toMatchObject({
        lastActiveAt: null,
      });
    });

    it('suspends and restores driver messages', async () => {
      const sender = await account();
      const owner = await account();
      await pool.query(
        "INSERT INTO contact_vehicles (id,owner_id,plate,plate_country,plate_region) VALUES ($1,$2,'ABC123','MX','CDMX')",
        [randomUUID(), owner.id],
      );
      const send = () =>
        as(sender.token, 'post', 'vehicle-contact').send({
          plate: 'ABC123',
          plateCountry: 'MX',
          plateRegion: 'CDMX',
        });
      for (let repeat = 0; repeat < 2; repeat++)
        expect(
          (await suspend(sender.id, 'contact', true).expect(200)).body,
        ).toMatchObject({
          id: sender.id,
          suspensions: { contact: true, photos: false },
          counts: { contactVehicles: 0 },
        });
      await send().expect(403);
      for (let repeat = 0; repeat < 2; repeat++)
        expect(
          (await suspend(sender.id, 'contact', false).expect(200)).body
            .suspensions,
        ).toEqual({ contact: false, photos: false });
      const sent = await send();
      expect(sent.body).toEqual({ accepted: true });
      expect(
        (await pool.query('SELECT 1 FROM contact_messages')).rowCount,
      ).toBe(1);
    });

    it('suspends uploads, hides published photos, and restores uploads only', async () => {
      const author = await account();
      const { id: stationId, chargerId } = await station();
      const gallery = 'stations/' + stationId + '/chargers/' + chargerId;
      await as(author.token, 'post', 'account/terms')
        .send({ version: 'photos-2026-12' })
        .expect(204);
      const upload = () =>
        as(author.token, 'post', gallery + '/photos/uploads').send({
          contentType: 'image/jpeg',
          bytes: 10,
        });
      const published = await photo(author.id, chargerId);
      const held = await photo(author.id, chargerId, 'held');
      const visible = async () =>
        (await as(undefined, 'get', gallery + '/photos').expect(200)).body
          .photos as unknown[];
      expect(await visible()).toHaveLength(1);

      for (let repeat = 0; repeat < 2; repeat++)
        expect(
          (await suspend(author.id, 'photos', true).expect(200)).body
            .suspensions,
        ).toEqual({ contact: false, photos: true });
      expect(await visible()).toEqual([]);
      expect(storage.keys.has('photos/' + published + '/1600.webp')).toBe(
        false,
      );
      expect(storage.keys.has('held/' + published + '/1600.webp')).toBe(true);
      await upload().expect(403);
      const { rows } = await pool.query<{ suspended_by: string }>(
        'SELECT suspended_by FROM photo_upload_suspensions WHERE user_id=$1',
        [author.id],
      );
      expect(rows).toEqual([{ suspended_by: admin.id }]);

      await suspend(author.id, 'photos', false).expect(200);
      await suspend(author.id, 'photos', false).expect(200);
      await upload().expect(201);
      expect(await visible()).toEqual([]);
      const statuses = await pool.query<{ id: string; status: string }>(
        "SELECT id,status FROM charger_photos WHERE status<>'processing'",
      );
      expect(
        Object.fromEntries(statuses.rows.map((row) => [row.id, row.status])),
      ).toEqual({ [published]: 'hidden', [held]: 'held' });
    });

    it('does not deadlock with concurrent photo reviews of the same author', async () => {
      const author = await account();
      const reviewer = await account({ admin: true });
      const { chargerId } = await station();
      for (let round = 0; round < 5; round++) {
        const photos = await Promise.all(
          Array.from({ length: 4 }, () => photo(author.id, chargerId)),
        );
        const responses = await Promise.all([
          suspend(author.id, 'photos', true),
          ...photos.map((id) =>
            as(reviewer.token, 'post', 'admin/photos/' + id + '/review').send({
              action: 'suspend_author',
            }),
          ),
        ]);
        expect(responses.map((response) => response.status)).toEqual([
          200, 200, 200, 200, 200,
        ]);
      }
    });

    it('waits for a concurrent account deletion and then reports the user missing', async () => {
      const member = await account();
      for (const scope of ['contact', 'photos']) {
        const target = scope === 'contact' ? await account() : member;
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await client.query('DELETE FROM auth_users WHERE id=$1', [target.id]);
          const pending = suspend(target.id, scope, true).then(
            (response) => response.status,
          );
          await new Promise((resolve) => setTimeout(resolve, 100));
          await client.query('COMMIT');
          expect(await pending).toBe(404);
        } finally {
          client.release();
        }
      }
    });

    it('refuses suspensions for self, administrators, unknown users, and invalid input', async () => {
      const otherAdmin = await account({ admin: true });
      const member = await account();
      for (const scope of ['contact', 'photos'])
        for (const suspended of [true, false]) {
          const status = suspended ? 400 : 200;
          await suspend(admin.id, scope, suspended).expect(status);
          await suspend(admin.id.toUpperCase(), scope, suspended).expect(
            status,
          );
          await suspend(otherAdmin.id, scope, suspended).expect(status);
          await suspend(randomUUID(), scope, suspended).expect(404);
        }
      for (const body of [
        {},
        { scope: 'contact' },
        { scope: 'all', suspended: true },
        { scope: 'contact', suspended: 'true' },
        { scope: 'contact', suspended: true, note: 'x' },
      ])
        await as(
          admin.token,
          'post',
          'admin/users/' + member.id + '/suspensions',
        )
          .send(body)
          .expect(400);
      expect(
        (
          await pool.query(
            'SELECT user_id FROM contact_suspensions UNION ALL SELECT user_id FROM photo_upload_suspensions',
          )
        ).rowCount,
      ).toBe(0);
    });

    it('lifts a suspension that a moderation queue applied to an administrator', async () => {
      const otherAdmin = await account({ admin: true });
      for (const { id } of [admin, otherAdmin]) {
        await pool.query(
          'INSERT INTO contact_suspensions (user_id) VALUES ($1)',
          [id],
        );
        await pool.query(
          'INSERT INTO photo_upload_suspensions (user_id) VALUES ($1)',
          [id],
        );
        await suspend(id, 'contact', false).expect(200);
        const { body } = await suspend(id, 'photos', false).expect(200);
        expect(body.suspensions).toEqual({ contact: false, photos: false });
      }
    });

    it('lists stations with availability, sources, and open complaints', async () => {
      const first = await station('Alpha 100%', 'North_Road');
      const second = await station('Beta', 'NorthXRoad');
      await pool.query(
        "INSERT INTO station_chargers (id,station_id,position,label) VALUES ($1,$2,1,'Bay 2')",
        [randomUUID(), first.id],
      );
      await pool.query(
        "INSERT INTO charger_reports (charger_id,reporter_id,status) VALUES ($1,$2,'occupied')",
        [first.chargerId, admin.id],
      );
      await pool.query(
        "INSERT INTO station_sources (station_id,provider,external_id,source_url) VALUES ($1,'example','1','https://example.test/1')",
        [first.id],
      );
      for (const message of ['One', 'Two'])
        await as(admin.token, 'post', 'complaints')
          .send({ category: 'station', message, stationId: first.id })
          .expect(201);
      await pool.query(
        "UPDATE complaints SET resolved_at=now() WHERE message='One'",
      );
      const { stations, nextCursor } = await list('admin/stations');
      expect(nextCursor).toBeNull();
      expect(stations).toEqual([
        {
          id: first.id,
          name: 'Alpha 100%',
          address: 'North_Road',
          latitude: 19.4,
          longitude: -99.1,
          accessType: 'unknown',
          pricingType: 'unknown',
          chargerCount: 2,
          counts: {
            available: 0,
            occupied: 1,
            out_of_service: 0,
            unreported: 1,
          },
          latestReportAt: expect.stringMatching(isoTimestamp),
          sources: [
            { provider: 'example', sourceUrl: 'https://example.test/1' },
          ],
          openComplaints: 1,
        },
        expect.objectContaining({
          id: second.id,
          latestReportAt: null,
          sources: [],
          openComplaints: 0,
        }),
      ]);
      for (const q of ['%25', 'h_r', 'ALPHA'])
        expect(
          (await list('admin/stations?q=' + q)).stations.map(
            (item: { id: string }) => item.id,
          ),
        ).toEqual([first.id]);
    });

    it('pages stations past 50 with tied names', async () => {
      await pool.query(
        `INSERT INTO charging_stations (id,name,address,latitude,longitude)
         SELECT gen_random_uuid(), CASE WHEN n <= 70 THEN 'Same' ELSE 'Site ' || n END, 'Bulk', 0, 0
         FROM generate_series(1,110) n`,
      );
      const { rows } = await pool.query<{ id: string }>(
        'SELECT id FROM charging_stations ORDER BY name, id',
      );
      const { sizes, ids } = await drain('admin/stations?q=bulk', 'stations');
      expect(sizes).toEqual([50, 50, 10]);
      expect(ids).toEqual(rows.map((row) => row.id));
    });

    it('validates complaints and limits them to five per day', async () => {
      const member = await account();
      const submit = (body: object, token: string | undefined = member.token) =>
        as(token, 'post', 'complaints').send(body);
      const valid = { category: 'app', message: 'Help' };
      await request(server).post('/api/v1/complaints').send(valid).expect(401);
      for (const body of [
        {},
        { category: 'app' },
        { category: 'billing', message: 'Help' },
        { ...valid, message: '  \n ' },
        { ...valid, message: 5 },
        { ...valid, message: 'a'.repeat(2001) },
        { ...valid, message: 'a\tb' },
        { ...valid, message: 'a\u0000b' },
        { ...valid, message: 'a\ud800b' },
        { ...valid, stationId: 'x' },
        { ...valid, stationId: null },
        { ...valid, extra: true },
      ])
        await submit(body).expect(400);
      await submit({ ...valid, stationId: randomUUID() }).expect(404);

      const { id: stationId } = await station();
      const created = await submit({
        category: 'app',
        message: ' Line one\r\nLine two ',
        stationId,
      }).expect(201);
      expect(created.headers['cache-control']).toBe('no-store');
      expect(created.body).toEqual({
        id: expect.any(String),
        createdAt: expect.stringMatching(isoTimestamp),
      });
      await submit({
        ...valid,
        message: ' ' + 'a'.repeat(2000) + '\n',
      }).expect(201);
      // Rejected requests used no quota; concurrent ones cannot exceed it.
      const statuses = (
        await Promise.all(Array.from({ length: 5 }, () => submit(valid)))
      ).map((response) => response.status);
      expect(statuses.sort((a, b) => a - b)).toEqual([201, 201, 201, 429, 429]);
      await submit(valid, (await account()).token).expect(201);
      await pool.query(
        "UPDATE complaints SET created_at=created_at-interval '25 hours' WHERE id=$1",
        [created.body.id],
      );
      await submit(valid).expect(201);
      expect((await list('admin/complaints')).complaints[0]).toEqual({
        id: created.body.id,
        category: 'app',
        message: 'Line one\nLine two',
        createdAt: expect.stringMatching(isoTimestamp),
        author: {
          id: member.id,
          name: 'Fixture',
          email: member.id + '@example.test',
        },
        station: { id: stationId, name: 'Lot' },
        resolvedAt: null,
        resolutionNote: null,
      });
      // Removing the station keeps the complaint.
      await pool.query('DELETE FROM charging_stations WHERE id=$1', [
        stationId,
      ]);
      expect((await list('admin/complaints')).complaints[0]).toMatchObject({
        id: created.body.id,
        station: null,
      });
    });

    it('resolves a complaint once, including concurrent attempts', async () => {
      const otherAdmin = await account({ admin: true });
      const member = await account();
      const submit = async () =>
        (
          await as(member.token, 'post', 'complaints')
            .send({ category: 'other', message: 'Help' })
            .expect(201)
        ).body.id as string;
      const resolve = (id: string, body: object, token = admin.token) =>
        as(token, 'post', 'admin/complaints/' + id + '/resolve').send(body);
      const first = await submit();
      for (const body of [
        { note: '' },
        { note: null },
        { note: 'a'.repeat(501) },
        { note: 'a\tb' },
        { extra: 1 },
      ])
        await resolve(first, body).expect(400);
      await resolve(randomUUID(), {}).expect(404);
      await resolve('1', {}).expect(400);

      await resolve(first, { note: ' Called back.\nDone. ' }).expect(204);
      await resolve(first, { note: 'Again' }).expect(409);
      const second = await submit();
      const statuses = (
        await Promise.all([
          // The body is optional because the note is.
          as(admin.token, 'post', 'admin/complaints/' + second + '/resolve'),
          resolve(second, {}, otherAdmin.token),
        ])
      ).map((response) => response.status);
      expect(statuses.sort((a, b) => a - b)).toEqual([204, 409]);

      expect((await list('admin/complaints?status=open')).complaints).toEqual(
        [],
      );
      const { complaints } = await list('admin/complaints?status=resolved');
      expect(complaints).toMatchObject([
        { id: second, resolutionNote: null },
        {
          id: first,
          resolutionNote: 'Called back.\nDone.',
          resolvedAt: expect.stringMatching(isoTimestamp),
        },
      ]);
      for (const query of [
        'status=closed',
        'before=x',
        'before=' + randomUUID(),
        'q=a',
      ])
        await as(admin.token, 'get', 'admin/complaints?' + query).expect(400);
    });

    it('pages both complaint queues past 50 with ties', async () => {
      const member = await account();
      await pool.query(
        `INSERT INTO complaints (id,author_id,category,message,created_at,resolved_at)
         SELECT gen_random_uuid(), $1, 'other', 'Bulk',
           timestamptz '2026-01-01 00:00:00.123456' + (n / 60) * interval '1 microsecond',
           CASE WHEN n % 2 = 0 THEN timestamptz '2026-02-01 00:00:00.123456' + (n / 120) * interval '1 microsecond' END
         FROM generate_series(1,240) n`,
        [member.id],
      );
      const expected = async (where: string) =>
        (
          await pool.query<{ id: string }>('SELECT id FROM complaints ' + where)
        ).rows.map((row) => row.id);
      const open = await drain('admin/complaints', 'complaints');
      expect(open.sizes).toEqual([50, 50, 20]);
      expect(open.ids).toEqual(
        await expected('WHERE resolved_at IS NULL ORDER BY created_at, id'),
      );
      const resolved = await drain(
        'admin/complaints?status=resolved',
        'complaints',
      );
      expect(resolved.sizes).toEqual([50, 50, 20]);
      expect(resolved.ids).toEqual(
        await expected(
          'WHERE resolved_at IS NOT NULL ORDER BY resolved_at DESC, id DESC',
        ),
      );
      // Resolving the cursor complaint does not break paging of the open queue.
      const cursor = open.ids[49];
      await as(
        admin.token,
        'get',
        'admin/complaints?status=resolved&before=' + cursor,
      ).expect(400);
      await as(admin.token, 'post', 'admin/complaints/' + cursor + '/resolve')
        .send({})
        .expect(204);
      expect(
        (await list('admin/complaints?before=' + cursor)).complaints.map(
          (item: { id: string }) => item.id,
        ),
      ).toEqual(open.ids.slice(50, 100));
    });

    it('deletes complaints with their author and keeps them when the resolver leaves', async () => {
      const password = 'Example-1-password';
      const passwordHash = await hashPassword(password);
      const member = await account({ passwordHash });
      const resolver = await account({ admin: true, passwordHash });
      const submit = (token: string) =>
        as(token, 'post', 'complaints')
          .send({ category: 'account', message: 'Help' })
          .expect(201);
      const { id } = (await submit(member.token)).body;
      await as(resolver.token, 'post', 'admin/complaints/' + id + '/resolve')
        .send({})
        .expect(204);
      const remove = (token: string) =>
        as(token, 'post', 'account/delete').send({ password }).expect(204);
      await remove(resolver.token);
      const { rows } = await pool.query(
        'SELECT resolved_by FROM complaints WHERE id=$1',
        [id],
      );
      expect(rows).toEqual([{ resolved_by: null }]);
      await remove(member.token);
      expect((await pool.query('SELECT 1 FROM complaints')).rowCount).toBe(0);
    });
  },
);
