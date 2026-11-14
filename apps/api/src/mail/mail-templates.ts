// Account emails, in the three app languages. Plain text first (always readable), plus a light HTML version.

export type MailLocale = 'fr' | 'ar' | 'en';
export type MailKind = 'verify_email' | 'reset_password' | 'password_changed' | 'new_order';

export interface MailContent {
  subject: string;
  text: string;
  html: string;
}

interface Copy {
  subject: string;
  hello: string;
  intro: string;
  /** Shown under the code. */
  validity: string;
  ignore: string;
}

const COPY: Record<MailLocale, Record<MailKind, Copy>> = {
  fr: {
    verify_email: {
      subject: 'Votre code de vérification RepairDesk : {code}',
      hello: 'Bonjour {name},',
      intro: 'Voici le code pour confirmer votre adresse e-mail et activer votre boutique :',
      validity: 'Ce code est valable 15 minutes.',
      ignore: "Si vous n'avez pas créé de compte RepairDesk, ignorez simplement ce message.",
    },
    reset_password: {
      subject: 'Votre code pour changer de mot de passe : {code}',
      hello: 'Bonjour {name},',
      intro: 'Vous avez demandé à changer votre mot de passe RepairDesk. Voici votre code :',
      validity: 'Ce code est valable 15 minutes et ne peut servir qu’une fois.',
      ignore: "Si vous n'avez rien demandé, ignorez ce message : votre mot de passe actuel reste valable.",
    },
    password_changed: {
      subject: 'Votre mot de passe RepairDesk a été modifié',
      hello: 'Bonjour {name},',
      intro: 'Le mot de passe de votre compte RepairDesk vient d’être modifié. Tous les appareils connectés ont été déconnectés.',
      validity: '',
      ignore: "Si ce n'est pas vous, contactez-nous immédiatement et changez votre mot de passe avec « Mot de passe oublié ».",
    },
    new_order: {
      subject: 'Nouvelle commande n°{code} sur votre page',
      hello: 'Bonjour {name},',
      intro: 'Une commande vient d’arriver : {details}. Ouvrez RepairDesk pour l’accepter ou la refuser.',
      validity: '',
      ignore: 'Conseil : appelez le client pour confirmer avant d’accepter (paiement à la livraison).',
    },
  },
  ar: {
    verify_email: {
      subject: 'رمز التحقق الخاص بك في RepairDesk: {code}',
      hello: 'مرحبًا {name}،',
      intro: 'هذا هو الرمز لتأكيد بريدك الإلكتروني وتفعيل متجرك:',
      validity: 'هذا الرمز صالح لمدة 15 دقيقة.',
      ignore: 'إذا لم تقم بإنشاء حساب في RepairDesk، تجاهل هذه الرسالة.',
    },
    reset_password: {
      subject: 'رمز تغيير كلمة المرور: {code}',
      hello: 'مرحبًا {name}،',
      intro: 'لقد طلبت تغيير كلمة المرور في RepairDesk. هذا هو الرمز:',
      validity: 'هذا الرمز صالح لمدة 15 دقيقة ويُستعمل مرة واحدة فقط.',
      ignore: 'إذا لم تطلب ذلك، تجاهل هذه الرسالة: كلمة المرور الحالية تبقى صالحة.',
    },
    password_changed: {
      subject: 'تم تغيير كلمة المرور في RepairDesk',
      hello: 'مرحبًا {name}،',
      intro: 'تم تغيير كلمة المرور لحسابك في RepairDesk، وتم تسجيل الخروج من كل الأجهزة.',
      validity: '',
      ignore: 'إذا لم تكن أنت، اتصل بنا فورًا وغيّر كلمة المرور عبر «نسيت كلمة المرور».',
    },
    new_order: {
      subject: 'طلب جديد رقم {code} على صفحتك',
      hello: 'مرحبًا {name}،',
      intro: 'وصل طلب جديد: {details}. افتح RepairDesk لقبوله أو رفضه.',
      validity: '',
      ignore: 'نصيحة: اتصل بالعميل للتأكيد قبل القبول (الدفع عند الاستلام).',
    },
  },
  en: {
    verify_email: {
      subject: 'Your RepairDesk verification code: {code}',
      hello: 'Hello {name},',
      intro: 'Here is the code to confirm your email address and activate your shop:',
      validity: 'This code is valid for 15 minutes.',
      ignore: "If you didn't create a RepairDesk account, just ignore this email.",
    },
    reset_password: {
      subject: 'Your code to change your password: {code}',
      hello: 'Hello {name},',
      intro: 'You asked to change your RepairDesk password. Here is your code:',
      validity: 'This code is valid for 15 minutes and works only once.',
      ignore: "If you didn't ask for this, ignore this email: your current password still works.",
    },
    password_changed: {
      subject: 'Your RepairDesk password was changed',
      hello: 'Hello {name},',
      intro: 'The password of your RepairDesk account was just changed. Every signed-in device was signed out.',
      validity: '',
      ignore: "If this wasn't you, contact us right away and change your password with “Forgot password”.",
    },
    new_order: {
      subject: 'New order #{code} on your page',
      hello: 'Hello {name},',
      intro: 'A new order just arrived: {details}. Open RepairDesk to accept or decline it.',
      validity: '',
      ignore: 'Tip: call the customer to confirm before accepting (cash on delivery).',
    },
  },
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

export function renderMail(kind: MailKind, locale: MailLocale, vars: { name: string; code?: string; details?: string }): MailContent {
  const c = COPY[locale] ?? COPY.fr;
  const t = c[kind];
  const v = { name: vars.name, code: vars.code ?? '', details: vars.details ?? '' };
  const lines = [fill(t.hello, v), '', fill(t.intro, v)];
  // Codes are shown big; an order number only appears in the subject and the sentence.
  const showCode = !!vars.code && kind !== 'new_order';
  if (showCode) lines.push('', `    ${vars.code}`, '', t.validity);
  lines.push('', t.ignore, '', '— RepairDesk');

  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  const p = (s: string, style = '') => (s ? `<p style="margin:0 0 14px;${style}">${esc(s)}</p>` : '');
  const html = `<!doctype html><html lang="${locale}" dir="${dir}"><body style="margin:0;background:#f4f5f7;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#1f2430">
<div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:28px 24px;line-height:1.5;font-size:15px">
<p style="margin:0 0 20px;font-weight:bold;font-size:17px;color:#b45309">RepairDesk</p>
${p(fill(t.hello, v))}${p(fill(t.intro, v))}
${showCode ? `<p dir="ltr" style="margin:6px 0 18px;text-align:center;font-size:32px;font-weight:bold;letter-spacing:8px;font-family:'Courier New',monospace;background:#fff7ed;border-radius:12px;padding:14px 0">${esc(vars.code ?? "")}</p>${p(t.validity, 'color:#5b6170;font-size:13px')}` : ''}
${p(t.ignore, 'color:#5b6170;font-size:13px')}
</div></body></html>`;

  return { subject: fill(t.subject, v), text: lines.join('\n'), html };
}
