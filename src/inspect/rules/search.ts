import type { Rule } from '../types.ts';
import { clamp, pages, product, region, rule, snippet } from './helpers.ts';

type Json = Record<string, any>;
const types = (n: Json) => ([] as string[]).concat(n?.['@type'] ?? []);
/** Every object in a JSON-LD block, including @graph and nested variants. */
export function nodes(data: unknown): Json[] {
  if (Array.isArray(data)) return data.flatMap(nodes);
  if (!data || typeof data !== 'object') return [];
  const n = data as Json;
  return [n, ...(n['@graph'] ? nodes(n['@graph']) : []), ...(n.hasVariant ? nodes(n.hasVariant) : [])];
}
/** What is wrong with a Product, judged by the fields search engines require for a merchant listing. */
export function productDataErrors(n: Json): string[] {
  const errors: string[] = [];
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : v);
  if (!text(n.name)) errors.push('name is missing');
  const image = Array.isArray(n.image) ? n.image[0] : n.image;
  if (!text(typeof image === 'object' && image ? image.url : image)) errors.push('image is missing or empty');
  const group = types(n).includes('ProductGroup');
  const offers = group && !n.offers ? nodes(n.hasVariant).flatMap((v) => v.offers ?? []) : ([] as Json[]).concat(n.offers ?? []);
  if (!offers.length) return [...errors, 'offers is missing'];
  const o = offers[0];
  const price = o.price ?? o.lowPrice ?? o.priceSpecification?.price;
  if (price == null || price === '') errors.push('offers.price is missing');
  else if (!/^\d+(\.\d+)?$/.test(String(price))) errors.push(`offers.price is "${price}", but must be a plain number such as 79.00`);
  if (!/^[A-Z]{3}$/.test(String(o.priceCurrency ?? o.priceSpecification?.priceCurrency ?? ''))) errors.push('offers.priceCurrency is missing');
  if (!/^(https?:\/\/schema\.org\/)?(InStock|OutOfStock|PreOrder|BackOrder|SoldOut|LimitedAvailability|OnlineOnly|InStoreOnly|Discontinued|PreSale|MadeToOrder|Reserved)$/.test(String(o.availability ?? ''))) errors.push(o.availability ? `offers.availability is "${o.availability}", not a schema.org value` : 'offers.availability is missing');
  return errors;
}

