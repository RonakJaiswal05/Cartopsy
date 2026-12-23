/**
 * The Watching page, with the server played by the test. It finds everything by role, label and text, never by
 * class, so it keeps working when the page is restyled.
 *
 * Run it against a dev server: E2E_SHOTS=dir keeps screenshots.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';

const DAY = 86_400_000, WEEK = 7 * DAY, NOW = Date.UTC(2026, 11, 21, 9);
const SHOTS = process.env.E2E_SHOTS;
interface Run { id: string; at: number; checks: number; findings: number }
interface Watch { id: string; host: string; name: string; since: number; next: number | null; last: Run | null; history: Run[]; change: { at: number; before: number; after: number; worse: string[]; fixed: string[]; seen: boolean } | null; failing: string | null; checking: boolean; paused: boolean; runAgain: number | null }

const runs = (scores: number[]): Run[] => scores.map((checks, i) => ({ id: `run${i}`, at: NOW - (scores.length - 1 - i) * WEEK, checks, findings: Math.round((100 - checks) / 6) }));
const watch = (o: Partial<Watch> & { id: string; host: string; name: string }, scores: number[] = []): Watch => {
  const history = runs(scores).map((r) => ({ ...r, id: `${o.id}-${r.id}` }));
  return { since: NOW - Math.max(1, scores.length) * WEEK, next: NOW + WEEK, last: history.at(-1) ?? null, history, change: null, failing: null, checking: false, paused: false, runAgain: null, ...o };
};
const kettle = () => watch({ id: 'w1', host: 'kettlewick.example', name: 'Kettlewick', change: { at: NOW, before: 78, after: 64, worse: ['The delivery cost only shows at checkout', 'Product pictures are slow to load on a phone'], fixed: ['There is no returns policy'], seen: false } }, [70, 72, 71, 75, 78, 78, 80, 78, 64]);
const salt = () => watch({ id: 'w2', host: 'saltandflax.example', name: 'Salt & Flax', change: { at: NOW - WEEK, before: 60, after: 66, worse: [], fixed: ['Buttons have no readable name'], seen: true } }, [58, 60, 66, 66]);
const young = () => watch({ id: 'w3', host: 'a-very-long-shop-name-that-keeps-going.example', name: 'a-very-long-shop-name-that-keeps-going.example', checking: true, next: NOW });

interface World { limit: number; watches: Watch[]; calls: string[]; list?: (route: Route) => Promise<void> | void; add?: (url: string) => { status: number; body: unknown }; run?: { status: number; body: unknown } }
async function serve(page: Page, w: Partial<World> = {}): Promise<World> {
  const world: World = { limit: 3, watches: [kettle(), salt()], calls: [], ...w };
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/**', async (route) => {
    const req = route.request(), path = new URL(req.url()).pathname, method = req.method();
    if (path === '/api/session') return json(route, { needed: false, inside: false, public: true, claude: true, plans: true });
    if (path === '/api/wallet') return json(route, { wallet: { credits: 3, granted: 5, features: [], watches: world.limit, until: NOW + 300 * DAY, audits: [] } });
    if (!path.startsWith('/api/watches')) return json(route, { error: 'Not part of this test.' }, 404);
    world.calls.push(`${method} ${path}`);
    const one = world.watches.find((x) => path.split('/')[3] === x.id);
    if (path === '/api/watches' && method === 'GET') return world.list ? world.list(route) : json(route, { limit: world.limit, watches: world.watches });
    if (path === '/api/watches' && method === 'POST') {
      const { url } = req.postDataJSON() as { url: string }, said = world.add?.(url);
      if (said) return json(route, said.body, said.status);
      const made = watch({ id: `w${world.watches.length + 5}`, host: url, name: url, checking: true, next: NOW });
      world.watches.push(made);
      return json(route, made);
    }
    if (!one) return json(route, { error: 'That watch does not exist.' }, 404);
    if (method === 'DELETE') { world.watches = world.watches.filter((x) => x !== one); return json(route, { ok: true }); }
    if (path.endsWith('/seen')) { if (one.change) one.change.seen = true; return json(route, one); }
    if (path.endsWith('/run')) { if (world.run) return json(route, world.run.body, world.run.status); one.checking = true; one.runAgain = NOW + DAY; return json(route, one); }
    return json(route, { error: 'Not part of this test.' }, 404);
  });
  // Until the page has its place in the app, it borrows the address of another page. After that this does nothing.
  await page.route('**/src/web/main.tsx*', async (route) => {
    const res = await route.fetch(), body = await res.text();
    return route.fulfill({ response: res, body: body.includes('Watching.tsx') ? body : body.replace('import("/src/web/Sales.tsx")', 'import("/src/web/Watching.tsx")').replace('path: "/sales"', 'path: "/watching"') });
  });
  return world;
}
const open = async (page: Page, w: Partial<World> = {}) => { const world = await serve(page, w); await page.goto('/watching'); await expect(page.getByRole('heading', { level: 1, name: 'Watching' })).toBeVisible(); return world; };
const card = (page: Page, name: string) => page.getByRole('article', { name });
const errors = (page: Page) => { const seen: string[] = []; page.on('pageerror', (e) => seen.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) seen.push(m.text()); }); return seen; };
async function sound(page: Page) {
  const wide = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    return document.documentElement.scrollWidth > w ? [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > w + 1).slice(0, 5).map((e) => `${e.tagName} ${(e.textContent ?? '').slice(0, 40)}`) : [];
  });
  expect(wide).toEqual([]);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
}
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

