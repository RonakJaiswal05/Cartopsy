/** Clients: whose rows are whose, what a portal link gives away, and where the limits are. */
import { Hono, type Context } from 'hono';
import { describe, expect, it } from 'vitest';
import type { Access, Holder, Mine } from '../src/server/access.ts';
import { HttpError } from '../src/server/app.ts';
import { addClients, hostOf, LIMITS } from '../src/server/clients.ts';
import { openDb } from '../src/server/db.ts';

const HOME = 'http://localhost:5180', DAY = 86_400_000, T0 = Date.UTC(2026, 10, 1);
const AGENCIES: Record<string, { name: string; email: string; accent: string; logo: string | null }> = { w1: { name: 'Fennel and Rook', email: 'hello@fennelrook.example', accent: '#7a1f5c', logo: null }, w2: { name: 'Other Studio', email: 'other@studio.example', accent: '#123456', logo: null } };

function setup() {
  const db = openDb(':memory:');
  const app = new Hono();
  app.onError((e, c) => (e instanceof HttpError ? c.json({ error: e.message }, e.status) : e instanceof SyntaxError ? c.json({ error: 'bad json' }, 400) : (console.error(e), c.json({ error: 'broke' }, 500))));
  const holders: Record<string, Holder> = {
    w1: { id: 'w1', owner: false, features: ['clients', 'reports'], watches: 0 },
    w2: { id: 'w2', owner: false, features: ['clients'], watches: 0 },
    plain: { id: 'plain', owner: false, features: [], watches: 0 },
  };
  const seen: (Mine & { holder: string })[] = [];
  let clock = T0 + 40 * DAY;
  const holder = (c: Context) => holders[c.req.header('x-holder') ?? ''] ?? null;
  const access: Access = {
    holder,
    must: (c, feature) => { const h = holder(c); if (!h) throw Object.assign(new HttpError(403, 'Enter your access code first.'), { status: 401 }); if (feature && !h.owner && !h.features.includes(feature)) throw new HttpError(403, 'Your pack does not include this.'); return h; },
    ip: () => 'one', grant: () => {}, read: () => 'x', status: () => 'done',
    mine: (h, host) => seen.filter((m) => m.holder === h.id && (!host || m.host === host)).sort((a, b) => b.started - a.started).slice(0, 500).map(({ holder: _, ...m }) => m),
  };
  addClients(app, { db, access, agencyOf: (id) => AGENCIES[id] ?? { name: 'Your studio', email: '', accent: '#1d4f91', logo: null }, now: () => clock });
  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));
  /** A reading in the database and in what a holder may see. */
  const reading = (who: string, id: string, host: string, day: number, checks: number, name = 'Kettle and Wick') => {
    db.prepare("INSERT INTO inspections (id, host, url, status, started, finished, result, visitor) VALUES (?, ?, ?, 'done', ?, ?, '{}', 0)").run(id, host, `https://${host}/`, T0 + day * DAY, T0 + day * DAY);
    seen.push({ holder: who, id, host, name, started: T0 + day * DAY, findings: 7, checks, score: null });
  };
  const report = (who: string, token: string, inspection: string, day: number) => db.prepare('INSERT INTO reports (token, inspection_id, before_id, client, note, created, holder) VALUES (?, ?, NULL, ?, ?, ?, ?)').run(token, inspection, 'Secret client label', 'A private opening note', T0 + day * DAY, who);
  const call = async (who: string | null, method: string, path: string, body?: unknown) => {
    const r = await app.request(HOME + path, { method, headers: { ...(who ? { 'x-holder': who } : {}), ...(method === 'GET' ? {} : { origin: HOME, 'content-type': 'application/json' }) }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
    return { status: r.status, json: (await r.json()) as any };
  };
  const make = async (who: string, body: Record<string, unknown>) => (await call(who, 'POST', '/api/clients', body)).json.client as { id: string } & Record<string, any>;
  return { db, call, make, reading, report, tick: (ms: number) => { clock += ms; }, seen };
}

describe('clients', () => {
  it('keeps a client with its shops, and reads a pasted address as a host', async () => {
    const s = setup();
    const r = await s.call('w1', 'POST', '/api/clients', { name: '  Marlow Candle Co  ', contact: 'Ines, ines@marlowcandle.example', note: 'Pays late', status: 'active', shops: ['https://Kettlewick.example/collections/all?x=1', 'kettlewick.example', 'saltandflax.example'] });
    expect(r.status).toBe(200);
    expect(r.json.client).toMatchObject({ name: 'Marlow Candle Co', contact: 'Ines, ines@marlowcandle.example', note: 'Pays late', status: 'active', portal: null, log: [], reports: [] });
    expect(r.json.client.shops.map((x: any) => x.host)).toEqual(['kettlewick.example', 'saltandflax.example']);
    const lead = await s.make('w1', { name: 'Second' });
    expect(lead.status).toBe('lead');
    const list = (await s.call('w1', 'GET', '/api/clients')).json;
    expect(list.clients).toHaveLength(2);
    expect(list.limits).toEqual({ clients: 200, shops: 20, log: 300 });
    expect((await s.call('w1', 'GET', `/api/clients/${lead.id}`)).json.client.name).toBe('Second');
  });

  it('shows the newest and the first reading of each shop and how the score moved', async () => {
    const s = setup();
    s.reading('w1', 'r1', 'kettlewick.example', 1, 52); s.reading('w1', 'r2', 'kettlewick.example', 9, 61); s.reading('w1', 'r3', 'kettlewick.example', 20, 74);
    s.reading('w1', 'r4', 'saltandflax.example', 3, 80, 'Salt and Flax');
    // The same shop read by somebody else must not count.
    s.reading('w2', 'x1', 'kettlewick.example', 30, 5);
    const c = await s.make('w1', { name: 'Marlow', shops: ['kettlewick.example', 'saltandflax.example', 'unread.example'] });
    const [a, b, none] = c.shops;
    expect(a).toEqual({ host: 'kettlewick.example', name: 'Kettle and Wick', readings: 3, latest: { id: 'r3', at: T0 + 20 * DAY, checks: 74, score: null }, first: { id: 'r1', at: T0 + DAY, checks: 52, score: null }, change: 22 });
    expect(b).toMatchObject({ name: 'Salt and Flax', readings: 1, change: null, latest: { id: 'r4' }, first: { id: 'r4' } });
    expect(none).toEqual({ host: 'unread.example', name: 'unread.example', readings: 0, latest: null, first: null, change: null });
  });

  it('asks shop by shop when the list of readings was cut short', async () => {
    const s = setup();
    for (let i = 0; i < 500; i++) s.seen.push({ holder: 'w1', id: `f${i}`, host: 'filler.example', name: 'Filler', started: T0 + 30 * DAY + i, findings: 0, checks: 50, score: null });
    s.reading('w1', 'old1', 'kettlewick.example', 1, 40); s.reading('w1', 'old2', 'kettlewick.example', 2, 55);
    const c = await s.make('w1', { name: 'Marlow', shops: ['kettlewick.example'] });
    expect(c.shops[0]).toMatchObject({ readings: 2, change: 15 });
  });

  it('lists the report links of the client\'s shops, and only this holder\'s', async () => {
    const s = setup();
    s.reading('w1', 'r1', 'kettlewick.example', 1, 52); s.reading('w1', 'r9', 'elsewhere.example', 1, 52); s.reading('w2', 'x1', 'kettlewick.example', 2, 30);
    s.report('w1', 'tok-mine', 'r1', 5); s.report('w1', 'tok-other-shop', 'r9', 6); s.report('w2', 'tok-theirs', 'x1', 7);
    const c = await s.make('w1', { name: 'Marlow', shops: ['kettlewick.example'] });
    expect(c.reports).toEqual([{ token: 'tok-mine', host: 'kettlewick.example', client: 'Secret client label', created: T0 + 5 * DAY }]);
  });

  it('changes one thing at a time, and refuses what does not fit', async () => {
    const s = setup();
    const c = await s.make('w1', { name: 'Marlow', note: 'keep me', shops: ['kettlewick.example'] });
    s.tick(1000);
    const r = await s.call('w1', 'PUT', `/api/clients/${c.id}`, { status: 'paused' });
    expect(r.json.client).toMatchObject({ name: 'Marlow', note: 'keep me', status: 'paused' });
    expect(r.json.client.updated).toBeGreaterThan(c.updated);
    expect(r.json.client.shops).toHaveLength(1);
    for (const bad of [{ status: 'won' }, { name: '   ' }, { name: 'x'.repeat(81) }, { contact: 'x'.repeat(161) }, { note: 'x'.repeat(2001) }, { shops: 'kettlewick.example' }, { shops: ['not a shop'] }, { shops: ['localhost'] }, { shops: ['bad_host.example'] }, { shops: Array.from({ length: 21 }, (_, i) => `s${i}.example`) }, { name: 7 }])
      expect((await s.call('w1', 'PUT', `/api/clients/${c.id}`, bad)).status, JSON.stringify(bad).slice(0, 40)).toBe(400);
    expect((await s.call('w1', 'POST', '/api/clients', { contact: 'nobody' })).status).toBe(400);
    expect((await s.call('w1', 'POST', '/api/clients', [])).status).toBe(400);
    expect((await s.call('w1', 'PUT', `/api/clients/${c.id}`, { shops: Array.from({ length: 20 }, (_, i) => `s${i}.example`) })).json.client.shops).toHaveLength(20);
    expect((await s.call('w1', 'GET', `/api/clients/${c.id}`)).json.client.name).toBe('Marlow');
  });

  it('reads hosts strictly', () => {
    expect(hostOf('HTTPS://Shop.Example.com/a?b#c')).toBe('shop.example.com');
    expect(hostOf('shop.example:8443')).toBe('shop.example');
    for (const bad of ['', 'two words.example', 'nodot', '-a.example', 'a..example', 'javascript:alert(1)', 5, null, `${'a'.repeat(64)}.example`]) expect(hostOf(bad), String(bad)).toBeNull();
  });

  it('stops at 200 clients', async () => {
    const s = setup();
    const put = s.db.prepare("INSERT INTO clients (id, holder, name, status, created, updated) VALUES (?, 'w1', 'Filler', 'lead', 1, 1)");
    for (let i = 0; i < LIMITS.clients; i++) put.run(`c${i}`);
    const r = await s.call('w1', 'POST', '/api/clients', { name: 'One too many' });
    expect(r.status).toBe(409); expect(r.json.error).toMatch(/200 clients/);
    // Another holder is not held back by it.
    expect((await s.call('w2', 'POST', '/api/clients', { name: 'Fine' })).status).toBe(200);
    expect((await s.call('w1', 'GET', '/api/clients')).json.clients).toHaveLength(200);
  });

  it('keeps a dated work log that may point at a reading the holder can see', async () => {
    const s = setup();
    s.reading('w1', 'r1', 'kettlewick.example', 1, 52); s.reading('w2', 'x1', 'kettlewick.example', 2, 30);
    const c = await s.make('w1', { name: 'Marlow', shops: ['kettlewick.example'] });
    const log = `/api/clients/${c.id}/log`;
    expect((await s.call('w1', 'POST', log, { text: ' Rewrote the delivery promise ', at: T0 + 3 * DAY, reading: 'r1' })).json.client.log).toMatchObject([{ at: T0 + 3 * DAY, text: 'Rewrote the delivery promise', reading: 'r1' }]);
    const two = (await s.call('w1', 'POST', log, { text: 'Called Ines' })).json.client.log;
    expect(two.map((e: any) => e.text)).toEqual(['Called Ines', 'Rewrote the delivery promise']);
    expect(two[0]).toMatchObject({ at: T0 + 40 * DAY, reading: null });
    // Somebody else's reading and one that does not exist get the same answer.
    const theirs = await s.call('w1', 'POST', log, { text: 'x', reading: 'x1' }), nothing = await s.call('w1', 'POST', log, { text: 'x', reading: 'nope' });
    expect([theirs.status, nothing.status]).toEqual([404, 404]); expect(theirs.json).toEqual(nothing.json);
    for (const bad of [{ text: '' }, { text: 'x'.repeat(501) }, { text: 'x', at: 'yesterday' }, { text: 'x', at: T0 + 400 * DAY }, { text: 'x', at: 5 }, { at: T0 }]) expect((await s.call('w1', 'POST', log, bad)).status, JSON.stringify(bad).slice(0, 30)).toBe(400);
    expect((await s.call('w1', 'DELETE', `${log}/${two[0].id}`)).json.client.log).toHaveLength(1);
    expect((await s.call('w1', 'DELETE', `${log}/${two[0].id}`)).status).toBe(404);
  });

  it('stops a log at 300 entries', async () => {
    const s = setup();
    const c = await s.make('w1', { name: 'Marlow' });
    const put = s.db.prepare("INSERT INTO client_log (id, client, holder, at, text) VALUES (?, ?, 'w1', ?, 'Filler')");
    for (let i = 0; i < LIMITS.log; i++) put.run(`e${i}`, c.id, T0 + i);
    const r = await s.call('w1', 'POST', `/api/clients/${c.id}/log`, { text: 'One more' });
    expect(r.status).toBe(409); expect(r.json.error).toMatch(/300 entries/);
  });

  it('removes a client with its log', async () => {
    const s = setup();
    const c = await s.make('w1', { name: 'Marlow' });
    await s.call('w1', 'POST', `/api/clients/${c.id}/log`, { text: 'Called' });
    expect((await s.call('w1', 'DELETE', `/api/clients/${c.id}`)).json).toEqual({ ok: true });
    expect((await s.call('w1', 'GET', `/api/clients/${c.id}`)).status).toBe(404);
    expect((s.db.prepare('SELECT COUNT(*) AS n FROM client_log').get() as { n: number }).n).toBe(0);
  });
});

describe('two holders', () => {
  it('never shows, changes or removes the other one\'s client: every door answers 404', async () => {
    const s = setup();
    s.reading('w1', 'r1', 'kettlewick.example', 1, 52);
    const mine = await s.make('w1', { name: 'Marlow', note: 'private', shops: ['kettlewick.example'] });
    const entry = (await s.call('w1', 'POST', `/api/clients/${mine.id}/log`, { text: 'Called' })).json.client.log[0].id;
    await s.make('w2', { name: 'Theirs' });
    expect((await s.call('w2', 'GET', '/api/clients')).json.clients.map((c: any) => c.name)).toEqual(['Theirs']);
    const doors: [string, string, unknown?][] = [['GET', `/api/clients/${mine.id}`], ['PUT', `/api/clients/${mine.id}`, { name: 'Taken' }], ['DELETE', `/api/clients/${mine.id}`], ['POST', `/api/clients/${mine.id}/log`, { text: 'hello' }], ['DELETE', `/api/clients/${mine.id}/log/${entry}`], ['POST', `/api/clients/${mine.id}/portal`], ['DELETE', `/api/clients/${mine.id}/portal`]];
    for (const [method, path, body] of doors) {
      const other = await s.call('w2', method, path, body), unknown = await s.call('w2', method, path.replace(mine.id, 'no-such-client'), body);
      expect(other.status, `${method} ${path}`).toBe(404);
      expect(other.json).toEqual(unknown.json);
    }
    const still = (await s.call('w1', 'GET', `/api/clients/${mine.id}`)).json.client;
    expect(still).toMatchObject({ name: 'Marlow', note: 'private', portal: null }); expect(still.log).toHaveLength(1);
  });

  it('asks for the right on every handler but the portal', async () => {
    const s = setup();
    const c = await s.make('w1', { name: 'Marlow' });
    const doors: [string, string][] = [['GET', '/api/clients'], ['POST', '/api/clients'], ['GET', `/api/clients/${c.id}`], ['PUT', `/api/clients/${c.id}`], ['DELETE', `/api/clients/${c.id}`], ['POST', `/api/clients/${c.id}/log`], ['DELETE', `/api/clients/${c.id}/log/x`], ['POST', `/api/clients/${c.id}/portal`], ['DELETE', `/api/clients/${c.id}/portal`]];
    for (const [method, path] of doors) {
      expect((await s.call('plain', method, path, { name: 'x', text: 'x' })).status, `${method} ${path} without the feature`).toBe(403);
      expect((await s.call(null, method, path, { name: 'x', text: 'x' })).status, `${method} ${path} without a holder`).toBe(401);
    }
    expect((await s.call('w1', 'GET', `/api/clients/${c.id}`)).json.client.name).toBe('Marlow');
  });
});

describe('the portal', () => {
  const ready = async () => {
    const s = setup();
    s.reading('w1', 'r1', 'kettlewick.example', 1, 52); s.reading('w1', 'r2', 'kettlewick.example', 9, 61); s.reading('w1', 'r3', 'kettlewick.example', 20, 74);
    s.reading('w2', 'x1', 'kettlewick.example', 30, 5); s.reading('w1', 'r9', 'elsewhere.example', 2, 99);
    s.report('w1', 'tok-mine', 'r3', 21); s.report('w2', 'tok-theirs', 'x1', 31); s.report('w1', 'tok-elsewhere', 'r9', 3);
    const c = await s.make('w1', { name: 'Marlow Candle Co', contact: 'Ines, ines@marlowcandle.example', note: 'Pays late, be careful', status: 'active', shops: ['kettlewick.example', 'unread.example'] });
    await s.call('w1', 'POST', `/api/clients/${c.id}/log`, { text: 'Rewrote the delivery promise', reading: 'r3' });
    await s.make('w1', { name: 'Another client entirely', shops: ['elsewhere.example'] });
    const made = await s.call('w1', 'POST', `/api/clients/${c.id}/portal`);
    return { s, c, token: made.json.token as string, made };
  };

  it('makes a long random token and keeps only its hash', async () => {
    const { s, c, token, made } = await ready();
    expect(made.json).toEqual({ token, at: T0 + 40 * DAY });
    expect(token).toMatch(/^[\w-]{32}$/); // 24 bytes: 192 bits
    const row = s.db.prepare('SELECT * FROM clients WHERE id = ?').get(c.id) as Record<string, unknown>;
    expect(row.portal_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(token);
    const listed = (await s.call('w1', 'GET', `/api/clients/${c.id}`)).json.client;
    expect(listed.portal).toEqual({ at: T0 + 40 * DAY });
    expect(JSON.stringify(listed)).not.toContain(token);
  });

  it('gives a stranger exactly these fields and no others', async () => {
    const { s, token } = await ready();
    const r = await s.call(null, 'GET', `/api/portal/${token}`);
    expect(r.status).toBe(200);
    expect(Object.keys(r.json).sort()).toEqual(['agency', 'client', 'shops']);
    expect(Object.keys(r.json.agency).sort()).toEqual(['accent', 'logo', 'name']);
    for (const shop of r.json.shops) {
      expect(Object.keys(shop).sort()).toEqual(['history', 'host', 'name', 'reports']);
      for (const h of shop.history) expect(Object.keys(h).sort()).toEqual(['at', 'score']);
      for (const x of shop.reports) expect(Object.keys(x).sort()).toEqual(['created', 'token']);
    }
    expect(r.json).toEqual({
      agency: { name: 'Fennel and Rook', accent: '#7a1f5c', logo: null }, client: 'Marlow Candle Co',
      shops: [
        { name: 'Kettle and Wick', host: 'kettlewick.example', history: [{ at: T0 + DAY, score: 52 }, { at: T0 + 9 * DAY, score: 61 }, { at: T0 + 20 * DAY, score: 74 }], reports: [{ token: 'tok-mine', created: T0 + 21 * DAY }] },
        { name: 'unread.example', host: 'unread.example', history: [], reports: [] },
      ],
    });
    const raw = JSON.stringify(r.json);
    for (const secret of ['Pays late', 'ines@', 'Rewrote', 'hello@fennelrook', 'Another client', 'elsewhere', 'tok-theirs', 'tok-elsewhere', 'Secret client label', 'private opening', 'w1', '"r3"', 'findings']) expect(raw, secret).not.toContain(secret);
  });

  it('answers a wrong, a malformed and a revoked token in one and the same way', async () => {
    const { s, c, token } = await ready();
    const wrong = await s.call(null, 'GET', `/api/portal/${'A'.repeat(32)}`), odd = await s.call(null, 'GET', '/api/portal/x'), long = await s.call(null, 'GET', `/api/portal/${'z'.repeat(5000)}`);
    expect((await s.call('w2', 'DELETE', `/api/clients/${c.id}/portal`)).status).toBe(404);
    expect((await s.call(null, 'GET', `/api/portal/${token}`)).status).toBe(200);
    expect((await s.call('w1', 'DELETE', `/api/clients/${c.id}/portal`)).json).toEqual({ ok: true });
    const revoked = await s.call(null, 'GET', `/api/portal/${token}`);
    for (const r of [wrong, odd, long, revoked]) { expect(r.status).toBe(404); expect(r.json).toEqual(wrong.json); }
    expect((await s.call('w1', 'GET', `/api/clients/${c.id}`)).json.client.portal).toBeNull();
    // The client's id is not a way in either.
    expect((await s.call(null, 'GET', `/api/portal/${c.id}`)).status).toBe(404);
  });

  it('replaces the link: the old one stops and the new one works', async () => {
    const { s, c, token } = await ready();
    s.tick(DAY);
    const next = (await s.call('w1', 'POST', `/api/clients/${c.id}/portal`)).json;
    expect(next.token).not.toBe(token); expect(next.at).toBe(T0 + 41 * DAY);
    expect((await s.call(null, 'GET', `/api/portal/${token}`)).status).toBe(404);
    expect((await s.call(null, 'GET', `/api/portal/${next.token}`)).json.client).toBe('Marlow Candle Co');
  });

  it('dies with the client, and follows the client as it changes', async () => {
    const { s, c, token } = await ready();
    await s.call('w1', 'PUT', `/api/clients/${c.id}`, { name: 'Marlow and Daughters', shops: ['unread.example'] });
    const r = (await s.call(null, 'GET', `/api/portal/${token}`)).json;
    expect(r.client).toBe('Marlow and Daughters'); expect(r.shops.map((x: any) => x.host)).toEqual(['unread.example']);
    await s.call('w1', 'DELETE', `/api/clients/${c.id}`);
    expect((await s.call(null, 'GET', `/api/portal/${token}`)).status).toBe(404);
  });

  it('shows at most the 60 newest readings of a shop, oldest first', async () => {
    const s = setup();
    for (let i = 0; i < 70; i++) s.reading('w1', `h${i}`, 'kettlewick.example', i / 10, i);
    const c = await s.make('w1', { name: 'Marlow', shops: ['kettlewick.example'] });
    const { token } = (await s.call('w1', 'POST', `/api/clients/${c.id}/portal`)).json;
    const h = (await s.call(null, 'GET', `/api/portal/${token}`)).json.shops[0].history;
    expect(h).toHaveLength(60); expect(h[0].score).toBe(10); expect(h.at(-1).score).toBe(69);
  });
});
