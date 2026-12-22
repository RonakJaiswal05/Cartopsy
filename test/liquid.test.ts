import * as cheerio from 'cheerio';
import { describe, expect, it } from 'vitest';
import { demoStores } from '../src/demo/catalogue.ts';
import { sectionNames, sectionSource } from '../src/demo/server.ts';
import { cleanProducts } from '../src/inspect/crawl.ts';
import { contrast, parseColor } from '../src/liquid/color.ts';
import { makeProduct, type RawProduct } from '../src/liquid/objects.ts';
import { createRuntime, formatMoney } from '../src/liquid/runtime.ts';
import { isVisible, lintSchema, presetInstance, splitSection } from '../src/liquid/schema.ts';
import { dress, openShop, shopCss, type StudioShop } from '../src/studio/preview.ts';
import { fromHtml, toHtml } from '../src/web/SchemaForm.tsx';

const shop = demoStores[0].shop;
const products = demoStores[0].products.map((p) => makeProduct(p, shop));
const runtime = createRuntime({ shop, products });
const run = (t: string, globals = {}) => runtime.renderTemplate(t, { product: products[0], globals });
const EVIL = `"><img src=x onerror=alert(1)><script>alert(2)</script>'{{ 7 | times: 7 }}`;

describe('the Liquid runtime behaves like Shopify', () => {
  it.each([
    [1234567, '${{amount}}', '$12,345.67'], [1234567, '{{amount_with_comma_separator}} €', '12.345,67 €'], [1234567, '¥{{amount_no_decimals}}', '¥12,346'], [900, '{{amount_no_decimals_with_comma_separator}} kr', '9 kr'], [123456, "{{amount_with_apostrophe_separator}} CHF", "1'234.56 CHF"],
  ])('formats %d as %s', (cents, format, out) => expect(formatMoney(cents, format)).toBe(out));
  it('has the filters sections use', () => {
    expect(run("{{ product.featured_image | image_url: width: 300 }}")).toMatch(/width=300/);
    expect(run("{{ product.featured_image | image_url: width: 800 | image_tag: loading: 'lazy', widths: '200, 400' }}")).toMatch(/<img .*srcset="[^"]*200w, [^"]*400w".*loading="lazy"/);
    expect(run("{{ '#336699' | color_modify: 'alpha', 0.5 }}")).toMatch(/rgba\(51, ?102, ?153, ?0\.5\)/);
    expect(run("{{ '#000' | color_contrast: '#fff' }}")).toBe('21');
    expect(run("{{ 'Größe & Co.' | handleize }}")).toBe('größe-co');
    expect(run('{{ x | json }}', { x: '</script>' })).not.toContain('</script>');
    expect(run('{{ product.price | money }}')).toBe('£86.00');
  });
  it('never exposes JavaScript internals to a template', () => expect(run("{{ product.constructor.name }}{{ product.__proto__ }}{{ 'a'.constructor }}")).toBe(''));
  it('reads visible_if', () => {
    const s = (visible_if: string) => ({ type: 'text', id: 'x', visible_if });
    expect(isVisible(s("{{ section.settings.mode == 'a' and section.settings.on }}"), { mode: 'a', on: true })).toBe(true);
    expect(isVisible(s("{{ section.settings.mode == 'a' }}"), { mode: 'b' })).toBe(false);
    expect(isVisible(s('{{ section.settings.x == blank }}'), { x: '' })).toBe(true);
    expect(isVisible(s('{{ section.settings.n > 2 }}'), { n: 3 })).toBe(true);
  });
  it('catches schema mistakes', () => {
    expect(lintSchema({ name: 'A name that is far too long for it', settings: [{ type: 'range', id: 'a', label: 'A', min: 0, max: 1000, step: 1, default: 5 }, { type: 'text', id: 'a', label: 'B' }, { type: 'wat', id: 'c', label: 'C' }] }).length).toBeGreaterThanOrEqual(4);
  });
  it('measures contrast as WCAG does', () => expect(contrast(parseColor('#777')!, parseColor('#fff')!)).toBeCloseTo(4.48, 2));
});

