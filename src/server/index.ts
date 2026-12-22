import { getConnInfo } from '@hono/node-server/conninfo';
import { getRequestListener } from '@hono/node-server';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startDemoStores } from '../demo/server.ts';
import { registerDemoHost } from '../net/guard.ts';
import { createApp } from './app.ts';
import { openDb, saveSetting, setting } from './db.ts';
import { refusal } from './auth.ts';
import { forStrangers } from '../audit/budget.ts';
import { claude } from '../audit/claude.ts';
import { lastForwarded, safely, staticFiles } from './http.ts';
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
const publicOrigin = process.env.PUBLIC_ORIGIN && URL.canParse(process.env.PUBLIC_ORIGIN) ? new URL(process.env.PUBLIC_ORIGIN).origin : undefined;
const origins = [`http://localhost:${port}`, `http://127.0.0.1:${port}`, ...(publicOrigin ? [publicOrigin] : [])];

const no = refusal(process.env);
if (no) {
  console.error(no);
  process.exit(1);
}
const wildcard = hostName === '0.0.0.0' || hostName === '::';
const own = wildcard ? '127.0.0.1' : hostName.includes(':') ? `[${hostName}]` : hostName;
if (!origins.includes(`http://${own}:${port}`)) origins.push(`http://${own}:${port}`);
const trustProxy = process.env.TRUST_PROXY === '1';

const effort = process.env.AUDIT_EFFORT;
if (effort && !['low', 'medium', 'high'].includes(effort)) { console.error('AUDIT_EFFORT must be low, medium or high.'); process.exit(1); }
const amount = (name: string, or: number) => { const v = process.env[name]; const n = v ? Number(v) : or; if (!(n >= 0)) { console.error(`${name} must be a number.`); process.exit(1); } return n; };
const dailyLimit = amount('AUDIT_DAILY_USD', 3);
const brain = process.env.ANTHROPIC_API_KEY ? claude({ apiKey: process.env.ANTHROPIC_API_KEY, model: process.env.AUDIT_MODEL || undefined, effort: effort as 'low' | 'medium' | 'high' | undefined, baseURL: process.env.ANTHROPIC_BASE_URL || undefined }) : undefined;

const db = openDb(join(dataDir, 'storewright.db'));
const demos = await startDemoStores((key) => setting(db, `demo:${key}`, { repairs: [], installed: [] }), port + 1);
for (const d of demos) registerDemoHost(d.store.host, d.port);

const { app, startInspection } = createApp({
  db, dataDir, origins: () => origins, demoPorts: () => Object.fromEntries(demos.map((d) => [d.store.key, d.port])),
  clientIp: (c) => { try { return (trustProxy && lastForwarded(c.req.header('x-forwarded-for'))) || getConnInfo(c).remote.address || 'local'; } catch { return 'local'; } },
  selfUrl: () => `http://${own}:${port}`, password: process.env.ADMIN_PASSWORD || undefined, secureCookie: !!publicOrigin?.startsWith('https:'), hosted: wildcard || !!publicOrigin,
  brain, dailyLimit, publicAudits: process.env.PUBLIC_AUDITS === '1', publicDaily: amount('PUBLIC_DAILY_SHOPS', 60),
});
seed(db);

const listener = getRequestListener(app.fetch);
const isApi = (path: string) => /^\/(api|shots|demo-cdn|collect|login)(\/|$)/.test(path) || /^\/r\/[\w-]+\/report\.pdf$/.test(path);

const server = createServer();
let page: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => unknown;
if (production) {
  const dist = resolve('dist');
  if (!existsSync(join(dist, 'index.html'))) {
    console.error('Run "npm run build" first.');
    process.exit(1);
  }
  page = staticFiles(dist);
} else {
  const { createServer: createVite } = await import('vite');
  const vite = await createVite({ server: { middlewareMode: true, hmr: { server }, host: hostName }, appType: 'spa' });
  page = (req, res) => vite.middlewares(req, res);
}
server.on('request', safely((req, res) => {
  let path = '/';
  try { path = new URL(req.url ?? '/', 'http://x').pathname; } catch { return res.writeHead(400).end('Bad address'); }
  if (path === '/preview-frame') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': frameCsp(origins.join(' ')), 'x-content-type-options': 'nosniff' }).end(FRAME_DOC);
  return isApi(path) ? listener(req, res) : page(req, res);
}));
server.requestTimeout = 30_000;
// The last net. Requests and inspections catch their own errors; one that slips past both is written down and does not stop everyone else.
process.on('uncaughtException', (e) => console.error('[uncaught]', e));
process.on('unhandledRejection', (e) => console.error('[unhandled]', e));
server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${port} is taken. Try PORT=5280 npm run dev` : e);
  process.exit(1);
});
server.listen(port, hostName, () => {
  console.log(`\n  Storewright is running at http://localhost:${port}\n`);
  for (const d of demos) console.log(`  Demo shop  ${d.store.host.padEnd(24)} http://localhost:${d.port}`);
  console.log(brain ? `\n  Claude audits: on (${brain.model}, at most $${dailyLimit} a day)` : '\n  Claude audits: practice shops only. Set ANTHROPIC_API_KEY to audit any shop.');
  // The measure is a large shop: its text and 14 pictures.
  const one = brain?.most('audit', 'word '.repeat(20_000), Array(14).fill({ w: 780, h: 2000 })) ?? 0, part = process.env.PUBLIC_AUDITS === '1' ? forStrangers(dailyLimit) : dailyLimit;
  if (one > part) console.log(`  AUDIT_DAILY_USD is small: a large shop needs room for about $${one.toFixed(2)}, and there is $${part.toFixed(2)}. Its audit will not start.`);
  console.log('');
  // First run: inspect the demo shops so there is something to look at straight away.
  if (!setting(db, 'welcomed', false)) {
    saveSetting(db, 'welcomed', true);
    for (const d of demos) startInspection(new URL(d.store.shop.url));
  }
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { db.close(); process.exit(0); });
