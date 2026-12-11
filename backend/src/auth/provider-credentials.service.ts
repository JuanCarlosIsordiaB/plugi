import { createHash, createPrivateKey, type KeyObject } from 'node:crypto';
import {
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  createRemoteJWKSet,
  errors,
  jwtVerify,
  SignJWT,
  type JWTPayload,
} from 'jose';
import { AuthSecrets, digest } from './credentials.js';
import { emailField } from './input.js';

const appleIssuer = 'https://appleid.apple.com';
const googleIssuers = ['https://accounts.google.com', 'accounts.google.com'];
export type Provider = 'google' | 'apple';

export interface ProviderCredential {
  provider: Provider;
  subject: string;
  email?: string;
  name?: string;
  tokenHash: string;
  expiresAt: number;
  exchangeAppleCode?: () => Promise<string>;
}

export function invalidProvider(): never {
  throw new UnauthorizedException(
    'Invalid or expired sign-in credential. Start sign-in again.',
  );
}
function unavailable(): never {
  throw new ServiceUnavailableException('The sign-in provider is unavailable.');
}

interface AppleConfig {
  clientId: string;
  teamId: string;
  keyId: string;
  signingKey: KeyObject;
}

/** Apple client kinds: the native app (APPLE_BUNDLE_ID) or the web Services ID (APPLE_CLIENT_ID). */
export type AppleClientKind = 'native' | 'web';

function readAppleConfig(clientId: string | undefined): AppleConfig | undefined {
  const {
    APPLE_TEAM_ID: teamId,
    APPLE_KEY_ID: keyId,
    APPLE_PRIVATE_KEY: pem,
  } = process.env;
  if (
    !clientId ||
    !/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(clientId) ||
    !teamId ||
    !/^[A-Z0-9]{10}$/.test(teamId) ||
    !keyId ||
    !/^[A-Z0-9]{10}$/.test(keyId) ||
    !pem
  )
    return;
  try {
    const signingKey = createPrivateKey(pem.replaceAll('\\n', '\n'));
    if (
      signingKey.asymmetricKeyType === 'ec' &&
      signingKey.asymmetricKeyDetails?.namedCurve === 'prime256v1'
    )
      return { clientId, teamId, keyId, signingKey };
  } catch {
    // An incomplete provider configuration leaves password sign-in available.
  }
}

// Shared with ProviderAuth: an email is returned only when the provider vouches for it.
export function verifiedEmail(
  provider: Provider,
  claims: JWTPayload,
): string | undefined {
  if (
    typeof claims.email !== 'string' ||
    !(
      claims.email_verified === true ||
      (provider === 'apple' && claims.email_verified === 'true')
    )
  )
    return;
  let email: string;
  try {
    email = emailField(claims.email);
  } catch {
    return;
  }
  if (
    provider === 'google' &&
    !email.endsWith('@gmail.com') &&
    !(typeof claims.hd === 'string' && claims.hd.trim())
  )
    return;
  return email;
}

function credential(
  provider: Provider,
  token: string,
  claims: JWTPayload,
): ProviderCredential {
  if (
    typeof claims.sub !== 'string' ||
    !claims.sub.trim() ||
    claims.sub.length > 255 ||
    claims.sub.includes('\0') ||
    !claims.exp ||
    !Number.isSafeInteger(claims.exp)
  )
    invalidProvider();
  return {
    provider,
    subject: claims.sub,
    email: verifiedEmail(provider, claims),
    // The signed input is stable across equivalent encodings of the signature.
    tokenHash: digest(token.slice(0, token.lastIndexOf('.'))),
    expiresAt: claims.exp,
  };
}

const googleClientIdPattern = /^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/;

// Native server client ID and the web (BFF) client ID; malformed or empty values are ignored.
function readGoogleAudiences(): string[] {
  return [process.env.GOOGLE_SERVER_CLIENT_ID, process.env.GOOGLE_WEB_CLIENT_ID]
    .map((id) => id?.trim() ?? '')
    .filter((id) => googleClientIdPattern.test(id));
}

@Injectable()
export class ProviderCredentials {
  private readonly googleAudiences = readGoogleAudiences();
  private readonly appleConfig = readAppleConfig(process.env.APPLE_CLIENT_ID);
  // Grants from the served native route (AuthController) are issued to the bundle ID.
  private readonly nativeAppleConfig = readAppleConfig(
    process.env.APPLE_BUNDLE_ID?.trim(),
  );
  private readonly googleKeys = createRemoteJWKSet(
    new URL('https://www.googleapis.com/oauth2/v3/certs'),
  );
  private readonly appleKeys = createRemoteJWKSet(
    new URL(appleIssuer + '/auth/keys'),
  );

  constructor(@Inject(AuthSecrets) private readonly secrets: AuthSecrets) {}

  availability() {
    return {
      google: this.googleAudiences.length > 0,
      apple: !!this.appleConfig,
    };
  }

