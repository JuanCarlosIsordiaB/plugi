import {
  BadRequestException,
  Body,
  Controller,
  Header,
  Headers,
  HttpCode,
  Inject,
  Post,
  UseGuards,
} from '@nestjs/common';
import { bodyFields, otp, stringField } from '../auth/input.js';
import { AuthLimit, Limit } from '../auth/limits.js';
import { AccountDeletion } from './account-deletion.service.js';

function otpCode(value: unknown): string {
  if (typeof value !== 'string') throw new BadRequestException('Invalid code.');
  return otp(value);
}

@Controller('api/v1/account')
@UseGuards(AuthLimit)
export class AccountDeletionController {
  constructor(
    @Inject(AccountDeletion) private readonly deletion: AccountDeletion,
  ) {}

  @Post('delete')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  @Limit('account-delete', 5, 300)
  async remove(
    @Body() input: unknown,
    @Headers('authorization') header?: string,
  ): Promise<void> {
    const { password, code } = bodyFields(input ?? {}, ['password', 'code']);
    await this.deletion.delete(header, {
      password:
        password === undefined ? undefined : stringField(password, 'password'),
      code: code === undefined ? undefined : otpCode(code),
    });
  }
}
