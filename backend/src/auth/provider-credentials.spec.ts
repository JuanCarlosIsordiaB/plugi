import { randomBytes } from 'node:crypto';
import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { jwtVerify } from 'jose';
import {
  providerFixture,
  testAppleId,
  testAppleIssuer,
} from '../../test/provider-fixture.js';
import { AuthSecrets, digest } from './credentials.js';
import { ProviderCredentials } from './provider-credentials.service.js';

describe('provider credential verification', () => {
  let fixture: ReturnType<typeof providerFixture>;
  let credentials: ProviderCredentials;
  let secrets: AuthSecrets;
  beforeEach(() => {
    vi.stubEnv('AUTH_ENCRYPTION_KEY', randomBytes(32).toString('hex'));
    fixture = providerFixture();
    secrets = new AuthSecrets();
    credentials = new ProviderCredentials(secrets);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('validates signatures, issuer, audience, expiry and subject', async () => {
    const valid = await fixture.token('google');
    const identity = await credentials.google(valid);
    expect(identity).toMatchObject({
      provider: 'google',
      subject: 'google-subject',
      email: 'user@gmail.com',
    });
    const signature = valid.lastIndexOf('.') + 1;
    const altered =
      valid.slice(0, signature) +
      (valid[signature] === 'A' ? 'B' : 'A') +
      valid.slice(signature + 1);
    for (const invalid of [
      altered,
      await fixture.token('apple'),
      await fixture.token('google', { aud: 'other' }),
      await fixture.token('google', { exp: 1 }),
      await fixture.token('google', { sub: '' }),
    ])
      await expect(credentials.google(invalid)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
  });

  it('accepts the native server and web client audiences only', async () => {
    const web = 'web-client.apps.googleusercontent.com';
    vi.stubEnv('GOOGLE_WEB_CLIENT_ID', web);
    const both = new ProviderCredentials(secrets);
    expect(both.availability().google).toBe(true);
    await expect(
      both.google(await fixture.token('google')),
    ).resolves.toMatchObject({ subject: 'google-subject' });
    await expect(
      both.google(await fixture.token('google', { aud: web })),
    ).resolves.toMatchObject({ subject: 'google-subject' });
    for (const aud of [
      'other.apps.googleusercontent.com',
      [web, 'other.apps.googleusercontent.com'],
    ])
      await expect(
        both.google(await fixture.token('google', { aud })),
      ).rejects.toBeInstanceOf(UnauthorizedException);

    vi.stubEnv('GOOGLE_SERVER_CLIENT_ID', '');
    const webOnly = new ProviderCredentials(secrets);
    expect(webOnly.availability().google).toBe(true);
    await expect(
      webOnly.google(await fixture.token('google')),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      webOnly.google(await fixture.token('google', { aud: web })),
    ).resolves.toMatchObject({ subject: 'google-subject' });
  });

  it('only accepts authoritative verified email for registration', async () => {
    for (const claims of [
      { email_verified: false },
      { email: 'user@example.test' },
      { email: 'invalid' },
    ])
      expect(
        (await credentials.google(await fixture.token('google', claims))).email,
      ).toBeUndefined();
    const hosted = await credentials.google(
      await fixture.token('google', {
        email: 'work@example.test',
        hd: 'example.test',
      }),
    );
    expect(hosted.email).toBe('work@example.test');
  });

  it('binds the native Apple nonce and code and checks the exchanged subject', async () => {
    const nonce = 'random-native-nonce';
    const token = await fixture.token('apple', { nonce: digest(nonce) });
    await expect(
      credentials.apple(token, 'code', 'different'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      credentials.apple(
        await fixture.token('apple', { nonce: digest(nonce), c_hash: 'wrong' }),
        'code',
        nonce,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    const identity = await credentials.apple(token, 'code', nonce);
    const wrongSubject = await fixture.token('apple', { sub: 'another-user' });
    fixture.tokenResponse.mockReturnValue(
      Response.json({ id_token: wrongSubject, refresh_token: 'test-refresh' }),
    );
    await expect(identity.exchangeAppleCode!()).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    fixture.tokenResponse.mockReturnValue(
      Response.json({ error: 'invalid_grant' }, { status: 400 }),
    );
    await expect(identity.exchangeAppleCode!()).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('exchanges and revokes a sealed Apple grant using a signed client secret', async () => {
    const nonce = 'random-native-nonce';
    const token = await fixture.token('apple', {
      nonce: digest(nonce),
      email_verified: 'true',
    });
    const identity = await credentials.apple(token, 'new-code', nonce);
    expect(identity.email).toBe('user@privaterelay.appleid.com');
    fixture.tokenResponse.mockReturnValue(
      Response.json({ id_token: token, refresh_token: 'test-refresh' }),
    );
    const sealed = await identity.exchangeAppleCode!();
    expect(sealed).not.toContain('test-refresh');
    expect(secrets.open(sealed)).toBe('test-refresh');
    await credentials.revokeAppleGrant(sealed);
    for (const endpoint of ['token', 'revoke']) {
      const call = fixture.fetchProvider.mock.calls.find(
        ([url]) => url === testAppleIssuer + '/auth/' + endpoint,
      );
      const fields = call?.[1].body as URLSearchParams;
      expect(fields.get('client_id')).toBe(testAppleId);
      const { payload, protectedHeader } = await jwtVerify(
        fields.get('client_secret')!,
        fixture.signingPublicKey,
        {
          algorithms: ['ES256'],
          issuer: '123456789A',
          audience: testAppleIssuer,
          subject: testAppleId,
        },
      );
      expect(payload.exp! - payload.iat!).toBe(300);
      expect(protectedHeader.kid).toBe('012345678B');
      if (endpoint === 'token') expect(fields.get('code')).toBe('new-code');
      else expect(fields.get('token')).toBe('test-refresh');
    }
  });

  it('reports unavailable configuration and handles provider outages separately from rejected credentials', async () => {
    vi.stubEnv('APPLE_PRIVATE_KEY', 'invalid-key');
    vi.stubEnv('GOOGLE_SERVER_CLIENT_ID', '');
    vi.stubEnv('GOOGLE_WEB_CLIENT_ID', '');
    const disabled = new ProviderCredentials(secrets);
    expect(disabled.availability()).toEqual({ google: false, apple: false });
    await expect(disabled.google('token')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(
      disabled.apple('token', 'code', 'nonce'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    fixture.fetchProvider.mockRejectedValueOnce(new Error('unavailable'));
    await expect(
      credentials.google(await fixture.token('google')),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
