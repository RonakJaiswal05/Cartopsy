/** The screens for free checks and paid credits. The server's answers are made up here, so every state can be reached. */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import type { PlansView, SalesView, WalletView } from '../src/plans/types.ts';
import { latest, watch } from './helpers.ts';

const CODE = 'K7QM-2VXD-9HTR-WB4N-PC6Y', ID = 'shop-one', NOW = Date.UTC(2026, 4, 12, 9, 30);
const plans: PlansView = {
  packs: [{ id: 'starter', name: 'Starter', price: 900, credits: 5, features: ['compare', 'studio'], watches: 1 }, { id: 'agency', name: 'Agency', price: 2950, credits: 20, features: ['compare', 'studio', 'tests', 'reports', 'clients'], watches: 10 }],
  currency: 'USD', payments: 'stripe', claude: true, freeADay: 3, freeFixes: 3, termDays: 365, questions: 10,
};
const wallet: WalletView = { credits: 4, granted: 5, features: ['compare', 'studio'], watches: 1, until: NOW + 365 * 864e5, audits: [{ id: 'old', host: 'linenandoak.com', name: 'Linen and Oak', at: NOW, status: 'done' }, { id: 'bad', host: 'tinpot.shop', name: 'Tinpot', at: NOW, status: 'failed' }] };
const sales: SalesView = {
  today: { spent: 1.2, limit: 3 },
  wallets: [{ id: 'w1', hint: 'PC6Y', note: 'Paid by UPI', credits: 4, granted: 5, pack: 'starter', off: false, created: NOW, audits: 1, cost: 0.58 }, { id: 'w2', hint: 'AB12', note: '', credits: 0, granted: 20, pack: 'agency', off: true, created: NOW, audits: 20, cost: 11.4 }],
  orders: [{ id: 'ord_8f2c91d04b7e', pack: 'starter', price: 900, currency: 'USD', status: 'paid', created: NOW }, { id: 'ord_11aa22bb33cc', pack: 'agency', price: 2950, currency: 'USD', status: 'open', created: NOW }],
};
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

interface World { wallet?: WalletView | null; plans?: Partial<PlansView>; inside?: boolean; claude?: boolean; order?: () => [unknown, number?] }
/** Puts a visitor in front of the paid site. Anything a test wants to answer itself is routed afterwards, and wins. */
async function world(page: Page, o: World = {}) {
  const now = { wallet: o.wallet ?? null };
  await page.route('**/api/session', (r) => json(r, { needed: true, inside: !!o.inside, public: true, claude: o.claude ?? true, plans: true }));
  await page.route('**/api/plans', (r) => json(r, { ...plans, ...o.plans }));
  await page.route('**/api/wallet', async (r) => {
    const method = r.request().method();
    if (method === 'DELETE') { now.wallet = null; return json(r, { ok: true }); }
    if (method === 'POST') { if (r.request().postDataJSON().code !== CODE) return json(r, { error: 'We do not know this code. Check it for typing mistakes.' }, 401); now.wallet = wallet; }
    return json(r, { wallet: now.wallet });
  });
  await page.route('**/api/wallet/show', (r) => json(r, { code: CODE }));
  await page.route('**/api/orders/*', (r) => { const [body, status] = o.order?.() ?? [{ error: 'Not found' }, 404]; return json(r, body, status); });
  await page.route('**/api/sales', (r) => json(r, sales));
  return now;
}
type Audit = { status: string; error?: string | null; mine?: boolean; questionsLeft?: number | null; reports?: boolean; open?: boolean };
/** A real reading of a practice shop, shown as if it were somebody's own shop. */
async function report(page: Page, state: () => { audit: Audit; locked: boolean; id?: string }) {
  const real = await (await page.request.get(`/api/inspections/${await latest(page, 'kettlewick.test')}`)).json();
  await page.route(/\/api\/inspections\/(shop-one|shop-two)$/, (r) => {
    const { audit, locked } = state(), findings = real.result.findings.map((f: object, i: number) => (locked && i >= 3 ? { ...f, locked: true, summary: '', why: '', fix: '', code: undefined, section: undefined, impactReason: '', evidence: [] } : f));
    const id = new URL(r.request().url()).pathname.split('/').pop();
    return json(r, { ...real, id, host: 'myshop.com', result: { ...real.result, host: 'myshop.com', findings, locked: locked ? findings.length - 3 : 0 }, audit: { ...real.audit, error: null, mine: false, questionsLeft: 0, reports: false, open: true, cost: null, ...audit, result: audit.status === 'done' ? { ...real.audit.result, saved: false } : null } });
  });
  return { title: (n: number) => real.result.findings[n].title as string, fix: (n: number) => real.result.findings[n].fix as string, count: real.result.findings.length as number, name: real.result.profile.name as string };
}
/** Buttons that spend money or credits are pressed twice, as fast as a person never could. */
const twice = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });

