import http from 'node:http';
import net from 'node:net';
import zlib from 'node:zlib';
import type { AddressInfo } from 'node:net';
import * as fc from 'fast-check';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { isBlockedAddress } from '../src/net/address.ts';
import { guardedFetch, parsePublicUrl, registerDemoHost, resolveTarget, setResolver } from '../src/net/guard.ts';
import { startGuardProxy } from '../src/net/proxy.ts';
import { parseRobots } from '../src/net/robots.ts';

const refused = (url: string, code: string) => expect(guardedFetch(url, { timeoutMs: 3000 })).rejects.toMatchObject({ code });

describe('private addresses', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '198.18.0.1', '192.0.2.1', '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:a00:1', '64:ff9b::7f00:1', '2002:7f00:1::', 'ff02::1', 'not an address'])('blocks %s', (ip) => expect(isBlockedAddress(ip)).toBe(true));
  it.each(['8.8.8.8', '1.1.1.1', '172.32.0.1', '172.15.0.1', '192.167.0.1', '2606:4700::1111', '::ffff:8.8.8.8'])('allows %s', (ip) => expect(isBlockedAddress(ip)).toBe(false));
  it('blocks every address in 10/8 and 127/8 in both spellings', () => {
    fc.assert(fc.property(fc.constantFrom(10, 127), fc.nat(255), fc.nat(255), fc.nat(255), (a, b, c, d) => isBlockedAddress(`${a}.${b}.${c}.${d}`) && isBlockedAddress(`::ffff:${a}.${b}.${c}.${d}`)));
  });
});

describe('addresses typed by strangers', () => {
  it.each(['http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://017700000001/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://169.254.169.254/latest/meta-data/', 'http://localhost/', 'http://db.internal/', 'http://printer.local/', 'http://intranet/', 'http://localhost./'])('refuses %s', (u) => refused(u, 'blocked_address'));
  it.each(['file:///etc/passwd', 'ftp://shop.example/', 'gopher://shop.example/', 'http://user:pass@shop.example/', 'http://shop.example:22/', 'http://shop.example:6379/', 'nonsense'])('does not accept %s', (u) => expect(() => parsePublicUrl(u)).toThrow());
});

describe('DNS', () => {
  afterEach(() => setResolver(null));
  it('refuses a public name with a private answer', async () => { setResolver(async () => ['10.0.0.5']); await refused('https://sneaky.example/', 'blocked_address'); });
  it('refuses when only one of several answers is private', async () => { setResolver(async () => ['93.184.216.34', '127.0.0.1']); await refused('https://mixed.example/', 'blocked_address'); });
  it('looks the name up once and connects to that answer, so a second answer cannot differ', async () => {
    let calls = 0;
    setResolver(async () => (++calls === 1 ? ['93.184.216.34'] : ['127.0.0.1']));
    expect(await resolveTarget('https://rebind.example/')).toMatchObject({ address: '93.184.216.34' });
    expect(calls).toBe(1);
  });
});

describe('fetching', () => {
  let server: http.Server;
  const get = (path: string, o = {}) => guardedFetch(`http://fixture.test${path}`, { timeoutMs: 1500, ...o });
  beforeAll(async () => {
    server = http.createServer((q, r) => {
      const to = (location: string) => r.writeHead(302, { location }).end();
      if (q.url === '/ok') return r.end('hello');
      if (q.url === '/to-metadata') return to('http://169.254.169.254/latest/');
      if (q.url === '/to-local') return to(`http://127.0.0.1:${(server.address() as AddressInfo).port}/ok`);
      if (q.url === '/to-file') return to('file:///etc/passwd');
      if (q.url === '/loop') return to('/loop');
      if (q.url === '/big') return r.end('x'.repeat(200_000));
      if (q.url === '/bomb') return r.writeHead(200, { 'content-encoding': 'gzip' }).end(zlib.gzipSync(Buffer.alloc(30_000_000)));
      if (q.url === '/slow') return void setTimeout(() => r.end('late'), 5000).unref();
      return r.writeHead(404).end();
    });
    await new Promise<void>((d) => server.listen(0, '127.0.0.1', d));
    registerDemoHost('fixture.test', (server.address() as AddressInfo).port);
  });
  afterAll(() => { server.closeAllConnections(); server.close(); });
  it('reads an allowed page', async () => expect((await get('/ok')).body.toString()).toBe('hello'));
  it('checks redirects as strictly as the first address', async () => {
    await expect(get('/to-metadata')).rejects.toMatchObject({ code: 'blocked_address' });
    await expect(get('/to-local')).rejects.toMatchObject({ code: 'bad_url' });
    await expect(get('/to-file')).rejects.toMatchObject({ code: 'bad_url' });
    await expect(get('/loop')).rejects.toMatchObject({ code: 'too_many_redirects' });
  });
  it('stops at the size limit, also for a compressed bomb', async () => {
    for (const path of ['/big', '/bomb']) {
      const out = await get(path, { maxBytes: 50_000 }).catch((e) => e);
      expect(out.code === 'too_large' || (out.truncated && out.body.length <= 50_000)).toBe(true);
    }
  });
  it('gives up on a slow server', () => expect(get('/slow')).rejects.toMatchObject({ code: 'timeout' }));

  it('puts the browser behind the same guard', async () => {
    const proxy = await startGuardProxy();
    const port = Number(new URL(proxy.url).port);
    const ask = (line: string) => new Promise<string>((done) => { const s = net.connect(port, '127.0.0.1', () => s.write(line)); let out = ''; s.on('data', (d) => (out += d)); s.on('close', () => done(out)); s.on('error', () => done(out)); setTimeout(() => s.destroy(), 1500); });
    try {
      expect(await ask('GET http://fixture.test/ok HTTP/1.1\r\nHost: fixture.test\r\nConnection: close\r\n\r\n')).toMatch(/200[\s\S]*hello/);
      for (const bad of ['GET http://169.254.169.254/ HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n', 'CONNECT 127.0.0.1:443 HTTP/1.1\r\nHost: x\r\n\r\n', 'CONNECT localhost:22 HTTP/1.1\r\nHost: x\r\n\r\n']) expect(await ask(bad)).not.toMatch(/^HTTP\/1\.1 200/);
    } finally { await proxy.close(); }
  });
});

describe('robots.txt', () => {
  it('prefers our own group, then the longest rule', () => {
    const r = parseRobots('User-agent: *\nDisallow: /\n\nUser-agent: StorewrightInspector\nDisallow: /cart\nAllow: /cart/help\nCrawl-delay: 2\nSitemap: https://a.example/s.xml');
    expect([r.allows('/'), r.allows('/cart'), r.allows('/cart/help'), r.crawlDelayMs, r.sitemaps[0]]).toEqual([true, false, true, 2000, 'https://a.example/s.xml']);
  });
  it('understands * and $', () => {
    const r = parseRobots('User-agent: *\nDisallow: /*?sort=\nDisallow: /*.pdf$');
    expect([r.allows('/collections/all?sort=x'), r.allows('/a.pdf'), r.allows('/a.pdf?x'), r.allows('/collections/all')]).toEqual([false, false, true, true]);
  });
  it('allows everything when empty', () => expect(parseRobots('').allows('/x')).toBe(true));
});
