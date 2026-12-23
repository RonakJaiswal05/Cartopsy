/** Claude's part of the server: an audit after every inspection, and questions about it. */
import type { Context, Hono } from 'hono';
import { demoStore } from '../demo/catalogue.ts';
import { BrainError, type Brain, type Turn } from '../audit/claude.ts';
import { budget } from '../audit/budget.ts';
import { CHAT, describeAudit, describeShop, INSTRUCTIONS, loadPicture, pictures } from '../audit/brief.ts';
import { savedAudit } from '../audit/saved.ts';
import type { Audit } from '../audit/types.ts';
import { verify } from '../audit/verify.ts';
import type { Inspection } from '../inspect/crawl.ts';
import type { Reading } from '../inspect/survey.ts';
import { need, text } from './app.ts';
import type { Db } from './db.ts';
import { bucket, queue } from './limits.ts';
import { QUESTIONS } from '../plans/types.ts';

/** What the report page is told about the audit. */
export interface AuditView { status: 'off' | 'locked' | 'waiting' | 'running' | 'done' | 'failed'; error: string | null; result: Audit | null; asks: string[]; /** Free questions, not only the prepared ones. */ open: boolean; cost: number | null;
  /** This browser's code paid for it. */ mine: boolean; /** Null means no limit. */ questionsLeft: number | null; /** May make a client report of it. */ reports: boolean }
/** What the paid side tells this part. Without it only the owner exists. */
export interface Paid { /** The wallet that paid for this shop, with what is left of its questions. */ of(c: Context, id: string): { wallet: string; /** False when the credit went back, or the reading was opened another way. */ charged: boolean; /** Open in full for another reason, such as a watched shop. */ open: boolean; left: number; reports: boolean } | null; question(wallet: string, id: string): boolean; unask(wallet: string, id: string): void; cost(wallet: string, id: string, usd: number): void; failed(id: string, spent: number): void }
interface Row { status: 'waiting' | 'running' | 'done' | 'failed'; error: string | null; result: string | null; cost: number }
const ASKS = ['What should I fix first?', 'Write me a better headline', 'Why would someone leave my product page?', 'What do shoppers worry about here?'];
const NO_ROOM = { spent: 'Claude has done all it may do today. The measurements are complete. Come back tomorrow for the audit.', busy: 'Claude is working on other shops. The measurements are complete. Try the audit again in a few minutes.' };
/** What only the owner can solve is not a visitor's business. */
const forAll = (message: string) => (/ANTHROPIC_API_KEY|no credit/.test(message) ? 'Claude is not available right now. The measurements are complete.' : message);