test.describe('plans', () => {
  test('prices come from the server, and buying asks for one order only', async ({ page }) => {
    await world(page);
    const packs: string[] = [];
    await page.route('**/api/orders', async (r) => { packs.push(r.request().postDataJSON().pack); await new Promise((f) => setTimeout(f, 200)); return json(r, { url: 'https://pay.example/checkout' }); });
    await page.route('https://pay.example/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>Pay</title><h1>Pay here</h1>' }));
    await page.goto('/plans');
    await expect(page.getByText('$9', { exact: true })).toBeVisible();
    await expect(page.getByText('$29.50', { exact: true })).toBeVisible();
    await expect(page.getByText('One payment. $1.80 a shop')).toBeVisible();
    const row = page.getByRole('table', { name: 'Everything side by side' }).getByRole('row', { name: /A\/B tests/ });
    await expect(row.getByRole('cell')).toHaveText(['No', 'No', 'Yes']);
    await twice(page, 'Buy Agency');
    await expect(page.getByRole('button', { name: 'Buy Starter' })).toBeDisabled();
    await expect(page.getByRole('heading', { name: 'Pay here' })).toBeVisible();
    expect(packs).toEqual(['agency']);
  });
  test('an order that cannot be made says why, and can be tried again', async ({ page }) => {
    await world(page);
    await page.route('**/api/orders', (r) => json(r, { error: 'The payment company is not answering. Nothing was charged.' }, 503));
    await page.goto('/plans');
    await page.getByRole('button', { name: 'Buy Starter' }).click();
    await expect(page.getByRole('alert')).toHaveText('The payment company is not answering. Nothing was charged.');
    await expect(page.getByRole('button', { name: 'Buy Starter' })).toBeEnabled();
  });
  test('there is no buy button while nobody can pay, or while Claude is not connected', async ({ page }) => {
    await world(page, { plans: { payments: null } });
    await page.goto('/plans');
    await expect(page.getByText('Buying is not open yet.')).toBeVisible();
    await expect(page.getByRole('button', { name: /^Buy/ })).toHaveCount(0);
    await world(page, { plans: { claude: false } });
    await page.reload();
    await expect(page.getByText(/credits are not for sale/)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Buy/ })).toHaveCount(0);
  });
  test('plans that do not load can be asked for again', async ({ page }) => {
    await world(page);
    let broken = true;
    await page.route('**/api/plans', (r) => (broken ? json(r, { error: 'The plans could not be read.' }, 500) : r.fallback()));
    await page.goto('/plans');
    await expect(page.getByRole('alert')).toContainText('The plans could not be read.');
    broken = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('button', { name: 'Buy Starter' })).toBeVisible();
  });
  test('a wrong code is explained without leaving the page, and a right one shows credits, audits and tools', async ({ page }) => {
    await world(page);
    await page.goto('/plans');
    await page.getByRole('button', { name: 'Use this code' }).click();
    await expect(page.getByRole('alert')).toHaveText('Type your access code first.');
    await page.getByRole('textbox', { name: 'Access code' }).fill('nope');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toContainText('We do not know this code.');
    await expect(page).toHaveURL(/\/plans$/);
    await page.getByRole('textbox', { name: 'Access code' }).fill(` ${CODE.toLowerCase()} `);
    await page.keyboard.press('Enter');
    await expect(page.getByText('4 of 5 left')).toBeVisible();
    await expect(page.getByRole('link', { name: '4 credits left' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Studio' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Watching' })).toBeVisible();
    for (const name of ['A/B tests', 'Clients']) await expect(page.getByRole('link', { name })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Linen and Oak' })).toHaveAttribute('href', '/i/old');
    await expect(page.getByText('Claude did not finish')).toBeVisible();
  });
  test('a code from a checkout that was not finished is not shown as used up', async ({ page }) => {
    await world(page, { wallet: { ...wallet, credits: 0, granted: 0, features: [], watches: 0, until: null, audits: [] } });
    await page.goto('/plans');
    await expect(page.getByText(/They appear here when a payment has gone through/)).toBeVisible();
    await expect(page.getByRole('link', { name: /credits? left/ })).toHaveCount(0);
  });
  test('the code can be shown and copied, and is offered once more before the browser forgets it', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await world(page, { wallet });
    await page.goto('/plans');
    await page.getByRole('button', { name: 'Show my code' }).click();
    await page.getByRole('button', { name: 'Copy the code' }).click();
    await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(CODE);
    await page.getByRole('button', { name: 'Hide my code' }).click();
    await page.getByRole('button', { name: 'Forget on this browser' }).click();
    const dialog = page.getByRole('dialog', { name: 'Save your code first' });
    await expect(dialog.getByText(CODE)).toBeVisible();
    await dialog.getByRole('button', { name: 'I have saved it, forget it here' }).click();
    await expect(page.getByRole('heading', { name: 'Have an access code?' })).toBeVisible();
    await expect(page.getByRole('link', { name: /credits left/ })).toHaveCount(0);
  });
});

