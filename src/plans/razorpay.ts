/** Paying with Razorpay: a Payment Link on Razorpay's own site, so no card number ever comes near this server. Read against razorpay.com/docs in December 2026. */
import { checkAsk, idOf, PayError, payPage, signed, talk } from './errors.ts';
import type { Notice, Provider } from './types.ts';

/** Razorpay wants at least 15 minutes and at most six months. */
const OPEN_FOR = 3600;
const LINK = /^plink_[A-Za-z0-9]{6,64}$/, PAYMENT = /^pay_[A-Za-z0-9]{6,64}$/;

export function razorpay(o: { keyId: string; keySecret: string; hookSecret: string; baseURL?: string }): Provider {
  const base = (o.baseURL ?? 'https://api.razorpay.com').replace(/\/+$/, '');
  const call = (path: string, body?: object) => talk({
    // There is no idempotency key here, so making a link is tried once. A second link for the same order is refused by Razorpay.
    who: 'Razorpay', url: base + path, secrets: [o.keyId, o.keySecret, o.hookSecret], twice: !body, body: body && JSON.stringify(body),
    headers: { authorization: `Basic ${Buffer.from(`${o.keyId}:${o.keySecret}`).toString('base64')}`, ...(body ? { 'content-type': 'application/json' } : {}) },
  });

  return {
    name: 'razorpay',

    // A Payment Link has no way to say where a buyer goes who changes their mind, so `cancel` is not used.
    async create({ order, title, amount, currency, back }) {
      checkAsk({ order, amount });
      const l = await call('/v1/payment_links/', {
        amount, currency, accept_partial: false, reference_id: order, description: title.slice(0, 2048),
        expire_by: Math.floor(Date.now() / 1000) + OPEN_FOR, callback_url: back, callback_method: 'get',
        notify: { sms: false, email: false }, reminder_enable: false,
      });
      const ref = idOf(l.id, LINK);
      if (!ref) throw new PayError('Razorpay has trouble right now. Try again in a minute.', null, 'no link id');
      return { ref, url: payPage('Razorpay', l.short_url, ['rzp.io', 'razorpay.com'], o.baseURL) };
    },

    async check(ref) {
      if (!LINK.test(ref)) throw new PayError('This payment is not known.');
      const l = await call(`/v1/payment_links/${encodeURIComponent(ref)}`);
      if (l.id !== ref) throw new PayError('Razorpay has trouble right now. Try again in a minute.', null, 'another link came back');
      const paid = l.status === 'paid' && Number.isSafeInteger(l.amount_paid) && l.amount_paid > 0 && l.amount_paid >= l.amount;
      // `payments` is null until somebody has paid.
      const payment = (Array.isArray(l.payments) ? l.payments : []).map((p: any) => idOf(p?.payment_id, PAYMENT)).find(Boolean) ?? null;
      return { paid, amount: Number.isSafeInteger(l.amount_paid) ? l.amount_paid : 0, currency: String(l.currency ?? '').toUpperCase(), order: String(l.reference_id ?? ''), payment };
    },

    /** Razorpay signs no time, so an old message can come again. That does no harm: it only says where to look. */
    notice(raw, header) {
      if (!signed(o.hookSecret, raw, [(header('x-razorpay-signature') ?? '').trim()])) return null;
      let e: any;
      try { e = JSON.parse(raw); } catch { return null; }
      if (typeof e?.event !== 'string' || !e.payload || typeof e.payload !== 'object') return null;
      return read(e.event, e.payload);
    },
  };
}

function read(event: string, has: any): Notice {
  if (event === 'payment_link.paid') { const ref = idOf(has.payment_link?.entity?.id, LINK); return ref ? { kind: 'checkout', ref } : { kind: 'other' }; }
  const p = has.payment?.entity, d = has.dispute?.entity;
  // `captured` is false when Razorpay itself returns a payment that never went through.
  const gone = ((event === 'refund.created' || event === 'refund.processed') && p?.captured !== false && (p?.refund_status === 'full' || (p?.amount > 0 && p.amount_refunded >= p.amount)))
    // In the `retrieval` phase a bank only asks a question. If the money goes after all, the dispute is lost.
    || (event === 'payment.dispute.created' && d?.phase !== 'retrieval')
    || event === 'payment.dispute.lost';
  const payment = gone ? idOf(p?.id ?? d?.payment_id ?? has.refund?.entity?.payment_id, PAYMENT) : null;
  return payment ? { kind: 'refunded', payment } : { kind: 'other' };
}
