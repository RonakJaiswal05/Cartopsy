/**
 * One inspection, start to finish. Around twenty page requests, one at a time,
 * spaced out, and only where robots.txt allows.
 */
import { guardedFetch, GuardError, isDemoHost, parsePublicUrl, type FetchResult } from '../net/guard.ts';
import { parseRobots, type RobotsRules } from '../net/robots.ts';
import type { RawProduct } from '../liquid/objects.ts';
import { withRendered } from './parse.ts';
import { choosePages, sells, sitemapUrls, type Reading, type ReadKind, type ReadPage } from './survey.ts';
import { startAnalyst } from './analyst.ts';
import { startRenderer } from './render.ts';
import type { Facts, Finding, PageFacts, PageKind, Tokens } from './types.ts';

export interface StoreProfile { name: string; currency: string; moneyFormat: string; products: RawProduct[]; tokens: Tokens }
export interface Inspection {
  url: string; host: string; findings: Finding[]; passed: { id: string; title: string; area: string }[]; skipped: string[];
  theme: Facts['theme']; isShopify: boolean; signals: string[]; browser: boolean; robotsBlocked: string[]; requests: number;
  pages: { kind: PageKind; url: string; title: string; ttfbMs: number; phone: Shot | null; desktop: Shot | null }[];
  metrics: { page: PageKind; lcpMs: number | null; cls: number; longTaskMs: number; transferBytes: number; requests: number; scriptBytes: number; imageBytes: number }[];
  apps: { name: string; bytes: number; files: number }[]; profile: StoreProfile;
  /** Every page that was read, in the order the audit numbers them. Inspections from before the audit have none. */
  read?: { n: number; kind: ReadKind; url: string; title: string; words: number }[]; left?: number;
}
/** `reading` is what Claude gets. It is large, so it is stored apart from the result. */
export type Inspected = Inspection & { reading: Reading };
export interface Shot { file: string; w: number; h: number }
export type Progress = (step: string, detail?: string) => void;

