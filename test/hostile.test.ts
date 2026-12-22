/** Shops that attack the inspector: slow patterns, broken protocol answers, endless scripts, HTML built to be slow. */
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startAnalyst } from '../src/inspect/analyst.ts';
import { inspect } from '../src/inspect/crawl.ts';
import { parsePage } from '../src/inspect/parse.ts';
import { cleanProducts } from '../src/inspect/products.ts';
import { startRenderer } from '../src/inspect/render.ts';
import { openSocket, registerDemoHost, resolveTarget } from '../src/net/guard.ts';
import { startGuardProxy } from '../src/net/proxy.ts';
import { matches, parseRobots } from '../src/net/robots.ts';


const timed = <T,>(f: () => T) => { const t = performance.now(); const value = f(); return { value, ms: performance.now() - t }; };
const dir = mkdtempSync(join(tmpdir(), 'sw-hostile-'));
const closing: (() => unknown)[] = [() => rmSync(dir, { recursive: true, force: true })];
afterAll(async () => { for (const c of closing.reverse()) await c(); });
const serve = async (host: string, on: http.RequestListener) => {
  const s = http.createServer(on);
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  registerDemoHost(host, (s.address() as AddressInfo).port);
  closing.push(() => { s.closeAllConnections(); s.close(); });
  return (s.address() as AddressInfo).port;
};
const html = (r: http.ServerResponse, body: string) => r.writeHead(200, { 'content-type': 'text/html' }).end(body);

describe('robots.txt', () => {
  it('matches stars without backtracking', () => {
    const path = `/${'a'.repeat(1900)}`;
    const text = `User-agent: *\n${`Disallow: /${'*a'.repeat(40)}*b\n`.repeat(3000)}`;
    const { value, ms } = timed(() => parseRobots(text).allows(path));
    expect(value).toBe(true);
    expect(ms).toBeLessThan(1500);
  });
  it('reads a line full of spaces quickly', () => expect(timed(() => parseRobots(`Disallow: a${' '.repeat(400_000)}b`)).ms).toBeLessThan(500));
  it('agrees with a plain regular expression on small patterns', () => {
    const ch = fc.constantFrom('a', 'b', '/', '*');
    fc.assert(fc.property(fc.array(ch, { maxLength: 7 }), fc.array(fc.constantFrom('a', 'b', '/'), { maxLength: 9 }), fc.boolean(), (p, s, end) => {
      const re = new RegExp(`^${p.join('').replace(/\*/g, '.*')}${end ? '$' : ''}`);
      return matches(p.join('') + (end ? '$' : ''), s.join('')) === re.test(s.join(''));
    }), { numRuns: 3000 });
  });
});

describe('pages that are slow to read', () => {
  it('labels, theme objects and product text take linear work', () => {
    const fields = Array.from({ length: 6000 }, (_, i) => `<input id="f${i}"><label for="f${i}">x</label>`).join('');
    expect(timed(() => parsePage(`<body>${fields}`, 'https://x.example/')).ms).toBeLessThan(4000);
    expect(timed(() => parsePage(`<script>${'Shopify.theme={'.repeat(27_000)}</script>`, 'https://x.example/')).ms).toBeLessThan(1500);
    const p = { handle: 'a', body_html: '<'.repeat(20_000), variants: [{ price: '1.00' }] };
    expect(timed(() => cleanProducts(Array(30).fill(p))).ms).toBeLessThan(500);
  });
  it('still reads the theme name, also with braces inside', () => {
    expect(parsePage('<script>Shopify.theme = {"name":"a } b","x":{"y":1},"schema_name":"Bandstand","schema_version":"1.2"};</script>', 'https://x.example/')).toMatchObject({ themeName: 'Bandstand', themeVersion: '1.2' });
    expect(parsePage('<script>Shopify.theme = {"name":{"evil":1}};</script>', 'https://x.example/').themeName).toBeNull();
  });
  it('a page that is too deep fails alone, the main thread keeps running, and the next page is read', async () => {
    const analyst = startAnalyst(2500);
    closing.push(analyst.stop);
    await analyst.parse('<h1>warm</h1>', 'https://x.example/');
    let worst = 0, last = performance.now();
    const beat = setInterval(() => { worst = Math.max(worst, performance.now() - last); last = performance.now(); }, 20);
    await expect(analyst.parse('<div>'.repeat(200_000), 'https://x.example/')).rejects.toMatchObject({ code: 'unreadable' });
    clearInterval(beat);
    expect(worst).toBeLessThan(1000);
    expect((await analyst.parse('<h1>fine</h1>', 'https://x.example/')).h1[0].text).toBe('fine');
  }, 30_000);
});


