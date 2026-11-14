import { Ban, BellRing, CheckCircle2, PackageCheck, Truck, Undo2, XCircle, type LucideIcon } from 'lucide-react';

/** Order status: icon + text + colour (reusing the repair status palette), never colour alone. */
const LOOK: Record<string, { Icon: LucideIcon; tone: string }> = {
  new: { Icon: BellRing, tone: 'awaiting_approval' },
  accepted: { Icon: CheckCircle2, tone: 'received' },
  shipped: { Icon: Truck, tone: 'repairing' },
  delivered: { Icon: PackageCheck, tone: 'ready' },
  returned: { Icon: Undo2, tone: 'picked_up' },
  rejected: { Icon: Ban, tone: 'cancelled' },
  cancelled: { Icon: XCircle, tone: 'cancelled' },
};

export function OrderStatusBadge({ status, label }: { status: string; label: string }) {
  const { Icon, tone } = LOOK[status] ?? LOOK.new;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap" style={{ background: `var(--st-${tone}-bg)`, color: `var(--st-${tone}-fg)` }}>
      <Icon aria-hidden className="size-3.5" strokeWidth={2.4} />
      {label}
    </span>
  );
}
