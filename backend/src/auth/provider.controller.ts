import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Post,
  UseGuards,
} from '@nestjs/common';
import { bodyFields, stringField } from './input.js';
import { AuthLimit, Limit } from './limits.js';
import { ProviderCredentials } from './provider-credentials.service.js';
import { ProviderSignIn } from './provider-sign-in.service.js';

@Controller('api/v1/auth/providers')
@UseGuards(AuthLimit)
export class ProviderController {
  constructor(
    @Inject(ProviderCredentials)
    private readonly credentials: ProviderCredentials,
    @Inject(ProviderSignIn) private readonly accounts: ProviderSignIn,
  ) {}

  @Get()
  availability() {
    return this.credentials.availability();
  }

  @Post('google')
  @HttpCode(200)
  @Limit('provider-google', 10, 60)
  async google(@Body() input: unknown, @Headers('user-agent') agent?: string) {
    const data = bodyFields(input, ['identityToken']);
    const identity = await this.credentials.google(
      stringField(data.identityToken, 'identityToken', 16384),
    );
    return this.accounts.signIn(identity, agent);
  }

  @Post('apple')
  @HttpCode(200)
  @Limit('provider-apple', 10, 60)
  async apple(@Body() input: unknown, @Headers('user-agent') agent?: string) {
    const data = bodyFields(input, [
      'identityToken',
      'authorizationCode',
      'nonce',
      'name',
    ]);
    const nonce = stringField(data.nonce, 'nonce', 128);
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(nonce))
      throw new BadRequestException('Invalid nonce.');
    const identity = await this.credentials.apple(
      stringField(data.identityToken, 'identityToken', 16384),
      stringField(data.authorizationCode, 'authorizationCode', 2048),
      nonce,
      data.name === undefined
        ? undefined
        : stringField(data.name, 'name').trim(),
    );
    return this.accounts.signIn(identity, agent);
  }
}
