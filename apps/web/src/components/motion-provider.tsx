'use client';

import { MotionConfig } from 'motion/react';

/** One place to tune the feel of every animation. `reducedMotion="user"` honours the OS accessibility setting. */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.9 }}>
      {children}
    </MotionConfig>
  );
}