const sizes = { desktop: { width: 1360, height: 860 }, tablet: { width: 768, height: 1024 }, phone: { width: 390, height: 844 }, small: { width: 320, height: 640 } };
for (const [size, viewport] of Object.entries(sizes)) {
  test(`list on ${size}: no errors, no sideways scroll, no accessibility violations`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const seen = errors(page);
    await open(page, { watches: [kettle(), salt(), young()] });
    await expect(card(page, 'Kettlewick')).toBeVisible();
    await sound(page);
    await shot(page, `list-${size}`);
    // With the table open and a point of the chart chosen.
    await card(page, 'Kettlewick').getByText('Show the scores as a table').click();
    await page.getByRole('group', { name: /Score chart of Kettlewick/ }).focus();
    await page.keyboard.press('ArrowLeft');
    await sound(page);
    await shot(page, `list-open-${size}`);
    expect(seen).toEqual([]);
  });
  test(`empty and closed on ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await open(page, { watches: [] });
    await expect(page.getByText('You are not watching a shop yet.')).toBeVisible();
    await sound(page);
    await shot(page, `empty-${size}`);
    await page.unrouteAll();
    await open(page, { list: (route) => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'Watching a shop every week comes with a paid pack. Yours does not include it, or it has ended.' }) }) });
    await expect(page.getByRole('heading', { name: 'Watching comes with a paid pack' })).toBeVisible();
    await sound(page);
    await shot(page, `closed-${size}`);
  });
}

test('shows each shop with its score, its line over time and what changed', async ({ page }) => {
  await open(page);
  const k = card(page, 'Kettlewick');
  await expect(k.getByText('64 out of 100')).toBeVisible();
  await expect(k.getByText('New change')).toBeVisible();
  await expect(k.getByText('The score went down from 78 to 64.')).toBeVisible();
  await expect(k.getByRole('heading', { name: 'Got worse' })).toBeVisible();
  await expect(k.getByText('The delivery cost only shows at checkout')).toBeVisible();
  await expect(k.getByRole('heading', { name: 'Fixed' })).toBeVisible();
  await expect(k.getByText('There is no returns policy')).toBeVisible();
  await expect(k.getByRole('img', { name: /Score of Kettlewick over time, from 70 on .* to 64 on .*Lowest 64, highest 80, 9 checks/ })).toBeVisible();
  await expect(k.getByRole('link', { name: 'Open the last report of Kettlewick' })).toHaveAttribute('href', '/i/w1-run8');
  await expect(k.getByText(/Next check on 28 December 2026/)).toBeVisible();
  const s = card(page, 'Salt & Flax');
  await expect(s.getByText('New change')).toHaveCount(0);
  await expect(s.getByText('The score went up from 60 to 66.')).toBeVisible();
  await expect(page.getByText('1 of 2 shops changed since you last looked.')).toBeVisible();
  await expect(page.getByText('You watch 2 of 3 shops.')).toBeVisible();
});

test('the chart can be read with a mouse, with the keyboard and as a table', async ({ page }) => {
  await open(page);
  const k = card(page, 'Kettlewick'), chart = k.getByRole('group', { name: /Score chart of Kettlewick/ });
  await chart.scrollIntoViewIfNeeded();
  const box = (await k.getByRole('img').boundingBox())!;
  await page.mouse.move(box.x + box.width - 50, box.y + box.height / 2);
  await expect(chart.getByText('Score 64 out of 100').first()).toBeVisible();
  await page.mouse.move(5, 5);
  await chart.focus();
  await page.keyboard.press('Home');
  await expect(chart.getByText(/score 70 out of 100, 5 problems\./)).toBeAttached();
  await page.keyboard.press('ArrowRight');
  await expect(chart.getByText(/score 72 out of 100/)).toBeAttached();
  await page.keyboard.press('End');
  await expect(chart.getByText(/score 64 out of 100/).first()).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(chart.getByText(/score 64 out of 100/)).toHaveCount(0);
  const table = k.getByRole('table', { name: /Scores of Kettlewick/ });
  await expect(table).toBeHidden();
  await k.getByText('Show the scores as a table').click();
  await expect(table.getByRole('row')).toHaveCount(10);
  await expect(table.getByRole('row').nth(1)).toContainText('21 December 2026');
  await expect(table.getByRole('row').nth(1).getByRole('cell').first()).toHaveText('64');
});

test('a shop with one check, with none, and one that is being checked', async ({ page }) => {
  await open(page, { watches: [watch({ id: 'a', host: 'one.example', name: 'One' }, [81]), young()] });
  await expect(card(page, 'One').getByText('The line of scores appears after the second check')).toBeVisible();
  await expect(card(page, 'One').getByRole('img')).toHaveCount(0);
  const y = card(page, 'a-very-long-shop-name-that-keeps-going.example');
  await expect(y.getByText('The first check is running.')).toBeVisible();
  await expect(y.getByRole('button', { name: /Check now/ })).toHaveCount(0);
});

test('marking a change as seen takes the marker away', async ({ page }) => {
  const world = await open(page);
  const k = card(page, 'Kettlewick');
  await k.getByRole('button', { name: 'Mark as seen for Kettlewick' }).click();
  await expect(k.getByText('New change')).toHaveCount(0);
  await expect(k.getByRole('button', { name: /Mark as seen/ })).toHaveCount(0);
  await expect(page.getByText('Nothing new since you last looked.')).toBeVisible();
  await expect(k.getByText('The score went down from 78 to 64.')).toBeVisible(); // the news itself stays
  expect(world.calls).toContain('POST /api/watches/w1/seen');
});

test('adding a shop: asks for an address, shows what the server says, then lists it', async ({ page }) => {
  let hold: (() => void) | null = null;
  const world = await open(page, { limit: 4, add: (url) => (url === 'localhost' ? { status: 400, body: { error: 'Only shops on the public web can be watched.' } } : (undefined as never)) });
  const box = page.getByLabel('Shop address'), go = page.getByRole('button', { name: 'Watch this shop' });
  await go.click();
  await expect(page.getByRole('alert')).toHaveText('Type the address of a shop first.');
  await expect(box).toBeFocused();
  await box.fill('localhost'); await box.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Only shops on the public web can be watched.');
  await expect(box).toHaveAttribute('aria-invalid', 'true');
  // Slow answer: the button says so and cannot be pressed twice.
  await page.route('**/api/watches', async (route) => { if (route.request().method() !== 'POST') return route.fallback(); await new Promise<void>((r) => (hold = r)); return route.fallback(); });
  await box.fill('motley.example'); await go.click();
  await expect(page.getByRole('button', { name: 'Adding…' })).toBeDisabled();
  await expect.poll(() => hold).not.toBeNull(); hold!();
  await expect(card(page, 'motley.example')).toBeVisible();
  await expect(card(page, 'motley.example').getByText('The first check is running.')).toBeVisible();
  await expect(box).toHaveValue('');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(world.calls.filter((c) => c === 'POST /api/watches')).toHaveLength(2);
  await expect(page.getByText('You watch 3 of 4 shops.')).toBeVisible();
});

test('removing asks first, and can be called off', async ({ page }) => {
  const world = await open(page);
  await card(page, 'Kettlewick').getByRole('button', { name: 'Remove Kettlewick' }).click();
  const dialog = page.getByRole('dialog', { name: 'Stop watching Kettlewick?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep it' }).click();
  await expect(dialog).toBeHidden();
  await expect(card(page, 'Kettlewick')).toBeVisible();
  expect(world.calls.some((c) => c.startsWith('DELETE'))).toBe(false);
  await card(page, 'Kettlewick').getByRole('button', { name: 'Remove Kettlewick' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('dialog').getByRole('button', { name: 'Stop watching' }).click();
  await expect(card(page, 'Kettlewick')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Watched shops' })).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: 'Kettlewick is no longer watched.' })).toBeAttached();
  expect(world.calls).toContain('DELETE /api/watches/w1');
  await expect(card(page, 'Salt & Flax')).toBeVisible();
});

test('check now starts a check once, and says why when it may not', async ({ page }) => {
  const world = await open(page);
  const k = card(page, 'Kettlewick');
  await k.getByRole('button', { name: 'Check now for Kettlewick' }).click();
  await expect(k.getByText('Being checked now. This takes a minute or two.')).toBeVisible();
  await expect(k.getByRole('button', { name: /Check now/ })).toHaveCount(0);
  expect(world.calls).toContain('POST /api/watches/w1/run');
  world.run = { status: 429, body: { error: 'That is all the checks for today. Try again tomorrow.' } };
  const s = card(page, 'Salt & Flax');
  await s.getByRole('button', { name: 'Check now for Salt & Flax' }).click();
  await expect(s.getByRole('alert')).toHaveText('That is all the checks for today. Try again tomorrow.');
  await expect(s.getByRole('button', { name: 'Check now for Salt & Flax' })).toBeEnabled();
});

test('says when a shop was checked by hand today, stopped, or is over the limit', async ({ page }) => {
  await open(page, { limit: 2, watches: [
    watch({ id: 'a', host: 'hand.example', name: 'By hand', runAgain: NOW + DAY }, [70, 71]),
    watch({ id: 'b', host: 'gone.example', name: 'Gone', next: null, failing: 'This shop could not be read three times in a row, so the weekly check has stopped. Check that the address still works, then use "Check now".' }, [50, 52]),
    watch({ id: 'c', host: 'late.example', name: 'Late', paused: true }, [90, 91]),
  ] });
  await expect(card(page, 'By hand').getByText(/You checked it by hand today/)).toBeVisible();
  await expect(card(page, 'By hand').getByRole('button', { name: /Check now/ })).toHaveCount(0);
  await expect(card(page, 'By hand').getByText('Nothing changed at the last check.')).toBeVisible();
  await expect(card(page, 'Gone').getByText(/could not be read three times in a row/)).toBeVisible();
  await expect(card(page, 'Gone').getByText('The weekly check has stopped.', { exact: true })).toBeVisible();
  await expect(card(page, 'Gone').getByRole('button', { name: 'Check now for Gone' })).toBeVisible();
  await expect(card(page, 'Late').getByText(/Not checked at the moment. Your pack now has room for 2 shops/)).toBeVisible();
  await expect(card(page, 'Late').getByRole('button', { name: /Check now/ })).toHaveCount(0);
  await expect(page.getByText('You watch 3 of 2 shops.')).toBeVisible();
  // No room left: the form makes way for an explanation.
  await expect(page.getByLabel('Shop address')).toHaveCount(0);
  await expect(page.getByText(/That is all your pack has room for/)).toBeVisible();
  await sound(page);
});

test('loading, then a problem with a way to try again', async ({ page }) => {
  // In development the page asks twice, so every question waits and fails until the test says otherwise.
  let broken = true; const waiting: (() => void)[] = [];
  await serve(page, { list: async (route) => {
    if (broken) { await new Promise<void>((r) => waiting.push(r)); return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Something went wrong on our side.' }) }); }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ limit: 3, watches: [kettle()] }) });
  } });
  await page.goto('/watching');
  await expect(page.getByRole('status').filter({ hasText: 'Loading your shops' })).toBeVisible();
  await expect.poll(() => waiting.length).toBeGreaterThan(0);
  broken = false; waiting.forEach((r) => r());
  await expect(page.getByRole('alert')).toContainText('Something went wrong on our side.');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(card(page, 'Kettlewick')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a visitor without the right is told what it is and where to get it', async ({ page }) => {
  for (const status of [401, 403]) {
    await page.unrouteAll();
    await open(page, { list: (route) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: status === 401 ? 'Enter your access code first.' : 'Watching a shop every week comes with a paid pack.' }) }) });
    await expect(page.getByRole('heading', { name: 'Watching comes with a paid pack' })).toBeVisible();
    await expect(page.getByRole('main').getByRole('link', { name: 'See the plans' })).toHaveAttribute('href', '/plans');
    await expect(page.getByLabel('Shop address')).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe('/watching'); // not sent to the owner's login
  }
});

test('a shop that is being checked is asked about again without reloading', async ({ page }) => {
  await page.clock.install({ time: NOW });
  const world = await open(page, { watches: [young()] });
  const y = card(page, 'a-very-long-shop-name-that-keeps-going.example');
  await expect(y.getByText('The first check is running.')).toBeVisible();
  world.watches = [watch({ id: 'w3', host: 'a-very-long-shop-name-that-keeps-going.example', name: 'Long Shop' }, [88])];
  await page.clock.runFor(6000);
  await expect(card(page, 'Long Shop').getByText('88 out of 100')).toBeVisible();
});

test('everything can be done with the keyboard, also with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await page.getByLabel('Shop address').focus();
  const reached: string[] = [];
  for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); reached.push(await page.evaluate(() => { const e = document.activeElement!; return e.getAttribute('aria-label') ?? e.textContent ?? ''; })); }
  expect(reached.join(' | ')).toMatch(/Watch this shop.*Score chart of Kettlewick.*Show the scores as a table.*Mark as seen for Kettlewick.*Open the last report of Kettlewick.*Check now for Kettlewick.*Remove Kettlewick/);
  await card(page, 'Kettlewick').getByRole('button', { name: 'Remove Kettlewick' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(card(page, 'Kettlewick').getByRole('button', { name: 'Remove Kettlewick' })).toBeFocused();
});
