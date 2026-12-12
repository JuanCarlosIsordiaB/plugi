import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TOTP } from 'otpauth';
import { Pool } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { Express } from 'express';
import { AppModule } from '../src/app.module.js';
import { AuthMail } from '../src/auth/auth-mail.service.js';
import { DatabaseService } from '../src/database/database.service.js';
import { readPostgresConfig } from '../src/database/database.config.js';
import { loadBackendEnv } from '../src/environment.js';

import { providerFixture } from './provider-fixture.js';
import { AuthSecrets, digest } from '../src/auth/credentials.js';

interface Tokens {
  accessToken: string;
  refreshToken: string;
}
const first = 'alice@example.test';
const second = 'bob@example.test';
const password = 'Initial-1234!';
const replacement = 'Changed-1234!';
const reset = 'Recovered-1234!';
const prefix = '/api/v1/';
const schema = 'auth_test_' + randomUUID().replaceAll('-', '');
const outbox = new Map<string, string>();

describe.runIf(process.env.AUTH_TEST_POSTGRES === '1')(
  'first-party authentication over HTTP and PostgreSQL',
  () => {
    let admin: Pool;
    let pool: Pool;
    let app: INestApplication<App>;
    let server: App;
    let provider: ReturnType<typeof providerFixture>;
    beforeAll(async () => {
      loadBackendEnv();
      const pg = readPostgresConfig(process.env);
      admin = new Pool(pg);
      await admin.query('CREATE SCHEMA ' + schema);
      pool = new Pool({ ...pg, options: '-c search_path=' + schema });
      for (const migration of [
        '001_first_party_auth',
        '009_provider_auth',
        '015_recovery_code',
      ]) {
        await pool.query(
          await readFile(
            new URL('../migrations/' + migration + '.sql', import.meta.url),
            'utf8',
          ),
        );
      }
      provider = providerFixture();
      vi.stubEnv('SKIP_EMAIL_VERIFICATION', '');
      vi.stubEnv('AUTH_ENCRYPTION_KEY', randomBytes(32).toString('hex'));
      const fixture = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(DatabaseService)
        .useValue(new DatabaseService(pool))
        .overrideProvider(AuthMail)
        .useValue({
          send: (to: string, kind: string, code?: string) => {
            outbox.set(to, code ?? kind);
            return Promise.resolve();
          },
        })
        .compile();
      app = fixture.createNestApplication();
      // Simulate a trusted loopback ingress to exercise independent source-IP and mailbox limits.
      const express: Express = app.getHttpAdapter().getInstance();
      express.set('trust proxy', 'loopback');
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
        'TRUNCATE auth_challenges, auth_sessions, auth_users, auth_rate_limits, auth_provider_identities, auth_provider_token_uses',
      );
      outbox.clear();
    });

    const post = (path: string) => request(server).post(prefix + path);
    const get = (path: string) => request(server).get(prefix + path);
    const signIn = (email: string, pw: string) =>
      post('auth/sign-in').send({ email, password: pw });
    const session = (token: string) =>
      get('auth/session').auth(token, { type: 'bearer' });
    const rotate = (token: string) =>
      post('auth/refresh').auth(token, { type: 'bearer' });
    async function register(email: string): Promise<Tokens> {
      const pending = await post('auth/sign-up')
        .send({ name: 'Example', email, password })
        .expect(201);
      const pendingId = pending.body.challengeId as string;
      const code = outbox.get(email);
      expect(code).toMatch(/^\d{6}$/);
      const path = 'auth/verify-email/' + code;
      const confirmed = await post(path)
        .set('x-challenge-id', pendingId.toUpperCase())
        .expect(201);
      expect(confirmed.body.newAccount).toBe(true);
      await post(path).set('x-challenge-id', pendingId).expect(401);
      return confirmed.body as Tokens;
    }

    const google = (identityToken: string) =>
      post('auth/providers/google').send({ identityToken });

    it('creates a provider-only account once, rejects replay and password recovery, and preserves its second factor', async () => {
      await get('auth/providers').expect(200, { google: true, apple: true });
      const token = await provider.token('google');
      const pair = await Promise.all([google(token), google(token)]);
      expect(pair.map((reply) => reply.status).sort((a, b) => a - b)).toEqual([
        200, 401,
      ]);
      const success = pair.find((reply) => reply.status === 200)!;
      expect(success.body.newAccount).toBe(true);
      const repeat = await google(await provider.token('google')).expect(200);
      expect(repeat.body).not.toHaveProperty('newAccount');
      const access = (success.body as Tokens).accessToken;
      const profile = (await session(access).expect(200)).body.user;
      expect(profile.canChangePassword).toBe(false);
      expect(profile.email).toBe('user@gmail.com');
      const recovery = await post('auth/forgot-password')
        .send({ email: profile.email })
        .expect(201);
      expect(outbox.has(profile.email as string)).toBe(false);
      expect(
        (
          await pool.query('SELECT user_id FROM auth_challenges WHERE id=$1', [
            recovery.body.id,
          ])
        ).rows[0].user_id,
      ).toBeNull();
      await signIn(profile.email as string, password).expect(401);
      await request(server)
        .put(prefix + 'account/profile/password')
        .auth(access, { type: 'bearer' })
        .send({ currentPassword: password, newPassword: replacement })
        .expect(400);
      const acct = (path: string) =>
        post('account/' + path).auth(access, { type: 'bearer' });
      const setup = await acct('2fa/enable').expect(201);
      const totp = new TOTP({ secret: setup.body.secret as string });
      await acct('2fa/verify/' + totp.generate()).expect(201);
      const next = await google(
        await provider.token('google', { email: 'different@example.test' }),
      ).expect(200);
      expect(next.body).toEqual({
        requiresTwoFactor: true,
        challengeId: expect.any(String),
      });
      const completed = await post(
        'auth/2fa/sign-in/' + totp.generate({ timestamp: Date.now() + 30000 }),
      )
        .set('x-challenge-id', next.body.challengeId as string)
        .expect(200);
      const returning = (await session((completed.body as Tokens).accessToken))
        .body.user;
      expect(completed.body).not.toHaveProperty('newAccount');
      expect(returning.id).toBe(profile.id);
      expect(returning.email).toBe(profile.email);
    });

    it('refuses same-mailbox account linking, unverified registration and client-supplied profile assertions', async () => {
      const existing = await register(first);
      expect(
        (await session(existing.accessToken)).body.user.canChangePassword,
      ).toBe(true);
      await google(
        await provider.token('google', { email: first, hd: 'example.test' }),
      ).expect(409);
      await google(await provider.token('google', { email: second })).expect(
        401,
      );
      await google(
        await provider.token('google', { email_verified: false }),
      ).expect(401);
      await post('auth/providers/google')
        .send({ identityToken: 'token', email: first })
        .expect(400);
      await post('auth/providers/apple')
        .send({
          identityToken: 'token',
          nonce: 'short',
          authorizationCode: 'code',
        })
        .expect(400);
      expect(
        (await pool.query('SELECT 1 FROM auth_provider_identities')).rowCount,
      ).toBe(0);
      expect(
        (await pool.query('SELECT 1 FROM auth_provider_token_uses')).rowCount,
      ).toBe(0);
    });

    it('limits repeated provider credential attempts per source and provider', async () => {
      for (let attempt = 0; attempt < 10; attempt++)
        await google('invalid-token').expect(401);
      await google('invalid-token').expect(429);
      await post('auth/providers/apple')
        .send({
          identityToken: 'invalid-token',
          authorizationCode: 'unused',
          nonce: 'valid-native-nonce',
        })
        .expect(401);
    });

    it('rolls back a failed Apple exchange, stores only its sealed grant and accepts returning subjects without email', async () => {
      const nonce = 'random-native-nonce';
      const token = await provider.token('apple', { nonce: digest(nonce) });
      const apple = (identityToken: string, name?: string) =>
        post('auth/providers/apple').send({
          identityToken,
          authorizationCode: 'authorization-code',
          nonce,
          name,
        });
      provider.tokenResponse.mockReturnValue(
        Response.json({ error: 'invalid_grant' }, { status: 400 }),
      );
      await apple(token).expect(401);
      expect((await pool.query('SELECT 1 FROM auth_users')).rowCount).toBe(0);
      const response = (idToken: string, refresh: string) =>
        Response.json({ id_token: idToken, refresh_token: refresh });
      provider.tokenResponse.mockReturnValue(response(token, 'refresh-one'));
      const signedUp = await apple(token, 'My name').expect(200);
      expect(signedUp.body.newAccount).toBe(true);
      const user = (await session((signedUp.body as Tokens).accessToken)).body
        .user;
      expect(user.name).toBe('My name');
      expect(user.email).toBe('user@privaterelay.appleid.com');
      const next = await provider.token('apple', {
        nonce: digest(nonce),
        email: undefined,
        email_verified: undefined,
      });
      provider.tokenResponse.mockReturnValue(response(next, 'refresh-two'));
      const signedIn = await apple(next).expect(200);
      expect(signedIn.body).not.toHaveProperty('newAccount');
      const returningUser = (
        await session((signedIn.body as Tokens).accessToken)
      ).body.user;
      expect(returningUser.id).toBe(user.id);
      expect(returningUser.name).toBe('My name');
      const { rows } = await pool.query<{ apple_refresh_token_sealed: string }>(
        'SELECT apple_refresh_token_sealed FROM auth_provider_identities WHERE user_id=$1',
        [user.id],
      );
      expect(rows[0].apple_refresh_token_sealed).not.toContain('refresh-two');
      expect(
        app.get(AuthSecrets).open(rows[0].apple_refresh_token_sealed),
      ).toBe('refresh-two');
      await apple(next).expect(401);
      await google(
        await provider.token('google', {
          email: user.email,
          hd: 'example.test',
        }),
      ).expect(409);
    });

    it('rotates concurrent refreshes exactly once and revokes all credentials on password change and reset', async () => {
      const a = await register(first);
      const b = await register(second);
      await get('auth/session').expect(401);
      await session(a.refreshToken).expect(401);
      await rotate(a.accessToken).expect(401);
      const login = (await signIn(first, password).expect(200)).body as Tokens;
      expect(login).not.toHaveProperty('newAccount');
      const pair = await Promise.all([
        rotate(a.refreshToken),
        rotate(a.refreshToken),
      ]);
      expect(pair.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        201, 401,
      ]);
      const next = pair.find((r) => r.status === 201)!.body as Tokens;
      expect(next).not.toHaveProperty('newAccount');
      await session(a.accessToken).expect(401);
      const change = (currentPassword: string) =>
        request(server)
          .put(prefix + 'account/profile/password')
          .auth(next.accessToken, { type: 'bearer' })
          .send({ currentPassword, newPassword: replacement });
      await change('wrong').expect(400);
      await change(password).expect(200);
      await session(next.accessToken).expect(401);
      await rotate(login.refreshToken).expect(401);
      await signIn(first, password).expect(401);
      const beforeReset = (await signIn(first, replacement).expect(200))
        .body as Tokens;
      const anonymous = await post('auth/forgot-password')
        .send({ email: 'missing@example.test' })
        .expect(201);
      const recovery = await post('auth/forgot-password')
        .send({ email: first })
        .expect(201);
      expect(Object.keys(anonymous.body).sort()).toEqual(
        Object.keys(recovery.body).sort(),
      );
      expect(anonymous.body.id).toEqual(expect.any(String));
      const id = recovery.body.id as string;
      const token = outbox.get(first);
      await get('auth/reset-password/verify/' + token)
        .set('x-challenge-id', id)
        .expect(200);
      await post('auth/reset-password/' + token)
        .set('x-challenge-id', id)
        .send({ password: reset })
        .expect(201);
      await post('auth/reset-password/' + token)
        .set('x-challenge-id', id)
        .send({ password: replacement })
        .expect(401);
      await session(beforeReset.accessToken).expect(401);
      await rotate(beforeReset.refreshToken).expect(401);
      const after = (await signIn(first, reset).expect(200)).body as Tokens;
      await post('auth/logout')
        .auth(after.accessToken, { type: 'bearer' })
        .expect(201);
      await session(after.accessToken).expect(401);
      await rotate(after.refreshToken).expect(401);
      expect((await session(b.accessToken).expect(200)).body.user.email).toBe(
        second,
      );
    }, 30000);

    it('isolates profile and session management, enforces setup, TOTP replay protection and password challenge revocation', async () => {
      const a = await register(first);
      const b = await register(second);
      const acct = (path: string) =>
        post('account/' + path).auth(a.accessToken, { type: 'bearer' });
      const otherSession = (await session(b.accessToken)).body.id as string;
      await request(server)
        .delete(prefix + 'account/sessions/' + otherSession)
        .auth(a.accessToken, { type: 'bearer' })
        .expect(404);
      await request(server)
        .put(prefix + 'account/profile')
        .auth(a.accessToken, { type: 'bearer' })
        .send({ name: 'Alice' })
        .expect(200);
      expect((await session(a.accessToken)).body.user.name).toBe('Alice');
      await acct('2fa/enable').expect(400);
      await acct('2fa/enable').send({ password: 'wrong' }).expect(400);
      const setup = await acct('2fa/enable').send({ password }).expect(201);
      expect(setup.body.qrCode).toMatch(/^data:image\/png;base64,/);
      const totp = new TOTP({ secret: setup.body.secret as string });
      const now = Date.now();
      const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
      try {
        const code = totp.generate({ timestamp: now });
        await acct('2fa/verify/' + code).expect(201);
        const pending = (await signIn(first, password).expect(200)).body;
        expect(pending.requiresTwoFactor).toBe(true);
        const id = pending.challengeId as string;
        await post('auth/2fa/sign-in/' + code)
          .set('x-challenge-id', id)
          .expect(401);
        const nextCode = totp.generate({ timestamp: now + 30000 });
        await post('auth/2fa/sign-in/' + nextCode)
          .set('x-challenge-id', id)
          .expect(200);
        await post('auth/2fa/sign-in/' + nextCode)
          .set('x-challenge-id', id)
          .expect(401);
        const stale = (await signIn(first, password).expect(200)).body
          .challengeId as string;
        await request(server)
          .put(prefix + 'account/profile/password')
          .auth(a.accessToken, { type: 'bearer' })
          .send({ currentPassword: password, newPassword: replacement })
          .expect(200);
        await get('auth/2fa/challenge')
          .set('x-challenge-id', stale)
          .expect(401);
        clock.mockReturnValue(now + 60000);
        const subsequent = (await signIn(first, replacement).expect(200)).body
          .challengeId as string;
        const fresh = await post(
          'auth/2fa/sign-in/' + totp.generate({ timestamp: now + 60000 }),
        )
          .set('x-challenge-id', subsequent)
          .expect(200);
        await post(
          'account/2fa/disable/' + totp.generate({ timestamp: now + 90000 }),
        )
          .auth(fresh.body.accessToken as string, { type: 'bearer' })
          .expect(201);
        await signIn(first, replacement)
          .expect(200)
          .expect((response) => expect(response.body.accessToken).toBeTruthy());
      } finally {
        clock.mockRestore();
      }
    }, 30000);

    it('does not reveal a registered address and only tells its owner', async () => {
      await register(first);
      outbox.clear();
      const known = await post('auth/sign-up')
        .send({ name: 'Other', email: first, password: replacement })
        .expect(201);
      expect(known.body).toEqual({ challengeId: expect.any(String) });
      expect(outbox.get(first)).toBe('account_exists');
      await signIn(first, replacement).expect(401);
      await signIn(first, password).expect(200);
      const { rows } = await pool.query(
        'SELECT count(*)::int AS users FROM auth_users',
      );
      expect(rows[0].users).toBe(1);
    }, 30000);

    it('spends the recovery code once and turns two-factor authentication off', async () => {
      const a = await register(first);
      const acct = (path: string) =>
        post('account/' + path).auth(a.accessToken, { type: 'bearer' });
      const setup = await acct('2fa/enable').send({ password }).expect(201);
      const totp = new TOTP({ secret: setup.body.secret as string });
      const enabled = await acct('2fa/verify/' + totp.generate()).expect(201);
      const code = enabled.body.recoveryCode as string;
      expect(code).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){3}[0-9A-HJKMNP-TV-Z]{5}$/);
      const stored = await pool.query(
        'SELECT recovery_code_hash FROM auth_users',
      );
      expect(stored.rows[0].recovery_code_hash).not.toContain(code);

      const id = (await signIn(first, password).expect(200)).body
        .challengeId as string;
      const recover = (value: string) =>
        post('auth/2fa/recover')
          .set('x-challenge-id', id)
          .send({ code: value });
      await recover('00000-00000-00000-00000').expect(401);
      const session = await recover(
        code.toLowerCase().replaceAll('-', ' '),
      ).expect(200);
      expect(session.body.accessToken).toEqual(expect.any(String));
      await recover(code).expect(401);
      const next = await signIn(first, password).expect(200);
      expect(next.body.accessToken).toEqual(expect.any(String));
    }, 30000);

    it('caps authenticator guesses per account across addresses and challenges', async () => {
      const a = await register(first);
      const setup = await post('account/2fa/enable')
        .auth(a.accessToken, { type: 'bearer' })
        .send({ password })
        .expect(201);
      const totp = new TOTP({ secret: setup.body.secret as string });
      await post('account/2fa/verify/' + totp.generate())
        .auth(a.accessToken, { type: 'bearer' })
        .expect(201);
      await pool.query('TRUNCATE auth_rate_limits');
      const guess = async (n: number, code: string) => {
        const pending = await post('auth/sign-in')
          .set('X-Forwarded-For', '192.0.2.' + n)
          .send({ email: first, password });
        return post('auth/2fa/sign-in/' + code)
          .set('X-Forwarded-For', '192.0.2.' + n)
          .set('x-challenge-id', pending.body.challengeId as string);
      };
      const valid = totp.generate({ timestamp: Date.now() + 30000 });
      const wrong = valid === '000000' ? '000001' : '000000';
      for (let n = 1; n <= 10; n++) {
        if (n === 9)
          // Keep the sign-in mailbox limit out of the way of the one under test.
          await pool.query(
            "UPDATE auth_rate_limits SET hits=1 WHERE hits<=10 AND bucket<>$1",
            [
              digest(
                'totp-account:' +
                  (await pool.query('SELECT id FROM auth_users')).rows[0].id,
              ),
            ],
          );
        expect((await guess(n, wrong)).status).toBe(401);
      }
      expect((await guess(11, valid)).status).toBe(429);
    }, 30000);

    it('enforces route limits, validity windows and single-mailbox input', async () => {
      await post('auth/sign-up')
        .send({ name: 'A', email: 'Alice<a@example.com>', password })
        .expect(400);
      const a = await register(first);
      await pool.query(
        "UPDATE auth_sessions SET access_expires_at=now()-interval '1 second', expires_at=now()-interval '1 second'",
      );
      await session(a.accessToken).expect(401);
      await rotate(a.refreshToken).expect(401);
      const pending = (
        await post('auth/forgot-password').send({ email: first })
      ).body.id as string;
      await pool.query(
        "UPDATE auth_challenges SET expires_at=now()-interval '1 second' WHERE id=$1",
        [pending],
      );
      await get('auth/reset-password/verify/' + outbox.get(first))
        .set('x-challenge-id', pending)
        .expect(401);
      for (let n = 0; n < 5; n++) await signIn(first, 'wrong').expect(401);
      await signIn(first, password).expect(429);
    }, 30000);

    it('shares the recovery mailbox budget across source IPs and email casing', async () => {
      for (let n = 1; n <= 4; n++) {
        await post('auth/forgot-password')
          .set('X-Forwarded-For', '192.0.2.' + n)
          .send({ email: n % 2 ? first : first.toUpperCase() })
          .expect(n === 4 ? 429 : 201);
      }
      await post('auth/forgot-password')
        .set('X-Forwarded-For', '192.0.2.4')
        .send({ email: second })
        .expect(201);
    });
  },
);
