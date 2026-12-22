/** The whole inspector against the practice shops, in a real browser: every planted fault is found, and every repair clears it. */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { repairs, type Repair } from '../../src/demo/faults.ts';
import { startDemoStores, type DemoState, type RunningDemo } from '../../src/demo/server.ts';
import { compare } from '../../src/inspect/compare.ts';
import { inspect, type Inspected } from '../../src/inspect/crawl.ts';
import { presetInstance, splitSection } from '../../src/liquid/schema.ts';
import { registerDemoHost } from '../../src/net/guard.ts';
import { sectionSource } from '../../src/demo/server.ts';

const dir = mkdtempSync(join(tmpdir(), 'sw-shots-'));
const state: DemoState = { repairs: [], installed: [] };
let demos: RunningDemo[];
beforeAll(async () => { demos = await startDemoStores(() => state, 0); for (const d of demos) registerDemoHost(d.store.host, d.port); });
afterAll(() => { demos.forEach((d) => { d.server.closeAllConnections(); d.server.close(); }); rmSync(dir, { recursive: true, force: true }); });
const run = (host: string, id: string, browser?: boolean) => inspect(`http://${host}`, { shotDir: dir, id, browser });

const planted: Record<string, string[]> = {
  'saltandflax.test': ['speed.lcp', 'speed.cls', 'speed.blocking', 'speed.apps', 'speed.weight', 'images.oversized', 'images.dimensions', 'images.lazy-main', 'product.delivery', 'product.returns'],
  'kettlewick.test': ['search.product-data', 'search.title', 'search.description', 'search.canonical', 'search.h1', 'access.lang', 'images.alt', 'access.contrast', 'access.names', 'access.zoom'],
  'motleyandstripe.test': ['product.buy-position', 'product.size-help', 'product.sold-out', 'product.delivery', 'product.returns', 'trust.policies', 'trust.contact'],
};
let before: Inspected;
/** One shop per test file, so they run side by side. */
export const testShop = (host: string) => describe(`practice shop ${host}`, () => {
  const ids = planted[host];
  it(`finds what is wrong with ${host}`, async () => {
    before = await run(host, host);
    expect(before.findings.map((f) => f.id)).toEqual(expect.arrayContaining(ids));
    expect(before.requests).toBeLessThanOrEqual(28);
    // The whole shop, with the pages buyers skip, and words that can be pointed at on the screenshot.
    expect(before.read!.map((p) => p.kind)).toEqual(expect.arrayContaining(['home', 'collection', 'product', 'cart', 'about']));
    expect(before.read!.length).toBeGreaterThanOrEqual(9);
    // The one the example audit is about.
    expect(before.reading.pages[2].url).toMatch(/\/(brick-linen-throw|gooseneck-kettle|liquorice-stripe)$/);
    expect(before.reading.pages[2].spots.some((s) => s.t === 'Add to cart')).toBe(true);
    expect(before.reading.pages[2].views.length).toBe(4);
    expect(before.isShopify).toBe(true);
  }, 90_000);
  it('sees the repairs and an installed section, and compares fairly', async () => {
    state.repairs = Object.keys(repairs) as Repair[];
    state.installed = ['sw-delivery-estimate', 'sw-size-help'].map((section) => ({ section, slot: 'product_form' as const, instance: presetInstance(splitSection(sectionSource(section)).schema) }));
      const after = await run(host, `${host}-2`);
      expect(after.findings.map((f) => f.id).filter((id) => ids.includes(id))).toEqual([]);
      const c = compare({ ...before, id: 'a', started: 1 }, { ...after, id: 'b', started: 2 });
      expect(c.fixed.map((f) => f.id)).toEqual(expect.arrayContaining(ids));
      expect(c.worse).toEqual([]);
  }, 180_000);
  it('works without a browser and says what it could not check', async () => {
    const x = await run(host, 'plain', false);
    expect(x.browser).toBe(false);
    expect(x.skipped.length).toBeGreaterThan(8);
    expect(x.passed.length).toBeGreaterThan(10);
  }, 30_000);
});
