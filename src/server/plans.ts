/**
 * The paid side. Nobody has an account: a buyer gets an access code, which is a
 * wallet of credits. One credit opens one shop: every fix, Claude's audit and
 * questions about it. Claude is only ever asked for the owner or for a credit
 * that was taken first, so a stranger cannot spend the owner's money.
 */
import { createHash, randomInt } from 'node:crypto';
import type { Context, Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { PayError } from '../plans/errors.ts';
import { FREE_A_DAY, FREE_FIXES, QUESTIONS, TERM_DAYS, type Currency, type Feature, type OrderView, type Pack, type PlansView, type Provider, type SalesView, type WalletView } from '../plans/types.ts';
import type { Holder } from './access.ts';
import { HttpError, need, text } from './app.ts';
import { newId, type Db } from './db.ts';
import { bucket } from './limits.ts';

export interface PlanOptions { packs: Pack[]; currency: Currency; provider?: Provider; /** Where buyers come back to. Without it nobody can pay. */ origin?: string; secure?: boolean; now?: () => number }
export interface Wallet { id: string; hint: string; note: string; credits: number; granted: number; pack: Pack['id']; until: number | null; off: number; created: number }
interface Order { id: string; wallet: string; pack: Pack['id']; credits: number; price: number; currency: string; provider: string; ref: string | null; payment: string | null; status: 'open' | 'paid' | 'refunded'; created: number }

const COOKIE = 'sw_wallet', DAY = 86_400_000;
/** Twenty signs of 32, without the ones that look alike: about a hundred bits, so a code cannot be guessed. */
const SIGNS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const makeCode = () => Array.from({ length: 20 }, () => SIGNS[randomInt(32)]).join('');
const tidyCode = (v: unknown) => (typeof v === 'string' ? v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 40) : '');
const shown = (code: string) => code.match(/.{4}/g)!.join('-');
/** Only this is stored. The code is long and random, so a plain hash is enough. */
const hashOf = (code: string) => createHash('sha256').update(`wallet:${code}`).digest('hex');
export const ALL: Feature[] = ['compare', 'studio', 'tests', 'reports', 'clients'];
const OWNER: Holder = { id: 'owner', owner: true, features: ALL, watches: 50 };

export const DEFAULT_PACKS: Pack[] = [
  { id: 'starter', name: 'Starter', price: 900, credits: 5, features: ['compare', 'studio'], watches: 1 },
  { id: 'agency', name: 'Agency', price: 2900, credits: 20, features: ALL, watches: 10 },
];

