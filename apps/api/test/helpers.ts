import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { DatabaseService } from '../src/database/database.service';

export async function createApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return app;
}

let counter = 0;
export const uniqueEmail = (prefix = 'owner') => `${prefix}-${Date.now()}-${counter++}@example.com`;
export const uniquePhone = () => `+216${String(Date.now() + counter++).slice(-8)}`;

export const PASSWORD = 'correct-horse-battery';

export async function registerShop(app: INestApplication, name = 'Shop') {
  const email = uniqueEmail();
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/register')
    .send({
      shopName: name,
      country: 'TN',
      currency: 'TND',
      ownerName: 'Test Owner',
      email,
      password: PASSWORD,
    })
    .expect(201);
  return { ...res.body, email, auth: { Authorization: `Bearer ${res.body.accessToken}` } } as {
    shopId: string;
    userId: string;
    accessToken: string;
    refreshToken: string;
    email: string;
    auth: { Authorization: string };
  };
}

export const db = (app: INestApplication) => app.get(DatabaseService);
