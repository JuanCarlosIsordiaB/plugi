import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service.js';
import { AuthService } from './auth.service.js';
import {
  invalidProvider,
  type ProviderCredential,
} from './provider-credentials.service.js';
import { lockUser, type UserRow } from './session.service.js';

function emailCollision(): never {
  throw new ConflictException(
    'Email is already registered. Use your original sign-in method.',
  );
}

function registrationEmail(identity: ProviderCredential): string {
  if (!identity.email)
    throw new UnauthorizedException(
      'A verified email controlled by the sign-in provider is required to create an account.',
    );
  return identity.email;
}

@Injectable()
export class ProviderSignIn {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  async signIn(identity: ProviderCredential, agent?: string) {
    let sealed: string | undefined;
    if (identity.exchangeAppleCode) {
      // Avoid consuming a one-use Apple code on a known conflict, without holding
      // a database connection while waiting for Apple's token and key endpoints.
      const { rows } = await this.db.query<{
        used: boolean;
        linked: boolean;
        taken: boolean;
      }>(
        `SELECT EXISTS(SELECT 1 FROM auth_provider_token_uses WHERE token_hash=$1) AS used,
         EXISTS(SELECT 1 FROM auth_provider_identities WHERE provider=$2 AND subject=$3) AS linked,
         EXISTS(SELECT 1 FROM auth_users WHERE email=$4) AS taken`,
        [
          identity.tokenHash,
          identity.provider,
          identity.subject,
          identity.email,
        ],
      );
      if (rows[0].used) invalidProvider();
      if (!rows[0].linked) {
        registrationEmail(identity);
        if (rows[0].taken) emailCollision();
      }
      sealed = await identity.exchangeAppleCode();
    }
    return this.db.transaction(async (client) => {
      // Serialize initial registration and grant rotation for this provider subject.
      await client.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [identity.provider + ':' + identity.subject],
      );
      const used = await client.query(
        `INSERT INTO auth_provider_token_uses(token_hash, expires_at)
         SELECT $1, to_timestamp($2) WHERE to_timestamp($2)>clock_timestamp()
         ON CONFLICT DO NOTHING`,
        [identity.tokenHash, identity.expiresAt],
      );
      if (!used.rowCount) invalidProvider();
      const { user, created } = await this.account(client, identity);
      if (sealed) {
        await client.query(
          'UPDATE auth_provider_identities SET apple_refresh_token_sealed=$2 WHERE user_id=$1',
          [user.id, sealed],
        );
      }
      await client.query(
        'DELETE FROM auth_provider_token_uses WHERE expires_at<=now()',
      );
      const result = await this.auth.completeSignIn(client, user, agent);
      return created && 'accessToken' in result
        ? { ...result, newAccount: true }
        : result;
    });
  }

  private async account(client: PoolClient, identity: ProviderCredential) {
    const { rows } = await client.query<{ user_id: string }>(
      'SELECT user_id FROM auth_provider_identities WHERE provider=$1 AND subject=$2',
      [identity.provider, identity.subject],
    );
    if (rows[0])
      return { user: await lockUser(client, rows[0].user_id), created: false };
    const email = registrationEmail(identity);
    const user = await client.query<UserRow>(
      `INSERT INTO auth_users(id, name, email) VALUES($1,$2,$3)
       ON CONFLICT(email) DO NOTHING RETURNING *`,
      [randomUUID(), identity.name || 'buscaPila user', email],
    );
    if (!user.rows[0]) emailCollision();
    await client.query(
      'INSERT INTO auth_provider_identities(provider, subject, user_id) VALUES ($1,$2,$3)',
      [identity.provider, identity.subject, user.rows[0].id],
    );
    return { user: user.rows[0], created: true };
  }
}
