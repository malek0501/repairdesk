'use client';

import { AlertCircle, ArrowRight, Truck } from 'lucide-react';
import { useState, useTransition } from 'react';
import { moveOrderAction } from '@/app/actions/orders';
import type { OrderStatus } from '@/lib/api';
import type { Dict, Locale } from '@/lib/i18n';

/** What can be done next with an order (mirrors ORDER_TRANSITIONS on the server, which has the last word). */
const NEXT: Record<OrderStatus, OrderStatus[]> = {
  new: ['accepted', 'rejected'],
  accepted: ['shipped', 'cancelled'],
  shipped: ['delivered', 'returned'],
  rejected: [],
  delivered: [],
  returned: [],
  cancelled: [],
};
const PRIMARY: Partial<Record<OrderStatus, OrderStatus>> = { new: 'accepted', accepted: 'shipped', shipped: 'delivered' };

export function OrderActions({ orderId, status, locale, t, editable }: { orderId: string; status: OrderStatus; locale: Locale; t: Dict; editable: boolean }) {
  const o = t.orders;
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const [shipping, setShipping] = useState(false);
  const [carrier, setCarrier] = useState('');
  const [tracking, setTracking] = useState('');

  if (!editable || NEXT[status].length === 0) return null;

  const go = (to: OrderStatus, extra: { carrier?: string; tracking?: string; note?: string } = {}) => {
    if (to === 'cancelled' && !window.confirm(o.confirmCancel)) return;
    if (to === 'rejected' && !window.confirm(o.confirmReject)) return;
    start(async () => {
      setError('');
      const r = await moveOrderAction(locale, orderId, to, extra);
      if (r.error) setError(r.error);
      else setShipping(false);
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2.5">
        {NEXT[status].map((to) => {
          const primary = PRIMARY[status] === to;
          return (
            <button
              key={to}
              type="button"
              disabled={pending}
              onClick={() => (to === 'shipped' ? setShipping(true) : go(to))}
              className={`btn ${primary ? 'btn-primary w-full sm:w-auto' : 'btn-ghost'}`}
              style={!primary && ['rejected', 'cancelled', 'returned'].includes(to) ? { color: 'var(--danger)' } : undefined}
            >
              {to === 'shipped' && <Truck aria-hidden className="size-5" />}
              {o.actions[to]}
              {primary && to !== 'shipped' && <ArrowRight aria-hidden className="size-4 rtl:rotate-180" />}
            </button>
          );
        })}
      </div>
      {shipping && (
        <form
          className="grid gap-3 rounded-2xl p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          style={{ background: 'var(--surface-2)' }}
          onSubmit={(e) => {
            e.preventDefault();
            go('shipped', { carrier: carrier.trim(), ...(tracking.trim() ? { tracking: tracking.trim() } : {}) });
          }}
        >
          <div>
            <label htmlFor="ship-carrier" className="label">{o.carrier}</label>
            <input id="ship-carrier" required maxLength={60} value={carrier} onChange={(e) => setCarrier(e.target.value)} className="input" autoComplete="off" />
          </div>
          <div>
            <label htmlFor="ship-tracking" className="label">{o.tracking}</label>
            <input id="ship-tracking" maxLength={80} value={tracking} onChange={(e) => setTracking(e.target.value)} dir="ltr" className="input" autoComplete="off" />
          </div>
          <button type="submit" disabled={pending} className="btn btn-primary">{o.ship}</button>
        </form>
      )}
      {error && (
        <p role="alert" className="flex items-center gap-1.5 text-sm font-medium" style={{ color: 'var(--danger)' }}>
          <AlertCircle aria-hidden className="size-4" /> {error}
        </p>
      )}
    </div>
  );
}
