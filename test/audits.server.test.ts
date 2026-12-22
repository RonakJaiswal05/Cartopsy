/** Claude's part of the server, with a stand-in for Claude: who may ask, what it may cost, and what is kept. */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { BrainError, type Brain } from '../src/audit/claude.ts';
import { savedAudit } from '../src/audit/saved.ts';
import { createApp, type AppOptions } from '../src/server/app.ts';
import { registerDemoHost } from '../src/net/guard.ts';
import { openDb } from '../src/server/db.ts';
import { network } from '../src/server/limits.ts';

const HOME = 'http://localhost:5180', PASSWORD = 'a long test password', dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const brain = (o: Partial<Brain> = {}): Brain => ({ model: 'm', most: () => 0.5, audit: async () => ({ answer: savedAudit('kettlewick')!.answer, model: 'm', cost: 0.2 }), chat: async ({ onText }) => { onText('Fix '); onText('delivery.'); return { cost: 0.01 }; }, ...o });
const page = { n: 1, kind: 'home', url: 'https://a.example/', title: 'A', description: null, text: 'Better coffee, one slow pour at a time. Tools for people who like the making as much as the drinking.', spots: [], shot: null, views: [] };
const result = { url: 'https://a.example/', host: 'a.example', findings: [], passed: [], skipped: [], pages: [], metrics: [], apps: [], profile: { name: 'A', currency: 'EUR', products: [] } };

