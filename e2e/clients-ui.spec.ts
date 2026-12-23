/**
 * The Clients workspace and the client's portal, with the API played by this file.
 * Selectors are roles, labels and text only, so a new look does not break them.
 *
 * Run against a dev server:  CLIENTS_URL=http://localhost:5700 npx playwright test e2e/clients-ui.spec.ts --trace off
 * Until main.tsx has the routes /clients and /c/:token, a dev server gets a tiny stand-in for main.tsx that mounts the two pages.
 * CLIENTS_SHOTS=dir also saves pictures of every state.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { watch } from './helpers.ts';

if (process.env.CLIENTS_URL) test.use({ baseURL: process.env.CLIENTS_URL });
const SHOTS = process.env.CLIENTS_SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }); };

const DAY = 86_400_000, T0 = Date.UTC(2026, 9, 1, 12);
const TOKEN = 'p0rtal-T0ken_abcdefghijklmnopqrs', NEW_TOKEN = 'n3w-T0ken_abcdefghijklmnopqrstuv';
type Client = Record<string, any>;
const reading = (id: string, day: number, checks: number) => ({ id, at: T0 + day * DAY, checks, score: null });
const seed = (): Client[] => [
  { id: 'c-marlow', name: 'Marlow Candle Co', contact: 'Ines Okafor, ines@marlowcandle.example', note: 'Wants a monthly check.\nInvoice at the end of the month.', status: 'active', created: T0, updated: T0 + 40 * DAY, portal: { at: T0 + 30 * DAY },
    shops: [
      { host: 'marlowcandle.example', name: 'Marlow Candle Co', readings: 3, latest: reading('r3', 40, 74), first: reading('r1', 2, 52), change: 22 },
      { host: 'wholesale.marlowcandle.example', name: 'Marlow Wholesale', readings: 2, latest: reading('r5', 38, 58), first: reading('r4', 5, 63), change: -5 },
      { host: 'marlow-outlet.example', name: 'marlow-outlet.example', readings: 0, latest: null, first: null, change: null },
    ],
    log: [{ id: 'e2', at: T0 + 39 * DAY, text: 'Rewrote the delivery promise on the product page', reading: 'r3' }, { id: 'e1', at: T0 + 3 * DAY, text: 'First call with Ines', reading: null }],
    reports: [{ token: 'rep-1', host: 'marlowcandle.example', client: 'Marlow Candle Co', created: T0 + 41 * DAY }] },
  { id: 'c-pine', name: 'Pine and Tallow', contact: '', note: '', status: 'lead', created: T0, updated: T0, portal: null, shops: [], log: [], reports: [] },
  { id: 'c-brindle', name: 'Brindle Bikes', contact: '', note: '', status: 'paused', created: T0, updated: T0, portal: null, shops: [{ host: 'brindlebikes.example', name: 'Brindle Bikes', readings: 1, latest: reading('r7', 9, 66), first: reading('r7', 9, 66), change: null }], log: [], reports: [] },
];
const PORTAL = {
  agency: { name: 'Fennel and Rook', accent: '#7a1f5c', logo: null as string | null }, client: 'Marlow Candle Co',
  shops: [
    { name: 'Marlow Candle Co', host: 'marlowcandle.example', history: [{ at: T0 + 2 * DAY, score: 52 }, { at: T0 + 20 * DAY, score: 61 }, { at: T0 + 40 * DAY, score: 74 }], reports: [{ token: 'rep-1', created: T0 + 41 * DAY }] },
    { name: 'Marlow Wholesale', host: 'wholesale.marlowcandle.example', history: [{ at: T0 + 5 * DAY, score: 63 }, { at: T0 + 38 * DAY, score: 58 }], reports: [] },
    { name: 'marlow-outlet.example', host: 'marlow-outlet.example', history: [], reports: [] },
  ],
};

interface Play { clients?: Client[]; denied?: 401 | 403; fail?: boolean; slow?: number; portal?: typeof PORTAL | null; failWrites?: boolean }
/** Plays the server. Returns what was written, so a test can look at the requests as well as the screen. */
async function play(page: Page, o: Play = {}) {
  const clients = o.clients ?? seed(), writes: { method: string; path: string; body: any }[] = [], state = { fail: !!o.fail, failWrites: !!o.failWrites };
  const json = (r: Route, body: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/**', async (r) => {
    const req = r.request(), path = new URL(req.url()).pathname, method = req.method(), body = method === 'GET' ? null : req.postDataJSON();
    if (path === '/api/session') return json(r, { needed: false, inside: !o.denied, public: true, claude: false, plans: !!o.denied });
    if (path === '/api/wallet') return json(r, { wallet: o.denied === 403 ? { credits: 2, granted: 5, features: [], watches: 0, until: null, audits: [] } : null });
    if (path.startsWith('/api/portal/')) return path === `/api/portal/${TOKEN}` && o.portal !== null ? json(r, o.portal ?? PORTAL) : json(r, { error: 'This link does not work. Ask whoever sent it for a new one.' }, 404);
    if (!path.startsWith('/api/clients')) return json(r, { error: 'Not found' }, 404);
    if (o.slow) await new Promise((f) => setTimeout(f, o.slow));
    if (o.denied) return json(r, { error: o.denied === 401 ? 'Enter your access code first.' : 'Your pack does not include clients.' }, o.denied);
    if (method === 'GET') return state.fail ? json(r, { error: 'Something went wrong on our side.' }, 500) : json(r, { clients, limits: { clients: 200, shops: 20, log: 300 } });
    writes.push({ method, path, body });
    if (state.failWrites) return json(r, { error: '"not a shop" is not a shop address. Use something like example.com.' }, 400);
    const [, , , id, part, entry] = path.split('/'), c = clients.find((x) => x.id === id);
    if (!id && method === 'POST') { const made = { id: 'c-new', contact: '', note: '', status: 'lead', created: T0, updated: T0, portal: null, log: [], reports: [], ...body, shops: (body.shops ?? []).map((host: string) => ({ host, name: host, readings: 0, latest: null, first: null, change: null })) }; clients.unshift(made); return json(r, { client: made }); }
    if (!c) return json(r, { error: 'That client was not found.' }, 404);
    if (part === 'portal') { c.portal = method === 'POST' ? { at: T0 + 50 * DAY } : null; return json(r, method === 'POST' ? { token: NEW_TOKEN, at: T0 + 50 * DAY } : { ok: true }); }
    if (part === 'log' && method === 'POST') c.log.unshift({ id: `e${c.log.length + 1}x`, at: body.at, text: body.text, reading: body.reading ?? null });
    else if (part === 'log') c.log = c.log.filter((e: any) => e.id !== entry);
    else if (method === 'DELETE') { clients.splice(clients.indexOf(c), 1); return json(r, { ok: true }); }
    else { const { shops, ...rest } = body; Object.assign(c, rest); if (shops) c.shops = shops.map((host: string) => c.shops.find((s: any) => s.host === host) ?? { host, name: host, readings: 0, latest: null, first: null, change: null }); }
    return json(r, { client: c });
  });
  // Before the pages are wired into main.tsx, a dev server gets a stand-in that mounts them with the same modules.
  await page.route('**/src/web/main.tsx', async (r) => {
    const res = await r.fetch(), src = await res.text();
    if (src.includes('Clients.tsx')) return r.fulfill({ response: res });
    const dep = (name: string) => src.match(new RegExp(`"(/node_modules/\\.vite/deps/${name}\\.js[^"]*)"`))![1];
    return r.fulfill({ contentType: 'text/javascript', body: `
      import '/src/web/app.css';
      import R from '${dep('react')}'; import D from '${dep('react-dom_client')}';
      const page = location.pathname.startsWith('/c/') ? import('/src/web/Portal.tsx').then((m) => R.createElement(m.default, { token: location.pathname.slice(3) })) : import('/src/web/Clients.tsx').then((m) => R.createElement(m.default));
      page.then((el) => D.createRoot(document.getElementById('root')).render(el));` });
  });
  return { writes, state, clients };
}
const sizes = { desktop: { width: 1360, height: 860 }, tablet: { width: 768, height: 1024 }, phone: { width: 390, height: 844 }, small: { width: 320, height: 640 } };
/** No sideways scroll, no accessibility violations, no script errors. */
async function sound(page: Page, problems: string[]) {
  const wide = await page.evaluate(() => { const w = document.documentElement.clientWidth; return document.documentElement.scrollWidth > w ? [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > w + 1).slice(0, 5).map((e) => `${e.tagName}.${e.className}`) : []; });
  expect(wide).toEqual([]);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  expect(problems.filter((p) => !/Failed to load resource/.test(p))).toEqual([]);
}

