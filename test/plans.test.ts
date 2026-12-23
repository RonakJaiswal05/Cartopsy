/** The money: who reaches Claude, what a credit buys, and that nothing is given twice or for nothing. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { BrainError, type Brain } from '../src/audit/claude.ts';
import { savedAudit } from '../src/audit/saved.ts';
import { razorpay } from '../src/plans/razorpay.ts';
import { stripe } from '../src/plans/stripe.ts';
import { createApp, type AppOptions } from '../src/server/app.ts';
import { openDb } from '../src/server/db.ts';
import { DEFAULT_PACKS } from '../src/server/plans.ts';
import { fakePay } from './helpers/fake-pay.ts';

const HOME = 'http://localhost:5180', PASSWORD = 'a long test password', dirs: string[] = [], closing: (() => void)[] = [];
afterAll(() => { dirs.forEach((d) => rmSync(d, { recursive: true, force: true })); closing.forEach((c) => c()); });
const page = { n: 1, kind: 'home', url: 'https://a.example/', title: 'A', description: null, text: 'Better coffee, one slow pour at a time. Tools for people who like the making as much as the drinking.', spots: [], shot: null, views: [] };
const finding = (n: number) => ({ id: `f${n}`, title: `Problem ${n}`, page: 'home', score: 90 - n, effort: 'small', impact: 3, reach: 3, confidence: 3, extent: 1, impactReason: 'secret reason', summary: 'secret summary', why: 'secret why', fix: 'secret fix', evidence: [{ selector: '.secret' }] });
const result = (host: string) => ({ url: `https://${host}/`, host, findings: [1, 2, 3, 4, 5].map(finding), passed: [], skipped: [], pages: [], metrics: [], apps: [], profile: { name: 'A', currency: 'EUR', products: [] } });

function setup(o: Partial<AppOptions> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sw-')); dirs.push(dir);
  const db = openDb(':memory:'), asked = { audits: 0, chats: 0 };
  const brain: Brain = { model: 'm', most: () => 0.5, audit: async () => { asked.audits++; return { answer: savedAudit('kettlewick')!.answer, model: 'm', cost: 0.2 }; }, chat: async ({ onText }) => { asked.chats++; onText('Fix delivery.'); return { cost: 0.01 }; } };
  const { app } = createApp({ db, dataDir: dir, origins: () => [HOME], demoPorts: () => ({}), browser: false, selfUrl: () => HOME, clientIp: (c) => c.req.header('x-ip') ?? 'one', password: PASSWORD, publicAudits: true, brain, ...o });
  const call = async (path: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? 'GET' : 'POST') => app.request(HOME + path, { method, headers: { host: 'localhost:5180', ...(method === 'GET' ? {} : { origin: HOME, 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const add = (id: string, host = `${id}.example`) => void db.prepare("INSERT INTO inspections (id, host, url, status, started, finished, result, reading, visitor) VALUES (?, ?, ?, 'done', ?, ?, ?, ?, 1)").run(id, host, `https://${host}/`, Date.now(), Date.now(), JSON.stringify(result(host)), JSON.stringify({ pages: [page] }));
  const cookieOf = (r: Response) => ({ cookie: r.headers.get('set-cookie')!.split(';')[0] });
  const login = async () => cookieOf(await app.request(`${HOME}/login`, { method: 'POST', headers: { host: 'localhost:5180', origin: HOME, 'content-type': 'application/x-www-form-urlencoded' }, body: `password=${encodeURIComponent(PASSWORD)}` }));
  /** A buyer's browser with a code the owner made by hand. */
  const buyer = async (credits = 2, pack: 'starter' | 'agency' = 'starter', ip = 'buyer') => {
    const { code } = (await (await call('/api/sales/codes', { credits, pack, note: 'test' }, await login())).json()) as { code: string };
    const r = await call('/api/wallet', { code }, { 'x-ip': ip }); expect(r.status).toBe(200);
    return { ...cookieOf(r), 'x-ip': ip, code };
  };
  const wallet = async (h: Record<string, string>) => ((await (await call('/api/wallet', undefined, h)).json()) as { wallet: { credits: number; granted: number; features: string[]; watches: number; audits: { id: string }[] } | null }).wallet;
  const seen = async (id: string, h = {}) => { for (;;) { const j = (await (await call(`/api/inspections/${id}`, undefined, h)).json()) as any; if (!['waiting', 'running'].includes(j.audit.status)) return j; await new Promise((r) => setTimeout(r, 5)); } };
  return { db, app, call, add, login, buyer, wallet, seen, asked };
}
const ask = (text: string) => ({ turns: [{ role: 'user', text }] });

