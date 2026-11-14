import { Injectable } from '@nestjs/common';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3001),
  DATABASE_URL: z.string().url(),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  // 32 random bytes, hex encoded (64 chars). Encrypts device passcodes at the application level.
  DATA_ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'DATA_ENCRYPTION_KEY must be 64 hex characters'),
  // 'console' records messages in memory/logs and NEVER contacts customers. Use 'live' in production.
  NOTIFY_DRIVER: z.enum(['console', 'live']).default('console'),
  // Whether NEW shops start with automatic customer messages on. In production without a real SMS/WhatsApp provider set
  // this to false: shops then send from their own WhatsApp with the "Notify on WhatsApp" buttons.
  NOTIFY_DEFAULT_AUTOMATIC: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  NOTIFICATIONS_WORKER_ENABLED: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_FROM: z.string().optional(),
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  // 'invite' = only people holding a valid single-use invitation code can create a shop (pilot phase).
  REGISTRATION_MODE: z.enum(['open', 'invite']).default('open'),
  // Billing: length of the free trial and of the grace period (full access, banner) after a period ends.
  BILLING_TRIAL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  BILLING_GRACE_DAYS: z.coerce.number().int().min(0).max(90).default(14),
  // Account emails (verification and password-reset codes). 'console' only writes them to the logs (development,
  // tests, or a server whose SMTP is not configured yet: read the codes with `docker compose logs api`).
  MAIL_DRIVER: z.enum(['console', 'smtp']).default('console'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  // true = TLS from the first byte (port 465). false = STARTTLS upgrade (port 587), required unless SMTP_ALLOW_INSECURE.
  SMTP_SECURE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  SMTP_ALLOW_INSECURE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().default('RepairDesk <no-reply@localhost>'),
  // Optional AI assistant (module "ai"): off for every shop while no key is set. Each shop is capped per calendar month.
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default('claude-opus-5-5'),
  AI_MONTHLY_LIMIT: z.coerce.number().int().min(0).max(100000).default(200),
  STORAGE_LOCAL_DIR: z.string().default('./storage-data'),
  // Base URL of the customer-facing web app; receipt QR codes point to <PUBLIC_WEB_URL>/t/<token>.
  PUBLIC_WEB_URL: z.string().url().default('http://localhost:3000'),
  ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(30),
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
});

export type Env = z.infer<typeof envSchema>;

/** Validated configuration. The app refuses to boot on invalid/missing env. */
@Injectable()
export class AppConfig {
  readonly env: Env = envSchema.parse(process.env);
}
