import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import sharp from 'sharp';
import { TOTP } from 'otpauth';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { AuthMail } from '../src/auth/auth-mail.service.js';
import { AuthSecrets, hashPassword } from '../src/auth/credentials.js';
import { Sessions } from '../src/auth/session.service.js';
import { readPostgresConfig } from '../src/database/database.config.js';
import { DatabaseService } from '../src/database/database.service.js';
import { loadBackendEnv } from '../src/environment.js';
import { PhotoCleanup } from '../src/photos/photo-cleanup.service.js';
import { readPhotoConfig } from '../src/photos/photo-config.js';
import { PhotoFilter } from '../src/photos/photo-filter.js';
import { PhotoStorage } from '../src/photos/photo-storage.js';

const schema = 'photos_test_' + randomUUID().replaceAll('-', '');
// PHOTOS_TEST_MINIO=1 runs against the MinIO from compose.yaml instead of the in-memory store.
const useMinio = process.env.PHOTOS_TEST_MINIO === '1';

/** In-memory stand-in with the PhotoStorage surface used by the API. */
class MemoryStorage {
  readonly objects = new Map<string, { body: Buffer; type: string }>();
  failDeletes = false;
  publicUrl(key: string) {
    return 'https://cdn.test/' + key;
  }
  presignUpload(key: string, contentType: string, bytes: number) {
    return Promise.resolve({
      url: 'memory://' + key,
      headers: { 'Content-Type': contentType, 'Content-Length': String(bytes) },
    });
  }
  signedViewUrl(key: string) {
    return Promise.resolve('https://signed.test/' + key + '?expires=900');
  }
  head(key: string) {
    const object = this.objects.get(key);
    return Promise.resolve(
      object && { size: object.body.length, contentType: object.type },
    );
  }
  read(key: string) {
    return Promise.resolve(this.objects.get(key)?.body);
  }
  put(key: string, body: Buffer, type: string) {
    this.objects.set(key, { body, type });
    return Promise.resolve();
  }
  copy(from: string, to: string) {
    const object = this.objects.get(from);
    if (!object) return Promise.reject(new Error('missing'));
    this.objects.set(to, object);
    return Promise.resolve();
  }
  delete(key: string) {
    if (this.failDeletes) return Promise.reject(new Error('unavailable'));
    this.objects.delete(key);
    return Promise.resolve();
  }
}

function image(
  color: { r: number; g: number; b: number },
  format: 'jpeg' | 'png' = 'jpeg',
) {
  return sharp({
    create: { width: 2000, height: 1500, channels: 3, background: color },
  })
    [format]()
    .toBuffer();
}
const green = { r: 20, g: 140, b: 60 };
const red = { r: 255, g: 0, b: 0 }; // stub filter: blocked
const blue = { r: 0, g: 0, b: 255 }; // stub filter: held (filter outage)

