/**
 * One password for the person who runs this copy. On your own computer there is
 * none. As soon as others can reach the server it is required, because without
 * it anyone could read and delete everything.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getCookie } from 'hono/cookie';
import { BRAND } from '../brand.ts';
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

/**
 * The login page: a receipt on paper with the mark, one field and one button. The same look as the app (src/web/design/tokens.css),
 * written out here because this page loads nothing: its policy allows inline styles only, so the faces are the system's.
 */
const page = (message = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#f2f1ea"><title>Log in to ${BRAND.name}</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;min-height:100svh;display:grid;place-items:center;padding:32px 16px;color:#121210;background:#f2f1ea;font:17px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif}
main{position:relative;width:min(400px,100%);padding:42px 26px 46px;filter:drop-shadow(0 1px 0 #12121029) drop-shadow(0 16px 18px #12121029)}
main::before{content:'';position:absolute;inset:0;z-index:-1;background:#fff;-webkit-mask:conic-gradient(from -45deg at bottom,#0000,#000 1deg 89deg,#0000 90deg) bottom/10px 51% repeat-x,conic-gradient(from 135deg at top,#0000,#000 1deg 89deg,#0000 90deg) top/10px 51% repeat-x;mask:conic-gradient(from -45deg at bottom,#0000,#000 1deg 89deg,#0000 90deg) bottom/10px 51% repeat-x,conic-gradient(from 135deg at top,#0000,#000 1deg 89deg,#0000 90deg) top/10px 51% repeat-x}
svg{display:block;width:56px;height:56px;margin:0 auto 14px}h1{margin:0;text-align:center;font:900 34px/.95 'Arial Narrow',Impact,system-ui,sans-serif;font-stretch:condensed;text-transform:uppercase;letter-spacing:.01em}
hr{border:0;border-top:2px dashed #8a887c;margin:18px 0}label{display:block;margin-bottom:6px;font:600 12px/1.3 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.08em;text-transform:uppercase}
input,button{font:inherit;width:100%;min-height:50px;padding:10px 14px;border:2px solid #121210;border-radius:3px;background:#fff;color:#121210}input:focus-visible{outline:3px solid #1a34d1;outline-offset:0;box-shadow:4px 4px 0 #ffe227}
button{margin-top:16px;background:#f5450f;font-weight:800;font-size:20px;letter-spacing:.05em;text-transform:uppercase;cursor:pointer;box-shadow:4px 4px 0 #121210;transition:translate .12s,box-shadow .12s}button:hover{translate:-1px -1px;box-shadow:6px 6px 0 #121210}button:active{translate:3px 3px;box-shadow:1px 1px 0 #121210}
:focus-visible{outline:3px solid #1a34d1;outline-offset:3px}[role=alert]{margin:0 0 14px;color:#ad2405;font-weight:600}[role=alert]::before{content:'▲ ';font-size:.8em}small{display:block;margin-top:22px;text-align:center;color:#4b4a43;font:500 12px/1.5 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.06em;text-transform:uppercase}
@media (prefers-reduced-motion:reduce){button{transition:none}}</style></head>
<body><main><svg viewBox="0 0 64 64" aria-hidden="true"><g transform="rotate(-8 32 32)" stroke="#121210" stroke-width="4" stroke-linejoin="round"><path d="M11 7h42a5 5 0 0 1 5 5v27L41 57H11a5 5 0 0 1-5-5V12a5 5 0 0 1 5-5z" fill="#f5450f"/><path d="M58 39H46a5 5 0 0 0-5 5v13z" fill="#fff"/><path d="M24 23l10-7h6v30h-9V28l-7 3z" fill="#121210" stroke="none"/></g></svg><h1>Log in to ${BRAND.name}</h1><hr>${message ? `<p role="alert">${message}</p>` : ''}<form method="post" action="/login"><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required autofocus${message ? ' aria-invalid="true"' : ''}><button>Log in</button></form><small>Owner only</small></main></body></html>`;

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
