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
import { stripe } from '../plans/stripe.ts';
import { razorpay } from '../plans/razorpay.ts';
import type { Currency, Pack } from '../plans/types.ts';
import { DEFAULT_PACKS, type PlanOptions } from './plans.ts';
import { ownerVia, site } from './site.ts';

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
const brain = process.env.ANTHROPIC_API_KEY ? claude({ apiKey: process.env.ANTHROPIC_API_KEY, model: process.env.AUDIT_MODEL || undefined, askModel: process.env.ASK_MODEL || undefined, effort: effort as 'low' | 'medium' | 'high' | undefined, baseURL: process.env.ANTHROPIC_BASE_URL || undefined }) : undefined;

// What is sold. A pack is written as price:credits, such as 9:5, in PLAN_CURRENCY.
const env = process.env;
const pack = (name: string, or: Pack): Pack => {
  const v = env[name];
  if (!v) return or;
  const [price, credits] = v.split(':').map(Number);
  if (!(price > 0 && price < 100_000) || !(Number.isInteger(credits) && credits >= 1 && credits <= 500)) { console.error(`${name} must look like 9:5, which is the price and the number of audits.`); process.exit(1); }
  return { ...or, price: Math.round(price * 100), credits };
};
const currency = (env.PLAN_CURRENCY || 'USD').toUpperCase() as Currency;
if (!['USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD'].includes(currency)) { console.error('PLAN_CURRENCY must be USD, EUR, GBP, INR, CAD or AUD.'); process.exit(1); }
const provider = env.STRIPE_SECRET_KEY ? stripe({ key: env.STRIPE_SECRET_KEY, hookSecret: env.STRIPE_WEBHOOK_SECRET ?? '', baseURL: env.STRIPE_BASE_URL || undefined })
  : env.RAZORPAY_KEY_ID ? razorpay({ keyId: env.RAZORPAY_KEY_ID, keySecret: env.RAZORPAY_KEY_SECRET ?? '', hookSecret: env.RAZORPAY_WEBHOOK_SECRET ?? '', baseURL: env.RAZORPAY_BASE_URL || undefined }) : undefined;
if (provider && !publicOrigin) { console.error('Taking payments needs PUBLIC_ORIGIN, the address buyers come back to.'); process.exit(1); }
// Without the webhook secret a refund could not take credits back, so paying stays off.
if (provider && !(provider.name === 'stripe' ? env.STRIPE_WEBHOOK_SECRET : env.RAZORPAY_KEY_SECRET && env.RAZORPAY_WEBHOOK_SECRET)) { console.error(provider.name === 'stripe' ? 'STRIPE_WEBHOOK_SECRET is missing.' : 'RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET are needed too.'); process.exit(1); }
const sells: PlanOptions = { packs: [pack('PLAN_STARTER', DEFAULT_PACKS[0]), pack('PLAN_AGENCY', DEFAULT_PACKS[1])], currency, provider, origin: publicOrigin, secure: !!publicOrigin?.startsWith('https:') };

const db = openDb(join(dataDir, 'storewright.db'));
const demos = await startDemoStores((key) => setting(db, `demo:${key}`, { repairs: [], installed: [] }), port + 1);
for (const d of demos) registerDemoHost(d.store.host, d.port);

const { app, startInspection } = createApp({
  db, dataDir, origins: () => origins, demoPorts: () => Object.fromEntries(demos.map((d) => [d.store.key, d.port])),
  clientIp: (c) => { try { return (trustProxy && lastForwarded(c.req.header('x-forwarded-for'))) || getConnInfo(c).remote.address || 'local'; } catch { return 'local'; } },
  selfUrl: () => `http://${own}:${port}`, password: process.env.ADMIN_PASSWORD || undefined, secureCookie: !!publicOrigin?.startsWith('https:'), hosted: wildcard || !!publicOrigin,
  plans: sells, auditMax: amount('AUDIT_MAX_USD', 2),
  brain, dailyLimit, publicAudits: process.env.PUBLIC_AUDITS === '1', publicDaily: amount('PUBLIC_DAILY_SHOPS', 60),
});
seed(db);

const listener = getRequestListener(app.fetch);
const web = site({
  origin: publicOrigin ?? `http://localhost:${port}`, assets: resolve(production ? 'dist' : 'public'), db, env: process.env, owner: ownerVia(app.fetch, origins[0]),
  open: process.env.PUBLIC_AUDITS === '1' || !(wildcard || publicOrigin),
  plans: () => (process.env.PUBLIC_AUDITS === '1' ? { packs: sells.packs, currency: sells.currency, payments: sells.provider && sells.origin && brain ? sells.provider.name : null } : null),
});
const isApi = (path: string) => /^\/(api|shots|demo-cdn|collect|login|hooks)(\/|$)/.test(path) || /^\/r\/[\w-]+\/report\.pdf$/.test(path);

const server = createServer();
let page: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => unknown;
if (production) {
  const dist = resolve('dist');
  if (!existsSync(join(dist, 'index.html'))) {
    console.error('Run "npm run build" first.');
    process.exit(1);
  }
  page = staticFiles(dist, web.shell);
} else {
  const { createServer: createVite } = await import('vite');
  const vite = await createVite({ server: { middlewareMode: true, hmr: { server }, host: hostName }, appType: 'spa' });
  page = (req, res) => vite.middlewares(req, res);
}
server.on('request', safely((req, res) => {
  let path = '/';
  try { path = new URL(req.url ?? '/', 'http://x').pathname; } catch { return res.writeHead(400).end('Bad address'); }
  if (path === '/preview-frame') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': frameCsp(origins.join(' ')), 'x-content-type-options': 'nosniff' }).end(FRAME_DOC);
  if (web.answer(req, res)) return;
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
  console.log(`\n  Free checks: ${process.env.PUBLIC_AUDITS === '1' ? 'open to everybody, and visitors never reach Claude' : 'for you only'}. Payments: ${provider ? provider.name : 'off, so make access codes by hand on the Sales page'}.`);
  console.log(brain ? `  Claude audits: on (${brain.model}, at most $${dailyLimit} a day)` : '  Claude audits: practice shops only. Set ANTHROPIC_API_KEY to audit any shop.');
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
