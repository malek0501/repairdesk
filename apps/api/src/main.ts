import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { AppConfig } from './config/app-config';
import { configureApp } from './configure-app';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  const { PORT } = app.get(AppConfig).env;
  await app.listen(PORT);
  console.log(`API listening on :${PORT}/api/v1`);
}
bootstrap();
