/** A faultless shop. Each test changes one thing, so a rule can only fire because of that thing. */
import { parsePage } from '../../src/inspect/parse.ts';
import type { Facts, PageFacts, PageKind, Resource, View } from '../../src/inspect/types.ts';

const HOST = 'https://shop.example';
export const head = (title: string, path: string) => `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><meta name="description" content="About ${title}"><link rel="canonical" href="${HOST}${path}"><script src="/app.js" defer></script>`;
const footer = '<footer><a href="/policies/shipping-policy">Delivery</a><a href="/policies/refund-policy">Returns</a><a href="/policies/privacy-policy">Privacy</a><a href="/pages/contact">Contact</a></footer>';
const img = (n: number, attrs = 'alt="A blue mug" width="800" height="800"') => `<img src="/cdn/shop/files/mug-${n}.jpg" ${attrs}>`;
export const jsonld = (o: object) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
export const productData = { '@context': 'https://schema.org', '@type': 'Product', name: 'Mug', image: ['https://shop.example/mug.jpg'], offers: { '@type': 'Offer', price: '18.00', priceCurrency: 'GBP', availability: 'https://schema.org/InStock' } };
export const html: Record<PageKind, string> = {
  home: `<!doctype html><html lang="en"><head>${head('Mugs and more', '/')}</head><body><main><h1>Mugs</h1><h2>New</h2>${img(1)}${img(2)}</main>${footer}</body></html>`,
  collection: `<!doctype html><html lang="en"><head>${head('All mugs', '/collections/all')}</head><body><main><h1>All mugs</h1>${img(1)}${img(2)}</main>${footer}</body></html>`,
  product: `<!doctype html><html lang="en"><head>${head('Blue mug', '/products/mug')}${jsonld(productData)}</head><body><main>${img(1)}${img(2)}${img(3)}<h1>Blue mug</h1><p class="price">£18.00</p><p>Rated 4.7 out of 5 from 31 reviews</p><form action="/cart/add" method="post"><fieldset><legend>Size</legend><label><input type="radio" name="s" value="S">S</label><label><input type="radio" name="s" value="M" disabled>M (sold out)</label></fieldset><button name="add">Add to cart</button></form><p>Delivery in 3 days. Free returns. See the size guide.</p><h2>Questions</h2></main>${footer}</body></html>`,
  cart: `<!doctype html><html lang="en"><head>${head('Your cart', '/cart')}</head><body><main><h1>Your cart</h1><p>Your cart is empty. Free delivery over £50.</p><a href="/collections/all">Continue shopping</a></main>${footer}</body></html>`,
};
const path: Record<PageKind, string> = { home: '/', collection: '/collections/all', product: '/products/mug', cart: '/cart' };
export const spot = (y = 100, extra = {}) => ({ selector: 'main > p', html: '<p>x</p>', text: 'x', box: { x: 16, y, w: 200, h: 40 }, ...extra });
export const resource = (o: Partial<Resource>): Resource => ({ url: 'https://shop.example/a.js', type: 'script', bytes: 1000, ms: 10, blocking: false, thirdParty: false, app: null, ...o });
export const view = (o: Partial<View> = {}): View => ({
  device: 'phone', shot: 'x.jpg', width: 390, height: 2400, screen: 844, dpr: 2, lcpMs: 1200, lcp: { ...spot(), url: '', lazy: false }, cls: 0.01, shifted: [], fcpMs: 600, loadMs: 1500, longTaskMs: 60,
  resources: [resource({})], transferBytes: 400_000, images: [], lowContrast: [], smallTargets: [], smallText: [], overflow: 0, overflowBy: null,
  buy: spot(500), price: spot(200), h1: spot(150), footer: spot(2200), addForm: spot(400), cartMain: spot(100), blocked: 0, timedOut: false, texts: [], views: [], ...o,
});
export function facts(change: { html?: Partial<Record<PageKind, (h: string) => string>>; view?: Partial<Record<PageKind, Partial<View>>>; page?: Partial<Record<PageKind, Partial<PageFacts>>>; facts?: Partial<Facts> } = {}): Facts {
  const kinds: PageKind[] = ['home', 'collection', 'product', 'cart'];
  return {
    host: 'shop.example', url: HOST, isShopify: true, signals: [], theme: null, productsJson: true, robotsBlocked: [], browser: true, reviewsKnown: false,
    pages: kinds.map((kind) => {
      const source = change.html?.[kind]?.(html[kind]) ?? html[kind];
      if (change.html?.[kind] && source === html[kind]) throw new Error(`The ${kind} fixture did not change anything`);
      return { kind, url: HOST + path[kind], status: 200, ttfbMs: 100, doc: parsePage(source, HOST + path[kind]), soldOut: kind === 'product' ? 1 : undefined, phone: view(change.view?.[kind]), ...change.page?.[kind] };
    }),
    ...change.facts,
  };
}
