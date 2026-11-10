import { join } from 'path';
import PDFDocument from 'pdfkit';
import { Direction, drawLine, drawParagraph, Fonts, isolateLtr } from '../tickets/pdf-text';

const FONT_DIR = join(__dirname, '..', '..', 'assets', 'fonts');
const FONTS: Fonts = { regular: 'ui', bold: 'ui-bold' };
type Locale = 'fr' | 'ar' | 'en';

const TEXT: Record<Locale, Record<string, string>> = {
  fr: { invoice: 'Facture', date: 'Date', billedTo: 'Facturé à', item: 'Abonnement RepairDesk', period: 'Période', total: 'Total payé', method: 'Mode de paiement', reference: 'Référence', paid: 'Payée', cash: 'Espèces', transfer: 'Virement', card: 'Carte', wallet: 'Portefeuille mobile', other: 'Autre' },
  en: { invoice: 'Invoice', date: 'Date', billedTo: 'Billed to', item: 'RepairDesk subscription', period: 'Period', total: 'Total paid', method: 'Payment method', reference: 'Reference', paid: 'Paid', cash: 'Cash', transfer: 'Bank transfer', card: 'Card', wallet: 'Mobile wallet', other: 'Other' },
  ar: { invoice: 'فاتورة', date: 'التاريخ', billedTo: 'موجهة إلى', item: 'اشتراك RepairDesk', period: 'الفترة', total: 'المجموع المدفوع', method: 'طريقة الدفع', reference: 'المرجع', paid: 'مدفوعة', cash: 'نقدًا', transfer: 'تحويل بنكي', card: 'بطاقة', wallet: 'محفظة هاتفية', other: 'أخرى' },
};
const INTL_TAG: Record<Locale, string> = { fr: 'fr-TN', en: 'en-GB', ar: 'ar-TN' };

export interface InvoiceDoc {
  number: string;
  plan_name: string;
  period_start: Date;
  period_end: Date;
  amount_millimes: number;
  method: string;
  reference: string;
  paid_at: Date;
  shop_name: string;
  owner_name: string | null;
  locale: Locale;
  timezone: string;
}

export interface Issuer {
  name: string;
  lines: string[];
}

/** TND has three decimals: amounts are kept in millimes and shown as 49,000 TND. */
export const formatTnd = (millimes: number, tag: string) =>
  `${new Intl.NumberFormat(tag, { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(millimes / 1000)} TND`;

export function renderInvoice(inv: InvoiceDoc, issuer: Issuer): Promise<Buffer> {
  const L = TEXT[inv.locale] ?? TEXT.fr;
  const tag = INTL_TAG[inv.locale] ?? INTL_TAG.fr;
  const base: Direction = inv.locale === 'ar' ? 'rtl' : 'ltr';
  const margin = 48;
  const doc = new PDFDocument({ size: 'A4', margin, font: join(FONT_DIR, 'Tajawal-Regular.ttf'), info: { Title: `${L.invoice} ${inv.number}` } });
  doc.registerFont(FONTS.regular, join(FONT_DIR, 'Tajawal-Regular.ttf'));
  doc.registerFont(FONTS.bold, join(FONT_DIR, 'Tajawal-Bold.ttf'));
  const inner = doc.page.width - margin * 2;
  const day = new Intl.DateTimeFormat(tag, { dateStyle: 'long', timeZone: inv.timezone });
  const at = (y: number, size: number, extra: object = {}) => ({ x: margin, y, width: inner, size, fonts: FONTS, base, ...extra });
  const row = (y: number, label: string, value: string, size = 11) =>
    y + drawLine(doc, [{ text: `${label}: `, bold: true }, { text: value }], at(y, size)) + 5;

  let y = margin;
  y = drawParagraph(doc, issuer.name, at(y, 18, { bold: true }));
  for (const line of issuer.lines) y = drawParagraph(doc, line, at(y, 9, { color: '#444444' }));
  y += 22;
  y = drawParagraph(doc, `${L.invoice} ${isolateLtr(inv.number)}`, at(y, 22, { bold: true }));
  y += 4;
  y = row(y, L.date, day.format(inv.paid_at));
  y = row(y, L.billedTo, inv.owner_name ? `${inv.shop_name} (${inv.owner_name})` : inv.shop_name);
  y += 14;
  y = row(y, L.item, inv.plan_name, 12);
  y = row(y, L.period, `${day.format(inv.period_start)} - ${day.format(inv.period_end)}`);
  y = row(y, L.method, L[inv.method] ?? inv.method);
  if (inv.reference) y = row(y, L.reference, isolateLtr(inv.reference));
  y += 14;
  y += drawLine(doc, [{ text: `${L.total}: `, bold: true }, { text: isolateLtr(formatTnd(inv.amount_millimes, tag)), bold: true }], at(y, 16)) + 8;
  drawParagraph(doc, L.paid, at(y, 12, { bold: true, color: '#0a7a3d' }));

  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    doc.on('data', (d) => parts.push(d));
    doc.on('end', () => resolve(Buffer.concat(parts)));
    doc.on('error', reject);
    doc.end();
  });
}
