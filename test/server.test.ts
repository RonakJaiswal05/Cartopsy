import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/server/app.ts';
import { openDb, type Db } from '../src/server/db.ts';
import { refusal } from '../src/server/auth.ts';
import { lastForwarded, safely, staticFiles } from '../src/server/http.ts';
import { bucket, queue } from '../src/server/limits.ts';

const HOME = 'http://localhost:5180', dirs: string[] = [];
let db: Db, call: (path: string, o?: { method?: string; body?: unknown; headers?: Record<string, string> }) => Promise<Response>;
beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), 'sw-'));
  dirs.push(dir);
  db = openDb(':memory:');
  const { app } = createApp({ db, dataDir: dir, origins: () => [HOME], demoPorts: () => ({}), browser: false, selfUrl: () => HOME });
  call = async (path, o = {}) => app.request(HOME + path, { method: o.method ?? 'GET', headers: { host: 'localhost:5180', ...(o.method ? { origin: HOME, 'content-type': 'application/json' } : {}), ...o.headers }, body: o.body === undefined ? undefined : typeof o.body === 'string' ? o.body : JSON.stringify(o.body) });
});
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const post = (path: string, body: unknown, headers = {}) => call(path, { method: 'POST', body, headers });

describe('who may call', () => {
  it('refuses unknown hosts, so a rebinding page cannot read the API', async () => expect((await call('/api/stores', { headers: { host: 'evil.example' } })).status).toBe(403));
  it('refuses writes from other sites, without an origin, and as a plain form', async () => {
    expect((await post('/api/demo/kettlewick/reset', {}, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await post('/api/demo/kettlewick/reset', {}, { origin: '' })).status).toBe(403);
    expect((await post('/api/demo/kettlewick/reset', 'a=b', { 'content-type': 'text/plain' })).status).toBe(400);
    expect((await post('/api/demo/kettlewick/reset', {})).status).toBe(200);
  });
  it('refuses private addresses politely', async () => {
    for (const url of ['http://169.254.169.254/', 'localhost', '127.0.0.1', 'file:///etc/passwd', '', 'http://a.example:22']) {
      const r = await post('/api/inspections', { url });
      const body = (await r.json()) as { id?: string; error?: string };
      if (r.status === 200) { // names are checked when the job runs
        await new Promise((d) => setTimeout(d, 80));
        expect(((await (await call(`/api/inspections/${body.id}`)).json()) as { status: string }).status).toBe('failed');
      } else expect(body.error).toBeTruthy();
    }
  });
  it('serves only its own screenshots', async () => { for (const f of ['..%2f..%2fpackage.json', '%2e%2e%2fstorewright.db', 'a.png', 'missing.jpg']) expect((await call(`/shots/${f}`)).status).toBe(404); });
  it('answers bad JSON with 400', async () => expect((await post('/api/inspections', '{')).status).toBe(400));
});

describe('the collector', () => {
  const make = async (extra = {}) => ((await (await post('/api/experiments', { name: 'T', section: 'sw-faq', baseRate: 0.05, lift: 0.1, goal: 'cart', ...extra })).json()) as { key: string }).key;
  const send = (body: unknown) => call('/collect', { method: 'POST', body, headers: { host: 'anything.example', origin: 'https://someshop.example', 'content-type': 'text/plain' } });
  const totals = async (key: string) => { const r = (await (await call(`/api/experiments/${key}`)).json()) as { results: { a: { n: number; x: number }; b: { n: number; x: number } } }; return [r.results.a, r.results.b]; };
  it('counts a visitor once however often the page loads', async () => {
    const k = await make();
    for (let i = 0; i < 3; i++) await send({ k, v: 'visitor00001', b: 'b', e: 'view' });
    await send({ k, v: 'visitor00001', b: 'b', e: 'cart' }); await send({ k, v: 'visitor00001', b: 'b', e: 'cart' });
    await send({ k, v: 'visitor00002', b: 'a', e: 'view' });
    expect(await totals(k)).toEqual([{ n: 1, x: 0 }, { n: 1, x: 1 }]);
  });
  it('keeps people in the variant they saw first and ignores actions without a view', async () => {
    const k = await make();
    await send({ k, v: 'visitor00001', b: 'a', e: 'view' }); await send({ k, v: 'visitor00001', b: 'b', e: 'cart' }); await send({ k, v: 'visitor00009', b: 'b', e: 'cart' });
    expect(await totals(k)).toEqual([{ n: 1, x: 1 }, { n: 0, x: 0 }]);
  });
  it('stores no raw visitor id', async () => { const k = await make(); await send({ k, v: 'visitor00001', b: 'a', e: 'view' }); expect(JSON.stringify(db.prepare('SELECT * FROM experiment_events').all())).not.toContain('visitor00001'); });
  it('swallows rubbish and always answers the same', async () => {
    const k = await make();
    for (const bad of ['{', { k: 'nope', v: 'visitor00001', b: 'a', e: 'view' }, { k, v: '<script>', b: 'a', e: 'view' }, { k, v: 'visitor00001', b: 'c', e: 'view' }, { k, v: 'visitor00001', b: 'a', e: 'drop' }, null]) expect((await send(bad)).status).toBe(204);
    expect(await totals(k)).toEqual([{ n: 0, x: 0 }, { n: 0, x: 0 }]);
    expect((await send({ k, v: 'x'.repeat(5000), b: 'a', e: 'view' })).status).toBe(413);
  });
  it('stops counting when the test is stopped, and never mixes real and made-up visitors', async () => {
    const k = await make();
    expect((await post(`/api/experiments/${k}/simulate`, { rateA: 0.1, rateB: 0.1, perDay: 100, days: 5 })).status).toBe(409);
    await post(`/api/experiments/${k}/stop`, {}); await send({ k, v: 'visitor00001', b: 'a', e: 'view' });
    expect((await totals(k))[0].n).toBe(0);
    const s = await make({ simulated: true });
    await send({ k: s, v: 'visitor00001', b: 'a', e: 'view' });
    expect((await totals(s))[0].n).toBe(0);
    expect((await post(`/api/experiments/${s}/simulate`, { rateA: 0.1, rateB: 0.2, perDay: 1000, days: 10 })).status).toBe(200);
    expect((await totals(s))[0].n).toBeGreaterThan(3000);
  });
});

describe('agency logo', () => {
  const put = (logo: unknown) => call('/api/agency', { method: 'PUT', body: { name: 'N', logo } });
  const png = `data:image/png;base64,${Buffer.from('89504e470d0a1a0a0000', 'hex').toString('base64')}`;
  it('accepts a real picture', async () => expect((await put(png)).status).toBe(200));
  it.each([['SVG', `data:image/svg+xml;base64,${Buffer.from('<svg onload="alert(1)"/>').toString('base64')}`], ['a renamed file', `data:image/png;base64,${Buffer.from('<script>').toString('base64')}`], ['a link', 'https://a.example/x.png'], ['a number', 4]])('refuses %s', async (_, v) => expect((await put(v)).status).toBe(400));
});

describe('limits', () => {
  it('refills at a steady rate', () => { const b = bucket(2, 60); expect([b('a', 0), b('a', 0), b('a', 0), b('b', 0), b('a', 1000)]).toEqual([true, true, false, true, true]); });
  it('runs a few at a time', async () => { const q = queue(2, 5); let now = 0, most = 0; await Promise.all(Array.from({ length: 6 }, () => q.run(async () => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 5)); now--; }))); expect(most).toBe(2); });
  it('does not leave an inspection running after a restart', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-')); dirs.push(dir);
    const one = openDb(join(dir, 'x.db')); one.prepare("INSERT INTO inspections (id, host, url, status, started) VALUES ('1','a','a','running',1)").run(); one.close();
    const two = openDb(join(dir, 'x.db')); expect(two.prepare('SELECT status FROM inspections').get()).toMatchObject({ status: 'failed' }); two.close();
  });
});

