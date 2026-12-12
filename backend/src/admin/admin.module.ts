import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PhotosModule } from '../photos/photos.module.js';
import { AdminController } from './admin.controller.js';
import { Admin } from './admin.service.js';

@Module({
  imports: [AuthModule, PhotosModule],
  controllers: [AdminController],
  providers: [Admin],
})
export class AdminModule {}
