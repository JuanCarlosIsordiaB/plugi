import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service.js';
import { AuthMail } from './auth-mail.service.js';
import { Challenges, invalidChallenge } from './challenge.service.js';
import { hashPassword, matchesPassword } from './credentials.js';
import { consumeTotpAttempt } from './limits.js';
import { lockUser, Sessions, type UserRow } from './session.service.js';
import { TotpService } from './totp.service.js';

async function replacePassword(client: PoolClient, id: string, hash: string) {
  await client.query(
    `UPDATE auth_users SET password_hash=$2, updated_at=now(),
    totp_secret=CASE WHEN totp_enabled THEN totp_secret ELSE NULL END, totp_setup_expires_at=NULL WHERE id=$1`,
    [id, hash],
  );
  await client.query('DELETE FROM auth_sessions WHERE user_id=$1', [id]);
  await client.query('DELETE FROM auth_challenges WHERE user_id=$1', [id]);
}
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(Challenges) private readonly challenges: Challenges,
    @Inject(TotpService) private readonly totp: TotpService,
    @Inject(AuthMail) private readonly mail: AuthMail,
  ) {}

  async signup(name: string, email: string, password: string, agent?: string) {
    const existing = await this.db.query(
      'SELECT 1 FROM auth_users WHERE email=$1',
      [email],
    );
    const registered = !!existing.rowCount;

    // Development only: startup refuses this setting in production.
    if (process.env.SKIP_EMAIL_VERIFICATION === 'true') {
      if (registered)
        throw new ConflictException('Email is already registered.');
      const userId = randomUUID();
      return this.db.transaction(async (client) => {
        const result = await client.query(
          `INSERT INTO auth_users(id,name,email,password_hash)
          VALUES($1,$2,$3,$4) ON CONFLICT(email) DO NOTHING`,
          [userId, name, email, await hashPassword(password)],
        );
        if (!result.rowCount)
          throw new ConflictException('Email is already registered.');
        return {
          ...(await this.sessions.issue(client, userId, agent)),
          newAccount: true,
        };
      });
    }

    // A registered address gets the same reply and the same work; only its owner learns
    // about the account, by email. Confirming such a challenge can never create a user.
    const code = randomInt(1_000_000).toString().padStart(6, '0');
    const challengeId = await this.challenges.create(
      this.db,
      'account_confirmation',
      {
        email,
        name,
        passwordHash: await hashPassword(password),
        code,
      },
    );
    try {
      if (registered) await this.mail.send(email, 'account_exists');
      else await this.mail.send(email, 'account_confirmation', code);
    } catch (error) {
      await this.db.query('DELETE FROM auth_challenges WHERE id=$1', [
        challengeId,
      ]);
      throw error;
    }
    return { challengeId };
  }

  /**
   * Served by AuthController. Returning users are identified by provider and
   * subject; registration requires a provider-verified email and never links
   * to an existing account. Two-factor accounts receive a challenge.
   */
  async signInWithProvider(
    provider: 'apple' | 'google',
    subject: string,
    email: string | undefined,
    name: string | undefined,
    agent?: string,
    exchangeAppleGrant?: () => Promise<string>,
  ) {
    let sealedGrant: string | undefined;
    if (exchangeAppleGrant) {
      // Skip consuming the one-use code when registration is known to fail, and
      // never hold a database connection while waiting on Apple.
      const { rows } = await this.db.query<{ linked: boolean; taken: boolean }>(
        `SELECT EXISTS(SELECT 1 FROM auth_social_identities WHERE provider=$1 AND subject=$2) AS linked,
         EXISTS(SELECT 1 FROM auth_users WHERE email=$3) AS taken`,
        [provider, subject, email ?? null],
      );
      if (rows[0].linked || (email && !rows[0].taken))
        sealedGrant = await exchangeAppleGrant();
    }
    return this.db.transaction(async (client) => {
      // Serialize initial registration for this provider subject.
      await client.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
        [provider + ':' + subject],
      );
      const { rows: existing } = await client.query<{ user_id: string }>(
        'SELECT user_id FROM auth_social_identities WHERE provider=$1 AND subject=$2',
        [provider, subject],
      );
      if (existing[0]) {
        if (sealedGrant)
          await client.query(
            'UPDATE auth_social_identities SET apple_refresh_token_sealed=$3 WHERE provider=$1 AND subject=$2',
            [provider, subject, sealedGrant],
          );
        return this.completeSignIn(
          client,
          await lockUser(client, existing[0].user_id),
          agent,
        );
      }

      if (!email)
        throw new UnauthorizedException(
          'A verified email controlled by the sign-in provider is required to create an account.',
        );
      const displayName = (name?.trim() || email.split('@')[0]).slice(0, 120);
      const { rows: created } = await client.query<UserRow>(
        `INSERT INTO auth_users(id,name,email,password_hash) VALUES($1,$2,$3,NULL)
        ON CONFLICT(email) DO NOTHING RETURNING *`,
        [randomUUID(), displayName, email],
      );
      if (!created[0])
        throw new ConflictException(
          'Email is already registered. Use your original sign-in method.',
        );
      await client.query(
        'INSERT INTO auth_social_identities(user_id,provider,subject,apple_refresh_token_sealed) VALUES($1,$2,$3,$4)',
        [created[0].id, provider, subject, sealedGrant ?? null],
      );
      return {
        ...(await this.sessions.issue(client, created[0].id, agent)),
        newAccount: true,
      };
    });
  }

  verifyEmail(id: string | undefined, code: string, agent?: string) {
    return this.db.transaction(async (client) => {
      const { challenge } = await this.challenges.consume(
        client,
        id,
        'account_confirmation',
        code,
      );
      const userId = randomUUID();
      const result = await client.query(
        `INSERT INTO auth_users(id,name,email,password_hash)
        VALUES($1,$2,$3,$4) ON CONFLICT(email) DO NOTHING`,
        [
          userId,
          challenge.pending_name,
          challenge.email,
          challenge.pending_hash,
        ],
      );
      if (!result.rowCount)
        throw new ConflictException('Email is already registered.');
      return {
        ...(await this.sessions.issue(client, userId, agent)),
        newAccount: true,
      };
    });
  }

  async signIn(email: string, password: string, agent?: string) {
    const { rows } = await this.db.query<Pick<UserRow, 'id' | 'password_hash'>>(
      'SELECT id,password_hash FROM auth_users WHERE email=$1',
      [email],
    );
    const initial = rows[0];
    if (!(await matchesPassword(password, initial?.password_hash)) || !initial)
      throw new UnauthorizedException('Invalid email or password.');
    return this.db.transaction(async (client) => {
      const user = await lockUser(client, initial.id);
      if (initial.password_hash !== user.password_hash)
        throw new UnauthorizedException('Invalid email or password.');
      return this.completeSignIn(client, user, agent);
    });
  }

  async completeSignIn(client: PoolClient, user: UserRow, agent?: string) {
    if (!user.totp_enabled) return this.sessions.issue(client, user.id, agent);
    const challengeId = await this.challenges.create(client, '2fa', {
      userId: user.id,
    });
    return { requiresTwoFactor: true, challengeId };
  }

  async secondFactor(id: string | undefined, code: string, agent?: string) {
    await consumeTotpAttempt(this.db, await this.challenges.owner(id, '2fa'));
    return this.db.transaction(async (client) => {
      const { user } = await this.challenges.consume(client, id, '2fa');
      if (!user?.totp_enabled) invalidChallenge();
      await this.totp.accept(client, user, code);
      return this.sessions.issue(client, user.id, agent);
    });
  }

  recoverSecondFactor(id: string | undefined, code: string, agent?: string) {
    return this.db.transaction(async (client) => {
      const { user } = await this.challenges.consume(client, id, '2fa');
      if (!user?.totp_enabled) invalidChallenge();
      await this.totp.recover(client, user, code);
      return this.sessions.issue(client, user.id, agent);
    });
  }

  async forgot(email: string) {
    const token = randomBytes(32).toString('hex');
    const { id, known } = await this.db.transaction(async (client) => {
      const { rows } = await client.query<{ id: string }>(
        'SELECT id FROM auth_users WHERE email=$1 AND password_hash IS NOT NULL FOR UPDATE',
        [email],
      );
      const userId = rows[0]?.id;
      return {
        id: await this.challenges.create(client, 'password_reset', {
          userId,
          code: token,
        }),
        known: !!userId,
      };
    });
    if (known) {
      // The public recovery response must have the same shape and must not wait on the provider for registered accounts.
      void this.mail.send(email, 'password_reset', token).catch(() => {
        this.logger.error('Password recovery email delivery failed.');
      });
    }
    return { id, type: 'password_reset' };
  }

  resetPassword(id: string | undefined, token: string, password: string) {
    return this.db.transaction(async (client) => {
      const { user } = await this.challenges.consume(
        client,
        id,
        'password_reset',
        token,
      );
      if (!user?.password_hash) invalidChallenge();
      await replacePassword(client, user.id, await hashPassword(password));
      return user.id;
    });
  }

  changePassword(header: string | undefined, current: string, next: string) {
    return this.sessions.authenticated(header, async (client, user) => {
      if (!(await matchesPassword(current, user.password_hash)))
        throw new BadRequestException('Current password is incorrect.');
      await replacePassword(client, user.id, await hashPassword(next));
      return { message: 'Password updated. Sign in again.', statusCode: 200 };
    });
  }
}
