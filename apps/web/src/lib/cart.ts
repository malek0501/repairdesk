/**
 * The buyer's cart for one shop, kept in this browser only (no account needed). Product ids and quantities only:
 * names and prices are always read again from the shop's catalog, and the server recomputes the total.
 */
export type Cart = Record<string, number>;

const key = (slug: string) => `rd-cart-${slug}`;
const EVENT = 'rd-cart';

export function readCart(slug: string): Cart {
  try {
    const raw = JSON.parse(localStorage.getItem(key(slug)) ?? '{}');
    const out: Cart = {};
    for (const [id, q] of Object.entries(raw)) if (/^[0-9a-f-]{36}$/i.test(id) && Number.isInteger(q) && (q as number) > 0) out[id] = Math.min(20, q as number);
    return out;
  } catch {
    return {}; // private mode, blocked storage…: an empty cart, the page still works
  }
}

export function writeCart(slug: string, cart: Cart) {
  try {
    if (Object.keys(cart).length) localStorage.setItem(key(slug), JSON.stringify(cart));
    else localStorage.removeItem(key(slug));
  } catch {
    // ignore: the cart then lives only on this page
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: slug }));
}

/** Calls back when the cart of this shop changes (another component, or another tab). Returns the unsubscribe. */
export function onCartChange(slug: string, cb: () => void) {
  const local = (e: Event) => (e as CustomEvent).detail === slug && cb();
  const other = (e: StorageEvent) => e.key === key(slug) && cb();
  window.addEventListener(EVENT, local);
  window.addEventListener('storage', other);
  return () => {
    window.removeEventListener(EVENT, local);
    window.removeEventListener('storage', other);
  };
}

export const cartCount = (cart: Cart) => Object.values(cart).reduce((n, q) => n + q, 0);
