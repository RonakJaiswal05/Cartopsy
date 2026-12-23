/**
 * Answers like Stripe and Razorpay do, for the few calls we make, and refuses what they would refuse.
 * No keys and no internet needed. A test says what the buyer did (`pay`, `refund`), and `message` is the signed webhook for it.
 */
import { createHmac, randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

type Side = 'stripe' | 'razorpay';
export interface FakeCheckout { side: Side; ref: string; order: string; title: string; amount: number; currency: string; url: string; back: string; cancel: string | null; paid: number; refunded: number; payment: string | null; /** Stripe: the buyer is done, the bank is not. */ waiting: boolean }
/** What a webhook can be about. `asked` is a bank that only has a question. */
export type Happening = 'paid' | 'paid-later' | 'refunded' | 'disputed' | 'asked' | 'withdrawn';

export const STRIPE = { key: 'sk_test_fakeStripeKey0123456789', hookSecret: 'whsec_fakeStripeHook0123456789' };
export const RAZORPAY = { keyId: 'rzp_test_fakeKeyId01234', keySecret: 'fakeRazorpaySecret012345', hookSecret: 'fake-razorpay-hook-secret' };

const hmac = (secret: string, text: string) => createHmac('sha256', secret).update(text).digest('hex');
export const sign = {
  /** `at` is in seconds. Several secrets give several v1 values, as while one is being replaced. */
  stripe: (raw: string, at = Math.floor(Date.now() / 1000), secrets = [STRIPE.hookSecret]): Record<string, string> => ({ 'stripe-signature': [`t=${at}`, ...secrets.map((s) => `v1=${hmac(s, `${at}.${raw}`)}`), `v0=${'0'.repeat(64)}`, 'secret=whsec_****abcd', 'payload=a25aefc6'].join(',') }),
  razorpay: (raw: string, secret = RAZORPAY.hookSecret): Record<string, string> => ({ 'x-razorpay-signature': hmac(secret, raw), 'x-razorpay-event-id': randomBytes(7).toString('hex') }),
};

const FORM = new Set(['mode', 'client_reference_id', 'success_url', 'cancel_url', 'expires_at', 'payment_intent_data[description]', 'line_items[0][quantity]', 'line_items[0][price_data][currency]', 'line_items[0][price_data][unit_amount]', 'line_items[0][price_data][product_data][name]']);
const LINK = new Set(['amount', 'currency', 'accept_partial', 'reference_id', 'description', 'expire_by', 'callback_url', 'callback_method', 'notify', 'reminder_enable']);
const CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD'];
const web = (s: unknown) => { try { return /^https?:$/.test(new URL(String(s)).protocol); } catch { return false; } };
const id = (n = 7) => randomBytes(n).toString('hex');

export async function fakePay() {
  const checkouts = new Map<string, FakeCheckout>(), asked: { method: string; path: string; headers: http.IncomingHttpHeaders; body: string }[] = [];
  const once = new Map<string, { body: string; answer: object }>();
  /** The next answers, in place of the real ones: a status with a body, no answer at all, or a dropped line. */
  const next: { status?: number; body?: string; headers?: Record<string, string>; hang?: boolean; drop?: boolean }[] = [];
  let url = '';

  const session = (c: FakeCheckout) => ({ id: c.ref, object: 'checkout.session', mode: 'payment', status: c.paid || c.waiting ? 'complete' : 'open', payment_status: c.paid ? 'paid' : 'unpaid', amount_total: c.amount, currency: c.currency.toLowerCase(), client_reference_id: c.order, payment_intent: c.payment, url: c.paid || c.waiting ? null : c.url });
  const link = (c: FakeCheckout) => ({ id: c.ref, accept_partial: false, amount: c.amount, amount_paid: c.paid, currency: c.currency, reference_id: c.order, description: c.title, short_url: c.url, status: c.paid >= c.amount ? 'paid' : c.paid ? 'partially_paid' : 'created', payments: c.payment ? [{ amount: c.paid, created_at: 1, method: 'card', payment_id: c.payment, status: 'captured' }] : null });

  function stripeSide(req: http.IncomingMessage, path: string, raw: string): [number, object] {
    const no = (status: number, message: string, code = 'parameter_invalid'): [number, object] => [status, { error: { type: 'invalid_request_error', code, message } }];
    if (req.headers.authorization !== `Bearer ${STRIPE.key}`) return no(401, `Invalid API Key provided: ${req.headers.authorization?.slice(7)}`, 'api_key_invalid');
    if (!/^\d{4}-\d\d-\d\d\.[a-z]+$/.test(String(req.headers['stripe-version']))) return no(400, 'Invalid Stripe API version');
    if (req.method === 'GET') { const c = checkouts.get(decodeURIComponent(path.slice('/v1/checkout/sessions/'.length))); return c?.side === 'stripe' ? [200, session(c)] : no(404, 'No such checkout.session', 'resource_missing'); }
    if (path !== '/v1/checkout/sessions' || req.headers['content-type'] !== 'application/x-www-form-urlencoded') return no(404, 'Unrecognized request URL');
    const key = String(req.headers['idempotency-key'] ?? ''), before = once.get(key);
    if (before) return before.body === raw ? [200, before.answer] : [400, { error: { type: 'idempotency_error', message: 'Keys for idempotent requests can only be used with the same parameters they were first used with.' } }];
    const f = Object.fromEntries(new URLSearchParams(raw)), left = Number(f.expires_at) - Date.now() / 1000;
    const odd = Object.keys(f).find((k) => !FORM.has(k)); if (odd) return no(400, `Received unknown parameter: ${odd}`, 'parameter_unknown');
    const amount = Number(f['line_items[0][price_data][unit_amount]']), currency = f['line_items[0][price_data][currency]'], title = f['line_items[0][price_data][product_data][name]'];
    if (f.mode !== 'payment' || f['line_items[0][quantity]'] !== '1' || !title || !Number.isInteger(amount) || amount < 50) return no(400, 'Invalid line_items');
    if (currency !== currency?.toLowerCase() || !CURRENCIES.includes(currency.toUpperCase())) return no(400, 'Invalid currency');
    if (!f.client_reference_id || f.client_reference_id.length > 200) return no(400, 'Invalid client_reference_id');
    if (!web(f.success_url) || !web(f.cancel_url)) return no(400, 'Not a valid URL', 'url_invalid');
    if (!(left >= 1790 && left <= 86_400)) return no(400, 'expires_at must be between 30 minutes and 24 hours from now');
    const ref = `cs_test_a1${id(20)}`;
    checkouts.set(ref, { side: 'stripe', ref, order: f.client_reference_id, title, amount, currency: currency.toUpperCase(), url: `${url}/c/pay/${ref}#fid`, back: f.success_url, cancel: f.cancel_url, paid: 0, refunded: 0, payment: null, waiting: false });
    const answer = session(checkouts.get(ref)!); if (key) once.set(key, { body: raw, answer });
    return [200, answer];
  }

  function razorpaySide(req: http.IncomingMessage, path: string, raw: string): [number, object] {
    const no = (status: number, description: string): [number, object] => [status, { error: { code: 'BAD_REQUEST_ERROR', description, source: 'NA', step: 'NA', reason: 'NA', metadata: {} } }];
    if (req.headers.authorization !== `Basic ${Buffer.from(`${RAZORPAY.keyId}:${RAZORPAY.keySecret}`).toString('base64')}`) return no(401, 'The api key provided is invalid');
    if (req.method === 'GET') { const c = checkouts.get(decodeURIComponent(path.slice('/v1/payment_links/'.length))); return c?.side === 'razorpay' ? [200, link(c)] : no(400, 'The id provided does not exist'); }
    if (path.replace(/\/$/, '') !== '/v1/payment_links' || !/^application\/json/.test(req.headers['content-type'] ?? '')) return no(404, 'The requested URL was not found on the server.');
    const b = JSON.parse(raw), left = b.expire_by - Date.now() / 1000;
    if (Object.keys(b).some((k) => !LINK.has(k))) return no(400, 'extra fields sent');
    if (!Number.isInteger(b.amount) || b.amount < 100) return no(400, 'amount: amount should be minimum 100 for INR.');
    if (!CURRENCIES.includes(b.currency)) return no(400, 'currency: wrong input field');
    if (typeof b.reference_id !== 'string' || b.reference_id.length > 40) return no(400, 'reference_id: the length must be no more than 40.');
    if ([...checkouts.values()].some((c) => c.side === 'razorpay' && c.order === b.reference_id)) return no(400, 'payment link creation with reference ID already attempted');
    if (!Number.isInteger(b.expire_by) || !(left >= 900 && left < 180 * 86_400)) return no(400, 'timestamp must be atleast 15 minutes in future');
    if (!web(b.callback_url) || b.callback_method !== 'get') return no(400, 'callback_method: must be a valid value.');
    if (b.accept_partial !== false) return no(400, 'This stand-in only makes links that are paid in one go.');
    const ref = `plink_${id()}`;
    checkouts.set(ref, { side: 'razorpay', ref, order: b.reference_id, title: b.description, amount: b.amount, currency: b.currency, url: `${url}/rzp/${ref.slice(6)}`, back: b.callback_url, cancel: null, paid: 0, refunded: 0, payment: null, waiting: false });
    return [200, link(checkouts.get(ref)!)];
  }

  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const path = req.url ?? '/'; asked.push({ method: req.method ?? '', path, headers: req.headers, body: raw });
    const n = next.shift();
    if (n?.hang) return;
    if (n?.drop) return void req.socket.destroy();
    if (n) return void res.writeHead(n.status ?? 200, { 'content-type': 'application/json', ...n.headers }).end(n.body ?? '{}');
    const [status, body] = path.startsWith('/v1/checkout/') ? stripeSide(req, path, raw) : path.startsWith('/v1/payment_links') ? razorpaySide(req, path, raw) : [404, { error: { message: 'no' } }] as [number, object];
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const get = (ref: string) => { const c = checkouts.get(ref); if (!c) throw new Error(`No checkout ${ref}`); return c; };
  return {
    url, asked, checkouts, next,
    /** Ready to hand to stripe() and razorpay(). */
    stripe: { ...STRIPE, baseURL: url }, razorpay: { ...RAZORPAY, baseURL: url },
    /** The buyer pays, all of it or (Razorpay) a part. `waiting` is a bank transfer that is still on its way (Stripe). */
    pay(ref: string, o: { amount?: number; waiting?: boolean } = {}) { const c = get(ref); c.payment ??= c.side === 'stripe' ? `pi_3${id(12)}` : `pay_${id()}`; c.waiting = !!o.waiting; c.paid = o.waiting ? 0 : o.amount ?? c.amount; return c; },
    refund(ref: string, amount?: number) { const c = get(ref); c.refunded = amount ?? c.paid; return c; },
    /** The webhook as it arrives: the exact body and its headers. */
    message(ref: string, what: Happening, at?: number): { raw: string; headers: Record<string, string> } {
      const c = get(ref), all = c.refunded >= c.paid;
      if (c.side === 'stripe') {
        const charge = { id: 'ch_3fake', object: 'charge', amount: c.amount, amount_refunded: c.refunded, refunded: all, payment_intent: c.payment };
        const dispute = { id: 'du_1fake', object: 'dispute', amount: c.amount, charge: 'ch_3fake', payment_intent: c.payment, status: what === 'asked' ? 'warning_needs_response' : 'needs_response' };
        const [type, object] = ({ paid: ['checkout.session.completed', session(c)], 'paid-later': ['checkout.session.async_payment_succeeded', session(c)], refunded: ['charge.refunded', charge], disputed: ['charge.dispute.created', dispute], asked: ['charge.dispute.created', dispute], withdrawn: ['charge.dispute.funds_withdrawn', dispute] } as const)[what];
        const raw = JSON.stringify({ id: `evt_1${id()}`, object: 'event', api_version: '2026-12-16.endive', created: Math.floor(Date.now() / 1000), livemode: false, type, data: { object } }, null, 2);
        return { raw, headers: sign.stripe(raw, at) };
      }
      const payment = { entity: { id: c.payment, entity: 'payment', amount: c.paid, currency: c.currency, status: all && c.refunded ? 'refunded' : 'captured', captured: true, amount_refunded: c.refunded, refund_status: !c.refunded ? null : all ? 'full' : 'partial' } };
      const dispute = { entity: { id: 'disp_fake', entity: 'dispute', payment_id: c.payment, amount: c.paid, status: what === 'withdrawn' ? 'lost' : 'open', phase: what === 'asked' ? 'retrieval' : 'chargeback' } };
      const [event, payload] = ({ paid: ['payment_link.paid', { payment_link: { entity: link(c) }, payment }], 'paid-later': ['payment_link.paid', { payment_link: { entity: link(c) }, payment }], refunded: ['refund.processed', { refund: { entity: { id: 'rfnd_fake', entity: 'refund', amount: c.refunded, payment_id: c.payment } }, payment }], disputed: ['payment.dispute.created', { payment, dispute }], asked: ['payment.dispute.created', { payment, dispute }], withdrawn: ['payment.dispute.lost', { payment, dispute }] } as const)[what];
      const raw = JSON.stringify({ entity: 'event', account_id: 'acc_fake', event, contains: Object.keys(payload), payload, created_at: Math.floor(Date.now() / 1000) });
      return { raw, headers: sign.razorpay(raw) };
    },
    close: () => { server.closeAllConnections(); server.close(); },
  };
}