  private async verify(
    token: string,
    provider: Provider,
    audience: string | string[],
  ) {
    const audiences = typeof audience === 'string' ? [audience] : audience;
    let payload: JWTPayload;
    try {
      const apple = provider === 'apple';
      ({ payload } = await jwtVerify(
        token,
        apple ? this.appleKeys : this.googleKeys,
        {
          issuer: apple ? appleIssuer : googleIssuers,
          audience: audiences,
          algorithms: ['RS256'],
          requiredClaims: ['sub', 'exp', 'iat'],
        },
      ));
    } catch (error) {
      if (
        error instanceof errors.JWTClaimValidationFailed ||
        error instanceof errors.JWTExpired ||
        error instanceof errors.JWSInvalid ||
        error instanceof errors.JWTInvalid ||
        error instanceof errors.JOSENotSupported ||
        error instanceof errors.JOSEAlgNotAllowed ||
        error instanceof errors.JWKSNoMatchingKey ||
        error instanceof errors.JWSSignatureVerificationFailed
      )
        invalidProvider();
      unavailable();
    }
    if (
      typeof payload.aud !== 'string' ||
      !audiences.includes(payload.aud) ||
      typeof payload.iat !== 'number' ||
      payload.iat > Date.now() / 1000 + 60
    )
      invalidProvider();
    return payload;
  }

  async google(token: string): Promise<ProviderCredential> {
    if (!this.googleAudiences.length) unavailable();
    const claims = await this.verify(token, 'google', this.googleAudiences);
    const identity = credential('google', token, claims);
    if (typeof claims.name === 'string' && !claims.name.includes('\0'))
      identity.name = claims.name.trim().slice(0, 128);
    return identity;
  }

  async apple(
    token: string,
    code: string,
    nonce: string,
    name?: string,
  ): Promise<ProviderCredential> {
    const config = this.appleConfig;
    if (!config) unavailable();
    const claims = await this.verify(token, 'apple', config.clientId);
    if (claims.nonce !== digest(nonce)) invalidProvider();
    if (claims.c_hash !== undefined) {
      const codeHash = createHash('sha256')
        .update(code)
        .digest()
        .subarray(0, 16)
        .toString('base64url');
      if (claims.c_hash !== codeHash) invalidProvider();
    }
    const identity = credential('apple', token, claims);
    identity.name = name;
    identity.exchangeAppleCode = () =>
      this.exchangeCode(config, code, identity.subject, claims.nonce);
    return identity;
  }

  /** Whether the served native route can exchange and later revoke Apple grants. */
  nativeAppleGrantsEnabled(): boolean {
    return !!this.nativeAppleConfig;
  }

  /**
   * Exchanges a native Sign in with Apple authorization code and returns the sealed
   * refresh token. `expectedNonce` is the hashed nonce already verified in the identity token.
   */
  exchangeNativeAppleCode(
    code: string,
    subject: string,
    expectedNonce: string,
  ): Promise<string> {
    const config = this.nativeAppleConfig;
    if (!config) unavailable();
    return this.exchangeCode(config, code, subject, expectedNonce);
  }

  private async exchangeCode(
    config: AppleConfig,
    code: string,
    subject: string,
    expectedNonce: unknown,
  ): Promise<string> {
    const response = await this.appleRequest(config, 'token', {
      grant_type: 'authorization_code',
      code,
    });
    const tokens: unknown = await response.json().catch(unavailable);
    if (
      !tokens ||
      typeof tokens !== 'object' ||
      !('id_token' in tokens) ||
      typeof tokens.id_token !== 'string' ||
      !('refresh_token' in tokens) ||
      typeof tokens.refresh_token !== 'string' ||
      !tokens.refresh_token
    )
      unavailable();
    const exchanged = await this.verify(
      tokens.id_token,
      'apple',
      config.clientId,
    );
    if (
      exchanged.sub !== subject ||
      (exchanged.nonce !== undefined && exchanged.nonce !== expectedNonce)
    )
      invalidProvider();
    return this.secrets.seal(tokens.refresh_token);
  }

  // Called with the server-held grant by an account lifecycle operation.
  async revokeAppleGrant(
    sealedRefreshToken: string,
    client: AppleClientKind = 'web',
  ): Promise<void> {
    const config =
      client === 'native' ? this.nativeAppleConfig : this.appleConfig;
    if (!config) unavailable();
    await this.appleRequest(config, 'revoke', {
      token_type_hint: 'refresh_token',
      token: this.secrets.open(sealedRefreshToken),
    });
  }

  private async appleRequest(
    config: AppleConfig,
    endpoint: 'token' | 'revoke',
    fields: Record<string, string>,
  ) {
    const clientSecret = await new SignJWT({})
      .setProtectedHeader({ alg: 'ES256', kid: config.keyId })
      .setIssuer(config.teamId)
      .setSubject(config.clientId)
      .setAudience(appleIssuer)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(config.signingKey);
    const response = await fetch(appleIssuer + '/auth/' + endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
      body: new URLSearchParams({
        ...fields,
        client_id: config.clientId,
        client_secret: clientSecret,
      }),
    }).catch(unavailable);
    if (!response.ok) {
      if (endpoint === 'token' && response.status === 400) {
        const error: unknown = await response.json().catch(unavailable);
        if (
          error &&
          typeof error === 'object' &&
          'error' in error &&
          error.error === 'invalid_grant'
        )
          invalidProvider();
      }
      unavailable();
    }
    return response;
  }
}
