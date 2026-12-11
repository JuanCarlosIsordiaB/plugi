import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { AuthController } from './auth.controller.js';
import { AuthMail } from './auth-mail.service.js';
import { AuthService } from './auth.service.js';
import { Accounts } from './account.service.js';
import { AccountController } from './account.controller.js';
import { AuthSecrets } from './credentials.js';
import { AuthLimit } from './limits.js';
import { ProviderAuth } from './provider-auth.service.js';
import { Sessions } from './session.service.js';
import { Challenges } from './challenge.service.js';
import { TotpService } from './totp.service.js';

import { ProviderCredentials } from './provider-credentials.service.js';
import { ProviderSignIn } from './provider-sign-in.service.js';
import { ProviderController } from './provider.controller.js';

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController, AccountController, ProviderController],
  providers: [
    ProviderCredentials,
    ProviderSignIn,
    AuthMail,
    AuthService,
    AuthSecrets,
    AuthLimit,
    ProviderAuth,
    Sessions,
    Challenges,
    Accounts,
    TotpService,
  ],
  exports: [Sessions, AuthSecrets, ProviderCredentials, TotpService],
})
export class AuthModule {}
