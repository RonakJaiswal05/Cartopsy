/**
 * The read-only demo as plain files, for GitHub Pages:  npm run build:pages
 *
 * Builds the app with VITE_STATIC=1, starts the real server on a new empty database, waits until it has read the
 * three practice shops, and saves what a visitor gets from it: pages, data and screenshots. Nothing is asked with the
 * owner's login, so nothing private can end up in the files. The result is in dist-pages.
 *
 *   PAGES_BASE    where the site lives on its host, '/Cartopsy/' when not given
 *   PAGES_ORIGIN  the address of the host, https://ronakjaiswal05.github.io when not given
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { build } from 'vite';
import { demoStores } from '../src/demo/catalogue.ts';
import { pagesBase as BASE } from '../vite.pages.config.ts';

const ROOT = resolve(import.meta.dirname, '..'), OUT = join(ROOT, 'dist-pages');
const ORIGIN = new URL(process.env.PAGES_ORIGIN || 'https://ronakjaiswal05.github.io').origin, SITE = ORIGIN + BASE;
const PUBLIC = ['/', '/plans', '/checks', '/faq', '/how-it-works', '/privacy', '/terms', '/refunds', '/contact'];
const TEXTS = ['how-it-works', 'faq', 'privacy', 'terms', 'refunds', 'contact'];
/** Pages with nothing for a reader without scripts. They get a file too, so that opening one directly is not answered with 404. */
const APP = ['/versus', '/studio', '/tests', '/clients', '/watching', '/sales', '/login', '/plans/done'];
const NOTICE = '<p role="note"><strong>Read-only demo.</strong> Three practice shops, saved as files on GitHub. Checking your own shop needs the full version.</p>';

type Row = { host: string; runs: { id: string; score: number | null }[] };
type Reading = { audit: { status: string } | null; status: string };

/** The server uses the port after its own for each practice shop, so four in a row must be free. */
async function sparePort(): Promise<number> {
  const free = (port: number) => new Promise<boolean>((done) => { const s = createServer().once('error', () => done(false)).listen(port, '127.0.0.1', () => s.close(() => done(true))); });
  for (let i = 0; i < 50; i++) {
    const port = 20_000 + Math.floor(Math.random() * 10_000);
    if ((await Promise.all([0, 1, 2, 3].map((n) => free(port + n)))).every(Boolean)) return port;
  }
  throw new Error('No free ports.');
}

const work = mkdtempSync(join(tmpdir(), 'pages-'));
let server: ChildProcess | undefined;
const stop = async () => {
  if (server && server.exitCode === null && server.signalCode === null) {
    const gone = new Promise<void>((done) => server!.once('exit', () => done()));
    server.kill('SIGTERM');
    if (await Promise.race([gone.then(() => false), sleep(5000, true)])) { server.kill('SIGKILL'); await gone; }
  }
  rmSync(work, { recursive: true, force: true });
};
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void stop().then(() => process.exit(1)));