describe('requests that try to stop the server', () => {
  it('answers every one and keeps running', async () => {
    const dist = mkdtempSync(join(tmpdir(), 'sw-dist-'));
    dirs.push(dist);
    mkdirSync(join(dist, 'folder.js'));
    writeFileSync(join(dist, 'index.html'), 'the app');
    const s = http.createServer(safely((q, r) => { if (q.url === '/throws') throw new Error('now'); if (q.url === '/rejects') return Promise.reject(new Error('later')); return staticFiles(dist)(q, r); }));
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const status = (path: string) => new Promise<number>((resolve, reject) => http.get({ host: '127.0.0.1', port: (s.address() as AddressInfo).port, path, agent: false }, (r) => { r.resume(); resolve(r.statusCode!); }).on('error', reject));
    const got: Record<string, number> = {};
    for (const p of ['/%', '/%E0%A4%A', '//', '/%00.js', '/folder.js', '/..%2f..%2fpackage.json', '/throws', '/rejects', '/']) got[p] = await status(p);
    expect(got).toEqual({ '/%': 400, '/%E0%A4%A': 400, '//': 400, '/%00.js': 404, '/folder.js': 404, '/..%2f..%2fpackage.json': 404, '/throws': 500, '/rejects': 500, '/': 200 });
    log.mockRestore();
    s.close();
  });
});

