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
  /** Edit the parts catalog, receive stock, see purchase prices and margins. */
  'stock:manage',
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
    'stock:manage',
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
  /** Days of warranty after the device is handed back; the shop's default when omitted. */
  warrantyDays: z.number().int().min(0).max(730).optional(),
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
  warrantyDays: z.number().int().min(0).max(730).optional(),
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

/**
 * Shop settings for repairs: default warranty (days after hand-back, 0 = none) and when to remind customers whose device
 * is ready but not collected (days after "Ready", e.g. [3, 7]; empty = no reminders).
 */
const repairSettingsFields = {
  warrantyDays: z.number().int().min(0).max(730),
  reminderDays: z
    .array(z.number().int().min(1).max(90))
    .max(3)
    .refine((d) => d.every((v, i) => i === 0 || v > d[i - 1]), 'Days must be increasing'),
  /** A repair that stays this many days in the same stage (not Ready) is flagged "stuck" on the board. 0 = off. */
  stuckDays: z.number().int().min(0).max(60),
  /** The shop's own "common issues" buttons on the new-repair form (empty = the built-in list). */
  issues: z.array(z.string().trim().min(1).max(40)).max(20),
  /** Warn when a repair's margin (price minus parts cost) is below this % of the price. 0 = off. */
  minMarginPct: z.number().int().min(0).max(90),
};
export const repairSettingsSchema = z.object(repairSettingsFields);
export type RepairSettings = z.infer<typeof repairSettingsSchema>;
export const DEFAULT_REPAIR_SETTINGS: RepairSettings = { warrantyDays: 30, reminderDays: [3, 7], stuckDays: 3, issues: [], minMarginPct: 0 };
/** Saving one part of the settings keeps the rest (the API merges with what is stored). No defaults here on purpose. */
export const updateRepairSettingsSchema = z.object(repairSettingsFields).partial();
export type UpdateRepairSettings = z.infer<typeof updateRepairSettingsSchema>;

// ---------- Optional modules (each switched on by the owner in Settings; nothing is required to start) ----------

export const MODULES = ['stock', 'timer', 'publicPage', 'ai', 'orders'] as const;
export type ModuleName = (typeof MODULES)[number];
/** Partial on purpose: switching one module on or off leaves the others as they are. */
export const modulesSchema = z.object({ stock: z.boolean(), timer: z.boolean(), publicPage: z.boolean(), ai: z.boolean(), orders: z.boolean() }).partial();
export type ModuleSettings = Required<z.infer<typeof modulesSchema>>;
export const DEFAULT_MODULES: ModuleSettings = { stock: false, timer: false, publicPage: false, ai: false, orders: false };

/** "What do we usually charge for this?": past repairs of the same model whose description starts like this issue. */
export const priceHintQuerySchema = z.object({
  model: z.string().trim().min(1).max(100),
  issue: z.string().trim().max(60).optional(),
});
export type PriceHintQuery = z.infer<typeof priceHintQuerySchema>;

// ---------- Parts & stock ----------

const phoneE164 = z.string().trim().regex(/^\+[1-9][0-9]{6,14}$/, 'Use the international format, e.g. +21612345678');
export const PART_QUALITIES = ['original', 'compatible'] as const;

/** "#1e88e5": the swatch shown for a colour. */
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Colour');

export const createPartSchema = z.object({
  name: z.string().trim().min(1).max(120),
  /** Free text: "iPhone 11, iPhone 11 Pro". */
  compatible: z.string().trim().max(300).default(''),
  quality: z.enum(PART_QUALITIES).default('compatible'),
  /** Purchase price, minor units. */
  costPrice: money.default(0),
  /** Usual selling price of the part (optional), minor units. */
  sellPrice: money.nullable().default(null),
  supplier: z.string().trim().max(120).default(''),
  supplierPhone: phoneE164.nullable().default(null),
  /** Alert when the stock falls to this level or below. */
  minStock: z.number().int().min(0).max(100000).default(1),
  /** Stock on hand when the part is created (later changes go through stock moves). */
  stock: z.number().int().min(0).max(100000).default(0),
});
export type CreatePartInput = z.infer<typeof createPartSchema>;

/**
 * Changes to a part: only the fields sent are changed. Written out WITHOUT defaults on purpose: with zod 4, `.partial()`
 * of a schema with defaults would fill them in, and archiving a part ({ archived: true }) would wipe its prices.
 */