const DEFAULT_TOKENS: Tokens = { background: '#ffffff', text: '#1f1f1f', button: '#1f1f1f', buttonText: '#ffffff', accent: '#1f1f1f', headingFont: 'sans-serif', bodyFont: 'sans-serif', radius: 4 };
const MONEY: Record<string, string> = { GBP: '£{{amount}}', EUR: '€{{amount_with_comma_separator}}', USD: '${{amount}}', CAD: '${{amount}}', AUD: '${{amount}}', NZD: '${{amount}}', INR: '₹{{amount}}', JPY: '¥{{amount_no_decimals}}', SEK: '{{amount_with_space_separator}} kr', DKK: '{{amount_with_comma_separator}} kr', NOK: '{{amount_with_space_separator}} kr', CHF: 'CHF {{amount}}', PLN: '{{amount_with_space_separator}} zł' };
/** These were read inside the shop's own page, which can answer whatever it likes. */
const cleanTokens = (t: Tokens): Tokens => Object.fromEntries(Object.entries(DEFAULT_TOKENS).map(([k, or]) => { const v = t?.[k as keyof Tokens]; return [k, typeof or === 'number' ? (typeof v === 'number' && v >= 0 && v < 200 ? v : or) : typeof v === 'string' && /^[\w #(),.%'"/-]{1,120}$/.test(v) ? v : or]; })) as unknown as Tokens;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface InspectOptions { shotDir: string; id: string; progress?: Progress; browser?: boolean; limitMs?: number; /** How long to spend on the rest of the shop. 0 reads only the four main pages. */ readMs?: number }
interface Stops { over: boolean; list: (() => unknown)[]; endsAt: number }

/** Whatever a shop does, an inspection ends: its browser and its worker are stopped when the time is up. */
export async function inspect(input: string, opts: InspectOptions): Promise<Inspected> {
  const limitMs = opts.limitMs ?? 240_000;
  const stops: Stops = { over: false, list: [], endsAt: Date.now() + limitMs };
  let timer: NodeJS.Timeout | undefined;
  const work = run(input, opts, stops);
  work.catch(() => {});
  try {
    return await Promise.race([work, new Promise<never>((_, no) => { timer = setTimeout(() => no(new GuardError('timeout', 'The inspection took too long, so we stopped it.')), limitMs); })]);
  } finally {
    clearTimeout(timer);
    stops.over = true;
    for (const stop of stops.list) void stop();
  }
}

async function run(input: string, opts: InspectOptions, stops: Stops): Promise<Inspected> {
  const analyst = startAnalyst();
  stops.list.push(analyst.stop);
  const say = opts.progress ?? (() => {});
  let start = parsePublicUrl(/^https?:\/\//i.test(input) ? input : `${/\.test(\/|$)/.test(input) ? 'http' : 'https'}://${input}`);
  const demo = isDemoHost(start.hostname);
  if (demo) start.protocol = 'http:';
  let requests = 0, robots: RobotsRules = parseRobots(''), last = 0;
  const robotsBlocked: string[] = [];

  const get = async (url: string, maxBytes = 5_000_000): Promise<FetchResult> => {
    const wait = (demo ? 0 : Math.max(400, robots.crawlDelayMs)) - (Date.now() - last);
    if (wait > 0) await pause(wait);
    if (stops.over) throw new Error('The inspection is over');
    requests++;
    try {
      return await guardedFetch(url, { maxBytes, allow: (u) => robots.allows(u.pathname + u.search) });
    } finally {
      last = Date.now();
    }
  };

  say('robots', 'Reading robots.txt');
  const readRobots = async () => {
    const robotsFile = await guardedFetch(new URL('/robots.txt', start).href, { maxBytes: 600_000, timeoutMs: 10_000 }).catch((e: GuardError) => {
      if (e.code === 'blocked_address' || e.code === 'dns' || e.code === 'bad_url') throw e;
      return null;
    });
    requests++;
    robots = parseRobots(robotsFile?.status === 200 ? robotsFile.body.toString('utf8') : '');
  };
  await readRobots();

  say('pages', 'Fetching the home page');
  let home = await get(new URL('/', start).href);
  // An address may lead to another one, as shop.com does to www.shop.com. That one has its own rules, and we start at its front door: otherwise anybody could have an odd page of somebody else's shop shown as its home page.
  for (let moves = 0; new URL(home.url).host !== start.host; moves++) {
    if (moves === 2) throw new GuardError('network', 'This address keeps sending us somewhere else.');
    start = new URL('/', home.url);
    if (!demo && isDemoHost(start.hostname)) throw new GuardError('network', 'This address leads to a practice shop.');
    await readRobots();
    if (home.url !== start.href || !robots.allows('/')) home = await get(start.href);
  }
  if (home.status === 401 || /\/password$/.test(new URL(home.url).pathname)) throw new GuardError('network', 'This shop is behind a password, so there is nothing public to inspect.');
  if (home.status === 403 || home.status === 429) throw new GuardError('network', 'The site turned our request away, so we stopped there.');
  if (home.status >= 400) throw new GuardError('network', `The home page answered with an error (${home.status}).`);
  if (!/html/i.test(home.headers['content-type'] ?? 'html')) throw new GuardError('network', 'That address is not a web page.');
  const base = new URL(home.url);
  const pages: PageFacts[] = [];
  const addPage = async (kind: PageKind, r: FetchResult) => {
    const p: PageFacts = { kind, url: r.url, status: r.status, ttfbMs: Math.round(r.ttfbMs), doc: await analyst.parse(r.body.toString('utf8'), r.url) };
    pages.push(p);
    return p;
  };
  const sameHost = (l: { href: string }) => { try { return new URL(l.href).host === base.host; } catch { return false; } };
  const homePage = await addPage('home', home);
  const attempt = async (kind: PageKind, url: string) => {
    if (!robots.allows(new URL(url).pathname)) return void robotsBlocked.push(kind);
    say('pages', `Fetching the ${kind} page`);
    try {
      const r = await get(url);
      if (r.status === 200 && sameHost({ href: r.url })) return await addPage(kind, r);
    } catch (e) {
      if (!(e instanceof GuardError)) throw e;
    }
  };

  say('pages', 'Reading the public product list');
  let products: RawProduct[] = [];
  if (robots.allows('/products.json')) {
    try {
      const r = await get(new URL('/products.json?limit=30', base).href, 8_000_000);
      if (r.status === 200) products = await analyst.products(r.body.toString('utf8'));
    } catch { /* not every shop exposes it */ }
  } else robotsBlocked.push('products.json');

  /** Two slashes at the start would make it the name of another site. */
  const pathOf = (l: { href: string }) => new URL(l.href).pathname.replace(/^\/{2,}/, '/');
  const collectionLink = homePage.doc.links.filter(sameHost).find((l) => /\/collections\/[^/]+\/?$/.test(pathOf(l)));
  const collection = await attempt('collection', new URL(collectionLink ? pathOf(collectionLink) : '/collections/all', base).href);
  const linked = [...(collection?.doc.links ?? []), ...homePage.doc.links].filter(sameHost).map(pathOf).filter((p) => /\/products\/[^/]+\/?$/.test(p)).map((p) => p.replace(/^.*(\/products\/[^/]+).*$/, '$1'));
  const known = (path: string) => { const raw = path.split('/').pop()!; let handle = raw; try { handle = decodeURIComponent(raw); } catch { /* a link with a stray % */ } return products.find((p) => p.handle === handle); };
  const about = `${homePage.doc.title} ${base.hostname.replace(/\.[^.]+$/, '')}`;
  const chosen = chooseProduct(linked, products, about);
  const productPage = chosen ? await attempt('product', new URL(chosen, base).href) : undefined;
  if (productPage) {
    const raw = known(new URL(productPage.url).pathname);
    productPage.soldOut = raw?.variants.filter((v) => v.available === false).length ?? 0;
  }
  await attempt('cart', new URL('/cart', base).href);

  // The rest of the shop, as text. Measuring starts afterwards, so nothing here slows a page down.
  const extra: { kind: ReadKind; url: string; title: string; description: string | null; text: string }[] = [];
  const links = pages.flatMap((p) => p.doc.links).filter(sameHost).map((l) => ({ path: pathOf(l), text: l.text }));
  const readUntil = Math.min(Date.now() + (opts.readMs ?? 45_000), stops.endsAt - 90_000);
  if (opts.readMs !== 0) {
    say('read', 'Looking for the rest of the shop');
    const map = new URL('/sitemap.xml', base).href;
    if (robots.allows('/sitemap.xml')) {
      try {
        const r = await get(map, 2_000_000);
        const urls = r.status === 200 ? sitemapUrls(r.body.toString('utf8')) : [];
        // Shopify's sitemap is a list of sitemaps. The one with pages is small and has what the menus leave out.
        const inside = urls.find((u) => /sitemap_pages_/.test(u) && sameHost({ href: u }));
        const inner = inside ? await get(inside, 2_000_000) : null;
        for (const u of [...urls, ...(inner?.status === 200 ? sitemapUrls(inner.body.toString('utf8')) : [])]) if (sameHost({ href: u }) && !/\.xml/.test(u)) links.push({ path: pathOf({ href: u }), text: '' });
      } catch (e) { if (!(e instanceof GuardError)) throw e; }
    }
  }
  const { chosen: more, found } = opts.readMs === 0 ? { chosen: [], found: 0 } : choosePages(links, products, pages.map((p) => new URL(p.url).pathname), about);
  for (const c of more) {
    if (Date.now() > readUntil) break;
    if (!robots.allows(c.path)) continue;
    say('read', `Reading ${c.path}`);
    try {
      const r = await get(new URL(c.path, base).href, 3_000_000);
      if (r.status !== 200 || !sameHost({ href: r.url }) || !/html/i.test(r.headers['content-type'] ?? 'html')) continue;
      const doc = await analyst.parse(r.body.toString('utf8'), r.url);
      if (doc.mainText.length > 40) extra.push({ kind: c.kind, url: r.url, title: doc.title, description: doc.description, text: doc.mainText });
    } catch (e) { if (!(e instanceof GuardError)) throw e; } // one page we could not read
  }

  let tokens: Tokens | null = null, usedBrowser = false;
  if (opts.browser !== false) {
    say('browser', 'Opening the pages in a browser');
    const renderer = await startRenderer(opts.shotDir);
    if (renderer) {
      usedBrowser = true;
      stops.list.push(renderer.close);
      try {
        const measure = async (p: PageFacts, device: 'phone' | 'desktop') => {
          // Leave time to judge what we have. A page that hangs costs its own measurements, not the report.
          const left = stops.endsAt - Date.now() - 15_000;
          if (left < 5000 || renderer.hung > 1) return;
          say('browser', `Measuring the ${p.kind} page on a ${device}`);
          try {
            const r = await renderer.render(p.url, device, `${opts.id}-${p.kind}-${device}.jpg`, Math.min(45_000, left));
            p[device] = r.view;
            if (device === 'phone') p.doc = withRendered(p.doc, await analyst.parse(r.html, p.url), r.widgetText);
            if (device === 'phone' && (p.kind === 'product' || !tokens)) tokens = cleanTokens(r.tokens);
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
    host: base.hostname, url: `${base.origin}${base.pathname}`, isShopify: signals.length >= 2, signals, theme: theme ? { name: theme.themeName!, version: theme.themeVersion } : null, pages, productsJson: products.length > 0, robotsBlocked,
    browser: usedBrowser && pages.some((p) => p.phone), reviewsKnown: products.some((p) => p.rating && productPage?.url.endsWith(`/${p.handle}`)),
  };
  const { findings, passed, skipped } = await analyst.judge(facts);
  const reading: Reading = {
    left: Math.max(0, found - extra.length),
    pages: [
      ...pages.map((p) => ({ kind: p.kind as ReadKind, url: p.url, title: p.doc.title, description: p.doc.description, text: (p.kind === 'home' ? p.doc.text : p.doc.mainText), spots: p.phone?.texts ?? [], shot: p.phone ? { file: p.phone.shot, w: p.phone.width, h: p.phone.height } : null, views: [...(p.phone?.views ?? []), ...(p.desktop?.views ?? [])] })),
      ...extra.map((e) => ({ ...e, spots: [], shot: null, views: [] })),
    ].map((p, i): ReadPage => ({ n: i + 1, ...p })),
  };
  const currency = pages.find((p) => p.doc.currency)?.doc.currency ?? 'USD';
  const shot = (v?: { shot: string; width: number; height: number }): Shot | null => (v ? { file: v.shot, w: v.width, h: v.height } : null);
  const sum = (p: PageFacts, type: string) => p.phone!.resources.filter((r) => r.type === type).reduce((n, r) => n + r.bytes, 0);
  const apps = new Map<string, { bytes: number; files: number }>();
  for (const r of productPage?.phone?.resources ?? homePage.phone?.resources ?? []) if (r.app) { const a = apps.get(r.app) ?? { bytes: 0, files: 0 }; a.bytes += r.bytes; a.files++; apps.set(r.app, a); }
  return {
    url: `${base.origin}${base.pathname}`, host: base.hostname, findings, passed, skipped, theme: facts.theme, isShopify: facts.isShopify, signals, browser: facts.browser, robotsBlocked, requests,
    pages: pages.map((p) => ({ kind: p.kind, url: p.url, title: p.doc.title, ttfbMs: p.ttfbMs, phone: shot(p.phone), desktop: shot(p.desktop) })),
    metrics: pages.filter((p) => p.phone).map((p) => ({ page: p.kind, lcpMs: p.phone!.lcpMs, cls: p.phone!.cls, longTaskMs: p.phone!.longTaskMs, transferBytes: p.phone!.transferBytes, requests: p.phone!.resources.length, scriptBytes: sum(p, 'script'), imageBytes: sum(p, 'image') })),
    apps: [...apps].map(([name, a]) => ({ name, ...a })).sort((a, b) => b.bytes - a.bytes),
    profile: { name: shopName(homePage.doc.title, base.hostname), currency, moneyFormat: MONEY[currency] ?? `{{amount}} ${currency}`, products, tokens: tokens ?? DEFAULT_TOKENS },
    read: reading.pages.map((p) => ({ n: p.n, kind: p.kind, url: p.url, title: p.title, words: p.text.split(' ').length })), left: reading.left, reading,
  };
}

/**
 * The product page to judge: a normal thing that is posted, in stock, with
 * pictures and a choice to make. Gift cards and add-ons follow other rules, so
 * judging a shop by one would be unfair.
 */
export function chooseProduct(linked: string[], products: RawProduct[], about = ''): string | undefined {
  const odd = /gift[\s_-]*card|e-?gift|voucher|gutschein|geschenk|carte[\s-]cadeau|tarjeta[\s-]regalo|donation|insurance|(shipping|package|order)[\s-]protection|warranty|digital|download|e-?book|sample|swatch|subscription/i;
  const byHandle = new Map(products.map((p) => [p.handle, p]));
  const paths = [...new Set([...linked, ...products.map((p) => `/products/${p.handle}`)])];
  const { main, sure } = sells(products, about);
  const score = (path: string, i: number) => {
    const handle = path.split('/').pop()!, p = byHandle.get(handle);
    let s = -Math.min(i, 30) / 10 + (i < linked.length ? 2 : 0);
    // The public list is short, so a product from the shop window that is not on it is most likely fine.
    if (!p && i < linked.length) s += 5;
    if (main(path)) s += sure ? 4 : 1;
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

export { cleanProducts } from './products.ts';
