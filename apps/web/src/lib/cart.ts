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

/** Something that can go in the cart: an article without colours, or one colour of an article. */
export interface Sellable {
  id: string;
  name: string;
  /** The colour's name, null for an article without colours. */
  color: string | null;
  swatch: string | null;
  price: number;
  inStock: boolean;
}

/** Everything a buyer can put in the cart, by id (an article with colours is bought colour by colour). */
export function sellables(products: Array<{ id: string; name: string; price: number; inStock: boolean; colors?: Array<{ id: string; label: string; color: string | null; price: number; inStock: boolean }> }>) {
  const m = new Map<string, Sellable>();
  for (const p of products) {
    if (p.colors?.length) for (const c of p.colors) m.set(c.id, { id: c.id, name: p.name, color: c.label, swatch: c.color, price: c.price, inStock: c.inStock });
    else m.set(p.id, { id: p.id, name: p.name, color: null, swatch: null, price: p.price, inStock: p.inStock });
  }
  return m;
}
