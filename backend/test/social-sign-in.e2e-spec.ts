import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TOTP } from 'otpauth';
import { Pool } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { AuthMail } from '../src/auth/auth-mail.service.js';
import { digest } from '../src/auth/credentials.js';
import { readPostgresConfig } from '../src/database/database.config.js';
import { DatabaseService } from '../src/database/database.service.js';
import { loadBackendEnv } from '../src/environment.js';
import { providerFixture, testAppleId } from './provider-fixture.js';

const prefix = '/api/v1/';
const schema = 'social_test_' + randomUUID().replaceAll('-', '');
const tokenInfoUrl = 'https://oauth2.googleapis.com/tokeninfo?id_token=';
const googleClientId = 'ios-client.apps.googleusercontent.com';

// Covers the provider routes as served by AuthController (ProviderAuth + AuthService).
describe.runIf(process.env.AUTH_TEST_POSTGRES === '1')(
  'served social sign-in over HTTP and PostgreSQL',
  () => {
    let admin: Pool;
    let pool: Pool;
    let app: INestApplication<App>;
    let server: App;
    let provider: ReturnType<typeof providerFixture>;
    const googleClaims = new Map<string, Record<string, unknown>>();

    beforeAll(async () => {
      loadBackendEnv();
      const pg = readPostgresConfig(process.env);
      admin = new Pool(pg);
      await admin.query('CREATE SCHEMA ' + schema);
      pool = new Pool({ ...pg, options: '-c search_path=' + schema });
      for (const migration of [
        '001_first_party_auth',
        '009_provider_auth',
        '009_social_identities',
        '002_charging_stations',
        '012_charger_photos',
        '014_station_photos',
        '015_recovery_code',
      ])
        await pool.query(
          await readFile(
            new URL('../migrations/' + migration + '.sql', import.meta.url),
            'utf8',
          ),
        );
      provider = providerFixture();
      const keysAndApple = provider.fetchProvider.getMockImplementation()!;
      provider.fetchProvider.mockImplementation(async (url, init) => {
        const path = url.toString();
        if (!path.startsWith(tokenInfoUrl)) return keysAndApple(url, init);
        const claims = googleClaims.get(
          decodeURIComponent(path.slice(tokenInfoUrl.length)),
        );
        return claims
          ? Response.json(claims)
          : Response.json({ error: 'invalid_token' }, { status: 400 });
      });
      vi.stubEnv('AUTH_ENCRYPTION_KEY', randomBytes(32).toString('hex'));
      vi.stubEnv('GOOGLE_CLIENT_ID', googleClientId);
      vi.stubEnv('APPLE_BUNDLE_ID', testAppleId);
      const fixture = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(DatabaseService)
        .useValue(new DatabaseService(pool))
        .overrideProvider(AuthMail)
        .useValue({ send: () => Promise.resolve() })
        .compile();
      app = fixture.createNestApplication();
      await app.listen(0, '127.0.0.1');
      server = app.getHttpServer();
    });

    afterAll(async () => {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      if (app) await app.close();
      else if (pool) await pool.end();
      if (admin) {
        try {
          await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
        } finally {
          await admin.end();
        }
      }
    });

    beforeEach(async () => {
      await pool.query(
        'TRUNCATE auth_challenges, auth_sessions, auth_users, auth_rate_limits, auth_social_identities, auth_provider_identities CASCADE',
      );
      googleClaims.clear();
    });

    const post = (path: string) => request(server).post(prefix + path);
    const google = (claims: Record<string, unknown> = {}) => {
      const token = 'google-' + randomUUID();
      googleClaims.set(token, {
        sub: 'google-subject',
        email: 'user@gmail.com',
        email_verified: 'true',
        aud: googleClientId,
        exp: String(Math.floor(Date.now() / 1000) + 300),
        ...claims,
      });
      return post('auth/providers/google').send({ identityToken: token });
    };
    const nonce = 'random-native-nonce';
    // Signing is async, so the helper asserts the status and resolves to the response.
    const apple = async (
      status: number,
      claims: Record<string, unknown> = {},
    ) => {
      // Apple's token endpoint returns an ID token for the same subject and a refresh token.
      provider.tokenResponse.mockReturnValue(
        Response.json({
          id_token: await provider.token('apple', { nonce: digest(nonce) }),
          refresh_token: 'apple-refresh-token',
        }),
      );
      return post('auth/providers/apple')
        .send({
          identityToken: await provider.token('apple', {
            nonce: digest(nonce),
            ...claims,
          }),
          authorizationCode: 'unused-code',
          nonce,
        })
        .expect(status);
    };

    it('registers a verified Google account once and returns tokens for the same subject', async () => {
      const created = await google().expect(200);
      expect(created.body).toMatchObject({
        accessToken: expect.any(String),
        refreshToken: expect.any(String),
        newAccount: true,
      });
      const profile = (
        await request(server)
          .get(prefix + 'auth/session')
          .auth(created.body.accessToken as string, { type: 'bearer' })
          .expect(200)
      ).body.user;
      expect(profile).toMatchObject({
        email: 'user@gmail.com',
        canChangePassword: false,
      });
      // A returning subject is identified without relying on the email claim.
      const returning = await google({ email_verified: 'false' }).expect(200);
      expect(returning.body.accessToken).toEqual(expect.any(String));
      expect(returning.body).not.toHaveProperty('newAccount');
    });

    it('requires a provider-verified email to create an account', async () => {
      await google({ email_verified: 'false' }).expect(401);
      await google({ email: 'user@example.test' }).expect(401);
      await apple(401, { email_verified: false });
      await apple(401, { email: undefined });
      expect((await pool.query('SELECT 1 FROM auth_users')).rowCount).toBe(0);
    });

    it('accepts a verified Apple private relay address and returns tokens for the same subject', async () => {
      const created = await apple(200);
      expect(created.body.newAccount).toBe(true);
      const returning = await apple(200, { email: undefined });
      expect(returning.body).not.toHaveProperty('newAccount');
      const { rows } = await pool.query<{ email: string }>(
        'SELECT email FROM auth_users',
      );
      expect(rows).toEqual([{ email: 'user@privaterelay.appleid.com' }]);
      // The exchanged refresh token is stored sealed for revocation on account deletion.
      const grants = await pool.query<{ sealed: string }>(
        'SELECT apple_refresh_token_sealed AS sealed FROM auth_social_identities',
      );
      expect(grants.rows[0].sealed).toMatch(/^[\w+/=]+\.[\w+/=]+\.[\w+/=]+$/);
      expect(grants.rows[0].sealed).not.toContain('apple-refresh-token');
    });

    it('rejects an Apple sign-in whose authorization code Apple refuses, without creating an account', async () => {
      const identityToken = await provider.token('apple', { nonce: digest(nonce) });
      provider.tokenResponse.mockReturnValue(
        Response.json({ error: 'invalid_grant' }, { status: 400 }),
      );
      await post('auth/providers/apple')
        .send({ identityToken, authorizationCode: 'used-code', nonce })
        .expect(401);
      await post('auth/providers/apple')
        .send({ identityToken, nonce })
        .expect(400);
      expect((await pool.query('SELECT 1 FROM auth_users')).rowCount).toBe(0);
    });

    it('refuses to link a new provider subject to an existing account email', async () => {
      await pool.query(
        `INSERT INTO auth_users(id,name,email,password_hash) VALUES($1,'Existing','user@gmail.com','scrypt-v1$x$y')`,
        [randomUUID()],
      );
      await google().expect(409);
      expect(
        (await pool.query('SELECT 1 FROM auth_social_identities')).rowCount,
      ).toBe(0);
      expect((await pool.query('SELECT 1 FROM auth_sessions')).rowCount).toBe(
        0,
      );
    });

    it('requires the second factor for a returning provider account with TOTP', async () => {
      const access = (await google().expect(200)).body.accessToken as string;
      const account = (path: string) =>
        post('account/' + path).auth(access, { type: 'bearer' });
      await pool.query(
        "UPDATE auth_sessions SET created_at=now()-interval '11 minutes'",
      );
      await account('2fa/enable').expect(403);
      await pool.query('UPDATE auth_sessions SET created_at=now()');
      const setup = await account('2fa/enable').expect(201);
      const totp = new TOTP({ secret: setup.body.secret as string });
      await account('2fa/verify/' + totp.generate()).expect(201);

      const pending = await google().expect(200);
      expect(pending.body).toEqual({
        requiresTwoFactor: true,
        challengeId: expect.any(String),
      });
      const completed = await post(
        'auth/2fa/sign-in/' + totp.generate({ timestamp: Date.now() + 30000 }),
      )
        .set('x-challenge-id', pending.body.challengeId as string)
        .expect(200);
      expect(completed.body.accessToken).toEqual(expect.any(String));
    });
  },
);
