import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { matchesPassword } from './credentials.js';
import type { SessionInfo, UserRow } from './session.service.js';

const recentSignInMinutes = 10;

/**
 * Confirms the person behind a session before a sensitive action: password accounts
 * send their password, provider-only accounts must have signed in recently. Wrong
 * proofs are 400 rather than 401 so clients do not treat them as an expired session.
 */
export async function reauthenticate(
  user: UserRow,
  session: SessionInfo,
  password: string | undefined,
  action: 'delete your account' | 'set up two-factor authentication',
): Promise<void> {
  if (user.password_hash === null) {
    if (
      new Date(session.createdAt).getTime() <
      Date.now() - recentSignInMinutes * 60_000
    )
      throw new ForbiddenException(
        `Sign in again, then ${action} within ${recentSignInMinutes} minutes.`,
      );
    return;
  }
  if (password === undefined)
    throw new BadRequestException(`Enter your password to ${action}.`);
  if (!(await matchesPassword(password, user.password_hash)))
    throw new BadRequestException('Password is incorrect.');
}
