import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { reauthenticate } from '../auth/reauthenticate.js';
import { Sessions } from '../auth/session.service.js';
import { TotpService } from '../auth/totp.service.js';
import { PhotoCleanup } from '../photos/photo-cleanup.service.js';
import { AppleRevocations } from './apple-revocations.service.js';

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
    if (credentials.code !== undefined) await this.totp.chargeAttempt(header);
    await this.sessions.authenticated(
      header,
      async (client, user, session) => {
        await reauthenticate(
          user,
          session,
          credentials.password,
          'delete your account',
        );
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
