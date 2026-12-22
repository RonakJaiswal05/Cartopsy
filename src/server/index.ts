import { getConnInfo } from '@hono/node-server/conninfo';
import { getRequestListener } from '@hono/node-server';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { startDemoStores } from '../demo/server.ts';
import { registerDemoHost } from '../net/guard.ts';
import { createApp } from './app.ts';
import { openDb, saveSetting, setting } from './db.ts';
import { seed } from './seed.ts';
import { FRAME_DOC, frameCsp } from '../studio/frame.ts';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Storewright needs Node 22.13 or newer. You have ${process.versions.node}.`);
  process.exit(1);
}

const port = Number(process.env.PORT) || 5180;
const hostName = process.env.HOST || '127.0.0.1';
const production = process.env.NODE_ENV === 'production';
const dataDir = resolve(process.env.DATA_DIR || 'data');
const publicOrigin = process.env.PUBLIC_ORIGIN?.replace(/\/$/, '');
const origins = [`http://localhost:${port}`, `http://127.0.0.1:${port}`, ...(publicOrigin ? [publicOrigin] : [])];

const db = openDb(join(dataDir, 'storewright.db'));
const demos = await startDemoStores((key) => setting(db, `demo:${key}`, { repairs: [], installed: [] }), port + 1);
for (const d of demos) registerDemoHost(d.store.host, d.port);

const { app, startInspection } = createApp({
  db, dataDir, origins: () => origins, demoPorts: () => Object.fromEntries(demos.map((d) => [d.store.key, d.port])),
  clientIp: (c) => { try { return getConnInfo(c).remote.address ?? 'local'; } catch { return 'local'; } }, selfUrl: () => `http://127.0.0.1:${port}`,
});
seed(db);

// Pages may load only our own files. Previews run in sandboxed frames that carry their own, stricter policy.
const CSP = `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;
const types: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };
const listener = getRequestListener(app.fetch);
const isApi = (path: string) => /^\/(api|shots|demo-cdn|collect)(\/|$)/.test(path) || /^\/r\/[\w-]+\/report\.pdf$/.test(path);

const server = createServer();
let page: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => unknown;
if (production) {
  const dist = resolve('dist');
  if (!existsSync(join(dist, 'index.html'))) {
    console.error('Run "npm run build" first.');
    process.exit(1);
  }
  page = (req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    const file = resolve(dist, `.${path}`);
    const found = file.startsWith(`${dist}/`) && extname(file) && existsSync(file) ? file : extname(path) ? null : join(dist, 'index.html');
    if (!found) return res.writeHead(404).end('Not found');
    res.writeHead(200, { 'content-type': types[extname(found)] ?? 'application/octet-stream', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'cache-control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
    res.end(readFileSync(found));
  };
} else {
  const { createServer: createVite } = await import('vite');
  const vite = await createVite({ server: { middlewareMode: true, hmr: { server }, host: hostName }, appType: 'spa' });
  page = (req, res) => vite.middlewares(req, res);
}
server.on('request', (req, res) => {
  let path = '/';
  try { path = new URL(req.url ?? '/', 'http://x').pathname; } catch { /* fall through to the page */ }
  if (path === '/preview-frame') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': frameCsp(origins.join(' ')), 'x-content-type-options': 'nosniff' }).end(FRAME_DOC);
  return isApi(path) ? listener(req, res) : page(req, res);
});
server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${port} is taken. Try PORT=5280 npm run dev` : e);
  process.exit(1);
});
server.listen(port, hostName, () => {
  console.log(`\n  Storewright is running at http://localhost:${port}\n`);
  for (const d of demos) console.log(`  Demo shop  ${d.store.host.padEnd(24)} http://localhost:${d.port}`);
  console.log('');
  // First run: inspect the demo shops so there is something to look at straight away.
  if (!setting(db, 'welcomed', false)) {
    saveSetting(db, 'welcomed', true);
    for (const d of demos) startInspection(new URL(d.store.shop.url));
  }
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { db.close(); process.exit(0); });