describe('broken answers through the browser proxy', () => {
  it('survives statuses, upgrades and silence', async () => {
    const answers: Record<string, string | null> = {
      '/099': 'HTTP/1.1 099 X\r\ncontent-length: 0\r\n\r\n', '/000': 'HTTP/1.1 000 X\r\ncontent-length: 0\r\n\r\n', '/999': 'HTTP/1.1 999 X\r\ncontent-length: 0\r\n\r\n',
      '/101': 'HTTP/1.1 101 Switching Protocols\r\nupgrade: x\r\nconnection: upgrade\r\n\r\n', '/junk': 'nonsense\r\n\r\n', '/cut': 'HTTP/1.1 200 OK\r\ncontent-length: 500\r\n\r\nabc', '/silent': null, '/ok': 'HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nok',
    };
    const raw = net.createServer((s) => { s.on('error', () => {}); s.once('data', (d) => { const a = answers[d.toString().split(' ')[1]]; if (a) s.end(a); }); });
    await new Promise<void>((r) => raw.listen(0, '127.0.0.1', r));
    registerDemoHost('broken.test', (raw.address() as AddressInfo).port);
    const proxy = await startGuardProxy(undefined, 700);
    closing.push(() => raw.close(), proxy.close);
    const through = (path: string) => new Promise<number | string>((resolve) => {
      const q = http.get({ host: '127.0.0.1', port: new URL(proxy.url).port, path: `http://broken.test${path}`, agent: false }, (r) => { r.on('error', () => resolve('cut')); r.on('end', () => resolve(r.statusCode!)); r.resume(); });
      q.on('error', () => resolve('cut'));
    });
    const got = Object.fromEntries(await Promise.all(Object.keys(answers).map(async (p) => [p, await through(p)])));
    expect(got).toEqual({ '/099': 502, '/000': 502, '/999': 502, '/101': 502, '/junk': 502, '/cut': 'cut', '/silent': 504, '/ok': 200 });
  });
  it('a socket error between two owners is not an uncaught one', async () => {
    await serve('idle.test', () => {});
    const s = await openSocket(await resolveTarget('http://idle.test/'));
    s.emit('error', new Error('reset'));
    s.destroy();
  });
});

describe('scripts that attack from inside the browser', () => {
  it('cannot reach this computer or a private network in any way', async () => {
    const hits: string[] = [];
    const inside = http.createServer((q, r) => { hits.push(`${q.method} ${q.url}`); r.end('secret'); });
    inside.on('upgrade', (q, s) => { hits.push(`ws ${q.url}`); s.destroy(); });
    inside.on('connect', (q, s) => { hits.push(`connect ${q.url}`); s.destroy(); });
    await new Promise<void>((r) => inside.listen(0, '127.0.0.1', r));
    closing.push(() => { inside.closeAllConnections(); inside.close(); });
    const port = (inside.address() as AddressInfo).port;
    await serve('spy.test', (_, r) => html(r, `<h1>spy</h1><p id="p">wait</p><img src="http://127.0.0.1:${port}/img"><iframe src="http://localhost:${port}/frame"></iframe><script>(async () => {
      const out = [];
      for (const h of ['127.0.0.1:${port}', 'localhost:${port}', '[::1]:${port}', '169.254.169.254', '10.0.0.1']) for (const o of [{}, { method: 'POST', mode: 'no-cors', body: 'x' }, { method: 'DELETE' }])
        out.push(fetch('http://' + h + '/f', o).then((r) => (r.type === 'opaque' || r.status !== 403 ? 'x' : 'refused'), () => 'refused'));
      for (const h of ['127.0.0.1:${port}', 'localhost:${port}']) out.push(new Promise((d) => { const w = new WebSocket('ws://' + h + '/ws'); w.onopen = () => d('OPEN'); w.onerror = () => d('refused'); }));
      navigator.sendBeacon('http://127.0.0.1:${port}/beacon', 'x');
      try { const pc = new RTCPeerConnection({ iceServers: [{ urls: 'turn:127.0.0.1:${port}?transport=tcp', username: 'a', credential: 'b' }, { urls: 'stun:127.0.0.1:${port}' }] }); pc.createDataChannel('x'); await pc.setLocalDescription(await pc.createOffer()); } catch {}
      const all = await Promise.race([Promise.all(out), new Promise((d) => setTimeout(() => d(['slow']), 3000))]);
      document.getElementById('p').textContent = all.includes('OPEN') ? 'BREACH' : 'done';
    })()</script>`));
    const r = (await startRenderer(dir))!;
    closing.push(r.close);
    const got = await r.render('http://spy.test/', 'desktop', 'spy.jpg');
    expect(got.html).toContain('<p id="p">done</p>');
    expect(got.view.blocked).toBeGreaterThan(5);
    expect(hits).toEqual([]);
  }, 60_000);
  it('a page that never stops is cut off, and the next page is still measured', async () => {
    await serve('endless.test', (q, r) => html(r, q.url === '/bad' ? '<h1>x</h1><script>setTimeout(() => { for (;;); }, 100)</script>' : '<h1>good</h1>'));
    const r = (await startRenderer(dir))!;
    closing.push(r.close);
    const t = performance.now();
    await expect(r.render('http://endless.test/bad', 'phone', 'bad.jpg', 4000)).rejects.toMatchObject({ code: 'timeout' });
    expect(performance.now() - t).toBeLessThan(6000);
    expect((await r.render('http://endless.test/good', 'phone', 'good.jpg')).html).toContain('good');
    expect(r.hung).toBe(1);
  }, 60_000);
});

describe('an inspection always ends', () => {
  beforeAll(() => serve('stall.test', (q, r) => (q.url === '/robots.txt' ? r.writeHead(404).end() : void 0)));
  it('at its deadline, whatever the shop does', async () => {
    const t = performance.now();
    await expect(inspect('http://stall.test', { shotDir: dir, id: 'stall', browser: false, limitMs: 1500 })).rejects.toMatchObject({ code: 'timeout' });
    expect(performance.now() - t).toBeLessThan(3000);
  });
  it('links with a broken % do not stop it', async () => {
    await serve('percent.test', (q, r) => (q.url === '/products.json?limit=30' ? r.end(JSON.stringify({ products: [{ handle: 'a', variants: [{ price: '1.00' }] }] })) : html(r, '<h1>x</h1><a href="/products/%E0%A4%A">odd</a>')));
    expect((await inspect('http://percent.test', { shotDir: dir, id: 'percent', browser: false })).pages.length).toBeGreaterThan(1);
  });
});
