import { z } from 'zod';

// ---------- Roles & permissions (single source of truth for API + web) ----------

export const ROLES = ['owner', 'manager', 'technician', 'cashier'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'customers:read',
  'customers:create',
  'customers:write',
  'tickets:read',
  'tickets:write',
  'tickets:delete',
  'payments:write',
  'reports:read',
  'users:manage',
  'notifications:manage',
  'billing:read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  manager: [
    'customers:read',
    'customers:create',
    'customers:write',
    'tickets:read',
    'tickets:write',
    'tickets:delete',
    'payments:write',
    'reports:read',
    'notifications:manage',
  ],
  // A technician who takes the orders at the counter must be able to register a new customer (but not edit or delete one).
  technician: ['customers:read', 'customers:create', 'tickets:read', 'tickets:write'],
  cashier: ['customers:read', 'customers:create', 'customers:write', 'tickets:read', 'payments:write'],
};

export function roleHasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

// ---------- Ticket state machine ----------

export const TICKET_STATUSES = [
  'received',
  'diagnosed',
  'awaiting_approval',
  'awaiting_parts',
  'repairing',
  'ready',
  'picked_up',
  'cancelled',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_TRANSITIONS: Record<TicketStatus, readonly TicketStatus[]> = {
  received: ['diagnosed', 'cancelled'],
  diagnosed: ['awaiting_approval', 'repairing', 'cancelled'],
  awaiting_approval: ['repairing', 'awaiting_parts', 'cancelled'],
  awaiting_parts: ['repairing', 'awaiting_approval', 'cancelled'],
  repairing: ['awaiting_parts', 'awaiting_approval', 'ready', 'cancelled'],
  ready: ['picked_up', 'repairing'],
  picked_up: [],
  cancelled: [],
};

export function canTransition(from: TicketStatus, to: TicketStatus): boolean {
  return TICKET_TRANSITIONS[from].includes(to);
}

// ---------- Validation schemas ----------

const email = z.string().trim().toLowerCase().email().max(254);
// Length check matters more than composition rules; argon2 handles the rest.
const password = z.string().min(10, 'Password must be at least 10 characters').max(128);
const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ]{6,20}$/, 'Invalid phone number')
  .transform((v) => v.replace(/ /g, ''));

/**
 * The shop owner's phone number, international format. Tunisian numbers (+216) must have exactly 8 digits and start
 * with 2-9; other countries are accepted in the general E.164 shape. Spaces, dots and dashes are ignored.
 */
export function isValidContactPhone(raw: string): boolean {
  const v = raw.replace(/[\s.-]/g, '');
  if (v.startsWith('+216')) return /^\+216[2-9][0-9]{7}$/.test(v);
  return /^\+[1-9][0-9]{6,14}$/.test(v);
}
export const contactPhone = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s.-]/g, ''))
  .refine(isValidContactPhone, 'Invalid phone number');

export const registerShopSchema = z.object({
  shopName: z.string().trim().min(2).max(100),
  country: z.string().trim().toUpperCase().length(2),
  currency: z.string().trim().toUpperCase().length(3),
  locale: z.enum(['fr', 'ar', 'en']).default('fr'),
  timezone: z.string().trim().min(1).max(64).default('UTC'),
  ownerName: z.string().trim().min(2).max(100),
  /** How the operator reaches the owner (WhatsApp / call). */
  ownerPhone: contactPhone,
  email,
  password,
  /** Required only when the server runs in invitation-only mode. */
  inviteCode: z.string().trim().max(64).optional(),
});
export type RegisterShopInput = z.infer<typeof registerShopSchema>;

export const shopPhoneSchema = z.object({ phone: contactPhone });

/** 6-digit code sent by email (verification / password reset). */
const emailCode = z.string().trim().regex(/^[0-9]{6}$/, 'Enter the 6-digit code');
export const verifyEmailSchema = z.object({ code: emailCode });
export const forgotPasswordSchema = z.object({ email });
export const resetWithCodeSchema = z.object({ email, code: emailCode, password });
export type ResetWithCodeInput = z.infer<typeof resetWithCodeSchema>;

export const loginSchema = z.object({ email, password: z.string().min(1).max(128) });
export type LoginInput = z.infer<typeof loginSchema>;

export const refreshSchema = z.object({ refreshToken: z.string().min(10).max(300) });

export const createUserSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email,
  password,
  role: z.enum(ROLES).refine((r) => r !== 'owner', 'Cannot create another owner'),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .object({
    role: z.enum(ROLES).refine((r) => r !== 'owner', 'Cannot make someone an owner').optional(),
    status: z.enum(['active', 'disabled']).optional(),
  })
  .refine((v) => v.role !== undefined || v.status !== undefined, 'Nothing to update');
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const resetPasswordSchema = z.object({ password });
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1).max(128), newPassword: password })
  .refine((v) => v.currentPassword !== v.newPassword, { message: 'New password must be different', path: ['newPassword'] });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const createCustomerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone,
  email: email.optional(),
  notes: z.string().trim().max(2000).optional(),
  notifyOptOut: z.boolean().optional(),
});
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;

