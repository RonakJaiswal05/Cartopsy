/** Stripe and Razorpay, with a stand-in for both that refuses what they would refuse. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PayError } from '../src/plans/errors.ts';
import { razorpay } from '../src/plans/razorpay.ts';
import { stripe } from '../src/plans/stripe.ts';
import type { Provider } from '../src/plans/types.ts';
import { fakePay, RAZORPAY, sign, STRIPE } from './helpers/fake-pay.ts';

let fake: Awaited<ReturnType<typeof fakePay>>;
beforeAll(async () => { fake = await fakePay(); });
afterAll(() => fake.close());
beforeEach(() => { fake.asked.length = 0; fake.next.length = 0; });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

let n = 0;
const ask = (o = {}) => ({ order: `order_${++n}-x`, title: 'Agency: 20 audits & reports', amount: 2900, currency: 'USD' as const, back: 'https://shop.example/plans/done?order=1', cancel: 'https://shop.example/plans', ...o });
const reader = (h: Record<string, string>) => (name: string) => h[name.toLowerCase()];
const tell = (p: Provider, m: { raw: string; headers: Record<string, string> }, now?: number) => p.notice(m.raw, reader(m.headers), now);
const failure = async (p: Promise<unknown>) => { try { await p; } catch (e) { return e as PayError; } throw new Error('It should have failed.'); };
const SECRETS = [...Object.values(STRIPE), ...Object.values(RAZORPAY), Buffer.from(`${RAZORPAY.keyId}:${RAZORPAY.keySecret}`).toString('base64')];

describe.each(['stripe', 'razorpay'] as const)('%s', (name) => {
  let p: Provider;
  const make = (o = {}) => (name === 'stripe' ? stripe({ ...fake.stripe, ...o }) : razorpay({ ...fake.razorpay, ...o }));
  beforeAll(() => { p = make(); });

  it('sells one thing, and only calls it paid when the provider says so', async () => {
    const a = ask(), { ref, url } = await p.create(a), c = fake.checkouts.get(ref)!;
    expect(p.name).toBe(name); expect(url).toBe(c.url);
    expect(c).toMatchObject({ order: a.order, title: a.title, amount: 2900, currency: 'USD', back: a.back });
    expect(await p.check(ref)).toEqual({ paid: false, amount: 0, currency: 'USD', order: a.order, payment: null });
    fake.pay(ref);
    expect(await p.check(ref)).toEqual({ paid: true, amount: 2900, currency: 'USD', order: a.order, payment: c.payment });
    expect(tell(p, fake.message(ref, 'paid'))).toEqual({ kind: 'checkout', ref });
  });

  it.each(['USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD'] as const)('sells in %s', async (currency) => {
    const { ref } = await p.create(ask({ currency })); fake.pay(ref);
    expect(await p.check(ref)).toMatchObject({ paid: true, currency });
  });

  it('takes a sale back after a full refund or a dispute, not after a part refund or a question', async () => {
    const { ref } = await p.create(ask()); fake.pay(ref);
    const { payment } = await p.check(ref), gone = { kind: 'refunded', payment };
    fake.refund(ref, 500); expect(tell(p, fake.message(ref, 'refunded'))).toEqual({ kind: 'other' });
    fake.refund(ref); expect(tell(p, fake.message(ref, 'refunded'))).toEqual(gone);
    expect(tell(p, fake.message(ref, 'disputed'))).toEqual(gone);
    expect(tell(p, fake.message(ref, 'asked'))).toEqual({ kind: 'other' });
    expect(tell(p, fake.message(ref, 'withdrawn'))).toEqual(gone);
  });

  it('believes no message that is not signed, and never throws over one', async () => {
    const { ref } = await p.create(ask()); fake.pay(ref);
    const m = fake.message(ref, 'paid'), head = Object.keys(m.headers)[0], put = (v: string) => p.notice(m.raw, reader({ [head]: v }));
    expect(p.notice(m.raw, () => undefined)).toBeNull();
    expect(p.notice(`${m.raw} `, reader(m.headers))).toBeNull();
    expect(p.notice('', reader(m.headers))).toBeNull();
    const at = Math.floor(Date.now() / 1000);
    for (const v of ['', ',', '=', ',,=,=', 't', `t=${at}`, `t=${at},v1`, `t=${at},v1=`, `t=${at},v1=zz`, `t=${at},v1=${'0'.repeat(64)}`, `t=,v1=${'0'.repeat(64)}`, 'é'.repeat(64), '0'.repeat(63), '0'.repeat(64), 'a'.repeat(20_000)]) expect(put(v)).toBeNull();
    // Without a secret an empty key would do for anybody.
    const open = make({ hookSecret: '' });
    expect(open.notice(m.raw, reader(name === 'stripe' ? sign.stripe(m.raw, undefined, ['']) : sign.razorpay(m.raw, '')))).toBeNull();
  });

  it('gets through well signed nonsense', () => {
    const seal = (raw: string) => p.notice(raw, reader(name === 'stripe' ? sign.stripe(raw) : sign.razorpay(raw)));
    for (const raw of ['', '{', 'null', '1', '"x"', '[]', '{}', '{"type":1,"event":1}', '{"type":"checkout.session.completed","data":null}', '{"event":"payment_link.paid","payload":null}']) expect(seal(raw)).toBeNull();
    for (const type of ['checkout.session.completed', 'charge.refunded', 'charge.dispute.created', 'something.new']) for (const object of [{}, { id: '../x', refunded: true, payment_intent: 'ch_1' }]) if (name === 'stripe') expect(seal(JSON.stringify({ type, data: { object } }))).toEqual({ kind: 'other' });
    for (const event of ['payment_link.paid', 'refund.processed', 'payment.dispute.created', 'something.new']) for (const payload of [{}, { payment_link: { entity: { id: '../x' } }, payment: { entity: { id: 7, refund_status: 'full' } } }]) if (name === 'razorpay') expect(seal(JSON.stringify({ event, payload }))).toEqual({ kind: 'other' });
  });

  it('asks only about ids that look right', async () => {
    for (const ref of ['', 'x', '../balance', 'cs_test_a1/../../balance', 'plink_abcdefg?x=1', 'plink_abcdefg\n']) expect(await failure(p.check(ref))).toBeInstanceOf(PayError);
    expect(fake.asked).toHaveLength(0);
    expect(await failure(p.check(name === 'stripe' ? 'cs_test_unknown123' : 'plink_unknown1234567'))).toBeInstanceOf(PayError);
  });

  it('sends nobody to a page that is not the provider\'s', async () => {
    const id = name === 'stripe' ? 'cs_test_a1b2c3d4e5' : 'plink_Abcdefghij1234', field = name === 'stripe' ? 'url' : 'short_url', home = name === 'stripe' ? 'https://checkout.stripe.com/c/pay/x#y' : 'https://rzp.io/rzp/abc';
    const real = make({ baseURL: undefined });
    const answer = (url: unknown, q = real) => { vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ id, [field]: url }))); return q.create(ask()); };
    expect(await answer(home)).toEqual({ ref: id, url: home });
    for (const bad of [null, '', 'javascript:alert(1)', home.replace('https', 'http'), home.replace('https://', 'https://a@'), home.replace(/(\.com|\.io)/, '$1.evil.example'), 'https://evil-stripe.com/x', 'https://evilrzp.io/x', 'https://evil.example/', fake.url]) expect(await failure(answer(bad))).toBeInstanceOf(PayError);
    expect(await failure(answer('https://evil.example/', p))).toBeInstanceOf(PayError);
  });

  it('keeps its keys to itself, whatever goes wrong', async () => {
    const all = SECRETS.join(' '), quiet = (['log', 'warn', 'error', 'info'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    const { ref } = await p.create(ask());
    const wrong = name === 'stripe' ? stripe({ ...fake.stripe, key: 'sk_test_wrongKey123456' }) : razorpay({ ...fake.razorpay, keySecret: 'wrongSecret123456' });
    // A key with a line break in it makes fetch throw an error that quotes the key.
    const broken = name === 'stripe' ? stripe({ ...fake.stripe, key: `${STRIPE.key}\nx` }) : razorpay({ ...fake.razorpay, baseURL: `http://${RAZORPAY.keyId}:x@127.0.0.1:1` });
    const errors = [await failure(wrong.check(ref)), await failure(broken.check(ref))];
    expect(errors[0].message).toMatch(/owner/);
    for (const [status, body] of [[400, JSON.stringify({ error: { message: all, description: all } })], [500, 'oops'], [429, '{}'], [200, 'not json'], [200, 'null'], [200, '{"id":"another"}'], [200, `"${'x'.repeat(600_000)}"`]] as const) { fake.next.push({ status, body }); errors.push(await failure(p.check(ref))); }
    fake.next.push({ status: 302, body: '', headers: { location: 'https://evil.example/' } }, { status: 302, body: '', headers: { location: 'https://evil.example/' } }); errors.push(await failure(p.check(ref)));
    for (const e of errors) { expect(e).toBeInstanceOf(PayError); expect(e.cause).toBeUndefined(); for (const s of [...SECRETS, 'wrongKey', 'wrongSecret']) expect(`${e.message} ${e.detail} ${e.stack} ${JSON.stringify(e)}`).not.toContain(s); }
    for (const q of quiet) expect(q).not.toHaveBeenCalled();
  });

  it('tells the owner why a request was refused, and stops waiting after 15 seconds', async () => {
    const { ref } = await p.create(ask());
    fake.next.push({ status: 400, body: JSON.stringify({ error: { message: 'Amount too small', description: 'Amount too small' } }) });
    expect(await failure(p.check(ref))).toMatchObject({ status: 400, detail: '400 Amount too small' });
    const real = AbortSignal.timeout.bind(AbortSignal), waits = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => real(50));
    fake.asked.length = 0; fake.next.push({ hang: true });
    expect(await failure(p.check(ref))).toMatchObject({ detail: 'timeout' });
    expect(waits).toHaveBeenCalledWith(15_000); expect(fake.asked).toHaveLength(1);
  });

  it('refuses our own mistakes before anything is sent', async () => {
    for (const o of [{ order: '' }, { order: 'a b' }, { order: 'x'.repeat(41) }, { amount: 0 }, { amount: -1 }, { amount: 9.5 }, { amount: NaN }]) await failure(p.create(ask(o)));
    expect(fake.asked).toHaveLength(0);
  });
});

describe('only Stripe', () => {
  const p = () => stripe(fake.stripe);

  it('waits for a bank transfer that is still on its way', async () => {
    const { ref } = await p().create(ask()); fake.pay(ref, { waiting: true });
    expect(tell(p(), fake.message(ref, 'paid'))).toEqual({ kind: 'checkout', ref });
    expect(await p().check(ref)).toMatchObject({ paid: false, amount: 0 });
    fake.pay(ref);
    expect(tell(p(), fake.message(ref, 'paid-later'))).toEqual({ kind: 'checkout', ref });
    expect(await p().check(ref)).toMatchObject({ paid: true, amount: 2900 });
  });

  it('takes a message for five minutes, both ways', async () => {
    const { ref } = await p().create(ask()); fake.pay(ref);
    const at = 1_800_000_000, m = fake.message(ref, 'paid', at);
    for (const off of [-300, 0, 300]) expect(tell(p(), m, (at + off) * 1000)).toEqual({ kind: 'checkout', ref });
    for (const off of [-301, 301]) expect(tell(p(), m, (at + off) * 1000)).toBeNull();
    // The time is signed too, so nobody can freshen an old message.
    expect(p().notice(m.raw, reader({ 'stripe-signature': m.headers['stripe-signature'].replace(`t=${at}`, `t=${at + 900}`) }), (at + 900) * 1000)).toBeNull();
  });

  it('accepts either secret while one is being replaced, and never a v0', async () => {
    const { ref } = await p().create(ask()), { raw } = fake.message(ref, 'paid');
    for (const secrets of [['old', STRIPE.hookSecret], [STRIPE.hookSecret, 'old']]) expect(p().notice(raw, reader(sign.stripe(raw, undefined, secrets)))).toEqual({ kind: 'checkout', ref });
    expect(p().notice(raw, reader(sign.stripe(raw, undefined, ['old'])))).toBeNull();
    const h = sign.stripe(raw)['stripe-signature'].replace(/,v0=0+/, '').replace('v1=', 'v0=');
    expect(p().notice(raw, reader({ 'stripe-signature': h }))).toBeNull();
  });

  it('asks again after a dropped line without selling twice', async () => {
    const before = fake.checkouts.size; fake.next.push({ drop: true });
    const a = ask(); await p().create(a);
    expect(fake.asked).toHaveLength(2); expect(fake.asked[1].body).toBe(fake.asked[0].body);
    expect(fake.asked.map((r) => r.headers['idempotency-key'])).toEqual([`order-${a.order}`, `order-${a.order}`]);
    expect(fake.checkouts.size).toBe(before + 1);
  });
});

describe('only Razorpay', () => {
  const p = () => razorpay(fake.razorpay);

  it('does not call a part payment paid', async () => {
    const { ref } = await p().create(ask()); fake.pay(ref, { amount: 1000 });
    expect(await p().check(ref)).toMatchObject({ paid: false, amount: 1000 });
  });

  it('makes a link once: there is no key that makes a second try safe', async () => {
    fake.next.push({ drop: true });
    expect(await failure(p().create(ask()))).toBeInstanceOf(PayError);
    expect(fake.asked).toHaveLength(1);
    const a = ask(); await p().create(a);
    expect((await failure(p().create(a))).detail).toMatch(/already attempted/);
  });

  it('ignores money that goes back because the payment never went through', () => {
    const raw = JSON.stringify({ event: 'refund.processed', payload: { payment: { entity: { id: 'pay_Abcdefghij1234', amount: 100, amount_refunded: 100, refund_status: 'full', captured: false } } } });
    expect(p().notice(raw, reader(sign.razorpay(raw)))).toEqual({ kind: 'other' });
  });
});
