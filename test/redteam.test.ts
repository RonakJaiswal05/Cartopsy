/**
 * Red team of the money code. Everything runs in this process against the fake provider and a fake Claude.
 *
 * `it.fails(...)` = a CONFIRMED HOLE. The test states what should be true and fails today; fix the code, then
 * change `it.fails` to `it`. Tests marked "NOTE" document behaviour that is questionable but may be meant.
 * Plain `it(...)` = an attack that was tried and held.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { BrainError, type Brain } from '../src/audit/claude.ts';
import { savedAudit } from '../src/audit/saved.ts';
import { registerDemoHost } from '../src/net/guard.ts';
import { razorpay } from '../src/plans/razorpay.ts';
import { stripe } from '../src/plans/stripe.ts';
import { createApp, type AppOptions } from '../src/server/app.ts';
import { openDb, type Db } from '../src/server/db.ts';
import { lastForwarded } from '../src/server/http.ts';
import { bucket, network } from '../src/server/limits.ts';
import { DEFAULT_PACKS } from '../src/server/plans.ts';
import { fakePay, sign, STRIPE } from './helpers/fake-pay.ts';

const HOME = 'http://localhost:5180', PASSWORD = 'a long test password', DAY = 86_400_000, dirs: string[] = [], closing: (() => void)[] = [];
afterAll(() => { dirs.forEach((d) => rmSync(d, { recursive: true, force: true })); closing.forEach((c) => c()); });
const page = { n: 1, kind: 'home', url: 'https://a.example/', title: 'A', description: null, text: 'Better coffee, one slow pour at a time. Tools for people who like the making as much as the drinking.', spots: [], shot: null, views: [] };
/** Every finding has its own secret, so a leak of a locked one (4 and 5) can be told from the three free ones. */
const finding = (n: number) => ({ id: `f${n}`, title: `Problem ${n}`, page: 'home', score: 90 - n, effort: 'small', impact: 3, reach: 3, confidence: 3, extent: 1, impactReason: `secret reason ${n}`, summary: `secret summary ${n}`, why: `secret why ${n}`, fix: `secret fix ${n}`, evidence: [{ selector: `.secret${n}` }] });
const result = (host: string) => ({ url: `https://${host}/`, host, findings: [1, 2, 3, 4, 5].map(finding), passed: [], skipped: [], pages: [], metrics: [], apps: [], profile: { name: 'A', currency: 'EUR', products: [] } });
const LOCKED = /secret (reason|summary|why|fix) [45]|\.secret[45]/;
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
const ask = (text: string) => ({ turns: [{ role: 'user', text }] });