describe('free visitors', () => {
  it('never reach Claude, whatever they call', async () => {
    const s = setup(); s.add('one');
    const v = await s.seen('one');
    expect(v.audit).toMatchObject({ status: 'locked', result: null, open: false, mine: false });
    expect((await s.call('/api/inspections/one/audit', {})).status).toBe(401);
    expect((await s.call('/api/inspections/one/unlock', {})).status).toBe(403);
    expect([403, 404]).toContain((await s.call('/api/inspections/one/ask', ask('What first?'))).status);
    expect((await s.call('/api/inspections', { url: 'one.example' })).status).toBe(200); // read again: still no Claude
    await new Promise((r) => setTimeout(r, 30));
    expect(s.asked).toEqual({ audits: 0, chats: 0 });
  });
  it('get the top fixes in full and only the names of the others', async () => {
    const s = setup(); s.add('one');
    const v = await s.seen('one');
    expect(v.result.locked).toBe(2);
    expect(v.result.findings.slice(0, 3).every((f: any) => f.fix === 'secret fix')).toBe(true);
    expect(JSON.stringify(v.result.findings.slice(3))).not.toContain('secret');
    expect(v.result.findings[4]).toMatchObject({ title: 'Problem 5', locked: true, fix: '' });
    expect((await s.call('/api/compare/one/one')).status).toBe(402);
  });
  it('cannot read an audit that somebody else paid for', async () => {
    const s = setup(); s.add('one'); const b = await s.buyer();
    expect((await s.call('/api/inspections/one/unlock', {}, b)).status).toBe(200);
    expect((await s.seen('one', b)).audit.status).toBe('done');
    const v = await s.seen('one'); expect(v.audit).toMatchObject({ status: 'locked', result: null }); expect(v.result.locked).toBe(2);
    expect((await s.call('/api/inspections/one/ask', ask('What first?'))).status).toBe(404);
    expect(s.asked.chats).toBe(0);
  });
  it('cannot use the paid tools', async () => {
    const s = setup();
    for (const path of ['/api/sections', '/api/experiments', '/api/agency', '/api/sales']) expect((await s.call(path)).status, path).toBe(401);
    for (const [path, body] of [['/api/experiments', {}], ['/api/reports', {}], ['/api/sales/codes', { credits: 5 }]] as const) expect((await s.call(path, body)).status, path).toBe(401);
  });
});