describe.runIf(process.env.AUTH_TEST_POSTGRES === '1')(
  'charger photos, moderation, and account deletion over HTTP and PostgreSQL',
  () => {
    let adminPool: Pool;
    let pool: Pool;
    let app: INestApplication<App>;
    let server: App;
    let memory: MemoryStorage | undefined;
    let storage: PhotoStorage | MemoryStorage;
    let stationId: string;
    let chargerId: string;
    let otherChargerId: string;
    const api = '/api/v1/';
    const as = (
      token: string | undefined,
      method: 'get' | 'post' | 'delete',
      path: string,
    ) => {
      const call = request(server)[method](api + path);
      return token ? call.auth(token, { type: 'bearer' }) : call;
    };
    /** Photo routes of a charger, or of the whole station for null. */
    const photosPath = (charger: string | null = chargerId) =>
      'stations/' +
      stationId +
      (charger === null ? '' : '/chargers/' + charger) +
      '/photos';

    async function account(
      options: { admin?: boolean; password?: string; terms?: boolean } = {},
    ) {
      const id = randomUUID();
      const hash =
        options.password === undefined
          ? null
          : await hashPassword(options.password);
      const token = await app
        .get(DatabaseService)
        .transaction(async (client) => {
          await client.query(
            'INSERT INTO auth_users (id,email,name,password_hash,is_admin) VALUES ($1,$2,$3,$4,$5)',
            [id, id + '@example.test', 'Fixture', hash, !!options.admin],
          );
          return (await app.get(Sessions).issue(client, id)).accessToken;
        });
      if (options.terms !== false)
        await as(token, 'post', 'account/terms')
          .send({ version: 'photos-2026-12' })
          .expect(204);
      return { id, token };
    }

    async function putUpload(
      upload: { uploadUrl: string; uploadHeaders: Record<string, string> },
      bytes: Buffer,
    ) {
      if (memory) {
        const key = upload.uploadUrl.slice('memory://'.length);
        await memory.put(key, bytes, upload.uploadHeaders['Content-Type']);
        return;
      }
      const response = await fetch(upload.uploadUrl, {
        method: 'PUT',
        headers: upload.uploadHeaders,
        body: new Uint8Array(bytes),
      });
      expect(response.status).toBe(200);
    }

    async function uploadPhoto(
      token: string,
      bytes: Buffer,
      options: { contentType?: string; charger?: string | null } = {},
    ) {
      const created = await as(
        token,
        'post',
        photosPath(options.charger) + '/uploads',
      )
        .send({
          contentType: options.contentType ?? 'image/jpeg',
          bytes: bytes.length,
        })
        .expect(201);
      await putUpload(created.body, bytes);
      return created.body.photoId as string;
    }

    async function publishedPhoto(
      token: string,
      color = green,
      charger?: string | null,
    ) {
      const photoId = await uploadPhoto(token, await image(color), {
        charger,
      });
      return (
        await as(
          token,
          'post',
          photosPath(charger) + '/' + photoId + '/complete',
        ).expect(200)
      ).body as {
        id: string;
        status: string;
        imageUrl: string;
        thumbnailUrl: string;
      };
    }

    async function objectExists(key: string) {
      return !!(await storage.head(key));
    }

    /** Waits for the cleanup worker (also kicked by the API) to drain due deletions. */
    async function drainDeletions() {
      for (let attempt = 0; attempt < 50; attempt++) {
        const { rows } = await pool.query<{ due: number }>(
          'SELECT count(*)::int AS due FROM storage_deletions',
        );
        if (!rows[0].due) return;
        await app.get(PhotoCleanup).runOnce();
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error('Storage deletions did not drain.');
    }

    beforeAll(async () => {
      loadBackendEnv();
      const config = readPostgresConfig(process.env);
      adminPool = new Pool(config);
      await adminPool.query('CREATE SCHEMA ' + schema);
      pool = new Pool({ ...config, options: '-c search_path=' + schema });
      for (const name of [
        '001_first_party_auth',
        '002_charging_stations',
        '003_vehicle_contact',
        '004_administrator_role',
        '007_occupied_report_timers',
        '008_station_classification',
        '009_provider_auth',
        '009_social_identities',
        '010_account_vehicle',
        '010_user_favorites',
        '012_charger_photos',
        '014_station_photos',
        '015_recovery_code',
      ])
        await pool.query(
          await readFile(
            new URL('../migrations/' + name + '.sql', import.meta.url),
            'utf8',
          ),
        );
      vi.stubEnv('AUTH_ENCRYPTION_KEY', randomBytes(32).toString('hex'));
      vi.stubEnv('PHOTO_FILTER', 'stub');
      memory = useMinio ? undefined : new MemoryStorage();
      storage =
        memory ?? new PhotoStorage(readPhotoConfig(process.env).storage);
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
      vi.unstubAllGlobals();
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
      stationId = randomUUID();
      chargerId = randomUUID();
      otherChargerId = randomUUID();
      await pool.query(
        "INSERT INTO charging_stations (id,name,address,latitude,longitude) VALUES ($1,'Lot','1 Street',19.4,-99.1)",
        [stationId],
      );
      await pool.query(
        "INSERT INTO station_chargers (id,station_id,position,label) VALUES ($1,$3,0,'Bay 1'),($2,$3,1,'Bay 2')",
        [chargerId, otherChargerId, stationId],
      );
    });

    it('requires authentication, current terms, valid input, and a known charger for uploads', async () => {
      const { token } = await account({ terms: false });
      const body = { contentType: 'image/jpeg', bytes: 1000 };
      await as(undefined, 'post', photosPath() + '/uploads')
        .send(body)
        .expect(401);
      const required = await as(token, 'post', photosPath() + '/uploads')
        .send(body)
        .expect(428);
      expect(required.body).toMatchObject({
        statusCode: 428,
        termsVersion: 'photos-2026-12',
      });
      await as(token, 'post', 'account/terms')
        .send({ version: 'photos-2020-01' })
        .expect(400);
      await as(token, 'post', 'account/terms')
        .send({ version: 'photos-2026-12' })
        .expect(204);
      await as(token, 'post', 'account/terms')
        .send({ version: 'photos-2026-12' })
        .expect(204);

      for (const invalid of [
        { contentType: 'image/gif', bytes: 1000 },
        { contentType: 'image/heic', bytes: 1000 }, // prebuilt libvips cannot decode HEVC
        { contentType: 'image/jpeg', bytes: 0 },
        { contentType: 'image/jpeg', bytes: 1.5 },
        { contentType: 'image/jpeg', bytes: 1000, extra: true },
      ])
        await as(token, 'post', photosPath() + '/uploads')
          .send(invalid)
          .expect(400);
      await as(token, 'post', photosPath() + '/uploads')
        .send({ contentType: 'image/jpeg', bytes: 10 * 1024 * 1024 + 1 })
        .expect(413);
      await as(
        token,
        'post',
        'stations/' +
          stationId +
          '/chargers/' +
          randomUUID() +
          '/photos/uploads',
      )
        .send(body)
        .expect(404);
      // Rejected requests do not consume quota or create rows.
      expect((await pool.query('SELECT 1 FROM charger_photos')).rowCount).toBe(
        0,
      );

      const created = await as(token, 'post', photosPath() + '/uploads')
        .send(body)
        .expect(201);
      expect(created.body).toEqual({
        photoId: expect.any(String),
        uploadUrl: expect.any(String),
        uploadHeaders: {
          'Content-Type': 'image/jpeg',
          'Content-Length': '1000',
        },
        expiresAt: expect.any(String),
      });
      const ttl = Date.parse(created.body.expiresAt) - Date.now();
      expect(ttl).toBeGreaterThan(4 * 60_000);
      expect(ttl).toBeLessThanOrEqual(5 * 60_000 + 1000);
      if (useMinio) {
        const url = new URL(created.body.uploadUrl);
        expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe(
          'content-length;content-type;host',
        );
        expect(Number(url.searchParams.get('X-Amz-Expires'))).toBe(300);
      }
    });

    it('publishes a filtered upload, strips the original, and shows it to everyone', async () => {
      const author = await account();
      const viewer = await account();
      const original = await image(green);
      const photoId = await uploadPhoto(author.token, original);
      // Not visible to others while processing; visible to the author with null URLs.
      expect(
        (await as(undefined, 'get', photosPath()).expect(200)).body.photos,
      ).toEqual([]);
      expect(
        (await as(author.token, 'get', photosPath()).expect(200)).body.photos,
      ).toMatchObject([
        {
          id: photoId,
          status: 'processing',
          imageUrl: null,
          thumbnailUrl: null,
          mine: true,
        },
      ]);
      await as(
        viewer.token,
        'post',
        photosPath() + '/' + photoId + '/complete',
      ).expect(403);
      await as(
        author.token,
        'post',
        photosPath(otherChargerId) + '/' + photoId + '/complete',
      ).expect(404);

      const completed = await as(
        author.token,
        'post',
        photosPath() + '/' + photoId + '/complete',
      ).expect(200);
      expect(completed.body).toEqual({
        id: photoId,
        chargerId,
        stationId,
        status: 'published',
        imageUrl: storage.publicUrl('photos/' + photoId + '/1600.webp'),
        thumbnailUrl: storage.publicUrl('photos/' + photoId + '/400.webp'),
        width: 1600,
        height: 1200,
        createdAt: expect.any(String),
        mine: true,
      });
      await as(
        author.token,
        'post',
        photosPath() + '/' + photoId + '/complete',
      ).expect(409);
      expect(await objectExists('uploads/' + photoId)).toBe(false);
      expect(await objectExists('photos/' + photoId + '/1600.webp')).toBe(true);
      expect(await objectExists('photos/' + photoId + '/400.webp')).toBe(true);
      const stored = memory
        ? memory.objects.get('photos/' + photoId + '/1600.webp')!.body
        : Buffer.from(
            await (await fetch(completed.body.imageUrl)).arrayBuffer(),
          );
      const metadata = await sharp(stored).metadata();
      expect(metadata).toMatchObject({
        format: 'webp',
        width: 1600,
        height: 1200,
      });
      expect(metadata.exif).toBeUndefined();
      if (useMinio) {
        // Originals are refused by the shared bucket, or absent from a separate public one.
        expect((await fetch(completed.body.thumbnailUrl)).status).toBe(200);
        expect([403, 404]).toContain(
          (await fetch(storage.publicUrl('uploads/' + photoId))).status,
        );
      }

      const anonymous = await as(undefined, 'get', photosPath()).expect(200);
      expect(anonymous.body.photos).toEqual([
        { ...completed.body, mine: false },
      ]);
      expect(JSON.stringify(anonymous.body)).not.toContain(author.id);
      const detail = await as(
        viewer.token,
        'get',
        'stations/' + stationId,
      ).expect(200);
      expect(detail.body.chargers).toMatchObject([
        {
          id: chargerId,
          photoCount: 1,
          latestPhotoThumbnailUrl: completed.body.thumbnailUrl,
        },
        { id: otherChargerId, photoCount: 0, latestPhotoThumbnailUrl: null },
      ]);
      // An invalid token on a public route is treated as anonymous.
      await request(server)
        .get(api + 'stations/' + stationId)
        .set('Authorization', 'Bearer nope')
        .expect(200);
    });

    it('pages newest first with a before cursor', async () => {
      const author = await account();
      const ids: string[] = [];
      for (let index = 0; index < 3; index++)
        ids.push((await publishedPhoto(author.token)).id);
      const first = await as(undefined, 'get', photosPath()).expect(200);
      expect(
        first.body.photos.map((photo: { id: string }) => photo.id),
      ).toEqual(ids.reverse());
      const next = await as(
        undefined,
        'get',
        photosPath() + '?before=' + ids[0],
      ).expect(200);
      expect(next.body.photos.map((photo: { id: string }) => photo.id)).toEqual(
        ids.slice(1),
      );
      await as(undefined, 'get', photosPath() + '?before=nope').expect(400);
      await as(undefined, 'get', photosPath() + '?limit=5').expect(400);
      // A deleted or foreign cursor is rejected instead of returning an empty page.
      const unknown = await as(
        undefined,
        'get',
        photosPath() + '?before=' + randomUUID(),
      ).expect(400);
      expect(unknown.body.message).toBe('Unknown cursor.');
      await as(
        undefined,
        'get',
        photosPath(otherChargerId) + '?before=' + ids[0],
      ).expect(400);
      await as(
        undefined,
        'get',
        'stations/' + stationId + '/chargers/' + randomUUID() + '/photos',
      ).expect(404);
    });

    it('rejects non-image bytes and mismatched sizes, discarding the upload', async () => {
      const { token } = await account();
      const fake = Buffer.from('<html>definitely not a jpeg</html>');
      const photoId = await uploadPhoto(token, fake);
      await as(
        token,
        'post',
        photosPath() + '/' + photoId + '/complete',
      ).expect(400);
      expect(
        (
          await pool.query('SELECT 1 FROM charger_photos WHERE id=$1', [
            photoId,
          ])
        ).rowCount,
      ).toBe(0);
      await drainDeletions();
      expect(await objectExists('uploads/' + photoId)).toBe(false);

      // A PNG declared as JPEG is not the declared type.
      const png = await image(green, 'png');
      const mislabeled = await uploadPhoto(token, png);
      await as(
        token,
        'post',
        photosPath() + '/' + mislabeled + '/complete',
      ).expect(400);

      // Completing before the upload keeps the row so the client can retry.
      const pending = (
        await as(token, 'post', photosPath() + '/uploads')
          .send({ contentType: 'image/jpeg', bytes: 5000 })
          .expect(201)
      ).body.photoId as string;
      await as(
        token,
        'post',
        photosPath() + '/' + pending + '/complete',
      ).expect(400);
      expect(
        (
          await pool.query('SELECT 1 FROM charger_photos WHERE id=$1', [
            pending,
          ])
        ).rowCount,
      ).toBe(1);

      if (memory) {
        // MinIO enforces the signed length; the in-memory store lets us test the server check.
        const jpeg = await image(green);
        const created = await as(token, 'post', photosPath() + '/uploads')
          .send({ contentType: 'image/jpeg', bytes: jpeg.length })
          .expect(201);
        await memory.put(
          'uploads/' + created.body.photoId,
          Buffer.concat([jpeg, Buffer.alloc(10)]),
          'image/jpeg',
        );
        await as(
          token,
          'post',
          photosPath() + '/' + created.body.photoId + '/complete',
        ).expect(400);
        const big = await as(token, 'post', photosPath() + '/uploads')
          .send({ contentType: 'image/jpeg', bytes: jpeg.length })
          .expect(201);
        await memory.put(
          'uploads/' + big.body.photoId,
          Buffer.alloc(10 * 1024 * 1024 + 1),
          'image/jpeg',
        );
        await as(
          token,
          'post',
          photosPath() + '/' + big.body.photoId + '/complete',
        ).expect(413);
      } else {
        const jpeg = await image(green);
        const created = await as(token, 'post', photosPath() + '/uploads')
          .send({ contentType: 'image/jpeg', bytes: jpeg.length })
          .expect(201);
        const wrongType = await fetch(created.body.uploadUrl, {
          method: 'PUT',
          headers: {
            ...created.body.uploadHeaders,
            'Content-Type': 'image/png',
          },
          body: new Uint8Array(jpeg),
        });
        expect(wrongType.status).toBe(403);
        const wrongLength = await fetch(created.body.uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'image/jpeg' },
          body: new Uint8Array(Buffer.concat([jpeg, Buffer.alloc(10)])),
        });
        expect(wrongLength.status).toBe(403);
      }
    });

    it('blocks or holds photos by filter decision and shows them only to the author', async () => {
      const author = await account();
      const viewer = await account();
      const blocked = await publishedPhoto(author.token, red);
      const held = await publishedPhoto(author.token, blue);
      expect(blocked.status).toBe('blocked');
      expect(held.status).toBe('held');
      for (const photo of [blocked, held]) {
        expect(photo.imageUrl).not.toContain('/photos/');
        expect(photo.imageUrl).toContain('held/' + photo.id + '/1600.webp');
        expect(await objectExists('photos/' + photo.id + '/1600.webp')).toBe(
          false,
        );
        expect(await objectExists('held/' + photo.id + '/1600.webp')).toBe(
          true,
        );
        if (useMinio) expect((await fetch(photo.imageUrl)).status).toBe(200); // signed
      }
      expect(
        (await as(viewer.token, 'get', photosPath()).expect(200)).body.photos,
      ).toEqual([]);
      expect(
        (
          await as(author.token, 'get', photosPath()).expect(200)
        ).body.photos.map((p: { status: string }) => p.status),
      ).toEqual(['held', 'blocked']);
      expect(
        (await as(author.token, 'get', 'stations/' + stationId).expect(200))
          .body.chargers[0].photoCount,
      ).toBe(0);
      await as(viewer.token, 'post', 'photos/' + held.id + '/reports')
        .send({ reason: 'spam' })
        .expect(404);
    });

    it('records reports idempotently, rate limits them, and refuses self-reports', async () => {
      const author = await account();
      const viewer = await account();
      const photo = await publishedPhoto(author.token);
      await as(undefined, 'post', 'photos/' + photo.id + '/reports')
        .send({ reason: 'spam' })
        .expect(401);
      await as(viewer.token, 'post', 'photos/' + photo.id + '/reports')
        .send({ reason: 'nope' })
        .expect(400);
      await as(viewer.token, 'post', 'photos/' + randomUUID() + '/reports')
        .send({ reason: 'spam' })
        .expect(404);
      await as(author.token, 'post', 'photos/' + photo.id + '/reports')
        .send({ reason: 'spam' })
        .expect(403);
      for (let index = 0; index < 5; index++)
        await as(viewer.token, 'post', 'photos/' + photo.id + '/reports')
          .send({ reason: 'privacy' })
          .expect(204);
      await as(viewer.token, 'post', 'photos/' + photo.id + '/reports')
        .send({ reason: 'privacy' })
        .expect(429);
      const { rows } = await pool.query('SELECT reason FROM photo_reports');
      expect(rows).toEqual([{ reason: 'privacy' }]);
    });

    it('hides blocked authors for the viewer only and lists opaque blocks', async () => {
      const author = await account();
      const viewer = await account();
      const bystander = await account();
      const photo = await publishedPhoto(author.token);
      await as(
        author.token,
        'post',
        'photos/' + photo.id + '/block-author',
      ).expect(403);
      await as(
        viewer.token,
        'post',
        'photos/' + photo.id + '/block-author',
      ).expect(204);
      await as(
        viewer.token,
        'post',
        'photos/' + photo.id + '/block-author',
      ).expect(204);
      expect(
        (await as(viewer.token, 'get', photosPath()).expect(200)).body.photos,
      ).toEqual([]);
      expect(
        (await as(viewer.token, 'get', 'stations/' + stationId).expect(200))
          .body.chargers[0],
      ).toMatchObject({ photoCount: 0, latestPhotoThumbnailUrl: null });
      expect(
        (await as(bystander.token, 'get', photosPath()).expect(200)).body
          .photos,
      ).toHaveLength(1);

      const blocked = await as(
        viewer.token,
        'get',
        'account/blocked-users',
      ).expect(200);
      expect(blocked.body).toEqual({
        blocked: [
          {
            id: expect.any(String),
            label: 'Photo author',
            blockedAt: expect.any(String),
          },
        ],
      });
      expect(JSON.stringify(blocked.body)).not.toContain(author.id);
      const blockId = blocked.body.blocked[0].id as string;
      await as(
        bystander.token,
        'delete',
        'account/blocked-users/' + blockId,
      ).expect(404);
      await as(
        viewer.token,
        'delete',
        'account/blocked-users/' + blockId,
      ).expect(204);
      await as(
        viewer.token,
        'delete',
        'account/blocked-users/' + blockId,
      ).expect(404);
      expect(
        (await as(viewer.token, 'get', photosPath()).expect(200)).body.photos,
      ).toHaveLength(1);
    });

    it('lets administrators review photos and resolve reports, suspending uploads', async () => {
      const admin = await account({ admin: true });
      const author = await account();
      const viewer = await account();
      const held = await publishedPhoto(author.token, blue);
      const published = await publishedPhoto(author.token);

      await as(viewer.token, 'get', 'admin/photos').expect(403);
      await as(viewer.token, 'get', 'admin/photo-reports').expect(403);
      await as(viewer.token, 'post', 'admin/photos/' + held.id + '/review')
        .send({ action: 'publish' })
        .expect(403);
      await as(admin.token, 'get', 'admin/photos?status=bogus').expect(400);
      const queue = await as(
        admin.token,
        'get',
        'admin/photos?status=held',
      ).expect(200);
      expect(queue.body.photos).toEqual([
        expect.objectContaining({
          id: held.id,
          status: 'held',
          authorLabel: expect.stringMatching(/^Author [\da-f]{8}$/),
          reportCount: 0,
        }),
      ]);
      expect(JSON.stringify(queue.body)).not.toContain(author.id);

      const reviewed = await as(
        admin.token,
        'post',
        'admin/photos/' + held.id + '/review',
      )
        .send({ action: 'publish', note: 'Filter outage; looks fine.' })
        .expect(200);
      expect(reviewed.body).toMatchObject({
        status: 'published',
        imageUrl: storage.publicUrl('photos/' + held.id + '/1600.webp'),
      });
      expect(await objectExists('photos/' + held.id + '/400.webp')).toBe(true);
      expect(await objectExists('held/' + held.id + '/400.webp')).toBe(false);

      await as(viewer.token, 'post', 'photos/' + published.id + '/reports')
        .send({ reason: 'inappropriate' })
        .expect(204);
      const reported = await as(
        admin.token,
        'get',
        'admin/photos?reported=true',
      ).expect(200);
      expect(reported.body.photos).toMatchObject([
        { id: published.id, reportCount: 1 },
      ]);
      const reports = await as(
        admin.token,
        'get',
        'admin/photo-reports',
      ).expect(200);
      expect(reports.body.reports).toMatchObject([
        {
          id: expect.any(String),
          reason: 'inappropriate',
          photo: { id: published.id },
        },
      ]);
      const reportId = reports.body.reports[0].id as string;
      await as(
        admin.token,
        'post',
        'admin/photo-reports/' + reportId + '/resolve',
      )
        .send({ action: 'ban' })
        .expect(400);
      await as(
        admin.token,
        'post',
        'admin/photo-reports/' + reportId + '/resolve',
      )
        .send({ action: 'suspend_author' })
        .expect(204);
      await as(
        admin.token,
        'post',
        'admin/photo-reports/' + reportId + '/resolve',
      )
        .send({ action: 'dismiss' })
        .expect(404);

      // Every published photo by the author is hidden and leaves the public prefix.
      const statuses = await pool.query<{ id: string; status: string }>(
        'SELECT id, status FROM charger_photos ORDER BY id',
      );
      expect(statuses.rows.map((row) => row.status)).toEqual([
        'hidden',
        'hidden',
      ]);
      for (const id of [held.id, published.id]) {
        expect(await objectExists('photos/' + id + '/1600.webp')).toBe(false);
        expect(await objectExists('held/' + id + '/1600.webp')).toBe(true);
      }
      expect(
        (await as(author.token, 'get', photosPath()).expect(200)).body.photos,
      ).toEqual([]);
      await as(author.token, 'post', photosPath() + '/uploads')
        .send({ contentType: 'image/jpeg', bytes: 100 })
        .expect(403);
      await as(
        author.token,
        'delete',
        photosPath() + '/' + published.id,
      ).expect(404);
      expect(
        (await as(admin.token, 'get', 'admin/photo-reports').expect(200)).body
          .reports,
      ).toEqual([]);

      const hiddenReview = await as(
        admin.token,
        'post',
        'admin/photos/' + published.id + '/review',
      )
        .send({ action: 'hide' })
        .expect(200);
      expect(hiddenReview.body.status).toBe('hidden');
    });

    it('attaches an own completed photo to one charger status report', async () => {
      const author = await account();
      const other = await account();
      const photo = await publishedPhoto(author.token);
      const reportPath =
        'stations/' + stationId + '/chargers/' + chargerId + '/reports';
      await as(other.token, 'post', reportPath)
        .send({ status: 'available', photoId: photo.id })
        .expect(400);
      await as(author.token, 'post', reportPath)
        .send({ status: 'available', photoId: 'nope' })
        .expect(400);
      await as(
        author.token,
        'post',
        'stations/' + stationId + '/chargers/' + otherChargerId + '/reports',
      )
        .send({ status: 'available', photoId: photo.id })
        .expect(400);
      const pending = (
        await as(author.token, 'post', photosPath() + '/uploads')
          .send({ contentType: 'image/jpeg', bytes: 100 })
          .expect(201)
      ).body.photoId as string;
      await as(author.token, 'post', reportPath)
        .send({ status: 'available', photoId: pending })
        .expect(400);
      const report = await as(author.token, 'post', reportPath)
        .send({ status: 'out_of_service', photoId: photo.id })
        .expect(201);
      expect(report.body).toMatchObject({
        status: 'out_of_service',
        photoId: photo.id,
      });
      await pool.query(
        "UPDATE charger_reports SET reported_at = reported_at - interval '2 minutes'",
      );
      await as(author.token, 'post', reportPath)
        .send({ status: 'available', photoId: photo.id })
        .expect(400);
    });

    it('lets only the author delete a photo and removes its objects through the queue', async () => {
      const author = await account();
      const viewer = await account();
      const photo = await publishedPhoto(author.token);
      await as(undefined, 'delete', photosPath() + '/' + photo.id).expect(401);
      await as(viewer.token, 'delete', photosPath() + '/' + photo.id).expect(
        403,
      );
      if (memory) memory.failDeletes = true;
      await as(author.token, 'delete', photosPath() + '/' + photo.id).expect(
        204,
      );
      expect((await pool.query('SELECT 1 FROM charger_photos')).rowCount).toBe(
        0,
      );
      const queued = await pool.query<{ object_key: string }>(
        'SELECT object_key FROM storage_deletions ORDER BY object_key',
      );
      expect(queued.rows.map((row) => row.object_key)).toEqual([
        'held/' + photo.id + '/1600.webp',
        'held/' + photo.id + '/400.webp',
        'photos/' + photo.id + '/1600.webp',
        'photos/' + photo.id + '/400.webp',
        'uploads/' + photo.id,
      ]);
      if (memory) {
        // A storage outage keeps the queue entries with a backoff.
        await app.get(PhotoCleanup).runOnce();
        const retry = await pool.query<{ attempts: number }>(
          'SELECT attempts FROM storage_deletions',
        );
        expect(retry.rows.every((row) => row.attempts >= 1)).toBe(true);
        memory.failDeletes = false;
        await pool.query(
          'UPDATE storage_deletions SET next_attempt_at = now()',
        );
      }
      await drainDeletions();
      expect(await objectExists('photos/' + photo.id + '/1600.webp')).toBe(
        false,
      );
      expect(await objectExists('photos/' + photo.id + '/400.webp')).toBe(
        false,
      );
      await as(author.token, 'delete', photosPath() + '/' + photo.id).expect(
        404,
      );
    });

    it('lets administrators delete any photo, including hidden ones, while authors delete only their own', async () => {
      const author = await account();
      const other = await account();
      const admin = await account({ admin: true });
      const stationPhotos = 'stations/' + stationId + '/photos';
      const bytes = await image(green);
      const created = await as(author.token, 'post', stationPhotos + '/uploads')
        .send({ contentType: 'image/jpeg', bytes: bytes.length })
        .expect(201);
      await putUpload(created.body, bytes);
      const stationPhoto = stationPhotos + '/' + created.body.photoId;
      await as(author.token, 'post', stationPhoto + '/complete').expect(200);
      const chargerPhoto =
        photosPath() + '/' + (await publishedPhoto(author.token)).id;

      for (const path of [stationPhoto, chargerPhoto])
        await as(other.token, 'delete', path).expect(403);
      await as(
        other.token,
        'post',
        'photos/' + created.body.photoId + '/reports',
      )
        .send({ reason: 'spam' })
        .expect(204);
      await as(
        admin.token,
        'post',
        'admin/photos/' + created.body.photoId + '/review',
      )
        .send({ action: 'hide' })
        .expect(200);
      // Authors cannot erase a photo that moderation hid.
      await as(author.token, 'delete', stationPhoto).expect(404);
      for (const path of [stationPhoto, chargerPhoto])
        await as(admin.token, 'delete', path).expect(204);
      expect((await pool.query('SELECT 1 FROM charger_photos')).rowCount).toBe(
        0,
      );
      expect((await pool.query('SELECT 1 FROM photo_reports')).rowCount).toBe(
        0,
      );
      await drainDeletions();
      expect(
        await objectExists('held/' + created.body.photoId + '/1600.webp'),
      ).toBe(false);
    });

    describe('station photos', () => {
      const ids = (body: { photos: { id: string }[] }) =>
        body.photos.map((photo) => photo.id);

      it('publishes station photos separately from charger photos', async () => {
        const author = await account();
        const viewer = await account();
        const upload = { contentType: 'image/jpeg', bytes: 100 };
        await as(undefined, 'post', photosPath(null) + '/uploads')
          .send(upload)
          .expect(401);
        const unknown = 'stations/' + randomUUID() + '/photos';
        await as(undefined, 'get', unknown).expect(404);
        await as(author.token, 'post', unknown + '/uploads')
          .send(upload)
          .expect(404);

        const photoId = await uploadPhoto(author.token, await image(green), {
          charger: null,
        });
        const complete = '/' + photoId + '/complete';
        await as(viewer.token, 'post', photosPath(null) + complete).expect(403);
        await as(author.token, 'post', photosPath() + complete).expect(404);
        await as(
          author.token,
          'post',
          'stations/' + randomUUID() + '/photos' + complete,
        ).expect(404);
        const completed = await as(
          author.token,
          'post',
          photosPath(null) + complete,
        ).expect(200);
        expect(completed.body).toEqual({
          id: photoId,
          chargerId: null,
          stationId,
          status: 'published',
          imageUrl: storage.publicUrl('photos/' + photoId + '/1600.webp'),
          thumbnailUrl: storage.publicUrl('photos/' + photoId + '/400.webp'),
          width: 1600,
          height: 1200,
          createdAt: expect.any(String),
          mine: true,
        });

        const chargerPhoto = await publishedPhoto(author.token);
        const stationList = await as(undefined, 'get', photosPath(null)).expect(
          200,
        );
        expect(stationList.body.photos).toEqual([
          { ...completed.body, mine: false },
        ]);
        expect(
          ids((await as(undefined, 'get', photosPath()).expect(200)).body),
        ).toEqual([chargerPhoto.id]);
        // Cursors and deletions do not cross between the two subjects.
        await as(
          undefined,
          'get',
          photosPath(null) + '?before=' + chargerPhoto.id,
        ).expect(400);
        await as(undefined, 'get', photosPath() + '?before=' + photoId).expect(
          400,
        );
        await as(
          author.token,
          'delete',
          photosPath(null) + '/' + chargerPhoto.id,
        ).expect(404);
        await as(author.token, 'delete', photosPath() + '/' + photoId).expect(
          404,
        );

        const detail = await as(
          undefined,
          'get',
          'stations/' + stationId,
        ).expect(200);
        expect(detail.body).toMatchObject({
          photoCount: 1,
          latestPhotoThumbnailUrl: completed.body.thumbnailUrl,
          chargers: [
            {
              id: chargerId,
              photoCount: 1,
              latestPhotoThumbnailUrl: chargerPhoto.thumbnailUrl,
            },
            { id: otherChargerId, photoCount: 0 },
          ],
        });
        const listed = await as(undefined, 'get', 'stations').expect(200);
        expect(listed.body[0]).not.toHaveProperty('photoCount');

        // A station photo is never evidence for a charger status report.
        await as(
          author.token,
          'post',
          'stations/' + stationId + '/chargers/' + chargerId + '/reports',
        )
          .send({ status: 'available', photoId })
          .expect(400);

        await as(
          viewer.token,
          'delete',
          photosPath(null) + '/' + photoId,
        ).expect(403);
        await as(
          author.token,
          'delete',
          photosPath(null) + '/' + photoId,
        ).expect(204);
        await drainDeletions();
        expect(await objectExists('photos/' + photoId + '/1600.webp')).toBe(
          false,
        );
        expect(
          ids((await as(undefined, 'get', photosPath()).expect(200)).body),
        ).toEqual([chargerPhoto.id]);
      });

      it('pages station photos and shares the daily upload limit with chargers', async () => {
        const { token } = await account();
        const published: string[] = [];
        for (let index = 0; index < 3; index++)
          published.unshift((await publishedPhoto(token, green, null)).id);
        expect(
          ids((await as(undefined, 'get', photosPath(null)).expect(200)).body),
        ).toEqual(published);
        expect(
          ids(
            (
              await as(
                undefined,
                'get',
                photosPath(null) + '?before=' + published[0],
              ).expect(200)
            ).body,
          ),
        ).toEqual(published.slice(1));

        const body = { contentType: 'image/jpeg', bytes: 100 };
        for (let index = 3; index < 20; index++)
          await as(token, 'post', photosPath() + '/uploads')
            .send(body)
            .expect(201);
        await as(token, 'post', photosPath(null) + '/uploads')
          .send(body)
          .expect(429);
      });

      it('moderates station photos like charger photos', async () => {
        const admin = await account({ admin: true });
        const author = await account();
        const viewer = await account();
        const held = await publishedPhoto(author.token, blue, null);
        const published = await publishedPhoto(author.token, green, null);
        expect(
          ids((await as(viewer.token, 'get', photosPath(null))).body),
        ).toEqual([published.id]);
        expect(
          ids((await as(author.token, 'get', photosPath(null))).body),
        ).toEqual([published.id, held.id]);

        const queue = await as(
          admin.token,
          'get',
          'admin/photos?status=held',
        ).expect(200);
        expect(queue.body.photos).toMatchObject([
          { id: held.id, chargerId: null, stationId },
        ]);
        const reviewed = await as(
          admin.token,
          'post',
          'admin/photos/' + held.id + '/review',
        )
          .send({ action: 'publish' })
          .expect(200);
        expect(reviewed.body).toMatchObject({
          status: 'published',
          chargerId: null,
          stationId,
        });

        await as(viewer.token, 'post', 'photos/' + published.id + '/reports')
          .send({ reason: 'privacy' })
          .expect(204);
        await as(
          viewer.token,
          'post',
          'photos/' + published.id + '/block-author',
        ).expect(204);
        expect(
          ids((await as(viewer.token, 'get', photosPath(null))).body),
        ).toEqual([]);
        expect(
          (await as(viewer.token, 'get', 'stations/' + stationId)).body,
        ).toMatchObject({ photoCount: 0, latestPhotoThumbnailUrl: null });
        expect(
          (await as(undefined, 'get', 'stations/' + stationId)).body.photoCount,
        ).toBe(2);

        const reports = await as(
          admin.token,
          'get',
          'admin/photo-reports',
        ).expect(200);
        expect(reports.body.reports).toMatchObject([
          { reason: 'privacy', photo: { id: published.id, chargerId: null } },
        ]);
        await as(
          admin.token,
          'post',
          'admin/photo-reports/' + reports.body.reports[0].id + '/resolve',
        )
          .send({ action: 'suspend_author' })
          .expect(204);
        expect(
          ids((await as(undefined, 'get', photosPath(null))).body),
        ).toEqual([]);
        for (const { id } of [held, published]) {
          expect(await objectExists('photos/' + id + '/1600.webp')).toBe(false);
          expect(await objectExists('held/' + id + '/1600.webp')).toBe(true);
        }
        await as(author.token, 'post', photosPath(null) + '/uploads')
          .send({ contentType: 'image/jpeg', bytes: 100 })
          .expect(403);
      });

      it('ties each photo to one subject and queues its objects when the station is deleted', async () => {
        const author = await account();
        const photo = await publishedPhoto(author.token, green, null);
        for (const assignment of ['charger_id = $1', 'station_id = NULL'])
          await expect(
            pool.query(
              'UPDATE charger_photos SET ' + assignment,
              assignment.includes('$1') ? [chargerId] : [],
            ),
          ).rejects.toMatchObject({
            constraint: 'charger_photos_subject_check',
          });
        await pool.query('DELETE FROM charging_stations WHERE id = $1', [
          stationId,
        ]);
        expect(
          (await pool.query('SELECT 1 FROM charger_photos')).rowCount,
        ).toBe(0);
        await drainDeletions();
        expect(await objectExists('photos/' + photo.id + '/1600.webp')).toBe(
          false,
        );
      });
    });

    it('limits uploads to 20 per account per day', async () => {
      const { token } = await account();
      for (let index = 0; index < 20; index++)
        await as(token, 'post', photosPath() + '/uploads')
          .send({ contentType: 'image/png', bytes: 100 })
          .expect(201);
      await as(token, 'post', photosPath() + '/uploads')
        .send({ contentType: 'image/png', bytes: 100 })
        .expect(429);
    });

    it('deletes a password account with its data, keeps report history, and queues objects', async () => {
      const password = 'Correct-horse-1';
      const user = await account({ password });
      const other = await account();
      const photo = await publishedPhoto(user.token);
      const otherPhoto = await publishedPhoto(other.token);
      await as(user.token, 'post', 'photos/' + otherPhoto.id + '/reports')
        .send({ reason: 'spam' })
        .expect(204);
      await as(
        user.token,
        'post',
        'photos/' + otherPhoto.id + '/block-author',
      ).expect(204);
      await as(
        other.token,
        'post',
        'photos/' + photo.id + '/block-author',
      ).expect(204);
      await as(
        user.token,
        'post',
        'stations/' + stationId + '/chargers/' + chargerId + '/reports',
      )
        .send({ status: 'available', photoId: photo.id })
        .expect(201);
      await as(
        user.token,
        'post',
        'stations/' + stationId + '/favorite',
      ).expect(201);
      await pool.query(
        "INSERT INTO auth_social_identities (user_id, provider, subject, apple_refresh_token_sealed) VALUES ($1,'apple','apple-subject',$2)",
        [user.id, app.get(AuthSecrets).seal('apple-refresh')],
      );

      await as(undefined, 'post', 'account/delete')
        .send({ password })
        .expect(401);
      await as(user.token, 'post', 'account/delete').send({}).expect(400);
      await as(user.token, 'post', 'account/delete')
        .send({ password: 'Wrong-password-1' })
        .expect(400);
      await as(user.token, 'post', 'account/delete')
        .send({ password, extra: 1 })
        .expect(400);

      // A deletion already running for the account returns 409.
      const lock = await pool.connect();
      try {
        await lock.query(
          "SELECT pg_advisory_lock(hashtextextended('account-deletion:' || $1::text, 0))",
          [user.id],
        );
        await as(user.token, 'post', 'account/delete')
          .send({ password })
          .expect(409);
      } finally {
        await lock.query('SELECT pg_advisory_unlock_all()');
        lock.release();
      }
      // Deletion attempts are limited to 5 per 5 minutes per client address.
      await as(user.token, 'post', 'account/delete')
        .send({ password })
        .expect(429);
      await pool.query('TRUNCATE auth_rate_limits');

      await as(user.token, 'post', 'account/delete')
        .send({ password })
        .expect(204);
      await as(user.token, 'get', 'auth/session').expect(401);
      for (const table of [
        'auth_users',
        'auth_sessions',
        'auth_social_identities',
        'user_favorites',
        'charger_photos',
        'photo_reports',
        'user_blocks',
        'terms_acceptances',
      ]) {
        const column =
          table === 'auth_users'
            ? 'id'
            : table === 'user_blocks'
              ? 'blocker_id'
              : table === 'photo_reports'
                ? 'reporter_id'
                : table === 'charger_photos'
                  ? 'author_id'
                  : 'user_id';
        expect(
          (
            await pool.query(`SELECT 1 FROM ${table} WHERE ${column}=$1`, [
              user.id,
            ])
          ).rowCount,
        ).toBe(0);
      }
      expect((await pool.query('SELECT 1 FROM user_blocks')).rowCount).toBe(0);
      const history = await pool.query(
        'SELECT reporter_id, photo_id FROM charger_reports',
      );
      expect(history.rows).toEqual([{ reporter_id: null, photo_id: null }]);
      expect(
        (
          await pool.query('SELECT 1 FROM charger_photos WHERE id=$1', [
            otherPhoto.id,
          ])
        ).rowCount,
      ).toBe(1);
      const revocations = await pool.query<{
        client_kind: string;
        refresh_token_sealed: string;
      }>(
        'SELECT client_kind, refresh_token_sealed FROM apple_token_revocations',
      );
      expect(revocations.rows).toHaveLength(1);
      expect(revocations.rows[0].client_kind).toBe('native');
      expect(
        app.get(AuthSecrets).open(revocations.rows[0].refresh_token_sealed),
      ).toBe('apple-refresh');

      await drainDeletions();
      expect(await objectExists('photos/' + photo.id + '/1600.webp')).toBe(
        false,
      );
      expect(await objectExists('photos/' + otherPhoto.id + '/1600.webp')).toBe(
        true,
      );
    });

    it('requires a recent sign-in to delete a provider-only account', async () => {
      const user = await account();
      await pool.query(
        "UPDATE auth_sessions SET created_at = now() - interval '11 minutes' WHERE user_id=$1",
        [user.id],
      );
      const stale = await as(user.token, 'post', 'account/delete')
        .send({})
        .expect(403);
      expect(stale.body.message).toMatch(/Sign in again/);
      await pool.query(
        "UPDATE auth_sessions SET created_at = now() - interval '9 minutes' WHERE user_id=$1",
        [user.id],
      );
      await as(user.token, 'post', 'account/delete').expect(204);
      expect(
        (await pool.query('SELECT 1 FROM auth_users WHERE id=$1', [user.id]))
          .rowCount,
      ).toBe(0);
    });

    it('hides a photo whose author is suspended while it is being processed', async () => {
      const author = await account();
      const viewer = await account();
      const pending = await uploadPhoto(author.token, await image(green));
      // The suspension lands after the completion claim, during filtering.
      const filter = app.get(PhotoFilter);
      vi.spyOn(filter, 'classify').mockImplementationOnce(async () => {
        await pool.query(
          'INSERT INTO photo_upload_suspensions (user_id) VALUES ($1)',
          [author.id],
        );
        return 'published';
      });
      await as(
        author.token,
        'post',
        photosPath() + '/' + pending + '/complete',
      ).expect(403);
      const { rows } = await pool.query<{ status: string }>(
        'SELECT status FROM charger_photos WHERE id=$1',
        [pending],
      );
      expect(rows).toEqual([{ status: 'hidden' }]);
      expect(await objectExists('photos/' + pending + '/1600.webp')).toBe(
        false,
      );
      expect(await objectExists('held/' + pending + '/1600.webp')).toBe(true);
      expect(await objectExists('held/' + pending + '/400.webp')).toBe(true);
      expect(
        (await as(viewer.token, 'get', photosPath()).expect(200)).body.photos,
      ).toEqual([]);
      // A suspension already in place is refused before any processing.
      const next = await as(author.token, 'post', photosPath() + '/uploads')
        .send({ contentType: 'image/jpeg', bytes: 100 })
        .expect(403);
      expect(next.body.message).toMatch(/suspended/);
    });

    it('finishes a moderation move that previously failed halfway', async () => {
      const admin = await account({ admin: true });
      const author = await account();
      const photo = await publishedPhoto(author.token);
      // Simulate a prior attempt that copied and deleted only the large derivative.
      await storage.copy(
        'photos/' + photo.id + '/1600.webp',
        'held/' + photo.id + '/1600.webp',
      );
      await storage.delete('photos/' + photo.id + '/1600.webp');
      const hidden = await as(
        admin.token,
        'post',
        'admin/photos/' + photo.id + '/review',
      )
        .send({ action: 'hide' })
        .expect(200);
      expect(hidden.body.status).toBe('hidden');
      for (const size of ['1600', '400']) {
        expect(
          await objectExists('photos/' + photo.id + '/' + size + '.webp'),
        ).toBe(false);
        expect(
          await objectExists('held/' + photo.id + '/' + size + '.webp'),
        ).toBe(true);
      }
      const republished = await as(
        admin.token,
        'post',
        'admin/photos/' + photo.id + '/review',
      )
        .send({ action: 'publish' })
        .expect(200);
      expect(republished.body.status).toBe('published');
      expect(await objectExists('photos/' + photo.id + '/400.webp')).toBe(true);
    });

    it('requires the authenticator code to delete an account with two-factor authentication', async () => {
      const password = 'Correct-horse-1';
      const user = await account({ password });
      const setup = await as(user.token, 'post', 'account/2fa/enable')
        .send({ password })
        .expect(201);
      const totp = new TOTP({ secret: setup.body.secret as string });
      await as(
        user.token,
        'post',
        'account/2fa/verify/' + totp.generate(),
      ).expect(201);
      await pool.query('TRUNCATE auth_rate_limits');
      await as(user.token, 'post', 'account/delete')
        .send({ password })
        .expect(400);
      await as(user.token, 'post', 'account/delete')
        .send({ password, code: '12345' })
        .expect(400);
      await as(user.token, 'post', 'account/delete')
        .send({ password, code: '000000' })
        .expect(400);
      await as(user.token, 'post', 'account/delete')
        .send({
          password,
          code: totp.generate({ timestamp: Date.now() + 30_000 }),
        })
        .expect(204);
      expect(
        (await pool.query('SELECT 1 FROM auth_users WHERE id=$1', [user.id]))
          .rowCount,
      ).toBe(0);
    });
  },
);