describe('sections', () => {
  const evil: RawProduct = { ...demoStores[2].products[0], title: EVIL, body_html: `<p>${EVIL}</p>`, vendor: EVIL, images: demoStores[2].products[0].images.map((i) => ({ ...i, alt: EVIL })), options: [{ name: EVIL, values: [EVIL, 'M'] }], variants: demoStores[2].products[0].variants.slice(0, 2).map((v, i) => ({ ...v, title: i ? 'M' : EVIL, option1: i ? 'M' : EVIL })) };
  const hostile: StudioShop = { host: 'evil.example', name: EVIL, currency: 'USD', moneyFormat: '${{amount}}', products: [evil, ...demoStores[2].products.slice(1)], tokens: { ...demoStores[2].tokens, headingFont: "x';}</style><script>alert(1)</script>", background: 'red;}</style>', fontFaces: [{ family: 'x', weight: '400', style: 'normal', url: 'https://a.example/f.woff2") } </style>' }] } };
  for (const name of sectionNames()) {
    const source = sectionSource(name), { schema } = splitSection(source);
    it(`${name} renders in every shop and language`, () => {
      for (const s of demoStores) for (const locale of ['en', 'de', 'fr', 'es']) {
        const shopHere = { host: s.host, name: s.shop.name, currency: s.shop.currency, moneyFormat: s.shop.moneyFormat, products: s.products, tokens: s.tokens };
        const out = openShop(shopHere).render({ name, source, instance: dress(schema, shopHere), cart: 1, locale });
        expect(out.html).toContain('shopify-section-studio');
        expect(out.html).not.toMatch(/translation missing|undefined|NaN|\[object|\{\{(?! ?amount)/i);
      }
      expect(lintSchema(schema)).toEqual([]);
    });
    it(`${name} escapes everything a shop can put in it`, () => {
      const out = openShop(hostile).render({ name, source, instance: dress(schema, hostile), cart: 1 });
      const $ = cheerio.load(out.html);
      expect($('*').toArray().filter((n) => 'attribs' in n && Object.keys(n.attribs).some((a) => a.startsWith('on')))).toEqual([]);
      expect($('img[src="x"]').length + $('script:not([type$="json"])').length).toBe(0);
      $('script').each((_, n) => void expect(() => JSON.parse($(n).text())).not.toThrow());
      expect($.text()).not.toMatch(/'49/);
    });
    it(`${name} works with nothing chosen and an empty shop`, () => {
      const empty: StudioShop = { ...hostile, name: 'Empty', products: [] };
      expect(() => openShop(empty).render({ name, source, instance: { ...presetInstance(schema), blocks: [] } })).not.toThrow();
    });
    it(`${name} is small and self-contained`, () => {
      const { css, js, markup } = splitSection(source);
      expect(Buffer.byteLength(css + js)).toBeLessThan(12_000);
      expect(css + js + markup).not.toMatch(/https?:\/\/(?!schema\.org|www\.w3\.org)[a-z]|jquery|@import/i);
    });
  }
  it('keeps shop styles from breaking out', () => expect(shopCss(hostile)).not.toMatch(/<\/style|<script/i));
});

describe('data from strangers', () => {
  it('cleans products.json', () => {
    expect(cleanProducts('nope')).toEqual([]);
    expect(cleanProducts([null, 4, { title: 'no handle' }])).toEqual([]);
    const [p] = cleanProducts([{ id: 1, title: 'A', handle: 'a', variants: [{ id: 2, price: '3.00', available: true }], images: [{ src: 'javascript:alert(1)' }, { src: 'https://cdn.example/a.jpg', width: 10, height: 10 }] }]);
    expect(p.images.map((i) => i.src)).toEqual(['https://cdn.example/a.jpg']);
  });
  it('turns typed rich text into safe HTML and back', () => {
    expect(toHtml('Hi <b>you</b> **now**\n\n[go](javascript:alert(1)) [ok](/pages/a)')).toBe('<p>Hi &lt;b&gt;you&lt;/b&gt; <strong>now</strong></p><p>[go](javascript:alert(1)) <a href="/pages/a">ok</a></p>');
    const t = 'One **two** *three* [four](https://a.example/x) & "five" <six>\n\nseven';
    expect(fromHtml(toHtml(t))).toBe(t);
  });
});

describe('Liquid that is meant to hurt', () => {
  it('stops at a limit instead of filling memory or running on', () => {
    const start = performance.now();
    expect(() => run('{% for i in (1..100000000) %}{{ i }}{% endfor %}')).toThrow(/limit/i);
    expect(() => run('{% assign s = "xxxxxxxxxx" %}{% for i in (1..40) %}{% assign s = s | append: s %}{% endfor %}{{ s | size }}')).toThrow(/limit/i);
    expect(performance.now() - start).toBeLessThan(6000);
  });
});
