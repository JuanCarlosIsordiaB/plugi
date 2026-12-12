import { randomInt } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { QueryResult, QueryResultRow } from 'pg';
import { DatabaseService } from '../database/database.service.js';
import { clientAddress } from './client-address.js';
import { digest } from './credentials.js';
import { emailField } from './input.js';

/** DatabaseService or a transaction PoolClient. */
export interface Queryable {
  query<R extends QueryResultRow>(
    text: string,
    values: unknown[],
  ): Promise<QueryResult<R>>;
}

interface Rule {
  name: string;
  max: number;
  seconds: number;
  mailboxMax?: number;
}
const key = 'plugi.auth.limit';
export const Limit = (
  name: string,
  max: number,
  seconds: number,
  mailboxMax?: number,
) => SetMetadata(key, { name, max, seconds, mailboxMax });
@Injectable()
export class AuthLimit implements CanActivate {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.get<Rule>(key, context.getHandler()) ?? {
      name: 'session',
      max: 120,
      seconds: 60,
    };
    const req = context.switchToHttp().getRequest<Request>();
    context
      .switchToHttp()
      .getResponse<Response>()
      .set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    await this.check(
      rule,
      'ip:' + clientAddress(req.ip ?? req.socket.remoteAddress),
    );
    if (rule.mailboxMax) {
      const email = emailField(
        (req.body as { email?: unknown } | undefined)?.email,
      );
      await this.check({ ...rule, max: rule.mailboxMax }, 'email:' + email);
    }
    const id = req.get('x-challenge-id');
    if (id && /^[\da-f-]{36}$/i.test(id))
      await this.check(rule, 'challenge:' + id.toLowerCase());
    if (randomInt(128) === 0) {
      await this.db.query(
        'DELETE FROM auth_rate_limits WHERE expires_at<=now()',
      );
      await this.db.query(
        'DELETE FROM auth_challenges WHERE expires_at<=now()',
      );
      await this.db.query('DELETE FROM auth_sessions WHERE expires_at<=now()');
    }
    return true;
  }

  private check(rule: Rule, subject: string) {
    return consumeLimit(this.db, rule.name, subject, rule.max, rule.seconds);
  }
}

/**
 * Caps authenticator guesses per account, whatever address or sign-in challenge they use.
 * Call it in a transaction that commits before the code is checked: a failed check rolls back.
 */
export function consumeTotpAttempt(db: Queryable, userId: string) {
  return consumeLimit(db, 'totp-account', userId, 10, 3600);
}

/**
 * Counts one hit in a fixed window and throws 429 above max. Pass a transaction
 * client to roll the hit back when the surrounding work fails.
 */
export async function consumeLimit(
  db: Queryable,
  name: string,
  subject: string,
  max: number,
  seconds: number,
): Promise<void> {
  const result = await db.query<{ hits: number }>(
    `INSERT INTO auth_rate_limits AS r (bucket,hits,expires_at)
    VALUES ($1,1,now()+$2::int*interval '1 second') ON CONFLICT(bucket) DO UPDATE SET
    hits=CASE WHEN r.expires_at<=now() THEN 1 ELSE LEAST(r.hits+1,$3+1) END,
    expires_at=CASE WHEN r.expires_at<=now() THEN EXCLUDED.expires_at ELSE r.expires_at END RETURNING hits`,
    [digest(name + ':' + subject), seconds, max],
  );
  if (result.rows[0].hits > max)
    throw new HttpException(
      'Too many requests. Try again later.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
}