export const updatePartSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    compatible: z.string().trim().max(300),
    quality: z.enum(PART_QUALITIES),
    costPrice: money,
    sellPrice: money.nullable(),
    supplier: z.string().trim().max(120),
    supplierPhone: phoneE164.nullable(),
    minStock: z.number().int().min(0).max(100000),
    archived: z.boolean(),
    /** Only for a colour of an article. */
    variantLabel: z.string().trim().min(1).max(40),
    variantColor: hexColor,
  })
  .partial();
export type UpdatePartInput = z.infer<typeof updatePartSchema>;

/**
 * A colour of an article (stock kept per colour). It copies the article's details; its selling price is the
 * article's unless one is given here.
 */
export const addColorSchema = z.object({
  label: z.string().trim().min(1).max(40),
  color: hexColor,
  stock: z.number().int().min(0).max(100000).default(0),
  sellPrice: money.nullable().default(null),
});
export type AddColorInput = z.infer<typeof addColorSchema>;

/** Stock received from a supplier (+), counted again (±) or returned to the supplier (−). */
export const stockMoveSchema = z.object({
  delta: z.number().int().min(-100000).max(100000).refine((d) => d !== 0, 'Cannot be 0'),
  reason: z.enum(['purchase', 'adjust', 'return']),
  note: z.string().trim().max(200).default(''),
});
export type StockMoveInput = z.infer<typeof stockMoveSchema>;

export const importPartsSchema = z.object({ parts: z.array(createPartSchema).min(1).max(500) });
export type ImportPartsInput = z.infer<typeof importPartsSchema>;

export const partListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  low: z.enum(['1', 'true']).optional(),
  archived: z.enum(['1', 'true']).optional(),
});
export type PartListQuery = z.infer<typeof partListQuerySchema>;

/** A part used on a repair. Taken from stock now if available, otherwise recorded as "waiting" for it. */
export const addTicketPartSchema = z.object({
  partId: z.string().uuid(),
  quantity: z.number().int().min(1).max(100).default(1),
});
export type AddTicketPartInput = z.infer<typeof addTicketPartSchema>;

// ---------- Online orders & delivery (module "orders": needs the stock and public page modules) ----------

/** A part shown in the shop's online catalog: its selling price is required, one photo at most. */
export const productOnlineSchema = z.object({
  online: z.boolean(),
  description: z.string().trim().max(300).optional(),
});
export type ProductOnlineInput = z.infer<typeof productOnlineSchema>;

/** Tunisia's 24 governorates, offered as a list when the shop is in Tunisia (free text elsewhere). */
export const TN_GOVERNORATES = [
  'Ariana', 'Béja', 'Ben Arous', 'Bizerte', 'Gabès', 'Gafsa', 'Jendouba', 'Kairouan', 'Kasserine', 'Kébili', 'Le Kef', 'Mahdia',
  'La Manouba', 'Médenine', 'Monastir', 'Nabeul', 'Sfax', 'Sidi Bouzid', 'Siliana', 'Sousse', 'Tataouine', 'Tozeur', 'Tunis', 'Zaghouan',
] as const;

/**
 * A customer's order from the shop's page. Prices are NEVER taken from here: the server reads them from the catalog.
 * Cash on delivery only for now. `website` is a trap field hidden from people: bots fill it, humans do not.
 */
export const placeOrderSchema = z.object({
  items: z
    .array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(20) }))
    .min(1)
    .max(20)
    .refine((items) => new Set(items.map((i) => i.productId)).size === items.length, 'Each product once'),
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().regex(/^\+?[0-9 .-]{8,20}$/, 'Phone number'),
  region: z.string().trim().min(2).max(60),
  city: z.string().trim().max(80).default(''),
  address: z.string().trim().min(5).max(300),
  note: z.string().trim().max(300).default(''),
  website: z.string().max(0).optional(),
});
export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;

export const ORDER_STATUSES = ['new', 'accepted', 'rejected', 'shipped', 'delivered', 'returned', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
/**
 * new → accepted (stock taken) | rejected
 * accepted → shipped (carrier + tracking) | cancelled (stock back)
 * shipped → delivered | returned (stock back)
 */
export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  new: ['accepted', 'rejected'],
  accepted: ['shipped', 'cancelled'],
  shipped: ['delivered', 'returned'],
  rejected: [],
  delivered: [],
  returned: [],
  cancelled: [],
};
export const canMoveOrder = (from: OrderStatus, to: OrderStatus) => ORDER_TRANSITIONS[from].includes(to);