export const updateCustomerSchema = createCustomerSchema.partial();
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;

const money = z.number().int().min(0).max(1_000_000_000_000);

export const createTicketSchema = z.object({
  customerId: z.string().uuid(),
  device: z.object({
    brand: z.string().trim().min(1).max(60),
    model: z.string().trim().min(1).max(100),
    imei: z.string().trim().regex(/^[0-9]{14,16}$/, 'IMEI must be 14-16 digits').optional(),
    color: z.string().trim().max(40).optional(),
  }),
  problem: z.string().trim().min(2).max(2000),
  estimateAmount: money.optional(),
  promisedAt: z.string().datetime().optional(),
  passcode: z.string().max(100).optional(),
  assignedTo: z.string().uuid().optional(),
});
export type CreateTicketInput = z.infer<typeof createTicketSchema>;

export const updateTicketSchema = z.object({
  problem: z.string().trim().min(2).max(2000).optional(),
  estimateAmount: money.nullable().optional(),
  finalAmount: money.nullable().optional(),
  promisedAt: z.string().datetime().nullable().optional(),
  assignedTo: z.string().uuid().nullable().optional(),
});
export type UpdateTicketInput = z.infer<typeof updateTicketSchema>;

export const changeStatusSchema = z.object({
  status: z.enum(TICKET_STATUSES),
  note: z.string().trim().max(500).optional(),
});
export type ChangeStatusInput = z.infer<typeof changeStatusSchema>;

