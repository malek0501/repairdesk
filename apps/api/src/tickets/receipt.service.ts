import { Injectable, NotFoundException } from '@nestjs/common';
import { join } from 'path';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { AuthUser } from '../auth/auth.types';
import { AppConfig } from '../config/app-config';
import { DatabaseService } from '../database/database.service';
import { Direction, drawLine, drawParagraph, ellipsize, Fonts, isolateLtr, wrap } from './pdf-text';

const MM = 72 / 25.4;

// One font family covering Arabic AND Latin (SIL OFL), so French, English and Arabic documents look the same.
const FONT_DIR = join(__dirname, '..', '..', 'assets', 'fonts');
const FONTS: Fonts = { regular: 'ui', bold: 'ui-bold' };

/** Formats an amount stored in minor units using the shop currency's own number of decimals. */
export function formatMoney(minor: number | null, currency: string, locale: string): string {
  if (minor === null) return '-';
  const fmt = new Intl.NumberFormat(locale, { style: 'currency', currency });
  const digits = fmt.resolvedOptions().maximumFractionDigits ?? 2;
  return fmt.format(minor / 10 ** digits);
}

type Locale = 'fr' | 'ar' | 'en';

// Documents are written in the SHOP's language (the customer is local), whatever language staff use on screen.
const TEXT: Record<Locale, Record<string, string>> = {
  fr: {
    repair: 'Réparation n°{n}', customer: 'Client', phone: 'Téléphone', device: 'Appareil', imei: 'IMEI',
    problem: 'Problème', estimate: 'Devis', readyBy: 'Prévu le',
    scan: 'Scannez pour suivre votre réparation', keep: 'Conservez ce reçu. Présentez-le pour récupérer votre appareil.',
  },
  en: {
    repair: 'Repair #{n}', customer: 'Customer', phone: 'Phone', device: 'Device', imei: 'IMEI',
    problem: 'Problem', estimate: 'Estimate', readyBy: 'Ready by',
    scan: 'Scan to follow your repair', keep: 'Keep this receipt. Bring it when collecting your device.',
  },
  ar: {
    repair: 'الإصلاح رقم {n}', customer: 'العميل', phone: 'الهاتف', device: 'الجهاز', imei: 'IMEI',
    problem: 'المشكلة', estimate: 'السعر التقديري', readyBy: 'الموعد المتوقع',
    scan: 'امسح الرمز لمتابعة حالة إصلاحك', keep: 'احتفظ بهذا الإيصال وأحضره عند استلام جهازك.',
  },
};
// Western digits are what Tunisian shops use, also in Arabic.
const INTL_TAG: Record<Locale, string> = { fr: 'fr-TN', en: 'en-GB', ar: 'ar-TN' };

interface TicketDoc {
  number: number;
  problem: string;
  estimate_amount: string | number | null;
  promised_at: Date | null;
  public_token: string;
  created_at: Date;
  customer_name: string;
  customer_phone: string;
  brand: string;
  model: string;
  imei: string | null;
  shop_name: string;
  currency: string;
  locale: Locale;
  timezone: string;
}

function newDoc(size: [number, number], margin: number, title: string) {
  const doc = new PDFDocument({ size, margin, font: join(FONT_DIR, 'Tajawal-Regular.ttf'), info: { Title: title } });
  doc.registerFont(FONTS.regular, join(FONT_DIR, 'Tajawal-Regular.ttf'));
  doc.registerFont(FONTS.bold, join(FONT_DIR, 'Tajawal-Bold.ttf'));
  return doc;
}

@Injectable()
export class ReceiptService {
  constructor(private readonly db: DatabaseService, private readonly config: AppConfig) {}

  private async load(user: AuthUser, ticketId: string): Promise<TicketDoc> {
    return this.db.withTenant(user.shopId, async (c) => {
      const { rows } = await c.query(
        `SELECT t.number, t.problem, t.estimate_amount, t.promised_at, t.public_token, t.created_at,
                c.name AS customer_name, c.phone AS customer_phone,
                d.brand, d.model, d.imei,
                s.name AS shop_name, s.currency, s.locale, s.timezone
         FROM tickets t
         JOIN customers c ON c.id = t.customer_id
         JOIN devices d ON d.id = t.device_id
         JOIN shops s ON s.id = t.shop_id
         WHERE t.id = $1`,
        [ticketId],
      );
      if (!rows[0]) throw new NotFoundException('Ticket not found');
      return { ...rows[0], currency: rows[0].currency.trim() } as TicketDoc;
    });
  }

  private qr(token: string) {
    return QRCode.toBuffer(`${this.config.env.PUBLIC_WEB_URL}/t/${token}`, { margin: 1, width: 300, errorCorrectionLevel: 'M' });
  }

