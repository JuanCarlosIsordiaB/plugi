import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { PhotosModule } from '../photos/photos.module.js';
import { AccountDeletionController } from './account-deletion.controller.js';
import { AccountDeletion } from './account-deletion.service.js';
import { AppleRevocations } from './apple-revocations.service.js';

@Module({
  imports: [AuthModule, DatabaseModule, PhotosModule],
  controllers: [AccountDeletionController],
  providers: [AccountDeletion, AppleRevocations],
})
export class AccountDeletionModule {}
