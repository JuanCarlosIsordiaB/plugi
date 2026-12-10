import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { SignJWT, type JWTPayload } from 'jose';

export const testGoogleId = 'test-client.apps.googleusercontent.com';
export const testAppleId = 'test.app.buscapila';
export const testAppleIssuer = 'https://appleid.apple.com';
export const testGoogleIssuer = 'https://accounts.google.com';

export function providerFixture() {
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const signing = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  vi.stubEnv('GOOGLE_SERVER_CLIENT_ID', testGoogleId);
  vi.stubEnv('APPLE_CLIENT_ID', testAppleId);
  vi.stubEnv('APPLE_TEAM_ID', '123456789A');
  vi.stubEnv('APPLE_KEY_ID', '012345678B');
  vi.stubEnv(
    'APPLE_PRIVATE_KEY',
    signing.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
  );
  const jwk = {
    ...rsa.publicKey.export({ format: 'jwk' }),
    kid: 'test-key',
    alg: 'RS256',
  };
  const tokenResponse = vi.fn<() => Response>();
  const fetchProvider = vi.fn(async (url: string | URL, init: RequestInit) => {
    const path = url.toString();
    if (
      path === 'https://www.googleapis.com/oauth2/v3/certs' ||
      path === testAppleIssuer + '/auth/keys'
    )
      return Response.json({ keys: [jwk] });
    if (path === testAppleIssuer + '/auth/token' && init.method === 'POST')
      return tokenResponse();
    if (path === testAppleIssuer + '/auth/revoke' && init.method === 'POST')
      return new Response();
    throw new Error('Unexpected provider URL');
  });
  vi.stubGlobal('fetch', fetchProvider);
  function token(provider: 'apple' | 'google', overrides: JWTPayload = {}) {
    const apple = provider === 'apple';
    return new SignJWT({
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 300,
      jti: randomUUID(),
      iss: apple ? testAppleIssuer : testGoogleIssuer,
      aud: apple ? testAppleId : testGoogleId,
      sub: provider + '-subject',
      email: apple ? 'user@privaterelay.appleid.com' : 'user@gmail.com',
      email_verified: true,
      ...overrides,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .sign(rsa.privateKey);
  }
  return {
    token,
    tokenResponse,
    fetchProvider,
    signingPublicKey: signing.publicKey,
  };
}