describe('a credit', () => {
  it('opens one shop: every fix, the audit and ten questions', async () => {
    const s = setup(); s.add('one'); const b = await s.buyer(2);
    expect((await s.call('/api/inspections/one/unlock', {}, b)).status).toBe(200);
    const v = await s.seen('one', b);
    expect(v.audit).toMatchObject({ status: 'done', mine: true, questionsLeft: 10, cost: null }); expect(v.result.locked).toBeUndefined();
    expect(v.result.findings[4].fix).toBe('secret fix');
    expect(await s.wallet(b)).toMatchObject({ credits: 1, granted: 2, audits: [{ id: 'one' }] });
    // Asking again takes nothing and calls nobody.
    expect((await s.call('/api/inspections/one/unlock', {}, b)).status).toBe(200);
    expect((await s.wallet(b))!.credits).toBe(1); expect(s.asked.audits).toBe(1);
    for (let i = 0; i < 10; i++) { const r = await s.call('/api/inspections/one/ask', ask(`Question ${i}?`), b); expect(r.status).toBe(200); await r.text(); }
    expect((await s.seen('one', b)).audit.questionsLeft).toBe(0);
    expect((await s.call('/api/inspections/one/ask', ask('One more?'), b)).status).toBe(429);
    expect(s.asked.chats).toBe(10);
  });
  it('comes back when Claude fails, and they are told why', async () => {
    const s = setup(); s.add('one'); const b = await s.buyer(1);
    const failing = setup({ brain: { model: 'm', most: () => 0.5, audit: async () => { throw new BrainError('Claude is overloaded.'); }, chat: async () => ({ cost: 0 }) } });
    failing.add('one'); const fb = await failing.buyer(1);
    await failing.call('/api/inspections/one/unlock', {}, fb);
    const after = await failing.seen('one', fb);
    expect(after.audit).toMatchObject({ status: 'failed', mine: true, result: null }); expect(after.audit.error).toBeTruthy();
    expect(after.result.findings[4].fix).toBe(''); // locked again: the credit is back, and they are told why
    expect((await failing.wallet(fb))!.credits).toBe(1);
    expect((await failing.call('/api/inspections/one/ask', ask('Why?'), fb)).status).toBe(404);
    await s.call('/api/inspections/one/unlock', {}, b); await s.seen('one', b);
    expect((await s.wallet(b))!.credits).toBe(0);
  });
  it('is not taken when Claude is not connected, the day is spent, the shop is too large or nothing is left', async () => {
    const none = setup({ brain: undefined }); none.add('one'); const nb = await none.buyer(1);
    expect((await none.call('/api/inspections/one/unlock', {}, nb)).status).toBe(503); expect((await none.wallet(nb))!.credits).toBe(1);
    const spent = setup({ dailyLimit: 0.1 }); spent.add('one'); const sb = await spent.buyer(1);
    await spent.call('/api/inspections/one/unlock', {}, sb); await spent.seen('one', sb);
    expect((await spent.wallet(sb))!.credits).toBe(1); expect(spent.asked.audits).toBe(0);
    const large = setup({ auditMax: 0.3 }); large.add('one'); const lb = await large.buyer(1);
    await large.call('/api/inspections/one/unlock', {}, lb); await large.seen('one', lb);
    expect((await large.wallet(lb))!.credits).toBe(1); expect(large.asked.audits).toBe(0);
    const s = setup(); s.add('one'); s.add('two'); const b = await s.buyer(1);
    expect((await s.call('/api/inspections/one/unlock', {}, b)).status).toBe(200);
    expect((await s.call('/api/inspections/two/unlock', {}, b)).status).toBe(402);
    expect((await s.call('/api/inspections/nothing/unlock', {}, b)).status).toBe(404);
  });
  it('cannot be spent twice by clicking at the same moment', async () => {
    const s = setup(); for (const id of ['a', 'b', 'c', 'd']) s.add(id); const b = await s.buyer(2);
    const all = await Promise.all(['a', 'b', 'c', 'd', 'a', 'b'].map((id) => s.call(`/api/inspections/${id}/unlock`, {}, b)));
    expect(all.filter((r) => r.status === 200).length).toBeLessThanOrEqual(4); // two shops, each may be asked twice
    expect((await s.wallet(b))!.credits).toBe(0);
    expect((s.db.prepare('SELECT COUNT(*) AS n FROM unlocks WHERE charged = 1').get() as { n: number }).n).toBe(2);
    for (const id of ['a', 'b', 'c', 'd']) await s.seen(id, b);
    expect(s.asked.audits).toBe(2);
  });
  it('lets a second buyer open a finished audit without a new call to Claude', async () => {
    const s = setup(); s.add('one'); const b1 = await s.buyer(1, 'starter', 'b1'), b2 = await s.buyer(1, 'starter', 'b2');
    await s.call('/api/inspections/one/unlock', {}, b1); await s.seen('one', b1);
    await s.call('/api/inspections/one/unlock', {}, b2);
    expect((await s.seen('one', b2)).audit).toMatchObject({ status: 'done', mine: true, questionsLeft: 10 });
    expect((await s.wallet(b2))!.credits).toBe(0); expect(s.asked.audits).toBe(1);
  });
});