test.describe('after paying', () => {
  test('waits, then shows the code', async ({ page }) => {
    let paid = false;
    await world(page, { wallet, order: () => [{ status: paid ? 'paid' : 'open', pack: 'starter', credits: 5 }] });
    await page.goto('/plans/done?order=ord1');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Waiting for your payment');
    paid = true;
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Paid. Now save your code.', { timeout: 8000 });
    await expect(page.getByText(CODE)).toBeVisible();
    await expect(page.getByText(/only key/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy the code' })).toBeVisible();
  });
  test('after two minutes it says the payment is slow and hands over the code', async ({ page }) => {
    await page.clock.install();
    await world(page, { wallet: { ...wallet, credits: 0 }, order: () => [{ status: 'open', pack: 'starter', credits: 5 }] });
    await page.goto('/plans/done?order=ord1');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Waiting for your payment');
    await page.clock.fastForward(125_000);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your payment is taking longer');
    await expect(page.getByText(CODE)).toBeVisible();
    await page.getByRole('button', { name: 'Look again' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Waiting for your payment');
  });
  test('refunded, unknown and missing orders', async ({ page }) => {
    await world(page, { order: () => [{ status: 'refunded', pack: 'starter', credits: 5 }] });
    await page.goto('/plans/done?order=ord1');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('This order was refunded');
    await page.goto('/plans/done');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We do not know this order');
    await world(page);
    await page.goto('/plans/done?order=nothing');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('We do not know this order');
  });
});

test.describe('a report', () => {
  test('without a credit: the score, three fixes, the rest locked by name, and one way on', async ({ page }) => {
    await world(page);
    const shop = await report(page, () => ({ audit: { status: 'locked' }, locked: true }));
    await page.goto(`/i/${ID}`);
    await expect(page.getByText(/This score comes from the built-in checks/)).toBeVisible();
    await expect(page.getByText('What to do')).toBeVisible();
    const held = page.getByRole('region', { name: `${shop.count - 3} more, locked` });
    await expect(held.getByRole('listitem')).toHaveCount(shop.count - 3);
    await expect(held.getByText(shop.title(3))).toBeVisible();
    await expect(held.getByRole('button')).toHaveCount(0);
    await expect(held.getByRole('link')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Make a client report' })).toHaveCount(0);
    // The parts that take a credit are in the row with a padlock, and show an example that says it is one.
    await page.getByRole('tab', { name: 'Doubts (takes a credit)' }).click();
    await expect(page.getByText('Example', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Open this shop' })).toBeVisible();
    await page.getByRole('link', { name: 'See the plans' }).click();
    await expect(page).toHaveURL(/\/plans$/);
  });
  test('a credit is spent once, after one question that names the shop, and leads to the audit', async ({ page }) => {
    const now = await world(page, { wallet });
    let opened = false, spent = 0;
    const shop = await report(page, () => ({ audit: opened ? { status: 'running', mine: true } : { status: 'locked' }, locked: !opened }));
    await page.route('**/unlock', async (r) => { spent++; await new Promise((f) => setTimeout(f, 200)); opened = true; now.wallet = { ...wallet, credits: 3 }; return json(r, { id: 'shop-two' }); });
    await page.goto(`/i/${ID}`);
    await page.getByRole('button', { name: 'Use 1 credit (4 left)' }).click();
    const dialog = page.getByRole('dialog', { name: 'Use 1 credit for this shop?' });
    await expect(dialog.getByText('myshop.com')).toBeVisible();
    await dialog.getByRole('button', { name: 'Not now' }).click();
    expect(spent).toBe(0);
    await page.getByRole('button', { name: 'Use 1 credit (4 left)' }).click();
    await twice(page, 'Yes, use 1 credit');
    await expect(page).toHaveURL(/\/i\/shop-two$/);
    expect(spent).toBe(1);
    await expect(page.getByText(/Claude is reading/)).toBeVisible();
    await expect(page.getByRole('link', { name: '3 credits left' })).toBeVisible();
    await expect(page.getByText(/more, locked/)).toHaveCount(0);
    await page.locator('summary', { hasText: shop.title(3) }).click();
    await expect(page.getByRole('heading', { name: 'What to do' })).toBeVisible();
  });
  test('a refused unlock is explained and spends nothing', async ({ page }) => {
    const now = await world(page, { wallet });
    await report(page, () => ({ audit: { status: 'locked' }, locked: true }));
    await page.route('**/unlock', (r) => { now.wallet = { ...wallet, credits: 0 }; return json(r, { error: 'This code has no credits left.' }, 402); });
    await page.goto(`/i/${ID}`);
    await page.getByRole('button', { name: /^Use 1 credit/ }).click();
    await page.getByRole('button', { name: 'Yes, use 1 credit' }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('This code has no credits left.');
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(page.getByRole('link', { name: 'Get more credits' })).toBeVisible();
  });
  test('a failed audit gives the credit back, keeps the fixes open and offers another try', async ({ page }) => {
    await world(page, { wallet });
    await report(page, () => ({ audit: { status: 'failed', error: 'Claude is busy.', mine: true }, locked: false }));
    await page.goto(`/i/${ID}`);
    await expect(page.getByRole('alert')).toContainText('Your credit is back. The fixes below stay open.');
    await expect(page.getByText(/more, locked/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Use 1 credit (4 left)' })).toBeVisible();
  });
  test('a failed audit that is locked again says the credit is back, and promises no open fixes', async ({ page }) => {
    await world(page, { wallet });
    const shop = await report(page, () => ({ audit: { status: 'failed', error: 'Claude is busy.', mine: true }, locked: true }));
    await page.goto(`/i/${ID}`);
    await expect(page.getByRole('alert')).toHaveText(/Claude is busy. Your credit is back.$/);
    await expect(page.getByRole('region', { name: `${shop.count - 3} more, locked` })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Use 1 credit (4 left)' })).toBeVisible();
  });
  test('an audit that fails while somebody waits is explained, also when the shop is locked again', async ({ page }) => {
    await world(page, { wallet });
    let running = true;
    await report(page, () => (running ? { audit: { status: 'running', mine: true }, locked: false } : { audit: { status: 'locked' }, locked: true }));
    await page.goto(`/i/${ID}`);
    await expect(page.getByText(/Claude is reading/)).toBeVisible();
    running = false;
    await expect(page.getByRole('alert')).toHaveText(/Claude could not finish this audit. +Your credit is back.$/);
    await expect(page.getByRole('button', { name: /^Use 1 credit/ })).toBeVisible();
  });
  test('questions are counted, and a refused one shows the reason', async ({ page }) => {
    await world(page, { wallet });
    let left = 2;
    await report(page, () => ({ audit: { status: 'done', mine: true, questionsLeft: left, reports: true }, locked: false }));
    await page.route('**/ask', (r) => (left > 1 ? (left--, r.fulfill({ contentType: 'text/plain', body: 'Show the delivery price.' })) : (left = 0, json(r, { error: 'This audit has used all the reading it may do.' }, 429))));
    await page.goto(`/i/${ID}#ask`);
    await expect(page.getByRole('button', { name: 'Make a client report' })).toBeVisible();
    await expect(page.getByText('2 questions left for this shop')).toBeVisible();
    await page.getByLabel('Your question').fill('What first?');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(page.getByText('Show the delivery price.')).toBeVisible();
    await expect(page.getByText('1 question left for this shop')).toBeVisible();
    await page.getByLabel('Your question').fill('And then?');
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('This audit has used all the reading it may do.');
    await expect(page.getByText(/You have used all the questions/)).toBeVisible();
    await expect(page.getByLabel('Your question')).toHaveCount(0);
  });
  test('the owner without a key reads the same words as before', async ({ page }) => {
    await world(page, { inside: true, claude: false });
    await report(page, () => ({ audit: { status: 'off', open: false, questionsLeft: null }, locked: false }));
    await page.goto(`/i/${ID}`);
    await expect(page.getByText(/These are the measurements only. Claude is not connected on this server/)).toBeVisible();
    await expect(page.getByText(/Set ANTHROPIC_API_KEY/)).toBeVisible();
    await expect(page.getByText(/credit/)).toHaveCount(0);
  });
});

test.describe('tools that come with a pack', () => {
  test('a visitor learns what they are, and compares two practice shops for free', async ({ page }) => {
    await world(page);
    await page.goto('/studio');
    await expect(page.getByText(/This comes with Starter and Agency/)).toBeVisible();
    await page.goto('/tests');
    await expect(page.getByText(/This comes with Agency/)).toBeVisible();
    await page.getByRole('link', { name: 'Compare', exact: true }).click();
    await expect(page.getByLabel('Your shop')).toHaveCount(0);
    await page.getByRole('link', { name: / next to / }).first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/ next to /);
    await expect(page.getByRole('heading', { name: 'What Claude thought of each' })).toBeVisible();
  });
  test('own shops need the pack, before and after too', async ({ page }) => {
    await world(page);
    await report(page, () => ({ audit: { status: 'locked' }, locked: true }));
    await page.route('**/api/compare/**', (r) => json(r, { error: 'This needs a pack.' }, 401));
    for (const path of ['/versus/shop-one/shop-two', '/compare/shop-one/shop-two']) {
      await page.goto(path);
      await expect(page.getByText(/This comes with Starter and Agency/)).toBeVisible();
      await expect(page).toHaveURL(new RegExp(path));
    }
  });
  test('with the pack, two shops without an audit are compared by the built-in checks', async ({ page }) => {
    await world(page, { wallet });
    await report(page, () => ({ audit: { status: 'locked' }, locked: true }));
    await page.goto('/versus');
    await expect(page.getByLabel('Your shop')).toBeVisible();
    await page.goto('/versus/shop-one/shop-two');
    await expect(page.getByText(/These scores come from the built-in checks. Claude has not audited either shop/)).toBeVisible();
  });
});

test.describe('sales', () => {
  test('is for the owner only', async ({ page }) => {
    await world(page);
    await page.goto('/plans');
    await expect(page.getByRole('link', { name: 'Plans' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sales' })).toHaveCount(0);
  });
  test('makes one code, shows it once, and changes the ones there are', async ({ page }) => {
    await world(page, { inside: true });
    const sent: unknown[] = [];
    await page.route('**/api/sales/codes', async (r) => { sent.push(r.request().postDataJSON()); await new Promise((f) => setTimeout(f, 150)); return json(r, { code: CODE }); });
    await page.route('**/api/sales/w*', (r) => { sent.push(r.request().postDataJSON()); return json(r, { ok: true }); });
    await page.goto('/sales');
    await expect(page.getByText('$1.20 spent on Claude today, of $3.00')).toBeVisible();
    await expect(page.getByRole('table', { name: 'Orders' }).getByRole('row', { name: /Agency/ })).toContainText('$29.50');
    await page.getByRole('radio', { name: 'Agency' }).check();
    await expect(page.getByLabel('Credits')).toHaveValue('20');
    await page.getByLabel('Credits').fill('0');
    await page.getByRole('button', { name: 'Make the code' }).click();
    await expect(page.getByRole('alert')).toHaveText('Give between 1 and 200 credits.');
    await page.getByLabel('Credits').fill('7');
    await page.getByLabel(/^Note/).fill('Bank transfer');
    await twice(page, 'Make the code');
    await expect(page.getByText(CODE)).toBeVisible();
    await page.getByRole('button', { name: 'I have copied it' }).click();
    await expect(page.getByText(CODE)).toHaveCount(0);
    await page.getByRole('button', { name: 'Switch off code PC6Y' }).click();
    await page.getByRole('button', { name: 'Add credits to code AB12' }).click();
    await page.getByLabel('Credits to add').fill('3');
    await page.getByRole('button', { name: 'Add them' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(sent).toEqual([{ credits: 7, pack: 'agency', note: 'Bank transfer' }, { off: true }, { add: 3 }]);
  });
  test('nothing sold yet, and an error', async ({ page }) => {
    await world(page, { inside: true });
    await page.route('**/api/sales', (r) => json(r, { ...sales, wallets: [], orders: [], today: { spent: 3, limit: 3 } }));
    await page.goto('/sales');
    await expect(page.getByText(/No codes yet/)).toBeVisible();
    await expect(page.getByText('No orders yet.')).toBeVisible();
    await expect(page.getByText(/The limit is reached/)).toBeVisible();
    await page.route('**/api/sales', (r) => json(r, { error: 'The sales could not be read.' }, 500));
    await page.reload();
    await expect(page.getByRole('alert')).toContainText('The sales could not be read.');
  });
});

test('the home page tells a visitor what is free and what takes a credit', async ({ page }) => {
  await world(page);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Check it free' })).toBeVisible();
  await expect(page.getByText(/3 shops a day are free/)).toBeVisible();
  await expect(page.getByText(/That takes a credit/)).toBeVisible();
});

const locked = () => ({ audit: { status: 'locked' }, locked: true });
const looks: Record<string, { path: string; o: World; shop?: Parameters<typeof report>[1]; before?: (page: Page) => Promise<void> }> = {
  home: { path: '/', o: {} }, plans: { path: '/plans', o: {} }, 'plans not open': { path: '/plans', o: { plans: { payments: null } } },
  'plans with a code': { path: '/plans', o: { wallet }, before: async (p) => { await p.getByRole('button', { name: 'Show my code' }).click(); await p.getByRole('button', { name: 'Copy the code' }).waitFor(); } },
  paid: { path: '/plans/done?order=a', o: { wallet, order: () => [{ status: 'paid', pack: 'starter', credits: 5 }] } }, 'waiting for payment': { path: '/plans/done?order=a', o: { order: () => [{ status: 'open', pack: 'starter', credits: 5 }] } },
  'locked report': { path: `/i/${ID}`, o: {}, shop: locked }, 'locked report with credits': { path: `/i/${ID}`, o: { wallet }, shop: locked, before: async (p) => { await p.getByRole('button', { name: /^Use 1 credit/ }).click(); } },
  'locked words': { path: `/i/${ID}#words`, o: {}, shop: locked }, 'locked doubts': { path: `/i/${ID}#doubts`, o: {}, shop: locked }, 'locked tests': { path: `/i/${ID}#tests`, o: {}, shop: locked }, 'locked ask': { path: `/i/${ID}#ask`, o: {}, shop: locked },
  'audit being written': { path: `/i/${ID}`, o: { wallet }, shop: () => ({ audit: { status: 'running', mine: true }, locked: false }) },
  'failed report': { path: `/i/${ID}`, o: { wallet }, shop: () => ({ audit: { status: 'failed', error: 'Claude is busy.', mine: true }, locked: false }) },
  questions: { path: `/i/${ID}#ask`, o: { wallet }, shop: () => ({ audit: { status: 'done', mine: true, questionsLeft: 0 }, locked: false }) },
  'compare gate': { path: '/versus', o: {} }, 'compare by checks': { path: '/versus/shop-one/shop-two', o: { wallet }, shop: locked }, sales: { path: '/sales', o: { inside: true } },
};
for (const [name, l] of Object.entries(looks)) for (const [size, viewport] of Object.entries({ desktop: { width: 1360, height: 860 }, tablet: { width: 768, height: 1024 }, phone: { width: 390, height: 844 }, small: { width: 320, height: 640 } })) {
  test(`${name} on ${size}: no errors, no sideways scroll, no accessibility violations`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const problems = watch(page);
    await world(page, l.o);
    if (l.shop) await report(page, l.shop);
    await page.goto(l.path);
    await expect(page.getByRole('heading', { level: 1 })).toBeAttached();
    if (name !== 'waiting for payment') await page.waitForLoadState('networkidle');
    await l.before?.(page);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name.replaceAll(' ', '-')}-${viewport.width}.png`, fullPage: !name.includes('with credits') });
    const wide = await page.evaluate(() => {
      const w = document.documentElement.clientWidth;
      return document.documentElement.scrollWidth > w ? [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > w + 1).slice(0, 5).map((e) => `${e.tagName}.${e.className}`) : [];
    });
    expect(wide).toEqual([]);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    expect(problems).toEqual([]);
  });
}
