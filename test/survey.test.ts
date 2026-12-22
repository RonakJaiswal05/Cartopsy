import { describe, expect, it } from 'vitest';
import { chooseProduct } from '../src/inspect/crawl.ts';
import { choosePages, kindOf, sells, sitemapUrls, MOST_PAGES } from '../src/inspect/survey.ts';

const at = (...paths: string[]) => paths.map((path) => ({ path, text: '' }));
const product = (handle: string, product_type = 'Socks') => ({ id: 1, handle, title: handle, product_type, variants: [{ id: 1, price: '10.00', available: true }], images: [] }) as never;
describe('which pages are worth reading', () => {
  it('knows a page by its address', () => {
    for (const [path, kind] of Object.entries({ '/policies/shipping-policy': 'delivery', '/policies/refund-policy': 'returns', '/pages/about-us': 'about', '/pages/contact': 'contact', '/pages/faq': 'questions', '/products/x': 'product', '/collections/y': 'collection' })) expect(kindOf(path), path).toBe(kind);
    expect(kindOf('/account/login')).toBeNull();
    expect(kindOf('/cart')).toBeNull();
  });
  it('takes the pages that answer questions first and never more than its limit', () => {
    const links = [...Array.from({ length: 80 }, (_, i) => `/products/p${i}`), ...Array.from({ length: 40 }, (_, i) => `/collections/c${i}`), '/policies/shipping-policy', '/pages/about'];
    const { chosen, found } = choosePages(at(...links), [], new Set(['/']));
    expect(chosen.length).toBeLessThanOrEqual(MOST_PAGES);
    expect(chosen.map((c) => c.path)).toEqual(expect.arrayContaining(['/policies/shipping-policy', '/pages/about']));
    expect(found).toBeGreaterThan(100);
  });
  it('does not read a page twice', () => {
    const { chosen } = choosePages(at('/products/a', '/collections/all/products/a', '/products/a/'), [], new Set());
    expect(chosen.filter((c) => c.kind === 'product')).toHaveLength(1);
    expect(choosePages(at('/products/a'), [], new Set(['/products/a'])).chosen).toHaveLength(0);
  });
  it('judges a shop by what it mostly sells', () => {
    const goods = [...['a', 'b', 'c', 'd', 'e', 'f'].map((h) => product(h)), ...['t1', 't2', 't3'].map((h) => product(h, 'Posters'))];
    const paths = ['t1', 't2', 't3', 'a', 'b', 'c', 'd', 'e', 'f'].map((h) => `/products/${h}`);
    const picked = choosePages(at(...paths), goods, new Set()).chosen.map((c) => c.path);
    expect(picked.filter((p) => /\/[a-f]$/.test(p)).length).toBeGreaterThan(picked.filter((p) => /\/t\d$/.test(p)).length);
  });
  it('knows a coffee shop from its name, however many T-shirts it lists', () => {
    const goods = [...Array.from({ length: 9 }, (_, i) => product(`tee-${i}`, 'Apparel')), product('dark-roast', 'Coffee'), product('mug', 'Mugs'), product('mug-2', 'Mugs')], { main } = sells(goods, 'Death Wish Coffee');
    expect(['/products/dark-roast', '/products/instant-coffee', '/products/tee-1', '/products/mug'].map(main)).toEqual([true, true, false, false]);
    expect(sells(goods, 'Some shop').main('/products/tee-1')).toBe(true);
    expect(sells([], 'Coffee').main('/products/coffee')).toBe(false);
    expect(chooseProduct(['/products/tee-1', '/products/dark-roast'], goods, 'Death Wish Coffee')).toBe('/products/dark-roast');
  });
  it('reads a sitemap and stops at its limit', () => {
    const xml = `<urlset>${Array.from({ length: 50 }, (_, i) => `<url><loc>https://a.example/pages/p${i}?a=1&amp;b=2</loc></url>`).join('')}</urlset>`;
    expect(sitemapUrls(xml, 10)).toHaveLength(10);
    expect(sitemapUrls(xml, 1)[0]).toBe('https://a.example/pages/p0?a=1&b=2');
    expect(sitemapUrls('not xml', 10)).toEqual([]);
  });
});
