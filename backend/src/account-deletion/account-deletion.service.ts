import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { matchesPassword } from '../auth/credentials.js';
import { Sessions } from '../auth/session.service.js';
import { TotpService } from '../auth/totp.service.js';
import { PhotoCleanup } from '../photos/photo-cleanup.service.js';
import { AppleRevocations } from './apple-revocations.service.js';

const recentSignInMinutes = 10;

@Injectable()
export class AccountDeletion {
  constructor(
    @Inject(Sessions) private readonly sessions: Sessions,
    @Inject(PhotoCleanup) private readonly photoCleanup: PhotoCleanup,
    @Inject(AppleRevocations) private readonly revocations: AppleRevocations,
    @Inject(TotpService) private readonly totp: TotpService,
  ) {}

  /**
   * Deletes the account and its data in one transaction. Cascades remove sessions,
   * identities, favorites, vehicles, conversations, photos, photo reports, complaints, blocks
   * and terms; the photo delete trigger queues stored objects; Apple grants are
   * queued for revocation. Charger status reports keep history with reporter_id NULL.
   */
  async delete(
    header: string | undefined,
    credentials: { password?: string; code?: string },
  ) {
    await this.sessions.authenticated(
      header,
      async (client, user, session) => {
        // 400 rather than 401 for wrong proofs so clients do not treat them as an expired session.
        if (user.password_hash !== null) {
          if (credentials.password === undefined)
            throw new BadRequestException(
              'Enter your password to delete your account.',
            );
          if (
            !(await matchesPassword(credentials.password, user.password_hash))
          )
            throw new BadRequestException('Password is incorrect.');
        } else if (
          new Date(session.createdAt).getTime() <
          Date.now() - recentSignInMinutes * 60_000
        ) {
          throw new ForbiddenException(
            'Sign in again, then delete your account within 10 minutes.',
          );
        }
        if (user.totp_enabled) {
          if (credentials.code === undefined)
            throw new BadRequestException(
              'Enter your authenticator code to delete your account.',
            );
          try {
            await this.totp.accept(client, user, credentials.code);
          } catch (error) {
            if (error instanceof UnauthorizedException)
              throw new BadRequestException(
                'Authenticator code is incorrect or already used.',
              );
            throw error;
          }
        }
        await client.query(
          `INSERT INTO apple_token_revocations (client_kind, refresh_token_sealed)
           SELECT 'native', apple_refresh_token_sealed FROM auth_social_identities
           WHERE user_id=$1 AND apple_refresh_token_sealed IS NOT NULL
           UNION ALL
           SELECT 'web', apple_refresh_token_sealed FROM auth_provider_identities
           WHERE user_id=$1 AND apple_refresh_token_sealed IS NOT NULL`,
          [user.id],
        );
        await client.query('DELETE FROM auth_users WHERE id=$1', [user.id]);
      },
      async (client, userId) => {
        // A concurrent deletion of the same account gets 409 instead of waiting
        // on the account lock; the lock lives in this same transaction.
        const { rows } = await client.query<{ locked: boolean }>(
          "SELECT pg_try_advisory_xact_lock(hashtextextended('account-deletion:' || $1::text, 0)) AS locked",
          [userId],
        );
        if (!rows[0].locked)
          throw new ConflictException(
            'Account deletion is already in progress.',
          );
      },
    );
    // Storage and Apple calls run after the commit; failures stay queued for retry.
    this.photoCleanup.kick();
    this.revocations.kick();
  }
}
