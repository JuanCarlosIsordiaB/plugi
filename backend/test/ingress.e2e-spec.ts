import { UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { AuthMail } from '../src/auth/auth-mail.service.js';
import { AuthSecrets, digest } from '../src/auth/credentials.js';
import { ProviderAuth } from '../src/auth/provider-auth.service.js';
import { ProviderCredentials } from '../src/auth/provider-credentials.service.js';
import { DatabaseService } from '../src/database/database.service.js';
import { readTrustProxy } from '../src/environment.js';

const query = vi.fn(() => Promise.resolve({ rows: [{ hits: 1 }] }));
const spoofed = '203.0.113.9';

async function start(trustProxy?: string) {
  const fixture = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AuthMail)
    .useValue({})
    .overrideProvider(AuthSecrets)
    .useValue({})
    .overrideProvider(DatabaseService)
    .useValue({ query })
    .compile();
  const app = fixture.createNestApplication<NestExpressApplication>();
  // Mirrors main.ts so the test exercises the same TRUST_PROXY parsing.
  const trust = readTrustProxy({ TRUST_PROXY: trustProxy });
  if (trust !== undefined) app.set('trust proxy', trust);
  await app.listen(0, '127.0.0.1');
  return app;
}

// AuthLimit stores a digest of the rule name and the client IP from req.ip.
const limitedIps = () =>
  query.mock.calls.map((call) => (call as unknown[][])[1]?.[0]);
const ipBucket = (ip: string) => digest('session:ip:' + ip);

describe('auth rate-limit client address', () => {
  let app: NestExpressApplication | undefined;
  beforeEach(() => query.mockClear());
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('ignores a spoofed X-Forwarded-For when TRUST_PROXY is unset', async () => {
    app = await start();
    await request(app.getHttpServer())
      .get('/api/v1/auth/providers')
      .set('X-Forwarded-For', spoofed)
      .expect(200);
    expect(limitedIps()).toContain(ipBucket('127.0.0.1'));
    expect(limitedIps()).not.toContain(ipBucket(spoofed));
  });

  it('uses X-Forwarded-For from a trusted loopback proxy', async () => {
    app = await start('loopback');
    await request(app.getHttpServer())
      .get('/api/v1/auth/providers')
      .set('X-Forwarded-For', spoofed)
      .expect(200);
    expect(limitedIps()).toContain(ipBucket(spoofed));
    expect(limitedIps()).not.toContain(ipBucket('127.0.0.1'));
  });
});

describe('duplicate provider routes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  // AuthController and ProviderController both declare these routes. Their
  // availability sources and rate-limit rule names identify the dispatched handler.
  it('dispatches GET and POST /api/v1/auth/providers* to AuthController', async () => {
    vi.stubEnv('GOOGLE_CLIENT_ID', 'ios-client.apps.googleusercontent.com');
    vi.stubEnv('GOOGLE_SERVER_CLIENT_ID', '');
    vi.stubEnv('GOOGLE_WEB_CLIENT_ID', '');
    vi.stubEnv('APPLE_BUNDLE_ID', '');
    const rejected = () => Promise.reject(new UnauthorizedException());
    const verified = {
      google: vi
        .spyOn(ProviderAuth.prototype, 'verifyGoogle')
        .mockImplementation(rejected),
      apple: vi
        .spyOn(ProviderAuth.prototype, 'verifyApple')
        .mockImplementation(rejected),
    };
    const credentials = {
      google: vi
        .spyOn(ProviderCredentials.prototype, 'google')
        .mockImplementation(rejected),
      apple: vi
        .spyOn(ProviderCredentials.prototype, 'apple')
        .mockImplementation(rejected),
    };
    const app = await start();
    try {
      const server = app.getHttpServer();
      // Only AuthController reads GOOGLE_CLIENT_ID for availability.
      const { body } = await request(server)
        .get('/api/v1/auth/providers')
        .expect(200);
      expect(body).toEqual({ apple: false, google: true });
      expect(Object.keys(body)).toEqual(['apple', 'google']);
      // Each controller applies a distinct rate-limit rule, recorded before the handler runs.
      query.mockClear();
      // Well-formed bodies without an email reach token verification (401), not input validation (400).
      await request(server)
        .post('/api/v1/auth/providers/google')
        .send({ identityToken: 'token' })
        .expect(401);
      await request(server)
        .post('/api/v1/auth/providers/apple')
        .send({
          identityToken: 'token',
          authorizationCode: 'code',
          nonce: 'valid-native-nonce',
        })
        .expect(401);
      const buckets = limitedIps();
      expect(buckets).toContain(digest('social-sign-in:ip:127.0.0.1'));
      for (const rule of ['provider-google', 'provider-apple'])
        expect(buckets).not.toContain(digest(rule + ':ip:127.0.0.1'));
    } finally {
      await app.close();
    }
    expect(verified.google).toHaveBeenCalledExactlyOnceWith('token');
    expect(verified.apple).toHaveBeenCalledExactlyOnceWith(
      'token',
      'valid-native-nonce',
    );
    expect(credentials.google).not.toHaveBeenCalled();
    expect(credentials.apple).not.toHaveBeenCalled();
  });
});
