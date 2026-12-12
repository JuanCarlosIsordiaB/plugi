import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  ProviderCredentials,
  type AppleClientKind,
} from '../auth/provider-credentials.service.js';
import { DatabaseService } from '../database/database.service.js';

const intervalMs = 60_000;

/** Retries Sign in with Apple grant revocations queued by account deletion. */
@Injectable()
export class AppleRevocations
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(AppleRevocations.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(ProviderCredentials)
    private readonly credentials: ProviderCredentials,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => this.kick(), intervalMs);
    this.timer.unref();
  }

  async onApplicationShutdown() {
    clearInterval(this.timer);
    await this.running;
  }

  kick(): void {
    this.running ??= this.runOnce()
      .then(() => undefined)
      .catch(() => {
        this.logger.error('Apple grant revocation pass failed.');
      })
      .finally(() => {
        this.running = undefined;
      });
  }

  /** One pass; returns how many grants Apple confirmed revoked. */
  async runOnce(): Promise<number> {
    const { rows } = await this.db.query<{
      id: string;
      client_kind: AppleClientKind;
      refresh_token_sealed: string;
    }>(
      `UPDATE apple_token_revocations SET attempts = attempts + 1,
         next_attempt_at = clock_timestamp() + least(power(2, attempts), 1440) * interval '1 minute'
       WHERE id IN (
         SELECT id FROM apple_token_revocations WHERE next_attempt_at <= clock_timestamp()
         ORDER BY next_attempt_at, id LIMIT 50 FOR UPDATE SKIP LOCKED)
       RETURNING id, client_kind, refresh_token_sealed`,
    );
    let revoked = 0;
    for (const row of rows) {
      try {
        await this.credentials.revokeAppleGrant(
          row.refresh_token_sealed,
          row.client_kind,
        );
      } catch {
        continue; // Apple unavailable or keys not configured; retried after backoff.
      }
      await this.db.query('DELETE FROM apple_token_revocations WHERE id=$1', [
        row.id,
      ]);
      revoked++;
    }
    if (revoked < rows.length)
      this.logger.warn(
        `Apple grant revocation will retry ${rows.length - revoked} grants.`,
      );
    return revoked;
  }
}
