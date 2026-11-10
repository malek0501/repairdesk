import { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppConfig } from './config/app-config';

/** Shared by main.ts and the e2e tests so tests exercise the real HTTP setup. */
export function configureApp(app: INestApplication) {
  const { CORS_ORIGINS } = app.get(AppConfig).env;
  // Behind Caddy / the web container, the real client IP arrives in X-Forwarded-For from a private address.
  // Trusting only private ranges keeps the per-IP rate limits meaningful and stops public spoofing.
  (app as NestExpressApplication).set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.use(helmet());
  app.enableCors({ origin: CORS_ORIGINS, credentials: true }); // allowlist only; empty = no cross-origin
  app.setGlobalPrefix('api/v1', { exclude: [] });
  app.enableShutdownHooks();
}