export const searchRules: Rule[] = [
  rule({
    id: 'search.product-data', area: 'Search', title: 'Product data for search engines is missing or broken',
    why: 'Structured data lets search engines show price and availability in results. If a required field is missing or malformed, the whole block is ignored.',
    impact: 4, impactReason: 'It decides whether the product can appear with a price and stock status in search.', confidence: 0.95, effort: 'minutes',
    fix: 'Let Shopify write it. The structured_data filter outputs valid Product data from the product itself.', code: '<script type="application/ld+json">\n  {{ product | structured_data }}\n</script>',
    check(f) {
      const p = product(f);
      if (!p) return null;
      const broken = p.doc.jsonld.find((j) => j.error && /product/i.test(j.raw));
      if (broken) return { page: 'product', url: p.url, summary: 'The product data is not valid JSON, so search engines cannot read any of it.', extent: 1, evidence: [snippet(broken.raw, undefined, `The parser stopped with: ${broken.error}`)] };
      const found = p.doc.jsonld.flatMap((j) => nodes(j.data).map((n) => ({ n, raw: j.raw }))).filter(({ n }) => types(n).some((t) => t === 'Product' || t === 'ProductGroup'));
      if (!found.length) return { page: 'product', url: p.url, summary: 'The product page has no Product structured data.', extent: 1, confidence: 0.85, evidence: [{ type: 'table', label: 'Structured data on this page', columns: ['Block', 'Type'], rows: p.doc.jsonld.length ? p.doc.jsonld.map((j, i) => [i + 1, nodes(j.data).flatMap(types).join(', ') || 'unreadable']) : [['none', '']] }] };
      const best = found.map((x) => ({ ...x, errors: productDataErrors(x.n) })).sort((a, b) => a.errors.length - b.errors.length)[0];
      if (!best.errors.length) return null;
      return { page: 'product', url: p.url, summary: `The product data has ${best.errors.length} ${best.errors.length === 1 ? 'error' : 'errors'} in required fields.`, extent: clamp(best.errors.length / 3), evidence: [{ type: 'table', label: 'What is wrong', columns: ['Problem'], rows: best.errors.map((e) => [e]) }, snippet(best.raw)] };
    },
  }),
  rule({
    id: 'search.title', area: 'Search', title: 'Page titles are missing, repeated or cut off',
    why: 'The title is the clickable line in search results and the label on a browser tab.',
    impact: 3, impactReason: 'It is most of what a searcher reads before choosing a result.', confidence: 0.95, effort: 'minutes',
    fix: 'Print the page title in the layout, and write one for each product under Search engine listing.', code: '<title>\n  {{ page_title }}{% unless page_title contains shop.name %} – {{ shop.name }}{% endunless %}\n</title>',
    check(f) {
      const list = pages(f).filter((p) => p.kind !== 'cart').map((p) => ({ p, t: p.doc.title }));
      const empty = list.find((x) => !x.t);
      const repeated = list.filter((x) => x.t && list.filter((y) => y.t === x.t && y.p.url !== x.p.url).length);
      const long = list.find((x) => x.t.length > 70);
      const target = empty ?? repeated.find((x) => x.p.kind === 'product') ?? repeated[0] ?? long;
      if (!target) return null;
      return { page: target.p.kind, url: target.p.url, summary: empty ? `The ${target.p.kind} page has no title.` : repeated.length ? `${repeated.length} different pages share the title "${target.t}".` : `The ${target.p.kind} page title is ${target.t.length} characters long and will be cut off.`, extent: empty ? 1 : repeated.length ? 0.9 : 0.3, evidence: [{ type: 'table', label: 'Titles found', columns: ['Page', 'Title', 'Length'], rows: list.map((x) => [x.p.kind, x.t || '(none)', x.t.length]) }] };
    },
  }),
  rule({
    id: 'search.description', area: 'Search', title: 'Pages have no search description',
    why: 'Search engines often use the meta description as the text under the link. Without one they pick a sentence for you.',
    impact: 2, impactReason: 'It shapes the pitch in search results but does not change ranking directly.', confidence: 0.95, effort: 'an hour',
    fix: 'Print page_description in the layout and write one line per product in admin.', code: '{%- if page_description -%}\n  <meta name="description" content="{{ page_description | escape }}">\n{%- endif -%}',
    check(f) {
      const list = pages(f).filter((p) => p.kind !== 'cart');
      const bad = list.filter((p) => !p.doc.description);
      if (!bad.length) return null;
      const target = bad.find((p) => p.kind === 'product') ?? bad[0];
      return { page: target.kind, url: target.url, summary: `${bad.length} of ${list.length} pages checked have no meta description.`, extent: bad.length / list.length, evidence: [{ type: 'table', label: 'Descriptions found', columns: ['Page', 'Description'], rows: list.map((p) => [p.kind, p.doc.description || '(none)']) }] };
    },
  }),
  rule({
    id: 'search.canonical', area: 'Search', title: 'Canonical link is missing or points elsewhere',
    why: 'Shopify serves the same product at several addresses. The canonical link says which one counts. Pointing it at another page asks search engines to drop this one.',
    impact: 4, impactReason: 'A wrong canonical can remove a product page from search altogether.', confidence: 0.9, effort: 'minutes',
    fix: 'Use Shopify\'s canonical_url in the layout and nothing else.', code: '<link rel="canonical" href="{{ canonical_url }}">',
    check(f) {
      const p = product(f);
      if (!p) return null;
      const c = p.doc.canonical;
      if (!c) return { page: 'product', url: p.url, summary: 'The product page has no canonical link.', extent: 0.5, evidence: [snippet('<!-- no <link rel="canonical"> in <head> -->')] };
      const path = (u: string) => new URL(u).pathname.replace(/\/$/, '').split('/').pop();
      if (path(c) === path(p.url)) return null;
      return { page: 'product', url: p.url, summary: 'The product page tells search engines that a different page is the real one.', extent: 1, evidence: [snippet(`<link rel="canonical" href="${c}">`), { type: 'table', columns: ['', 'Address'], rows: [['This page', p.url], ['Canonical says', c]] }] };
    },
  }),
  rule({
    id: 'search.h1', area: 'Search', title: 'The main heading is missing or repeated',
    why: 'One clear main heading tells people, screen readers and search engines what the page is about. A logo marked up as a heading says every page is about the shop.',
    impact: 2, impactReason: 'It helps understanding and navigation more than it sells directly.', confidence: 0.85, effort: 'minutes',
    fix: 'Keep the H1 for the product or collection name and make the logo a plain link, except on the home page.', code: '{%- if request.page_type == \'index\' -%}<h1 class="logo">{%- else -%}<div class="logo">{%- endif -%}',
    check(f) {
      const bad = pages(f).filter((p) => p.kind !== 'cart' && p.doc.h1.length !== 1);
      const target = bad.find((p) => p.kind === 'product') ?? bad[0];
      if (!target) return null;
      const n = target.doc.h1.length;
      return { page: target.kind, url: target.url, summary: n ? `The ${target.kind} page has ${n} main headings.` : `The ${target.kind} page has no main heading.`, extent: n ? 0.5 : 0.9, evidence: [...region(target.phone, target.phone?.h1, 'First main heading on the page'), ...target.doc.h1.slice(0, 3).map((h) => snippet(h.html, h.selector))] };
    },
  }),
  rule({
    id: 'search.noindex', area: 'Search', title: 'A page asks not to be found',
    why: 'A noindex tag removes the page from search results. It is useful while building a shop and easy to forget.',
    impact: 5, impactReason: 'The page cannot appear in search at all.', confidence: 0.95, effort: 'minutes', fix: 'Remove noindex from theme.liquid, and check any SEO app settings.',
    check(f) {
      const p = pages(f).find((x) => x.kind !== 'cart' && /noindex/i.test(x.doc.robots ?? ''));
      return p ? { page: p.kind, url: p.url, summary: `The ${p.kind} page carries a noindex tag.`, extent: 1, evidence: [snippet(`<meta name="robots" content="${p.doc.robots}">`)] } : null;
    },
  }),
];

