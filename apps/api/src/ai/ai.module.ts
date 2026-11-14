import Anthropic from '@anthropic-ai/sdk';
import { Body, Controller, ForbiddenException, Get, HttpCode, HttpException, Injectable, Logger, Module, NotFoundException, Param, Post, ServiceUnavailableException } from '@nestjs/common';
import { aiReplySchema, type AiReplyInput } from '@repairdesk/shared';
import { PoolClient } from 'pg';
import { v7 as uuidv7 } from 'uuid';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, RequirePermissions } from '../auth/decorators';
import { modulesOf } from '../common/shop-settings';
import { ParseUuidPipe } from '../common/uuid-param.pipe';
import { ZodValidationPipe } from '../common/zod.pipe';
import { AppConfig } from '../config/app-config';
import { DatabaseService } from '../database/database.service';

const LANG: Record<string, string> = { fr: 'French', ar: 'Arabic', en: 'English' };

/**
 * Optional AI assistant (module "ai"). Staff stay in charge: the assistant only DRAFTS a reply to a customer's message or
 * SUGGESTS diagnosis leads; nothing is sent to anyone automatically. Only what the task needs leaves the server (device,
 * issue, status, prices; for a reply, the customer's message) - never the customer's name or phone number. Every call is
 * logged in ai_requests and each shop is capped per calendar month (AI_MONTHLY_LIMIT).
 */
