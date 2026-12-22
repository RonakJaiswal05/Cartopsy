/** Addresses that lead somewhere else, and links written to lead the reader astray. */
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { inspect } from '../src/inspect/crawl.ts';
import { registerDemoHost } from '../src/net/guard.ts';

const dir = mkdtempSync(join(tmpdir(), 'sw-')), seen: string[] = [], servers: http.Server[] = [];
const words = 'We knit socks in a small workshop and post them within two days to every country in Europe.';
const html = (body: string, head = '') => `<!doctype html><html lang="en"><head><title>Shop</title>${head}</head><body><main><h1>Shop</h1><p>${words}</p>${body}</main></body></html>`;
async function site(host: string, answer: (path: string) => string | { to: string } | null) {
  const s = http.createServer((req, res) => {
    seen.push(host + req.url); const a = answer(req.url!);
    if (a === null) return void res.writeHead(404).end();
    if (typeof a === 'object') return void res.writeHead(302, { location: a.to }).end();
    res.writeHead(200, { 'content-type': req.url === '/robots.txt' ? 'text/plain' : 'text/html' }).end(a);
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r)); servers.push(s); registerDemoHost(host, (s.address() as AddressInfo).port);
}
beforeAll(async () => {
  await site('victim.test', (p) => (p === '/robots.txt' ? 'User-agent: *\nDisallow: /secret' : p === '/' ? html('<a href="/pages/about">About</a>') : p === '/pages/about' ? html('About the victim') : p === '/secret/page' ? html('SECRET') : null));
  await site('poison.test', (p) => (p === '/' ? { to: 'http://victim.test/secret/page' } : null));
  await site('circle.test', (p) => (p === '/' ? { to: 'http://round.test/' } : null));
  await site('round.test', (p) => (p === '/' ? { to: 'http://circle.test/' } : null));
  await site('slashes.test', (p) => (p === '/' ? html('<a href="http://slashes.test//:/pages/about">a</a><a href="http://slashes.test//victim.test/pages/about">b</a><a href="/pages/contact">Contact</a><a href="/pages/faq">FAQ</a>', `<meta name="description" content="${'x'.repeat(200_000)}">`) : p === '/pages/contact' ? html('Write to us') : p === '/pages/faq' ? { to: 'http://victim.test/pages/about' } : null));
});
afterAll(() => { servers.forEach((s) => { s.closeAllConnections(); s.close(); }); rmSync(dir, { recursive: true, force: true }); });
const run = (host: string) => inspect(`http://${host}`, { shotDir: dir, id: host, browser: false });

it('starts at the front door of the shop it was led to, and keeps to its rules', async () => {
  const x = await run('poison.test');
  expect(x.host).toBe('victim.test'); expect(x.url).toBe('http://victim.test/');
  expect(JSON.stringify(x)).not.toContain('SECRET');
  expect(seen).toContain('victim.test/robots.txt');
}, 20_000);
it('gives up on addresses that lead in circles', async () => { await expect(run('circle.test')).rejects.toThrow(); }, 20_000);
it('is not led to another site by odd links or by redirects, and keeps long descriptions short', async () => {
  seen.length = 0; const x = await run('slashes.test');
  expect(x.reading.pages.map((p) => p.kind)).toEqual(['home', 'contact']);
  expect(seen.filter((s) => s.startsWith('victim.test') && s !== 'victim.test/pages/about')).toEqual([]);
  expect(x.reading.pages[0].description!.length).toBeLessThan(600);
}, 20_000);
