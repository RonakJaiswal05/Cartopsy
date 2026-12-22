/**
 * One inspection, start to finish. At most a handful of page requests, one at
 * a time, spaced out, and only where robots.txt allows.
 */
import { guardedFetch, GuardError, isDemoHost, parsePublicUrl, type FetchResult } from '../net/guard.ts';
import { parseRobots, type RobotsRules } from '../net/robots.ts';
import type { RawProduct } from '../liquid/objects.ts';
import { parsePage, withRendered } from './parse.ts';
import { startRenderer } from './render.ts';
import { runRules } from './rank.ts';
import type { Facts, Finding, PageFacts, PageKind, Tokens } from './types.ts';

export interface StoreProfile { name: string; currency: string; moneyFormat: string; products: RawProduct[]; tokens: Tokens }
export interface Inspection {
  url: string; host: string; findings: Finding[]; passed: { id: string; title: string; area: string }[]; skipped: string[];
  theme: Facts['theme']; isShopify: boolean; signals: string[]; browser: boolean; robotsBlocked: string[]; requests: number;
  pages: { kind: PageKind; url: string; title: string; ttfbMs: number; phone: Shot | null; desktop: Shot | null }[];
  metrics: { page: PageKind; lcpMs: number | null; cls: number; longTaskMs: number; transferBytes: number; requests: number; scriptBytes: number; imageBytes: number }[];
  apps: { name: string; bytes: number; files: number }[]; profile: StoreProfile;
}
export interface Shot { file: string; w: number; h: number }
export type Progress = (step: string, detail?: string) => void;

