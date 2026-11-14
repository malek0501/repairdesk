'use client';

import { useEffect } from 'react';
import { writeCart } from '@/lib/cart';

/** Empties the shop's cart once the order went through (shown on the order page right after ordering). */
export function ClearCart({ slug }: { slug: string }) {
  useEffect(() => writeCart(slug, {}), [slug]);
  return null;
}
