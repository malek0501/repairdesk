import { Ban, CheckCircle2, Clock, Inbox, Package, PackageCheck, Search, Wrench, type LucideIcon } from 'lucide-react';

export const STATUS_ICON: Record<string, LucideIcon> = {
  received: Inbox,
  diagnosed: Search,
  awaiting_approval: Clock,
  awaiting_parts: Package,
  repairing: Wrench,
  ready: CheckCircle2,
  picked_up: PackageCheck,
  cancelled: Ban,
};

/** Status is always icon + text + colour, never colour alone (colour-blind friendly). */
export function StatusBadge({ status, label, className = '' }: { status: string; label: string; className?: string }) {
  const Icon = STATUS_ICON[status] ?? Inbox;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap ${className}`}
      style={{ background: `var(--st-${status}-bg)`, color: `var(--st-${status}-fg)` }}
    >
      <Icon aria-hidden className="size-3.5" strokeWidth={2.4} />
      {label}
    </span>
  );
}
