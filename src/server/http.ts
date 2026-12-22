/** The outermost layer: static files in production, and a promise that no request can end the process. */
import { existsSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { extname, join, resolve } from 'node:path';

// Pages may load only our own files. Previews run in sandboxed frames that carry their own, stricter policy.
const CSP = `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;
const types: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };

export const staticFiles = (folder: string): RequestListener => {
  const dist = resolve(folder);
  return (req, res) => {
    let path: string;
    try { path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { return void res.writeHead(400).end('Bad address'); }
    const file = resolve(dist, `.${path}`);
    const found = !path.includes('\0') && file.startsWith(`${dist}/`) && extname(file) && existsSync(file) && statSync(file).isFile() ? file : extname(path) ? null : join(dist, 'index.html');
    if (!found) return void res.writeHead(404).end('Not found');
    const body = readFileSync(found);
    res.writeHead(200, { 'content-type': types[extname(found)] ?? 'application/octet-stream', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' }).end(body);
  };
};

/** Wraps a listener so that anything it throws, now or later, becomes a plain 500. */
export const safely = (on: (req: IncomingMessage, res: ServerResponse) => unknown): RequestListener => (req, res) => {
  const fail = (e: unknown) => {
    console.error('[request]', e);
    try { res.headersSent ? res.destroy() : res.writeHead(500).end('Something went wrong on our side.'); } catch { res.destroy(); }
  };
  res.on('error', () => {});
  try { Promise.resolve(on(req, res)).catch(fail); } catch (e) { fail(e); }
};

/** Behind one trusted reverse proxy, the last entry is the one that proxy wrote. Anything before it is the visitor's own claim. */
export const lastForwarded = (header: string | undefined) => header?.split(',').at(-1)?.trim().slice(0, 64) || undefined;