@Injectable()
export class AiService {
  private readonly log = new Logger(AiService.name);
  private client: Anthropic | null = null;

  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfig,
  ) {
    if (config.env.ANTHROPIC_API_KEY) this.client = new Anthropic({ apiKey: config.env.ANTHROPIC_API_KEY, timeout: 60_000, maxRetries: 1 });
  }

  private async usage(c: PoolClient) {
    const { rows } = await c.query("SELECT count(*)::int AS n FROM ai_requests WHERE created_at >= date_trunc('month', now())");
    return rows[0].n as number;
  }

  async status(user: AuthUser) {
    return this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query('SELECT settings FROM shops WHERE id = $1', [user.shopId]);
      return {
        serverReady: this.client !== null,
        enabled: modulesOf(rows[0]?.settings).ai && this.client !== null,
        usedThisMonth: await this.usage(c),
        monthlyLimit: this.config.env.AI_MONTHLY_LIMIT,
      };
    });
  }

  /** Checks module, key and monthly cap, loads the repair facts, calls the model, logs the call. */
  private async run(user: AuthUser, ticketId: string, kind: 'reply' | 'diagnose', build: (facts: Facts) => { system: string; prompt: string }) {
    if (!this.client) throw new ServiceUnavailableException('The AI assistant is not configured on this server');
    const client = this.client;
    const facts = await this.db.withTenant(user.shopId, async (c) => {
      const s = (await c.query('SELECT settings FROM shops WHERE id = $1', [user.shopId])).rows[0];
      if (!modulesOf(s?.settings).ai) throw new ForbiddenException('The ai module is off for this shop');
      if ((await this.usage(c)) >= this.config.env.AI_MONTHLY_LIMIT) throw new HttpException('Monthly AI limit reached for this shop', 429);
      return loadFacts(c, ticketId);
    });

    const { system, prompt } = build(facts);
    const model = this.config.env.AI_MODEL;
    let output = '';
    let status: 'ok' | 'refused' | 'error' = 'ok';
    let inputTokens = 0;
    let outputTokens = 0;
    try {
      const res = await client.beta.messages.create({
        model,
        max_tokens: 16000,
        // Short, everyday answers: low effort keeps them fast and cheap. Thinking stays adaptive (the model default).
        output_config: { effort: 'low' },
        // If the model declines on a safety false positive, the API retries on a fallback model inside the same call.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system,
        messages: [{ role: 'user', content: prompt }],
      });
      inputTokens = res.usage.input_tokens;
      outputTokens = res.usage.output_tokens;
      if (res.stop_reason === 'refusal') status = 'refused';
      else output = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n').trim();
    } catch (err) {
      status = 'error';
      if (err instanceof Anthropic.RateLimitError) this.log.warn('AI rate limited');
      else if (err instanceof Anthropic.APIError) this.log.error(`AI API error ${err.status}: ${err.message}`);
      else this.log.error(`AI call failed: ${(err as Error).message}`);
    }

    await this.db.withTenant(user.shopId, (c) =>
      c.query(
        `INSERT INTO ai_requests (id, shop_id, ticket_id, user_id, kind, model, input_tokens, output_tokens, status, output)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [uuidv7(), user.shopId, ticketId, user.userId, kind, model, inputTokens, outputTokens, status, output],
      ),
    );
    if (status === 'error') throw new ServiceUnavailableException('The AI assistant is unavailable right now. Try again later.');
    return { status, text: output };
  }

  /** Draft an answer to a customer's message (WhatsApp, phone note…) from the repair's real data. Staff review before sending. */
  reply(user: AuthUser, ticketId: string, input: AiReplyInput) {
    return this.run(user, ticketId, 'reply', (f) => ({
      system:
        `You help the staff of a phone repair shop named "${f.shopName}" answer customers on WhatsApp. ` +
        'Write ONE short reply (at most 3 sentences) that the staff will read, edit if needed, and send themselves. ' +
        'Answer in the language and script the customer used (Tunisian Arabic / Darija, Arabic, French or English). ' +
        'Use only the facts given below. Never invent a price, a date or a diagnosis: if a price is not in the facts, say the shop will confirm it. ' +
        'Never promise a repair outcome. If the question is unclear or outside these facts, say a member of the team will answer shortly. ' +
        'Output only the reply text, without quotes or explanations.',
      prompt: `Facts about this repair:\n${describe(f)}\n\nThe customer wrote:\n"""${input.message}"""`,
    }));
  }

  /** Probable causes and checks for the reported issue, always as suggestions for the technician to verify. */
  diagnose(user: AuthUser, ticketId: string) {
    return this.run(user, ticketId, 'diagnose', (f) => ({
      system:
        'You assist a phone repair technician. From the device and the reported issue, list the 3 to 5 most probable causes, ' +
        'most likely first, each with one quick check to confirm it. Be concrete and short (one line per cause). ' +
        'These are suggestions to verify on the bench, not a diagnosis. ' +
        `Write in ${LANG[f.locale] ?? 'French'}. Output a plain list, one cause per line starting with "- ".`,
      prompt: `Device: ${f.device}\nReported issue: ${f.problem}`,
    }));
  }
}

interface Facts {
  shopName: string;
  locale: string;
  currency: string;
  device: string;
  problem: string;
  status: string;
  promisedAt: string | null;
  estimate: number | null;
  final: number | null;
  pendingQuote: number | null;
  warrantyDays: number | null;
  prices: Array<{ label: string; price: number }>;
}

async function loadFacts(c: PoolClient, ticketId: string): Promise<Facts> {
  const { rows } = await c.query(
    `SELECT s.name AS shop_name, s.locale, s.currency, s.timezone, s.settings, d.brand, d.model, t.problem, t.status,
            to_char(t.promised_at AT TIME ZONE s.timezone, 'YYYY-MM-DD') AS promised, t.estimate_amount, t.final_amount, t.warranty_days,
            (SELECT q.amount FROM ticket_quotes q WHERE q.ticket_id = t.id AND q.status = 'pending' AND q.expires_at > now()) AS quote
     FROM tickets t JOIN shops s ON s.id = t.shop_id JOIN devices d ON d.id = t.device_id WHERE t.id = $1`,
    [ticketId],
  );
  const r = rows[0];
  if (!r) throw new NotFoundException('Ticket not found');
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    shopName: r.shop_name,
    locale: r.locale,
    currency: String(r.currency).trim(),
    device: `${r.brand} ${r.model}`,
    problem: r.problem,
    status: r.status,
    promisedAt: r.promised,
    estimate: num(r.estimate_amount),
    final: num(r.final_amount),
    pendingQuote: num(r.quote),
    warrantyDays: r.warranty_days,
    prices: Array.isArray(r.settings?.profile?.prices) ? r.settings.profile.prices.slice(0, 30) : [],
  };
}

const STATUS_TEXT: Record<string, string> = {
  received: 'received, not diagnosed yet',
  diagnosed: 'diagnosed, repair not started',
  awaiting_approval: 'waiting for the customer to approve the price',
  awaiting_parts: 'waiting for a spare part',
  repairing: 'being repaired',
  ready: 'repaired and ready to be picked up',
  picked_up: 'already handed back to the customer',
  cancelled: 'cancelled',
};

/** Amounts are minor units: millimes for TND/LYD (3 decimals), cents otherwise. */
function money(minor: number, currency: string) {
  const decimals = ['TND', 'LYD'].includes(currency) ? 3 : 2;
  return `${(minor / 10 ** decimals).toFixed(decimals)} ${currency}`;
}

function describe(f: Facts) {
  const lines = [
    `Device: ${f.device}`,
    `Reported issue: ${f.problem}`,
    `Status: ${STATUS_TEXT[f.status] ?? f.status}`,
    `Promised ready date: ${f.promisedAt ?? 'none given'}`,
    `Agreed price: ${f.final !== null ? money(f.final, f.currency) : f.estimate !== null ? money(f.estimate, f.currency) + ' (estimate)' : 'not set yet'}`,
  ];
  if (f.pendingQuote !== null) lines.push(`New price waiting for the customer's approval: ${money(f.pendingQuote, f.currency)}`);
  if (f.warrantyDays) lines.push(`Warranty: ${f.warrantyDays} days after hand-back`);
  if (f.prices.length) lines.push(`Shop's indicative prices: ${f.prices.map((p) => `${p.label} = ${money(p.price, f.currency)}`).join('; ')}`);
  return lines.join('\n');
}

@Controller('ai')
export class AiController {
  constructor(private readonly ai: AiService) {}

  @RequirePermissions('tickets:read')
  @Get('status')
  status(@CurrentUser() user: AuthUser) {
    return this.ai.status(user);
  }

  @RequirePermissions('tickets:write')
  @HttpCode(200)
  @Post('tickets/:ticketId/reply')
  reply(@CurrentUser() user: AuthUser, @Param('ticketId', new ParseUuidPipe()) ticketId: string, @Body(new ZodValidationPipe(aiReplySchema)) body: AiReplyInput) {
    return this.ai.reply(user, ticketId, body);
  }

  @RequirePermissions('tickets:write')
  @HttpCode(200)
  @Post('tickets/:ticketId/diagnose')
  diagnose(@CurrentUser() user: AuthUser, @Param('ticketId', new ParseUuidPipe()) ticketId: string) {
    return this.ai.diagnose(user, ticketId);
  }
}

@Module({ controllers: [AiController], providers: [AiService] })
export class AiModule {}