  private finish(doc: PDFKit.PDFDocument): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const parts: Buffer[] = [];
      doc.on('data', (d) => parts.push(d));
      doc.on('end', () => resolve(Buffer.concat(parts)));
      doc.on('error', reject);
      doc.end();
    });
  }

  /**
   * 80 mm receipt for the customer, in the shop's language. The device passcode is intentionally never printed.
   * The page height is computed from the content (long problem descriptions, wrapped Arabic) in a dry run first.
   */
  async receipt(user: AuthUser, ticketId: string): Promise<Buffer> {
    const t = await this.load(user, ticketId);
    const qr = await this.qr(t.public_token);
    const width = 80 * MM;
    const margin = 8;

    const dry = newDoc([width, 6000], margin, `Receipt ${t.number}`);
    const height = Math.ceil(this.layoutReceipt(dry, t, qr, width, margin)) + margin;
    dry.end();

    const doc = newDoc([width, height], margin, `Receipt ${t.number}`);
    this.layoutReceipt(doc, t, qr, width, margin);
    return this.finish(doc);
  }

  private layoutReceipt(doc: PDFKit.PDFDocument, t: TicketDoc, qr: Buffer, width: number, margin: number): number {
    const L = TEXT[t.locale] ?? TEXT.fr;
    const tag = INTL_TAG[t.locale] ?? INTL_TAG.fr;
    const base: Direction = t.locale === 'ar' ? 'rtl' : 'ltr';
    const inner = width - margin * 2;
    const dateFmt = new Intl.DateTimeFormat(tag, { dateStyle: 'medium', timeStyle: 'short', timeZone: t.timezone });
    const dayFmt = new Intl.DateTimeFormat(tag, { dateStyle: 'medium', timeZone: t.timezone });
    const at = (y: number, size: number, extra: object = {}) => ({ x: margin, y, width: inner, size, fonts: FONTS, base, ...extra });

    let y = margin;
    y = drawParagraph(doc, t.shop_name, at(y, 13, { bold: true, align: 'center' }));
    y = drawParagraph(doc, L.repair.replace('{n}', String(t.number)), at(y + 1, 10, { align: 'center' }));
    y = drawParagraph(doc, dateFmt.format(t.created_at), at(y, 8, { align: 'center', color: '#444444' }));
    y += 9;

    const rows: Array<[string, string]> = [
      [L.customer, t.customer_name],
      [L.phone, isolateLtr(t.customer_phone)],
      [L.device, `${t.brand} ${t.model}`],
      ...(t.imei ? ([[L.imei, isolateLtr(t.imei)]] as Array<[string, string]>) : []),
      [L.problem, t.problem],
      [L.estimate, t.estimate_amount === null ? '-' : formatMoney(Number(t.estimate_amount), t.currency, tag)],
      ...(t.promised_at ? ([[L.readyBy, dayFmt.format(t.promised_at)]] as Array<[string, string]>) : []),
    ];
    const size = 9;
    for (const [label, value] of rows) {
      const labelText = `${label}:`;
      const oneLine = doc.font(FONTS.bold).fontSize(size).widthOfString(labelText + ' ') + doc.font(FONTS.regular).fontSize(size).widthOfString(value);
      if (oneLine <= inner) {
        y += drawLine(doc, [{ text: labelText, bold: true }, { text: ` ${value}` }], at(y, size)) + 2;
      } else {
        y += drawLine(doc, [{ text: labelText, bold: true }], at(y, size));
        y = drawParagraph(doc, value, at(y, size)) + 2;
      }
    }

    y += 8;
    const qrSize = 92;
    doc.image(qr, (width - qrSize) / 2, y, { width: qrSize });
    y += qrSize + 6;
    y = drawParagraph(doc, L.scan, at(y, 8, { align: 'center', bold: true }));
    y = drawParagraph(doc, L.keep, at(y + 3, 7.5, { align: 'center', color: '#444444' }));
    return y;
  }

  /** 50 x 30 mm sticker for the device bag. Mirrors for Arabic (QR on the right, text right-aligned). */
  async label(user: AuthUser, ticketId: string): Promise<Buffer> {
    const t = await this.load(user, ticketId);
    const W = 50 * MM;
    const H = 30 * MM;
    const margin = 4;
    const doc = newDoc([W, H], margin, `Label ${t.number}`);
    const base: Direction = t.locale === 'ar' ? 'rtl' : 'ltr';
    const qrSize = H - margin * 2;
    const gap = 5;
    const textW = W - margin * 2 - qrSize - gap;
    const qrX = base === 'rtl' ? W - margin - qrSize : margin;
    const textX = base === 'rtl' ? margin : margin + qrSize + gap;

    doc.image(await this.qr(t.public_token), qrX, margin, { width: qrSize });
    const at = (y: number, size: number, extra: object = {}) => ({ x: textX, y, width: textW, size, fonts: FONTS, base, ...extra });

    let y = margin + 1;
    y += drawLine(doc, [{ text: `#${t.number}`, bold: true }], at(y, 15));
    const lines = wrap(doc, FONTS, 7.5, `${t.brand} ${t.model}`, textW);
    lines.slice(0, 2).forEach((line, i, arr) => {
      const text = i === arr.length - 1 && lines.length > arr.length ? ellipsize(doc, FONTS, 7.5, `${line} …`, textW) : line;
      y += drawLine(doc, [{ text }], at(y, 7.5));
    });
    drawLine(doc, [{ text: ellipsize(doc, FONTS, 7.5, t.customer_name, textW), bold: true }], at(y + 1, 7.5));
    return this.finish(doc);
  }
}
