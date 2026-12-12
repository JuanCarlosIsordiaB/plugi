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
import { clientAddress } from './client-address.js';

const windowMs = 60_000;
const key = 'plugi.public-read.limit';
/** Requests per minute and client address; 300 when a guarded route does not set it. */
export const PublicReads = (max: number) => SetMetadata(key, max);

/**
 * Limits unauthenticated reads. Counts live in memory, per process and module, because a
 * database write for every read would cost more than most of the reads it protects.
 */
@Injectable()
export class PublicReadLimit implements CanActivate {
  private readonly hits = new Map<string, number>();
  private resetAt = 0;

  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const max = this.reflector.get<number>(key, context.getHandler());
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const now = Date.now();
    if (now >= this.resetAt) {
      this.hits.clear();
      this.resetAt = now + windowMs;
    }
    // Routes with their own maximum have their own bucket.
    const bucket =
      (max ? context.getHandler().name : '') +
      ':' +
      clientAddress(req.ip ?? req.socket.remoteAddress);
    const hits = (this.hits.get(bucket) ?? 0) + 1;
    this.hits.set(bucket, hits);
    if (hits > (max ?? 300)) {
      http
        .getResponse<Response>()
        .set('Retry-After', String(Math.ceil((this.resetAt - now) / 1000)));
      throw new HttpException(
        'Too many requests. Try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }
}
