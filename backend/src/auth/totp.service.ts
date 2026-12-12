import {
  BadRequestException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Secret, TOTP } from 'otpauth';
import QRCode from 'qrcode';
import type { PoolClient } from 'pg';
import {
  AuthSecrets,
  newRecoveryCode,
  recoveryCodeHash,
} from './credentials.js';
import { consumeTotpAttempt } from './limits.js';
import { reauthenticate } from './reauthenticate.js';
import { Sessions, type UserRow } from './session.service.js';

@Injectable()
export class TotpService {
  constructor(
    @Inject(AuthSecrets) private readonly secrets: AuthSecrets,
    @Inject(Sessions) private readonly sessions: Sessions,
  ) {}

  private totp(user: UserRow, secret: string) {
    return new TOTP({
      issuer: 'Plugi',
      label: user.email,
      secret,
      digits: 6,
      period: 30,
      algorithm: 'SHA1',
    });
  }

  async accept(client: PoolClient, user: UserRow, code: string) {
    if (!user.totp_secret)
      throw new UnauthorizedException('Invalid authenticator code.');
    const timestamp = Date.now();
    const totp = this.totp(user, this.secrets.open(user.totp_secret));
    const delta = totp.validate({ token: code, window: 1, timestamp });
    const step = Math.floor(timestamp / 30000) + (delta ?? 0);
    if (delta === null || step <= Number(user.totp_last_step ?? -1))
      throw new UnauthorizedException(
        'Invalid or already used authenticator code.',
      );
    await client.query('UPDATE auth_users SET totp_last_step=$2 WHERE id=$1', [
      user.id,
      step,
    ]);
  }

  /** Commits one attempt against the account limit before a session's code is checked. */
  chargeAttempt(header?: string) {
    return this.sessions.authenticated(header, (client, user) =>
      consumeTotpAttempt(client, user.id),
    );
  }

  setup(header: string | undefined, password?: string) {
    return this.sessions.authenticated(
      header,
      async (client, user, session) => {
        if (user.totp_enabled)
          throw new BadRequestException(
            'Two-factor authentication is already enabled.',
          );
        await reauthenticate(
          user,
          session,
          password,
          'set up two-factor authentication',
        );
        const secret = new Secret({ size: 20 }).base32;
        const qrCode = await QRCode.toDataURL(
          this.totp(user, secret).toString(),
        );
        await client.query(
          `UPDATE auth_users SET totp_secret=$2,totp_last_step=NULL,
        totp_setup_expires_at=now()+interval '15 minutes' WHERE id=$1`,
          [user.id, this.secrets.seal(secret)],
        );
        return { secret, qrCode };
      },
    );
  }

  /** Enabling returns the only copy of a new recovery code; disabling discards it. */
  async change(header: string | undefined, code: string, enable: boolean) {
    await this.chargeAttempt(header);
    return this.sessions.authenticated(header, async (client, user) => {
      if (user.totp_enabled === enable)
        throw new BadRequestException(
          'Two-factor authentication is already in the requested state.',
        );
      if (
        enable &&
        (!user.totp_setup_expires_at ||
          user.totp_setup_expires_at.getTime() <= Date.now())
      )
        throw new BadRequestException('Authenticator setup expired.');
      await this.accept(client, user, code);
      const recoveryCode = enable ? newRecoveryCode() : undefined;
      await client.query(
        `UPDATE auth_users SET totp_enabled=$2, totp_setup_expires_at=NULL, recovery_code_hash=$3,
        totp_secret=CASE WHEN $2 THEN totp_secret ELSE NULL END, updated_at=now() WHERE id=$1`,
        [user.id, enable, recoveryCode ? recoveryCodeHash(recoveryCode) : null],
      );
      await client.query(
        "DELETE FROM auth_challenges WHERE user_id=$1 AND kind='2fa'",
        [user.id],
      );
      return {
        msg: enable
          ? 'Two-factor authentication enabled.'
          : 'Two-factor authentication disabled.',
        recoveryCode,
      };
    });
  }

  /** Spends the recovery code and turns two-factor authentication off, so a lost device can be replaced. */
  async recover(client: PoolClient, user: UserRow, code: string) {
    const { rowCount } = await client.query(
      `UPDATE auth_users SET totp_enabled=false, totp_secret=NULL, totp_last_step=NULL,
        recovery_code_hash=NULL, updated_at=now() WHERE id=$1 AND recovery_code_hash=$2`,
      [user.id, recoveryCodeHash(code)],
    );
    if (!rowCount) throw new UnauthorizedException('Invalid recovery code.');
    await client.query(
      "DELETE FROM auth_challenges WHERE user_id=$1 AND kind='2fa'",
      [user.id],
    );
  }
}