export function plans(db: Db, o: PlanOptions) {
  const now = o.now ?? Date.now, packOf = (id: string) => o.packs.find((p) => p.id === id);
  const byHash = db.prepare('SELECT * FROM wallets WHERE code_hash = ? AND off = 0'), byId = db.prepare('SELECT * FROM wallets WHERE id = ?');
  const one = (id: string) => byId.get(id) as unknown as Wallet | undefined;
  const codeIn = (c: Context) => { const code = tidyCode(getCookie(c, COOKIE)); return /^[A-HJ-NP-Z2-9]{20}$/.test(code) ? code : ''; };
  const wallet = (c: Context): Wallet | null => { const code = codeIn(c); return code ? ((byHash.get(hashOf(code)) as unknown as Wallet | undefined) ?? null) : null; };
  /** What a pack opens lasts a year from the last purchase. Credits stay. */
  const rights = (w: Wallet | undefined | null): { features: Feature[]; watches: number } => { const p = w && !w.off && w.granted > 0 && (w.until ?? 0) > now() ? packOf(w.pack) : null; return p ? { features: p.features, watches: p.watches } : { features: [], watches: 0 }; };
  const holderOf = (w: Wallet): Holder => ({ id: w.id, owner: false, ...rights(w) });
  const cookie = (code: string, age: number) => `${COOKIE}=${code}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${o.secure ? '; Secure' : ''}`;
  const create = (given: { credits?: number; pack?: Pack['id']; note?: string } = {}) => {
    const code = makeCode(), id = newId(), credits = given.credits ?? 0;
    db.prepare('INSERT INTO wallets (id, code_hash, hint, note, credits, granted, pack, until, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, hashOf(code), code.slice(-4), given.note ?? '', credits, credits, given.pack ?? 'starter', credits ? now() + TERM_DAYS * DAY : null, now());
    return { id, code };
  };

  /* ---------- opening a shop ---------- */
  const opened = (holder: string, inspection: string) => db.prepare('SELECT charged, questions FROM unlocks WHERE inspection_id = ? AND wallet = ?').get(inspection, holder) as { charged: number; questions: number } | undefined;
  const grant = (inspection: string, holder: string) => void db.prepare('INSERT INTO unlocks (inspection_id, wallet, at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').run(inspection, holder, now());
  /** Takes one credit for a shop, or says why not. Both steps happen together, so two clicks cannot open two shops for one credit, or one shop for two. */
  const spend = (w: Wallet, inspection: string): boolean => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const took = db.prepare('UPDATE wallets SET credits = credits - 1 WHERE id = ? AND credits > 0 AND off = 0').run(w.id).changes === 1;
      if (took) db.prepare('INSERT INTO unlocks (inspection_id, wallet, at, charged) VALUES (?, ?, ?, 1) ON CONFLICT (inspection_id, wallet) DO UPDATE SET charged = 1, at = excluded.at').run(inspection, w.id, now());
      db.exec('COMMIT');
      return took;
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  /** The audit of a shop did not come about, so everybody who paid for it gets the credit back. */
  const giveBack = (inspection: string) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const u of db.prepare('SELECT wallet FROM unlocks WHERE inspection_id = ? AND charged = 1').all(inspection) as { wallet: string }[]) {
        db.prepare('UPDATE wallets SET credits = credits + 1 WHERE id = ?').run(u.wallet);
        // The reading stays open to them: they keep every fix, and can try the audit again.
        db.prepare('UPDATE unlocks SET charged = 0 WHERE inspection_id = ? AND wallet = ?').run(inspection, u.wallet);
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  /** After a restart: credits taken for audits that never finished. */
  const settle = () => { for (const r of db.prepare("SELECT DISTINCT u.inspection_id AS id FROM unlocks u LEFT JOIN audits a ON a.inspection_id = u.inspection_id WHERE u.charged = 1 AND (a.status IS NULL OR a.status = 'failed')").all() as { id: string }[]) giveBack(r.id); };
  /** One of the questions that come with a paid audit. False when they are used up. */
  const question = (holder: string, inspection: string) => db.prepare('UPDATE unlocks SET questions = questions + 1 WHERE inspection_id = ? AND wallet = ? AND charged = 1 AND questions < ?').run(inspection, holder, QUESTIONS).changes === 1;
  const unask = (holder: string, inspection: string) => void db.prepare('UPDATE unlocks SET questions = MAX(0, questions - 1) WHERE inspection_id = ? AND wallet = ?').run(inspection, holder);
  const cost = (holder: string, inspection: string, usd: number) => void db.prepare('UPDATE unlocks SET cost = cost + ? WHERE inspection_id = ? AND wallet = ?').run(usd, inspection, holder);

  /* ---------- orders ---------- */
  const order = (id: string) => db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as Order | undefined;
  /** Credits are added once, and only for what the provider itself says was paid in full for this very order. */
  const fulfil = (ord: Order, paid: { paid: boolean; amount: number; currency: string; order: string; payment: string | null }): boolean => {
    if (!paid.paid || paid.order !== ord.id || paid.amount < ord.price || paid.currency.toUpperCase() !== ord.currency.toUpperCase()) return false;
    db.exec('BEGIN IMMEDIATE');
    try {
      const first = db.prepare("UPDATE orders SET status = 'paid', payment = ?, paid_at = ? WHERE id = ? AND status = 'open'").run(paid.payment, now(), ord.id).changes === 1;
      if (first) {
        // A bigger pack bought earlier stays as long as it runs.
        const w = one(ord.wallet)!, pack = ord.pack === 'agency' || (w.pack === 'agency' && rights(w).features.length) ? 'agency' : 'starter';
        db.prepare('UPDATE wallets SET credits = credits + ?, granted = granted + ?, pack = ?, until = ? WHERE id = ?').run(ord.credits, ord.credits, pack, now() + TERM_DAYS * DAY, w.id);
      }
      db.exec('COMMIT');
      return first;
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  /** Money went back: the unused credits of that order go too, and what only that order opened. */
  const takeBack = (payment: string) => {
    const ord = db.prepare("SELECT * FROM orders WHERE payment = ? AND status = 'paid'").get(payment) as Order | undefined;
    if (!ord) return;
    db.exec('BEGIN IMMEDIATE');
    try {
      if (db.prepare("UPDATE orders SET status = 'refunded' WHERE id = ? AND status = 'paid'").run(ord.id).changes === 1) {
        const left = db.prepare("SELECT pack, paid_at FROM orders WHERE wallet = ? AND status = 'paid' ORDER BY paid_at DESC").all(ord.wallet) as { pack: Pack['id']; paid_at: number }[];
        const byHand = (one(ord.wallet)!).granted > (db.prepare("SELECT COALESCE(SUM(credits), 0) AS n FROM orders WHERE wallet = ? AND status IN ('paid','refunded')").get(ord.wallet) as { n: number }).n;
        db.prepare('UPDATE wallets SET credits = MAX(0, credits - ?), granted = MAX(0, granted - ?) WHERE id = ?').run(ord.credits, ord.credits, ord.wallet);
        if (!byHand) db.prepare('UPDATE wallets SET pack = ?, until = ? WHERE id = ?').run(left.some((l) => l.pack === 'agency') ? 'agency' : 'starter', left.length ? left[0].paid_at + TERM_DAYS * DAY : null, ord.wallet);
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  const looked = new Map<string, number>();
  /** Asks the provider about an open order, at most every few seconds. So buying works even when its message to us is late or lost. */
  const look = async (ord: Order) => {
    if (!o.provider || ord.status !== 'open' || !ord.ref || ord.provider !== o.provider.name || now() - (looked.get(ord.id) ?? 0) < 4000) return;
    if (looked.size > 5000) looked.clear();
    looked.set(ord.id, now());
    try { fulfil(ord, await o.provider.check(ord.ref)); } catch (e) { if (!(e instanceof PayError)) console.error('[pay]', e); }
  };
  /** Wallets made for a checkout that nobody finished. */
  const tidy = () => {
    db.prepare("DELETE FROM wallets WHERE granted = 0 AND created < ? AND id NOT IN (SELECT wallet FROM orders WHERE status <> 'open')").run(now() - 3 * DAY);
    db.prepare('DELETE FROM unlocks WHERE inspection_id NOT IN (SELECT id FROM inspections)').run();
  };

  return {
    wallet, rights, holderOf, opened, grant, spend, giveBack, settle, question, unask, cost, create, fulfil, takeBack, packs: o.packs,
    holder: (c: Context, inside: boolean): Holder | null => { if (inside) return OWNER; const w = wallet(c); return w ? holderOf(w) : null; },
    /** What a holder id may do today. For work that runs without a request, such as the weekly checks. */
    entitled: (id: string): Holder | null => { if (id === 'owner') return OWNER; const w = one(id); return w && !w.off ? holderOf(w) : null; },

    routes(app: Hono, r: { inside: (c: Context) => boolean; ip: (c: Context) => string; claude: boolean; spent: () => number; dailyLimit: number;
      /** Whether a shop can be opened, and for which reason not. */ shop: (id: string) => { ok: boolean; why?: string; status?: 409 | 404 };
      /** 'done' and 'busy' need no new call. */ audit: (id: string) => 'done' | 'busy' | 'none'; start: (id: string, wallet: string) => void;
      mine: (holder: Holder) => WalletView['audits'] }) {
      const tries = bucket(10, 2), buys = bucket(6, 0.1), opens = bucket(20, 0.5);
      settle(); tidy(); setInterval(tidy, 6 * 3_600_000).unref();
      const view = (w: Wallet): WalletView => ({ credits: w.credits, granted: w.granted, ...rights(w), until: rights(w).features.length ? w.until : null, audits: r.mine(holderOf(w)) });

      app.get('/api/plans', (c) => c.json({ packs: o.packs, currency: o.currency, payments: o.provider && o.origin ? o.provider.name : null, claude: r.claude, freeADay: FREE_A_DAY, freeFixes: FREE_FIXES, termDays: TERM_DAYS, questions: QUESTIONS } satisfies PlansView));
      app.get('/api/wallet', (c) => { const w = wallet(c); return c.json({ wallet: w ? view(w) : null }); });
      app.post('/api/wallet', async (c) => {
        need(tries(r.ip(c)), 'Too many tries. Wait a few minutes.', 429);
        const code = tidyCode(((await c.req.json()) as { code?: unknown })?.code);
        const w = code.length === 20 ? (byHash.get(hashOf(code)) as unknown as Wallet | undefined) : undefined;
        need(w, 'That code is not known. Check it for typing mistakes.', 404);
        c.header('Set-Cookie', cookie(code, 365 * 86_400));
        return c.json({ wallet: view(w) });
      });
      app.delete('/api/wallet', (c) => { c.header('Set-Cookie', cookie('', 0)); return c.json({ ok: true }); });
      // The code is in a cookie that scripts cannot read, so the page has to ask for it.
      app.post('/api/wallet/show', (c) => { need(wallet(c), 'This browser has no access code.', 404); return c.json({ code: shown(codeIn(c)) }); });

      app.post('/api/orders', async (c) => {
        const pack = packOf(text(((await c.req.json()) as { pack?: unknown })?.pack, 20));
        need(pack, 'Choose a pack first.');
        need(o.provider && o.origin, 'Buying is not open here yet.', 503);
        need(buys(r.ip(c)), 'That is a lot of checkouts. Try again in an hour.', 429);
        // A buyer without a code gets one now, so that the browser already holds it when the money arrives.
        let w = wallet(c), fresh = '';
        if (!w) { const made = create(); fresh = made.code; w = one(made.id)!; }
        const id = newId(12);
        db.prepare("INSERT INTO orders (id, wallet, pack, credits, price, currency, provider, status, created) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)").run(id, w.id, pack.id, pack.credits, pack.price, o.currency, o.provider.name, now());
        try {
          const made = await o.provider.create({ order: id, title: `${pack.name}: ${pack.credits} shop audits`, amount: pack.price, currency: o.currency, back: `${o.origin}/plans/done?order=${id}`, cancel: `${o.origin}/plans` });
          db.prepare('UPDATE orders SET ref = ? WHERE id = ?').run(made.ref, id);
          if (fresh) c.header('Set-Cookie', cookie(fresh, 365 * 86_400));
          return c.json({ url: made.url });
        } catch (e) {
          db.prepare('DELETE FROM orders WHERE id = ?').run(id);
          if (e instanceof PayError) { console.error('[pay]', e.status, e.detail); throw new HttpError(503, e.message); }
          throw e;
        }
      });
      app.get('/api/orders/:id', async (c) => {
        const w = wallet(c);
        let ord = order(c.req.param('id'));
        // Somebody else's order looks the same as none.
        need(ord && w && ord.wallet === w.id, 'That order was not found on this browser.', 404);
        await look(ord); ord = order(ord.id)!;
        return c.json({ status: ord.status, pack: ord.pack, credits: ord.credits } satisfies OrderView);
      });
      // The provider calls this. The message is only a hint where to look: what was paid is asked from the provider itself.
      app.post('/hooks/:provider', async (c) => {
        const raw = await c.req.text();
        if (!o.provider || c.req.param('provider') !== o.provider.name) return c.body(null, 404);
        const n = o.provider.notice(raw, (name) => c.req.header(name), now());
        if (!n) return c.body(null, 400);
        try {
          if (n.kind === 'refunded') takeBack(n.payment);
          if (n.kind === 'checkout') { const ord = db.prepare('SELECT * FROM orders WHERE ref = ? AND provider = ?').get(n.ref, o.provider.name) as Order | undefined; if (ord?.status === 'open') fulfil(ord, await o.provider.check(n.ref)); }
        } catch (e) { console.error('[pay]', e instanceof PayError ? `${e.status} ${e.detail}` : e); return c.body(null, 503); } // the provider tries again
        return c.body(null, 204);
      });

      app.post('/api/inspections/:id/unlock', (c) => {
        const id = c.req.param('id'), w = wallet(c);
        need(w, 'Enter your access code first.', 403);
        need(opens(w.id), 'That is a lot of shops at once. Wait a few minutes.', 429);
        const shop = r.shop(id);
        need(shop.ok, shop.why ?? 'That shop was not found.', shop.status ?? 404);
        if (opened(w.id, id)?.charged) return c.json({ id });
        need(r.claude, 'Claude is not connected right now, so no credit was taken. Try again later.', 503);
        need(spend(w, id), 'There are no credits left on this code.', 402);
        if (r.audit(id) === 'none') r.start(id, w.id);
        // Starting can fail at once, such as when the day's limit is reached. Then the credit is back already.
        need(opened(w.id, id)?.charged, 'Claude cannot take this shop right now, so no credit was taken. Try again later.', 503);
        return c.json({ id });
      });

      /* ---------- the owner's desk ---------- */
      const owner = (c: Context) => need(r.inside(c), 'Only the owner sees this.', 403);
      app.get('/api/sales', (c) => {
        owner(c);
        const wallets = (db.prepare('SELECT w.*, (SELECT COUNT(*) FROM unlocks u WHERE u.wallet = w.id AND u.charged = 1) AS audits, (SELECT COALESCE(SUM(u.cost), 0) FROM unlocks u WHERE u.wallet = w.id) AS cost FROM wallets w WHERE w.granted > 0 ORDER BY w.created DESC LIMIT 500').all() as unknown as (Wallet & { audits: number; cost: number })[])
          .map((w) => ({ id: w.id, hint: w.hint, note: w.note, credits: w.credits, granted: w.granted, pack: w.pack, off: !!w.off, created: w.created, audits: w.audits, cost: w.cost }));
        const orders = (db.prepare("SELECT id, pack, price, currency, status, created FROM orders WHERE status <> 'open' OR created > ? ORDER BY created DESC LIMIT 500").all(now() - DAY) as unknown as SalesView['orders']);
        return c.json({ today: { spent: r.spent(), limit: r.dailyLimit }, wallets, orders } satisfies SalesView);
      });
      // For people who paid another way: by bank transfer, in cash, or as a gift.
      app.post('/api/sales/codes', async (c) => {
        owner(c);
        const b = (await c.req.json()) as Record<string, unknown>, credits = Math.round(Number(b?.credits));
        need(credits >= 1 && credits <= 200, 'Give between 1 and 200 credits.');
        return c.json({ code: shown(create({ credits, pack: b.pack === 'agency' ? 'agency' : 'starter', note: text(b.note, 120) }).code) });
      });
      app.post('/api/sales/:id', async (c) => {
        owner(c);
        const b = (await c.req.json()) as Record<string, unknown>, w = one(c.req.param('id'));
        need(w, 'That code was not found.', 404);
        if (typeof b.off === 'boolean') db.prepare('UPDATE wallets SET off = ? WHERE id = ?').run(b.off ? 1 : 0, w.id);
        if (b.add !== undefined) { const add = Math.round(Number(b.add)); need(add >= 1 && add <= 200, 'Add between 1 and 200 credits.'); db.prepare('UPDATE wallets SET credits = credits + ?, granted = granted + ?, until = ? WHERE id = ?').run(add, add, now() + TERM_DAYS * DAY, w.id); }
        return c.json({ ok: true });
      });
    },
  };
}
export type Plans = ReturnType<typeof plans>;