const DEFAULT_TOKENS: Tokens = { background: '#ffffff', text: '#1f1f1f', button: '#1f1f1f', buttonText: '#ffffff', accent: '#1f1f1f', headingFont: 'sans-serif', bodyFont: 'sans-serif', radius: 4 };
const MONEY: Record<string, string> = { GBP: '£{{amount}}', EUR: '€{{amount_with_comma_separator}}', USD: '${{amount}}', CAD: '${{amount}}', AUD: '${{amount}}', NZD: '${{amount}}', INR: '₹{{amount}}', JPY: '¥{{amount_no_decimals}}', SEK: '{{amount_with_space_separator}} kr', DKK: '{{amount_with_comma_separator}} kr', NOK: '{{amount_with_space_separator}} kr', CHF: 'CHF {{amount}}', PLN: '{{amount_with_space_separator}} zł' };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function inspect(input: string, opts: { shotDir: string; id: string; progress?: Progress; browser?: boolean }): Promise<Inspection> {
  const say = opts.progress ?? (() => {});
  const start = parsePublicUrl(/^https?:\/\//i.test(input) ? input : `${/\.test(\/|$)/.test(input) ? 'http' : 'https'}://${input}`);
  const demo = isDemoHost(start.hostname);
  if (demo) start.protocol = 'http:';
  let requests = 0, robots: RobotsRules = parseRobots(''), last = 0;
  const robotsBlocked: string[] = [];

  const get = async (url: string, maxBytes = 5_000_000): Promise<FetchResult> => {
    const wait = (demo ? 0 : Math.max(400, robots.crawlDelayMs)) - (Date.now() - last);
    if (wait > 0) await pause(wait);
    requests++;
    try {
      return await guardedFetch(url, { maxBytes, allow: (u) => robots.allows(u.pathname + u.search) });
    } finally {
      last = Date.now();
    }
  };

  say('robots', 'Reading robots.txt');
  const robotsFile = await guardedFetch(new URL('/robots.txt', start).href, { maxBytes: 600_000, timeoutMs: 10_000 }).catch((e: GuardError) => {
    if (e.code === 'blocked_address' || e.code === 'dns' || e.code === 'bad_url') throw e;
    return null;
  });
  requests++;
  if (robotsFile?.status === 200) robots = parseRobots(robotsFile.body.toString('utf8'));

  say('pages', 'Fetching the home page');
  const home = await get(new URL('/', start).href);
  if (home.status === 401 || /\/password$/.test(new URL(home.url).pathname)) throw new GuardError('network', 'This shop is behind a password, so there is nothing public to inspect.');
  if (home.status === 403 || home.status === 429) throw new GuardError('network', 'The site turned our request away, so we stopped there.');
  if (home.status >= 400) throw new GuardError('network', `The home page answered with an error (${home.status}).`);
  if (!/html/i.test(home.headers['content-type'] ?? 'html')) throw new GuardError('network', 'That address is not a web page.');
  const base = new URL(home.url);
  const pages: PageFacts[] = [];
  const addPage = (kind: PageKind, r: FetchResult) => {
    const p: PageFacts = { kind, url: r.url, status: r.status, ttfbMs: Math.round(r.ttfbMs), doc: parsePage(r.body.toString('utf8'), r.url) };
    pages.push(p);
    return p;
  };
  const homePage = addPage('home', home);
  const attempt = async (kind: PageKind, url: string) => {
    if (!robots.allows(new URL(url).pathname)) return void robotsBlocked.push(kind);
    say('pages', `Fetching the ${kind} page`);
    try {
      const r = await get(url);
      if (r.status === 200) return addPage(kind, r);
    } catch (e) {
      if (!(e instanceof GuardError)) throw e;
    }
  };

  say('pages', 'Reading the public product list');
  let products: RawProduct[] = [];
  if (robots.allows('/products.json')) {
    try {
      const r = await get(new URL('/products.json?limit=30', base).href, 8_000_000);
      if (r.status === 200) products = cleanProducts(JSON.parse(r.body.toString('utf8')).products);
    } catch { /* not every shop exposes it */ }
  } else robotsBlocked.push('products.json');

  const sameHost = (l: { href: string }) => { try { return new URL(l.href).host === base.host; } catch { return false; } };
  const pathOf = (l: { href: string }) => new URL(l.href).pathname;
  const collectionLink = homePage.doc.links.filter(sameHost).find((l) => /\/collections\/[^/]+\/?$/.test(pathOf(l)));
  const collection = await attempt('collection', new URL(collectionLink ? pathOf(collectionLink) : '/collections/all', base).href);
  const linked = [...(collection?.doc.links ?? []), ...homePage.doc.links].filter(sameHost).map(pathOf).filter((p) => /\/products\/[^/]+\/?$/.test(p)).map((p) => p.replace(/^.*(\/products\/[^/]+).*$/, '$1'));
  const known = (handle: string) => products.find((p) => p.handle === decodeURIComponent(handle.split('/').pop()!));
  const chosen = chooseProduct(linked, products);
  const productPage = chosen ? await attempt('product', new URL(chosen, base).href) : undefined;
  if (productPage) {
    const raw = known(new URL(productPage.url).pathname);
    productPage.soldOut = raw?.variants.filter((v) => v.available === false).length ?? 0;
  }
  await attempt('cart', new URL('/cart', base).href);

  let tokens: Tokens | null = null, usedBrowser = false;
  if (opts.browser !== false) {
    say('browser', 'Opening the pages in a browser');
    const renderer = await startRenderer(opts.shotDir);
    if (renderer) {
      usedBrowser = true;
      try {
        const measure = async (p: PageFacts, device: 'phone' | 'desktop') => {
          say('browser', `Measuring the ${p.kind} page on a ${device}`);
          try {
            const r = await renderer.render(p.url, device, `${opts.id}-${p.kind}-${device}.jpg`);
            p[device] = r.view;
            if (device === 'phone') p.doc = withRendered(p.doc, parsePage(r.html, p.url), r.widgetText);
            if (device === 'phone' && (p.kind === 'product' || !tokens)) tokens = r.tokens;
          } catch (e) {
            say('browser', `The ${p.kind} page could not be measured on a ${device}`);
            if (process.env.DEBUG) console.error(e);
          }
        };
        // Phones one at a time, because two pages at once would slow each other down and spoil the timings.
        for (const p of pages) await measure(p, 'phone');
        await Promise.all(pages.filter((p) => p.kind === 'home' || p.kind === 'product').map((p) => measure(p, 'desktop')));
      } finally {
        await renderer.close();
      }
    }
  }

  say('rules', 'Checking what we found');
  const signals = [...new Set([...pages.flatMap((p) => p.doc.signals), ...(products.length ? ['Public product list at /products.json'] : []), ...(/shopify/i.test(home.headers['powered-by'] ?? '') || home.headers['x-shopid'] ? ['Shopify response headers'] : [])])];
  const theme = pages.find((p) => p.doc.themeName)?.doc;
  const facts: Facts = {
    host: base.hostname, url: base.href, isShopify: signals.length >= 2, signals, theme: theme ? { name: theme.themeName!, version: theme.themeVersion } : null, pages, productsJson: products.length > 0, robotsBlocked,
    browser: usedBrowser && pages.some((p) => p.phone), reviewsKnown: products.some((p) => p.rating && productPage?.url.endsWith(`/${p.handle}`)),
  };
  const { findings, passed, skipped } = runRules(facts);
  const currency = pages.find((p) => p.doc.currency)?.doc.currency ?? 'USD';
  const shot = (v?: { shot: string; width: number; height: number }): Shot | null => (v ? { file: v.shot, w: v.width, h: v.height } : null);
  const sum = (p: PageFacts, type: string) => p.phone!.resources.filter((r) => r.type === type).reduce((n, r) => n + r.bytes, 0);
  const apps = new Map<string, { bytes: number; files: number }>();
  for (const r of productPage?.phone?.resources ?? homePage.phone?.resources ?? []) if (r.app) { const a = apps.get(r.app) ?? { bytes: 0, files: 0 }; a.bytes += r.bytes; a.files++; apps.set(r.app, a); }
  return {
    url: base.href, host: base.hostname, findings, passed, skipped, theme: facts.theme, isShopify: facts.isShopify, signals, browser: facts.browser, robotsBlocked, requests,
    pages: pages.map((p) => ({ kind: p.kind, url: p.url, title: p.doc.title, ttfbMs: p.ttfbMs, phone: shot(p.phone), desktop: shot(p.desktop) })),
    metrics: pages.filter((p) => p.phone).map((p) => ({ page: p.kind, lcpMs: p.phone!.lcpMs, cls: p.phone!.cls, longTaskMs: p.phone!.longTaskMs, transferBytes: p.phone!.transferBytes, requests: p.phone!.resources.length, scriptBytes: sum(p, 'script'), imageBytes: sum(p, 'image') })),
    apps: [...apps].map(([name, a]) => ({ name, ...a })).sort((a, b) => b.bytes - a.bytes),
    profile: { name: shopName(homePage.doc.title, base.hostname), currency, moneyFormat: MONEY[currency] ?? `{{amount}} ${currency}`, products, tokens: tokens ?? DEFAULT_TOKENS },
  };
}

/**
 * The product page to judge: a normal thing that is posted, in stock, with
 * pictures and a choice to make. Gift cards and add-ons follow other rules, so
 * judging a shop by one would be unfair.
 */
export function chooseProduct(linked: string[], products: RawProduct[]): string | undefined {
  const odd = /gift[\s_-]*card|e-?gift|voucher|gutschein|geschenk|carte[\s-]cadeau|tarjeta[\s-]regalo|donation|insurance|(shipping|package|order)[\s-]protection|warranty|digital|download|e-?book|sample|swatch|subscription/i;
  const byHandle = new Map(products.map((p) => [p.handle, p]));
  const paths = [...new Set([...linked, ...products.map((p) => `/products/${p.handle}`)])];
  const score = (path: string, i: number) => {
    const handle = path.split('/').pop()!, p = byHandle.get(handle);
    let s = -i / 1000 + (i < linked.length ? 2 : 0);
    if (odd.test(`${handle} ${p?.title ?? ''} ${p?.product_type ?? ''}`)) s -= 20;
    if (p) s += (p.variants.some((v) => v.available !== false) ? 4 : 0) + (p.variants.length > 1 ? 2 : 0) + (p.images.length > 1 ? 1 : 0);
    return s;
  };
  return paths.map((path, i) => ({ path, s: score(path, i) })).sort((a, b) => b.s - a.s)[0]?.path;
}

const shopName = (title: string, host: string) => {
  const parts = title.split(/\s+[|–—-]\s+/).map((s) => s.trim()).filter(Boolean);
  const root = host.replace(/^www\./, '').split('.')[0].replace(/[^a-z0-9]/gi, '').toLowerCase();
  const squash = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
  return parts.find((p) => squash(p) && (root.includes(squash(p)) || squash(p).includes(root))) ?? root.charAt(0).toUpperCase() + root.slice(1);
};

/** products.json comes from a stranger: keep known fields, cap lengths, drop anything that is not the expected type. */
export function cleanProducts(input: unknown): RawProduct[] {
  if (!Array.isArray(input)) return [];
  const s = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const price = (v: unknown) => (/^\d{1,9}(\.\d{1,3})?$/.test(String(v ?? '')) ? String(v) : null);
  const img = (i: any) => { const src = s(i?.src, 600); return /^https?:\/\//.test(src) ? { id: num(i.id), src, width: num(i.width) || 1200, height: num(i.height) || 1200, alt: typeof i.alt === 'string' ? i.alt.slice(0, 300) : null, position: num(i.position) || 1, variant_ids: Array.isArray(i.variant_ids) ? i.variant_ids.filter((x: unknown) => typeof x === 'number') : [] } : null; };
  return input.slice(0, 30).flatMap((p: any): RawProduct[] => {
    if (!p || typeof p !== 'object' || !/^[\p{L}\p{N}_%.-]{1,255}$/u.test(String(p.handle))) return [];
    const variants = (Array.isArray(p.variants) ? p.variants : []).slice(0, 60).flatMap((v: any) => (price(v?.price) ? [{ id: num(v.id), title: s(v.title, 200), price: price(v.price)!, compare_at_price: price(v.compare_at_price), available: v.available !== false, sku: s(v.sku, 100), option1: v.option1 == null ? null : s(v.option1, 120), option2: v.option2 == null ? null : s(v.option2, 120), option3: v.option3 == null ? null : s(v.option3, 120), grams: num(v.grams) }] : []));
    if (!variants.length) return [];
    return [{ id: num(p.id), title: s(p.title, 300), handle: String(p.handle), body_html: `<p>${s(p.body_html, 20_000).replace(/<[^>]*>/g, ' ').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 600)}</p>`, vendor: s(p.vendor, 200), product_type: s(p.product_type, 200), tags: [], variants, images: (Array.isArray(p.images) ? p.images : []).slice(0, 10).map(img).filter((i: unknown): i is NonNullable<ReturnType<typeof img>> => !!i), options: (Array.isArray(p.options) ? p.options : []).slice(0, 3).map((o: any) => ({ name: s(o?.name, 100), values: (Array.isArray(o?.values) ? o.values : []).slice(0, 100).map((v: unknown) => s(v, 120)) })) }];
  });
}
