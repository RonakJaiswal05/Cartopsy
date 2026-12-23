/** The outermost layer: static files in production, and a promise that no request can end the process. */
import { existsSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { BRAND } from '../brand.ts';

// Pages may load only our own files. Previews run in sandboxed frames that carry their own, stricter policy.
const CSP = `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;
const types: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.webp': 'image/webp', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

/** The headers every page and file gets. */
const guard = { 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin' };
/** What `site().shell` gives for an address that is not a file. */
type Shell = (req: IncomingMessage, path: string, template: string) => { status: number; html: string; headers: Record<string, string> } | { redirect: string };

/**
 * Serves the built files. An address that is not a file is a page of the app: with `shell` it gets its own
 * head and text, and 404 when the app has no such page. Without `shell` every such address gets index.html, as before.
 */
export const staticFiles = (folder: string, shell?: Shell): RequestListener => {
  const dist = resolve(folder);
  return (req, res) => {
    let path: string;
    try { path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname); } catch { return void res.writeHead(400).end('Bad address'); }
    const file = resolve(dist, `.${path}`);
    // index.html is only ever sent as a page, so that it never goes out without its head.
    const found = !path.includes('\0') && file.startsWith(`${dist}/`) && extname(file) && path !== '/index.html' && existsSync(file) && statSync(file).isFile() ? file : extname(path) ? null : join(dist, 'index.html');
    if (!found) return void res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' }).end('Not found');
    const head = req.method === 'HEAD';
    if (found === join(dist, 'index.html') && shell) {
      const page = shell(req, path, readFileSync(found, 'utf8'));
      if ('redirect' in page) return void res.writeHead(308, { location: page.redirect, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }).end();
      return void res.writeHead(page.status, { 'content-type': types['.html'], ...guard, 'cache-control': 'no-cache', ...page.headers }).end(head ? undefined : page.html);
    }
    const body = readFileSync(found);
    res.writeHead(200, { 'content-type': types[extname(found)] ?? 'application/octet-stream', ...guard, 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' }).end(head ? undefined : body);
  };
};

/** A page for the rare moment something breaks, for people. It loads nothing, so it works when little else does. */
export const errorPage = (title: string, text: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} | ${BRAND.name}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.5 system-ui,sans-serif;color:#10201b;background:#eef2f0}main{max-width:30rem;padding:2rem}h1{font-size:1.8rem;line-height:1.15;margin:0 0 .6rem}a{color:#0b6350}</style></head><body><main><h1>${title}</h1><p>${text}</p><p><a href="/">Go to the start</a></p></main></body></html>`;
const BROKEN = 'It is not your fault. Please try again in a minute.';

/** Wraps a listener so that anything it throws, now or later, becomes a plain 500. */
export const safely = (on: (req: IncomingMessage, res: ServerResponse) => unknown): RequestListener => (req, res) => {
  const fail = (e: unknown) => {
    console.error('[request]', e);
    // A person gets a page they can read. A program gets one plain line.
    const html = /text\/html/.test(String(req.headers.accept ?? ''));
    try { res.headersSent ? res.destroy() : res.writeHead(500, { 'content-type': html ? types['.html'] : 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', ...(html ? { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'" } : {}) }).end(html ? errorPage('Something went wrong on our side', BROKEN) : 'Something went wrong on our side.'); } catch { res.destroy(); }
  };
  res.on('error', () => {});
  try { Promise.resolve(on(req, res)).catch(fail); } catch (e) { fail(e); }
};

/** Behind one trusted reverse proxy, the last entry is the one that proxy wrote. Anything before it is the visitor's own claim. */
export const lastForwarded = (header: string | undefined) => header?.split(',').at(-1)?.trim().slice(0, 64) || undefined;
