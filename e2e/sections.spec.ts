/** Exported code on a page of its own, outside the studio: what a real theme would serve. */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { demoStores } from '../src/demo/catalogue.ts';
import { sectionNames, sectionSource } from '../src/demo/server.ts';
import { splitSection } from '../src/liquid/schema.ts';
import { buildExperiment } from '../src/studio/experiment.ts';
import type * as Preview from '../src/studio/preview.ts';
import { watch } from './helpers.ts';

// The studio imports its templates through Vite, so clean.js builds this module for Node first.
const { dress, openShop } = (await import('../test-results/built/preview.js' as string)) as typeof Preview;
const s = demoStores[2];
const shop: Preview.StudioShop = { host: s.host, name: s.shop.name, currency: s.shop.currency, moneyFormat: s.shop.moneyFormat, products: s.products, tokens: s.tokens };
const open = openShop(shop);
async function serve(page: Page, name: string, source: string, instance = dress(splitSection(source).schema, shop)) {
  const f = open.render({ name, source, instance, cart: 1 });
  await page.route('http://shop.example/**', (r) => {
    const url = new URL(r.request().url());
    if (url.pathname === '/') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><html lang="en"><head><title>Shop</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>${f.css}</style></head><body>${f.html}<script>${f.js}</script></body></html>` });
    if (url.pathname.startsWith('/cart')) return r.fulfill({ json: { items: [], item_count: 1, total_price: 1400 } });
    return r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="10"/>' });
  });
  await page.route(`${s.shop.url}/**`, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="10"/>' }));
}

for (const name of sectionNames()) test(`${name}: accessible, fits a small phone, no errors`, async ({ page }) => {
  const problems = watch(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await serve(page, name, sectionSource(name));
  await page.goto('http://shop.example/');
  await expect(page.locator('#shopify-section-studio')).toBeAttached();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const axe = await new AxeBuilder({ page }).include('#shopify-section-studio').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0].target.join(' ')} ${v.nodes[0].failureSummary}`)).toEqual([]);
  expect(problems).toEqual([]);
});

test('A/B: one variant per visitor, no flicker, sticky, counted once', async ({ page, browser, baseURL }) => {
  const made = await (await page.request.post('/api/experiments', { headers: { origin: baseURL! }, data: { name: 'Sticky', section: 'sw-faq', baseRate: 0.05, lift: 0.1, goal: 'cart' } })).json();
  const source = sectionSource('sw-faq'), { schema } = splitSection(source);
  const a = dress(schema, shop), b = structuredClone(a);
  a.settings.heading = 'Version A'; b.settings.heading = 'Version B';
  const ab = buildExperiment(source, 'sw-faq', a, b, { key: made.key, collector: 'https://collector.example/collect', control: 'variant' });
  const seen: string[] = [];
  for (let visitor = 0; visitor < 12; visitor++) {
    const context = await browser.newContext(), p = await context.newPage();
    // Every heading that is ever painted is written down, so a flash of the other variant would show.
    await p.addInitScript(() => { const w = window as unknown as { heads: string[] }; w.heads = []; const look = () => { for (const h of document.querySelectorAll('h2')) if (/^Version/.test(h.textContent!.trim()) && !w.heads.includes(h.textContent!.trim())) w.heads.push(h.textContent!.trim()); requestAnimationFrame(look); }; look(); });
    await serve(p, ab.name, ab.source);
    // Browsers stop public pages from calling localhost, so the collector sits at an outside address that forwards to our server.
    await p.route('https://collector.example/**', async (r) => { const res = await page.request.post('/collect', { headers: { 'content-type': 'text/plain', origin: 'http://shop.example' }, data: r.request().postDataBuffer()! }); await r.fulfill({ status: res.status() }); });
    for (let visit = 0; visit < 2; visit++) {
      await p.goto('http://shop.example/');
      await p.waitForTimeout(60);
      const heads = await p.evaluate(() => (window as unknown as { heads: string[] }).heads);
      expect(heads).toHaveLength(1);
      if (visit) expect(heads[0]).toBe(seen.at(-1)); else seen.push(heads[0]);
    }
    if (visitor === 0) await p.evaluate(() => fetch('/cart/add.js', { method: 'POST' }));
    await p.waitForTimeout(100);
    await context.close();
  }
  expect(new Set(seen).size).toBe(2);
  await expect.poll(async () => { const { results: r } = await (await page.request.get(`/api/experiments/${made.key}`)).json(); return [r.a.n + r.b.n, r.a.x + r.b.x, r.a.n]; }).toEqual([12, 1, seen.filter((x) => x === 'Version A').length]);

  // The forced preview shows B and records nothing.
  const p = await (await browser.newContext()).newPage();
  await serve(p, ab.name, ab.source);
  await p.goto('http://shop.example/?sw_variant=b');
  await expect(p.getByRole('heading', { name: 'Version B' })).toBeVisible();
});

test('a hostile preview cannot reach the studio around it', async ({ page }) => {
  await page.goto('/studio/sw-faq?shop=kettlewick.test');
  await page.getByRole('button', { name: 'Code' }).click();
  const code = page.locator('#code');
  await code.fill((await code.inputValue()).replace('{% schema %}', "{% javascript %}\ntry { parent.document.title = 'owned'; } catch (e) { document.body.dataset.blocked = 'dom'; }\nfetch('/api/stores').catch(() => { document.body.dataset.net = 'blocked'; });\n{% endjavascript %}\n\n{% schema %}"));
  await page.getByRole('button', { name: 'Preview' }).click();
  const body = page.frameLocator('iframe').locator('body');
  await expect(body).toHaveAttribute('data-blocked', 'dom');
  await expect(page).not.toHaveTitle('owned');
});
