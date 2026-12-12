import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

type CodeMail = 'account_confirmation' | 'password_reset';

const mails = {
  account_confirmation: {
    subject: 'Verify your Plugi email',
    text: (code: string) =>
      `Enter this verification code in Plugi: ${code}\nIt expires in 15 minutes.`,
  },
  password_reset: {
    subject: 'Reset your Plugi password',
    text: (code: string) =>
      `Enter this password reset token in Plugi: ${code}\nIt expires in 15 minutes.`,
  },
  account_exists: {
    subject: 'You already have a Plugi account',
    text: () =>
      'Someone tried to create a Plugi account with this email address, which already has one.\n' +
      'If it was you, sign in with your original method or use "Forgot password". Otherwise, ignore this email.',
  },
};

@Injectable()
export class AuthMail {
  private readonly logger = new Logger(AuthMail.name);
  private readonly from = process.env.RESEND_FROM_EMAIL?.trim();
  private readonly key = process.env.RESEND_API_KEY?.trim();
  private readonly dev = process.env.NODE_ENV !== 'production';

  constructor() {
    if (
      !this.key ||
      !this.from ||
      !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(this.from)
    ) {
      throw new Error(
        'Set RESEND_API_KEY and RESEND_FROM_EMAIL to enable authentication mail.',
      );
    }
  }

  async send(to: string, kind: 'account_exists'): Promise<void>;
  async send(to: string, kind: CodeMail, code: string): Promise<void>;
  async send(to: string, kind: keyof typeof mails, code = ''): Promise<void> {
    const { subject, text } = mails[kind];
    try {
      const result = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + this.key,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: 'Plugi <' + this.from + '>',
          to: [to],
          subject,
          text: text(code),
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!result.ok) throw new Error('Mail provider rejected the request.');
    } catch {
      if (this.dev) {
        this.logger.warn(
          `[DEV] Email delivery failed — ${kind} for ${to}: ${code}`,
        );
        return;
      }
      throw new ServiceUnavailableException(
        'Email delivery is temporarily unavailable.',
      );
    }
  }
}
