import { Global, Injectable, Logger, Module, OnModuleInit } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { AppConfig } from '../config/app-config';
import { renderMail, type MailKind, type MailLocale } from './mail-templates';

export interface SentMail {
  to: string;
  kind: MailKind;
  subject: string;
  text: string;
  code?: string;
}

/**
 * Sends account emails (verification codes, password reset). Two drivers:
 * - smtp: any provider (Brevo, Amazon SES, the hosting company's relay...), configured with SMTP_* variables.
 * - console: never sends anything; records the email in memory (tests) and writes it to the logs, so a developer, or an
 *   operator whose SMTP is not configured yet, can still read the code.
 */
@Injectable()
export class MailService implements OnModuleInit {
  /** Test hook: every email "sent" with the console driver, newest last. */
  static readonly outbox: SentMail[] = [];
  private readonly log = new Logger('Mail');
  private transport?: Transporter;

  constructor(private readonly config: AppConfig) {}

  onModuleInit() {
    const e = this.config.env;
    if (e.MAIL_DRIVER === 'smtp') {
      if (!e.SMTP_HOST) throw new Error('MAIL_DRIVER=smtp needs SMTP_HOST');
      this.transport = createTransport({
        host: e.SMTP_HOST,
        port: e.SMTP_PORT,
        secure: e.SMTP_SECURE,
        // Without TLS the password and the codes would travel in clear text: refuse unless explicitly allowed (local Mailpit).
        requireTLS: !e.SMTP_SECURE && !e.SMTP_ALLOW_INSECURE,
        ignoreTLS: e.SMTP_ALLOW_INSECURE && !e.SMTP_SECURE,
        auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASS ?? '' } : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
        disableFileAccess: true,
        disableUrlAccess: true,
      });
    } else if (e.NODE_ENV === 'production') {
      this.log.warn('MAIL_DRIVER=console: account emails are NOT sent, codes are only written to these logs. Configure SMTP (README "Emails").');
    }
  }

  async send(to: string, kind: MailKind, locale: MailLocale, vars: { name: string; code?: string; details?: string }): Promise<void> {
    const mail = renderMail(kind, locale, vars);
    if (!this.transport) {
      MailService.outbox.push({ to, kind, subject: mail.subject, text: mail.text, code: vars.code });
      if (MailService.outbox.length > 500) MailService.outbox.shift();
      if (this.config.env.NODE_ENV !== 'test') this.log.log(`[console] to=${to} kind=${kind}${vars.code ? ` code=${vars.code}` : ''}`);
      return;
    }
    await this.transport.sendMail({ from: this.config.env.MAIL_FROM, to, subject: mail.subject, text: mail.text, html: mail.html });
  }

  /** For emails nobody waits for (and whose timing must not reveal anything): failures are logged, never thrown. */
  sendInBackground(to: string, kind: MailKind, locale: MailLocale, vars: { name: string; code?: string; details?: string }) {
    this.send(to, kind, locale, vars).catch((err: Error) => this.log.error(`email ${kind} failed: ${err.message}`));
  }
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}
