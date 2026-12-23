/**
 * What the parts of the paid side agree on. Free visitors get the built-in
 * checks. Claude only runs for the owner, or for a credit somebody has paid for.
 */
export interface Pack { id: 'starter' | 'agency'; name: string; /** Hundredths of the currency. */ price: number; credits: number; features: Feature[]; /** Shops that are checked again every week. */ watches: number }
export type Currency = 'USD' | 'EUR' | 'GBP' | 'INR' | 'CAD' | 'AUD';
/** Questions to Claude that come with one paid audit. */
export const QUESTIONS = 10;
/** Shops a visitor may have checked for free in a day. */
export const FREE_A_DAY = 3;
/** Findings a free visitor sees in full. Of the others only the title and the weight leave the server. */
export const FREE_FIXES = 3;
/** How long what comes with a pack lasts, counted from the last purchase. Credits do not run out. */
export const TERM_DAYS = 365;
/** What a pack opens besides its credits. Checked on the server, never only on the screen. */
export type Feature = 'compare' | 'studio' | 'tests' | 'reports' | 'clients';

/** GET /api/plans */
export interface PlansView { packs: Pack[]; currency: Currency; /** Null when nobody can pay here yet. */ payments: ProviderName | null; claude: boolean; freeADay: number; freeFixes: number; termDays: number; questions: number }
/** GET /api/wallet answers { wallet: WalletView | null }. A wallet belongs to an access code, not to a person. */
export interface WalletView { credits: number; /** All credits it ever got. */ granted: number; features: Feature[]; watches: number; /** When the features end, or null when it has none. */ until: number | null; /** What it paid for, newest first. */ audits: { id: string; host: string; name: string; at: number; status: 'waiting' | 'running' | 'done' | 'failed' }[] }
/** GET /api/orders/:id, asked again and again after paying. */
export interface OrderView { status: 'open' | 'paid' | 'refunded'; pack: Pack['id']; credits: number }
/** GET /api/sales, for the owner only. */
export interface SalesView {
  today: { spent: number; limit: number };
  wallets: { id: string; /** Last four signs of the code. */ hint: string; note: string; credits: number; granted: number; pack: Pack['id']; off: boolean; created: number; audits: number; cost: number }[];
  orders: { id: string; pack: string; price: number; currency: Currency; status: 'open' | 'paid' | 'refunded'; created: number }[];
}

export type ProviderName = 'stripe' | 'razorpay';
/** What a provider says about one checkout, asked directly from the provider. Amounts are in hundredths. */
export interface Checkout { paid: boolean; amount: number; currency: string; /** Our order id, as the provider returned it. */ order: string; /** The provider's id of the payment, which refunds refer to. */ payment: string | null }
/** A message from the provider only says where to look. The truth is then fetched with `check`. */
export type Notice = { kind: 'checkout'; ref: string } | { kind: 'refunded'; payment: string } | { kind: 'other' };
export interface Provider {
  name: ProviderName;
  create(o: { order: string; title: string; amount: number; currency: Currency; back: string; cancel: string }): Promise<{ ref: string; url: string }>;
  check(ref: string): Promise<Checkout>;
  /** Null when the signature is wrong, too old or missing. `raw` is the body exactly as it arrived. */
  notice(raw: string, header: (name: string) => string | undefined, now?: number): Notice | null;
}
