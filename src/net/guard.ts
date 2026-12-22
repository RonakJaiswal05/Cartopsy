/**
 * The only door to the outside. Every request the inspector makes, including
 * the ones a headless browser makes on its behalf, opens its socket here.
 *
 *  1. Only http and https, only ports 80 and 443, no credentials in the URL.
 *  2. The name is resolved once, every answer is checked, and the socket is
 *     opened to that checked address. Resolving again at connect time would
 *     let a hostile DNS server answer "public" first and "127.0.0.1" second.
 *  3. Redirects are followed by hand so each hop goes through 1 and 2 again.
 *  4. Bytes (after decompression), time and hops are capped.
 */
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import zlib from 'node:zlib';
import type { Readable } from 'node:stream';
import { isBlockedAddress } from './address.ts';

export const USER_AGENT = 'Mozilla/5.0 (compatible; StorewrightInspector/1.0; one-off page check)';

export type GuardCode = 'bad_url' | 'blocked_address' | 'dns' | 'timeout' | 'too_large' | 'too_many_redirects' | 'network' | 'unreadable';
export class GuardError extends Error {
  code: GuardCode;
  constructor(code: GuardCode, message: string) {
    super(message);
    this.name = 'GuardError';
    this.code = code;
  }
}

/** Bundled demo stores: invented .test names that map to one exact local port each. */
const demoHosts = new Map<string, number>();
export const registerDemoHost = (host: string, port: number) => void demoHosts.set(host.toLowerCase(), port);
export const isDemoHost = (host: string) => demoHosts.has(host.toLowerCase());
export const demoPort = (host: string) => demoHosts.get(host.toLowerCase());

export interface Target {
  url: URL;
  host: string;
  port: number;
  address: string;
  demo: boolean;
}

type Resolver = (host: string) => Promise<string[]>;
const systemResolver: Resolver = async (host) => (await dns.lookup(host, { all: true, verbatim: true })).map((a) => a.address);
let resolver: Resolver = systemResolver;
/** Tests swap the resolver to play a hostile DNS server. */
export const setResolver = (r: Resolver | null) => void (resolver = r ?? systemResolver);

export function parsePublicUrl(input: string | URL): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new GuardError('bad_url', 'That is not a web address we can read.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new GuardError('bad_url', 'Only http and https addresses can be inspected.');
  if (url.username || url.password) throw new GuardError('bad_url', 'Addresses with a username or password are not accepted.');
  if (url.port && url.port !== '80' && url.port !== '443') throw new GuardError('bad_url', 'Only the standard web ports are allowed.');
  return url;
}

export async function resolveTarget(input: string | URL): Promise<Target> {
  const url = parsePublicUrl(input);
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
  const local = demoHosts.get(host);
  if (local) {
    if (url.protocol !== 'http:') throw new GuardError('bad_url', 'Demo stores are served over http.');
    return { url, host, port: local, address: '127.0.0.1', demo: true };
  }
  if (net.isIP(host)) {
    if (isBlockedAddress(host)) throw new GuardError('blocked_address', 'That address points inside a private network, so it will not be fetched.');
    return { url, host, port, address: host, demo: false };
  }
  if (!host.includes('.') || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid|onion)$/.test(host)) {
    throw new GuardError('blocked_address', 'That name belongs to a private or reserved network, so it will not be fetched.');
  }
  let addresses: string[];
  try {
    addresses = await Promise.race([resolver(host), new Promise<never>((_, no) => setTimeout(() => no(new Error('slow DNS')), 8000).unref())]);
  } catch {
    throw new GuardError('dns', `No site was found at ${host}. Check the spelling.`);
  }
  if (!addresses.length) throw new GuardError('dns', `No site was found at ${host}. Check the spelling.`);
  // One private answer among public ones is still an attack, so all must pass.
  if (addresses.some(isBlockedAddress)) throw new GuardError('blocked_address', 'That address points inside a private network, so it will not be fetched.');
  return { url, host, port, address: addresses.find((a) => net.isIP(a) === 4) ?? addresses[0], demo: false };
}

const upstream = (() => {
  const raw = process.env.HTTPS_PROXY || process.env.https_proxy;
  try {
    return raw ? new URL(raw) : null;
  } catch {
    return null;
  }
})();