describe('access codes', () => {
  it('cannot be guessed by trying', async () => {
    const s = setup(); const out: number[] = [];
    for (let i = 0; i < 14; i++) out.push((await s.call('/api/wallet', { code: `AAAA-AAAA-AAAA-AAAA-AAA${'ABCDEFGHJKLMNP'[i]}` }, { 'x-ip': 'guess' })).status);
    expect(out.slice(0, 10).every((x) => x === 404)).toBe(true); expect(out[13]).toBe(429);
  });
  it('are stored as a hash, shown only on request, and can be switched off by the owner', async () => {
    const s = setup(); const b = await s.buyer(3);
    expect(JSON.stringify(s.db.prepare('SELECT * FROM wallets').all())).not.toContain(b.code.replaceAll('-', ''));
    expect(await (await s.call('/api/wallet/show', {}, b)).json()).toEqual({ code: b.code });
    expect((await s.call('/api/wallet/show', {})).status).toBe(404);
    const h = await s.login(), sales = (await (await s.call('/api/sales', undefined, h)).json()) as { wallets: { id: string; credits: number }[] };
    expect(sales.wallets).toHaveLength(1);
    await s.call(`/api/sales/${sales.wallets[0].id}`, { add: 2 }, h); expect((await s.wallet(b))!.credits).toBe(5);
    await s.call(`/api/sales/${sales.wallets[0].id}`, { off: true }, h); expect(await s.wallet(b)).toBeNull();
    expect((await s.call('/api/wallet', { code: b.code }, { 'x-ip': 'again' })).status).toBe(404);
  });
  it('open what the pack includes and nothing more, each buyer for themselves', async () => {
    const s = setup(); const small = await s.buyer(1, 'starter', 's'), big = await s.buyer(1, 'agency', 'a'), other = await s.buyer(1, 'agency', 'o');
    expect((await s.wallet(small))!.features).toEqual(['compare', 'studio']); expect((await s.wallet(big))!.watches).toBe(10);
    expect((await s.call('/api/sections', undefined, small)).status).toBe(200);
    expect((await s.call('/api/experiments', undefined, small)).status).toBe(403);
    expect((await s.call('/api/agency', undefined, small)).status).toBe(403);
    expect((await s.call('/api/sales', undefined, big)).status).toBe(401);
    const made = await s.call('/api/experiments', { name: 'Test', section: 'hero', host: 'kettlewick.test', control: 'a', shareB: 50, goal: 'cart' }, big);
    if (made.status === 200) {
      const { key } = (await made.json()) as { key: string };
      expect(((await (await s.call('/api/experiments', undefined, big)).json()) as { experiments: unknown[] }).experiments).toHaveLength(1);
      expect(((await (await s.call('/api/experiments', undefined, other)).json()) as { experiments: unknown[] }).experiments).toHaveLength(0);
      expect((await s.call(`/api/experiments/${key}`, undefined, other)).status).toBe(404);
      expect((await s.call(`/api/experiments/${key}`, undefined, other, 'DELETE')).status).toBe(404);
    } else expect(made.status).toBe(400); // the body was not right; the right was
    // A report only of what the buyer's own code opened.
    s.add('one'); expect((await s.call('/api/reports', { inspection: 'one', client: 'C' }, big)).status).toBe(402);
    await s.call('/api/agency', { name: 'Mine' }, big, 'PUT');
    expect(((await (await s.call('/api/agency', undefined, other)).json()) as { name: string }).name).not.toBe('Mine');
  });
});

