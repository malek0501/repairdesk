export interface Country {
  code: string;
  currency: string;
  dial: string;
  timezone: string;
  name: { fr: string; en: string; ar: string };
}

/** Launch markets. Add a row to support a new country. */
export const COUNTRIES: Country[] = [
  { code: 'TN', currency: 'TND', dial: '216', timezone: 'Africa/Tunis', name: { fr: 'Tunisie', en: 'Tunisia', ar: 'تونس' } },
  { code: 'DZ', currency: 'DZD', dial: '213', timezone: 'Africa/Algiers', name: { fr: 'Algérie', en: 'Algeria', ar: 'الجزائر' } },
  { code: 'MA', currency: 'MAD', dial: '212', timezone: 'Africa/Casablanca', name: { fr: 'Maroc', en: 'Morocco', ar: 'المغرب' } },
  { code: 'LY', currency: 'LYD', dial: '218', timezone: 'Africa/Tripoli', name: { fr: 'Libye', en: 'Libya', ar: 'ليبيا' } },
  { code: 'EG', currency: 'EGP', dial: '20', timezone: 'Africa/Cairo', name: { fr: 'Égypte', en: 'Egypt', ar: 'مصر' } },
  { code: 'FR', currency: 'EUR', dial: '33', timezone: 'Europe/Paris', name: { fr: 'France', en: 'France', ar: 'فرنسا' } },
];

export const countryByCode = (code: string) => COUNTRIES.find((c) => c.code === code);

/** Digits typed by staff -> international format. "20 123 456" with dial 216 -> "+21620123456". */
export function toInternational(raw: string, dial: string): string {
  const cleaned = raw.replace(/[\s().-]/g, '');
  if (cleaned.startsWith('+')) return cleaned;
  if (cleaned.startsWith('00')) return '+' + cleaned.slice(2);
  return `+${dial}${cleaned.replace(/^0+/, '')}`;
}

/** "12.500" typed in major units -> integer minor units, using the currency's own decimals (TND=3, EUR=2). */
export function toMinorUnits(input: string, currency: string): number | null {
  const normalized = input.trim().replace(/\s/g, '').replace(',', '.');
  if (!normalized) return null;
  if (!/^\d+(\.\d+)?$/.test(normalized)) return NaN;
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  return Math.round(Number(normalized) * 10 ** digits);
}

export function formatMoney(minor: number | null, currency: string, locale: string): string {
  if (minor === null || minor === undefined) return '—';
  const fmt = new Intl.NumberFormat(locale, { style: 'currency', currency });
  const digits = fmt.resolvedOptions().maximumFractionDigits ?? 2;
  return fmt.format(minor / 10 ** digits);
}

/** Integer minor units -> the string staff type/see ("45500" TND -> "45.500", EUR 1250 -> "12.50"). */
export function fromMinorUnits(minor: number | null | undefined, currency: string): string {
  if (minor === null || minor === undefined) return '';
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  return (minor / 10 ** digits).toFixed(digits);
}

/** "+21698123456" shown as "+216 98 123 456"; other numbers are shown as stored. */
export function formatPhone(e164: string) {
  const m = e164.match(/^\+216(\d{2})(\d{3})(\d{3})$/);
  return m ? `+216 ${m[1]} ${m[2]} ${m[3]}` : e164;
}