async function main() {
  await build({ configFile: join(ROOT, 'vite.pages.config.ts'), root: ROOT, mode: 'production', logLevel: 'warn', build: { outDir: OUT, emptyOutDir: true } });

  // The server serves ./dist, so it is started in a folder where that is a copy of this build. The normal dist is left alone.
  for (const name of ['src', 'theme', 'node_modules', 'package.json', 'tsconfig.json']) symlinkSync(join(ROOT, name), join(work, name));
  cpSync(OUT, join(work, 'dist'), { recursive: true });
  const port = await sparePort(), own = `http://localhost:${port}`;
  // Only what the server needs to run. No key of the machine it is built on goes in.
  const pass = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(PATH|HOME|TMPDIR|TEMP|LANG|TZ|CHROME_PATH|PLAYWRIGHT_BROWSERS_PATH)$/.test(k)));
  let log = '';
  server = spawn(process.execPath, ['--import', 'tsx', join(ROOT, 'src/server/index.ts')], {
    cwd: work, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...pass, NODE_ENV: 'production', PORT: String(port), DATA_DIR: join(work, 'data'), PUBLIC_AUDITS: '1', PUBLIC_ORIGIN: ORIGIN, ADMIN_PASSWORD: randomBytes(24).toString('base64url') },
  });
  for (const s of [server.stdout!, server.stderr!]) s.on('data', (d) => (log += d));

  const get = async (path: string) => { const r = await fetch(own + path); if (!r.ok) throw new Error(`${path} answered ${r.status}`); return r; };
  const until = async <T>(what: string, seconds: number, look: () => Promise<T | false | undefined>): Promise<T> => {
    for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(700)) {
      if (server!.exitCode !== null) break;
      const found = await look().catch(() => undefined);
      if (found) return found;
    }
    throw new Error(`${what} did not happen in time. The server said:\n${log}`);
  };
  await until('The start of the server', 40, async () => (await get('/api/session')).ok);
  const stores = await until('The reading of the practice shops', 240, async () => {
    const { stores } = (await (await get('/api/stores')).json()) as { stores: Row[] };
    return demoStores.every((d) => stores.find((s) => s.host === d.host)?.runs[0]?.score != null) && stores;
  });

  // A reading has a new random id every time. In the files it is called after its shop, so a link to it survives the next build.
  const names = stores.map((s) => [s.runs[0]!.id, demoStores.find((d) => d.host === s.host)!.key] as const), keys = names.map(([, key]) => key);
  const named = (text: string) => names.reduce((t, [id, key]) => t.replaceAll(id, key), text);
  const save = (path: string, content: string | Uint8Array) => { const file = join(OUT, path); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, content); };
  /** Full addresses move under the base, and a page's address ends in a slash, as the host serves it. */
  const absolute = (text: string) => PUBLIC.slice(1).reduce((t, p) => t.replace(new RegExp(`${ORIGIN.replaceAll('.', '\\.')}${BASE}${p.slice(1)}(?![\\w/.-])`, 'g'), `${SITE}${p.slice(1)}/`), text.replace(new RegExp(`${ORIGIN.replaceAll('.', '\\.')}(?:/|(?=["'<\\s]))`, 'g'), SITE));
  /** Links and files in the markup that start at the root. Those from the Vite build have the base already. */
  const markup = (html: string) => absolute(html).replace(/ (href|src)="\/(?!\/)([^"]*)"/g, (all, name, rest) => (`/${rest}`.startsWith(BASE) ? all : ` ${name}="${BASE}${rest}"`)).replace(/(<div data-static="[^"]*">)/, `$1${NOTICE}`);

  /* ---------- data ---------- */
  for (const path of ['session', 'plans', 'rules', 'stores', 'demo', 'wallet']) save(`api/${path}.json`, named(await (await get(`/api/${path}`)).text()));
  const session = JSON.parse(readFileSync(join(OUT, 'api/session.json'), 'utf8')) as { inside: boolean };
  if (session.inside) throw new Error('The files must be saved as a visitor.');
  const shots = new Set<string>();
  for (const [id, key] of names) {
    const text = await (await get(`/api/inspections/${id}`)).text(), reading = JSON.parse(text) as Reading;
    if (reading.status !== 'done' || reading.audit?.status !== 'done') throw new Error(`The audit of ${key} is not finished.`);
    save(`api/inspections/${key}.json`, named(text));
    for (const [file] of text.matchAll(/[\w-]+-(?:home|collection|product|cart)-(?:phone|desktop)\.jpg/g)) shots.add(file);
  }
  // Without a browser the server still reads a shop, but takes no pictures.
  for (const [id, key] of names) if (![...shots].some((f) => f.startsWith(`${id}-`))) throw new Error(`There are no screenshots of ${key}. Is Chromium installed? (npx playwright install chromium)`);
  for (const file of shots) save(`shots/${named(file)}`, new Uint8Array(await (await get(`/shots/${file}`)).arrayBuffer()));
  for (const slug of TEXTS) save(`site/${slug}.json`, absolute(await (await get(`/site/${slug}.json`)).text()));

  /* ---------- pages ---------- */
  for (const path of PUBLIC) save(join(path, 'index.html'), markup(await (await get(path)).text()));
  // An address that is not a file. The app starts and shows the page, or says that there is none.
  const app = markup(await (await get('/versus')).text());
  save('404.html', app);
  for (const path of [...APP, ...keys.map((k) => `/i/${k}`), ...keys.flatMap((a) => keys.filter((b) => b !== a).map((b) => `/versus/${a}/${b}`))]) save(join(path, 'index.html'), app);

  /* ---------- files for programs ---------- */
  save('robots.txt', absolute(await (await get('/robots.txt')).text()).replace(/^((?:Dis)?[Aa]llow: )\//gm, `$1${BASE}`));
  save('sitemap.xml', absolute(await (await get('/sitemap.xml')).text()));
  for (const path of ['llms.txt', 'llms-full.txt']) save(path, absolute(await (await get(`/${path}`)).text()).replace('\n\n', '\n\nThis copy is a read-only demo with three practice shops. Checking a shop needs the full version. The rest describes the full version.\n\n'));
  const manifest = await (await get('/site.webmanifest')).json() as { id: string; start_url: string; scope: string; icons: { src: string }[] };
  save('site.webmanifest', JSON.stringify({ ...manifest, id: BASE, start_url: BASE, scope: BASE, icons: manifest.icons.map((i) => ({ ...i, src: BASE + i.src.slice(1) })) }));
  save('.nojekyll', '');
  rmSync(join(OUT, '500.html'), { force: true }); // a page for the server's own failures

  check(names.map(([id]) => id));
}

/** What would only show once it is online: a path that misses the base, or something of this machine. */
function check(ids: string[]) {
  const files = (readdirSync(OUT, { recursive: true }) as string[]).filter((f) => statSync(join(OUT, f)).isFile());
  for (const f of files.filter((f) => /\.(html|js|css|json|txt|xml|webmanifest)$/.test(f))) {
    const text = readFileSync(join(OUT, f), 'utf8'), bad = (what: string) => { throw new Error(`${f}: ${what}`); };
    if (ids.some((id) => text.includes(id))) bad('an id was not renamed');
    if (text.includes(work)) bad('a path of this machine');
    if (BASE !== '/' && /["'`(]\/(shots|brand|assets)\//.test(text)) bad('a file address without the base');
    if (BASE !== '/' && f.endsWith('.html')) for (const [, to] of text.matchAll(/ (?:href|src)="(\/[^"]*)"/g)) if (!to!.startsWith(BASE)) bad(`${to} is outside the base`);
  }
  const size = files.reduce((n, f) => n + statSync(join(OUT, f)).size, 0);
  console.log(`dist-pages: ${files.length} files, ${(size / 1024 / 1024).toFixed(1)} MB, for ${SITE}`);
}

try { await main(); } catch (e) { console.error(e); process.exitCode = 1; } finally { await stop(); }