for (const [size, viewport] of Object.entries(sizes)) {
  test.describe(`on ${size}`, () => {
    test.use({ viewport });
    test('the board: clients by status', async ({ page }) => {
      const problems = watch(page); await play(page);
      await page.goto('/clients');
      await expect(page.getByRole('heading', { level: 1, name: 'Clients' })).toBeVisible();
      const active = page.getByRole('region', { name: /^Active/ });
      await expect(active.getByRole('link', { name: 'Marlow Candle Co' })).toBeVisible();
      await expect(active).toContainText('3 shops. Score: up 17');
      await expect(page.getByRole('region', { name: /^Leads/ }).getByRole('link', { name: 'Pine and Tallow' })).toBeVisible();
      await expect(page.getByRole('region', { name: /^Paused/ }).getByRole('link', { name: 'Brindle Bikes' })).toBeVisible();
      await expect(page.getByRole('region', { name: /^Done/ })).toContainText('No finished work yet.');
      await expect(page.getByText('3 of 200')).toBeVisible();
      await sound(page, problems); await shot(page, `board-${size}`);
    });
    test('a client: shops, portal link, log and reports', async ({ page }) => {
      const problems = watch(page); await play(page);
      await page.goto('/clients#c-c-marlow');
      await expect(page.getByRole('heading', { level: 2, name: 'Marlow Candle Co' })).toBeFocused();
      await expect(page.getByLabel('Status')).toHaveValue('active');
      await expect(page.getByText('Ines Okafor, ines@marlowcandle.example')).toBeVisible();
      const shops = page.getByRole('region', { name: 'Shops' });
      await expect(shops.getByRole('row', { name: /Marlow Candle Co/ })).toContainText('Up 22');
      await expect(shops.getByRole('row', { name: /Marlow Wholesale/ })).toContainText('Down 5');
      await expect(shops.getByRole('row', { name: /marlow-outlet\.example/ })).toContainText('No reading yet');
      await expect(page.getByRole('region', { name: "The client's own page" })).toContainText('Anyone who has the link can open the page, without logging in.');
      await expect(page.getByRole('region', { name: 'Work log' }).getByRole('listitem')).toHaveCount(2);
      await expect(page.getByRole('region', { name: 'Reports' }).getByRole('link', { name: /Report of 11 November 2026/ })).toHaveAttribute('href', '/r/rep-1');
      await sound(page, problems); await shot(page, `detail-${size}`);
    });
    test('the portal: scores and reports, nothing of the app', async ({ page }) => {
      const problems = watch(page); await play(page);
      await page.goto(`/c/${TOKEN}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Shop reports for Marlow Candle Co' })).toBeVisible();
      await expect(page).toHaveTitle('Shop reports for Marlow Candle Co | Fennel and Rook');
      await expect(page.getByText('Prepared by Fennel and Rook.')).toBeVisible();
      const shop = page.getByRole('region', { name: 'Marlow Candle Co' });
      await expect(shop).toContainText('74 out of 100 on 10 November 2026');
      await expect(shop).toContainText('Up 22 since the first check on 3 October 2026, when it was 52.');
      await expect(shop.getByRole('img', { name: /from 52 on 3 October 2026 to 74 on 10 November 2026/ })).toBeVisible();
      await expect(shop.getByRole('table', { name: 'Every check of Marlow Candle Co' }).getByRole('row')).toHaveCount(4);
      await expect(shop.getByRole('link', { name: /Report of 11 November 2026/ })).toHaveAttribute('href', '/r/rep-1');
      await expect(page.getByRole('region', { name: 'Marlow Wholesale' })).toContainText('Down 5 since the first check');
      await expect(page.getByRole('region', { name: 'marlow-outlet.example' })).toContainText('This shop has not been checked yet.');
      // No way into the rest: no site navigation, and every link leads to a report.
      await expect(page.getByRole('navigation')).toHaveCount(0);
      for (const a of await page.getByRole('link').all()) expect(await a.getAttribute('href')).toMatch(/^\/r\//);
      await sound(page, problems); await shot(page, `portal-${size}`);
    });
  });
}

test.describe('the workspace', () => {
  test('says it is loading, then shows an empty start', async ({ page }) => {
    const problems = watch(page); await play(page, { clients: [], slow: 600 });
    await page.goto('/clients');
    await expect(page.getByRole('status').filter({ hasText: 'Loading your clients' })).toBeVisible();
    await expect(page.getByText('No clients yet.')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toHaveCount(0);
    await sound(page, problems); await shot(page, 'board-empty');
  });
  test('a failed load is an alert with a way to try again', async ({ page }) => {
    const p = await play(page, { fail: true });
    await page.goto('/clients');
    await expect(page.getByRole('alert')).toContainText('Something went wrong on our side.');
    p.state.fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('link', { name: 'Marlow Candle Co' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
  for (const denied of [403, 401] as const) test(`without the right (${denied}) it explains and points to the plans`, async ({ page }) => {
    const problems = watch(page); await play(page, { denied });
    await page.goto('/clients');
    await expect(page.getByRole('heading', { name: 'Clients is not part of what you have' })).toBeVisible();
    await expect(page.getByText(denied === 403 ? 'Your pack does not include clients.' : 'Enter your access code first.')).toBeVisible();
    await expect(page.getByRole('main').getByRole('link', { name: 'See the plans' })).toHaveAttribute('href', '/plans');
    await expect(page).toHaveURL(/\/clients$/); // not sent to the owner's login
    await expect(page.getByRole('button', { name: 'New client' })).toHaveCount(0);
    await sound(page, problems); if (denied === 403) await shot(page, 'denied');
  });
  test('adds a client with the keyboard and lands on it', async ({ page }) => {
    const problems = watch(page), p = await play(page);
    await page.goto('/clients');
    await page.getByRole('button', { name: 'New client' }).focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'New client' });
    await expect(dialog).toBeVisible();
    await sound(page, problems); await shot(page, 'new-client-dialog');
    await dialog.getByLabel('Name').fill('Harrow Tea Rooms');
    await dialog.getByLabel('Contact line').fill('Sam Adeyemi');
    await dialog.getByLabel('Status').selectOption('active');
    await dialog.getByLabel('Shops').fill('harrowtea.example\nshop.harrowtea.example');
    await dialog.getByLabel('Shops').press('Tab'); await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: 'Harrow Tea Rooms' })).toBeVisible();
    expect(p.writes).toEqual([{ method: 'POST', path: '/api/clients', body: { name: 'Harrow Tea Rooms', contact: 'Sam Adeyemi', note: '', status: 'active', shops: ['harrowtea.example', 'shop.harrowtea.example'] } }]);
    await expect(page.getByRole('row', { name: /shop\.harrowtea\.example/ })).toBeVisible();
    // Escape closes a dialog without writing.
    await page.getByRole('button', { name: 'Edit details' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(p.writes).toHaveLength(1);
    await page.getByRole('link', { name: 'All clients' }).click();
    await expect(page.getByRole('region', { name: /^Active/ }).getByRole('link', { name: 'Harrow Tea Rooms' })).toBeVisible();
  });
  test('a refused write is an alert in the form, and the form stays', async ({ page }) => {
    await play(page, { failWrites: true });
    await page.goto('/clients');
    await page.getByRole('button', { name: 'New client' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name').fill('Harrow Tea Rooms'); await dialog.getByLabel('Shops').fill('not a shop');
    await dialog.getByRole('button', { name: 'Add client' }).click();
    await expect(dialog.getByRole('alert')).toContainText('is not a shop address');
    await expect(dialog.getByLabel('Name')).toHaveValue('Harrow Tea Rooms');
    await expect(dialog.getByRole('button', { name: 'Add client' })).toBeEnabled();
  });
  test('edits details, changes the status, adds and removes a shop', async ({ page }) => {
    const p = await play(page);
    await page.goto('/clients#c-c-marlow');
    await page.getByRole('button', { name: 'Edit details' }).click();
    const dialog = page.getByRole('dialog', { name: 'Edit Marlow Candle Co' });
    await expect(dialog.getByLabel('Contact line')).toHaveValue('Ines Okafor, ines@marlowcandle.example');
    await dialog.getByLabel('Name').fill('Marlow and Daughters');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Marlow and Daughters' })).toBeVisible();
    await page.getByLabel('Status').selectOption('done');
    await expect.poll(() => p.writes.at(-1)).toEqual({ method: 'PUT', path: '/api/clients/c-marlow', body: { status: 'done' } });
    await page.getByLabel('Shop address').fill('candles.example');
    await page.getByRole('button', { name: 'Add shop' }).click();
    await expect(page.getByRole('row', { name: /candles\.example/ })).toBeVisible();
    await expect(page.getByLabel('Shop address')).toHaveValue('');
    expect(p.writes.at(-1)!.body.shops).toEqual(['marlowcandle.example', 'wholesale.marlowcandle.example', 'marlow-outlet.example', 'candles.example']);
    await page.getByRole('button', { name: 'Remove marlow-outlet.example' }).click();
    await expect(page.getByRole('row', { name: /marlow-outlet\.example/ })).toHaveCount(0);
    await page.getByRole('link', { name: 'All clients' }).click();
    await expect(page.getByRole('region', { name: /^Done/ }).getByRole('link', { name: 'Marlow and Daughters' })).toBeVisible();
  });
  test('shows a write as busy and a refused one as an alert', async ({ page }) => {
    const p = await play(page, { slow: 500 });
    await page.goto('/clients#c-c-marlow');
    await page.getByLabel('Shop address').fill('candles.example');
    await page.getByRole('button', { name: 'Add shop' }).click();
    await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Edit details' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Remove marlowcandle.example' })).toBeDisabled();
    await expect(page.getByRole('row', { name: /candles\.example/ })).toBeVisible();
    p.state.failWrites = true;
    await page.getByLabel('Shop address').fill('not a shop');
    await page.getByRole('button', { name: 'Add shop' }).click();
    await expect(page.getByRole('alert')).toContainText('is not a shop address');
    await expect(page.getByLabel('Shop address')).toHaveValue('not a shop');
  });
  test('the work log takes a dated entry tied to a reading, and lets one go', async ({ page }) => {
    const p = await play(page);
    await page.goto('/clients#c-c-marlow');
    const log = page.getByRole('region', { name: 'Work log' });
    await log.getByLabel('Date').fill('2026-11-12');
    await log.getByLabel('What was done').fill('Moved the returns policy above the fold');
    await log.getByLabel('Reading it belongs to').selectOption({ label: 'Marlow Candle Co, 10 November 2026, score 74' });
    await log.getByRole('button', { name: 'Add entry' }).click();
    await expect(log.getByRole('listitem')).toHaveCount(3);
    expect(p.writes.at(-1)).toEqual({ method: 'POST', path: '/api/clients/c-marlow/log', body: { text: 'Moved the returns policy above the fold', at: new Date('2026-11-12T12:00:00').getTime(), reading: 'r3' } });
    await expect(log.getByLabel('What was done')).toHaveValue('');
    await expect(log.getByRole('listitem').first().getByRole('link', { name: /Open the reading/ })).toHaveAttribute('href', '/i/r3');
    await log.getByRole('button', { name: 'Remove entry: First call with Ines' }).click();
    await expect(log.getByText('First call with Ines')).toHaveCount(0);
    expect(p.writes.at(-1)).toMatchObject({ method: 'DELETE', path: '/api/clients/c-marlow/log/e1' });
  });
  test('the portal link: made once, copied, replaced and turned off, each after a clear word', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const problems = watch(page), p = await play(page);
    await page.goto('/clients#c-c-pine');
    const portal = page.getByRole('region', { name: "The client's own page" });
    await expect(portal).toContainText('There is no link yet.');
    await expect(portal).toContainText('It never shows your note, the contact line, the work log or other clients.');
    await portal.getByRole('button', { name: 'Make a link' }).click();
    const link = `${new URL(page.url()).origin}/c/${NEW_TOKEN}`;
    await expect(portal.getByText(link)).toBeVisible();
    await expect(portal).toContainText('We keep no copy of it');
    await portal.getByRole('button', { name: 'Copy link' }).click();
    await expect(portal.getByRole('button', { name: 'Copied' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
    await expect(portal.getByRole('link', { name: 'Open the page in a new tab' })).toHaveAttribute('href', `/c/${NEW_TOKEN}`);
    await sound(page, problems); await shot(page, 'portal-link-made');
    // After a reload the link cannot be shown again.
    await page.reload();
    await expect(portal).toContainText('A link was made on 20 November 2026 and it works.');
    await expect(portal.getByText(NEW_TOKEN)).toHaveCount(0);
    // Replacing asks first, and Cancel writes nothing.
    const before = p.writes.length;
    await portal.getByRole('button', { name: 'Replace the link' }).click();
    const ask = page.getByRole('dialog', { name: 'Replace the link?' });
    await expect(ask).toContainText('The old link stops working at once.');
    await ask.getByRole('button', { name: 'Cancel' }).click();
    expect(p.writes).toHaveLength(before);
    await portal.getByRole('button', { name: 'Replace the link' }).click();
    await ask.getByRole('button', { name: 'Replace the link' }).click();
    await expect(portal.getByText(link)).toBeVisible();
    await portal.getByRole('button', { name: 'Turn the link off' }).click();
    await page.getByRole('dialog', { name: 'Turn the link off?' }).getByRole('button', { name: 'Turn the link off' }).click();
    await expect(portal).toContainText('There is no link yet.');
    expect(p.writes.slice(before).map((w) => `${w.method} ${w.path}`)).toEqual(['POST /api/clients/c-pine/portal', 'DELETE /api/clients/c-pine/portal']);
  });
  test('deleting asks first', async ({ page }) => {
    const problems = watch(page), p = await play(page);
    await page.goto('/clients#c-c-brindle');
    await page.getByRole('button', { name: 'Delete client' }).click();
    const ask = page.getByRole('dialog', { name: 'Delete Brindle Bikes?' });
    await expect(ask).toContainText('It cannot be undone.');
    await sound(page, problems); await shot(page, 'delete-confirm');
    await ask.getByRole('button', { name: 'Cancel' }).click();
    expect(p.writes).toHaveLength(0);
    await expect(page.getByRole('heading', { level: 2, name: 'Brindle Bikes' })).toBeVisible();
    await page.getByRole('button', { name: 'Delete client' }).click();
    await ask.getByRole('button', { name: 'Delete client' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Your clients' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Brindle Bikes' })).toHaveCount(0);
    expect(p.writes).toEqual([{ method: 'DELETE', path: '/api/clients/c-brindle', body: {} }]);
  });
  test('an address of a client that is gone says so', async ({ page }) => {
    await play(page);
    await page.goto('/clients#c-no-such');
    await expect(page.getByRole('heading', { name: 'That client is not here' })).toBeVisible();
    await page.getByRole('link', { name: 'All clients' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Your clients' })).toBeVisible();
  });
});

test.describe('the portal', () => {
  test('a wrong or revoked link is an alert and nothing else', async ({ page }) => {
    const problems = watch(page); await play(page);
    await page.goto('/c/not-the-token');
    await expect(page.getByRole('alert')).toContainText('This link does not work. Ask whoever sent it for a new one.');
    await expect(page.getByRole('heading', { level: 1, name: 'This page is not available' })).toBeVisible();
    await expect(page.getByRole('link')).toHaveCount(0);
    await sound(page, problems); await shot(page, 'portal-gone');
  });
  for (const [name, accent] of Object.entries({ pale: '#ffe9a8', dark: '#101820', middling: '#e0457b', 'not a colour': 'javascript:1' })) test(`stays readable with a ${name} studio colour and a logo`, async ({ page }) => {
    const problems = watch(page);
    // A 1x1 PNG stands in for the logo.
    await play(page, { portal: { ...PORTAL, agency: { name: 'Fennel and Rook', accent, logo: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' } } });
    await page.goto(`/c/${TOKEN}`);
    await expect(page.getByRole('img', { name: 'Fennel and Rook' })).toBeVisible();
    await sound(page, problems); await shot(page, `portal-colour-${name.replaceAll(' ', '-')}`);
  });
  test('an empty portal says so, and printing hides the button', async ({ page }) => {
    await play(page, { portal: { ...PORTAL, shops: [] } });
    await page.goto(`/c/${TOKEN}`);
    await expect(page.getByText('There are no shops on this page yet.')).toBeVisible();
    const print = page.getByRole('button', { name: 'Print or save as PDF' });
    await expect(print).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(print).toBeHidden();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
  test('reduced motion: nothing on either page animates', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); await play(page);
    for (const path of ['/clients#c-c-marlow', `/c/${TOKEN}`]) {
      await page.goto(path); await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      if (path.startsWith('/clients')) await page.getByRole('button', { name: 'Delete client' }).click();
      const moving = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => { const s = getComputedStyle(e); return parseFloat(s.transitionDuration) > 0 || (s.animationName !== 'none' && parseFloat(s.animationDuration) > 0); }).length);
      expect(moving, path).toBe(0);
    }
  });
});
