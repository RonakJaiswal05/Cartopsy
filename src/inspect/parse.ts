/** Turns one HTML page into the plain facts the rules read. No browser needed. */
import * as cheerio from 'cheerio';
import type { AnyNode, Element } from 'domhandler';
import type { Doc, Spot } from './types.ts';

const word = (v: unknown) => (typeof v === 'string' ? v.slice(0, 80) : '');
const clip = (s: string, n: number) => { s = s.replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n)}…` : s; };

/** The object literal after "Shopify.theme =", found by counting braces so that the work grows with the text and no faster. */
function readTheme(script: string): Record<string, unknown> {
  const start = script.match(/Shopify\.theme\s*=\s*\{/);
  if (!start) return {};
  const from = start.index! + start[0].length - 1, text = script.slice(from, from + 5000);
  let depth = 0, quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) { try { return JSON.parse(text.slice(0, i + 1)); } catch { return {}; } } // a theme that builds this object in code
  }
  return {};
}

export function parsePage(html: string, url: string): Doc {
  const $ = cheerio.load(html);
  const selector = (node: Element): string => {
    const parts: string[] = [];
    for (let n: Element | null = node; n && n.type === 'tag' && parts.length < 4; n = n.parent as Element | null) {
      if (n.attribs.id && !/\d{5,}/.test(n.attribs.id)) { parts.unshift(`#${n.attribs.id}`); break; }
      const cls = (n.attribs.class ?? '').split(/\s+/).filter((c) => c && !/\d{4,}/.test(c)).slice(0, 2);
      parts.unshift(n.name + (cls.length ? `.${cls.join('.')}` : ''));
    }
    return parts.join(' > ');
  };
  const spot = (node: AnyNode | undefined): Spot | null => {
    if (!node || node.type !== 'tag') return null;
    const el = $(node);
    const shell = el.clone().empty();
    const text = clip(el.text(), 80);
    return { selector: selector(node as Element), html: clip(($.html(shell) ?? '').replace('></', `>${text.replace(/</g, '&lt;')}</`), 320), text };
  };
  const spots = (sel: string) => $(sel).toArray().slice(0, 200).filter((n) => !inert(n as Element)).map(spot).filter((s): s is Spot => !!s);
  const absolute = (u: string | undefined) => { try { return u && u.length <= 2000 ? new URL(u, url).href : ''; } catch { return ''; } };
  const meta = (name: string) => $(`meta[name="${name}" i]`).first().attr('content')?.trim() ?? null;

  const jsonld = $('script[type="application/ld+json"]').toArray().slice(0, 40).map((n) => {
    const raw = $(n).text().trim();
    try {
      return { raw: clip(raw, 1200), data: JSON.parse(raw) as unknown, error: null };
    } catch (e) {
      return { raw: clip(raw, 1200), data: null, error: (e as Error).message };
    }
  });

  const labelled = new Set($('label[for]').toArray().filter((l) => $(l).text().trim()).map((l) => l.attribs.for));
  const named = (n: Element) => {
    const el = $(n);
    const id = n.attribs.id;
    if (n.attribs['aria-label']?.trim() || n.attribs['aria-labelledby'] || n.attribs.title?.trim()) return true;
    if (['input', 'select', 'textarea'].includes(n.name)) return (n.attribs.type === 'submit' || n.attribs.type === 'button' ? !!n.attribs.value : false) || n.attribs.type === 'image' && !!n.attribs.alt || (!!id && labelled.has(id)) || !!el.closest('label').text().trim();
    return !!el.text().trim() || el.find('img[alt]').toArray().some((i) => i.attribs.alt.trim()) || el.find('[aria-label]').length > 0 || el.find('svg title').length > 0;
  };
  const inert = (n: Element) => $(n).closest('template,noscript,[hidden],[aria-hidden="true"],[data-sw-hidden],[style*="display:none"],[style*="display: none"]').length > 0;

  const main = $('main').length ? $('main').first().clone() : $('body').clone();
  main.find('script,style,template,noscript,header,footer,nav,svg').remove();
  const all = $('body').clone();
  all.find('script,style,template,svg').remove();
  // Text nodes joined with spaces, so "Quantity" and "Add" never fuse into one word.
  const textOf = (root: cheerio.Cheerio<AnyNode>) => { root.find('*').append(' '); return root.text().replace(/\s+/g, ' ').trim(); };

  const scriptText = $('script:not([src])').toArray().map((s) => $(s).text()).join('\n');
  const theme = readTheme(scriptText);
  const signals = [
    /Shopify\.(theme|shop|routes|currency)\b/.test(scriptText) && 'Shopify object in page scripts',
    /cdn\.shopify\.com|\/cdn\/shop\//.test(html) && 'Files on the Shopify CDN path',
    $('form[action*="/cart/add"]').length > 0 && 'Shopify cart form',
    /shopify-section/.test(html) && 'Theme sections in the markup',
  ].filter((s): s is string => !!s);

  const addForm = $('form[action*="/cart/add"]').toArray()[0];
  const buy = $('form[action*="/cart/add"]').find('button[name="add"],[type="submit"],button:not([type="button"])').toArray()[0] ?? $('button[name="add"]').toArray()[0];
  const price = $('main [class*="price"],[itemprop="price"],[class*="price"]').toArray().find((n) => /\d/.test($(n).text()) && !$(n).closest('[class*="card"],[class*="recommend"],header,footer').length);
  const options = $(addForm).find('fieldset label, option').toArray().map((n) => clip($(n).text(), 60)).filter(Boolean);
  const gallery = $('main img').toArray().filter((n) => !$(n).closest('[class*="card"],[class*="recommend"],header,footer,form,sw-sticky-buy-bar,[class*="thumb"],.sw-bun,.sw-cmp').length);

  return {
    title: clip($('head title').first().text() || $('title').first().text(), 300), description: meta('description') === null ? null : clip(meta('description')!, 500), canonical: absolute($('link[rel="canonical"]').first().attr('href')) || null,
    lang: $('html').attr('lang')?.trim() || null, viewport: meta('viewport'), robots: meta('robots'),
    h1: spots('h1'), headings: $('h1,h2,h3,h4,h5,h6').toArray().slice(0, 500).filter((n) => !inert(n)).map((n) => ({ level: Number(n.name[1]), text: clip($(n).text(), 80), selector: selector(n) })),
    jsonld,
    images: $('img').toArray().filter((n) => !$(n).closest('noscript,template,video').length).slice(0, 150).map((n) => ({
      src: absolute(n.attribs.src || n.attribs['data-src']), html: clip($.html(n) ?? '', 320), selector: selector(n), alt: n.attribs.alt ?? null,
      hidden: n.attribs.role === 'presentation' || inert(n), width: !!n.attribs.width, height: !!n.attribs.height, loading: n.attribs.loading ?? null, srcset: !!n.attribs.srcset, gallery: gallery.includes(n),
    })),
    scripts: $('script[src]').toArray().slice(0, 300).filter((n) => !n.attribs.type || /javascript|ecmascript|^module$/i.test(n.attribs.type)).map((n) => ({ src: absolute(n.attribs.src), html: clip($.html(n) ?? '', 260), blocking: $(n).closest('head').length > 0 && !('async' in n.attribs) && !('defer' in n.attribs) && n.attribs.type !== 'module' })),
    styles: $('link[rel="stylesheet"]').toArray().slice(0, 300).map((n) => ({ href: absolute(n.attribs.href), html: clip($.html(n) ?? '', 260), blocking: $(n).closest('head').length > 0 && (!n.attribs.media || n.attribs.media === 'all' || n.attribs.media === 'screen') })),
    unnamed: $('button,a[href],input:not([type="hidden"]),select,textarea').toArray().filter((n) => !inert(n) && !named(n)).map((n) => spot(n)!).slice(0, 20),
    links: $('a[href]').toArray().slice(0, 3000).map((n) => ({ href: absolute(n.attribs.href), text: clip($(n).text(), 60) })),
    mainText: textOf(main).slice(0, 40_000), text: textOf(all).slice(0, 60_000), htmlBytes: Buffer.byteLength(html),
    buy: spot(buy), price: spot(price), addForm: spot(addForm), productImages: gallery.length, optionValues: options,
    sticky: /sw-sticky-buy|sticky[-_]?(add|atc|buy|cart-bar)|product-sticky-form/i.test(html),
    soldOutShown: /sold out|out of stock|ausverkauft|épuisé|agotado/i.test(options.join(' ')) || $(addForm).find('option[disabled],input[disabled],.disabled,[class*="sold"],[class*="unavailable"]').length > 0,
    themeName: word(theme.schema_name) || word(theme.name) || null, themeVersion: word(theme.schema_version) || null,
    currency: scriptText.match(/Shopify\.currency\s*=\s*\{\s*"active"\s*:\s*"([A-Z]{3})"/)?.[1] ?? null, signals,
  };
}

