import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, createPublicKey, createVerify } from 'node:crypto';
import { verifiedEmail } from './provider-credentials.service.js';

/** `email` is set only when the provider vouches for it; new accounts require it. */
export type SocialClaims = { subject: string; email?: string; name?: string };

/** Accepted Google ID token audiences: the iOS client ID and the web (BFF) client ID. */
export function googleAudiences(): string[] {
  return [process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_WEB_CLIENT_ID]
    .map((id) => id?.trim() ?? '')
    .filter(Boolean);
}

@Injectable()
export class ProviderAuth {
  async verifyApple(identityToken: string, nonce: string): Promise<SocialClaims> {
    const bundleId = process.env.APPLE_BUNDLE_ID?.trim();
    if (!bundleId) throw new UnauthorizedException('Apple sign-in is not configured.');

    const parts = identityToken.split('.');
    if (parts.length !== 3) throw new UnauthorizedException('Invalid identity token.');
    const [headerB64, payloadB64, sigB64] = parts;

    let header: { alg: string; kid: string };
    let payload: {
      iss: string;
      aud: string;
      exp: number;
      sub: string;
      email?: string;
      email_verified?: boolean | string;
      nonce?: string;
    };
    try {
      header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as typeof header;
      payload = JSON.parse(
        Buffer.from(payloadB64, 'base64url').toString('utf8'),
      ) as typeof payload;
    } catch {
      throw new UnauthorizedException('Invalid identity token.');
    }

    if (header.alg !== 'RS256') throw new UnauthorizedException('Unsupported token algorithm.');

    let jwks: { keys: Array<Record<string, string>> };
    try {
      const res = await fetch('https://appleid.apple.com/auth/keys', {
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) throw new Error();
      jwks = (await res.json()) as typeof jwks;
    } catch {
      throw new UnauthorizedException('Could not verify Apple identity token.');
    }

    const jwk = jwks.keys.find((k) => k['kid'] === header.kid);
    if (!jwk) throw new UnauthorizedException('Unknown Apple signing key.');

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const publicKey = createPublicKey({ key: jwk as any, format: 'jwk' });
    const verified = createVerify('SHA256')
      .update(headerB64 + '.' + payloadB64)
      .verify(publicKey, sigB64, 'base64url');
    if (!verified) throw new UnauthorizedException('Invalid identity token signature.');

    if (payload.iss !== 'https://appleid.apple.com')
      throw new UnauthorizedException('Invalid token issuer.');
    if (payload.aud !== bundleId)
      throw new UnauthorizedException('Invalid token audience.');
    if (payload.exp < Date.now() / 1000)
      throw new UnauthorizedException('Identity token has expired.');

    const expectedNonce = createHash('sha256').update(nonce).digest('hex');
    if (payload.nonce !== expectedNonce)
      throw new UnauthorizedException('Invalid token nonce.');

    if (typeof payload.sub !== 'string' || !payload.sub)
      throw new UnauthorizedException('Invalid identity token.');
    return { subject: payload.sub, email: verifiedEmail('apple', payload) };
  }

  async verifyGoogle(identityToken: string): Promise<SocialClaims> {
    const audiences = googleAudiences();
    if (!audiences.length) throw new UnauthorizedException('Google sign-in is not configured.');

    let claims: {
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
      hd?: string;
      name?: string;
      aud?: string;
      exp?: string;
    };
    try {
      const res = await fetch(
        'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(identityToken),
        { signal: AbortSignal.timeout(6000) },
      );
      if (!res.ok) throw new Error();
      claims = (await res.json()) as typeof claims;
    } catch {
      throw new UnauthorizedException('Invalid Google identity token.');
    }

    if (!claims.sub) throw new UnauthorizedException('Invalid Google identity token.');
    if (!claims.aud || !audiences.includes(claims.aud))
      throw new UnauthorizedException('Invalid token audience.');
    if (Number(claims.exp) < Date.now() / 1000)
      throw new UnauthorizedException('Identity token has expired.');

    // tokeninfo encodes email_verified as the string "true".
    const email = verifiedEmail('google', {
      email: claims.email,
      email_verified: claims.email_verified === true || claims.email_verified === 'true',
      hd: claims.hd,
    });
    return { subject: claims.sub, email, name: claims.name };
  }
}