export function addAudits(app: Hono, o: { db: Db; shots: string; ip: (c: Context) => string; who: (c: Context) => string; inside: (c: Context) => boolean; row: (id: string) => Record<string, any> | undefined; readingOf: (id: string) => string | null; brain?: Brain; dailyLimit: number; /** The most one audit may set aside, in dollars. */ auditMax?: number; paid?: Paid; /** A practice shop, which is open to all. */ practice: (id: string) => boolean }) {
  const { db, brain } = o;
  const money = budget(db, o.dailyLimit), jobs = queue(2, 20), chats = queue(4, 8);
  const chatLimit = bucket(20, 6), visitorChats = bucket(12, 0.2);
  const load = (id: string) => { const r = o.row(id), reading = r?.status === 'done' ? o.readingOf(id) : null; return r && reading ? { x: JSON.parse(r.result) as Inspection, reading: JSON.parse(reading) as Reading } : null; };
  const find = (id: string) => db.prepare('SELECT status, error, result, cost FROM audits WHERE inspection_id = ?').get(id) as Row | undefined;
  const put = (id: string, r: Partial<Row> & { status: Row['status'] }) => { save(id, r); if (r.status === 'failed') o.paid?.failed(id, r.cost ?? 0); };
  const save = (id: string, r: Partial<Row> & { status: Row['status'] }) => db.prepare('INSERT INTO audits (inspection_id, status, error, result, cost, started, finished) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (inspection_id) DO UPDATE SET status = excluded.status, error = excluded.error, result = excluded.result, cost = audits.cost + excluded.cost, finished = excluded.finished')
    .run(id, r.status, r.error ?? null, r.result ?? null, r.cost ?? 0, Date.now(), r.status === 'done' || r.status === 'failed' ? Date.now() : null);
  const result = (id: string): Audit | null => { const r = find(id); return r?.status === 'done' && r.result ? (JSON.parse(r.result) as Audit) : null; };
  const busy = (id: string) => ['waiting', 'running'].includes(find(id)?.status ?? '');

  /** `practice` is the key of an untouched practice shop, which has its audit ready. `who` is the visitor who pays from the visitors' part. */
  const start = (id: string, practice?: string, who?: string, claude = true) => {
    const from = load(id);
    if (!from) return;
    const saved = practice ? savedAudit(practice) : null;
    if (saved) return void put(id, { status: 'done', result: JSON.stringify(verify(saved.answer, from.reading, from.x, { model: 'Claude', at: Date.parse(saved.at), saved: true })) });
    if (!brain || !claude) return;
    if (jobs.full) return void put(id, { status: 'failed', error: 'Many shops are waiting for Claude. Try again in a few minutes.' });
    put(id, { status: 'waiting' });
    void jobs.run(async () => {
      try {
        put(id, { status: 'running' });
        const words = describeShop(from.reading, from.x), shown = pictures(from.reading);
        // A ceiling for one shop, whoever asks. What a call can cost at most is about twice what it does cost.
        if (brain.most('audit', words + INSTRUCTIONS, shown) > (o.auditMax ?? 2)) return void put(id, { status: 'failed', error: 'This shop is too large for one audit. The measurements are complete.' });
        const once = () => money.pay(brain.most('audit', words + INSTRUCTIONS, shown), () => brain.audit({ system: INSTRUCTIONS, text: words, pictures: shown.map((p) => ({ ...p, data: loadPicture(o.shots, p) })) }), who);
        // An answer with the wrong shape is rare, and asking once more usually helps. The second try needs its own room in the budget.
        const done = await once().catch((e) => { if (!(e instanceof BrainError && e.again)) throw e; put(id, { status: 'running', cost: e.cost ?? 0 }); return once(); });
        if (typeof done === 'string') return void put(id, { status: 'failed', error: NO_ROOM[done] });
        put(id, { status: 'done', cost: done.cost, result: JSON.stringify(verify(done.answer, from.reading, from.x, { model: done.model, at: Date.now(), saved: false })) });
      } catch (e) {
        if (!(e instanceof BrainError)) console.error('[audit]', e);
        put(id, { status: 'failed', cost: e instanceof BrainError ? e.cost ?? 0 : 0, error: e instanceof BrainError ? e.message : 'The audit stopped because of an unexpected error.' });
      }
    }).catch((e) => console.error('[audit]', e)); // the inspection was deleted in the meantime
  };

  const prepared = (id: string) => { const a = result(id), host = o.row(id)?.host as string | undefined; return a?.saved && host ? savedAudit(demoStore(host)?.key ?? '')?.asks ?? [] : []; };
  const view = (c: Context, id: string): AuditView => {
    const r = find(id), asks = prepared(id), inside = o.inside(c), had = inside ? null : o.paid?.of(c, id) ?? null, paid = had?.charged ? had : null;
    // The credit went back: say why, and let them try again.
    if (had && !paid && !had.open && r?.status === 'failed' && !o.practice(id)) return { status: 'failed', error: r.error ? forAll(r.error) : null, result: null, asks: [], open: false, cost: null, mine: true, questionsLeft: null, reports: false };
    // Claude's part is for the owner and for whoever paid for this shop. The practice shops are the shop window.
    if (!inside && !paid && o.paid && !o.practice(id)) return { status: 'locked', error: null, result: null, asks: [], open: false, cost: null, mine: false, questionsLeft: null, reports: false };
    return { status: r?.status ?? 'off', error: r?.error ? (inside ? r.error : forAll(r.error)) : null, result: result(id), asks: asks.length ? asks.map((a) => a.q) : brain && (inside || paid) ? ASKS : [], open: !!brain && (inside || !!paid), cost: inside && r && r.cost > 0 ? r.cost : null,
      mine: !!paid, questionsLeft: paid ? paid.left : null, reports: inside || !!paid?.reports };
  };

  app.post('/api/inspections/:id/audit', (c) => {
    const id = c.req.param('id');
    need(load(id), 'Inspect this shop again first. It was read before Claude could audit it.', 409);
    need(brain, 'There is no Claude key on this server. Set ANTHROPIC_API_KEY to audit any shop.', 503);
    need(!busy(id), 'Claude is already on it.', 409);
    start(id);
    return c.json({ ok: true });
  });

  app.post('/api/inspections/:id/ask', async (c) => {
    const id = c.req.param('id'), body = (await c.req.json()) as { turns?: unknown };
    const turns = (Array.isArray(body?.turns) ? body.turns : []).slice(-11).map((t): Turn => ({ role: t?.role === 'assistant' ? 'assistant' : 'user', text: text(t?.text, t?.role === 'assistant' ? 4000 : 800) })).filter((t) => t.text);
    while (turns[0]?.role === 'assistant') turns.shift();
    const last = turns.at(-1);
    need(last?.role === 'user', 'Ask a question first.');
    const inside = o.inside(c), had = inside ? null : o.paid?.of(c, id) ?? null, paid = had?.charged ? had : null;
    // Without the right to see the audit, it must look as if there were none.
    const audit = inside || paid || !o.paid || o.practice(id) ? result(id) : null;
    need(audit, 'There is no audit to ask about yet.', 404);
    const ready = prepared(id).find((a) => a.q === last.text);
    if (ready) return c.text(ready.a);
    need(brain, 'Your own questions need a Claude key on this server. The questions above are answered already.', 503);
    need(inside || paid || !o.paid, 'Your own questions come with a paid audit. The questions above are answered already.', 403);
    need(chatLimit(o.ip(c)) && (inside || visitorChats(o.ip(c))), 'That is a lot of questions. Wait a while.', 429);
    need(!chats.full, 'Claude is busy. Try again in a minute.', 429);
    const from = load(id);
    need(from, 'There is no audit to ask about yet.', 404);
    // A question is counted before Claude is asked, and given back when no answer came.
    need(!paid || o.paid!.question(paid.wallet, id), `The ${QUESTIONS} questions of this audit are used up.`, 429);
    const context = `${describeShop(from.reading, from.x)}\n\n${describeAudit(audit)}`;
    const most = brain.most('chat', context + CHAT + turns.map((t) => t.text).join(''), []);
    const stop = new AbortController(), encode = new TextEncoder();
    // The answer starts when the first words are there. Until then a problem can still be told as one.
    return new Promise<Response>((answer) => {
      let out: ReadableStreamDefaultController<Uint8Array> | null = null, gone = false;
      const open = () => { if (!out) answer(new Response(new ReadableStream<Uint8Array>({ start: (s) => void (out = s), cancel: () => { gone = true; stop.abort(); } }), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } })); return out!; };
      const onText = (s: string) => { if (!gone) open().enqueue(encode.encode(s)); };
      const finish = () => { if (!gone) open().close(); };
      const back = () => { if (paid && !out) o.paid!.unask(paid.wallet, id); };
      chats.run(() => money.pay(most, () => brain.chat({ system: CHAT, context, turns, signal: stop.signal, onText }), inside ? undefined : paid?.wallet ?? o.who(c))).then(
        (r) => { if (typeof r !== 'string') { if (paid) o.paid!.cost(paid.wallet, id, r.cost); return finish(); } back(); answer(c.json({ error: r === 'busy' ? 'Claude is busy. Try again in a minute.' : 'Claude has answered all it may today. Come back tomorrow. Your question was not counted.' }, 429)); },
        (e) => {
          if (!(e instanceof BrainError)) console.error('[ask]', e);
          if (paid && e instanceof BrainError && e.cost) o.paid!.cost(paid.wallet, id, e.cost);
          back();
          const message = e instanceof BrainError ? (inside ? e.message : forAll(e.message)) : 'The answer stopped because of an unexpected error.';
          if (!out) return answer(c.json({ error: message }, 503));
          onText('\n\nThe answer broke off here. Ask again.'); finish();
        });
    });
  });

  return { start, view, busy, result, state: (id: string): 'done' | 'busy' | 'none' => { const st = find(id)?.status; return st === 'done' ? 'done' : st === 'waiting' || st === 'running' ? 'busy' : 'none'; }, canStart: (id: string) => !!load(id), failed: (id: string) => find(id)?.status === 'failed', short: (id: string) => (db.prepare("SELECT json_extract(result, '$.score') AS score, json_array_length(result, '$.issues') AS issues FROM audits WHERE inspection_id = ? AND status = 'done'").get(id) as { score: number; issues: number } | undefined) ?? { score: null, issues: null }, get spent() { return money.spent; } };
}
