/** Watching, with a stand-in for the rest of the server and a clock that is moved by hand. */
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import type { Access, Holder, Mine } from '../src/server/access.ts';
import { openDb } from '../src/server/db.ts';
import { registerDemoHost } from '../src/net/guard.ts';
import { addWatches, DAY, JITTER, STUCK, WEEK, startsADay, type WatchView, type WatchesView } from '../src/server/watch.ts';

const HOME = 'http://localhost:5180', T0 = Date.UTC(2026, 0, 5, 9);
const finding = (id: string, score: number) => ({ id, title: `Problem ${id}`, score });
const shop = (host: string, findings: { id: string; title: string; score: number }[], passed: string[] = []) => ({ url: `https://${host}/`, host, findings, passed: passed.map((id) => ({ id, title: id, area: 'x' })), skipped: [], pages: [], metrics: [], apps: [], profile: { name: `Shop ${host}`, currency: 'EUR', products: [] } });

function setup(o: { entitled?: (id: string) => number; holders?: Record<string, Partial<Holder>> } = {}) {
  const db = openDb(':memory:'), app = new Hono();
  let t = T0, n = 0;
  const holders: Record<string, Holder> = {};
  for (const [id, h] of Object.entries(o.holders ?? { a: {}, b: {} })) holders[id] = { id, owner: false, features: [], watches: 3, ...h };
  const started: { id: string; url: string; holder: string }[] = [], granted: [string, string][] = [], mine: Record<string, Mine[]> = {}, status = new Map<string, ReturnType<Access['status']>>();
  const oops = (s: number, m: string) => Object.assign(new Error(m), { status: s });
  const access: Access = {
    holder: (c) => holders[c.req.header('x-holder') ?? ''] ?? null,
    must: (c) => { const h = holders[c.req.header('x-holder') ?? '']; if (!h) throw oops(401, 'Enter your access code first.'); return h; },
    ip: () => 'one',
    grant: (i, h) => void granted.push([i, h]),
    mine: (h, host) => (mine[h.id] ?? []).filter((m) => !host || m.host === host),
    read: (url, h) => { const id = `r${++n}`; started.push({ id, url: url.href, holder: h.id }); status.set(id, 'queued'); db.prepare("INSERT INTO inspections (id, host, url, status, started) VALUES (?, ?, ?, 'queued', ?)").run(id, url.hostname, url.href, t); return id; },
    status: (id) => status.get(id) ?? 'gone',
  };
  app.onError((e, c) => c.json({ error: e.message }, ((e as { status?: number }).status ?? ('code' in e ? 400 : 500)) as 400));
  const watches = addWatches(app, { db, access, now: () => t, random: () => 0.5, timer: false, entitled: o.entitled });
  const call = async (holder: string, path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') => {
    const r = await app.request(HOME + path, { method, headers: { 'x-holder': holder, ...(method === 'GET' ? {} : { origin: HOME, 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: (await r.json()) as any };
  };
  /** The reading ends, as the real server would write it. */
  const done = (id: string, findings: { id: string; title: string; score: number }[], passed: string[] = []) => {
    const host = (db.prepare('SELECT host FROM inspections WHERE id = ?').get(id) as { host: string }).host;
    db.prepare("UPDATE inspections SET status = 'done', finished = ?, result = ? WHERE id = ?").run(t, JSON.stringify(shop(host, findings, passed)), id); status.set(id, 'done');
  };
  const list = async (holder: string) => (await call(holder, '/api/watches')).json as WatchesView;
  const add = async (holder: string, url: string) => (await call(holder, '/api/watches', { url })).json as WatchView;
  return { db, app, access, watches, call, done, list, add, started, granted, mine, status, holders, later: (ms: number) => void (t += ms), now: () => t, tick: () => watches.tick() };
}

describe('watching a shop', () => {
  it('reads a new shop at once, keeps the score, and plans the next check a week later', async () => {
    const s = setup();
    const w = await s.add('a', 'kettle.example');
    expect(w).toMatchObject({ host: 'kettle.example', name: 'kettle.example', last: null, history: [], change: null, failing: null, checking: true });
    await s.tick();
    expect(s.started).toEqual([{ id: 'r1', url: 'https://kettle.example/', holder: 'a' }]);
    expect(s.granted).toEqual([['r1', 'a']]);
    await s.tick(); expect(s.started).toHaveLength(1); // still running: nothing new
    s.done('r1', [finding('slow', 50), finding('alt', 20)]);
    await s.tick();
    const [now] = (await s.list('a')).watches;
    expect(now.name).toBe('Shop kettle.example');
    expect(now.last).toEqual({ id: 'r1', at: s.now(), checks: 92, findings: 2 });
    expect(now.history).toHaveLength(1); expect(now.change).toBeNull(); expect(now.checking).toBe(false);
    expect(now.next! - s.now()).toBe(WEEK + JITTER / 2);
    s.later(WEEK); await s.tick(); expect(s.started).toHaveLength(1); // not before the jitter is over
  });

  it('says what got worse and what was fixed, until the holder has seen it', async () => {
    const s = setup();
    const w = await s.add('a', 'https://kettle.example/products/x?y=1');
    await s.tick(); s.done('r1', [finding('slow', 50), finding('alt', 20)], ['ssl']); await s.tick();
    s.later(WEEK + JITTER); await s.tick(); expect(s.started[1].url).toBe('https://kettle.example/');
    s.done('r2', [finding('slow', 80), finding('ssl', 90)], ['alt']); await s.tick();
    let [now] = (await s.list('a')).watches;
    expect(now.history.map((h) => h.id)).toEqual(['r1', 'r2']);
    expect(now.change).toMatchObject({ before: 92, after: 81, worse: ['Problem ssl', 'Problem slow'], fixed: ['Problem alt'], seen: false });
    expect((await s.call('a', `/api/watches/${w.id}/seen`, {})).json.change.seen).toBe(true);
    // A week in which nothing moved: the old news goes once it was seen.
    s.later(WEEK + JITTER); await s.tick(); s.done('r3', [finding('slow', 80), finding('ssl', 90)], ['alt']); await s.tick();
    [now] = (await s.list('a')).watches;
    expect(now.history).toHaveLength(3); expect(now.change).toBeNull();
  });

  it('keeps news that was not seen through a quiet week', async () => {
    const s = setup(); await s.add('a', 'kettle.example');
    await s.tick(); s.done('r1', [finding('slow', 50)]); await s.tick();
    s.later(WEEK + JITTER); await s.tick(); s.done('r2', []); await s.tick();
    s.later(WEEK + JITTER); await s.tick(); s.done('r3', []); await s.tick();
    expect((await s.list('a')).watches[0].change).toMatchObject({ before: 94, after: 100, seen: false });
  });

  it('takes a reading from today as the first point instead of reading again', async () => {
    const s = setup();
    s.mine.a = [{ id: 'old', host: 'kettle.example', name: 'Kettlewick', started: T0 - 3_600_000, findings: 4, checks: 77, score: null }, { id: 'older', host: 'other.example', name: 'O', started: T0 - 5 * DAY, findings: 1, checks: 90, score: null }];
    const w = await s.add('a', 'kettle.example');
    expect(w).toMatchObject({ name: 'Kettlewick', checking: false, last: { id: 'old', at: T0 - 3_600_000, checks: 77, findings: 4 } });
    expect(w.next! - s.now()).toBe(WEEK + JITTER / 2);
    const x = await s.add('a', 'other.example'); expect(x.last).toBeNull(); // five days old: read again
    await s.tick(); expect(s.started.map((r) => r.url)).toEqual(['https://other.example/']);
  });

  it('has one reading in flight at a time, for everybody together', async () => {
    const s = setup(); await s.add('a', 'one.example'); await s.add('b', 'two.example'); await s.add('a', 'three.example');
    await s.tick(); await s.tick(); expect(s.started).toHaveLength(1);
    s.done('r1', []); await s.tick(); expect(s.started).toHaveLength(2);
    s.done('r2', []); await s.tick(); expect(s.started).toHaveLength(3);
    expect(new Set(s.started.map((r) => r.url)).size).toBe(3);
  });

  it('does not lose or repeat a run when the server starts again', async () => {
    const s = setup(); await s.add('a', 'kettle.example'); await s.tick();
    // A new process on the same database, with the reading still out.
    const again = addWatches(new Hono(), { db: s.db, access: s.access, now: s.now, random: () => 0.5, timer: false });
    await again.tick(); expect(s.started).toHaveLength(1);
    s.done('r1', [finding('slow', 50)]);
    await again.tick(); await s.tick(); await again.tick();
    const [w] = (await s.list('a')).watches;
    expect(w.history).toHaveLength(1); expect(s.started).toHaveLength(1);
    // The same reading handed in twice is still one point.
    s.db.prepare('UPDATE watches SET pending = ? WHERE id = ?').run('r1', w.id); await s.tick();
    expect((await s.list('a')).watches[0].history).toHaveLength(1);
  });

  it('tries again the next day, and stops after three failures in a row with a reason', async () => {
    const s = setup(); const w = await s.add('a', 'kettle.example');
    await s.tick(); s.status.set('r1', 'failed'); await s.tick();
    let [now] = (await s.list('a')).watches;
    expect(now.failing).toMatch(/tomorrow/); expect(now.next).toBe(s.now() + DAY);
    s.later(DAY); await s.tick(); s.status.delete('r2'); await s.tick(); // gone counts as failed
    s.later(DAY); await s.tick(); s.later(STUCK + 1); await s.tick(); // never finishes
    [now] = (await s.list('a')).watches;
    expect(now.next).toBeNull(); expect(now.failing).toMatch(/three times/); expect(now.checking).toBe(false);
    s.later(30 * DAY); await s.tick(); expect(s.started).toHaveLength(3);
    // The holder can start it again by hand, and a good run clears the reason.
    expect((await s.call('a', `/api/watches/${w.id}/run`, {})).json).toMatchObject({ failing: null, checking: true });
    await s.tick(); s.done('r4', []); await s.tick();
    expect((await s.list('a')).watches[0]).toMatchObject({ failing: null, last: { id: 'r4', checks: 100 } });
  });

  it('a failure between two good runs does not count towards three', async () => {
    const s = setup(); await s.add('a', 'kettle.example');
    for (let i = 1; i <= 6; i++) { await s.tick(); if (i % 2) s.status.set(`r${i}`, 'failed'); else s.done(`r${i}`, []); await s.tick(); s.later(WEEK + JITTER); }
    expect((await s.list('a')).watches[0]).toMatchObject({ failing: null }); expect(s.started).toHaveLength(6);
  });

  it('checks now at most once a day for each watch', async () => {
    const s = setup(); const w = await s.add('a', 'kettle.example');
    expect((await s.call('a', `/api/watches/${w.id}/run`, {})).status).toBe(409); // the first check is already on its way
    await s.tick(); s.done('r1', []); await s.tick();
    const first = await s.call('a', `/api/watches/${w.id}/run`, {});
    expect(first.status).toBe(200); expect(first.json.runAgain).toBe(s.now() + DAY);
    await s.tick(); s.done('r2', []); await s.tick();
    expect((await s.call('a', `/api/watches/${w.id}/run`, {})).status).toBe(429);
    s.later(DAY); expect((await s.call('a', `/api/watches/${w.id}/run`, {})).status).toBe(200);
  });
});

describe('who may watch what', () => {
  it('two holders never see or change each other\'s shops', async () => {
    const s = setup(); const mine = await s.add('a', 'kettle.example'); await s.add('b', 'kettle.example'); await s.add('b', 'salt.example');
    await s.tick(); s.done('r1', [finding('slow', 50)]); await s.tick();
    expect((await s.list('a')).watches.map((w) => w.host)).toEqual(['kettle.example']);
    expect((await s.list('b')).watches.map((w) => w.host)).toEqual(['kettle.example', 'salt.example']);
    expect((await s.list('b')).watches[0].id).not.toBe(mine.id);
    for (const [path, method] of [[`/api/watches/${mine.id}`, 'DELETE'], [`/api/watches/${mine.id}/seen`, 'POST'], [`/api/watches/${mine.id}/run`, 'POST']] as const) expect((await s.call('b', path, {}, method)).status).toBe(404);
    expect((await s.list('a')).watches).toHaveLength(1);
    expect((await s.list('a')).watches[0].history).toHaveLength(1);
    expect((await s.list('b')).watches[0].history).toHaveLength(0);
  });

  it('needs a holder with room for a shop', async () => {
    const s = setup({ holders: { a: {}, free: { watches: 0 } } });
    expect((await s.call('nobody', '/api/watches')).status).toBe(401);
    for (const [path, method] of [['/api/watches', 'GET'], ['/api/watches', 'POST'], ['/api/watches/x', 'DELETE'], ['/api/watches/x/seen', 'POST'], ['/api/watches/x/run', 'POST']] as const) {
      const r = await s.call('free', path, method === 'GET' ? undefined : { url: 'kettle.example' }, method);
      expect(r.status).toBe(403); expect(r.json.error).toMatch(/paid pack/);
    }
  });

  it('watches a host once, up to the limit, and only on the public web', async () => {
    const s = setup({ holders: { a: { watches: 2 } } });
    registerDemoHost('practice.test', 5999);
    expect((await s.call('a', '/api/watches', { url: 'kettle.example' })).status).toBe(200);
    expect((await s.call('a', '/api/watches', { url: 'https://KETTLE.example/cart' })).status).toBe(409);
    for (const url of ['http://127.0.0.1/', 'http://10.0.0.8/', 'http://[::1]/', 'localhost', 'http://printer.local/', 'ftp://kettle.example/', 'https://user:pw@salt.example/', 'https://salt.example:8443/', 'http://169.254.169.254/latest', 'nothing.test', '']) expect((await s.call('a', '/api/watches', { url })).status, url).toBe(400);
    expect((await s.call('a', '/api/watches', { url: 'practice.test' })).status).toBe(200);
    const full = await s.call('a', '/api/watches', { url: 'salt.example' });
    expect(full.status).toBe(409); expect(full.json.error).toMatch(/watch 2 shops/);
    expect((await s.list('a'))).toMatchObject({ limit: 2 });
  });

  it('removes a watch with its history', async () => {
    const s = setup(); const w = await s.add('a', 'kettle.example'); await s.tick(); s.done('r1', []); await s.tick();
    expect((await s.call('a', `/api/watches/${w.id}`, {}, 'DELETE')).json).toEqual({ ok: true });
    expect((await s.list('a')).watches).toEqual([]);
    expect((s.db.prepare('SELECT COUNT(*) AS n FROM watch_runs').get() as { n: number }).n).toBe(0);
    expect((await s.call('a', `/api/watches/${w.id}`, {}, 'DELETE')).status).toBe(404);
  });

  it('adding and removing in a loop does not start readings without end', async () => {
    const s = setup({ holders: { a: { watches: 1 }, b: {} } });
    for (let i = 0; i < 12; i++) {
      const w = await s.add('a', `shop${i}.example`); await s.tick();
      const r = s.started.at(-1); if (r && s.status.get(r.id) === 'queued') s.done(r.id, []);
      await s.tick(); await s.call('a', `/api/watches/${w.id}`, {}, 'DELETE'); s.later(60_000);
    }
    expect(s.started).toHaveLength(startsADay(1));
    // Somebody else is not held up by it, and tomorrow it works again.
    await s.add('b', 'salt.example'); await s.tick(); expect(s.started.at(-1)!.holder).toBe('b'); s.done(s.started.at(-1)!.id, []); await s.tick();
    const w = await s.add('a', 'late.example'); await s.tick(); expect((await s.list('a')).watches[0].last).toBeNull();
    expect((await s.call('a', `/api/watches/${w.id}/run`, {})).status).toBe(409); // already waiting for its turn
    s.later(DAY); await s.tick(); expect(s.started.at(-1)).toMatchObject({ holder: 'a', url: 'https://late.example/' });
  });

  it('slows down a burst of changes', async () => {
    const s = setup(); let last = 0;
    for (let i = 0; i < 30; i++) last = (await s.call('a', '/api/watches/none', {}, 'DELETE')).status;
    expect(last).toBe(429);
  });

  it('skips, but keeps, the watches of a holder whose right ended or shrank', async () => {
    const left: Record<string, number> = { a: 3, b: 3 };
    const s = setup({ entitled: (id) => left[id] ?? 0 });
    await s.add('a', 'one.example'); s.later(1000); await s.add('a', 'two.example'); s.later(1000); await s.add('b', 'three.example');
    expect(s.started.map((r) => r.url)).toEqual(['https://one.example/']); // adding starts the first check at once
    left.a = 0;
    s.done('r1', []); await s.tick(); expect(s.started.map((r) => r.holder)).toEqual(['a', 'b']); // two.example is passed over
    s.later(1000); s.done('r2', []); await s.tick(); await s.tick();
    expect(s.started).toHaveLength(2);
    expect((s.db.prepare("SELECT COUNT(*) AS n FROM watches WHERE holder = 'a'").get() as { n: number }).n).toBe(2);
    // It comes back smaller: only the oldest watch is checked, the other one is shown as paused.
    left.a = 1; s.holders.a.watches = 1;
    await s.tick(); expect(s.started).toHaveLength(2);
    const { watches } = await s.list('a');
    expect(watches.map((w) => [w.host, w.paused, w.checking])).toEqual([['one.example', false, false], ['two.example', true, false]]);
    expect((await s.call('a', `/api/watches/${watches[1].id}/run`, {})).status).toBe(409);
    s.later(WEEK + JITTER); await s.tick(); expect(s.started.at(-1)!.url).toBe('https://one.example/');
    left.a = 3; s.holders.a.watches = 3; s.done('r3', []); await s.tick(); expect(s.started.at(-1)!.url).toBe('https://two.example/');
  });

  it('without `entitled`, the limit from the time of adding counts', async () => {
    const s = setup(); await s.add('a', 'one.example'); await s.tick();
    expect(s.started).toHaveLength(1);
  });

  it('keeps at most 60 points in the answer', async () => {
    const s = setup(); const w = await s.add('a', 'kettle.example');
    const put = s.db.prepare('INSERT INTO watch_runs (watch, holder, inspection, at, checks, findings) VALUES (?, ?, ?, ?, ?, ?)');
    for (let i = 0; i < 70; i++) put.run(w.id, 'a', `x${i}`, T0 - (70 - i) * WEEK, 50 + (i % 40), 3);
    const { history, last } = (await s.list('a')).watches[0];
    expect(history).toHaveLength(60); expect(history[0].id).toBe('x10'); expect(last!.id).toBe('x69');
    expect(history.every((h, i) => !i || h.at > history[i - 1].at)).toBe(true);
  });
});
