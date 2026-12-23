/** The public face: heads, text without scripts, structured data, the files for robots, and the facts the texts state. */
import { load } from 'cheerio';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'parse5';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { Router } from 'wouter';
import { BRAND } from '../src/brand.ts';
import { rules } from '../src/inspect/rank.ts';
import { parseRobots } from '../src/net/robots.ts';
import { FREE_A_DAY, FREE_FIXES, QUESTIONS, type Pack } from '../src/plans/types.ts';
import { createApp } from '../src/server/app.ts';
import { openDb } from '../src/server/db.ts';
import { safely, staticFiles } from '../src/server/http.ts';
import { AI_AGENTS, DISALLOW, ownerVia, site, STATED, type SiteOptions } from '../src/server/site.ts';
import { literal, pieces, plain, type Block, type Page } from '../src/server/site/content.ts';
import { blockHtml, inline, scriptJson } from '../src/server/site/render.ts';
import { Blocks } from '../src/web/Text.tsx';

const ORIGIN = 'https://shopcheck.example', dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
// Prices nobody would guess, to show that they come from what is passed in.
const PACKS: Pack[] = [{ id: 'starter', name: 'Starter', price: 1350, credits: 6, features: ['compare', 'studio'], watches: 1 }, { id: 'agency', name: 'Agency', price: 4700, credits: 25, features: ['compare', 'studio', 'tests', 'reports', 'clients'], watches: 10 }];
const OWNER = { LEGAL_NAME: 'Example Shopworks Ltd', LEGAL_ADDRESS: '1 High Street, Leeds', LEGAL_COUNTRY: 'England and Wales', REFUND_DAYS: '14', CONTACT_EMAIL: 'hello@shopcheck.example' };
const TEMPLATE = '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1">\n    <title>Old title</title>\n    <meta name="description" content="Old description">\n    <meta name="theme-color" content="#123456">\n    <link rel="icon" href="/icon.svg" type="image/svg+xml">\n    <script type="module" crossorigin src="/assets/index-abc.js"></script>\n    <link rel="stylesheet" crossorigin href="/assets/index-abc.css">\n  </head>\n  <body>\n    <div id="root"></div>\n  </body>\n</html>\n';
const make = (o: Partial<SiteOptions> = {}) => site({ origin: ORIGIN, plans: () => ({ packs: PACKS, currency: 'EUR', payments: 'stripe' }), env: OWNER, ...o });
const ask = (path: string, headers: Record<string, string> = {}) => ({ method: 'GET', url: path, headers: { 'user-agent': 'Mozilla/5.0 Firefox/140.0', ...headers } }) as unknown as http.IncomingMessage;
const page = (s: ReturnType<typeof site>, path: string) => { const r = s.shell(ask(path), path, TEMPLATE); if ('redirect' in r) throw new Error(`redirect to ${r.redirect}`); return { ...r, $: load(r.html) }; };
/** With the owner's details given. */
const PUBLIC = ['/', '/plans', '/checks', '/how-it-works', '/faq', '/contact'];
/** These keep gaps that only a lawyer's wording can fill, in src/server/site/content.ts. Until then they can be read but are not offered to search engines. */
const OPEN = ['/privacy', '/terms', '/refunds'];
const PAGES = [...PUBLIC, ...OPEN];
const PRIVATE = ['/i/abc123', '/r/tok-en_1', '/c/portaltoken', '/compare/a/b', '/versus', '/versus/a/b', '/studio', '/studio/sw-faq', '/tests', '/tests/key-1', '/plans/done', '/sales', '/clients', '/clients/abc', '/watching', '/login'];
const sentences = (text: string) => plain(text).replace(/robots\.txt|\.liquid|security\.txt/g, 'file').split(/(?<=[.?!])\s+(?=[A-Z`"'(])/).filter(Boolean);
const textPage = (s: ReturnType<typeof site>, slug: string) => s.pages().find((p) => p.slug === slug)!;
const questions = (p: Page) => p.blocks.flatMap((b) => (b.t === 'qa' ? b.items : []));
const all = (v: unknown): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(all) : []);

/** Starts the site the way index.ts does, in front of a folder of built files. */
async function serve(o: Partial<SiteOptions> = {}, files: Record<string, string | Buffer> = {}) {
  const dist = mkdtempSync(join(tmpdir(), 'sw-site-'));
  dirs.push(dist);
  for (const [name, body] of Object.entries({ 'index.html': TEMPLATE, 'assets/index-abc.js': '1', ...files })) { mkdirSync(join(dist, name, '..'), { recursive: true }); writeFileSync(join(dist, name), body); }
  const web = make({ assets: dist, ...o }), files_ = staticFiles(dist, web.shell);
  const server = http.createServer(safely((req, res) => { if (req.url === '/breaks') throw new Error('on purpose'); if (web.answer(req, res)) return; if (req.url?.startsWith('/api/')) return void res.writeHead(200, { 'content-type': 'application/json' }).end('{}'); return files_(req, res); }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { web, dist, get: (path: string, init: RequestInit = {}) => fetch(base + path, { redirect: 'manual', ...init }), close: () => new Promise((r) => server.close(r)) };
}

describe('the head of every public page', () => {
  const s = make();
  it.each(PUBLIC)('%s has a title, a description, a canonical address, previews and may be indexed', (path) => {
    const { status, $, headers } = page(s, path);
    expect(status).toBe(200); expect(headers['x-robots-tag']).toBeUndefined();
    expect($('title')).toHaveLength(1); expect($('meta[name="description"]')).toHaveLength(1); expect($('link[rel="canonical"]')).toHaveLength(1);
    const title = $('title').text(), description = $('meta[name="description"]').attr('content')!;
    expect(title).toContain(BRAND.name); expect(title.length).toBeLessThanOrEqual(65); expect(title).not.toBe('Old title');
    expect(description.length).toBeGreaterThan(70); expect(description.length).toBeLessThanOrEqual(165);
    expect($('link[rel="canonical"]').attr('href')).toBe(ORIGIN + path);
    expect($('meta[name="robots"]').attr('content')).toMatch(/^index, follow/);
    expect($('meta[property="og:title"]').attr('content')).toBe(title); expect($('meta[property="og:description"]').attr('content')).toBe(description);
    expect($('meta[property="og:url"]').attr('content')).toBe(ORIGIN + path); expect($('meta[property="og:type"]').attr('content')).toBe('website');
    expect($('meta[property="og:image"]').attr('content')).toBe(`${ORIGIN}/brand/social.png`); expect($('meta[property="og:image:alt"]').attr('content')).toBeTruthy();
    expect($('meta[name="twitter:card"]').attr('content')).toBe('summary_large_image'); expect($('meta[name="twitter:image"]').attr('content')).toBe(`${ORIGIN}/brand/social.png`);
    // What the built page brought stays once, and what it lacked is added.
    expect($('meta[name="theme-color"]')).toHaveLength(1); expect($('link[rel="icon"]')).toHaveLength(1); expect($('link[rel="manifest"]').attr('href')).toBe('/site.webmanifest');
    expect($('script[type="module"]').attr('src')).toBe('/assets/index-abc.js');
  });
  it('gives every public page its own title and description', () => {
    const seen = PUBLIC.map((p) => page(s, p).$).map(($) => [$('title').text(), $('meta[name="description"]').attr('content')]);
    expect(new Set(seen.map((x) => x[0])).size).toBe(PUBLIC.length); expect(new Set(seen.map((x) => x[1])).size).toBe(PUBLIC.length);
  });
  it.each(PRIVATE)('%s is the app, and is kept out of search results', (path) => {
    const { status, $, headers } = page(s, path);
    expect(status).toBe(200); expect(headers['x-robots-tag']).toBe('noindex');
    expect($('meta[name="robots"]').attr('content')).toBe('noindex, nofollow');
    expect($('link[rel="canonical"]')).toHaveLength(0); expect($('script[type="application/ld+json"]')).toHaveLength(0); expect($('meta[property="og:url"]')).toHaveLength(0);
    expect($('#root').children()).toHaveLength(0);
    expect($('title').text()).toBe(BRAND.name);
  });
  it.each(['/nothing', '/faq/more', '/i', '/i/a/b', '/wp-login.php/x', '/Faq', '/plans/other'])('%s is not a page: 404, with the app so a person still gets somewhere', (path) => {
    const { status, $, headers } = page(s, path);
    expect(status).toBe(404); expect(headers['x-robots-tag']).toBe('noindex'); expect($('meta[name="robots"]').attr('content')).toBe('noindex, nofollow');
    expect($('#root h1').text()).toBe('Nothing here'); expect($('#root a[href="/"]').length).toBeGreaterThan(0); expect($('script[type="module"]')).toHaveLength(1);
  });
  it('has one address for one page', () => {
    expect(s.shell(ask('/faq/?a=1'), '/faq/', TEMPLATE)).toEqual({ redirect: '/faq?a=1' });
    expect(s.shell(ask('/i/abc/'), '/i/abc/', TEMPLATE)).toEqual({ redirect: '/i/abc' });
    expect((s.shell(ask('/nothing/'), '/nothing/', TEMPLATE) as { status: number }).status).toBe(404);
    // A question mark changes nothing about what the page is called.
    expect(load((s.shell(ask('/faq?utm_source=x'), '/faq', TEMPLATE) as { html: string }).html)('link[rel="canonical"]').attr('href')).toBe(`${ORIGIN}/faq`);
  });
  it('keeps legal pages with open gaps out of search results, readable all the same', () => {
    const open = make({ env: {} });
    for (const [x, path] of [...OPEN.map((p) => [s, p] as const), ...[...OPEN, '/contact'].map((p) => [open, p] as const)]) {
      const { status, $, headers } = page(x, path);
      expect(status).toBe(200); expect(headers['x-robots-tag']).toBe('noindex'); expect($('meta[name="robots"]').attr('content')).toBe('noindex, nofollow');
      expect($('#root mark.gap').length).toBeGreaterThan(0); expect($('#root .note').text()).toContain('template');
      expect(x.publicPaths()).not.toContain(path);
      expect($('link[rel="canonical"]').attr('href')).toBe(ORIGIN + path); expect($('script[type="application/ld+json"]')).toHaveLength(0);
    }
    expect(page(s, '/contact').$('#root mark.gap')).toHaveLength(0);
    // What the owner gave is used wherever it is asked for.
    for (const path of OPEN) expect(page(s, path).$('#root mark.gap').length).toBeLessThan(page(open, path).$('#root mark.gap').length);
    expect(page(s, '/refunds').$('#root').text()).toContain('within 14 days of paying');
    expect(page(s, '/contact').$('#root').text()).toContain('Example Shopworks Ltd');
  });
  it('offers nothing to search engines on a copy strangers cannot use', async () => {
    const t = await serve({ open: false });
    expect(t.web.publicPaths()).toEqual([]); expect(await (await t.get('/robots.txt')).text()).toMatch(/^# .*\nUser-agent: \*\nDisallow: \/\n$/); expect(await (await t.get('/sitemap.xml')).text()).not.toContain('<loc>'); expect((await t.get('/llms.txt')).status).toBe(404); expect((await t.get('/llms-full.txt')).status).toBe(404);
    for (const path of PAGES) { const r = await t.get(path); expect(r.headers.get('x-robots-tag')).toBe('noindex'); expect(load(await r.text())('meta[name="robots"]').attr('content')).toBe('noindex, nofollow'); }
    await t.close();
  });
  it('adds the search consoles\' proof of ownership to the start page only, and only when it looks like one', () => {
    const v = make({ env: { GOOGLE_SITE_VERIFICATION: 'abcDEF123_-xyz', BING_SITE_VERIFICATION: '"><script>' } });
    expect(page(v, '/').$('meta[name="google-site-verification"]').attr('content')).toBe('abcDEF123_-xyz');
    expect(page(v, '/').$('meta[name="msvalidate.01"]')).toHaveLength(0); expect(page(v, '/faq').$('meta[name="google-site-verification"]')).toHaveLength(0);
  });
  it('uses the icons and the preview picture that exist', async () => {
    const png = Buffer.alloc(40); png.write('\x89PNG\r\n\x1a\n', 'latin1'); png.writeUInt32BE(1200, 16); png.writeUInt32BE(630, 20);
    const t = await serve({}, { 'index.html': TEMPLATE.replace(/\s*<link rel="icon"[^>]*>/, ''), 'brand/social.png': png, 'brand/favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>', 'brand/icon-192.png': png, 'brand/icon-512.png': png, 'brand/apple-touch-icon.png': png });
    const $ = load(await (await t.get('/')).text());
    expect($('meta[property="og:image:width"]').attr('content')).toBe('1200'); expect($('meta[property="og:image:height"]').attr('content')).toBe('630');
    expect($('link[rel="icon"]').map((_, e) => $(e).attr('href')).get()).toEqual(['/brand/favicon.svg', '/brand/icon-192.png']); expect($('link[rel="apple-touch-icon"]').attr('href')).toBe('/brand/apple-touch-icon.png');
    const m = await (await t.get('/site.webmanifest')).json() as { name: string; theme_color: string; icons: { src: string }[] };
    expect(m).toMatchObject({ name: BRAND.name, start_url: '/', theme_color: '#123456' }); expect(m.icons.map((i) => i.src)).toEqual(['/brand/icon-192.png', '/brand/icon-512.png', '/brand/favicon.svg']);
    expect((await t.get('/brand/social.png')).headers.get('content-type')).toBe('image/png');
    await t.close();
  });
});

describe('text that needs no JavaScript', () => {
  const s = make();
  it.each(PAGES)('%s carries its words in the page, once', (path) => {
    const { $ } = page(s, path), root = $('#root');
    expect(root.find('h1')).toHaveLength(1); expect($('h1')).toHaveLength(1); expect(root.find('main')).toHaveLength(1);
    expect(root.text().length).toBeGreaterThan(300);
    expect(root.find('nav a[href="/faq"]').length).toBeGreaterThan(0); expect(root.find('footer a[href="/privacy"]')).toHaveLength(1);
  });
  it.each(['how-it-works', 'faq', 'privacy', 'terms', 'refunds', 'contact'])('%s: the page, the data for React and the JSON address are the same words', async (slug) => {
    const { $ } = page(s, `/${slug}`), p = textPage(s, slug);
    expect($('#root [data-static]').attr('data-static')).toBe('text');
    const sent = JSON.parse($('#site-page').text()) as Page;
    expect(sent).toEqual(p);
    expect($('#site-page').parents('#root')).toHaveLength(0); // React empties the root, and must not take the data with it
    for (const text of all(p.blocks)) if (text.length > 30) expect($('#root').text()).toContain(plain(text));
    const t = await serve(); expect(await (await t.get(`/site/${slug}.json`)).json()).toEqual(p); expect((await t.get('/site/nothing.json')).status).toBe(404); await t.close();
  });
  it('lets the app pages hide their plain version from browsers that run scripts, and only those', () => {
    for (const path of ['/', '/plans', '/checks', '/nothing']) expect(page(s, path).$('#root [data-static]').attr('data-static')).toBe('app');
    expect(page(s, '/').$('style').text()).toContain('@media (scripting:enabled){[data-static=app]{visibility:hidden}}');
    expect(page(s, '/faq').$('#site-page')).toHaveLength(1); expect(page(s, '/').$('#site-page')).toHaveLength(0);
  });
  it('lists every check on /checks and every pack on /plans', () => {
    const checks = page(s, '/checks').$('#root').text();
    for (const r of rules) expect(checks).toContain(r.title);
    const plans = page(s, '/plans').$('#root').text();
    expect(plans).toContain('€13.50'); expect(plans).toContain('€47'); expect(plans).toContain('25 credits'); expect(plans).toContain("Stripe's own page");
  });
  it('draws the same markup in React as on the server', () => {
    for (const p of [...s.pages(), ...make({ env: {} }).pages()]) {
      const react = load(renderToStaticMarkup(createElement(Router, { ssrPath: '/', children: createElement(Blocks, { blocks: p.blocks }) })), null, false).html(), server = load(p.blocks.map(blockHtml).join(''), null, false).html();
      expect(react).toBe(server);
    }
  });
});

describe('the markup', () => {
  const s = make();
  it.each([...PAGES, '/i/abc', '/nothing'])('%s parses without a single error, has unique ids and working links', (path) => {
    const errors: string[] = [], { html, $ } = { ...page(s, path) };
    parse(html, { onParseError: (e) => errors.push(`${e.code} at line ${e.startLine}`) });
    expect(errors).toEqual([]);
    expect(html.startsWith('<!doctype html>')).toBe(true); expect($('html').attr('lang')).toBe('en'); expect($('meta[charset]')).toHaveLength(1);
    const ids = $('[id]').map((_, e) => $(e).attr('id')).get();
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of $('#root a').get()) {
      const href = $(a).attr('href')!, [to, hash] = href.split('#');
      expect($(a).text().trim()).not.toBe('');
      if (href.startsWith('mailto:') || to === '/.well-known/security.txt') continue;
      expect(to === '' || PAGES.includes(to), href).toBe(true);
      if (hash) expect(page(s, to || path).$(`[id="${hash}"]`), href).toHaveLength(1);
    }
    // Headings go down one step at a time.
    let last = 0; for (const h of $('#root h1, #root h2, #root h3').get()) { const n = Number(h.tagName[1]); expect(n - last).toBeLessThanOrEqual(1); last = n; }
  });
});

describe('what the texts say', () => {
  const s = make(), f = s.facts();
  it('has 15 to 25 questions, each answered in two or three plain sentences', () => {
    const qs = questions(textPage(s, 'faq'));
    expect(qs.length).toBeGreaterThanOrEqual(15); expect(qs.length).toBeLessThanOrEqual(25);
    expect(new Set(qs.map((x) => x.id)).size).toBe(qs.length); expect(new Set(qs.map((x) => x.q)).size).toBe(qs.length);
    for (const x of qs) { expect(x.q.endsWith('?'), x.q).toBe(true); expect(sentences(x.a).length, x.a).toBeGreaterThanOrEqual(2); expect(sentences(x.a).length, x.a).toBeLessThanOrEqual(3); expect(plain(x.a).length, x.q).toBeLessThan(420); }
    // Without anything for sale the questions about paying go, and enough remain.
    expect(questions(textPage(make({ plans: () => null }), 'faq')).length).toBeGreaterThanOrEqual(15);
  });
  it('takes every number from the code or the configuration', () => {
    expect(f).toMatchObject({ checks: rules.length, freeADay: FREE_A_DAY, freeFixes: FREE_FIXES, questions: QUESTIONS, bite: 12, currency: 'EUR', provider: 'Stripe' });
    expect(f.areas.reduce((n, a) => n + a.count, 0)).toBe(rules.length); expect(f.sections).toHaveLength(10); expect(f.sections).toContain('questions and answers');
    expect(f.packs!.map((p) => [p.price, p.amount, p.credits, p.each])).toEqual([['€13.50', '13.50', 6, '€2.25'], ['€47', '47.00', 25, '€1.88']]);
    const said = s.pages().flatMap((p) => all(p)).join(' ');
    for (const n of [`${rules.length} checks`, `${FREE_A_DAY} shops a day`, `first ${FREE_FIXES} fixes`, `${QUESTIONS} questions`, '€13.50', '€47', '6 credits', '25 credits', `${STATED.keepDays} days`, `up to ${STATED.pages} pages`]) expect(said, n).toContain(n);
    // The prices the software ships with are not in a single sentence when other ones are configured.
    expect(said).not.toMatch(/\$9\b|\$29\b|€9\b|€29\b/);
  });
  it('agrees with the files where those numbers really live', () => {
    const src = (file: string) => readFileSync(join(import.meta.dirname, '..', file), 'utf8');
    // Visitors' readings are deleted after two weeks, and kept a year after a credit opened them.
    expect(src('src/server/app.ts')).toContain(`Date.now() - ${STATED.keepDays} * 86_400_000, Date.now() - ${STATED.openDays} * 86_400_000`);
    expect(src('src/server/auth.ts')).toContain(`const DAYS = ${STATED.sessionDays}, COOKIE = 'sw_session'`);
    expect(src('src/server/plans.ts')).toContain("const COOKIE = 'sw_wallet'"); expect(src('src/server/plans.ts')).toContain(`cookie(code, ${STATED.codeDays} * 86_400)`);
    expect(src('src/server/plans.ts')).toMatch(/Array\.from\(\{ length: 20 \}/); // an access code has 20 signs
    expect(src('README.md')).toContain(`Up to ${STATED.pages} pages`);
    expect(src('src/inspect/render.ts')).toMatch(/phone: \{ width: 390, height: 844, dpr: 2, mobile: true, cpu: 4,/);
    expect(src('src/server/watch.ts')).toMatch(/WEEK = 7 \* 86_400_000/); expect(src('src/server/watch.ts')).toMatch(/FAILURES = 3\b/);
    expect(src('src/studio/experiment.ts')).toContain('max-age=7776000'); // 90 days
    expect(src('src/inspect/rank.ts')).toContain('100 * (impact / 5) * reach * confidence * (0.6 + 0.4 * extent)');
    // No script, font or picture from anybody else: the policy every page is sent with says so.
    expect(src('src/server/http.ts')).toMatch(/default-src 'self'; script-src 'self';/);
    const cookies = [...new Set(['src/server', 'src/plans', 'src/audit'].flatMap((dir) => [...src(`${dir === 'src/server' ? 'src/server/auth.ts' : dir === 'src/plans' ? 'src/server/plans.ts' : 'src/server/app.ts'}`).matchAll(/COOKIE = '(\w+)'/g)].map((m) => m[1])))];
    expect(cookies.sort()).toEqual(['sw_session', 'sw_wallet']);
    const privacy = all(textPage(s, 'privacy')).join(' ');
    for (const c of ['sw_session', 'sw_wallet', '_sw_v', '_sw_t']) expect(privacy).toContain(c);
  });
  it('says the same about counting visits as the server does', () => {
    expect(all(textPage(s, 'privacy')).join(' ')).toContain('does not count visits');
    expect(all(textPage(make({ db: openDb(':memory:'), env: { ...OWNER, ANALYTICS: '1' } }), 'privacy')).join(' ')).toContain('stores only the day, the kind of page and the website a visitor came from');
  });
  it('claims no customers, reviews, ratings or awards', () => {
    const said = [...s.pages().flatMap((p) => all(p)), ...PUBLIC.map((p) => page(s, p).html)].join(' ');
    expect(said).not.toMatch(/aggregateRating|"review"|testimonial|trusted by|award|\d+[,.]?\d*\+? (customers|shops audited|users|merchants)|★|stars/i);
  });
  it('writes text from outside as text', () => {
    expect(inline('[x](javascript:alert(1)) [y](//evil.example) [z](/ok) <b>')).toBe('x) y <a href="/ok">z</a> &lt;b&gt;');
    expect(inline(literal('[a](/b) **c** `d` [[e]] \\'))).toBe('[a](/b) **c** `d` [[e]] \\');
    expect(pieces('a [[b]] c')).toEqual(['a ', { gap: 'b' }, ' c']);
    const bad = make({ env: { LEGAL_NAME: '</script><script>alert(1)</script>[[x]]**y**', LEGAL_ADDRESS: '<img src=x onerror=1>', CONTACT_EMAIL: 'a@b.c"><script>' } });
    for (const path of ['/contact', '/privacy', '/']) { const { html, $ } = page(bad, path); expect(html).not.toContain('<script>alert'); expect(html).not.toContain('<img src=x'); expect($('script').length).toBe(path === '/' ? 2 : 2); expect(JSON.parse($('#site-page').text() || '{}')).toBeTruthy(); }
    expect(page(bad, '/contact').$('#root').text()).toContain('</script><script>alert(1)</script>[[x]]**y**');
    expect(scriptJson({ a: '</script><!--\u2028&' })).toBe('{"a":"\\u003c/script\\u003e\\u003c!--\\u2028\\u0026"}');
  });
});

describe('structured data', () => {
  const s = make();
  type Thing = Record<string, any>;
  const data = (x: ReturnType<typeof site>, path: string): Thing[] => { const $ = page(x, path).$, scripts = $('script[type="application/ld+json"]'); expect(scripts).toHaveLength(1); const g = JSON.parse(scripts.text()) as Thing; expect(g['@context']).toBe('https://schema.org'); return g['@graph']; };
  const of = (things: Thing[], type: string) => things.find((t) => t['@type'] === type);
  /** The properties schema.org defines for the types used here. A property that is not in its list is a mistake. */
  const KNOWN: Record<string, string[]> = {
    Organization: ['name', 'url', 'legalName', 'email', 'logo'], WebSite: ['name', 'url', 'description', 'inLanguage', 'publisher'],
    SoftwareApplication: ['name', 'url', 'description', 'applicationCategory', 'operatingSystem', 'inLanguage', 'image', 'publisher', 'featureList', 'offers'],
    Offer: ['name', 'price', 'priceCurrency', 'description', 'url', 'availability', 'category'], BreadcrumbList: ['itemListElement'], ListItem: ['position', 'name', 'item'],
    WebPage: ['url', 'name', 'description', 'inLanguage', 'dateModified', 'isPartOf'], FAQPage: ['url', 'name', 'description', 'inLanguage', 'dateModified', 'isPartOf', 'mainEntity'], ContactPage: ['url', 'name', 'description', 'inLanguage', 'dateModified', 'isPartOf'],
    Question: ['name', 'url', 'acceptedAnswer'], Answer: ['text'], HowTo: ['name', 'description', 'inLanguage', 'mainEntityOfPage', 'step'], HowToStep: ['position', 'name', 'text', 'url'],
  };
  const check = (t: unknown): void => {
    if (Array.isArray(t)) return t.forEach(check);
    if (!t || typeof t !== 'object') return;
    const thing = t as Thing, type = thing['@type'] as string | undefined;
    if (type) { expect(KNOWN[type], type).toBeTruthy(); for (const k of Object.keys(thing)) if (!k.startsWith('@')) expect(KNOWN[type], `${type}.${k}`).toContain(k); }
    else expect(Object.keys(thing)).toEqual(['@id']);
    for (const v of Object.values(thing)) { check(v); if (typeof v === 'string') expect(v).not.toMatch(/\[\[|\*\*|<[a-z]/); }
  };
  it.each(PUBLIC)('%s has one block that parses and uses only what schema.org defines', (path) => {
    const things = data(s, path);
    check(things);
    for (const t of things) for (const k of ['url', 'item', 'logo', 'image']) if (typeof t[k] === 'string') expect(t[k].startsWith(ORIGIN)).toBe(true);
    if (path !== '/') expect(of(things, 'BreadcrumbList')!.itemListElement.map((i: Thing) => i.item)).toEqual([`${ORIGIN}/`, ORIGIN + path]);
  });
  it('names the organisation and the site on the start page', () => {
    const things = data(s, '/');
    expect(of(things, 'Organization')).toMatchObject({ name: BRAND.name, url: `${ORIGIN}/`, legalName: 'Example Shopworks Ltd' });
    expect(of(things, 'WebSite')!.publisher['@id']).toBe(of(things, 'Organization')!['@id']);
    expect(of(data(make({ env: {} }), '/'), 'Organization')!.legalName).toBeUndefined();
  });
  it('offers what is configured, at the configured price, and nothing that cannot be bought', () => {
    for (const path of ['/', '/plans']) {
      const offers = of(data(s, path), 'SoftwareApplication')!.offers as Thing[];
      expect(offers.map((o) => [o.name, o.price, o.priceCurrency])).toEqual([['Free', '0', 'EUR'], ['Starter', '13.50', 'EUR'], ['Agency', '47.00', 'EUR']]);
      for (const o of offers) { expect(o.price).toMatch(/^\d+(\.\d\d)?$/); expect(o.url).toBe(`${ORIGIN}/plans`); }
    }
    const closed = make({ plans: () => ({ packs: PACKS, currency: 'EUR', payments: null }) });
    expect((of(data(closed, '/'), 'SoftwareApplication')!.offers as Thing[]).map((o) => o.name)).toEqual(['Free']);
    const none = make({ plans: undefined });
    expect((of(data(none, '/'), 'SoftwareApplication')!.offers as Thing[]).map((o) => o.name)).toEqual(['Free']);
    expect(page(none, '/plans').$('meta[name="robots"]').attr('content')).toBe('noindex, nofollow'); expect(none.publicPaths()).not.toContain('/plans');
  });
  it('has every question on /faq, with the answer that is on the page', () => {
    const faq = of(data(s, '/faq'), 'FAQPage')!, qs = questions(textPage(s, 'faq')), $ = page(s, '/faq').$;
    expect(faq.mainEntity).toHaveLength(qs.length);
    for (const [i, q] of (faq.mainEntity as Thing[]).entries()) { expect(q).toMatchObject({ '@type': 'Question', name: plain(qs[i].q) }); expect($(`#${qs[i].id} h3`).text()).toBe(q.name); expect($(`#${qs[i].id} p`).text()).toBe(q.acceptedAnswer.text); }
  });
  it('has the steps on /how-it-works, in order', () => {
    const how = of(data(s, '/how-it-works'), 'HowTo')!, $ = page(s, '/how-it-works').$;
    expect(how.step.map((x: Thing) => x.position)).toEqual(how.step.map((_: Thing, i: number) => i + 1));
    expect(how.step.map((x: Thing) => x.name)).toEqual($('#root .steps h3').map((_, e) => $(e).text()).get());
    expect(how.step.length).toBeGreaterThanOrEqual(5);
  });
});

