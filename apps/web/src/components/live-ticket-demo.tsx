'use client';

import { Check, MessageCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { Dict, Locale } from '@/lib/i18n';
import { StatusBadge } from './status-badge';

const STAGES = ['received', 'diagnosed', 'repairing', 'ready'] as const;

const COPY: Record<Locale, { device: string; problem: string; via: string; messages: string[] }> = {
  fr: {
    device: 'iPhone 13',
    problem: 'Écran cassé après une chute',
    via: 'Message envoyé au client',
    messages: [
      'Bonjour Karim, nous avons bien reçu votre iPhone 13. Suivez la réparation ici.',
      'Bonne nouvelle : le diagnostic est terminé. Seul l’écran est à remplacer.',
      'Votre iPhone 13 est en cours de réparation.',
      'Votre iPhone 13 est prêt ! Vous pouvez venir le récupérer.',
    ],
  },
  en: {
    device: 'iPhone 13',
    problem: 'Cracked screen after a drop',
    via: 'Message sent to customer',
    messages: [
      'Hi Karim, we received your iPhone 13. Follow the repair here.',
      'Good news: diagnosis is done. Only the screen needs replacing.',
      'Your iPhone 13 is being repaired right now.',
      'Your iPhone 13 is ready! You can pick it up.',
    ],
  },
  ar: {
    device: 'iPhone 13',
    problem: 'شاشة مكسورة بعد سقوط',
    via: 'رسالة أُرسلت إلى العميل',
    messages: [
      'مرحباً كريم، استلمنا جهازك iPhone 13. تابع الإصلاح من هنا.',
      'خبر سار: انتهى التشخيص، الشاشة فقط تحتاج إلى استبدال.',
      'جهازك iPhone 13 قيد الإصلاح الآن.',
      'جهازك iPhone 13 جاهز! يمكنك استلامه.',
    ],
  },
};

/**
 * The sign-in page's signature: a ticket that walks through the repair stages on its own and shows the
 * message the customer receives at each step. It explains the whole product in a few seconds.
 * `light`: drawn for a light background (a shop page in the Lumière style), in the shop's accent colour.
 */
export function LiveTicketDemo({ locale, t, light }: { locale: Locale; t: Dict; light?: { accent: string; strong: string } }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setI((v) => (v + 1) % STAGES.length), 2600);
    return () => clearInterval(id);
  }, []);
  const c = COPY[locale];
  const stage = STAGES[i];

  return (
    <div className="relative w-full max-w-md" aria-hidden>
      {/* The ticket */}
      <motion.div
        className={`rounded-3xl border p-5 shadow-2xl backdrop-blur-xl ${light ? 'border-[var(--border)] bg-[var(--surface)]' : 'border-white/20 bg-white/[0.12]'}`}
        animate={{ y: [0, -6, 0] }}
        transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
      >
        <div className="flex items-center justify-between">
          <span className={`rounded-lg px-2.5 py-1 text-xs font-bold tracking-wide tabular-nums ${light ? '' : 'bg-white/15 text-white'}`} style={light ? { background: `color-mix(in srgb, ${light.accent} 22%, transparent)`, color: light.strong } : undefined}>#1042</span>
          <div className="h-7">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={stage}
                initial={{ opacity: 0, y: 8, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.9 }}
                transition={{ duration: 0.22 }}
              >
                <StatusBadge status={stage} label={t.status[stage]} />
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        <p className={`font-display mt-4 text-2xl font-semibold tracking-tight ${light ? 'text-fg' : 'text-white'}`}>{c.device}</p>
        <p className={`mt-1 text-sm ${light ? 'text-muted' : 'text-white/70'}`}>{c.problem}</p>

        <div className="mt-5 flex gap-1.5">
          {STAGES.map((s, idx) => (
            <div key={s} className="h-1.5 flex-1 overflow-hidden rounded-full" style={{ background: light ? 'var(--surface-2)' : 'rgb(255 255 255 / 0.15)' }}>
              <motion.div
                className="h-full rounded-full"
                style={{ background: light ? light.accent : 'linear-gradient(90deg,#7dd3fc,#a5b4fc)', originX: 0 }}
                initial={false}
                animate={{ scaleX: idx <= i ? 1 : 0 }}
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
          ))}
        </div>
      </motion.div>

      {/* The message the customer gets */}
      <div className="mt-4 ps-6">
        <p className={`mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide ${light ? 'text-muted' : 'text-white/60'}`}>
          <Check className="size-3.5" /> {c.via}
        </p>
        <div className="relative min-h-[5.5rem]">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={i}
              className={`rounded-2xl rounded-ss-md bg-white px-4 py-3 text-[0.95rem] leading-snug text-slate-800 shadow-xl ${light ? 'ring-1 ring-black/5' : ''}`}
              initial={{ opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.28 }}
            >
              <span className="mb-1 flex items-center gap-1.5 text-xs font-bold text-emerald-600">
                <MessageCircle className="size-3.5" /> WhatsApp
              </span>
              {c.messages[i]}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
