import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { PhotoCleanup } from './photo-cleanup.service.js';
import { readPhotoConfig } from './photo-config.js';
import {
  GoogleVisionFilter,
  PhotoFilter,
  StubPhotoFilter,
} from './photo-filter.js';
import { PhotoModeration } from './photo-moderation.service.js';
import { PhotoStorage } from './photo-storage.js';
import { PhotosController } from './photos.controller.js';
import { Photos } from './photos.service.js';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [PhotosController],
  providers: [
    {
      // Validated at startup: production fails fast on missing settings.
      provide: PhotoStorage,
      useFactory: () => new PhotoStorage(readPhotoConfig(process.env).storage),
    },
    {
      provide: PhotoFilter,
      useFactory: (): PhotoFilter => {
        const { filter } = readPhotoConfig(process.env);
        return filter.kind === 'google'
          ? new GoogleVisionFilter(filter.apiKey)
          : new StubPhotoFilter();
      },
    },
    Photos,
    PhotoModeration,
    PhotoCleanup,
  ],
  exports: [Photos, PhotoCleanup, PhotoModeration],
})
export class PhotosModule {}
