import type { NotificationEvent } from '@repairdesk/shared';

export type Locale = 'fr' | 'ar' | 'en';

/** Built-in messages; a shop can override any of them. */
export const DEFAULT_TEMPLATES: Record<NotificationEvent, Record<Locale, string>> = {
  ticket_received: {
    fr: 'Bonjour {customer_name}, nous avons bien reçu votre {device} (réparation n°{ticket_number}). Suivi : {tracking_url} - {shop_name}',
    en: 'Hello {customer_name}, we received your {device} (repair #{ticket_number}). Track it here: {tracking_url} - {shop_name}',
    ar: 'مرحباً {customer_name}، استلمنا جهازك {device} (طلب رقم {ticket_number}). تابع الحالة: {tracking_url} - {shop_name}',
  },
  awaiting_approval: {
    fr: 'Bonjour {customer_name}, le devis pour votre {device} est de {estimate}. Voir et accepter ou refuser : {tracking_url} - {shop_name}',
    en: 'Hello {customer_name}, the quote for your {device} is {estimate}. View and accept or decline: {tracking_url} - {shop_name}',
    ar: 'مرحباً {customer_name}، سعر إصلاح {device} هو {estimate}. للاطلاع والقبول أو الرفض: {tracking_url} - {shop_name}',
  },
  awaiting_parts: {
    fr: 'Bonjour {customer_name}, nous attendons une pièce pour votre {device} (n°{ticket_number}). Nous vous prévenons dès son arrivée. - {shop_name}',
    en: 'Hello {customer_name}, we are waiting for a part for your {device} (#{ticket_number}). We will let you know when it arrives. - {shop_name}',
    ar: 'مرحباً {customer_name}، ننتظر قطعة غيار لجهازك {device} (رقم {ticket_number}). سنعلمك فور وصولها. - {shop_name}',
  },
  ready: {
    fr: 'Bonjour {customer_name}, votre {device} est prêt ! Vous pouvez venir le récupérer. - {shop_name}',
    en: 'Hello {customer_name}, your {device} is ready! You can pick it up now. - {shop_name}',
    ar: 'مرحباً {customer_name}، جهازك {device} جاهز! يمكنك استلامه الآن. - {shop_name}',
  },
  pickup_reminder: {
    fr: 'Bonjour {customer_name}, petit rappel : votre {device} (n°{ticket_number}) est prêt et vous attend en boutique. Merci de passer le récupérer. Suivi : {tracking_url} - {shop_name}',
    en: 'Hello {customer_name}, a quick reminder: your {device} (#{ticket_number}) is ready and waiting for you at the shop. Please come and pick it up. Track it here: {tracking_url} - {shop_name}',
    ar: 'مرحباً {customer_name}، تذكير: جهازك {device} (رقم {ticket_number}) جاهز وينتظرك في المحل. نرجو المرور لاستلامه. المتابعة: {tracking_url} - {shop_name}',
  },
};

export type TemplateVars = Record<string, string>;

/** Replaces {placeholders}; unknown ones become empty. Control characters are stripped from values. */
export function renderTemplate(template: string, vars: TemplateVars): string {
  // eslint-disable-next-line no-control-regex
  const clean = (v: string) => v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return template.replace(/\{([a-z_]+)\}/g, (_m, key: string) => clean(vars[key] ?? '')).replace(/\s{2,}/g, ' ').trim();
}