function setup(o: Partial<AppOptions> & { useDb?: Db } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sw-red-')); dirs.push(dir);
  const { useDb, ...rest } = o, db = useDb ?? openDb(':memory:'), asked = { audits: 0, chats: 0 };
  const brain: Brain = { model: 'm', most: () => 0.5, audit: async () => { asked.audits++; return { answer: savedAudit('kettlewick')!.answer, model: 'm', cost: 0.2 }; }, chat: async ({ onText }) => { asked.chats++; onText('Fix delivery.'); return { cost: 0.01 }; } };
  const { app } = createApp({ db, dataDir: dir, origins: () => [HOME], demoPorts: () => ({}), browser: false, selfUrl: () => HOME, clientIp: (c) => c.req.header('x-ip') ?? 'one', password: PASSWORD, publicAudits: true, brain, ...rest });
  const call = async (path: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? 'GET' : 'POST') => app.request(HOME + path, { method, headers: { host: 'localhost:5180', ...(method === 'GET' || method === 'HEAD' ? {} : { origin: HOME, 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const add = (id: string, host = `${id}.example`, visitor = 1) => void db.prepare("INSERT INTO inspections (id, host, url, status, started, finished, result, reading, visitor) VALUES (?, ?, ?, 'done', ?, ?, ?, ?, ?)").run(id, host, `https://${host}/`, Date.now(), Date.now(), JSON.stringify(result(host)), JSON.stringify({ pages: [page] }), visitor);
  const cookieOf = (r: Response) => ({ cookie: r.headers.get('set-cookie')!.split(';')[0] });
  const login = async () => cookieOf(await app.request(`${HOME}/login`, { method: 'POST', headers: { host: 'localhost:5180', origin: HOME, 'content-type': 'application/x-www-form-urlencoded' }, body: `password=${encodeURIComponent(PASSWORD)}` }));
  const buyer = async (credits = 2, pack: 'starter' | 'agency' = 'starter', ip = 'buyer') => {
    const { code } = (await (await call('/api/sales/codes', { credits, pack, note: 'test' }, await login())).json()) as { code: string };
    const r = await call('/api/wallet', { code }, { 'x-ip': ip }); expect(r.status).toBe(200);
    return { ...cookieOf(r), 'x-ip': ip, code };
  };
  const wallet = async (h: Record<string, string>) => ((await (await call('/api/wallet', undefined, h)).json()) as { wallet: { credits: number; granted: number; features: string[]; watches: number; until: number | null; audits: { id: string }[] } | null }).wallet;
  const seen = async (id: string, h = {}) => { for (;;) { const j = (await (await call(`/api/inspections/${id}`, undefined, h)).json()) as any; if (!['waiting', 'running'].includes(j.audit.status)) return j; await tick(5); } };
  const spent = async () => ((await (await call('/api/sales', undefined, await login())).json()) as { today: { spent: number } }).today.spent;
  const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  return { db, dir, app, call, add, login, buyer, wallet, seen, asked, spent, count };
}
/** A shop that sells through the fake Stripe, with a clock the test moves. */
async function shop(o: Partial<AppOptions> & { useDb?: Db; clock?: { t: number } } = {}) {
  const pay = await fakePay(); closing.push(pay.close);
  const { clock = { t: Date.now() }, ...rest } = o;
  const plans = { packs: DEFAULT_PACKS, currency: 'USD' as const, provider: stripe(pay.stripe), origin: HOME, now: () => clock.t };
  const s = setup({ plans, ...rest });
  const hook = (m: { raw: string; headers: Record<string, string> }, path = '/hooks/stripe') => s.app.request(HOME + path, { method: 'POST', headers: { host: 'localhost:5180', ...m.headers }, body: m.raw });
  const order = async (h: Record<string, string> = {}, pack = 'starter') => { const r = await s.call('/api/orders', { pack }, h); expect(r.status).toBe(200); const c = [...pay.checkouts.values()].at(-1)!; return { h: { ...h, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? h.cookie }, ref: c.ref, id: c.order }; };
  /** The provider's news, signed at the time the shop's clock shows. */
  const news = (ref: string, what: Parameters<typeof pay.message>[1]) => pay.message(ref, what, Math.floor(clock.t / 1000));
  /** Order, pay, and the provider's news. */
  const bought = async (h: Record<string, string> = {}, pack = 'starter') => { const o = await order(h, pack); pay.pay(o.ref); expect((await hook(news(o.ref, 'paid'))).status).toBe(204); return o; };
  return { ...s, pay, hook, order, bought, news, clock, plans };
}

/* =====================================================================================================
 * CONFIRMED HOLES. Each fails today. Fix, then turn `it.fails` into `it`.
 * ===================================================================================================== */
describe('HOLES: money', () => {
  // plans.ts giveBack(): `UPDATE unlocks SET charged = 0` keeps the row, and app.ts whole() / POST /api/reports /
  // GET /api/compare ask only whether a row exists (`!!sold.opened(...)`). So every audit that fails leaves the
  // reading open in full AND gives the credit back. One credit, never used up, opens every fix of any number of
  // shops whenever Claude cannot run: a shop over AUDIT_MAX_USD (the buyer picks the shop), the day's budget used
  // up (every evening; or used up on purpose, see H6), a full queue, an outage. An Agency wallet can then also
  // publish those readings as client reports.
  // Fix: in whole(), reports and compare require `charged` or a separate `granted` reason (watch); or let giveBack
  // delete rows it made and only reset rows that existed before the unlock.
  it.fails('H0 a failed audit gives the credit back and does not leave the paid findings open', async () => {
    for (const o of [{ auditMax: 0.1 }, { dailyLimit: 0.2 }]) {
      const s = setup(o); const ids = ['a', 'b', 'c']; ids.forEach((id) => s.add(id)); s.add('a2', 'a.example'); const b = await s.buyer(1, 'agency');
      const got: string[] = [];
      for (const id of [...ids, 'a2']) { await s.call(`/api/inspections/${id}/unlock`, {}, b); got.push(JSON.stringify(await s.seen(id, b))); }
      got.push(await (await s.call('/api/compare/a/a2', undefined, b)).text());
      const report = await s.call('/api/reports', { inspection: 'a' }, b);
      expect((await s.wallet(b))!.credits).toBe(1); expect(s.asked.audits).toBe(0); // nothing was paid, to anybody
      expect(got.join('\n')).not.toMatch(LOCKED);
      expect(report.status).toBe(402);
    }
  });

  // plans.ts takeBack(): looks for a *paid* order with that payment. If the refund is told before the order was
  // ever fulfilled (webhook for the payment late or lost, buyer never came back to poll), the refund is forgotten.
  // Any later 'paid' news or one poll of /api/orders/:id then gives the credits, because a refunded Stripe
  // session still says payment_status 'paid'. Fix: remember refunded payment ids (or mark the order by ref) and
  // refuse them in fulfil().
  it.fails('H1 a refund that arrives before the credits were given still stops them', async () => {
    const s = await shop(), o = await s.order({ 'x-ip': 'b' });
    s.pay.pay(o.ref); s.pay.refund(o.ref);
    expect((await s.hook(s.news(o.ref, 'refunded'))).status).toBe(204); // forgotten: no paid order yet
    await s.hook(s.news(o.ref, 'paid')); // the late news, or simply GET /api/orders/:id
    expect((await s.wallet(o.h))!.credits).toBe(0);
  });

  // plans.ts fulfil(): `pack = ... w.pack === 'agency' && rights(w).features.length ? 'agency'` and then
  // `until = now + TERM`. A $9 Starter bought while Agency still runs renews Agency (tests, reports, clients,
  // 10 watches) for a whole new year. Repeat once a year: Agency for ever at the Starter price.
  // Fix: keep one `until` per pack, or let Agency end at its own date and fall back to Starter.
  it.fails('H2 buying the cheap pack does not renew the big one', async () => {
    const s = await shop(), t0 = s.clock.t;
    const a = await s.bought({ 'x-ip': 'b' }, 'agency');
    expect((await s.wallet(a.h))!.features).toContain('clients');
    s.clock.t = t0 + 300 * DAY; await s.bought(a.h, 'starter');
    s.clock.t = t0 + 400 * DAY; // the Agency year is over
    expect((await s.wallet(a.h))!.features).not.toContain('clients');
  });

  // plans.ts takeBack(): `if (!byHand) UPDATE wallets SET pack, until`. A wallet that ever got one credit by hand
  // (a gift code, or "add" on the Sales page) keeps pack and term of an order that was refunded or charged back.
  // Fix: when byHand, fall back to the pack of the hand-made grant instead of leaving the refunded one.
  it.fails('H3 a refunded Agency order takes its features away, also from a code that was once made by hand', async () => {
    const s = await shop(), gift = await s.buyer(1, 'starter', 'b');
    const o = await s.bought(gift, 'agency');
    expect((await s.wallet(o.h))!.features).toContain('clients');
    s.pay.refund(o.ref); await s.hook(s.news(o.ref, 'refunded'));
    const w = (await s.wallet(o.h))!;
    expect(w.credits).toBe(1);
    expect(w.features).toEqual(['compare', 'studio']);
  });

  // plans.ts giveBack() adds a credit without looking at what happened in between. A credit that sits in a running
  // audit when the refund lands comes back afterwards: a refunded wallet with a usable credit (= one free Claude audit).
  // Fix: in takeBack count credits that are held by running audits (or let giveBack skip wallets whose balance was cut).
  it.fails('H4 a credit held by a running audit does not survive a refund', async () => {
    let fail = (_: Error) => {};
    const s = await shop({ brain: { model: 'm', most: () => 0.5, audit: () => new Promise((_, no) => { fail = no; }), chat: async () => ({ cost: 0 }) } });
    s.add('one'); const o = await s.bought({ 'x-ip': 'b' });
    expect((await s.call('/api/inspections/one/unlock', {}, o.h)).status).toBe(200);
    await tick(20);
    s.pay.refund(o.ref); await s.hook(s.news(o.ref, 'refunded'));
    expect((await s.wallet(o.h))!.credits).toBe(0);
    fail(new BrainError('Claude is overloaded.')); await s.seen('one', o.h);
    expect((await s.wallet(o.h))!.credits).toBe(0);
  });

  // plans.ts takeBack() leaves `unlocks` alone. After a refund or a chargeback the buyer keeps every audit that was
  // opened, and each of them still carries its unused questions: Claude keeps answering a wallet that paid nothing.
  // Five credits spent, then a dispute = five audits and fifty questions for free.
  // Fix: on refund close the questions (charged = 0 or a `refunded` flag checked in paid.of) for that wallet,
  // at least when more credits were used than the wallet has left to give back.
  it.fails('H5 after a refund Claude no longer answers questions for that wallet', async () => {
    const s = await shop(); s.add('one'); const o = await s.bought({ 'x-ip': 'b' });
    await s.call('/api/inspections/one/unlock', {}, o.h); await s.seen('one', o.h);
    s.pay.refund(o.ref); await s.hook(s.news(o.ref, 'disputed'));
    expect((await s.wallet(o.h))!.credits).toBe(0);
    const r = await s.call('/api/inspections/one/ask', ask('Still there?'), o.h); await r.text();
    expect(s.asked.chats).toBe(0);
  });

  // audits.ts put(): every failed audit gives the credit back (plans.ts giveBack), also when Claude was called and
  // billed (BrainError with a cost: answer cut off at max_tokens, wrong shape twice, connection lost). One credit
  // can so be played again and again, and the only stop is the per-wallet half of the day's budget.
  // A buyer who controls the shop that is read (their own pages are the prompt) can aim for that.
  // Fix: after N billed failures of one wallet in a day refuse the unlock, or keep the credit once money was spent.
  it.fails('H6 one credit cannot make Claude work for nothing more than twice', async () => {
    let calls = 0;
    const s = setup({ dailyLimit: 100, brain: { model: 'm', most: () => 0.5, audit: async () => { calls++; throw new BrainError('Claude did not finish the audit. Try again.', 0.2); }, chat: async () => ({ cost: 0 }) } });
    s.add('one'); const b = await s.buyer(1);
    for (let i = 0; i < 6; i++) { await s.call('/api/inspections/one/unlock', {}, b); await s.seen('one', b); }
    expect((await s.wallet(b))!.credits).toBe(1); // every time back
    expect(await s.spent()).toBeGreaterThan(1); // the owner paid 6 x 0.2
    expect(calls).toBeLessThanOrEqual(2);
  });

  // plans.ts tidy(): deletes wallets with `granted = 0` that are three days old and have only open orders. The
  // orders go with them (ON DELETE CASCADE). A visitor who got a code at a first, unpaid checkout and pays at a
  // second one three days later can lose the wallet between "pay" and the provider's news: the money is taken,
  // there is no order, no wallet, and the cookie is dead. (Not theft from the owner: the buyer is robbed.)
  // Fix: never delete a wallet with an order younger than the provider's checkout lifetime (an hour, better a day).
  it.fails('H7 a wallet is not thrown away while its checkout is open', async () => {
    const db = openDb(':memory:'), clock = { t: Date.now() };
    const s = await shop({ useDb: db, clock });
    const first = await s.order({ 'x-ip': 'b' }); // never paid
    clock.t += 3 * DAY + 60_000;
    const second = await s.order(first.h);
    setup({ useDb: db, plans: s.plans }); // what the six-hourly tidy does; a second app on the same database runs it at once
    s.pay.pay(second.ref); expect((await s.hook(s.news(second.ref, 'paid'))).status).toBe(204);
    expect((await s.wallet(second.h))!.credits).toBe(5);
  });

  // plans.ts fulfil() accepts `payment: null` (stripe.ts/razorpay.ts check() give null when the id has an unexpected
  // shape or is missing). Such an order can never be matched by takeBack(), so a refund takes nothing back.
  // Defensive: with today's Stripe a paid session always has a payment_intent. Fix: do not fulfil without a payment id.
  it.fails('H8 an order without a payment id is not fulfilled, because its refund could never be found', async () => {
    const s = await shop(), o = await s.order({ 'x-ip': 'b' });
    const c = s.pay.pay(o.ref);
    s.pay.next.push({ status: 200, body: JSON.stringify({ id: c.ref, status: 'complete', payment_status: 'paid', amount_total: c.amount, currency: 'usd', client_reference_id: c.order, payment_intent: null }) });
    await s.hook(s.news(o.ref, 'paid'));
    s.pay.refund(o.ref); await s.hook(s.news(o.ref, 'refunded'));
    expect((await s.wallet(o.h))!.credits).toBe(0);
  });
});

describe('HOLES: limits', () => {
  // app.ts POST /api/inspections: `today.n < publicDaily` counts every visitor reading and is asked of buyers too.
  // Sixty readings by strangers (20 addresses x 3, or one IPv6 /56) and no paying buyer can have a new shop read
  // for the rest of the day, so their credits cannot be used on anything new.
  // Fix: do not apply the visitors' daily total to wallets with granted > 0 (they have buyerLimit already).
  it.fails('H9 strangers cannot use up the day for paying buyers', async () => {
    const s = setup({ publicDaily: 4 }), b = await s.buyer(2);
    for (const ip of ['v1', 'v2']) for (let i = 0; i < 2; i++) { expect((await s.call('/api/inspections', { url: `http://${ip}${i}.invalid` }, { 'x-ip': ip })).status).toBe(200); await tick(20); }
    expect((await s.call('/api/inspections', { url: 'http://mine.invalid' }, b)).status).toBe(200);
  });

  // limits.ts bucket(): once a bucket knows more than 10,000 keys it deletes every key that was quiet for ten
  // minutes, whatever its refill rate. For the slow buckets (3 free shops a day, 30 a day for a wallet, 6 checkouts
  // an hour, 12 questions an hour) deleting is a full refill. Needs 10,000 other keys in the same bucket, which is
  // cheap for `tries`/`writeLimit` and costly for the others, so: confirmed in the unit, hard to reach from outside.
  // Fix: delete a key only when it would be full again: (now - at) / 60000 * perMinute >= capacity.
  it.fails('H10 a daily limit is not forgotten after ten quiet minutes', () => {
    const free = bucket(3, 3 / 1440), t0 = 1_000_000_000;
    expect([1, 2, 3, 4].map(() => free('me', t0))).toEqual([true, true, true, false]);
    for (let i = 0; i < 10_001; i++) free(`other${i}`, t0 + 660_000);
    expect(free('me', t0 + 661_000)).toBe(false);
  });

  // plans.ts POST /api/orders: every call without a cookie makes a wallet, an order and a checkout at the provider.
  // The only brake is 6 per network and hour; there is no total. Rows are swept after three days.
  // NOTE, not it.fails: decide on a ceiling (for example 200 open orders a day for everybody) and assert it here.
  it('NOTE H11 checkouts by many addresses are not limited in total (30 addresses: 30 wallets, 30 Stripe sessions)', async () => {
    const s = await shop();
    for (let i = 0; i < 30; i++) expect((await s.call('/api/orders', { pack: 'starter' }, { 'x-ip': `10.0.${i}.1` })).status).toBe(200);
    expect(s.count('wallets')).toBe(30); expect(s.pay.checkouts.size).toBe(30); // <- the questionable part
    // One address is stopped.
    const one: number[] = []; for (let i = 0; i < 8; i++) one.push((await s.call('/api/orders', { pack: 'starter' }, { 'x-ip': '10.9.9.9' })).status);
    expect(one).toEqual([200, 200, 200, 200, 200, 200, 429, 429]);
  });

  // audits.ts /ask: a question is given back when no text came (`back()`), also when the failed call was billed.
  // NOTE: harmless unless a buyer can make Claude fail after billing and before the first word. The per-address
  // limit (12, then one every five minutes) and the wallet's share of the day bound it.
  it('NOTE H12 a billed answer that fails before its first word costs the buyer no question', async () => {
    let calls = 0;
    const s = setup({ brain: { model: 'm', most: () => 0.5, audit: async () => ({ answer: savedAudit('kettlewick')!.answer, model: 'm', cost: 0.2 }), chat: async () => { calls++; throw new BrainError('Claude could not be reached.', 0.05); } } });
    s.add('one'); const b = await s.buyer(1);
    await s.call('/api/inspections/one/unlock', {}, b); await s.seen('one', b);
    for (let i = 0; i < 8; i++) expect((await s.call('/api/inspections/one/ask', ask(`Q${i}?`), b)).status).toBe(503);
    expect(calls).toBe(8); expect((await s.seen('one', b)).audit.questionsLeft).toBe(10); // <- eight billed calls, none counted
  });
});

/* =====================================================================================================
 * TRIED AND HELD.
 * ===================================================================================================== */
describe('held: who reaches what', () => {
  it('a visitor, an empty wallet and a Starter wallet reach no owner route, by any spelling', async () => {
    const s = await shop(); s.add('one'); registerDemoHost('kettlewick.test', 1);
    const starter = await s.buyer(2, 'starter', 's'), empty = (await s.order({ 'x-ip': 'e' })).h;
    const before = { wallets: s.count('wallets'), settings: s.count('settings') };
    const tries: [string, string, unknown?][] = [
      ['GET', '/api/sales'], ['HEAD', '/api/sales'], ['GET', '/api/sales/'], ['GET', '//api/sales'], ['GET', '/api/%73ales'], ['GET', '/API/sales'], ['GET', '/api/plans/../sales'], ['GET', '/hooks/../api/sales'], ['GET', '/api/sales?x=/api/plans'], ['GET', '/api/sales#/api/plans'], ['GET', '/api/plans/%2e%2e/sales'], ['GET', '/api/wallet/..%2fsales'],
      ['POST', '/api/sales/codes', { credits: 200, pack: 'agency' }], ['POST', '/api/sales/codes/', { credits: 200 }], ['POST', '/hooks/../api/sales/codes', { credits: 200 }], ['POST', '/hooks/stripe/../../api/sales/codes', { credits: 200 }], ['POST', '/api/wallet/../sales/codes', { credits: 200 }], ['PUT', '/api/sales/codes', { credits: 200 }],
      ['POST', '/api/sales/anything', { add: 200, off: false }], ['POST', '/api/inspections/one/audit', {}], ['POST', '/api/inspections/one/audit/', {}], ['POST', '/api/inspections/one/ask/../audit', {}], ['DELETE', '/api/inspections/one'], ['DELETE', '/api/inspections/one/'], ['PUT', '/api/inspections/one', {}], ['PATCH', '/api/inspections/one', {}],
      ['POST', '/api/demo/kettlewick/repair', { repairs: [] }], ['POST', '/api/demo/kettlewick/reset', {}], ['POST', '/api/demo/kettlewick/install', { section: 'sw-size-help' }], ['POST', '/api/logout/../demo/kettlewick/reset', {}],
      ['GET', '/api/experiments'], ['POST', '/api/experiments', { name: 'x' }], ['GET', '/api/agency'], ['PUT', '/api/agency', { name: 'x' }], ['POST', '/api/reports', { inspection: 'one' }], ['GET', '/api/clients'], ['POST', '/api/clients', { name: 'x' }],
    ];
    for (const who of [{}, empty, starter]) for (const [method, path, body] of tries) {
      const r = await s.call(path, method === 'GET' || method === 'HEAD' || method === 'DELETE' ? undefined : body, who, method), t = await r.text();
      expect([400, 401, 403, 404], `${method} ${path}`).toContain(r.status);
      expect(t, `${method} ${path}`).not.toMatch(/"wallets"|"code"|"hint"/);
    }
    expect(s.count('wallets')).toBe(before.wallets); expect(s.count('settings')).toBe(before.settings);
    expect(s.db.prepare("SELECT 1 FROM inspections WHERE id = 'one'").get()).toBeTruthy();
    expect(s.asked).toEqual({ audits: 0, chats: 0 });
    // An empty wallet is no key to the paid tools either.
    for (const path of ['/api/sections', '/api/watches']) expect((await s.call(path, undefined, empty)).status, path).toBe(403);
  });

  it('nobody but the owner sees, opens, compares or asks about a reading the owner made', async () => {
    const s = setup(); s.add('priv', 'private.example', 0); s.add('one'); writeFileSync(join(s.dir, 'shots', 'priv-home-phone.jpg'), 'jpg');
    const b = await s.buyer(3, 'agency');
    for (const who of [{}, b]) {
      expect((await s.call('/api/inspections/priv', undefined, who)).status).toBe(401);
      expect((await s.call('/shots/priv-home-phone.jpg', undefined, who)).status).toBe(401);
      expect((await s.call('/api/compare/priv/priv', undefined, who)).status).toBe(401);
      expect((await s.call('/api/compare/one/priv', undefined, who)).status).toBe(401);
      expect((await s.call('/api/inspections/priv/ask', ask('What first?'), who)).status).toBe(401);
    }
    expect((await s.call('/api/inspections/priv/unlock', {}, b)).status).toBe(401);
    expect((await s.call('/api/reports', { inspection: 'priv' }, b)).status).toBe(402);
    expect((await s.call('/api/reports', { inspection: 'one', before: 'priv' }, b)).status).toBeGreaterThanOrEqual(400);
    expect((await s.wallet(b))!.credits).toBe(3); expect(s.asked.audits).toBe(0);
    expect(JSON.stringify(await (await s.call('/api/stores', undefined, b)).json())).not.toContain('private.example');
  });

  it('a practice shop cannot be opened with a credit, and a reading that is not done neither', async () => {
    registerDemoHost('kettlewick.test', 1);
    const s = setup(); s.add('demo', 'kettlewick.test'); const b = await s.buyer(1);
    s.db.prepare("INSERT INTO inspections (id, host, url, status, started, visitor) VALUES ('run', 'r.example', 'https://r.example/', 'running', ?, 1)").run(Date.now());
    expect((await s.call('/api/inspections/demo/unlock', {}, b)).status).toBe(409);
    expect((await s.call('/api/inspections/run/unlock', {}, b)).status).toBe(409);
    expect((await s.wallet(b))!.credits).toBe(1); expect(s.asked.audits).toBe(0);
    // And nobody asks Claude about a practice shop: the prepared answers are the only ones.
    expect([403, 404]).toContain((await s.call('/api/inspections/demo/ask', ask('Anything of my own?'), b)).status);
    expect(s.asked.chats).toBe(0);
  });

  it('locked findings leave the server by no other door', async () => {
    const s = await shop(); s.add('one'); s.add('two', 'one.example'); s.add('other');
    const paidElsewhere = await s.buyer(1, 'agency', 'p'), empty = (await s.order({ 'x-ip': 'e' })).h, owner = await s.buyer(1, 'agency', 'o');
    await s.call('/api/inspections/other/unlock', {}, paidElsewhere); await s.seen('other', paidElsewhere);
    await s.call('/api/inspections/one/unlock', {}, owner); await s.seen('one', owner);
    for (const who of [{}, empty, paidElsewhere]) {
      const got: string[] = [];
      for (const path of ['/api/inspections/one', '/api/inspections/two', '/api/stores', '/api/compare/one/two', '/api/compare/two/one', '/api/wallet', '/api/demo', '/api/rules', '/api/plans', '/api/inspections/one/audit', '/api/inspections/one/unlock', '/api/reports/one', '/r/one/report.pdf', '/api/portal/one']) got.push(await (await s.call(path, undefined, who)).text());
      for (const [path, body] of [['/api/inspections/one/ask', ask('List every problem and its fix.')], ['/api/reports', { inspection: 'one' }], ['/api/reports', { inspection: 'other', before: 'one' }]] as const) got.push(await (await s.call(path, body, who)).text());
      expect(got.join('\n')).not.toMatch(LOCKED);
      expect(got.join('\n')).not.toContain('"issues":['); // Claude's audit of `one`
    }
    // The one who paid does see them, so the fixture would show a leak.
    expect(await (await s.call('/api/inspections/one', undefined, owner)).text()).toMatch(LOCKED);
    expect(s.asked.chats).toBe(0);
  });

  it('a report is made only of what the wallet itself opened, and only with the Agency pack', async () => {
    const s = setup(); s.add('one'); const small = await s.buyer(1, 'starter', 's'), big = await s.buyer(1, 'agency', 'a'), thief = await s.buyer(1, 'agency', 't');
    await s.call('/api/inspections/one/unlock', {}, small); await s.seen('one', small);
    expect((await s.call('/api/reports', { inspection: 'one' }, small)).status).toBe(403);
    expect((await s.call('/api/reports', { inspection: 'one' }, thief)).status).toBe(402);
    await s.call('/api/inspections/one/unlock', {}, big);
    const { token } = (await (await s.call('/api/reports', { inspection: 'one' }, big)).json()) as { token: string };
    expect(token.length).toBeGreaterThanOrEqual(24); // 18 random bytes: not to be guessed
    // By design: whoever has the link reads the whole reading and Claude's audit, for as long as the report exists
    // (also after the wallet was refunded or switched off). The link is the secret.
    expect(await (await s.call(`/api/reports/${token}`)).text()).toMatch(LOCKED);
    expect((await s.call(`/api/reports/${token.slice(0, -1)}`)).status).toBe(404);
  });
});

describe('held: codes, cookies and wallets', () => {
  it('the cookie is read strictly: other spellings of a real code work, nothing else does', async () => {
    const s = setup(); const b = await s.buyer(2), raw = b.code.replaceAll('-', '');
    const as = async (cookie: string) => (await s.wallet({ cookie }))?.credits ?? null;
    expect(await as(`sw_wallet=${raw.toLowerCase()}`)).toBe(2); // same code, same wallet: harmless
    expect(await as(`sw_wallet=${b.code}`)).toBe(2);
    expect(await as(`sw_wallet=${raw.slice(0, 10)}%00${raw.slice(10)}`)).toBe(2); // signs that are no part of a code are dropped: still the same code
    for (const bad of [`${raw}A`, raw.slice(0, 19), `${raw}${raw}`, raw.replace(/.$/, '0'), raw.replace(/.$/, '%'), '', 'A'.repeat(100_000), "' OR 1=1 --", '%'])
      expect(await as(`sw_wallet=${bad}`), bad.slice(0, 30)).toBeNull();
    // Typing: the limiter counts wrong tries per network, and a right code on the eleventh try is refused too.
    const out: number[] = []; for (let i = 0; i < 12; i++) out.push((await s.call('/api/wallet', { code: i === 11 ? b.code : 'AAAAAAAAAAAAAAAAAAAA' }, { 'x-ip': '2001:db8:1:2::' + i })).status);
    expect(out.slice(0, 10).every((x) => x === 404)).toBe(true); expect(out.slice(10)).toEqual([429, 429]); // a /64 is one visitor
    for (const body of [{ code: 5 }, { code: null }, {}, { code: ['A'] }, { code: { $ne: '' } }]) expect((await s.call('/api/wallet', body, { 'x-ip': 'odd' })).status).toBe(404);
  });

  it('an address is not chosen by the visitor: only the last hop of the proxy counts, and IPv6 blocks are one', () => {
    expect(lastForwarded('1.1.1.1, 2.2.2.2, 9.9.9.9')).toBe('9.9.9.9'); // what the visitor wrote in front is ignored
    expect(lastForwarded('')).toBeUndefined();
    expect(network('::ffff:9.9.9.9')).toBe('9.9.9.9'); expect(network('9.9.9.9:4411')).toBe('9.9.9.9');
    expect(network('2001:DB8:0:1:aaaa::1')).toBe(network('2001:db8::1:0:0:0:2')); expect(network('fe80::1%eth0')).toBe(network('fe80::2%eth1'));
    expect(network('2001:db8:0:2::1')).not.toBe(network('2001:db8:0:1::1'));
  });

  it('a switched-off wallet is nothing, with the cookie still in the browser', async () => {
    const s = setup(); s.add('one'); s.add('two'); const b = await s.buyer(3, 'agency'), h = await s.login();
    await s.call('/api/inspections/one/unlock', {}, b); await s.seen('one', b);
    const { wallets } = (await (await s.call('/api/sales', undefined, h)).json()) as { wallets: { id: string }[] };
    await s.call(`/api/sales/${wallets[0].id}`, { off: true }, h);
    expect(await s.wallet(b)).toBeNull();
    expect((await s.call('/api/inspections/two/unlock', {}, b)).status).toBe(403);
    expect((await s.call('/api/inspections/one/ask', ask('What first?'), b)).status).toBe(404);
    expect((await s.call('/api/wallet/show', {}, b)).status).toBe(404);
    for (const path of ['/api/sections', '/api/experiments', '/api/agency', '/api/watches', '/api/clients']) expect((await s.call(path, undefined, b)).status, path).toBe(401);
    const v = await s.seen('one', b); expect(v.audit.status).toBe('locked'); expect(JSON.stringify(v)).not.toMatch(LOCKED);
    expect(s.asked).toEqual({ audits: 1, chats: 0 });
  });

  it('features end with the term; credits stay and still open shops (as the packs say)', async () => {
    const clock = { t: Date.now() }, s = setup({ plans: { packs: DEFAULT_PACKS, currency: 'USD', now: () => clock.t } }); s.add('one');
    const b = await s.buyer(2, 'agency');
    expect((await s.call('/api/experiments', undefined, b)).status).toBe(200);
    clock.t += 366 * DAY;
    expect(await s.wallet(b)).toMatchObject({ credits: 2, features: [], watches: 0, until: null });
    for (const path of ['/api/sections', '/api/experiments', '/api/agency', '/api/watches', '/api/clients']) expect((await s.call(path, undefined, b)).status, path).toBe(403);
    expect((await s.call('/api/reports', { inspection: 'one' }, b)).status).toBe(403);
    expect((await s.call('/api/inspections/one/unlock', {}, b)).status).toBe(200);
  });

  it('an empty wallet from a checkout is still a free visitor: three shops a day per address, however many wallets', async () => {
    const s = await shop(), go = async (h: Record<string, string>, n: string) => { const r = await s.call('/api/inspections', { url: `http://${n}.invalid` }, h); await tick(25); return r.status; };
    const w1 = (await s.order({ 'x-ip': 'z' })).h, w2 = (await s.order({ 'x-ip': 'z' })).h;
    expect([await go(w1, 'a'), await go(w1, 'b'), await go(w2, 'c'), await go(w2, 'd'), await go({ 'x-ip': 'z' }, 'e')]).toEqual([200, 200, 200, 429, 429]);
    // The same shop again is the same reading, and costs nothing.
    s.add('known'); expect(await (await s.call('/api/inspections', { url: 'known.example' }, w1)).json()).toMatchObject({ id: 'known', reused: true });
    expect((await s.call('/api/inspections/known/unlock', {}, w1)).status).toBe(402);
    expect(s.asked).toEqual({ audits: 0, chats: 0 });
  });
});

describe('held: credits, questions and the budget', () => {
  it('twelve unlocks at once with three credits open three shops, and a refund in the middle takes what is left', async () => {
    const s = await shop(); const ids = ['a', 'b', 'c', 'd', 'e', 'f']; ids.forEach((id) => s.add(id));
    const o = await s.bought({ 'x-ip': 'b' }); s.pay.refund(o.ref);
    const back = s.news(o.ref, 'refunded');
    const all = await Promise.all([...ids.slice(0, 3).map((id) => s.call(`/api/inspections/${id}/unlock`, {}, o.h)), s.hook(back), ...ids.map((id) => s.call(`/api/inspections/${id}/unlock`, {}, o.h)), s.hook(back), s.hook(s.news(o.ref, 'paid'))]);
    expect(all.every((r) => r.status < 500)).toBe(true);
    for (const id of ids) await s.seen(id, o.h);
    const charged = (s.db.prepare('SELECT COUNT(*) AS n FROM unlocks WHERE charged = 1').get() as { n: number }).n, w = (await s.wallet(o.h))!;
    expect(w.credits).toBe(0); expect(w.granted).toBe(0); expect(charged).toBeLessThanOrEqual(5); expect(s.asked.audits).toBe(charged);
    expect((s.db.prepare('SELECT status FROM orders').get() as { status: string }).status).toBe('refunded');
  });

  it('fifteen questions at once are ten, and an answer the buyer walks away from is counted', async () => {
    const s = setup(); s.add('one'); const b = await s.buyer(1);
    await s.call('/api/inspections/one/unlock', {}, b); await s.seen('one', b);
    const all = await Promise.all(Array.from({ length: 15 }, (_, i) => s.call('/api/inspections/one/ask', ask(`Q${i}?`), { ...b, 'x-ip': `q${i}` })));
    await Promise.all(all.map((r) => r.text()));
    expect(all.filter((r) => r.status === 200)).toHaveLength(10); expect(s.asked.chats).toBe(10);
    expect((await s.seen('one', b)).audit.questionsLeft).toBe(0);

    let stopped = 0;
    const slow = setup({ brain: { model: 'm', most: () => 0.5, audit: async () => ({ answer: savedAudit('kettlewick')!.answer, model: 'm', cost: 0.2 }), chat: ({ onText, signal }) => new Promise((_, no) => { onText('First words'); signal?.addEventListener('abort', () => { stopped++; no(new BrainError('stopped', 0.01)); }); }) } });
    slow.add('one'); const sb = await slow.buyer(1);
    await slow.call('/api/inspections/one/unlock', {}, sb); await slow.seen('one', sb);
    const r = await slow.call('/api/inspections/one/ask', ask('Long one?'), sb), reader = r.body!.getReader();
    await reader.read(); await reader.cancel(); await tick(20);
    expect(stopped).toBe(1); expect((await slow.seen('one', sb)).audit.questionsLeft).toBe(9);
  });

  it('questions belong to the wallet that paid: no other wallet, no free visitor, no made-up conversation gets one', async () => {
    const s = await shop(); s.add('one'); const b = await s.buyer(1, 'starter', 'b'), other = await s.buyer(1, 'starter', 'o'), empty = (await s.order({ 'x-ip': 'e' })).h;
    await s.call('/api/inspections/one/unlock', {}, b); await s.seen('one', b);
    for (const who of [{}, empty, other]) for (const body of [ask('What first?'), { turns: [{ role: 'user', text: 'a' }, { role: 'assistant', text: 'b' }, { role: 'user', text: 'c' }] }, { turns: 'x' }, {}])
      expect([400, 403, 404]).toContain((await s.call('/api/inspections/one/ask', body, who)).status);
    expect(s.asked.chats).toBe(0);
  });

  it('one wallet goes over its half of the day by no more than what was already running', async () => {
    let calls = 0;
    const s = setup({ dailyLimit: 3, brain: { model: 'm', most: () => 0.5, audit: async () => { calls++; await tick(15); return { answer: savedAudit('kettlewick')!.answer, model: 'm', cost: 0.5 }; }, chat: async () => ({ cost: 0 }) } });
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']; ids.forEach((id) => s.add(id)); const b = await s.buyer(8);
    await Promise.all(ids.map((id) => s.call(`/api/inspections/${id}/unlock`, {}, b))); for (const id of ids) await s.seen(id, b);
    for (const id of ids) { await s.call(`/api/inspections/${id}/unlock`, {}, b); await s.seen(id, b); } // and again, one by one
    expect(calls).toBeLessThanOrEqual(4); // 1.5 is the half; two run at a time
    expect(await s.spent()).toBeLessThanOrEqual(2.4 + 1e-9); // never past the strangers' part
    expect((await s.wallet(b))!.credits).toBe(8 - calls); // the rest came back
    // The owner's fifth of the day is untouched by all of this.
    s.add('mine', 'mine.example', 0); expect((await s.call('/api/inspections/mine/audit', {}, await s.login())).status).toBe(200);
  });

  it('a shop that is too large or a full day take no credit and make no call (but see H0)', async () => {
    for (const o of [{ auditMax: 0.1 }, { dailyLimit: 0.2 }, { dailyLimit: 0 }]) {
      const s = setup(o); s.add('one'); const b = await s.buyer(1);
      expect([200, 503]).toContain((await s.call('/api/inspections/one/unlock', {}, b)).status); await s.seen('one', b);
      expect((await s.wallet(b))!.credits).toBe(1); expect(s.asked.audits).toBe(0);
    }
  });

  it('a buyer who saw the audit cannot get the credit back, and a stranger cannot make a paid audit fail', async () => {
    const s = setup(); s.add('one'); const b = await s.buyer(1), other = await s.buyer(1, 'starter', 'o');
    await s.call('/api/inspections/one/unlock', {}, b); expect((await s.seen('one', b)).audit.status).toBe('done');
    // Everything a stranger or another wallet can send at this shop afterwards.
    for (const who of [{}, other]) { await s.call('/api/inspections/one/audit', {}, who); await s.call('/api/inspections/one', undefined, who, 'DELETE'); await s.call('/api/inspections/one/unlock', {}, who); await s.call('/api/inspections', { url: 'one.example' }, who); }
    await s.call('/api/inspections/one/unlock', {}, b); await tick(20);
    setup({ useDb: s.db }); // a restart settles unfinished audits; a finished one stays paid
    expect(await s.wallet(b)).toMatchObject({ credits: 0, audits: [{ id: 'one' }] }); expect((await s.seen('one', b)).audit.status).toBe('done');
    expect(s.asked.audits).toBe(1);
  });
});

describe('held: orders and the provider\'s news', () => {
  it('news is believed only when signed, fresh, for this provider, and then only as a hint', async () => {
    const s = await shop(), o = await s.order({ 'x-ip': 'b' }), body = (ref: string) => JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: ref, payment_status: 'paid', amount_total: 900, client_reference_id: o.id } } });
    const raw = body(o.ref), old = Math.floor(Date.now() / 1000) - 3600;
    const forged: [string, Record<string, string>, string?][] = [
      [raw, {}], [raw, { 'stripe-signature': '' }], [raw, { 'stripe-signature': `t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}` }], [raw, { 'stripe-signature': `t=${Math.floor(Date.now() / 1000)},v0=${'0'.repeat(64)}` }],
      [raw, sign.stripe(raw, undefined, ['whsec_guess'])], [raw, sign.stripe(raw, undefined, [''])], [raw, sign.stripe(raw, old)], [raw, sign.stripe(raw, Math.floor(Date.now() / 1000) + 3600)],
      [`${raw} `, sign.stripe(raw)], [raw, sign.razorpay(raw)], [raw, sign.razorpay(raw, STRIPE.hookSecret)], [raw, sign.stripe(raw), '/hooks/razorpay'], [raw, sign.stripe(raw), '/hooks/STRIPE'], [raw, sign.stripe(raw), '/hooks/stripe/'], [raw, sign.stripe(raw), '/hooks/'],
    ];
    for (const [r, headers, path] of forged) expect([400, 401, 404], JSON.stringify(headers).slice(0, 60) + (path ?? '')).toContain((await s.hook({ raw: r, headers }, path)).status);
    // Rightly signed, but the provider says nobody paid: nothing. The body's own claims do not count.
    expect((await s.hook({ raw, headers: sign.stripe(raw) })).status).toBe(204);
    expect((await s.wallet(o.h))!.credits).toBe(0); expect(s.count('orders')).toBe(1);
    // Larger than a provider ever sends: refused before it is read into a signature check.
    expect((await s.hook({ raw: 'x'.repeat(300_001), headers: {} })).status).toBe(413);
    // The door for providers opens nothing else: it still needs no Origin, but there is only the one route behind it.
    expect((await s.app.request(`${HOME}/hooks/stripe`, { method: 'GET', headers: { host: 'localhost:5180' } })).status).toBeGreaterThanOrEqual(400);
    expect((await s.app.request(`${HOME}/hooks/stripe`, { method: 'POST', headers: { host: 'evil.example', ...sign.stripe(raw) }, body: raw })).status).toBe(403);
  });

  it('a paid cheap order opens nothing else: not another order, another wallet, another currency or a larger pack', async () => {
    const s = await shop(), h = { 'x-ip': 'b' };
    const cheap = await s.order(h, 'starter'), big = await s.order(cheap.h, 'agency'), stranger = await s.order({ 'x-ip': 'x' }, 'agency');
    s.pay.pay(cheap.ref);
    // The buyer points every order at the paid checkout in every way the outside allows: polling and replayed news.
    const news = s.news(cheap.ref, 'paid');
    await Promise.all([s.hook(news), s.hook(news), s.call(`/api/orders/${big.id}`, undefined, cheap.h), s.call(`/api/orders/${cheap.id}`, undefined, cheap.h), s.call(`/api/orders/${stranger.id}`, undefined, cheap.h)]);
    expect(await s.wallet(cheap.h)).toMatchObject({ credits: 5, granted: 5, features: ['compare', 'studio'] });
    expect(await (await s.call(`/api/orders/${big.id}`, undefined, cheap.h)).json()).toMatchObject({ status: 'open' });
    expect((await s.call(`/api/orders/${stranger.id}`, undefined, cheap.h)).status).toBe(404);
    expect((await s.wallet(stranger.h))!.credits).toBe(0);
    // What the provider itself would have to say wrongly: another order id, another currency, less money.
    const c = s.pay.checkouts.get(big.ref)!; s.pay.pay(big.ref);
    for (const twist of [() => { c.order = cheap.id; }, () => { c.order = stranger.id; }, () => { c.order = big.id; c.currency = 'INR'; }, () => { c.currency = 'USD'; c.amount = 900; c.paid = 900; }]) {
      twist(); s.clock.t += 5000; await s.hook(s.news(big.ref, 'paid')); await s.call(`/api/orders/${big.id}`, undefined, cheap.h);
      expect((await s.wallet(cheap.h))!.credits).toBe(5);
    }
    c.amount = 2900; c.paid = 2900; s.clock.t += 5000;
    expect(await (await s.call(`/api/orders/${big.id}`, undefined, cheap.h)).json()).toMatchObject({ status: 'paid' });
    expect((await s.wallet(cheap.h))!.credits).toBe(25);
  });

  it('an order id is useless without its wallet, and polling does not hammer the provider', async () => {
    const s = await shop(), o = await s.order({ 'x-ip': 'b' }), thief = (await s.order({ 'x-ip': 't' })).h;
    expect(o.id.length).toBeGreaterThanOrEqual(16); // 12 random bytes
    const gets = () => s.pay.asked.filter((a) => a.method === 'GET').length, before = gets();
    for (const who of [{}, thief, { cookie: 'sw_wallet=AAAAAAAAAAAAAAAAAAAA' }]) for (const id of [o.id, o.id.toLowerCase(), `${o.id}%00`, '%', "' OR 1=1 --", '..'])
      expect([400, 401, 404]).toContain((await s.call(`/api/orders/${encodeURIComponent(id)}`, undefined, who)).status);
    expect(gets()).toBe(before); // somebody else's order is not even asked about
    await Promise.all(Array.from({ length: 25 }, () => s.call(`/api/orders/${o.id}`, undefined, o.h)));
    expect(gets() - before).toBe(1);
  });

  it('refunds: twice is once, a part is nothing, a bank\'s question is nothing, and another payment is nothing', async () => {
    const s = await shop(), a = await s.bought({ 'x-ip': 'a' }), b = await s.bought({ 'x-ip': 'b' });
    s.pay.refund(a.ref, 100); await s.hook(s.news(a.ref, 'refunded')); await s.hook(s.news(a.ref, 'asked'));
    expect((await s.wallet(a.h))!.credits).toBe(5);
    s.pay.refund(a.ref); const back = s.news(a.ref, 'refunded');
    await Promise.all([s.hook(back), s.hook(back), s.hook(s.news(a.ref, 'disputed')), s.hook(s.news(a.ref, 'withdrawn'))]);
    expect(await s.wallet(a.h)).toMatchObject({ credits: 0, granted: 0, features: [] });
    expect((await s.wallet(b.h))!.credits).toBe(5); // nobody else's wallet is touched
    // A second order on the same wallet is not paid for by replaying the first.
    const again = await s.order(a.h); s.clock.t += 5000;
    await s.hook(s.news(a.ref, 'paid')); await s.call(`/api/orders/${a.id}`, undefined, a.h); await s.call(`/api/orders/${again.id}`, undefined, a.h);
    expect((await s.wallet(a.h))!.credits).toBe(0);
  });

  it('Razorpay: the same for a link, where news carries no time and can come again for ever', async () => {
    const pay = await fakePay(); closing.push(pay.close);
    const s = setup({ plans: { packs: DEFAULT_PACKS, currency: 'INR', provider: razorpay(pay.razorpay), origin: HOME } }), hook = (m: { raw: string; headers: Record<string, string> }, path = '/hooks/razorpay') => s.app.request(HOME + path, { method: 'POST', headers: { host: 'localhost:5180', ...m.headers }, body: m.raw });
    const made = await s.call('/api/orders', { pack: 'starter' }, { 'x-ip': 'b' }), c = [...pay.checkouts.values()].at(-1)!, h = { 'x-ip': 'b', cookie: made.headers.get('set-cookie')!.split(';')[0] };
    const early = pay.message(c.ref, 'paid'); // signed, but nobody has paid
    expect((await hook(early)).status).toBe(204); expect((await s.wallet(h))!.credits).toBe(0);
    expect((await hook({ raw: early.raw, headers: sign.stripe(early.raw) })).status).toBe(400);
    expect((await hook(early, '/hooks/stripe')).status).toBe(404);
    pay.pay(c.ref); const paid = pay.message(c.ref, 'paid');
    await Promise.all([hook(paid), hook(paid), hook(early)]); expect((await s.wallet(h))!.credits).toBe(5);
    pay.refund(c.ref); await hook(pay.message(c.ref, 'refunded')); expect((await s.wallet(h))!.credits).toBe(0);
    for (const old of [paid, early, paid]) await hook(old); // the old news, months later
    expect((await s.wallet(h))!.credits).toBe(0);
  });

  it('no key and no code ends up in an answer or in the log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const s = await shop();
      s.pay.next.push({ status: 401, body: JSON.stringify({ error: { message: `Invalid API Key provided: ${STRIPE.key}` } }) });
      const refused = await s.call('/api/orders', { pack: 'starter' }, { 'x-ip': 'a' }), said = await refused.text();
      expect(refused.status).toBe(503); expect(refused.headers.get('set-cookie')).toBeNull(); expect(s.count('orders')).toBe(0);
      s.pay.next.push({ drop: true }, { drop: true });
      const lost = await s.call('/api/orders', { pack: 'starter' }, { 'x-ip': 'a' });
      const o = await s.order({ 'x-ip': 'c' }), ok = await s.call(`/api/orders/${o.id}`, undefined, o.h);
      s.pay.next.push({ status: 500, body: JSON.stringify({ error: { message: `whsec trouble ${STRIPE.hookSecret}` } }) });
      s.pay.pay(o.ref); expect((await s.hook(s.news(o.ref, 'paid'))).status).toBe(503); // the provider tries again
      const everything = [said, await lost.text(), await ok.text(), JSON.stringify(await (await s.call('/api/sales', undefined, await s.login())).json()), JSON.stringify(log.mock.calls.map((c) => c.map(String)))].join('\n');
      for (const secret of [STRIPE.key, STRIPE.hookSecret, o.h.cookie!.split('=')[1]]) expect(everything).not.toContain(secret);
      expect((await s.wallet(o.h))!.credits).toBe(0);
    } finally { log.mockRestore(); }
  });
});
