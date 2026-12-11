import { UnauthorizedException } from '@nestjs/common';
import { googleAudiences, ProviderAuth } from './provider-auth.service.js';

const iosClientId = 'ios-client.apps.googleusercontent.com';
const webClientId = 'web-client.apps.googleusercontent.com';

describe('Google identity token audience', () => {
  let tokenInfo: ReturnType<typeof vi.fn<(url: string) => Promise<Response>>>;
  const claims = (aud: string) => ({
    sub: 'google-subject',
    email: 'user@gmail.com',
    name: 'Example',
    aud,
    exp: String(Math.floor(Date.now() / 1000) + 300),
  });
  const respondWith = (aud: string) =>
    tokenInfo.mockResolvedValue(Response.json(claims(aud)));

  beforeEach(() => {
    vi.stubEnv('GOOGLE_CLIENT_ID', iosClientId);
    vi.stubEnv('GOOGLE_WEB_CLIENT_ID', webClientId);
    tokenInfo = vi.fn<(url: string) => Promise<Response>>();
    vi.stubGlobal('fetch', tokenInfo);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([iosClientId, webClientId])('accepts audience %s', async (aud) => {
    respondWith(aud);
    await expect(new ProviderAuth().verifyGoogle('token')).resolves.toEqual({
      subject: 'google-subject',
      email: undefined,
      name: 'Example',
    });
  });

  it('returns only a provider-verified Gmail or Workspace email', async () => {
    const verify = async (extra: Record<string, unknown>) => {
      tokenInfo.mockResolvedValue(
        Response.json({ ...claims(iosClientId), ...extra }),
      );
      return (await new ProviderAuth().verifyGoogle('token')).email;
    };
    expect(await verify({ email_verified: 'true' })).toBe('user@gmail.com');
    expect(await verify({ email_verified: 'false' })).toBeUndefined();
    expect(await verify({})).toBeUndefined();
    expect(
      await verify({ email_verified: 'true', email: 'user@example.test' }),
    ).toBeUndefined();
    expect(
      await verify({
        email_verified: 'true',
        email: 'work@example.test',
        hd: 'example.test',
      }),
    ).toBe('work@example.test');
  });

  it('rejects an unknown or missing audience with 401', async () => {
    respondWith('other.apps.googleusercontent.com');
    await expect(
      new ProviderAuth().verifyGoogle('token'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    respondWith('');
    await expect(
      new ProviderAuth().verifyGoogle('token'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('ignores empty client IDs and accepts the web client alone', async () => {
    vi.stubEnv('GOOGLE_CLIENT_ID', '  ');
    expect(googleAudiences()).toEqual([webClientId]);
    respondWith(iosClientId);
    await expect(
      new ProviderAuth().verifyGoogle('token'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    respondWith(webClientId);
    await expect(
      new ProviderAuth().verifyGoogle('token'),
    ).resolves.toMatchObject({ subject: 'google-subject' });
  });

  it('is unavailable when no Google client ID is configured', async () => {
    vi.stubEnv('GOOGLE_CLIENT_ID', '');
    vi.stubEnv('GOOGLE_WEB_CLIENT_ID', '');
    expect(googleAudiences()).toEqual([]);
    await expect(
      new ProviderAuth().verifyGoogle('token'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tokenInfo).not.toHaveBeenCalled();
  });
});