export const PHOTO_KINDS = ['intake', 'before', 'after', 'other'] as const;
export const createPhotoSchema = z.object({ kind: z.enum(PHOTO_KINDS).default('intake') });
export type CreatePhotoInput = z.infer<typeof createPhotoSchema>;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const ticketListQuerySchema = z.object({
  status: z.enum(TICKET_STATUSES).optional(),
  /** open = still being handled, closed = picked up or cancelled (the history). */
  scope: z.enum(['all', 'open', 'closed']).default('all'),
  customerId: z.string().uuid().optional(),
  /** Free text: repair number, brand, model, IMEI, customer name or phone. */
  q: z.string().trim().max(100).optional(),
  /** Day the device was dropped off, in the shop's time zone (inclusive). */
  from: isoDay.optional(),
  to: isoDay.optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type TicketListQuery = z.infer<typeof ticketListQuerySchema>;

/** Technician performance report: days in the shop's time zone, inclusive. Default = the last 30 days. */
export const performanceQuerySchema = z.object({
  from: isoDay.optional(),
  to: isoDay.optional(),
  /** Shortcut for "the last N days up to `to`" (used when `from` is not given). */
  days: z.coerce.number().int().min(1).max(366).optional(),
});
export type PerformanceQuery = z.infer<typeof performanceQuerySchema>;

/** Shop setting: also assign new repairs to the owner/manager who registers them (technicians are always assigned to themselves). */
export const assignmentSettingsSchema = z.object({ autoCreator: z.boolean() });
export type AssignmentSettings = z.infer<typeof assignmentSettingsSchema>;

export const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

// ---------- Notifications ----------

export const NOTIFICATION_EVENTS = ['ticket_received', 'awaiting_approval', 'awaiting_parts', 'ready'] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];
export const NOTIFICATION_CHANNELS = ['whatsapp', 'sms'] as const;
export const TEMPLATE_VARIABLES = ['customer_name', 'ticket_number', 'device', 'shop_name', 'estimate', 'tracking_url'] as const;

export const notificationSettingsSchema = z.object({
  enabled: z.boolean(),
  channels: z.array(z.enum(NOTIFICATION_CHANNELS)).min(1).max(2).refine((c) => new Set(c).size === c.length, 'Duplicate channel'),
  dailyLimit: z.number().int().min(1).max(10000).default(200),
});
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;

export const updateTemplateSchema = z.object({
  body: z
    .string()
    .trim()
    .min(5)
    .max(600)
    .refine((b) => [...b.matchAll(/\{([a-z_]+)\}/g)].every((m) => (TEMPLATE_VARIABLES as readonly string[]).includes(m[1])), {
      message: `Unknown placeholder. Allowed: ${TEMPLATE_VARIABLES.join(', ')}`,
    }),
});

export const notificationListQuerySchema = z.object({
  ticketId: z.string().uuid().optional(),
  status: z.enum(['pending', 'sending', 'sent', 'failed', 'skipped']).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;

/** One definition of how an invitation code is read: case-insensitive, ignoring spaces and dashes (used by API and CLI). */
export const normalizeInviteCode = (raw: string) => raw.toUpperCase().replace(/[\s-]/g, '');

// ---------- Billing ----------

export const SUBSCRIPTION_STATUSES = ['trial', 'active', 'suspended', 'cancelled'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/**
 * What a shop can do right now. Computed (never stored) from the subscription row, so it cannot drift:
 *  - trial / active : normal use until the period ends
 *  - past_due       : period ended, still FULL access during the grace period (banner asks to pay)
 *  - read_only      : view, print and download only; nothing is ever deleted
 *  - suspended      : the operator stopped the account on purpose (also read-only)
 */
export type AccessState = 'trial' | 'active' | 'past_due' | 'read_only' | 'suspended';

export interface AccessInfo {
  state: AccessState;
  /** True when creating/changing data is refused. */
  readOnly: boolean;
  /** Whole days until the period ends (negative once it ended). */
  daysLeft: number;
  periodEnd: string;
  /** End of the grace period (the moment the shop turns read-only); null when there is no grace. */
  graceEnds: string | null;
}

export const DEFAULT_TRIAL_DAYS = 30;
export const DEFAULT_GRACE_DAYS = 14;
const DAY_MS = 86_400_000;

export function accessState(
  sub: { status: SubscriptionStatus; currentPeriodEnd: Date | string },
  graceDays: number,
  now: Date = new Date(),
): AccessInfo {
  const end = new Date(sub.currentPeriodEnd);
  const daysLeft = Math.ceil((end.getTime() - now.getTime()) / DAY_MS);
  const hasGrace = sub.status === 'trial' || sub.status === 'active';
  const graceEnd = hasGrace ? new Date(end.getTime() + graceDays * DAY_MS) : null;
  const base = { daysLeft, periodEnd: end.toISOString(), graceEnds: graceEnd?.toISOString() ?? null };

  if (sub.status === 'suspended') return { ...base, state: 'suspended', readOnly: true };
  if (end.getTime() >= now.getTime()) return { ...base, state: sub.status === 'trial' ? 'trial' : 'active', readOnly: false };
  if (graceEnd && graceEnd.getTime() >= now.getTime()) return { ...base, state: 'past_due', readOnly: false };
  return { ...base, state: 'read_only', readOnly: true };
}

export const PAYMENT_METHODS = ['cash', 'transfer', 'card', 'wallet', 'other'] as const;

// ---------- Operator console ----------

export const adminLoginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});
export type AdminLoginInput = z.infer<typeof adminLoginSchema>;

export const adminExtendSchema = z.object({ days: z.number().int().min(1).max(366), note: z.string().trim().max(200).default('') });
export const adminSuspendSchema = z.object({ suspend: z.boolean(), reason: z.string().trim().max(200).default('') });
export const adminPaymentSchema = z.object({
  plan: z.string().trim().min(1).max(30),
  /** Millimes; omitted = the plan's list price. */
  amountMillimes: z.number().int().min(0).max(100_000_000).optional(),
  method: z.enum(PAYMENT_METHODS),
  reference: z.string().trim().max(120).default(''),
  paidAt: z.string().datetime().optional(),
});
export const adminInviteSchema = z.object({
  note: z.string().trim().max(120).default(''),
  /** How long the invitation itself stays valid. */
  days: z.number().int().min(1).max(365).default(14),
  /** Free trial given to the shop that uses it; omitted = server default. */
  trialDays: z.number().int().min(1).max(365).nullish(),
  /** Days of full access after the period ends before read-only; omitted = server default, 0 = read-only right away. */
  graceDays: z.number().int().min(0).max(90).nullish(),
});
/** Change a shop's terms. trialDays = trial ends in N days from today (0 = now), only while on trial; null = unchanged. */
export const adminTermsSchema = z.object({
  trialDays: z.number().int().min(0).max(365).nullish(),
  graceDays: z.number().int().min(0).max(90).nullish(),
  note: z.string().trim().max(200).default(''),
});

// ---------- Quote approval ----------

export const QUOTE_VALID_DAYS = 7;
export const QUOTE_STATUSES = ['pending', 'accepted', 'declined', 'withdrawn', 'expired'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

/** Staff proposes a new price (e.g. 70 -> 100 TND) with the reason the customer will read. */
export const proposeQuoteSchema = z.object({ amount: money, reason: z.string().trim().max(300).default('') });
export type ProposeQuoteInput = z.infer<typeof proposeQuoteSchema>;

/** Staff records what the customer said by phone / in the shop. */
export const staffQuoteDecisionSchema = z.object({ accept: z.boolean(), note: z.string().trim().max(200).optional() });
export type StaffQuoteDecisionInput = z.infer<typeof staffQuoteDecisionSchema>;

/** The customer's answer from the tracking page, confirmed with the last 4 digits of their phone number. */
export const publicQuoteDecisionSchema = z.object({ code: z.string().trim().regex(/^[0-9]{4}$/, 'Enter the last 4 digits'), accept: z.boolean() });
export type PublicQuoteDecisionInput = z.infer<typeof publicQuoteDecisionSchema>;