describe('the files for robots', () => {
  it('lets every robot read the public pages and none the private ones, and names the AI crawlers', async () => {
    const t = await serve(), r = await t.get('/robots.txt'), text = await r.text();
    expect(r.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(text).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
    for (const agent of ['*', 'googlebot', 'bingbot', ...AI_AGENTS.map((a) => a.toLowerCase())]) {
      const rules_ = parseRobots(text, agent);
      for (const p of [...PUBLIC, '/llms.txt', '/llms-full.txt', '/sitemap.xml', '/brand/social.png', '/assets/index-abc.js']) expect(rules_.allows(p), `${agent} ${p}`).toBe(true);
      for (const p of [...PRIVATE, '/api/plans', '/api/visits', '/shots/a-home-phone.jpg', '/collect', '/hooks/stripe', '/r/tok/report.pdf', '/site/faq.json']) expect(rules_.allows(p), `${agent} ${p}`).toBe(false);
    }
    for (const a of AI_AGENTS) expect(text).toContain(`User-agent: ${a}\n`);
    expect(AI_AGENTS).toEqual(expect.arrayContaining(['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Google-Extended']));
    expect(DISALLOW).toContain('/api/');
    await t.close();
  });
  it('lists exactly the public pages in the sitemap', async () => {
    const t = await serve(), r = await t.get('/sitemap.xml'), text = await r.text();
    expect(r.headers.get('content-type')).toBe('application/xml; charset=utf-8');
    expect([...text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).sort()).toEqual(PUBLIC.map((p) => ORIGIN + p).sort());
    expect(text).toMatch(/^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/); expect(text).toMatch(/<lastmod>\d{4}-\d\d-\d\d<\/lastmod>/);
    for (const p of t.web.publicPaths()) expect(page(t.web, p).$('link[rel="canonical"]').attr('href')).toBe(ORIGIN + p);
    await t.close();
    const open = make({ env: {}, plans: () => null });
    expect(open.publicPaths().sort()).toEqual(['/', '/checks', '/faq', '/how-it-works']);
    for (const p of PRIVATE) expect(text).not.toContain(p);
  });
  it('tells a language model what the product is in llms.txt, and everything in llms-full.txt', async () => {
    const t = await serve(), short = await (await t.get('/llms.txt')).text(), full = await (await t.get('/llms-full.txt')).text();
    expect(short.startsWith(`# ${BRAND.name}\n\n> `)).toBe(true);
    for (const p of PUBLIC) expect(short).toContain(`](${ORIGIN}${p})`);
    for (const p of OPEN) { expect(short).not.toContain(`](${ORIGIN}${p})`); expect(full).toContain(`Source: ${ORIGIN}${p}\n`); }
    for (const text of [short, full]) for (const fact of [`${rules.length} built-in checks`, `${FREE_A_DAY} shops a day`, `first ${FREE_FIXES} fixes`, 'Starter: €13.50 for 6 credits', `${QUESTIONS} questions`, 'no subscription', `deleted after ${STATED.keepDays} days`, 'A shop with no findings scores 100', 'not connected to Shopify or Anthropic']) expect(text, fact).toContain(fact);
    for (const q of questions(textPage(t.web, 'faq'))) expect(full).toContain(`#### ${plain(q.q)}\n\n`);
    for (const r of rules) expect(full).toContain(r.title);
    expect(full).toContain('100 × impact ÷ 5 × reach × confidence × (0.6 + 0.4 × extent)'); expect(full).toContain(`[checks page](${ORIGIN}/checks)`);
    expect(full).not.toMatch(/\[\[|<[a-z]+[ >]/); expect(full).toContain('[Say what happens to a pack that is partly used:'); expect(short.length).toBeLessThan(6000);
    await t.close();
  });
  it('has a security.txt only when there is somebody to write to', async () => {
    const none = await serve({ env: {} }); expect((await none.get('/.well-known/security.txt')).status).toBe(404); await none.close();
    const t = await serve(), text = await (await t.get('/.well-known/security.txt')).text();
    expect(text).toContain('Contact: mailto:hello@shopcheck.example\n'); expect(text).toContain(`Canonical: ${ORIGIN}/.well-known/security.txt`);
    const expires = Date.parse(text.match(/^Expires: (.+)$/m)![1]); expect(expires).toBeGreaterThan(Date.now() + 150 * 86_400_000); expect(expires).toBeLessThan(Date.now() + 365 * 86_400_000);
    await t.close();
    const own = await serve({ env: { SECURITY_CONTACT: 'https://shopcheck.example/security' } }); expect(await (await own.get('/security.txt')).text()).toContain('Contact: https://shopcheck.example/security\n'); await own.close();
  });
  it('says it is alive at /healthz, and nothing else', async () => {
    const t = await serve({ db: openDb(':memory:') }), r = await t.get('/healthz');
    expect(r.status).toBe(200); expect(await r.text()).toBe('ok\n'); expect(r.headers.get('cache-control')).toBe('no-store'); expect(r.headers.get('x-robots-tag')).toBe('noindex');
    expect([...r.headers.keys()].sort()).toEqual(['cache-control', 'connection', 'content-length', 'content-type', 'date', 'keep-alive', 'referrer-policy', 'x-content-type-options', 'x-robots-tag']);
    await t.close();
    const gone = openDb(':memory:'), broken = await serve({ db: gone }); gone.close();
    const b = await broken.get('/healthz'); expect(b.status).toBe(503); expect(await b.text()).toBe('unavailable\n'); await broken.close();
  });
});

describe('over HTTP', () => {
  it('sends pages with every guard, and 404 for what is not there', async () => {
    const t = await serve();
    for (const [path, status] of [['/', 200], ['/faq', 200], ['/i/abc', 200], ['/nothing', 404], ['/nothing.png', 404], ['/index.html', 404]] as const) {
      const r = await t.get(path); expect(r.status, path).toBe(status);
      if (path.includes('.')) continue;
      expect(r.headers.get('content-type')).toBe('text/html; charset=utf-8'); expect(r.headers.get('x-content-type-options')).toBe('nosniff'); expect(r.headers.get('referrer-policy')).toBe('same-origin'); expect(r.headers.get('cache-control')).toBe('no-cache');
      expect(r.headers.get('content-security-policy')).toBe("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
      expect(r.headers.get('x-robots-tag')).toBe(path === '/' || path === '/faq' ? null : 'noindex');
    }
    const moved = await t.get('/faq/'); expect(moved.status).toBe(308); expect(moved.headers.get('location')).toBe('/faq');
    const head = await t.get('/faq', { method: 'HEAD' }); expect(head.status).toBe(200); expect(await head.text()).toBe('');
    expect((await t.get('/assets/index-abc.js')).headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    // The API is somebody else's, and still never a page for a search engine.
    const api = await t.get('/api/plans'); expect(api.status).toBe(200); expect(api.headers.get('x-robots-tag')).toBe('noindex');
    expect((await t.get('/robots.txt', { method: 'POST' })).status).not.toBe(200);
    await t.close();
  });
  it('tells a person what happened when the server breaks, and a program one plain line', async () => {
    const t = await serve(), log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const person = await t.get('/breaks', { headers: { accept: 'text/html,*/*' } }), html = await person.text();
    expect(person.status).toBe(500); expect(person.headers.get('content-type')).toBe('text/html; charset=utf-8'); expect(load(html)('h1').text()).toBe('Something went wrong on our side'); expect(html).not.toContain('on purpose'); expect(load(html)('meta[name="robots"]').attr('content')).toBe('noindex');
    const errors: string[] = []; parse(html, { onParseError: (e) => errors.push(e.code) }); expect(errors).toEqual([]);
    const program = await t.get('/breaks'); expect(program.status).toBe(500); expect(await program.text()).toBe('Something went wrong on our side.');
    log.mockRestore(); await t.close();
  });
  it('keeps the page for when the whole server is down free of anything it would have to load', () => {
    const html = readFileSync(join(import.meta.dirname, '..', 'public', '500.html'), 'utf8'), $ = load(html), errors: string[] = [];
    parse(html, { onParseError: (e) => errors.push(e.code) }); expect(errors).toEqual([]);
    expect($('script, link, img')).toHaveLength(0); expect($('h1')).toHaveLength(1); expect($('meta[name="robots"]').attr('content')).toBe('noindex');
  });
});

describe('counting visits', () => {
  const rows = (db: ReturnType<typeof openDb>) => db.prepare('SELECT day, path, ref, n FROM page_views ORDER BY path, ref').all() as { day: string; path: string; ref: string; n: number }[];
  it('is off unless it is asked for', async () => {
    const db = openDb(':memory:'), t = await serve({ db, env: OWNER, owner: () => true });
    await t.get('/faq');
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'page_views'").get()).toBeUndefined();
    expect((await t.get('/api/visits')).status).toBe(404);
    await t.close();
  });
  it('keeps a day, a kind of page and where from, and nothing about the visitor', async () => {
    const db = openDb(':memory:'), today = new Date().toISOString().slice(0, 10);
    let owner = false;
    const t = await serve({ db, env: { ...OWNER, ANALYTICS: '1' }, owner: () => owner }), browser = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0', cookie: 'sw_wallet=SECRETCODE' };
    await t.get('/faq', { headers: { ...browser, referer: 'https://www.Google.com/search?q=why+is+my+shop+not+selling' } });
    await t.get('/faq', { headers: { ...browser, referer: 'https://google.com/' } });
    await t.get('/faq?utm_source=mail&email=jo@example.com', { headers: browser });
    await t.get('/i/Private-Id_1', { headers: { ...browser, referer: `${ORIGIN}/` } });
    await t.get('/r/secret-token', { headers: browser });
    await t.get('/nothing/at/all', { headers: { ...browser, referer: 'not an address' } });
    // Not counted: robots, people who said no, pages fetched ahead, files and other answers.
    await t.get('/faq', { headers: { 'user-agent': 'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)' } });
    await t.get('/faq', { headers: { 'user-agent': 'node' } }); await t.get('/faq', { headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/140.0' } });
    await t.get('/faq', { headers: { ...browser, dnt: '1' } }); await t.get('/faq', { headers: { ...browser, 'sec-gpc': '1' } }); await t.get('/faq', { headers: { ...browser, 'sec-purpose': 'prefetch' } });
    await t.get('/faq', { method: 'HEAD', headers: browser }); await t.get('/robots.txt', { headers: browser }); await t.get('/assets/index-abc.js', { headers: browser }); await t.get('/faq/', { headers: browser });
    expect(rows(db)).toEqual([{ day: today, path: '(not found)', ref: '', n: 1 }, { day: today, path: '/faq', ref: '', n: 1 }, { day: today, path: '/faq', ref: 'google.com', n: 2 }, { day: today, path: '/i/:id', ref: '', n: 1 }, { day: today, path: '/r/:token', ref: '', n: 1 }]);
    expect((db.prepare('PRAGMA table_info(page_views)').all() as { name: string }[]).map((c) => c.name)).toEqual(['day', 'path', 'ref', 'n']);
    expect(JSON.stringify(rows(db))).not.toMatch(/Private|secret|SECRET|jo@|utm|search|127\.0\.0\.1|Firefox/);

    const no = await t.get('/api/visits'); expect(no.status).toBe(401); expect(await no.json()).toEqual({ error: 'Log in first.' });
    owner = true;
    const yes = await t.get('/api/visits?days=7'); expect(yes.status).toBe(200); expect(yes.headers.get('cache-control')).toBe('no-store');
    expect(await yes.json()).toMatchObject({ on: true, total: 6, days: [{ day: today, views: 6 }], pages: [{ path: '/faq', views: 3 }, { path: '(not found)', views: 1 }, { path: '/i/:id', views: 1 }, { path: '/r/:token', views: 1 }], referrers: [{ host: 'google.com', views: 2 }] });
    await t.close();
  });
  it('cannot be filled with made-up referrers, and forgets after 400 days', async () => {
    const db = openDb(':memory:');
    let at = Date.parse('2026-01-01T12:00:00Z');
    const s = make({ db, env: { ANALYTICS: '1' }, now: () => at });
    for (let i = 0; i < 400; i++) s.shell(ask('/', { referer: `https://spam${i}.example/` }), '/', TEMPLATE);
    expect((db.prepare('SELECT COUNT(*) AS n FROM page_views').get() as { n: number }).n).toBe(301);
    expect((db.prepare("SELECT n FROM page_views WHERE ref = '(other)'").get() as { n: number }).n).toBe(100);
    at += 401 * 86_400_000; s.shell(ask('/'), '/', TEMPLATE);
    expect(rows(db)).toEqual([{ day: '2027-02-06', path: '/', ref: '', n: 1 }]);
  });
  it('knows the owner by the app\'s own login', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-site-')); dirs.push(dir);
    const HOME = 'http://localhost:5180', { app } = createApp({ db: openDb(':memory:'), dataDir: dir, origins: () => [HOME], demoPorts: () => ({}), browser: false, selfUrl: () => HOME, password: 'a long password 123' });
    const owner = ownerVia(app.fetch, HOME);
    expect(await owner(ask('/api/visits'))).toBe(false); expect(await owner(ask('/api/visits', { cookie: 'sw_session=guess' }))).toBe(false);
    const login = await app.request(`${HOME}/login`, { method: 'POST', headers: { host: 'localhost:5180', origin: HOME, 'content-type': 'application/x-www-form-urlencoded' }, body: 'password=a+long+password+123' });
    expect(await owner(ask('/api/visits', { cookie: login.headers.get('set-cookie')!.split(';')[0] }))).toBe(true);
    expect(await ownerVia(() => { throw new Error('down'); }, HOME)(ask('/'))).toBe(false);
  });
});

/** Keeps the helper types honest: a block the texts use that nothing can draw would not compile here. */
const _drawn: Record<Block['t'], true> = { h2: true, h3: true, p: true, note: true, ul: true, ol: true, dl: true, steps: true, qa: true, table: true };
void _drawn;
