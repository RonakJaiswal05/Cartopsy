import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { demoStore, demoStores } from '../demo/catalogue.ts';
import { repairs, type Repair } from '../demo/faults.ts';
import { fontFile, imageFile, sectionNames, sectionSource, type DemoState, type Installed, type Slot } from '../demo/server.ts';
import { inspect, type Inspection } from '../inspect/crawl.ts';
import { launchBrowser } from '../inspect/render.ts';
import { rules, REACH } from '../inspect/rank.ts';
import { compare } from '../inspect/compare.ts';
import { splitSection } from '../liquid/schema.ts';
import { GuardError, isDemoHost, parsePublicUrl } from '../net/guard.ts';
import { readOut, sampleSize, sequential, simulateDays } from '../stats/index.ts';
import { newId, saveSetting, setting, type Db } from './db.ts';
import { addAuth } from './auth.ts';
import { addAudits } from './audits.ts';
import type { Brain } from '../audit/claude.ts';
import type { Reading } from '../inspect/survey.ts';
import { bucket, network, queue } from './limits.ts';

export interface AppOptions { db: Db; dataDir: string; origins: () => string[]; demoPorts: () => Record<string, number>; clientIp?: (c: Context) => string; browser?: boolean; selfUrl: () => string; password?: string; secureCookie?: boolean; hosted?: boolean;
  /** Claude, when there is a key. Without one only the practice shops have an audit. */ brain?: Brain; /** Dollars a day. */ dailyLimit?: number;
  /** Anyone may paste a shop. Everything else still needs the password. */ publicAudits?: boolean; publicDaily?: number }
export interface Agency { name: string; email: string; accent: string; logo: string | null }
const DEFAULT_AGENCY: Agency = { name: 'Your studio', email: '', accent: '#1d4f91', logo: null };

