import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/configure-app';
import { DatabaseService } from '../src/database/database.service';
import { MailService } from '../src/mail/mail.service';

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

export const OWNER_PHONE = '+21698123456';

/** The latest code "emailed" (console driver) to this address. */
export function lastCode(email: string, kind: 'verify_email' | 'reset_password' = 'verify_email') {
  const mail = [...MailService.outbox].reverse().find((m) => m.to === email.toLowerCase() && m.kind === kind);
  if (!mail?.code) throw new Error(`no ${kind} email for ${email}`);
  return mail.code;
}

/** Background sends finish on the next ticks; wait until the email shows up. */
export async function waitForMail(email: string, kind: 'verify_email' | 'reset_password' | 'password_changed' = 'verify_email', after = 0) {
  for (let i = 0; i < 50; i++) {
    const found = MailService.outbox.slice(after).find((m) => m.to === email.toLowerCase() && m.kind === kind);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`no ${kind} email for ${email}`);
}

/** Types the emailed code like the owner would; returns the unlocked tokens. */
export async function verifyOwner(app: INestApplication, email: string, accessToken: string) {
  const mail = await waitForMail(email);
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/verify-email')
    .set({ Authorization: `Bearer ${accessToken}` })
    .send({ code: mail.code })
    .expect(200);
  return res.body as { accessToken: string; refreshToken: string };
}

/** Registers a shop AND confirms the owner's email (most tests are about what comes after). */
export async function registerShop(app: INestApplication, name = 'Shop') {
  const email = uniqueEmail();
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/register')
    .send({
      shopName: name,
      country: 'TN',
      currency: 'TND',
      ownerName: 'Test Owner',
      ownerPhone: OWNER_PHONE,
      email,
      password: PASSWORD,
    })
    .expect(201);
  const tokens = await verifyOwner(app, email, res.body.accessToken);
  return { ...res.body, ...tokens, email, auth: { Authorization: `Bearer ${tokens.accessToken}` } } as {
    shopId: string;
    userId: string;
    accessToken: string;
    refreshToken: string;
    email: string;
    auth: { Authorization: string };
  };
}

export const db = (app: INestApplication) => app.get(DatabaseService);