export const orderStatusChangeSchema = z
  .object({
    status: z.enum(ORDER_STATUSES),
    note: z.string().trim().max(300).optional(),
    /** Delivery company and its tracking number, when shipping. */
    carrier: z.string().trim().max(60).optional(),
    tracking: z.string().trim().max(80).optional(),
  })
  .refine((v) => v.status !== 'shipped' || (v.carrier && v.carrier.length > 0), { message: 'Carrier required to ship', path: ['carrier'] });
export type OrderStatusChange = z.infer<typeof orderStatusChangeSchema>;

export const orderListQuerySchema = z.object({
  status: z.enum([...ORDER_STATUSES, 'open'] as [string, ...string[]]).optional(),
  q: z.string().trim().max(100).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export type OrderListQuery = z.infer<typeof orderListQuerySchema>;

/** Delivery terms shown to customers: a flat fee, free from an order amount (optional). Minor units. */
export const orderSettingsSchema = z.object({
  deliveryFee: money,
  freeDeliveryFrom: money.nullable(),
});
export type OrderSettings = z.infer<typeof orderSettingsSchema>;
export const DEFAULT_ORDER_SETTINGS: OrderSettings = { deliveryFee: 7000, freeDeliveryFrom: null };

// ---------- Public shop page & reviews ----------

export const SITE_TEMPLATES = ['atelier', 'lumiere', 'vitrine'] as const;
export type SiteTemplate = (typeof SITE_TEMPLATES)[number];
export const SITE_ACCENTS = ['amber', 'blue', 'emerald', 'rose', 'violet'] as const;
export type SiteAccent = (typeof SITE_ACCENTS)[number];
/** Our own workshop photos, "none", or the shop's uploaded photo for that place. */
export const SITE_IMAGE_CHOICES = ['lamp', 'bench', 'board', 'none', 'upload'] as const;
export type SiteImageChoice = (typeof SITE_IMAGE_CHOICES)[number];

export const shopProfileSchema = z.object({
  /** Web address of the page: /s/<slug>. Lowercase letters, digits and dashes. */
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/, '3-40 characters: a-z, 0-9 and -'),
  address: z.string().trim().max(200).default(''),
  hours: z.string().trim().max(300).default(''),
  about: z.string().trim().max(500).default(''),
  whatsapp: phoneE164.nullable().default(null),
  mapsUrl: z.string().trim().url().max(500).refine((u) => /^https:\/\//.test(u), 'https only').nullable().default(null),
  /** Indicative prices: "Écran iPhone 11" → 120 TND. */
  prices: z.array(z.object({ label: z.string().trim().min(1).max(80), price: money })).max(30).default([]),
  /** Show approved customer reviews on the page. */
  reviews: z.boolean().default(true),
  /** Look of the page: the owner picks the one that suits the shop. */
  template: z.enum(SITE_TEMPLATES).default('atelier'),
  /** Accent colour of buttons and highlights. */
  accent: z.enum(SITE_ACCENTS).default('amber'),
  /** Each image place on the page shows ONE picture: one of ours, none, or the single photo the shop uploaded for it. */
  heroImage: z.enum(SITE_IMAGE_CHOICES).default('lamp'),
  shopImage: z.enum(SITE_IMAGE_CHOICES).default('board'),
});

/** The image places of the shop's page; each holds at most one uploaded photo (replacing it overwrites it). */
export const SITE_IMAGE_SLOTS = ['hero', 'shop'] as const;
export type SiteImageSlot = (typeof SITE_IMAGE_SLOTS)[number];
export type ShopProfile = z.infer<typeof shopProfileSchema>;

/** The customer rates a finished repair from its tracking page (one review per repair, moderated by the shop). */
export const publicReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).default(''),
});
export type PublicReviewInput = z.infer<typeof publicReviewSchema>;

export const moderateReviewSchema = z.object({ status: z.enum(['approved', 'rejected']) });

// ---------- AI assistant (optional module, each call logged, monthly cap per shop) ----------

/** Draft an answer to a customer's message from the repair's real data; staff review it before sending. */
export const aiReplySchema = z.object({ message: z.string().trim().min(1).max(1000) });
export type AiReplyInput = z.infer<typeof aiReplySchema>;

export const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

// ---------- Notifications ----------

/** `pickup_reminder` is never sent on a status change: staff send it (WhatsApp link) when a ready device is not collected. */
export const NOTIFICATION_EVENTS = ['ticket_received', 'awaiting_approval', 'awaiting_parts', 'ready', 'pickup_reminder'] as const;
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