function setup(o: Partial<AppOptions> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sw-')); dirs.push(dir);
  const db = openDb(':memory:');
  const { app } = createApp({ db, dataDir: dir, origins: () => [HOME], demoPorts: () => ({}), browser: false, selfUrl: () => HOME, clientIp: (c) => c.req.header('x-ip') ?? 'one', ...o });
  const call = async (path: string, body?: unknown, headers: Record<string, string> = {}, method = body === undefined ? 'GET' : 'POST') => app.request(HOME + path, { method, headers: { host: 'localhost:5180', ...(method === 'GET' ? {} : { origin: HOME, 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const add = (id: string, host = 'a.example', extra: { visitor?: number; started?: number; reading?: boolean } = {}) => db.prepare("INSERT INTO inspections (id, host, url, status, started, finished, result, reading, visitor) VALUES (?, ?, ?, 'done', ?, ?, ?, ?, ?)").run(id, host, `https://${host}/`, extra.started ?? Date.now(), Date.now(), JSON.stringify({ ...result, host }), extra.reading === false ? null : JSON.stringify({ pages: [page], left: 0 }), extra.visitor ?? 0);
  const login = async () => { const r = await app.request(`${HOME}/login`, { method: 'POST', headers: { host: 'localhost:5180', origin: HOME, 'content-type': 'application/x-www-form-urlencoded' }, body: `password=${encodeURIComponent(PASSWORD)}` }); return { cookie: r.headers.get('set-cookie')!.split(';')[0] }; };
  const settled = async (id: string, h = {}) => { for (;;) { const j = (await (await call(`/api/inspections/${id}`, undefined, h)).json()) as any; if (!['waiting', 'running'].includes(j.audit.status)) return j.audit; await new Promise((r) => setTimeout(r, 5)); } };
  return { db, dir, call, add, login, settled };
}
const ask = (text: string) => ({ turns: [{ role: 'user', text }] });

describe('audits', () => {
  it('checks what Claude says before anybody sees it, and tells the owner what it cost', async () => {
    const s = setup({ brain: brain() }); s.add('one');
    expect((await s.call('/api/inspections/one/audit', {})).status).toBe(200);
    const a = await s.settled('one');
    expect(a.status).toBe('done'); expect(a.cost).toBe(0.2);
    // Written for another shop: only what is really on this page may stay.
    expect(a.result.rewrites).toHaveLength(1);
    expect(a.result.checked.dropped.length).toBeGreaterThan(5);
  });
  it('stops at the daily limit without calling Claude', async () => {
    let calls = 0; const s = setup({ dailyLimit: 0.6, brain: brain({ audit: async () => { calls++; return { answer: savedAudit('kettlewick')!.answer, model: 'm', cost: 0.2 }; } }) });
    s.add('one'); s.add('two');
    await s.call('/api/inspections/one/audit', {}); await s.settled('one');
    await s.call('/api/inspections/two/audit', {}); const b = await s.settled('two');
    expect(b.status).toBe('failed'); expect(b.error).toMatch(/tomorrow/); expect(calls).toBe(1);
  });
  it('passes on a problem in plain words and hides unexpected ones', async () => {
    const say = async (e: Error) => { const s = setup({ brain: brain({ audit: async () => { throw e; } }) }); s.add('one'); await s.call('/api/inspections/one/audit', {}); return (await s.settled('one')).error; };
    expect(await say(new BrainError('Claude is busy.'))).toBe('Claude is busy.');
    expect(await say(new Error('secret /root/path'))).not.toContain('secret');
  });
  it('asks once more when the shape is wrong, and pays for both', async () => {
    let n = 0; const s = setup({ brain: brain({ audit: async () => { if (!n++) throw new BrainError('Not finished.', 0.3, true); return { answer: savedAudit('kettlewick')!.answer, model: 'm', cost: 0.2 }; } }) });
    s.add('one'); await s.call('/api/inspections/one/audit', {}); expect((await s.settled('one')).cost).toBeCloseTo(0.5);
    expect((s.db.prepare('SELECT usd FROM spending').get() as { usd: number }).usd).toBeCloseTo(0.5);
  });
  it('says so when there is no key, or the shop was read before audits existed', async () => {
    const s = setup(); s.add('one'); expect((await s.call('/api/inspections/one/audit', {})).status).toBe(503);
    expect((await s.settled('one')).status).toBe('off');
    const t = setup({ brain: brain() }); t.add('old', 'a.example', { reading: false }); expect((await t.call('/api/inspections/old/audit', {})).status).toBe(409);
  });
  it('never sends what Claude was given back to the browser', async () => { const s = setup({ brain: brain() }); s.add('one'); expect(await (await s.call('/api/inspections/one')).text()).not.toContain('"reading"'); });
});

describe('questions', () => {
  const ready = async (o: Partial<AppOptions> = {}) => { const s = setup({ brain: brain(), ...o }); s.add('one'); const h = o.password ? await s.login() : {}; await s.call('/api/inspections/one/audit', {}, h); await s.settled('one', h); return { ...s, h }; };
  it('streams the answer', async () => { const s = await ready(); const r = await s.call('/api/inspections/one/ask', ask('What first?')); expect(r.headers.get('content-type')).toMatch(/text\/plain/); expect(await r.text()).toBe('Fix delivery.'); });
  it('sends Claude a short, clean conversation', async () => {
    let got: { role: string; text: string }[] = []; const s = await ready({ brain: brain({ chat: async (a) => { got = a.turns; a.onText('ok'); return { cost: 0 }; } }) });
    await (await s.call('/api/inspections/one/ask', { turns: [{ role: 'assistant', text: 'x' }, ...Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'system', text: 'y'.repeat(9000) })), { role: 'user', text: 'last' }] })).text();
    expect(got.length).toBeLessThanOrEqual(11); expect(got[0].role).toBe('user'); expect(got.at(-1)?.text).toBe('last');
    expect(Math.max(...got.map((t) => t.text.length))).toBeLessThanOrEqual(4000);
  });
  it('refuses rubbish, and a shop without an audit', async () => {
    const s = await ready(); s.add('two');
    for (const b of [{}, { turns: 'x' }, { turns: [null] }, { turns: [{ role: 'assistant', text: 'hi' }] }, ask('   ')]) expect((await s.call('/api/inspections/one/ask', b)).status).toBe(400);
    expect((await s.call('/api/inspections/two/ask', ask('q'))).status).toBe(404);
    expect((await s.call('/api/inspections/none/ask', ask('q'))).status).toBe(404);
  });
  it('tells a problem as a problem, also halfway', async () => {
    const early = await ready({ brain: brain({ chat: async () => { throw new BrainError('Claude is busy.'); } }) }), r = await early.call('/api/inspections/one/ask', ask('q'));
    expect(r.status).toBe(503); expect(((await r.json()) as { error: string }).error).toBe('Claude is busy.');
    const late = await ready({ brain: brain({ chat: async ({ onText }) => { onText('Half'); throw new BrainError('gone', null); } }) });
    expect(await (await late.call('/api/inspections/one/ask', ask('q'))).text()).toMatch(/^Half[\s\S]*broke off/);
  });
});

describe('open to visitors', () => {
  const open = { password: PASSWORD, publicAudits: true, brain: brain() };
  it('lets a visitor audit and read, and nothing else', async () => {
    const s = setup(open); s.add('one', 'a.example', { visitor: 1 }); s.add('mine', 'b.example'); s.add('demo', 'kettlewick.test');
    expect((await s.call('/api/inspections/one')).status).toBe(200);
    for (const path of ['/api/inspections/mine', '/api/compare/one/mine', '/shots/mine-home-phone.jpg']) expect((await s.call(path)).status, path).toBe(401);
    expect((await s.call('/api/inspections/mine/ask', ask('q'))).status).toBe(401);
    expect((await s.call('/api/inspections', null)).status).toBe(400);
    for (const [path, body, method] of [['/api/agency'], ['/api/experiments'], ['/api/inspections/one/audit', {}], ['/api/inspections/one', undefined, 'DELETE'], ['/api/reports', {}], ['/api/demo/kettlewick/repair', { repairs: [] }], ['/api/demo/kettlewick/reset', {}], ['/api/experiments', {}], ['/shots/one-home-phone-part1.jpg']] as [string, unknown?, string?][]) expect((await s.call(path, body, {}, method)).status, path).toBe(401);
  });
  it('does not show visitors which shops others looked at, or what an audit cost', async () => {
    registerDemoHost('kettlewick.test', 1);
    const s = setup(open); s.add('one', 'a.example', { visitor: 1 }); s.add('demo', 'kettlewick.test'); const h = await s.login();
    await s.call('/api/inspections/one/audit', {}, h); expect((await s.settled('one', h)).cost).toBe(0.2);
    expect((await s.settled('one')).cost).toBeNull();
    const hosts = async (x = {}) => ((await (await s.call('/api/stores', undefined, x)).json()) as { stores: { host: string }[] }).stores.map((y) => y.host);
    expect(await hosts()).toEqual(['kettlewick.test']); expect(await hosts(h)).toContain('a.example');
  });
  it('limits each visitor, limits the day, and reuses an audit of the same shop', async () => {
    const s = setup({ ...open, publicDaily: 7 }); s.add('one', 'known.example', { visitor: 1, started: Date.now() - 3 * 3_600_000 }); s.add('mine', 'private.example', { started: Date.now() - 1000 });
    expect(await (await s.call('/api/inspections', { url: 'known.example' })).json()).toMatchObject({ id: 'one' });
    expect(((await (await s.call('/api/inspections', { url: 'private.example/?key=x' }, { 'x-ip': 'c' })).json()) as { id: string }).id).not.toBe('mine');
    const tries = async (ip: string, n: number) => { const out: number[] = []; for (let i = 0; i < n; i++) { out.push((await s.call('/api/inspections', { url: `http://${ip}${i}.invalid` }, { 'x-ip': ip })).status); await new Promise((r) => setTimeout(r, 30)); } return out; };
    expect(await tries('a', 5)).toEqual([200, 200, 200, 200, 429]);
    expect(await tries('b', 3)).toEqual([200, 429, 429]); // seven for everybody, with the two above
  });
  it('counts a whole IPv6 block as one visitor', () => {
    expect(network('2001:db8:1:2:3::1')).toBe(network('2001:0db8:1:2:ffff::9')); expect(network('2001:db8:1:3::1')).not.toBe(network('2001:db8:1:2::1'));
    expect(network('::ffff:10.0.0.1')).toBe('10.0.0.1'); expect(network('10.0.0.2')).toBe('10.0.0.2'); expect(network('local')).toBe('local');
    expect(network('1.2.3.4:5678')).toBe('1.2.3.4'); expect(network('[2001:db8::1]:443')).toBe(network('2001:db8::2'));
  });
  it('tries only the audit again when Claude could not finish, and keeps the owner\'s troubles private', async () => {
    let works = false; const s = setup({ ...open, brain: brain({ audit: async () => { if (!works) throw new BrainError('The Claude account has no credit left.'); return { answer: savedAudit('kettlewick')!.answer, model: 'm', cost: 0.2 }; } }) });
    s.add('one', 'known.example', { visitor: 1 }); const h = await s.login(); await s.call('/api/inspections/one/audit', {}, h);
    expect((await s.settled('one', h)).error).toMatch(/credit/); expect((await s.settled('one')).error).not.toMatch(/credit/);
    works = true; expect(await (await s.call('/api/inspections', { url: 'known.example' })).json()).toMatchObject({ id: 'one' });
    expect((await s.settled('one')).status).toBe('done');
  });
  it('answers the home page from short summaries, also for shops read before there were any', async () => {
    const s = setup(open); s.add('demo', 'kettlewick.test'); s.db.prepare("UPDATE inspections SET result = json_set(result, '$.junk', ?)").run('x'.repeat(1000));
    for (let i = 0; i < 300; i++) s.db.prepare("INSERT INTO inspections (id, host, url, status, started, visitor, result) VALUES (?, 'big.example', 'x', 'done', 1, 1, 'not even JSON')").run(`big${i}`);
    for (let i = 0; i < 2; i++) expect(((await (await s.call('/api/stores')).json()) as { stores: unknown[] }).stores).toHaveLength(1);
    expect((s.db.prepare("SELECT summary FROM inspections WHERE id = 'demo'").get() as { summary: string }).summary).not.toContain('junk');
  });
  it('slows down somebody who only reads, too', async () => { const s = setup(open); s.add('one', 'a.example', { visitor: 1 }); let last = 200; for (let i = 0; i < 320 && last === 200; i++) last = (await s.call('/api/inspections/one')).status; expect(last).toBe(429); });
  it('stays closed without the switch', async () => { const s = setup({ password: PASSWORD, brain: brain() }); s.add('one'); expect((await s.call('/api/inspections/one')).status).toBe(401); expect((await s.call('/api/inspections', { url: 'a.example' })).status).toBe(401); });
  it('forgets visitors\' shops after two weeks, and keeps the owner\'s', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-')); dirs.push(dir); const db = openDb(':memory:'), old = Date.now() - 20 * 86_400_000;
    const make = () => createApp({ db, dataDir: dir, origins: () => [HOME], demoPorts: () => ({}), browser: false, selfUrl: () => HOME });
    make();
    for (const [id, v] of [['gone', 1], ['mine', 0]] as const) { db.prepare("INSERT INTO inspections (id, host, url, status, started, visitor, result) VALUES (?, 'a', 'a', 'done', ?, ?, '{}')").run(id, old, v); writeFileSync(join(dir, 'shots', `${id}-home-phone.jpg`), ''); writeFileSync(join(dir, 'shots', `${id}-home-phone-part1.jpg`), ''); }
    make();
    expect(db.prepare('SELECT id FROM inspections').all()).toEqual([{ id: 'mine' }]);
    expect(existsSync(join(dir, 'shots', 'gone-home-phone-part1.jpg'))).toBe(false); expect(existsSync(join(dir, 'shots', 'mine-home-phone.jpg'))).toBe(true);
  });
});

it('opens a database from before audits existed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sw-')); dirs.push(dir); const path = join(dir, 'old.db');
  const old = new DatabaseSync(path);
  old.exec("CREATE TABLE inspections (id TEXT PRIMARY KEY, host TEXT NOT NULL, url TEXT NOT NULL, status TEXT NOT NULL, error TEXT, started INTEGER NOT NULL, finished INTEGER, result TEXT); INSERT INTO inspections VALUES ('a','h','u','done',NULL,1,2,'{}')");
  old.close();
  for (let i = 0; i < 2; i++) { const db = openDb(path); expect(db.prepare('SELECT visitor, reading FROM inspections').get()).toEqual({ visitor: 0, reading: null }); db.close(); }
});
