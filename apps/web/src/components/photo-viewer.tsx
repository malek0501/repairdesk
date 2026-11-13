'use client';

import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { AnimatePresence, motion, type PanInfo } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fill, type Dict } from '@/lib/i18n';

const SWIPE_PX = 70;
const SWIPE_VELOCITY = 450;

/**
 * Full-screen photo viewer, rendered on <body> (a portal) so it covers the whole screen and not just the ticket card.
 * Swipe (touch), arrow buttons, keyboard arrows and thumbnails move between the ticket's photos; Escape, the X or a tap
 * on the dark background closes it. Mirrors in Arabic: "next" is on the left.
 */
export function PhotoViewer({ urls, start, t, onClose }: { urls: string[]; start: number; t: Dict; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const [dir, setDir] = useState(0); // -1 previous, 1 next: drives the slide direction
  const closeBtn = useRef<HTMLButtonElement>(null);
  const rtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
  const count = urls.length;

  const dragged = useRef(false); // a swipe must not also count as a "tap on the background" (which closes)

  const go = useCallback(
    (step: number) => {
      const n = index + step;
      if (n < 0 || n >= count) return;
      setDir(step);
      setIndex(n);
    },
    [count, index],
  );

  // Once while open: no page scroll behind, focus on the close button, focus back on the thumbnail when closed.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const prevFocus = document.activeElement as HTMLElement | null;
    closeBtn.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') go(rtl ? -1 : 1);
      else if (e.key === 'ArrowLeft') go(rtl ? 1 : -1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, onClose, rtl]);

  const onDragEnd = (_: unknown, info: PanInfo) => {
    setTimeout(() => (dragged.current = false), 0);
    const swipe = Math.abs(info.offset.x) > SWIPE_PX || Math.abs(info.velocity.x) > SWIPE_VELOCITY;
    if (!swipe) return;
    const towardsStart = info.offset.x > 0; // finger moved right
    go(towardsStart !== rtl ? -1 : 1);
  };

  // Slide in from the side the next photo comes from (flipped in Arabic).
  const offset = (d: number) => (rtl ? -d : d) * 60;

  return createPortal(
    <motion.div
      className="fixed inset-0 z-[100] flex flex-col bg-black text-white"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-label={fill(t.detail.photoCount, { n: index + 1, total: count })}
    >
      <div className="flex items-center justify-between gap-3 px-4 pb-2" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}>
        <p className="text-sm font-semibold tabular-nums opacity-80" aria-live="polite" dir="ltr">
          {index + 1} / {count}
        </p>
        <button ref={closeBtn} type="button" aria-label={t.detail.closePhoto} onClick={onClose} className="grid size-12 place-items-center rounded-full bg-white/15 transition-colors hover:bg-white/25">
          <X aria-hidden className="size-6" />
        </button>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden" onClick={() => !dragged.current && onClose()}>
        <AnimatePresence initial={false} custom={dir} mode="popLayout">
          <motion.div
            key={index}
            custom={dir}
            // flex (not grid): the image's max-h-full needs a parent with a definite height, or tall photos overflow
            className="absolute inset-0 flex items-center justify-center px-2 py-2 sm:px-16"
            initial={{ x: offset(dir), opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: offset(-dir), opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 36 }}
            drag={count > 1 ? 'x' : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.6}
            onDragStart={() => (dragged.current = true)}
            onDragEnd={onDragEnd}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={urls[index]}
              alt=""
              draggable={false}
              onClick={(e) => e.stopPropagation()}
              onDragStart={(e) => e.preventDefault()}
              className="max-h-full max-w-full select-none rounded-xl object-contain shadow-2xl"
            />
          </motion.div>
        </AnimatePresence>

        {count > 1 && (
          <>
            <NavButton side="start" label={t.detail.prevPhoto} disabled={index === 0} onClick={() => go(-1)} />
            <NavButton side="end" label={t.detail.nextPhoto} disabled={index === count - 1} onClick={() => go(1)} />
          </>
        )}
      </div>

      {count > 1 && (
        <ul className="flex justify-center gap-2 overflow-x-auto px-4 pt-3 [scrollbar-width:none]" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
          {urls.map((u, i) => (
            <li key={u} className="shrink-0">
              <button
                type="button"
                aria-label={fill(t.detail.photoCount, { n: i + 1, total: count })}
                aria-current={i === index ? 'true' : undefined}
                onClick={() => {
                  setDir(i > index ? 1 : -1);
                  setIndex(i);
                }}
                className={`block size-14 overflow-hidden rounded-lg transition-opacity ${i === index ? 'opacity-100 ring-2 ring-white' : 'opacity-50 hover:opacity-80'}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={u} alt="" loading="lazy" className="size-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </motion.div>,
    document.body,
  );
}

function NavButton({ side, label, disabled, onClick }: { side: 'start' | 'end'; label: string; disabled: boolean; onClick: () => void }) {
  const Icon = side === 'start' ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`absolute top-1/2 hidden size-12 -translate-y-1/2 place-items-center rounded-full bg-white/15 transition-colors hover:bg-white/25 disabled:opacity-0 sm:grid ${side === 'start' ? 'start-3' : 'end-3'}`}
    >
      <Icon aria-hidden className="size-7 rtl:-scale-x-100" />
    </button>
  );
}