export const accessRules: Rule[] = [
  rule({
    id: 'access.contrast', area: 'Accessibility', title: 'Some text is too faint to read', needsBrowser: true,
    why: 'Body text needs a contrast of at least 4.5 to 1 against its background, large text 3 to 1 (WCAG 2.2, AA). Below that it fades out in sunlight and for many eyes.',
    impact: 4, impactReason: 'What cannot be read cannot persuade, and this is often the price or the delivery line.', confidence: 0.9, effort: 'minutes',
    fix: 'Darken the text colour in Theme settings > Colors until each pair passes.',
    check(f) {
      const worst = pages(f).filter((p) => p.phone?.lowContrast.length).sort((a, b) => (b.kind === 'product' ? 100 : 0) + b.phone!.lowContrast.length - ((a.kind === 'product' ? 100 : 0) + a.phone!.lowContrast.length))[0];
      if (!worst) return null;
      const v = worst.phone!, first = [...v.lowContrast].sort((a, b) => a.ratio - b.ratio)[0];
      return { page: worst.kind, url: worst.url, summary: `${v.lowContrast.length}${v.lowContrast.length === 12 ? ' or more' : ''} ${v.lowContrast.length === 1 ? 'piece of text on the ' + worst.kind + ' page is' : 'pieces of text on the ' + worst.kind + ' page are'} below the readable limit. The faintest is ${first.ratio} to 1.`, extent: clamp(v.lowContrast.length / 8 + (4.5 - first.ratio) / 6), evidence: [...region(v, first, `${first.ratio} to 1, needs ${first.needs}`), { type: 'table', label: 'Text that is too faint', columns: ['Text', 'Colour', 'Behind', 'Contrast', 'Needs'], rows: v.lowContrast.slice(0, 6).map((c) => [c.text ?? '', c.color, c.background, c.ratio, c.needs]) }] };
    },
  }),
  rule({
    id: 'access.names', area: 'Accessibility', title: 'Buttons and fields have no name',
    why: 'An icon button without a name is announced as just "button". A field without a label is announced as "edit text". Voice control cannot reach them at all.',
    impact: 3, impactReason: 'It can stop someone using a screen reader from searching, choosing a quantity or checking out.', confidence: 0.85, effort: 'minutes',
    fix: 'Add a visible label, or an aria-label where the design has only an icon.', code: '<button type="submit" aria-label="{{ \'general.search.search\' | t }}">…</button>',
    check(f) {
      const all = pages(f).map((p) => ({ p, n: p.doc.unnamed.length })).sort((a, b) => b.n - a.n)[0];
      if (!all?.n) return null;
      return { page: all.p.kind, url: all.p.url, summary: `${all.n} ${all.n === 1 ? 'control' : 'controls'} on the ${all.p.kind} page cannot be named by a screen reader.`, extent: clamp(all.n / 6), evidence: all.p.doc.unnamed.slice(0, 4).map((u) => snippet(u.html, u.selector)) };
    },
  }),
  rule({
    id: 'access.lang', area: 'Accessibility', title: 'The page does not say what language it is in',
    why: 'Screen readers pick a voice from the lang attribute. Without it, English may be read with a German accent, or the reverse.',
    impact: 2, impactReason: 'It affects a smaller group, but the fix is one attribute.', confidence: 1, effort: 'minutes', fix: 'Set it once in theme.liquid.', code: '<html lang="{{ request.locale.iso_code }}">',
    check(f) {
      const p = pages(f).find((x) => !x.doc.lang);
      return p ? { page: p.kind, url: p.url, summary: 'The html element has no lang attribute.', extent: 1, evidence: [snippet('<html>')] } : null;
    },
  }),
  rule({
    id: 'access.zoom', area: 'Accessibility', title: 'Pinch to zoom is switched off',
    why: 'People zoom to read small print and look at fabric. The viewport tag here asks phones to refuse.',
    impact: 3, impactReason: 'It removes the one tool a shopper has when text is too small.', confidence: 0.95, effort: 'minutes', fix: 'Drop maximum-scale and user-scalable from the viewport tag.', code: '<meta name="viewport" content="width=device-width,initial-scale=1">',
    check(f) {
      const p = pages(f).find((x) => /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/i.test(x.doc.viewport ?? ''));
      return p ? { page: p.kind, url: p.url, summary: 'The viewport tag stops phones from zooming in.', extent: 0.8, evidence: [snippet(`<meta name="viewport" content="${p.doc.viewport}">`)] } : null;
    },
  }),
  rule({
    id: 'access.headings', area: 'Accessibility', title: 'Heading levels skip steps',
    why: 'Many screen reader users move through a page by its headings. A jump from level 1 to level 4 sounds like a missing chapter.',
    impact: 1, impactReason: 'A real annoyance for some, rarely a lost sale.', confidence: 0.8, effort: 'minutes', fix: 'Choose heading levels by structure and set their size with CSS.',
    check(f) {
      for (const p of pages(f)) {
        const at = p.doc.headings.findIndex((h, i, all) => i > 0 && h.level > all[i - 1].level + 1);
        if (at > 0) return { page: p.kind, url: p.url, summary: `On the ${p.kind} page the headings jump from level ${p.doc.headings[at - 1].level} to level ${p.doc.headings[at].level}.`, extent: 0.5, evidence: [{ type: 'table', label: 'Around the jump', columns: ['Level', 'Heading'], rows: p.doc.headings.slice(Math.max(0, at - 2), at + 2).map((h) => [h.level, h.text]) }] };
      }
      return null;
    },
  }),
];