describe('when others can reach the server', () => {
  const WHERE = 'https://lab.example.com', PASSWORD = 'correct horse battery';
  const open = (ip = () => '1.1.1.1') => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-'));
    dirs.push(dir);
    const { app } = createApp({ db, dataDir: dir, origins: () => [WHERE], demoPorts: () => ({}), browser: false, selfUrl: () => WHERE, password: PASSWORD, secureCookie: true, hosted: true, clientIp: ip });
    const go = async (path: string, o: RequestInit & { headers?: Record<string, string> } = {}) => app.request(WHERE + path, { ...o, headers: { host: 'lab.example.com', ...(o.method ? { origin: WHERE, 'content-type': 'application/json' } : {}), ...o.headers } });
    const login = (password: string, headers = {}) => go('/login', { method: 'POST', body: new URLSearchParams({ password }), headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers } });
    return { dir, go, login };
  };
  it('does not start without a good password, or as a development server', () => {
    const ok = { NODE_ENV: 'production', ADMIN_PASSWORD: PASSWORD };
    expect(refusal({})).toBeNull();
    expect(refusal({ PUBLIC_AUDITS: '1' })).toMatch(/ADMIN_PASSWORD/);
    expect(refusal({ HOST: '::1' })).toBeNull();
    for (const env of [{ HOST: '0.0.0.0' }, { HOST: '192.168.1.5' }, { PUBLIC_ORIGIN: WHERE }]) {
      expect(refusal({ NODE_ENV: 'production', ...env })).toMatch(/ADMIN_PASSWORD/);
      expect(refusal({ ...env, ADMIN_PASSWORD: PASSWORD })).toMatch(/development/);
      expect(refusal({ ...ok, ...env })).toBeNull();
    }
    expect(refusal({ ...ok, ADMIN_PASSWORD: 'short' })).toMatch(/12/);
    expect(refusal({ ...ok, PUBLIC_ORIGIN: 'lab.example.com' })).toMatch(/full address/);
  });
  it('keeps everything closed until the password is given, and again after logging out', async () => {
    const { go, login } = open();
    for (const p of ['/api/stores', '/api/agency', '/api/inspections/x', '/api/experiments', '/api/demo', '/api/rules', '/shots/x-home-phone.jpg', '/api/unknown']) expect((await go(p)).status, p).toBe(401);
    for (const [method, p] of [['PUT', '/api/agency'], ['POST', '/api/inspections'], ['POST', '/api/reports'], ['DELETE', '/api/inspections/x'], ['POST', '/api/reports/x']]) expect((await go(p, { method, body: '{}' })).status, p).toBe(401);
    expect((await login('wrong')).status).toBe(401);
    const r = await login(PASSWORD), set = r.headers.get('set-cookie')!;
    expect(r.status).toBe(303);
    for (const part of ['HttpOnly', 'SameSite=Lax', 'Secure', 'Path=/']) expect(set).toContain(part);
    const cookie = set.split(';')[0];
    expect((await go('/api/stores', { headers: { cookie } })).status).toBe(200);
    expect((await go('/api/stores', { headers: { cookie: `${cookie}x` } })).status).toBe(401);
    expect((await go('/api/logout', { method: 'POST', body: '{}', headers: { cookie } })).status).toBe(200);
    expect((await go('/api/stores', { headers: { cookie } })).status).toBe(401);
  });
  it('slows down guessing, for each address by itself, and refuses other sites', async () => {
    let ip = '1.1.1.1';
    const { login } = open(() => ip);
    expect((await login(PASSWORD, { origin: 'https://evil.example' })).status).toBe(403);
    for (let i = 0; i < 6; i++) expect((await login('wrong')).status).toBe(401);
    expect((await login(PASSWORD)).status).toBe(429);
    ip = '2.2.2.2';
    expect((await login(PASSWORD)).status).toBe(303);
  });
  it('lets a client see their report and its pictures, but no others', async () => {
    const { dir, go } = open();
    const save = (id: string) => { db.prepare("INSERT INTO inspections (id, host, url, status, started, result) VALUES (?, 'a.test', 'http://a.test/', 'done', 1, ?)").run(id, JSON.stringify({ host: 'a.test', findings: [], passed: [], pages: [], metrics: [], profile: { name: 'A' } })); writeFileSync(join(dir, 'shots', `${id}-home-phone.jpg`), 'x'); };
    save('shared'); save('private');
    db.prepare("INSERT INTO reports (token, inspection_id, before_id, client, note, created) VALUES ('tok', 'shared', NULL, 'C', '', 1)").run();
    expect((await go('/api/reports/tok')).status).toBe(200);
    expect((await go('/api/reports/other')).status).toBe(404);
    expect((await go('/shots/shared-home-phone.jpg')).status).toBe(200);
    expect((await go('/shots/private-home-phone.jpg')).status).toBe(401);
    expect((await go('/collect', { method: 'POST', body: '{}' })).status).toBe(204);
  });
  it('offers no links to shops that only this computer can open', async () => {
    const { go, login } = open();
    const cookie = (await login(PASSWORD)).headers.get('set-cookie')!.split(';')[0];
    const { stores } = (await (await go('/api/demo', { headers: { cookie } })).json()) as { stores: { visit: unknown }[] };
    expect(stores.map((s) => s.visit)).toEqual([null, null, null]);
  });
  it('believes only the last forwarded address', () => { expect(lastForwarded('6.6.6.6, 9.9.9.9')).toBe('9.9.9.9'); expect(lastForwarded(undefined)).toBeUndefined(); expect(lastForwarded('')).toBeUndefined(); });
});
