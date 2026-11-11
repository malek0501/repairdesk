'use client';

import { motion } from 'motion/react';

/** Fades and lifts its content into place the first time it scrolls into view (the OS "reduce motion" setting is honoured by MotionProvider). */
export function Reveal({ children, delay = 0, className, as = 'div' }: { children: React.ReactNode; delay?: number; className?: string; as?: 'div' | 'li' }) {
  const M = as === 'li' ? motion.li : motion.div;
  return (
    <M
      className={className}
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.25, margin: '0px 0px -8% 0px' }}
      transition={{ duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </M>
  );
}

/** A photo that drifts slightly slower than the page for a sense of depth. */
export function Float({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <motion.div className={className} animate={{ y: [0, -8, 0] }} transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}>
      {children}
    </motion.div>
  );
}
