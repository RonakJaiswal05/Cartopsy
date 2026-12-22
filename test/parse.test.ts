import { describe, expect, it } from 'vitest';
import { chooseProduct } from '../src/inspect/crawl.ts';
import { appOf, parsePage, withRendered } from '../src/inspect/parse.ts';
import type { RawProduct } from '../src/liquid/objects.ts';

const at = 'https://shop.example/products/a';
const doc = (body: string) => parsePage(`<html><body><main>${body}</main></body></html>`, at);
const p = (handle: string, o: Partial<RawProduct> & { stock?: boolean; n?: number } = {}) => ({ handle, title: handle, product_type: '', images: [{}, {}], variants: Array.from({ length: o.n ?? 2 }, () => ({ available: o.stock ?? true })), ...o }) as unknown as RawProduct;

describe('the finished page', () => {
  it('counts what an app added, also inside its own shadow tree', () => {
    const d = withRendered(doc('<h1>Mug</h1>'), doc('<h1>Mug</h1><div class="widget">Dispatched today</div>'), ' 4.4 | 21 Reviews ');
    expect(d.mainText).toContain('Dispatched today');
    expect(d.mainText).toContain('21 Reviews');
  });
  it('does not count a heading or a control hidden on this screen', () => {
    const d = withRendered(doc('<h1>Mug</h1><h1>Mug</h1>'), doc('<h1 data-sw-hidden>Mug</h1><h1>Mug</h1><a href="/x" data-sw-hidden></a><button></button>'));
    expect(d.h1).toHaveLength(1);
    expect(d.unnamed).toHaveLength(1);
  });
  it('keeps how files were delivered from the source, not from the scripts that ran', () => {
    const raw = parsePage('<html><head><script src="/a.js"></script></head><body><img src="/a.jpg"></body></html>', at);
    const live = parsePage('<html><head><script src="/a.js"></script><script src="/injected.js"></script></head><body></body></html>', at);
    expect(withRendered(raw, live).scripts).toHaveLength(1);
    expect(withRendered(raw, live).images).toHaveLength(1);
  });
});

describe('which product is judged', () => {
  it('is never a gift card while there is anything else', () => {
    expect(chooseProduct(['/products/digital-gift-card', '/products/mug'], [p('digital-gift-card'), p('mug', { n: 1 })])).toBe('/products/mug');
    expect(chooseProduct(['/products/gift-card'], [p('mug')])).toBe('/products/mug');
    expect(chooseProduct(['/products/gift-card'], [])).toBe('/products/gift-card');
  });
  it('is in stock and has a choice if possible, else the first one linked', () => {
    expect(chooseProduct(['/products/a', '/products/b', '/products/c'], [p('a', { stock: false }), p('b', { n: 1 }), p('c')])).toBe('/products/c');
    expect(chooseProduct(['/products/a', '/products/b'], [])).toBe('/products/a');
    expect(chooseProduct([], [])).toBeUndefined();
  });
});

it('ignores what the browser would not run or show', () => {
  const d = parsePage('<html><head><script src="/tracker.js" type="text/plain"></script><script src="/real.js"></script></head><body><video><img src="/fallback.jpg"></video><select style="display: none !important"></select></body></html>', at);
  expect(d.scripts.map((s) => s.src)).toEqual(['https://shop.example/real.js']);
  expect(d.images).toEqual([]);
  expect(d.unnamed).toEqual([]);
});
it('names the app behind a script', () => {
  expect(appOf('https://shop.example/a.js')).toBeNull();
});
it('survives broken markup', () => {
  for (const html of ['', '<', '<html><body><main><h1>', '<script type="application/ld+json">{', '<img src="http://[">', '\ud800<p>']) expect(() => parsePage(html, at)).not.toThrow();
});
