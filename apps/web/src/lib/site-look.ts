import type { ShopProfile, SiteImageChoice } from './api';

/** Our own workshop photos, offered for every image place of a shop's page. */
export const STOCK_PHOTOS = {
  lamp: { src: '/photos/bench-lamp.jpg', w: 1100, h: 1467 },
  bench: { src: '/photos/bench-microscope.jpg', w: 1500, h: 1000 },
  board: { src: '/photos/board-hands.jpg', w: 1000, h: 1777 },
} as const;
export type StockPhoto = keyof typeof STOCK_PHOTOS;

/**
 * Accent colours. `bg` fills buttons (always with the dark `ink` text on it, readable on every accent), `strong` is the
 * darker shade used for text on light backgrounds (prices, links) so it stays readable there too.
 */
export const ACCENTS = {
  amber: { bg: '#ffb547', ink: '#1a1200', strong: '#b45309' },
  blue: { bg: '#60a5fa', ink: '#061a33', strong: '#1d4ed8' },
  emerald: { bg: '#34d399', ink: '#04261a', strong: '#047857' },
  rose: { bg: '#fb7185', ink: '#2a0610', strong: '#be123c' },
  violet: { bg: '#a78bfa', ink: '#1b0b3a', strong: '#6d28d9' },
} as const;
export type Accent = keyof typeof ACCENTS;

export type SiteImage = { src: string; w: number; h: number } | null;

/**
 * What an image place shows: one of our photos, nothing, or the shop's uploaded photo (served by the web app with its
 * upload time in the address, so a replaced photo is never shown from an old cache). Falls back to `fallback` when the
 * shop chose "my photo" but has none (deleted).
 */
export function siteImage(
  choice: SiteImageChoice | undefined,
  slot: 'hero' | 'shop',
  opts: { locale: string; slug: string | null; uploads?: ShopProfile['uploads']; fallback: StockPhoto },
): SiteImage {
  if (choice === 'none') return null;
  if (choice === 'upload') {
    const v = opts.uploads?.[slot];
    if (v && opts.slug) return { src: `/${opts.locale}/s/${opts.slug}/img/${slot}?v=${v}`, w: 1600, h: 1200 };
    return STOCK_PHOTOS[opts.fallback];
  }
  return STOCK_PHOTOS[(choice as StockPhoto) ?? opts.fallback] ?? STOCK_PHOTOS[opts.fallback];
}
