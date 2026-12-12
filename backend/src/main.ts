import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import {
  assertProductionEnv,
  loadBackendEnv,
  readLocalWebCors,
  readTrustProxy,
} from './environment.js';

async function bootstrap() {
  loadBackendEnv();
  assertProductionEnv(process.env);
  if (process.env.NODE_ENV !== 'production')
    Logger.warn(
      'Development mode: undelivered email codes are logged. Set NODE_ENV=production when deploying.',
      'Bootstrap',
    );
  const trustProxy = readTrustProxy(process.env);
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    abortOnError: false,
    cors: readLocalWebCors(process.env),
  });
  // Only trusted ingress hops may set the client IP used by per-IP auth limits.
  if (trustProxy !== undefined) app.set('trust proxy', trustProxy);
  app.enableShutdownHooks();

  try {
    await app.listen(process.env.PORT ?? 3000);
  } catch (error) {
    await app.close().catch(() => {
      Logger.error(
        'Could not complete application shutdown after startup failed.',
      );
    });
    throw error;
  }
}
await bootstrap();
