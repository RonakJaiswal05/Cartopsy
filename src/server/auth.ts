/**
 * One password for the person who runs this copy. On your own computer there is
 * none. As soon as others can reach the server it is required, because without
 * it anyone could read and delete everything.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCookie } from 'hono/cookie';
import { bucket } from './limits.ts';

const DAYS = 7, COOKIE = 'sw_session';
const digest = (s: string) => createHash('sha256').update(s).digest();
const LOOPBACK = /^(localhost|127(\.\d+){3}|::1|\[::1\])$/;

/** What stops this configuration from starting, or null. */
export function refusal(env: NodeJS.ProcessEnv): string | null {
  const open = !LOOPBACK.test(env.HOST || '127.0.0.1') || !!env.PUBLIC_ORIGIN || env.PUBLIC_AUDITS === '1';
  if (env.PUBLIC_ORIGIN) { try { if (!/^https?:$/.test(new URL(env.PUBLIC_ORIGIN).protocol)) throw 0; } catch { return 'PUBLIC_ORIGIN must be a full address such as https://lab.example.com.'; } }
  if (env.ADMIN_PASSWORD && env.ADMIN_PASSWORD.length < 12) return 'ADMIN_PASSWORD must have at least 12 characters.';
  if (!open) return null;
  if (!env.ADMIN_PASSWORD) return 'Others can reach this server (HOST, PUBLIC_ORIGIN or PUBLIC_AUDITS is set), so it needs ADMIN_PASSWORD, 12 characters or more.';
  if (env.NODE_ENV !== 'production') return 'The development server is for your own computer. To let others in, use "npm run build" and "npm start".';
  return null;
}

const page = (message = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Log in to Storewright</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;color:#10201b;font:17px/1.5 system-ui,sans-serif;background:#0e5445 linear-gradient(#ffffff12 1px,#0000 1px) 0 0/24px 24px;background-image:linear-gradient(#ffffff12 1px,#0000 1px),linear-gradient(90deg,#ffffff12 1px,#0000 1px)}
main{width:min(400px,calc(100vw - 32px));background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 40px 80px -20px #000a}main::before{content:'';display:block;height:26px;background:repeating-linear-gradient(90deg,#10201b 0 1px,#0000 1px 50px) 0 100%/100% 14px no-repeat,repeating-linear-gradient(90deg,#10201b 0 1px,#0000 1px 10px) 0 100%/100% 7px no-repeat,#ffc917}
h1,form,[role=alert]{margin:0 30px}h1{font-size:29px;font-weight:800;letter-spacing:-.02em;line-height:1.1;margin-block:30px 20px}form{padding-bottom:32px}label{display:block;font-weight:650;margin-bottom:6px}input,button{font:inherit;box-sizing:border-box;width:100%;min-height:50px;padding:8px 14px;border:1.5px solid #6b7b74;border-radius:10px}
button{margin-top:14px;background:#0e5445;border-color:#0e5445;color:#fff;font-weight:700;cursor:pointer}button:hover{background:#093d32}:focus-visible{outline:3px solid #1f6fe0;outline-offset:2px}[role=alert]{color:#a82813;font-weight:600;margin-bottom:16px}</style></head>
<body><main><h1>Log in to Storewright</h1>${message ? `<p role="alert">${message}</p>` : ''}<form method="post" action="/login"><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required autofocus><button>Log in</button></form></main></body></html>`;

export function addAuth(app: Hono, o: { password?: string; ip: (c: Context) => string; origins: () => string[]; secure: boolean; about: () => Record<string, unknown>; isOpen: (c: Context) => boolean }) {
  const sessions = new Map<string, number>();
  const tries = bucket(6, 6);
  const wanted = o.password ? digest(o.password) : null;
  const key = (c: Context) => { const t = getCookie(c, COOKIE); return t ? digest(t).toString('hex') : ''; };
  const inside = (c: Context) => !wanted || (sessions.get(key(c)) ?? 0) > Date.now();
  const cookie = (value: string, age: number) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${o.secure ? '; Secure' : ''}`;
  const show = (c: Context, message?: string, status: 200 | 401 | 403 | 429 = 200) => c.html(page(message), status, { 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" });

  app.use('/login', bodyLimit({ maxSize: 2000, onError: (c) => c.text('Too large', 413) }));
  app.get('/login', (c) => (inside(c) ? c.redirect('/') : show(c)));
  app.post('/login', async (c) => {
    if (!wanted) return c.redirect('/');
    if (!o.origins().includes(c.req.header('origin') ?? '')) return show(c, 'This request came from another site.', 403);
    if (!tries(o.ip(c))) return show(c, 'Too many tries. Wait a minute.', 429);
    const given = (await c.req.parseBody()).password;
    if (!timingSafeEqual(digest(typeof given === 'string' ? given : ''), wanted)) return show(c, 'That is not the password.', 401);
    const token = randomBytes(32).toString('base64url'), now = Date.now();
    for (const [k, end] of sessions) if (end < now) sessions.delete(k);
    sessions.set(digest(token).toString('hex'), now + DAYS * 86_400_000);
    c.header('Set-Cookie', cookie(token, DAYS * 86_400));
    return c.redirect('/', 303);
  });
  app.get('/api/session', (c) => c.json({ needed: !!wanted, inside: inside(c), ...o.about() }));
  app.use('*', async (c, next) => (inside(c) || o.isOpen(c) ? next() : c.json({ error: 'Log in first.' }, 401)));
  app.post('/api/logout', (c) => { sessions.delete(key(c)); c.header('Set-Cookie', cookie('', 0)); return c.json({ ok: true }); });
  return { inside };
}