/**
 * Adds what scripts put on the page to what the server sent. Shoppers and
 * search engines both see the finished page, so text, headings and links come
 * from there. How images and scripts were delivered comes from the source.
 */
export function withRendered(raw: Doc, live: Doc, widgetText = ''): Doc {
  const extra = widgetText.replace(/\s+/g, ' ').trim();
  return {
    ...raw, h1: live.h1.length ? live.h1 : raw.h1, headings: live.headings.length ? live.headings : raw.headings, unnamed: live.unnamed, links: live.links.length ? live.links : raw.links,
    jsonld: live.jsonld.length ? live.jsonld : raw.jsonld, text: `${live.text} ${extra}`.trim(), mainText: `${live.mainText} ${extra}`.trim(),
    buy: raw.buy ?? live.buy, price: raw.price ?? live.price, addForm: raw.addForm ?? live.addForm, optionValues: raw.optionValues.length ? raw.optionValues : live.optionValues,
    productImages: Math.max(raw.productImages, live.productImages), sticky: raw.sticky || live.sticky, soldOutShown: raw.soldOutShown || live.soldOutShown,
  };
}

/** The app that a script belongs to, read from Shopify's extension path. */
export function appOf(url: string): string | null {
  const m = url.length > 2000 ? null : url.match(/\/extensions\/[0-9a-f-]{20,}\/([a-z0-9-]+?)(?:-\d+)?\/assets\//i);
  return m ? m[1].replace(/-/g, ' ') : null;
}
