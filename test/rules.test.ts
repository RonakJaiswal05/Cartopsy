import { describe, expect, it } from 'vitest';
import { rules, runRules, scoreOf, whenFine } from '../src/inspect/rank.ts';
import type { Facts } from '../src/inspect/types.ts';
import { facts, jsonld, productData, resource, spot } from './helpers/facts.ts';

const swap = (a: string | RegExp, b: string) => (h: string) => h.replace(a, b);
const bigImage = { ...spot(), src: 'https://shop.example/big.jpg', naturalW: 3000, naturalH: 3000, cssW: 390, cssH: 390, loading: 'eager', inFirstScreen: true, bytes: 900_000 };

/** One planted fault per rule, and near misses that must stay quiet. */
const cases: Record<string, { fails: Facts[]; passes?: Facts[] }> = {
  'speed.lcp': { fails: [facts({ view: { product: { lcpMs: 4200 } } })], passes: [facts({ view: { product: { lcpMs: 2500 } } }), facts({ view: { home: { lcpMs: null } } })] },
  'speed.cls': { fails: [facts({ view: { home: { cls: 0.31, shifted: [spot()] } } })], passes: [facts({ view: { home: { cls: 0.1 } } })] },
  'speed.blocking': { fails: [facts({ html: { home: swap(' defer', '') } })], passes: [facts({ html: { home: swap(' defer', ' async') } }), facts({ html: { home: swap(' defer', ' type="module"') } })] },
  'speed.apps': { fails: [facts({ view: { product: { resources: [resource({ app: 'pop-up', bytes: 300_000 })] } } })], passes: [facts({ view: { product: { resources: [resource({ bytes: 300_000 })] } } })] },
  'speed.busy': { fails: [facts({ view: { product: { longTaskMs: 1400 } } })], passes: [facts({ view: { product: { longTaskMs: 600 } } })] },
  'speed.weight': { fails: [facts({ view: { collection: { transferBytes: 6e6 } } })], passes: [facts({ view: { collection: { transferBytes: 2.4e6 } } })] },
  'images.oversized': { fails: [facts({ view: { product: { images: [bigImage] } } })], passes: [facts({ view: { product: { images: [{ ...bigImage, naturalW: 1000 }] } } })] },
  'images.dimensions': { fails: [facts({ html: { collection: swap(/ width="800" height="800"/g, '') } })], passes: [facts({ html: { collection: swap(' width="800" height="800"', '') } })] },
  'images.lazy-main': { fails: [facts({ view: { product: { lcp: { ...spot(), url: 'a.jpg', lazy: true } } } })], passes: [facts({ view: { product: { lcp: { ...spot(1500), url: 'a.jpg', lazy: true } } } })] },
  'images.alt': { fails: [facts({ html: { product: swap(/ alt="A blue mug"/g, '') } })], passes: [facts({ html: { home: swap('alt="A blue mug"', 'alt=""') } })] },
  'search.product-data': {
    fails: [facts({ html: { product: swap('"@context"', '@context') } }), facts({ html: { product: (h) => h.replace(/<script type="application\/ld\+json">.*?<\/script>/, '') } }), facts({ html: { product: (h) => h.replace(/<script type="application\/ld\+json">.*?<\/script>/, jsonld({ ...productData, offers: { ...productData.offers, price: '£18.00' } })) } })],
    passes: [facts({ html: { product: (h) => h.replace(/<script type="application\/ld\+json">.*?<\/script>/, jsonld({ '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, productData] })) } })],
  },
  'search.title': { fails: [facts({ html: { product: swap('<title>Blue mug', '<title>Mugs and more') } }), facts({ html: { home: swap(/<title>.*?<\/title>/, '') } }), facts({ html: { home: swap('<title>', `<title>${'long '.repeat(16)}`) } })] },
  'search.description': { fails: [facts({ html: { product: swap(/<meta name="description"[^>]*>/, '') } })] },
  'search.canonical': { fails: [facts({ html: { product: swap('href="https://shop.example/products/mug"', 'href="https://shop.example/"') } }), facts({ html: { product: swap(/<link rel="canonical"[^>]*>/, '') } })], passes: [facts({ html: { product: swap('https://shop.example/products/mug', '/products/mug') } })] },
  'search.h1': { fails: [facts({ html: { product: swap('<main>', '<h1>Shop</h1><main>') } }), facts({ html: { home: swap('<h1>Mugs</h1>', '<p>Mugs</p>') } })] },
  'search.noindex': { fails: [facts({ html: { product: swap('<title>', '<meta name="robots" content="noindex,follow"><title>') } })], passes: [facts({ html: { cart: swap('<title>', '<meta name="robots" content="noindex"><title>') } })] },
  'access.contrast': { fails: [facts({ view: { product: { lowContrast: [{ ...spot(), ratio: 2.1, needs: 4.5, color: '#aaa', background: '#fff' }] } } })] },
  'access.names': { fails: [facts({ html: { home: swap('<main>', '<button><svg></svg></button><main>') } }), facts({ html: { home: swap('<main>', '<input type="search" placeholder="Search"><main>') } })], passes: [facts({ html: { home: swap('<main>', '<button aria-label="Menu"><svg></svg></button><label>Find <input type="search"></label><a href="/"><img src="/l.png" alt="Shop" width="1" height="1"></a><main>') } })] },
  'access.lang': { fails: [facts({ html: { home: swap(' lang="en"', '') } })] },
  'access.zoom': { fails: [facts({ html: { home: swap('initial-scale=1', 'initial-scale=1,user-scalable=no') } }), facts({ html: { home: swap('initial-scale=1', 'maximum-scale=1.0') } })], passes: [facts({ html: { home: swap('initial-scale=1', 'maximum-scale=10') } })] },
  'access.headings': { fails: [facts({ html: { home: swap(/h2/g, 'h4') } })] },
  'product.buy-position': { fails: [facts({ view: { product: { buy: spot(1500) } } })], passes: [facts({ view: { product: { buy: spot(1200) } } }), facts({ view: { product: { buy: spot(2000) } }, html: { product: swap('<h1>', '<sw-sticky-buy-bar></sw-sticky-buy-bar><h1>') } })] },
  'product.delivery': { fails: [facts({ html: { product: swap('Delivery in 3 days.', '') } }), facts({ html: { product: swap('Delivery in 3 days.', 'It arrives soft and keeps softening for years.') } })], passes: [facts({ html: { product: swap('Delivery in 3 days.', 'Versand in 2 Tagen.') } }), facts({ html: { product: swap('Delivery in 3 days.', 'Order today, arrives Thu, Dec 24.') } }), facts({ html: { product: swap('Delivery in 3 days.', 'Commandé aujourd\'hui, livré mardi.') } }), facts({ html: { product: swap('Delivery in 3 days.', 'Order today, arrives Tue 29 Dec') } })] },
  'product.returns': { fails: [facts({ html: { product: swap('Free returns.', '') } })] },
  'product.reviews': { fails: [facts({ html: { product: swap(/<p>Rated.*?<\/p>/, '') } })], passes: [facts({ html: { product: (h) => h.replace(/<p>Rated.*?<\/p>/, '').replace('"name":"Mug"', '"name":"Mug","aggregateRating":{"ratingValue":4.7}') } })] },
  'product.size-help': { fails: [facts({ html: { product: swap(' See the size guide.', '') } })], passes: [facts({ html: { product: (h) => h.replace(' See the size guide.', '').replace(/<fieldset>.*?<\/fieldset>/, '') } })] },
  'product.price': { fails: [facts({ html: { product: swap('<p class="price">£18.00</p>', '') } }), facts({ view: { product: { price: spot(1400) } } })] },
  'product.gallery': { fails: [facts({ html: { product: (h) => h.replace(/<img src="\/cdn\/shop\/files\/mug-[23].jpg"[^>]*>/g, '') } })] },
  'product.sold-out': { fails: [facts({ html: { product: swap(' disabled>M (sold out)', '>M') } })], passes: [facts({ html: { product: swap(' disabled>M (sold out)', '>M') }, page: { product: { soldOut: 0 } } })] },
  'product.questions': { fails: [facts({ html: { product: swap('<h2>Questions</h2>', '') } })] },
  'trust.policies': { fails: [facts({ html: { home: swap(/<a href="\/policies\/refund-policy">Returns<\/a>/, '') } })] },
  'trust.contact': { fails: [facts({ html: { home: swap('<a href="/pages/contact">Contact</a>', '') } })], passes: [facts({ html: { home: swap('<a href="/pages/contact">Contact</a>', '<a href="mailto:a@shop.example">Write to us</a>') } })] },
  'cart.free-shipping': { fails: [facts({ html: { cart: swap(' Free delivery over £50.', '') } })] },
  'cart.empty': { fails: [facts({ html: { cart: swap('<a href="/collections/all">Continue shopping</a>', '') } })] },
  'mobile.viewport': { fails: [facts({ html: { product: swap('width=device-width,', 'width=1200,') } })] },
  'mobile.targets': { fails: [facts({ view: { home: { smallTargets: [spot(), spot(), spot()] } } })], passes: [facts({ view: { home: { smallTargets: [spot(), spot()] } } })] },
  'mobile.overflow': { fails: [facts({ view: { home: { overflow: 60, overflowBy: spot() } } })], passes: [facts({ view: { home: { overflow: 3 } } })] },
  'mobile.small-text': { fails: [facts({ view: { home: { smallText: [spot(), spot(), spot()] } } })] },
};

describe('every rule', () => {
  it('has fixtures and a sentence for when it passes', () => {
    expect(Object.keys(cases).sort()).toEqual(rules.map((r) => r.id).sort());
    expect(Object.keys(whenFine).sort()).toEqual(rules.map((r) => r.id).sort());
  });
  it('stays quiet on a faultless shop', () => expect(runRules(facts()).findings.map((f) => f.id)).toEqual([]));

  for (const rule of rules) {
    describe(rule.id, () => {
      cases[rule.id]?.fails.forEach((f, i) => it(`fires on planted fault ${i + 1}`, () => {
        const p = rule.check(f);
        expect(p).not.toBeNull();
        expect(p!.summary.length).toBeGreaterThan(15);
        expect(p!.extent).toBeGreaterThan(0);
        expect(p!.extent).toBeLessThanOrEqual(1);
        expect(p!.evidence.length).toBeGreaterThan(0);
        expect(JSON.stringify(p)).not.toMatch(/undefined|NaN|\[object/);
      }));
      (cases[rule.id]?.passes ?? []).forEach((f, i) => it(`ignores near miss ${i + 1}`, () => expect(rule.check(f)).toBeNull()));
    });
  }
});

describe('ranking', () => {
  it('orders by the published formula', () => {
    const { findings } = runRules(facts({ html: { product: (h) => h.replace('Delivery in 3 days.', '').replace(' See the size guide.', ''), home: swap(' lang="en"', '') }, view: { product: { lcpMs: 5000 } } }));
    expect(findings.map((f) => f.score)).toEqual([...findings.map((f) => f.score)].sort((a, b) => b - a));
    for (const f of findings) expect(f.score).toBe(Math.round(100 * (f.impact / 5) * f.reach * f.confidence * (0.6 + 0.4 * f.extent)));
    expect(findings.length).toBe(4);
  });
  it('never passes 100', () => expect(scoreOf(5, 1, 1, 1)).toBe(100));
  it('skips measured rules without a browser instead of passing them', () => {
    const f = facts({ facts: { browser: false } });
    f.pages.forEach((p) => delete p.phone);
    const out = runRules(f);
    expect(out.findings).toEqual([]);
    expect(out.skipped).toHaveLength(rules.filter((r) => r.needsBrowser).length);
    expect(out.passed.length + out.skipped.length).toBe(rules.length);
  });
  it('does not call a product check passed when no product page was opened', () => {
    const f = facts();
    f.pages = f.pages.filter((p) => p.kind !== 'product');
    expect(runRules(f).passed.some((p) => p.id.startsWith('product.'))).toBe(false);
  });
  it('makes no claims about money', () => {
    for (const r of rules) expect([r.title, r.why, r.fix, r.impactReason].join(' ')).not.toMatch(/\d+\s?%|revenue|£|\$|conversion rate/i);
  });
});