/** Open a TCP connection to a target that has already been checked. */
export function openSocket(target: Target, timeoutMs = 10_000): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const viaProxy = upstream && !target.demo;
    const socket = viaProxy
      ? net.connect(Number(upstream.port) || 80, upstream.hostname)
      : net.connect({ host: target.address, port: target.port, family: net.isIP(target.address) });
    // Stays for the life of the socket: an error between two owners must never be an uncaught one.
    socket.on('error', () => {});
    const fail = (e: Error) => {
      socket.destroy();
      reject(e instanceof GuardError ? e : new GuardError('network', `Could not connect to ${target.host}.`));
    };
    socket.setTimeout(timeoutMs, () => fail(new GuardError('timeout', `${target.host} took too long to answer.`)));
    socket.once('error', fail);
    socket.once('connect', () => {
      const done = () => {
        socket.off('error', fail);
        socket.setTimeout(0);
        resolve(socket);
      };
      if (!viaProxy) {
        if (!target.demo && isBlockedAddress(socket.remoteAddress ?? '')) return fail(new GuardError('blocked_address', 'Connection refused: private address.'));
        return done();
      }
      // Corporate and sandbox networks need a CONNECT hop. The proxy re-resolves
      // the name itself, so in this mode its own egress rules are the last check.
      const auth = upstream!.username ? `Proxy-Authorization: Basic ${Buffer.from(`${decodeURIComponent(upstream!.username)}:${decodeURIComponent(upstream!.password)}`).toString('base64')}\r\n` : '';
      socket.write(`CONNECT ${target.host}:${target.port} HTTP/1.1\r\nHost: ${target.host}:${target.port}\r\n${auth}\r\n`);
      let head = '';
      const onData = (chunk: Buffer) => {
        head += chunk.toString('latin1');
        const end = head.indexOf('\r\n\r\n');
        if (end < 0) return head.length > 16_384 ? fail(new Error('proxy')) : undefined;
        socket.off('data', onData);
        if (!/^HTTP\/1\.\d 200/.test(head)) return fail(new Error('proxy refused'));
        const rest = head.slice(end + 4);
        if (rest) socket.unshift(Buffer.from(rest, 'latin1'));
        done();
      };
      socket.on('data', onData);
    });
  });
}

export interface FetchOptions {
  method?: 'GET' | 'HEAD';
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  headers?: Record<string, string>;
  /** Called with every URL about to be requested, redirects included (robots.txt lives here). */
  allow?: (url: URL) => boolean | Promise<boolean>;
}
export interface FetchResult {
  url: string;
  status: number;
  headers: Record<string, string>;
  body: Buffer;
  /** Bytes on the wire, before decompression. */
  transferBytes: number;
  ttfbMs: number;
  redirects: string[];
  truncated: boolean;
}

export async function guardedFetch(input: string, opts: FetchOptions = {}): Promise<FetchResult> {
  const { maxRedirects = 5, timeoutMs = 15_000 } = opts;
  const deadline = Date.now() + timeoutMs;
  const redirects: string[] = [];
  let current = input;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const target = await resolveTarget(current);
    if (opts.allow && !(await opts.allow(target.url))) throw new GuardError('network', `robots.txt asks us not to fetch ${target.url.pathname}`);
    const left = deadline - Date.now();
    if (left <= 0) throw new GuardError('timeout', 'The site took too long to answer.');
    const res = await requestOnce(target, opts, left);
    const location = res.headers.location;
    if (res.status >= 300 && res.status < 400 && location) {
      redirects.push(target.url.href);
      try {
        current = new URL(location, target.url).href;
      } catch {
        throw new GuardError('bad_url', 'The site redirected to an address that cannot be read.');
      }
      continue;
    }
    return { ...res, url: target.url.href, redirects };
  }
  throw new GuardError('too_many_redirects', 'The site redirected too many times.');
}

async function requestOnce(target: Target, opts: FetchOptions, timeoutMs: number) {
  const { maxBytes = 5_000_000, method = 'GET' } = opts;
  const started = performance.now();
  const socket = await openSocket(target, timeoutMs);
  return new Promise<Omit<FetchResult, 'url' | 'redirects'>>((resolve, reject) => {
    const secure = target.url.protocol === 'https:';
    let settled = false;
    const finish = (error: GuardError | null, value?: Omit<FetchResult, 'url' | 'redirects'>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      req.destroy();
      socket.destroy();
      error ? reject(error) : resolve(value!);
    };
    const timer = setTimeout(() => finish(new GuardError('timeout', `${target.host} took too long to answer.`)), timeoutMs);
    const req = (secure ? https : http).request(
      {
        method,
        path: target.url.pathname + target.url.search,
        host: target.host,
        headers: {
          host: target.url.host,
          'user-agent': USER_AGENT,
          accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
          'accept-language': 'en',
          'accept-encoding': 'gzip, br',
          connection: 'close',
          ...opts.headers,
        },
        createConnection: () => (secure ? tls.connect({ socket, servername: net.isIP(target.host) ? undefined : target.host, ALPNProtocols: ['http/1.1'] }) : socket),
      },
      (res) => {
        const ttfbMs = performance.now() - started;
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(res.headers)) headers[k] = Array.isArray(v) ? v.join(', ') : (v ?? '');
        const status = res.statusCode ?? 0;
        let transferBytes = 0;
        res.on('data', (c: Buffer) => (transferBytes += c.length));
        const encoding = headers['content-encoding'];
        let stream: Readable = res;
        if (method !== 'HEAD' && encoding) {
          const decoder = encoding === 'br' ? zlib.createBrotliDecompress() : encoding === 'gzip' || encoding === 'deflate' ? zlib.createUnzip() : null;
          if (decoder) {
            decoder.on('error', () => finish(new GuardError('network', 'The response could not be decompressed.')));
            stream = res.pipe(decoder);
          }
        }
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on('data', (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) return finish(new GuardError('too_large', `The page is larger than the ${Math.round(maxBytes / 1e6)} MB limit.`));
          chunks.push(c);
        });
        stream.on('end', () => finish(null, { status, headers, body: Buffer.concat(chunks), transferBytes, ttfbMs, truncated: false }));
        res.on('error', () => finish(new GuardError('network', 'The connection dropped.')));
      },
    );
    req.on('error', () => finish(new GuardError('network', `The connection to ${target.host} failed.`)));
    req.end();
  });
}