type Status = 400 | 403 | 404 | 409 | 413 | 429 | 503;
export class HttpError extends Error { status: Status; constructor(status: Status, message: string) { super(message); this.status = status; } }
export function need(ok: unknown, message: string, status: HttpError['status'] = 400): asserts ok { if (!ok) throw new HttpError(status, message); }
export const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function createApp(o: AppOptions) {
  const { db } = o;
  const app = new Hono();
  const shots = join(o.dataDir, 'shots');
  mkdirSync(shots, { recursive: true });
  const jobs = queue(2, 6), pdfs = queue(1, 4);
  const inspectLimit = bucket(12, 4), collectLimit = bucket(240, 240), pdfLimit = bucket(6, 6), writeLimit = bucket(120, 120);
  const ip = (c: Context) => network(o.clientIp?.(c) ?? 'local');
  let secret = setting<string>(db, 'secret', '');
  if (!secret) saveSetting(db, 'secret', (secret = randomBytes(32).toString('hex')));

  app.onError((e, c) => {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
    if (e instanceof GuardError) return c.json({ error: e.message, code: e.code }, 400);
    if (e instanceof SyntaxError) return c.json({ error: 'The request was not valid JSON.' }, 400);
    console.error(e);
    return c.json({ error: 'Something went wrong on our side.' }, 500);
  });

  /* ---------- every request ---------- */
  app.use('*', async (c, next) => {
    // A page on another site could point its own domain at 127.0.0.1 and read our data; an unknown Host is refused.
    const host = c.req.header('host') ?? '';
    const path = c.req.path;
    if (path !== '/collect' && !o.origins().some((x) => new URL(x).host === host)) return c.text('Unknown host', 403);
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && path !== '/collect' && path !== '/login') {
      const origin = c.req.header('origin');
      if (!origin || !o.origins().includes(origin)) return c.json({ error: 'This request came from another site.' }, 403);
      if (!/^application\/json/.test(c.req.header('content-type') ?? '')) return c.json({ error: 'Send JSON.' }, 400);
      if (!writeLimit(ip(c))) return c.json({ error: 'Too many requests. Wait a moment.' }, 429);
    }
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'same-origin');
    if (path.startsWith('/api/')) c.header('Cache-Control', 'no-store');
  });
  // Open to everyone: what shoppers send, what clients are sent, and the bundled pictures. All else is for the owner.
  const reported = db.prepare('SELECT 1 FROM reports WHERE inspection_id = ? OR before_id = ?');
  /** Visitors see what visitors asked for, and the practice shops. What the owner looks at is private. */
  const shared = db.prepare('SELECT host, visitor FROM inspections WHERE id = ?');
  const forVisitors = (id: string) => { const r = shared.get(id) as { host: string; visitor: number } | undefined; return !r || !!r.visitor || !!demoStore(r.host); };
  const ids = (path: string) => path.match(/^\/api\/inspections\/([\w-]+)/)?.slice(1) ?? path.match(/^\/api\/compare\/([\w-]+)\/([\w-]+)$/)?.slice(1) ?? path.match(/^\/shots\/([\w-]+)-(?:home|collection|product|cart)-(?:phone|desktop)\.jpg$/)?.slice(1) ?? [];
  const openToAll = (c: Context) => !!o.publicAudits && ids(c.req.path).every(forVisitors) && (c.req.method === 'GET'
    ? /^\/api\/(inspections\/[\w-]+|compare\/[\w-]+\/[\w-]+|stores|demo|sections|rules)$|^\/shots\/[\w-]+-(home|collection|product|cart)-(phone|desktop)\.jpg$/.test(c.req.path)
    : c.req.method === 'POST' && /^\/api\/inspections(\/[\w-]+\/ask)?$/.test(c.req.path));
  const { inside } = addAuth(app, {
    about: () => ({ public: !!o.publicAudits, claude: !!o.brain }), password: o.password, ip, origins: o.origins, secure: !!o.secureCookie,
    isOpen: (c) => {
      if (openToAll(c)) return true;
      const shot = c.req.path.match(/^\/shots\/([\w-]+)-(home|collection|product|cart)-(phone|desktop)\.jpg$/);
      return c.req.path === '/collect' || c.req.path.startsWith('/demo-cdn/') || (c.req.method === 'GET' && (/^\/r\/[\w-]+\/report\.pdf$|^\/api\/reports\/[\w-]+$/.test(c.req.path) || (!!shot && !!reported.get(shot[1], shot[1]))));
    },
  });
  const readLimit = bucket(300, 240);
  app.use('/api/*', async (c, next) => (c.req.method === 'GET' && !inside(c) && !readLimit(ip(c)) ? c.json({ error: 'Too many requests. Wait a moment.' }, 429) : next()));
  app.use('/api/*', bodyLimit({ maxSize: 700_000, onError: (c) => c.json({ error: 'That is too large.' }, 413) }));
  app.use('/collect', bodyLimit({ maxSize: 2_000, onError: (c) => c.body(null, 413) }));

  /* ---------- inspections ---------- */
  const demoState = (key: string) => setting<DemoState>(db, `demo:${key}`, { repairs: [], installed: [] });
  const row = (id: string) => db.prepare('SELECT id, host, url, status, error, started, finished, result, visitor FROM inspections WHERE id = ?').get(id) as Record<string, any> | undefined;
  /** Up to a megabyte of page text, so it is fetched only when Claude needs it. */
  const readingOf = (id: string) => (db.prepare('SELECT reading FROM inspections WHERE id = ?').get(id) as { reading: string | null } | undefined)?.reading ?? null;
  const full = (id: string) => { const r = row(id); need(r?.status === 'done', 'That inspection was not found.', 404); return { ...(JSON.parse(r.result) as Inspection), id, started: r.started as number }; };
  const steps = new Map<string, { step: string; detail?: string; at: number }[]>();

  const forget = (id: string) => {
    for (const f of readdirSync(shots)) if (f.startsWith(`${id}-`)) rmSync(join(shots, f), { force: true });
    db.prepare('DELETE FROM inspections WHERE id = ?').run(id);
  };
  /** What visitors asked for is kept for two weeks, unless a client report uses it. */
  const tidy = () => { for (const { id } of db.prepare("SELECT id FROM inspections WHERE visitor = 1 AND started < ? AND status IN ('done','failed') AND id NOT IN (SELECT inspection_id FROM reports UNION SELECT before_id FROM reports WHERE before_id IS NOT NULL)").all(Date.now() - 14 * 86_400_000) as { id: string }[]) forget(id); };
  tidy();
  setInterval(tidy, 6 * 3_600_000).unref();
  const visitorLimit = bucket(4, 4 / 60);
  /** A visitor in the spending table. Not the address itself. */
  const who = (c: Context) => createHmac('sha256', secret).update(ip(c)).digest('base64url').slice(0, 12);
  const audits = addAudits(app, { db, shots, ip, who, inside, row, readingOf, brain: o.brain, dailyLimit: o.dailyLimit ?? 3 });

  /** What the home page shows of a shop, so that it need not open every report. */
  const summary = (x: Inspection) => ({ name: x.profile.name, findings: x.findings.length, top: x.findings[0]?.score ?? 0, lcpMs: x.metrics.find((m) => m.page === 'product')?.lcpMs ?? null, shot: x.pages.find((p) => p.kind === 'home')?.desktop ?? null });
  const startInspection = (url: URL, visitor?: string) => {
    const id = newId();
    const host = url.hostname.toLowerCase();
    db.prepare("INSERT INTO inspections (id, host, asked, url, status, started, visitor) VALUES (?, ?, ?, ?, 'queued', ?, ?)").run(id, host, host, `${url.origin}/`, Date.now(), visitor ? 1 : 0);
    const store = demoStore(host), untouched = () => { const s = store && demoState(store.key); return !!s && !s.repairs.length && !s.installed.length; }, before = untouched();
    steps.set(id, []);
    void jobs.run(async () => {
      db.prepare("UPDATE inspections SET status = 'running' WHERE id = ?").run(id);
      try {
        const { reading, ...result } = await inspect(url.href, { shotDir: shots, id, browser: o.browser, progress: (step, detail) => steps.get(id)?.push({ step, detail, at: Date.now() }) });
        db.prepare("UPDATE inspections SET status = 'done', finished = ?, host = ?, result = ?, reading = ?, summary = ? WHERE id = ?").run(Date.now(), result.host, JSON.stringify(result), JSON.stringify(reading satisfies Reading), JSON.stringify(summary(result)), id);
        try { audits.start(id, before && untouched() ? store!.key : undefined, visitor); } catch (e) { console.error('[audit]', e); } // the inspection stands on its own
      } catch (e) {
        if (!(e instanceof GuardError)) console.error('[inspection]', e);
        db.prepare("UPDATE inspections SET status = 'failed', finished = ?, error = ? WHERE id = ?").run(Date.now(), e instanceof GuardError ? e.message : 'The inspection stopped because of an unexpected error.', id);
      } finally {
        setTimeout(() => steps.delete(id), 60_000).unref();
      }
    });
    return id;
  };

  app.post('/api/inspections', async (c) => {
    const body = (await c.req.json()) as Record<string, any> | null;
    const raw = text(body?.url, 2000);
    need(raw, 'Paste the address of a shop first.');
    const url = parsePublicUrl(/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[^/]+:\d+/.test(raw) ? raw : `${/\.test(\/|$)/.test(raw) ? 'http' : 'https'}://${raw}`);
    need(url.hostname.includes('.') || url.hostname.startsWith('['), 'That does not look like a web address. Try something like yourshop.com.');
    // A shop is known by the address that was typed and by the one it led to. A visitor is only given what a visitor asked for: the owner may be looking at something private.
    const visitor = !inside(c), host = url.hostname.toLowerCase(), practice = isDemoHost(host), theirs = visitor && !practice ? 'AND visitor = 1' : '';
    const busy = db.prepare(`SELECT id FROM inspections WHERE (host = ? OR asked = ?) AND status IN ('queued','running') ${theirs}`).get(host, host) as { id: string } | undefined;
    if (busy) return c.json({ id: busy.id });
    if (!practice) {
      const recent = db.prepare(`SELECT id FROM inspections WHERE (host = ? OR asked = ?) AND status = 'done' AND started > ? ${theirs} ORDER BY started DESC`).get(host, host, Date.now() - (visitor ? 24 * 60 : 10) * 60_000) as { id: string } | undefined;
      if (recent) {
        // The shop was read and Claude could not finish. That part can be tried again without reading it once more.
        if (visitor && o.brain && audits.failed(recent.id) && visitorLimit(ip(c))) audits.start(recent.id, undefined, who(c));
        return c.json({ id: recent.id, reused: true });
      }
    }
    need(inspectLimit(ip(c)), 'That is a lot of inspections. Wait a minute, then try again.', 429);
    need(!jobs.full, 'The queue is full. Try again in a minute.', 429);
    if (visitor) {
      const today = db.prepare('SELECT COUNT(*) AS n FROM inspections WHERE visitor = 1 AND started > ?').get(Date.now() - 86_400_000) as { n: number };
      need(today.n < (o.publicDaily ?? 60), 'That is all for today. Look at one of the example audits, or come back tomorrow.', 429);
      need(visitorLimit(ip(c)), 'You can audit four shops an hour. Try again later.', 429);
    }
    return c.json({ id: startInspection(url, visitor ? who(c) : undefined) });
  });
  app.get('/api/inspections/:id', (c) => {
    const r = row(c.req.param('id'));
    need(r, 'That inspection was not found.', 404);
    const base = { id: r.id, host: r.host, url: r.url, status: r.status, error: r.error, started: r.started, finished: r.finished, steps: steps.get(r.id) ?? [] };
    return c.json(r.status === 'done' ? { ...base, result: JSON.parse(r.result), audit: audits.view(c, r.id) } : base);
  });
  app.delete('/api/inspections/:id', (c) => {
    const id = c.req.param('id');
    const r = row(id);
    need(r, 'That inspection was not found.', 404);
    need(r.status === 'done' || r.status === 'failed', 'Wait until it has finished.', 409);
    need(!audits.busy(id), 'Wait until Claude has finished.', 409);
    forget(id);
    return c.json({ ok: true });
  });
  app.get('/api/stores', (c) => {
    const stores = new Map<string, { host: string; name: string; demo: boolean; runs: { id: string; started: number; findings: number; top: number; lcpMs: number | null; score: number | null; issues: number | null }[]; shot: unknown }>();
    // What others looked at is their business, so a visitor sees the practice shops only.
    const only = inside(c) ? '' : `AND host IN (${demoStores.map(() => '?').join(', ')})`;
    const all = db.prepare(`SELECT id, host, started, summary FROM inspections WHERE status = 'done' ${only} ORDER BY started DESC LIMIT 500`).all(...(only ? demoStores.map((d) => d.host) : [])) as { id: string; host: string; started: number; summary: string | null }[];
    for (const r of all) {
      let x = r.summary ? (JSON.parse(r.summary) as ReturnType<typeof summary>) : null;
      // From before summaries were kept.
      if (!x) { x = summary(full(r.id)); db.prepare('UPDATE inspections SET summary = ? WHERE id = ?').run(JSON.stringify(x), r.id); }
      const { name, shot, ...numbers } = x, s = stores.get(r.host) ?? { host: r.host, name, demo: isDemoHost(r.host), runs: [], shot };
      s.runs.push({ id: r.id, started: r.started, ...numbers, ...audits.short(r.id) });
      stores.set(r.host, s);
    }
    return c.json({ stores: [...stores.values()] });
  });
  app.get('/api/compare/:before/:after', (c) => {
    const a = full(c.req.param('before')), b = full(c.req.param('after'));
    need(a.host === b.host, 'Those two inspections are of different shops.');
    return c.json(compare(a, b));
  });
  app.get('/shots/:file', (c) => {
    const file = c.req.param('file');
    const path = join(shots, file);
    need(/^[\w-]+\.jpg$/.test(file) && existsSync(path), 'Not found', 404);
    return c.body(new Uint8Array(readFileSync(path)), 200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' });
  });
  app.get('/api/rules', (c) => c.json({ reach: REACH, rules: rules.map(({ check: _, ...r }) => r) }));

  /* ---------- sections and demo stores ---------- */
  app.get('/api/sections', (c) => c.json({ sections: sectionNames().map((name) => ({ name, source: sectionSource(name) })) }));
  const demoView = (key: string) => { const s = demoState(key); return { key, host: demoStore(key)!.host, name: demoStore(key)!.shop.name, brief: demoStore(key)!.brief, tagline: demoStore(key)!.tagline, visit: o.hosted ? null : `http://localhost:${o.demoPorts()[key]}`, hero: `/demo-cdn/${key}/files/${demoStore(key)!.hero}.jpg?width=800`, repairs: s.repairs, installed: s.installed.map((i) => ({ section: i.section, slot: i.slot })) }; };
  app.get('/api/demo', (c) => c.json({ stores: demoStores.map((s) => demoView(s.key)), repairs: Object.entries(repairs).map(([id, r]) => ({ id, label: r.label, detail: r.detail })) }));
  const SLOT: Record<string, Slot> = { 'sw-product-gallery': 'gallery', 'sw-delivery-estimate': 'product_form', 'sw-size-help': 'product_form', 'sw-free-shipping-progress': 'cart' };
  app.post('/api/demo/:key/install', async (c) => {
    const key = c.req.param('key');
    need(demoStore(key), 'Sections can only be installed in the bundled demo shops from here.', 404);
    const body = (await c.req.json()) as Record<string, any>;
    const section = text(body.section, 60);
    need(sectionNames().includes(section), 'That section does not exist.', 404);
    const { schema } = splitSection(sectionSource(section));
    const settings = pick(body.instance?.settings, (schema.settings ?? []).map((s) => s.id));
    const blocks = (Array.isArray(body.instance?.blocks) ? body.instance.blocks : []).slice(0, 50).flatMap((b: any, i: number) => { const def = schema.blocks?.find((x) => x.type === b?.type); return def ? [{ id: `b${i}`, type: def.type, settings: pick(b.settings, (def.settings ?? []).map((s) => s.id)) }] : []; });
    const state = demoState(key);
    const item: Installed = { section, slot: SLOT[section] ?? 'product', instance: { settings, blocks } };
    state.installed = [...state.installed.filter((i) => i.section !== section), item];
    saveSetting(db, `demo:${key}`, state);
    return c.json(demoView(key));
  });
  app.post('/api/demo/:key/repair', async (c) => {
    const key = c.req.param('key');
    need(demoStore(key), 'No such demo shop.', 404);
    const body = (await c.req.json()) as Record<string, any>;
    const list = (Array.isArray(body.repairs) ? body.repairs : []).filter((r: unknown): r is Repair => typeof r === 'string' && Object.hasOwn(repairs, r));
    saveSetting(db, `demo:${key}`, { ...demoState(key), repairs: [...new Set(list)] });
    return c.json(demoView(key));
  });
  app.post('/api/demo/:key/reset', (c) => {
    const key = c.req.param('key');
    need(demoStore(key), 'No such demo shop.', 404);
    saveSetting(db, `demo:${key}`, { repairs: [], installed: [] });
    return c.json(demoView(key));
  });
  // The studio preview runs in a sandbox with no origin, so its pictures and fonts need open access.
  app.get('/demo-cdn/:key/files/:name', (c) => {
    const file = imageFile(c.req.param('name'), Number(c.req.query('width')) || undefined);
    need(file, 'Not found', 404);
    return c.body(new Uint8Array(file), 200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' });
  });
  app.get('/demo-cdn/fonts/:name', (c) => {
    const file = fontFile(c.req.param('name'));
    need(file, 'Not found', 404);
    return c.body(new Uint8Array(file), 200, { 'Content-Type': 'font/woff2', 'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' });
  });

  /* ---------- experiments ---------- */
  type Exp = { key: string; name: string; section: string; host: string | null; control: string; share_b: number; goal: 'cart' | 'order'; base_rate: number; lift: number; simulated: number; created: number; stopped: number | null };
  const experiment = (key: string) => { const e = db.prepare('SELECT * FROM experiments WHERE key = ?').get(key) as Exp | undefined; need(e, 'That test was not found.', 404); return e; };
  const DAY = 86_400_000;
  const daysOf = (e: Exp) => {
    if (e.simulated) return (db.prepare('SELECT * FROM experiment_days WHERE experiment = ? ORDER BY day').all(e.key) as { day: number; an: number; ax: number; bn: number; bx: number }[]).map((d) => ({ day: d.day, a: { n: d.an, x: d.ax }, b: { n: d.bn, x: d.bx } }));
    // A visitor counts on the day they were first seen, together with whatever they did later.
    const rows = db.prepare(`SELECT CAST((v.ts - ?) / ${DAY} AS INTEGER) + 1 AS day, v.variant, COUNT(*) AS n, COUNT(g.visitor) AS x FROM experiment_events v LEFT JOIN experiment_events g ON g.experiment = v.experiment AND g.visitor = v.visitor AND g.event = ? WHERE v.experiment = ? AND v.event = 'view' GROUP BY 1, 2 ORDER BY 1`).all(e.created - (e.created % DAY), e.goal, e.key) as { day: number; variant: 'a' | 'b'; n: number; x: number }[];
    const out = new Map<number, { day: number; a: { n: number; x: number }; b: { n: number; x: number } }>();
    for (const r of rows) { const d = out.get(r.day) ?? { day: r.day, a: { n: 0, x: 0 }, b: { n: 0, x: 0 } }; d[r.variant] = { n: r.n, x: r.x }; out.set(r.day, d); }
    return [...out.values()];
  };
  const results = (e: Exp) => {
    const days = daysOf(e);
    const plannedPerArm = Math.min(5_000_000, sampleSize(e.base_rate, e.lift));
    const a = { n: 0, x: 0 }, b = { n: 0, x: 0 };
    const history = days.map((d) => {
      a.n += d.a.n; a.x += d.a.x; b.n += d.b.n; b.x += d.b.x;
      const s = sequential(a, b, { shareB: e.share_b, planned: plannedPerArm * 2 });
      return { day: d.day, an: a.n, ax: a.x, bn: b.n, bx: b.x, low: s.low, high: s.high, diff: s.diff };
    });
    const elapsed = e.simulated ? days.length : days.length ? Math.floor(((e.stopped ?? Date.now()) - e.created) / DAY) : 0;
    const { posterior, ...rest } = readOut(a, b, { shareB: e.share_b, plannedPerArm, days: elapsed });
    const { lifts, ...summary } = posterior;
    const lo = lifts[Math.floor(lifts.length * 0.002)], hi = lifts[Math.floor(lifts.length * 0.998)], bins = Array(48).fill(0) as number[];
    for (const l of lifts) if (l >= lo && l < hi) bins[Math.min(47, Math.floor(((l - lo) / (hi - lo)) * 48))]++;
    return { ...rest, posterior: { ...summary, lo, hi, bins }, a, b, history, plannedPerArm, elapsed };
  };
  app.get('/api/experiments', (c) => c.json({ experiments: (db.prepare('SELECT * FROM experiments ORDER BY created DESC').all() as Exp[]).map((e) => { const r = results(e); return { ...e, verdict: r.verdict, progress: r.progress, visitors: r.a.n + r.b.n }; }) }));
  app.get('/api/experiments/:key', (c) => { const e = experiment(c.req.param('key')); return c.json({ experiment: e, results: results(e) }); });
  app.post('/api/experiments', async (c) => {
    const b = (await c.req.json()) as Record<string, any>;
    const name = text(b.name, 80), section = text(b.section, 60), base = Number(b.baseRate), lift = Number(b.lift), share = Number(b.shareB ?? 0.5);
    need(name, 'Give the test a name.');
    need(sectionNames().includes(section), 'Choose a section to test.');
    need(base > 0.0005 && base < 0.9, 'The current rate must be between 0.05% and 90%.');
    need(lift >= 0.01 && lift <= 5 && base * (1 + lift) < 1, 'The smallest lift worth finding must be between 1% and 500%.');
    need(share >= 0.05 && share <= 0.95, 'Each variant needs at least 5% of visitors.');
    const key = `${section.replace(/^sw-/, '').slice(0, 24)}-${newId(4).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`;
    db.prepare('INSERT INTO experiments (key, name, section, host, control, share_b, goal, base_rate, lift, simulated, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(key, name, section, text(b.host, 200) || null, b.control === 'nothing' ? 'nothing' : 'variant', share, b.goal === 'order' ? 'order' : 'cart', base, lift, b.simulated ? 1 : 0, Date.now());
    return c.json({ key });
  });
  app.post('/api/experiments/:key/simulate', async (c) => {
    const e = experiment(c.req.param('key'));
    need(e.simulated, 'Made-up visitors can only be added to a simulated test.', 409);
    const b = (await c.req.json()) as Record<string, any>;
    const rateA = Number(b.rateA), rateB = Number(b.rateB), perDay = Math.round(Number(b.perDay)), days = Math.round(Number(b.days)), loss = Number(b.lossB ?? 0), seed = Math.round(Number(b.seed ?? 1));
    need(rateA > 0 && rateA < 1 && rateB > 0 && rateB < 1 && perDay >= 10 && perDay <= 200_000 && days >= 0 && days <= 90 && loss >= 0 && loss < 1 && Number.isFinite(seed), 'Those numbers are out of range.');
    db.exec('BEGIN');
    db.prepare('DELETE FROM experiment_days WHERE experiment = ?').run(e.key);
    const put = db.prepare('INSERT INTO experiment_days VALUES (?, ?, ?, ?, ?, ?)');
    for (const d of simulateDays({ rateA, rateB, perDay, days, shareB: e.share_b, lossB: loss, seed })) put.run(e.key, d.day, d.a.n, d.a.x, d.b.n, d.b.x);
    db.exec('COMMIT');
    return c.json({ experiment: e, results: results(e) });
  });
  app.post('/api/experiments/:key/stop', (c) => { const e = experiment(c.req.param('key')); db.prepare('UPDATE experiments SET stopped = ? WHERE key = ?').run(Date.now(), e.key); return c.json({ ok: true }); });
  app.delete('/api/experiments/:key', (c) => { db.prepare('DELETE FROM experiments WHERE key = ?').run(experiment(c.req.param('key')).key); return c.json({ ok: true }); });

  // Public: called by shoppers' browsers from other sites. Always answers the same way, so it reveals nothing.
  app.options('/collect', (c) => c.body(null, 204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Max-Age': '86400' }));
  app.post('/collect', async (c) => {
    c.header('Access-Control-Allow-Origin', '*');
    if (!collectLimit(ip(c))) return c.body(null, 429);
    try {
      const e = JSON.parse(await c.req.text());
      if (typeof e.k !== 'string' || typeof e.v !== 'string' || !/^[a-z0-9]{8,40}$/.test(e.v) || !['a', 'b'].includes(e.b) || !['view', 'cart', 'order'].includes(e.e)) return c.body(null, 204);
      const exp = db.prepare('SELECT * FROM experiments WHERE key = ? AND stopped IS NULL AND simulated = 0').get(e.k) as Exp | undefined;
      if (!exp) return c.body(null, 204);
      // The visitor id is only ever stored as a keyed hash that differs per test.
      const visitor = createHmac('sha256', secret).update(`${exp.key}:${e.v}`).digest('base64url').slice(0, 22);
      const seen = db.prepare("SELECT variant FROM experiment_events WHERE experiment = ? AND visitor = ? AND event = 'view'").get(exp.key, visitor) as { variant: string } | undefined;
      if (e.e !== 'view' && !seen) return c.body(null, 204);
      db.prepare('INSERT INTO experiment_events (experiment, visitor, event, variant, ts) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING').run(exp.key, visitor, e.e, seen?.variant ?? e.b, Date.now());
    } catch { /* malformed beacons are dropped */ }
    return c.body(null, 204);
  });

  /* ---------- agency and reports ---------- */
  app.get('/api/agency', (c) => c.json(setting(db, 'agency', DEFAULT_AGENCY)));
  app.put('/api/agency', async (c) => {
    const b = (await c.req.json()) as Record<string, any>;
    const logo = b.logo == null ? null : checkLogo(b.logo);
    const accent = /^#[0-9a-f]{6}$/i.test(b.accent) ? b.accent : DEFAULT_AGENCY.accent;
    const agency: Agency = { name: text(b.name, 80) || DEFAULT_AGENCY.name, email: text(b.email, 120), accent, logo };
    saveSetting(db, 'agency', agency);
    return c.json(agency);
  });
  app.post('/api/reports', async (c) => {
    const b = (await c.req.json()) as Record<string, any>;
    const x = full(text(b.inspection, 40));
    const before = b.before ? full(text(b.before, 40)) : null;
    need(!before || before.host === x.host, 'Those two inspections are of different shops.');
    const token = newId(18);
    db.prepare('INSERT INTO reports (token, inspection_id, before_id, client, note, created) VALUES (?, ?, ?, ?, ?, ?)').run(token, x.id, before?.id ?? null, text(b.client, 120), text(b.note, 2000), Date.now());
    return c.json({ token });
  });
  app.get('/api/reports/:token', (c) => {
    const r = db.prepare('SELECT * FROM reports WHERE token = ?').get(c.req.param('token')) as { inspection_id: string; before_id: string | null; client: string; note: string; created: number } | undefined;
    need(r, 'This report does not exist or has been removed.', 404);
    const x = full(r.inspection_id);
    const { profile, ...rest } = x;
    return c.json({ agency: setting(db, 'agency', DEFAULT_AGENCY), client: r.client || profile.name, note: r.note, created: r.created, inspection: { ...rest, name: profile.name }, audit: audits.result(x.id), comparison: r.before_id ? compare(full(r.before_id), x) : null });
  });
  app.get('/r/:token/report.pdf', async (c) => {
    const token = c.req.param('token');
    need(db.prepare('SELECT 1 FROM reports WHERE token = ?').get(token), 'This report does not exist or has been removed.', 404);
    need(pdfLimit(ip(c)), 'Too many PDFs at once. Wait a moment.', 429);
    need(!pdfs.full, 'Several PDFs are being made. Try again in a minute.', 429);
    return pdfs.run(() => makePdf(c, token));
  });
  const makePdf = async (c: Context, token: string) => {
    const browser = await launchBrowser();
    if (!browser) return c.text('A PDF needs Chrome or Chromium on this computer. Open the report and use Print > Save as PDF instead.', 503);
    const timer = setTimeout(() => void browser.close().catch(() => {}), 45_000);
    try {
      const context = await browser.newContext({ serviceWorkers: 'block' });
      // This browser has no guard proxy, so it may open our own pages and nothing else.
      const self = new URL(o.selfUrl()).origin;
      await context.route('**/*', (r) => (new URL(r.request().url()).origin === self ? r.continue() : r.abort()));
      const page = await context.newPage();
      await page.goto(`${o.selfUrl()}/r/${token}`, { waitUntil: 'networkidle', timeout: 20_000 });
      await page.waitForSelector('[data-report-ready]', { timeout: 10_000 });
      const pdf = await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true, tagged: true, outline: true });
      return c.body(new Uint8Array(pdf), 200, { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="shop-report.pdf"' });
    } finally {
      clearTimeout(timer);
      await browser.close();
    }
  };
  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));
  return { app, startInspection, demoState, audits };
}

const pick = (from: unknown, ids: (string | undefined)[]) => {
  const src = from && typeof from === 'object' ? (from as Record<string, unknown>) : {};
  const ok = (v: unknown) => v == null || typeof v === 'boolean' || typeof v === 'number' || (typeof v === 'string' && v.length < 5000) || (Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === 'string' && x.length < 300));
  return Object.fromEntries(ids.filter((id): id is string => !!id && Object.hasOwn(src, id) && ok(src[id])).map((id) => [id, src[id]]));
};
/** Logos are checked by their first bytes, not by what the browser says they are. SVG is refused because it can carry script. */
export function checkLogo(value: unknown): string {
  const m = typeof value === 'string' ? value.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/) : null;
  need(m, 'Use a PNG, JPEG or WebP picture.');
  const bytes = Buffer.from(m[2], 'base64');
  need(bytes.length <= 400_000, 'Use a logo under 400 KB.', 413);
  const kind = bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'png' : bytes.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpeg' : bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP' ? 'webp' : null;
  need(kind === m[1], 'That file is not the kind of picture it claims to be.');
  return value as string;
}