describe('buying', () => {
  const shop = async () => {
    const pay = await fakePay(); closing.push(pay.close);
    const s = setup({ plans: { packs: DEFAULT_PACKS, currency: 'USD', provider: stripe(pay.stripe), origin: HOME } });
    const hook = (m: { raw: string; headers: Record<string, string> }) => s.app.request(`${HOME}/hooks/stripe`, { method: 'POST', headers: { host: 'localhost:5180', ...m.headers }, body: m.raw });
    const order = async (h: Record<string, string> = {}, pack = 'starter') => { const r = await s.call('/api/orders', { pack }, h); expect(r.status).toBe(200); const c = [...pay.checkouts.values()].at(-1)!; return { h: { ...h, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? h.cookie }, ref: c.ref, id: c.order }; };
    return { ...s, pay, hook, order };
  };
  it('gives the credits once, however often the news arrives', async () => {
    const s = await shop(), o = await s.order({ 'x-ip': 'b' });
    expect(await (await s.call(`/api/orders/${o.id}`, undefined, o.h)).json()).toMatchObject({ status: 'open' });
    expect((await s.wallet(o.h))!.credits).toBe(0);
    s.pay.pay(o.ref);
    const news = s.pay.message(o.ref, 'paid');
    expect((await Promise.all([s.hook(news), s.hook(news), s.hook(news)])).map((r) => r.status)).toEqual([204, 204, 204]);
    await new Promise((r) => setTimeout(r, 4100));
    expect(await (await s.call(`/api/orders/${o.id}`, undefined, o.h)).json()).toMatchObject({ status: 'paid', credits: 5 });
    expect(await s.wallet(o.h)).toMatchObject({ credits: 5, granted: 5, features: ['compare', 'studio'], watches: 1 });
  }, 15_000);
  it('works without the news too, by asking the provider when the buyer comes back', async () => {
    const s = await shop(), o = await s.order({ 'x-ip': 'b' }, 'agency');
    s.pay.pay(o.ref);
    expect(await (await s.call(`/api/orders/${o.id}`, undefined, o.h)).json()).toMatchObject({ status: 'paid', credits: 20 });
    expect((await s.wallet(o.h))!.features).toContain('clients');
    // Somebody else's browser learns nothing about the order.
    expect((await s.call(`/api/orders/${o.id}`, undefined, { 'x-ip': 'x' })).status).toBe(404);
  });
  it('gives nothing for news that is forged, unpaid or paid too little', { timeout: 15_000 }, async () => {
    const s = await shop(), o = await s.order({ 'x-ip': 'b' });
    expect((await s.hook({ raw: JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: o.ref, payment_status: 'paid' } } }), headers: { 'stripe-signature': 't=1,v1=00' } })).status).toBe(400);
    expect((await s.hook({ raw: '{}', headers: {} })).status).toBe(400);
    // Signed and true, but nobody paid: the provider is asked and says so.
    const early = s.pay.message(o.ref, 'paid-later'); expect([204, 400]).toContain((await s.hook(early)).status);
    expect((await s.wallet(o.h))!.credits).toBe(0);
    // A part of the price, which only Razorpay's links can receive.
    const pay = await fakePay(); closing.push(pay.close);
    const r = setup({ plans: { packs: DEFAULT_PACKS, currency: 'INR', provider: razorpay(pay.razorpay), origin: HOME } });
    const made = await r.call('/api/orders', { pack: 'starter' }, { 'x-ip': 'b' }), c = [...pay.checkouts.values()].at(-1)!, h = { 'x-ip': 'b', cookie: made.headers.get('set-cookie')!.split(';')[0] };
    pay.pay(c.ref, { amount: 100 });
    const m = pay.message(c.ref, 'paid'); await r.app.request(`${HOME}/hooks/razorpay`, { method: 'POST', headers: { host: 'localhost:5180', ...m.headers }, body: m.raw });
    expect(await (await r.call(`/api/orders/${c.order}`, undefined, h)).json()).toMatchObject({ status: 'open' });
    expect((await r.wallet(h))!.credits).toBe(0);
    pay.pay(c.ref); await new Promise((x) => setTimeout(x, 4100));
    expect(await (await r.call(`/api/orders/${c.order}`, undefined, h)).json()).toMatchObject({ status: 'paid' });
    expect((await s.call('/api/orders', { pack: 'gold' }, o.h)).status).toBe(400);
  });
  it('takes the unused credits back after a refund, and never gives them again', async () => {
    const s = await shop(), o = await s.order({ 'x-ip': 'b' }); s.add('one');
    s.pay.pay(o.ref); await s.hook(s.pay.message(o.ref, 'paid'));
    await s.call('/api/inspections/one/unlock', {}, o.h); await s.seen('one', o.h);
    expect((await s.wallet(o.h))!.credits).toBe(4);
    s.pay.refund(o.ref);
    const back = s.pay.message(o.ref, 'refunded');
    expect((await Promise.all([s.hook(back), s.hook(back)])).map((r) => r.status)).toEqual([204, 204]);
    expect(await s.wallet(o.h)).toMatchObject({ credits: 0, features: [], watches: 0 });
    await s.hook(s.pay.message(o.ref, 'paid')); await new Promise((r) => setTimeout(r, 4100));
    expect(await (await s.call(`/api/orders/${o.id}`, undefined, o.h)).json()).toMatchObject({ status: 'refunded' });
    expect((await s.wallet(o.h))!.credits).toBe(0);
  }, 15_000);
  it('is closed when nobody can pay here', async () => {
    const s = setup(); expect((await s.call('/api/orders', { pack: 'starter' })).status).toBe(503);
    expect(await (await s.call('/api/plans')).json()).toMatchObject({ payments: null, claude: true, freeADay: 3, freeFixes: 3 });
    expect((await s.app.request(`${HOME}/hooks/stripe`, { method: 'POST', headers: { host: 'localhost:5180' }, body: '{}' })).status).toBe(404);
  });
});
