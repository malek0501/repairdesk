import type { Locale } from './i18n';

export type FeatureIcon = 'link' | 'quote' | 'whatsapp' | 'camera' | 'board' | 'team';

export interface LandingCopy {
  nav: { login: string; cta: string };
  hero: { eyebrow: string; a: string; b: string; sub: string; cta: string; code: string; note: string };
  pain: { title: string; sub: string; items: Array<{ t: string; d: string }> };
  features: { eyebrow: string; title: string; items: Array<{ icon: FeatureIcon; t: string; d: string }> };
  steps: { eyebrow: string; title: string; items: Array<{ t: string; d: string }> };
  faq: { title: string; items: Array<{ q: string; a: string }> };
  final: { title: string; sub: string; cta: string; code: string; contact: string };
  footer: string;
  alt: { lamp: string; board: string; bench: string };
}

export const LANDING: Record<Locale, LandingCopy> = {
  fr: {
    nav: { login: 'Se connecter', cta: 'Demander un accès' },
    hero: {
      eyebrow: 'Pour les ateliers de réparation de téléphones',
      a: 'Vos clients arrêtent d’appeler.',
      b: 'Ils suivent leur réparation.',
      sub: 'Chaque appareil a sa fiche, son suivi par lien et son message WhatsApp déjà écrit. Vous réparez, RepairDesk s’occupe de tenir vos clients au courant.',
      cta: 'Demander un accès',
      code: 'J’ai un code d’invitation',
      note: 'Français et arabe · Essai gratuit · Sur invitation pendant le pilote',
    },
    pain: {
      title: 'Un atelier qui tourne, c’est un téléphone qui ne sonne pas pour rien.',
      sub: 'Si l’un de ces trois moments vous parle, RepairDesk est fait pour vous.',
      items: [
        { t: '« C’est prêt ? »', d: 'Dix appels par jour pour la même question, pendant que vous avez un écran ouvert sous la loupe.' },
        { t: '« Je n’ai jamais dit oui pour ce prix. »', d: 'Le prix change après le diagnostic, et personne n’a rien de noté. Vous perdez le client ou votre marge.' },
        { t: '« L’écran n’était pas rayé. »', d: 'Sans photo à la réception, c’est votre parole contre la sienne.' },
      ],
    },
    features: {
      eyebrow: 'Ce que vous gagnez',
      title: 'Tout ce qu’il faut à l’établi, rien de plus.',
      items: [
        { icon: 'link', t: 'Suivi par lien', d: 'Le client ouvre un lien et voit où en est sa réparation. Pas d’application à installer, pas de compte à créer.' },
        { icon: 'quote', t: 'Devis approuvé à distance', d: 'Le prix change ? Le client accepte ou refuse sur sa page avec son code. La réponse est datée et gardée.' },
        { icon: 'whatsapp', t: 'WhatsApp depuis votre numéro', d: 'Le message est déjà écrit avec le nom, l’appareil et le lien. Vous n’appuyez que sur Envoyer.' },
        { icon: 'camera', t: 'Photos à la réception', d: 'L’état de l’appareil est photographié au dépôt. Vous êtes protégé en cas de litige.' },
        { icon: 'board', t: 'Tableau en direct', d: 'Reçu, diagnostiqué, pièce en attente, prêt : tout l’atelier d’un coup d’œil, sur téléphone ou sur PC.' },
        { icon: 'team', t: 'Équipe et droits', d: 'Techniciens, caissiers, gérant : chacun voit ce qui le concerne. Chaque action est tracée.' },
      ],
    },
    steps: {
      eyebrow: 'Au quotidien',
      title: 'Trois gestes, du dépôt à la remise.',
      items: [
        { t: 'Vous enregistrez l’appareil', d: 'Nom, numéro, problème, photos. Dix secondes au comptoir.' },
        { t: 'Vous faites avancer la fiche', d: 'Un clic par étape. Le client voit l’avancement sur son lien.' },
        { t: 'Vous prévenez en un clic', d: 'WhatsApp s’ouvre avec le message prêt. « Votre téléphone est prêt », et il vient.' },
      ],
    },
    faq: {
      title: 'Questions fréquentes',
      items: [
        { q: 'Combien ça coûte ?', a: 'L’essai est gratuit, sans carte bancaire. Ensuite, un abonnement mensuel ou annuel. Le tarif vous est communiqué pendant l’essai, avant toute décision.' },
        { q: 'Les messages WhatsApp partent de quel numéro ?', a: 'Du vôtre. Nous n’envoyons rien à votre place : le message s’ouvre dans votre WhatsApp et vous appuyez sur Envoyer.' },
        { q: 'Mes clients doivent-ils installer quelque chose ?', a: 'Non. Ils reçoivent un lien qui s’ouvre dans leur navigateur, en français ou en arabe.' },
        { q: 'Et si j’arrête de payer ?', a: 'Votre compte passe en lecture seule : vous consultez et imprimez tout. Rien n’est supprimé, et tout revient dès le règlement.' },
        { q: 'Mes données sont-elles protégées ?', a: 'Chaque atelier ne voit que ses propres données, séparées au niveau de la base de données. Des sauvegardes chiffrées sont faites chaque nuit.' },
      ],
    },
    final: {
      title: 'Prêt à ne plus répondre au même appel dix fois par jour ?',
      sub: 'Nous ouvrons l’accès atelier par atelier pendant le pilote. Demandez le vôtre.',
      cta: 'Demander un accès',
      code: 'J’ai un code d’invitation',
      contact: 'Pour demander un accès :',
    },
    footer: '© RepairDesk · Pensé pour les ateliers de Tunisie',
    alt: { lamp: 'Technicien qui répare un téléphone sous une lampe d’établi', board: 'Mains qui manipulent la carte d’un téléphone ouvert', bench: 'Poste de réparation avec microscope' },
  },

  ar: {
    nav: { login: 'تسجيل الدخول', cta: 'اطلب الدخول' },
    hero: {
      eyebrow: 'لورشات إصلاح الهواتف',
      a: 'عملاؤك يتوقفون عن الاتصال.',
      b: 'يتابعون إصلاحهم بأنفسهم.',
      sub: 'لكل جهاز بطاقته ورابط متابعته ورسالة واتساب جاهزة. أنت تُصلح، و RepairDesk يتولى إبقاء عملائك على اطلاع.',
      cta: 'اطلب الدخول',
      code: 'لدي رمز دعوة',
      note: 'بالعربية والفرنسية · تجربة مجانية · بدعوة خلال المرحلة التجريبية',
    },
    pain: {
      title: 'ورشة تعمل جيداً هي ورشة لا يرن هاتفها بلا سبب.',
      sub: 'إن عرفت نفسك في إحدى هذه اللحظات الثلاث، فـ RepairDesk صُنع لك.',
      items: [
        { t: '«هل أصبح جاهزاً؟»', d: 'عشرات المكالمات يومياً بنفس السؤال، وأنت تحت العدسة وشاشة مفتوحة أمامك.' },
        { t: '«لم أوافق على هذا السعر.»', d: 'يتغير السعر بعد التشخيص ولا شيء مكتوب. فتخسر العميل أو هامش ربحك.' },
        { t: '«الشاشة لم تكن مخدوشة.»', d: 'بلا صورة عند الاستلام، تصبح كلمتك مقابل كلمته.' },
      ],
    },
    features: {
      eyebrow: 'ما الذي تكسبه',
      title: 'كل ما تحتاجه على الطاولة، وليس أكثر.',
      items: [
        { icon: 'link', t: 'متابعة برابط', d: 'يفتح العميل الرابط فيرى مرحلة إصلاحه. دون تطبيق ودون حساب.' },
        { icon: 'quote', t: 'موافقة على السعر عن بُعد', d: 'تغيّر السعر؟ يقبل العميل أو يرفض من صفحته برمزه. والرد مؤرَّخ ومحفوظ.' },
        { icon: 'whatsapp', t: 'واتساب من رقمك أنت', d: 'الرسالة جاهزة باسم العميل والجهاز والرابط. يكفي أن تضغط إرسال.' },
        { icon: 'camera', t: 'صور عند الاستلام', d: 'تُصوَّر حالة الجهاز عند الإيداع، فتكون محمياً عند أي خلاف.' },
        { icon: 'board', t: 'لوحة مباشرة', d: 'مستلم، مُشخَّص، بانتظار قطعة، جاهز: ورشتك كلها بنظرة، على الهاتف أو الحاسوب.' },
        { icon: 'team', t: 'فريق وصلاحيات', d: 'فنيون وأمناء صندوق ومدير: كل واحد يرى ما يخصه. وكل إجراء مسجَّل.' },
      ],
    },
    steps: {
      eyebrow: 'في يومك',
      title: 'ثلاث حركات من الإيداع إلى التسليم.',
      items: [
        { t: 'تسجّل الجهاز', d: 'الاسم والرقم والعطل والصور. عشر ثوانٍ عند الكاونتر.' },
        { t: 'تقدّم البطاقة', d: 'نقرة لكل مرحلة، والعميل يرى التقدم على رابطه.' },
        { t: 'تُبلّغ بنقرة', d: 'يفتح واتساب والرسالة جاهزة: «جهازك جاهز»، فيأتي.' },
      ],
    },
    faq: {
      title: 'أسئلة شائعة',
      items: [
        { q: 'كم الثمن؟', a: 'التجربة مجانية دون بطاقة بنكية. بعدها اشتراك شهري أو سنوي، ويُعلمك به قبل أي قرار خلال التجربة.' },
        { q: 'من أي رقم تُرسل رسائل واتساب؟', a: 'من رقمك أنت. لا نرسل شيئاً مكانك: تُفتح الرسالة في واتساب لديك وتضغط إرسال.' },
        { q: 'هل يحتاج عملائي إلى تثبيت شيء؟', a: 'لا. يصلهم رابط يُفتح في المتصفح بالعربية أو الفرنسية.' },
        { q: 'ماذا لو توقفت عن الدفع؟', a: 'يتحول حسابك إلى القراءة فقط: تعرض وتطبع كل شيء. لا يُحذف شيء، ويعود كل شيء فور التسديد.' },
        { q: 'هل بياناتي محمية؟', a: 'كل ورشة ترى بياناتها فقط، والفصل يتم على مستوى قاعدة البيانات. وتؤخذ نسخ احتياطية مشفّرة كل ليلة.' },
      ],
    },
    final: {
      title: 'هل أنت مستعد لتتوقف عن الرد على المكالمة نفسها عشر مرات يومياً؟',
      sub: 'نفتح الدخول ورشة بعد ورشة خلال المرحلة التجريبية. اطلب دورك.',
      cta: 'اطلب الدخول',
      code: 'لدي رمز دعوة',
      contact: 'لطلب الدخول:',
    },
    footer: '© RepairDesk · صُمّم لورشات تونس',
    alt: { lamp: 'فني يصلح هاتفاً تحت مصباح الطاولة', board: 'يدان تحملان لوحة هاتف مفتوح', bench: 'طاولة إصلاح مع مجهر' },
  },

  en: {
    nav: { login: 'Sign in', cta: 'Request access' },
    hero: {
      eyebrow: 'For phone repair shops',
      a: 'Your customers stop calling.',
      b: 'They follow their repair.',
      sub: 'Every device gets its own record, a tracking link and a WhatsApp message already written. You repair; RepairDesk keeps your customers in the loop.',
      cta: 'Request access',
      code: 'I have an invitation code',
      note: 'French and Arabic · Free trial · Invitation only during the pilot',
    },
    pain: {
      title: 'A shop that runs well is a phone that does not ring for nothing.',
      sub: 'If one of these three moments sounds familiar, RepairDesk was built for you.',
      items: [
        { t: '“Is it ready?”', d: 'Ten calls a day with the same question, while you have a screen open under the microscope.' },
        { t: '“I never agreed to that price.”', d: 'The price changes after diagnosis and nothing is written down. You lose the customer or your margin.' },
        { t: '“The screen wasn’t scratched.”', d: 'With no photo at drop-off, it is your word against theirs.' },
      ],
    },
    features: {
      eyebrow: 'What you get',
      title: 'Everything the bench needs, nothing more.',
      items: [
        { icon: 'link', t: 'Tracking by link', d: 'The customer opens a link and sees where the repair stands. No app to install, no account to create.' },
        { icon: 'quote', t: 'Quotes approved remotely', d: 'Price changed? The customer accepts or declines on their page with their code. The answer is dated and kept.' },
        { icon: 'whatsapp', t: 'WhatsApp from your own number', d: 'The message is already written with the name, device and link. You only press Send.' },
        { icon: 'camera', t: 'Photos at drop-off', d: 'The device condition is photographed on arrival, so you are covered if there is a dispute.' },
        { icon: 'board', t: 'Live board', d: 'Received, diagnosed, waiting for a part, ready: the whole shop at a glance, on phone or PC.' },
        { icon: 'team', t: 'Team and permissions', d: 'Technicians, cashiers, manager: everyone sees what concerns them. Every action is logged.' },
      ],
    },
    steps: {
      eyebrow: 'Day to day',
      title: 'Three moves, from drop-off to pick-up.',
      items: [
        { t: 'You log the device', d: 'Name, number, problem, photos. Ten seconds at the counter.' },
        { t: 'You move the record forward', d: 'One click per stage. The customer sees progress on their link.' },
        { t: 'You notify in one click', d: 'WhatsApp opens with the message ready. “Your phone is ready”, and they come.' },
      ],
    },
    faq: {
      title: 'Frequently asked questions',
      items: [
        { q: 'How much does it cost?', a: 'The trial is free, no card needed. After that, a monthly or yearly subscription. You are told the price during the trial, before any decision.' },
        { q: 'Which number do WhatsApp messages come from?', a: 'Yours. We send nothing on your behalf: the message opens in your own WhatsApp and you press Send.' },
        { q: 'Do my customers have to install anything?', a: 'No. They get a link that opens in their browser, in French or Arabic.' },
        { q: 'What if I stop paying?', a: 'Your account turns read-only: you can still view and print everything. Nothing is deleted, and it all comes back as soon as you pay.' },
        { q: 'Is my data protected?', a: 'Each shop sees only its own data, separated at the database level. Encrypted backups run every night.' },
      ],
    },
    final: {
      title: 'Ready to stop answering the same call ten times a day?',
      sub: 'We open access shop by shop during the pilot. Ask for yours.',
      cta: 'Request access',
      code: 'I have an invitation code',
      contact: 'To request access:',
    },
    footer: '© RepairDesk · Built for repair shops in Tunisia',
    alt: { lamp: 'Technician repairing a phone under a bench lamp', board: 'Hands handling the board of an opened phone', bench: 'Repair bench with a microscope' },
  },
};
