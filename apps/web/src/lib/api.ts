import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { LOCALE_COOKIE } from './cookies';
import { DEFAULT_LOCALE, isLocale } from './i18n';
import { getAccessToken } from './session';

export const API_URL = process.env.API_URL ?? 'http://localhost:3001/api/v1';

/** The browser's real IP, set by the reverse proxy. Without it every user would share the web container's IP. */
async function clientIp(): Promise<Record<string, string>> {
  const xff = (await headers()).get('x-forwarded-for');
  return xff ? { 'X-Forwarded-For': xff } : {};
}

export class ApiError extends Error {
  constructor(public status: number, public body: { message?: string | string[]; code?: string; retryAfterSeconds?: number; errors?: Array<{ path: string; message: string }> } | null) {
    super(typeof body?.message === 'string' ? body.message : `API error ${status}`);
  }
}

/** Sends raw bytes (an image) to the API as the signed-in user. Throws ApiError on non-2xx. */
export async function apiUpload<T>(path: string, data: Blob, contentType: string): Promise<T> {
  const token = await getAccessToken();
  const res = await fetch(API_URL + path, {
    method: 'PUT',
    headers: { ...(await clientIp()), ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': contentType },
    body: data,
    cache: 'no-store',
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body);
  return body as T;
}

/** Authenticated call from server components / server actions. Throws ApiError on non-2xx. */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = await getAccessToken();
  const res = await fetch(API_URL + path, {
    method: init.method ?? 'GET',
    headers: {
      ...(await clientIp()),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  // An expired/revoked session anywhere sends the user through /logout (clears cookies) to the login page.
  if (res.status === 401) redirect('/logout');
  // The shop is read-only (subscription over): every blocked action lands on the page that explains it and lets the owner renew.
  if (res.status === 402) {
    const saved = (await cookies()).get(LOCALE_COOKIE)?.value;
    redirect(`/${saved && isLocale(saved) ? saved : DEFAULT_LOCALE}/billing?blocked=1`);
  }
  // The owner has not confirmed their email yet: everything except the code screen is locked.
  if (res.status === 403 && data?.code === 'email_not_verified') {
    const saved = (await cookies()).get(LOCALE_COOKIE)?.value;
    redirect(`/${saved && isLocale(saved) ? saved : DEFAULT_LOCALE}/verify-email`);
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

/** Unauthenticated call (login / register / refresh). */
export async function publicApi<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(API_URL + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await clientIp()) },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

export type AccessState = 'trial' | 'active' | 'past_due' | 'read_only' | 'suspended';

export interface Subscription {
  state: AccessState;
  readOnly: boolean;
  daysLeft: number;
  periodEnd: string;
  graceEnds: string | null;
  status: string;
  planCode: string | null;
}

export interface Invoice {
  id: string;
  number: string;
  plan_code: string;
  period_start: string;
  period_end: string;
  amount_millimes: number;
  method: string;
  paid_at: string;
}

export interface BillingOverview {
  subscription: Subscription;
  invoices: Invoice[];
  plans: Array<{ code: string; name: string; months: number; price_millimes: number }>;
  graceDays: number;
}

export interface WhatsappLinks {
  phone: string;
  valid: boolean;
  optedOut: boolean;
  links: Array<{ event: 'ticket_received' | 'awaiting_approval' | 'awaiting_parts' | 'ready' | 'pickup_reminder'; body: string; url: string }>;
}

/** Shop defaults for repairs: warranty after hand-back, and pick-up reminder days after "Ready". */
export interface RepairSettings {
  warrantyDays: number;
  reminderDays: number[];
  /** Days in the same stage before the board flags a repair as stuck (0 = off). */
  stuckDays: number;
  /** The shop's own common-issue buttons (empty = built-in list). */
  issues: string[];
  /** Minimum margin in % of the price (0 = no warning). */
  minMarginPct: number;
}

export const DEFAULT_REPAIRS: RepairSettings = { warrantyDays: 0, reminderDays: [], stuckDays: 0, issues: [], minMarginPct: 0 };

/** Optional modules the owner switched on. */
export interface Modules {
  stock: boolean;
  timer: boolean;
  publicPage: boolean;
  ai: boolean;
  /** Online orders from the shop's page (needs stock and publicPage). */
  orders: boolean;
}
export const NO_MODULES: Modules = { stock: false, timer: false, publicPage: false, ai: false, orders: false };

export type OrderStatus = 'new' | 'accepted' | 'rejected' | 'shipped' | 'delivered' | 'returned' | 'cancelled';

export interface OrderRow {
  id: string;
  number: number;
  status: OrderStatus;
  customer_name: string;
  customer_phone: string;
  region: string;
  city: string;
  total: number;
  items: number;
  carrier: string;
  tracking: string;
  created_at: string;
  updated_at: string;
}

export interface OrderDetail extends Omit<OrderRow, 'items'> {
  address: string;
  note: string;
  subtotal: number;
  delivery_fee: number;
  public_token: string;
  items: Array<{ id: string; part_id: string; name: string; variant_label: string | null; unit_price: number; quantity: number; stock: number }>;
  events: Array<{ id: string; type: string; from_status: string | null; to_status: string | null; note: string | null; created_at: string; actor_name: string | null }>;
  /** The same phone number's other orders in this shop. */
  history: { delivered: number; returned: number; rejected: number; total: number };
}

export interface OrderSummary {
  new: number;
  accepted: number;
  shipped: number;
}

export interface OrderSettings {
  deliveryFee: number;
  freeDeliveryFrom: number | null;
}

export interface PublicProduct {
  id: string;
  name: string;
  description: string;
  price: number;
  inStock: boolean;
  /** Upload time of its photo (null = no photo). */
  photo: number | null;
  /** Its colours, each with its own stock (empty = no colour to choose). */
  colors: PublicColor[];
}

export interface PublicColor {
  id: string;
  label: string;
  /** "#1e88e5", the swatch. */
  color: string | null;
  price: number;
  inStock: boolean;
  photo: number | null;
}

/** What a buyer sees from their order link. */
export interface PublicOrder {
  number: number;
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
  subtotal: number;
  deliveryFee: number;
  total: number;
  carrier: string;
  tracking: string;
  region: string;
  city: string;
  shopName: string;
  shopSlug: string | null;
  currency: string;
  whatsapp: string | null;
  template: ShopProfile['template'];
  accent: ShopProfile['accent'];
  items: Array<{ name: string; variant: string | null; unitPrice: number; quantity: number }>;
}

export interface Part {
  id: string;
  name: string;
  compatible: string;
  quality: 'original' | 'compatible';
  /** Purchase price (minor units); null for people who may not see costs. */
  cost_price: number | null;
  sell_price: number | null;
  supplier: string;
  supplier_phone: string | null;
  min_stock: number;
  stock: number;
  archived: boolean;
  /** Quantity repairs are waiting for. */
  waiting: number;
  low: boolean;
  /** Sold on the shop's page (orders module). */
  online: boolean;
  description: string;
  /** Upload time of its photo (null = no photo). */
  photo_version: number | null;
  /** A colour of an article: the article's id, the colour's name and swatch. */
  variant_of: string | null;
  variant_label: string | null;
  variant_color: string | null;
  /** An article whose stock is kept per colour. */
  has_variants: boolean;
}

export interface PartMove {
  id: string;
  delta: number;
  reason: 'initial' | 'import' | 'purchase' | 'adjust' | 'return' | 'used' | 'unused' | 'sold' | 'unsold';
  note: string;
  created_at: string;
  ticket_id: string | null;
  ticket_number: number | null;
  order_id: string | null;
  order_number: number | null;
  actor_name: string | null;
}

export interface TicketPart {
  id: string;
  part_id: string;
  name: string;
  quality: 'original' | 'compatible';
  quantity: number;
  status: 'used' | 'waiting';
  /** Null for people who may not see costs. */
  unit_cost: number | null;
  stock: number;
}

export interface ShoppingGroup {
  supplier: string;
  supplierPhone: string | null;
  items: Array<{ id: string; name: string; quality: string; stock: number; minStock: number; waiting: number; toOrder: number }>;
}

export interface PriceHint {
  count: number;
  median: number | null;
  min: number | null;
  max: number | null;
  medianHours: number | null;
}

export interface TimerInfo {
  totalMinutes: number;
  mySince: string | null;
  running: Array<{ name: string; since: string }>;
}

export interface MarginsReport {
  from: string;
  to: string;
  minMarginPct: number;
  totals: { repairs: number; revenue: number; partsCost: number; margin: number };
  byType: Array<{ kind: string; repairs: number; revenue: number; partsCost: number; margin: number }>;
  lowMargin: Array<{ id: string; number: number; device: string; price: number; partsCost: number }>;
}

export interface ShopProfile {
  slug: string | null;
  address: string;
  hours: string;
  about: string;
  whatsapp: string | null;
  mapsUrl: string | null;
  prices: Array<{ label: string; price: number }>;
  reviews: boolean;
  /** Look of the page, accent colour, and what each image place shows (one of our photos, none, or the shop's own). */
  template: 'atelier' | 'lumiere' | 'vitrine';
  accent: 'amber' | 'blue' | 'emerald' | 'rose' | 'violet';
  heroImage: SiteImageChoice;
  shopImage: SiteImageChoice;
  /** Upload time of the shop's own photo per place (absent = none uploaded). Set by the server only. */
  uploads?: Partial<Record<'hero' | 'shop', number>>;
}

export type SiteImageChoice = 'lamp' | 'bench' | 'board' | 'none' | 'upload';

export interface ReviewItem {
  id: string;
  rating: number;
  comment: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  ticket_number: number;
  ticket_id: string;
}

export interface PublicShop {
  name: string;
  slug: string;
  currency: string;
  locale: string;
  profile: Partial<Omit<ShopProfile, 'slug'>>;
  /** The shop's default warranty in days. */
  warrantyDays: number;
  /** Repairs handed back to customers (the page shows it from 20 on). */
  repairsDone: number;
  rating: number | null;
  reviewsCount: number;
  reviews: Array<{ rating: number; comment: string; month: string }>;
  /** The shop takes online orders (orders + stock modules on). */
  orders: boolean;
  orderSettings: Partial<OrderSettings>;
  products: PublicProduct[];
  /** ISO country code (TN: the governorate list is offered). */
  country: string;
}

export interface AiStatus {
  serverReady: boolean;
  enabled: boolean;
  usedThisMonth: number;
  monthlyLimit: number;
}

export interface Me {
  subscription: Subscription;
  user: { id: string; name: string; email: string; role: 'owner' | 'manager' | 'technician' | 'cashier'; emailVerified: boolean };
  shop: { id: string; name: string; country: string; currency: string; locale: string; timezone: string; phone: string | null };
}

export interface TicketCard {
  id: string;
  number: number;
  status: string;
  problem: string;
  estimate_amount: number | null;
  customer_name: string;
  customer_phone: string;
  brand: string;
  model: string;
  updated_at: string;
  promised_at: string | null;
  /** Days of warranty after hand-back (null for repairs made before warranties existed). */
  warranty_days: number | null;
  /** Last time it became Ready / was handed back (from the history). */
  ready_at: string | null;
  picked_up_at: string | null;
  /** Pick-up reminders opened in WhatsApp since it became Ready. */
  reminders_sent: number;
  /** When it entered its current stage. */
  status_at: string;
  /** Purchase cost of the parts taken from stock; null for people who may not see costs. */
  parts_cost: number | null;
  /** Parts the repair is still waiting for. */
  parts_waiting: number;
  quote_status: 'pending' | 'accepted' | 'declined' | 'withdrawn' | 'expired' | null;
  assigned_name: string | null;
}

export interface Board {
  columns: Record<string, { count: number; items: TicketCard[] }>;
}

export interface TicketEvent {
  id: string;
  type: string;
  from_status: string | null;
  to_status: string | null;
  note: string | null;
  actor_name: string | null;
  created_at: string;
}

export interface TicketDetail extends TicketCard {
  customer_id: string;
  imei: string | null;
  color: string | null;
  has_passcode: boolean;
  final_amount: number | null;
  public_token: string;
  assigned_to: string | null;
  created_at: string;
  events: TicketEvent[];
  quotes: Quote[];
}

export interface Quote {
  id: string;
  amount: number;
  previous_amount: number | null;
  reason: string;
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn' | 'expired';
  expires_at: string;
  created_at: string;
  decided_at: string | null;
  decided_via: 'link' | 'staff' | null;
  decision_note: string | null;
  created_by_name: string | null;
  decided_by_name: string | null;
}

export interface PhotoItem {
  id: string;
  kind: string;
  url: string;
  size_bytes: number | null;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  event: string;
  status: string;
  channel_used: string | null;
  body: string;
  last_error: string | null;
  created_at: string;
  sent_at: string | null;
}

export interface CustomerItem {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  notes: string | null;
  notify_opt_out: boolean;
  created_at: string;
}

export interface PublicTicket {
  number: number;
  status: string;
  brand: string;
  model: string;
  shop_name: string;
  promised_at: string | null;
  updated_at: string;
  /** Set once the device was handed back with a warranty. */
  warranty_until: string | null;
  /** The shop's public page, when it has one. */
  shop_slug: string | null;
  /** The repair is finished and has no review yet. */
  can_review: boolean;
  quote: PublicQuote | null;
}

export interface PublicQuote {
  amount: number;
  previousAmount: number | null;
  reason: string;
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn' | 'expired';
  expiresAt: string;
  decidedAt: string | null;
  locked: boolean;
  currency: string;
  timezone: string;
}

/** Authenticated raw fetch (PDF downloads). Redirects to /logout on 401. */
export async function apiRaw(path: string): Promise<Response> {
  const token = await getAccessToken();
  const res = await fetch(API_URL + path, {
    headers: { ...(await clientIp()), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    cache: 'no-store',
  });
  if (res.status === 401) redirect('/logout');
  return res;
}

/** Public (no login) GET. Returns null when the resource does not exist. */
export async function publicGet<T>(path: string): Promise<T | null> {
  const res = await fetch(API_URL + path, { headers: await clientIp(), cache: 'no-store' });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null));
  return (await res.json()) as T;
}

export interface NotifSettings {
  enabled: boolean;
  channels: Array<'whatsapp' | 'sms'>;
  dailyLimit: number;
}

export interface TemplateItem {
  event: string;
  locale: string;
  body: string;
  custom: boolean;
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'manager' | 'technician' | 'cashier';
  status: 'active' | 'disabled';
  created_at: string;
}

/** One row of the repair history (the list endpoint returns more fields than the board cards). */
export interface HistoryItem extends TicketCard {
  final_amount: number | null;
  created_at: string;
}
export interface HistoryPage {
  items: HistoryItem[];
  nextCursor: string | null;
}

export interface PerformanceReport {
  from: string;
  to: string;
  people: Array<{
    id: string; name: string; role: string; active: boolean; completed: number; diagnosed: number; avgHours: number | null; revenue: number;
    partsCost: number; margin: number; workedMinutes: number; openNow: number; lateNow: number;
  }>;
  totals: { completed: number; diagnosed: number; revenue: number; partsCost: number; avgHours: number | null };
}

export interface Assignee {
  id: string;
  name: string;
  role: string;
}
