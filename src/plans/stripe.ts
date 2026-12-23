/** Paying with Stripe: a Checkout page on Stripe's own site, so no card number ever comes near this server. Read against docs.stripe.com in December 2026. */
import { checkAsk, idOf, PayError, payPage, signed, talk } from './errors.ts';
import type { Notice, Provider } from './types.ts';

/** Fixed, so a newer default on the account cannot change the answers under us. */
const VERSION = '2026-12-16.endive';
/** Stripe allows 30 minutes to 24 hours. */
const OPEN_FOR = 3600;
const TOLERANCE = 300;
const SESSION = /^cs_\w{8,250}$/, PAYMENT = /^pi_\w{8,250}$/;

export function stripe(o: { key: string; hookSecret: string; baseURL?: string }): Provider {
  const base = (o.baseURL ?? 'https://api.stripe.com').replace(/\/+$/, '');
  const call = (path: string, form?: Record<string, string>, once?: string) => talk({
    who: 'Stripe', url: base + path, secrets: [o.key, o.hookSecret], twice: true, body: form && new URLSearchParams(form).toString(),
    headers: { authorization: `Bearer ${o.key}`, 'stripe-version': VERSION, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...(once ? { 'idempotency-key': once } : {}) },
  });

  return {
    name: 'stripe',

    async create({ order, title, amount, currency, back, cancel }) {
      checkAsk({ order, amount });
      const s = await call('/v1/checkout/sessions', {
        mode: 'payment', client_reference_id: order, success_url: back, cancel_url: cancel,
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': currency.toLowerCase(),
        'line_items[0][price_data][unit_amount]': String(amount),
        'line_items[0][price_data][product_data][name]': title,
        // Accounts in India must describe what they sell abroad, or the payment fails.
        'payment_intent_data[description]': title,
        expires_at: String(Math.floor(Date.now() / 1000) + OPEN_FOR),
      }, `order-${order}`);
      const ref = idOf(s.id, SESSION);
      if (!ref) throw new PayError('Stripe has trouble right now. Try again in a minute.', null, 'no session id');
      return { ref, url: payPage('Stripe', s.url, ['stripe.com'], o.baseURL) };
    },

    async check(ref) {
      if (!SESSION.test(ref)) throw new PayError('This payment is not known.');
      const s = await call(`/v1/checkout/sessions/${encodeURIComponent(ref)}`);
      if (s.id !== ref) throw new PayError('Stripe has trouble right now. Try again in a minute.', null, 'another session came back');
      // A session can be complete while a bank transfer is still on its way. Only `paid` means the money is there.
      const paid = s.status === 'complete' && s.payment_status === 'paid' && Number.isSafeInteger(s.amount_total) && s.amount_total > 0;
      return { paid, amount: paid ? s.amount_total : 0, currency: String(s.currency ?? '').toUpperCase(), order: String(s.client_reference_id ?? ''), payment: idOf(s.payment_intent?.id ?? s.payment_intent, PAYMENT) };
    },

    /** `now` is in milliseconds, like Date.now(). */
    notice(raw, header, now = Date.now()) {
      const entries = (header('stripe-signature') ?? '').split(',').map((e) => { const i = e.indexOf('='); return [e.slice(0, Math.max(i, 0)).trim(), e.slice(i + 1).trim()]; });
      // While a secret is being replaced there is one v1 for each. v0 is for sandboxes and proves nothing.
      const t = entries.find(([k]) => k === 't')?.[1] ?? '', v1 = entries.filter(([k]) => k === 'v1').map(([, v]) => v);
      if (!/^\d{1,12}$/.test(t) || !signed(o.hookSecret, `${t}.${raw}`, v1)) return null;
      // Too old may be a replay. Too far ahead means a wrong clock, and would stay valid for too long.
      if (Math.abs(now / 1000 - Number(t)) > TOLERANCE) return null;
      let e: any;
      try { e = JSON.parse(raw); } catch { return null; }
      const it = e?.data?.object;
      if (typeof e?.type !== 'string' || !it || typeof it !== 'object') return null;
      return read(e.type, it);
    },
  };
}

function read(type: string, it: any): Notice {
  if (type === 'checkout.session.completed' || type === 'checkout.session.async_payment_succeeded') { const ref = idOf(it.id, SESSION); return ref ? { kind: 'checkout', ref } : { kind: 'other' }; }
  const gone = (type === 'charge.refunded' && it.refunded === true)
    // A bank that only asks a question (warning_...) has taken nothing yet. If it becomes a dispute, the money is withdrawn.
    || (type === 'charge.dispute.created' && !String(it.status).startsWith('warning_'))
    || type === 'charge.dispute.funds_withdrawn';
  const payment = gone ? idOf(it.payment_intent?.id ?? it.payment_intent, PAYMENT) : null;
  return payment ? { kind: 'refunded', payment } : { kind: 'other' };
}
