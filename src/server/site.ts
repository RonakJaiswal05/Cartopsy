/**
 * What a public website needs around the app, so that search engines and AI assistants can find,
 * read and quote it: a head for every address, the text of the public pages without JavaScript,
 * structured data, robots.txt, sitemap.xml, llms.txt, security.txt, a manifest, a health address,
 * and a count of page views that is off unless it is asked for.
 *
 * It answers before the app does (`answer`), and fills the built index.html for every address
 * that is a page (`shell`). The words come from site/content.ts and the numbers from the code.
 */
import { existsSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { BRAND } from '../brand.ts';
import { sectionNames } from '../demo/server.ts';
import { REACH, rules } from '../inspect/rank.ts';
import { checksScore } from '../inspect/score.ts';
import { FREE_A_DAY, FREE_FIXES, QUESTIONS, TERM_DAYS, type Currency, type Pack, type ProviderName } from '../plans/types.ts';
import type { Db } from './db.ts';
import { literal, money, pages as textPages, type Block, type Facts, type Page } from './site/content.ts';
import { articleHtml, esc, graph, ldScript, markdown, scriptJson } from './site/render.ts';

/** Numbers the texts state that live as plain numbers in other files. test/site.test.ts reads those files and fails when one of them moves. */
export const STATED = { keepDays: 14, openDays: 365, sessionDays: 7, codeDays: 365, pages: 21 } as const;
/** The day the words last changed. It is the date in the sitemap and on the pages. */
export const UPDATED = '2026-12-23';

export interface SiteOptions {
  /** The address people use, without a slash at the end. Canonical links, the sitemap and the previews are built from it. */
  origin: string;
  /** Where the built files are (dist), to see which icons and preview pictures exist. */
  assets?: string;
  /** What is sold, from the configuration. Null or missing when visitors cannot buy anything here. */
  plans?: () => { packs: Pack[]; currency: Currency; payments: ProviderName | null } | null;
  /** LEGAL_NAME, LEGAL_ADDRESS, LEGAL_COUNTRY, REFUND_DAYS, CONTACT_EMAIL, SECURITY_CONTACT, ANALYTICS, GOOGLE_SITE_VERIFICATION, BING_SITE_VERIFICATION. */
  env?: Record<string, string | undefined>;
  /** For the page-view counts. Without it nothing is counted. */
  db?: Db;
  /** Whether a request comes from the owner. Without it nobody may read the counts. */
  owner?: (req: IncomingMessage) => boolean | Promise<boolean>;
  /** False when strangers cannot use this copy, as on a private server behind its login. Then no page is offered to search engines. Default true. */
  open?: boolean;
  /** More addresses the app knows, as patterns of whole paths. They are private: not indexed and not in the sitemap. */
  known?: RegExp[];
  now?: () => number;
}
export interface Shell { status: number; html: string; headers: Record<string, string> }
export interface Site {
  /** Answers the addresses that are not pages. True when it did. Call it before the API and the static files. */
  answer(req: IncomingMessage, res: ServerResponse): boolean;
  /** What an address that is not a file gets: the app's page with its own head and text, a redirect, or the same page with 404. */
  shell(req: IncomingMessage, path: string, template: string): Shell | { redirect: string };
  /** Exposed for tests and for other modules that want to link. */
  facts(): Facts; pages(): Page[]; publicPaths(): string[];
}

/** Robots that read for AI products, by the names their makers document. Checked against those documents in December 2026. */
export const AI_AGENTS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', // OpenAI: developers.openai.com/api/docs/bots
  'ClaudeBot', 'Claude-SearchBot', 'Claude-User', // Anthropic: support.claude.com/en/articles/8896518
  'PerplexityBot', 'Perplexity-User', // Perplexity: docs.perplexity.ai/guides/bots
  'Google-Extended', // Google, for Gemini: developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers
  'Applebot-Extended', // Apple: support.apple.com/en-us/119829
  'meta-externalagent', 'meta-externalfetcher', 'meta-webindexer', // Meta: developers.facebook.com/docs/sharing/webmasters/web-crawlers
  'CCBot', // Common Crawl: commoncrawl.org/faq
] as const;
/** Not for any robot: what belongs to one visitor or one client, the tools behind a pack, and everything that is not a page. */
export const DISALLOW = ['/api/', '/i/', '/r/', '/c/', '/compare/', '/versus', '/studio', '/tests', '/sales', '/clients', '/watching', '/plans/done', '/login', '/shots/', '/collect', '/hooks/', '/preview-frame', '/demo-cdn/', '/site/'] as const;
const PRIVATE: [name: string, pattern: RegExp][] = [
  ['/i/:id', /^\/i\/[\w-]+$/], ['/r/:token', /^\/r\/[\w-]+$/], ['/c/:token', /^\/c\/[\w-]+$/], ['/compare/:a/:b', /^\/compare\/[\w-]+\/[\w-]+$/], ['/versus', /^\/versus(\/[\w-]+\/[\w-]+)?$/],
  ['/studio', /^\/studio(\/[\w-]+)?$/], ['/tests', /^\/tests(\/[\w-]+)?$/], ['/plans/done', /^\/plans\/done$/], ['/sales', /^\/sales$/], ['/clients', /^\/clients(\/[\w-]+)*$/], ['/watching', /^\/watching(\/[\w-]+)*$/], ['/login', /^\/login$/],
];
/** Answered by the API, not by a page. They are marked so that a link to one of them is never indexed. */
const NOT_PAGES = /^\/(api|shots|demo-cdn|collect|login|hooks|preview-frame|site)(\/|$)|^\/r\/[\w-]+\/report\.pdf$/;
const ICONS = { svg: ['/brand/favicon.svg', '/brand/icon.svg', '/icon.svg'], png192: ['/brand/icon-192.png'], png512: ['/brand/icon-512.png'], apple: ['/brand/apple-touch-icon.png'], mask: ['/brand/icon-maskable-512.png', '/brand/icon-maskable.png'] };
/** The picture a shared link shows, 1200 by 630. The first of these that exists is used. */
const SOCIALS = ['/brand/og.jpg', '/brand/social.png'];
/** Browsers all start with Mozilla/. Programs mostly say what they are. */
const BOT = /bot|crawl|spider|slurp|preview|monitor|uptime|curl|wget|python|headless|lighthouse|http|scrap|fetch/i;
/** Hidden for browsers that run scripts, so the app does not flash the plain version first. A reader without scripts gets it as it is. */
const STYLE = '<style>@media (scripting:enabled){[data-static=app]{visibility:hidden}}[data-static]{max-width:80rem;margin:0 auto;padding:1.25rem 1rem 4rem}[data-static] nav a{display:inline-block;margin:0 1rem .4rem 0}</style>';

const sectionLabel = (file: string) => (file === 'sw-faq' ? 'questions and answers' : file.replace(/^sw-/, '').replace(/-/g, ' '));
const xml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clean = (v: string | undefined, max = 200) => (v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) || undefined;

export function site(o: SiteOptions): Site {
  const env = o.env ?? {}, now = o.now ?? Date.now, origin = o.origin.replace(/\/+$/, '');
  const analytics = env.ANALYTICS === '1' && !!o.db, open = o.open !== false;
  const has = (path: string) => !!o.assets && existsSync(join(o.assets, `.${path}`));
  const first = (list: string[]) => list.find(has) ?? null;
  const email = clean(env.CONTACT_EMAIL, 120), mailOk = !!email && /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(email);

  /* ---------- the facts, and the pages made of them ---------- */
  let cache: { key: string; facts: Facts; pages: Page[] } | null = null;
  const current = () => {
    const sold = o.plans?.() ?? null, key = JSON.stringify(sold);
    if (cache?.key === key) return cache;
    const areas = [...new Set(rules.map((r) => r.area))].map((name) => ({ name, count: rules.filter((r) => r.area === name).length }));
    const facts: Facts = {
      brand: BRAND.name, line: BRAND.line, origin,
      checks: rules.length, areas, needBrowser: rules.filter((r) => r.needsBrowser).length, reach: REACH, bite: 100 - checksScore([{ score: 100 }]),
      freeADay: FREE_A_DAY, freeFixes: FREE_FIXES, questions: QUESTIONS, termDays: TERM_DAYS,
      packs: sold?.packs.length ? sold.packs.map((p) => ({ id: p.id, name: p.name, price: money(p.price, sold.currency), amount: (p.price / 100).toFixed(2), credits: p.credits, each: money(Math.round(p.price / p.credits), sold.currency), features: p.features, watches: p.watches })) : null,
      currency: sold?.currency ?? null, provider: sold?.payments ? { stripe: 'Stripe', razorpay: 'Razorpay' }[sold.payments] : null,
      ...STATED, sections: sectionNames().map(sectionLabel), analytics,
      legal: { name: clean(env.LEGAL_NAME), address: clean(env.LEGAL_ADDRESS, 300), email: mailOk ? email : undefined, country: clean(env.LEGAL_COUNTRY), refundDays: /^\d{1,3}$/.test(env.REFUND_DAYS ?? '') ? env.REFUND_DAYS : undefined },
      updated: UPDATED,
    };
    return (cache = { key, facts, pages: textPages(facts) });
  };

  /* ---------- the app's own pages, as plain text for readers without scripts ---------- */
  const describe = (f: Facts) => `Paste a link to your online shop. ${f.brand} reads it like a shopper on a phone, scores it with ${f.checks} checks and shows what to fix first. Free, no account.`;
  const appPages = (f: Facts): Page[] => {
    const packs = f.packs ?? [], base = { updated: UPDATED, gaps: false };
    const home: Page = { ...base, slug: 'home', path: '/', title: `${f.brand}: ${f.line.replace(/\.$/, '')}`, description: describe(f), h1: f.line, lead: `Paste a link to an online shop. ${f.brand} reads it like a shopper on a phone, gives it a score out of 100, marks each problem on a screenshot of the shop and says how to fix it.`, blocks: [
      { t: 'h2', text: 'Free, without an account' },
      { t: 'ul', items: [`A score out of 100 from ${f.checks} built-in checks`, `The first ${f.freeFixes} fixes in full, most costly first`, `${f.freeADay} shops a day`] },
      ...(packs.length ? [{ t: 'h2', text: 'With a credit' } as Block, { t: 'ul', items: ['Every fix', 'An audit by Claude with rewritten copy and the doubts a buyer has', `${f.questions} questions to Claude about that shop`, 'Paid once, in packs. There is no subscription. See the [plans](/plans).'] } as Block] : []),
      { t: 'h2', text: 'Read more' },
      { t: 'ul', items: ['[How it works](/how-it-works), and how the score is computed', `[What is checked](/checks): all ${f.checks} checks and the reason for each weight`, '[Questions and answers](/faq)'] },
      { t: 'p', text: 'Checking a shop needs JavaScript in your browser. Everything on the pages above can be read without it.' },
    ] };
    const how = current().pages.find((p) => p.slug === 'how-it-works')!, table = how.blocks.filter((b) => b.t === 'table');
    const plans: Page = { ...base, slug: 'plans', path: '/plans', title: 'Plans and prices', description: packs.length ? `${f.brand} is free for ${f.freeADay} shops a day. ${packs.map((p) => `${p.name}: ${p.price} once for ${p.credits} shops.`).join(' ')} No subscription.` : `${f.brand} is free for ${f.freeADay} shops a day: a score from ${f.checks} checks and the first ${f.freeFixes} fixes in full. No account.`, h1: 'Plans and prices', lead: 'The free checks score a shop and show its biggest problems. One credit opens one shop: every fix, and an audit by Claude.', blocks: [
      { t: 'p', text: `Free: a score from the ${f.checks} checks, the first ${f.freeFixes} fixes in full, and ${f.freeADay} shops a day.` },
      ...(packs.length ? [{ t: 'p', text: `${packs.map((p) => `${p.name} costs ${p.price} once and holds ${p.credits} credits.`).join(' ')} Credits do not run out. ${f.provider ? `You pay on ${f.provider}'s own page.` : 'Buying is not open yet. The free checks work today.'}` } as Block, ...table] : []),
      { t: 'p', text: 'More about credits, access codes and refunds: [how it works](/how-it-works#plans), [questions and answers](/faq#free-and-paid), [refunds](/refunds).' },
    ] };
    const checks: Page = { ...base, slug: 'checks', path: '/checks', title: 'What is checked, and why', description: `All ${f.checks} checks ${f.brand} runs on an online shop, from speed to the cart. Each has an impact from 1 to 5 and the reason for it.`, h1: 'What is checked, and why', lead: `${f.checks} checks. Each has a fixed impact from 1 to 5, which is our judgement, with the reason next to it.`, blocks: [
      { t: 'p', text: 'How a finding is scored: impact × reach × confidence × extent. [How it works](/how-it-works#score) has the whole formula.' },
      ...f.areas.flatMap((a): Block[] => [{ t: 'h2', text: a.name }, { t: 'ul', items: rules.filter((r) => r.area === a.name).map((r) => `**${literal(r.title)}.** Impact ${r.impact} of 5. ${literal(r.impactReason)}`) }]),
    ] };
    return [home, plans, checks];
  };
  const missing: Page = { slug: 'missing', path: '', title: 'Nothing here', description: '', h1: 'Nothing here', lead: 'That address does not lead anywhere.', blocks: [{ t: 'p', text: '[Go to the start](/), read [how it works](/how-it-works) or look at the [questions and answers](/faq).' }], updated: UPDATED, gaps: false };

  type Found = { kind: 'public' | 'noindex' | 'private' | 'missing'; name: string; page?: Page; text: boolean };
  const find = (path: string): Found => {
    const { facts, pages } = current();
    const text = pages.find((p) => p.path === path);
    // A legal page that still has gaps is readable but stays out of search results until the owner has filled it in.
    if (text) return { kind: text.gaps || !open ? 'noindex' : 'public', name: path, page: text, text: true };
    const app = appPages(facts).find((p) => p.path === path);
    if (app) return { kind: (app.slug === 'plans' && !facts.packs) || !open ? 'noindex' : 'public', name: path, page: app, text: false };
    const known = PRIVATE.find(([, pattern]) => pattern.test(path));
    if (known) return { kind: 'private', name: known[0], text: false };
    if (o.known?.some((k) => k.test(path))) return { kind: 'private', name: '(other)', text: false };
    return { kind: 'missing', name: '(not found)', page: missing, text: false };
  };
  const publicPaths = () => { const { facts, pages } = current(); return [...appPages(facts), ...pages].map((p) => p.path).filter((p) => find(p).kind === 'public'); };

  /* ---------- the head ---------- */
  /** Width and height of a PNG or a JPEG, read from the file itself. */
  const imageSize = (path: string): [number, number] | null => {
    try {
      const b = readFileSync(join(o.assets!, `.${path}`));
      if (b.subarray(1, 4).toString() === 'PNG') return [b.readUInt32BE(16), b.readUInt32BE(20)];
      if (b[0] !== 0xff || b[1] !== 0xd8) return null;
      for (let i = 2; i + 9 < b.length;) { // JPEG: walk the segments to the frame header, which holds the size.
        if (b[i] !== 0xff) return null;
        const m = b[i + 1]!;
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
        i += 2 + b.readUInt16BE(i + 2);
      }
      return null;
    } catch { return null; }
  };
  const social = () => first(SOCIALS);
  const verify = (v: string | undefined) => (v && /^[\w-]{6,120}$/.test(v) ? v : null);
  const head = (found: Found, path: string, template: string): string => {
    const { facts } = current(), p = found.page, indexed = found.kind === 'public';
    const title = !p ? facts.brand : p.slug === 'home' ? p.title : `${p.title} | ${facts.brand}`, description = p?.description ?? '';
    const url = origin + (path === '/' ? '/' : path), shown = social(), image = origin + (shown ?? SOCIALS.at(-1)!), size = shown ? imageSize(shown) : null;
    const meta = (name: string, content: string, key = 'name') => `<meta ${key}="${name}" content="${esc(content)}">`;
    const lines = [
      `<title>${esc(title)}</title>`,
      ...(description ? [meta('description', description)] : []),
      meta('robots', indexed ? 'index, follow, max-snippet:-1, max-image-preview:large' : 'noindex, nofollow'),
      ...(indexed || found.kind === 'noindex' ? [`<link rel="canonical" href="${esc(url)}">`] : []),
    ];
    if (indexed || found.kind === 'noindex') lines.push(
      meta('og:type', 'website', 'property'), meta('og:site_name', facts.brand, 'property'), meta('og:title', title, 'property'), meta('og:description', description, 'property'), meta('og:url', url, 'property'), meta('og:locale', 'en_GB', 'property'),
      meta('og:image', image, 'property'), ...(size ? [meta('og:image:width', String(size[0]), 'property'), meta('og:image:height', String(size[1]), 'property')] : []), meta('og:image:alt', `${facts.brand}: ${facts.line}`, 'property'),
      meta('twitter:card', 'summary_large_image'), meta('twitter:title', title), meta('twitter:description', description), meta('twitter:image', image), meta('twitter:image:alt', `${facts.brand}: ${facts.line}`),
    );
    if (path === '/') { const g = verify(env.GOOGLE_SITE_VERIFICATION), b = verify(env.BING_SITE_VERIFICATION); if (g) lines.push(meta('google-site-verification', g)); if (b) lines.push(meta('msvalidate.01', b)); }
    // The page's own file may bring these already. Then it knows best.
    const svg = first(ICONS.svg), png = first(ICONS.png192), apple = first(ICONS.apple);
    if (!/<link[^>]+rel=["'](?:shortcut )?icon["']/i.test(template)) { if (svg) lines.push(`<link rel="icon" href="${svg}" type="image/svg+xml">`); if (png) lines.push(`<link rel="icon" href="${png}" type="image/png" sizes="192x192">`); }
    if (apple && !/rel=["']apple-touch-icon["']/i.test(template)) lines.push(`<link rel="apple-touch-icon" href="${apple}">`);
    if (!/rel=["']manifest["']/i.test(template)) lines.push('<link rel="manifest" href="/site.webmanifest">');
    if (!/name=["']theme-color["']/i.test(template)) lines.push(meta('theme-color', themeOf(template)));
    lines.push(STYLE);
    if (indexed && p) lines.push(ldScript(graph(facts, { page: found.text ? p : undefined, path, name: p.title, description, logo: first(ICONS.png512) ?? png ?? svg, image: social() })));
    return lines.join('\n    ');
  };
  const themeOf = (template: string) => template.match(/<meta\s+name=["']theme-color["']\s+content=["'](#[0-9a-f]{3,8})["']/i)?.[1] ?? '#f2f1ea';

  /* ---------- the body for readers without scripts ---------- */
  const body = (found: Found): string => {
    const p = found.page;
    if (!p) return '';
    const { facts } = current(), link = (href: string, text: string) => `<a href="${href}">${esc(text)}</a>`;
    const top = [link('/', facts.brand), link('/how-it-works', 'How it works'), link('/checks', 'Checks'), ...(facts.packs ? [link('/plans', 'Plans')] : []), link('/faq', 'Questions')];
    const foot = [link('/privacy', 'Privacy'), link('/terms', 'Terms'), link('/refunds', 'Refunds'), link('/contact', 'Contact')];
    return `<div data-static="${found.text ? 'text' : 'app'}"><header><nav aria-label="Main">${top.join('')}</nav></header><main id="main">${articleHtml(p)}</main><footer><nav aria-label="About this site">${foot.join('')}</nav></footer></div>`;
  };

  const rendered = new Map<string, string>();
  const shell: Site['shell'] = (req, raw, template) => {
    // One address for one page: /faq/ leads to /faq.
    const path = raw.length > 1 ? raw.replace(/\/+$/, '') || '/' : raw;
    const found = find(path);
    if (path !== raw && found.kind !== 'missing') return { redirect: path + (new URL(req.url ?? '/', 'http://x').search || '') };
    const key = `${current().key}\n${found.kind === 'missing' ? '' : path}\n${template.length}`;
    let html = found.kind === 'private' ? undefined : rendered.get(key);
    if (!html) {
      const stripped = template.replace(/<title>[\s\S]*?<\/title>\s*/i, '').replace(/<meta\s+name=["'](?:description|robots)["'][^>]*>\s*/gi, '').replace(/<link\s+rel=["']canonical["'][^>]*>\s*/gi, '');
      const data = found.text && found.page ? `<script type="application/json" id="site-page">${scriptJson(found.page)}</script>` : '';
      html = stripped.replace(/<\/head>/i, () => `  ${head(found, path, template)}\n  </head>`).replace(/<div id="root">\s*<\/div>/, () => `<div id="root">${body(found)}</div>${data}`);
      if (found.kind !== 'private') { if (rendered.size > 200) rendered.clear(); rendered.set(key, html); }
    }
    count(req, found);
    const headers: Record<string, string> = found.kind === 'public' ? {} : { 'x-robots-tag': 'noindex' };
    return { status: found.kind === 'missing' ? 404 : 200, html, headers };
  };

  /* ---------- page views: a day, a kind of page and where the visitor came from. Nothing about the visitor. ---------- */
  if (analytics) o.db!.exec('CREATE TABLE IF NOT EXISTS page_views (day TEXT NOT NULL, path TEXT NOT NULL, ref TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, path, ref)) WITHOUT ROWID');
  const day = (t = now()) => new Date(t).toISOString().slice(0, 10);
  let tidied = '';
  /** The website a visitor came from, without the page, or '' for none and for our own pages. */
  const refOf = (req: IncomingMessage): string => {
    try { const h = new URL(String(req.headers.referer ?? '')).hostname.toLowerCase().replace(/^www\./, ''); return h === new URL(origin).hostname.replace(/^www\./, '') || h === req.headers.host?.split(':')[0] || !/^[a-z0-9.-]{1,80}$/.test(h) ? '' : h; } catch { return ''; }
  };
  const count = (req: IncomingMessage, found: Found) => {
    if (!analytics || req.method !== 'GET') return;
    const h = req.headers, ua = String(h['user-agent'] ?? '');
    if (!ua.startsWith('Mozilla/') || BOT.test(ua) || h.dnt === '1' || h['sec-gpc'] === '1' || /prefetch|prerender/i.test(`${h['sec-purpose'] ?? ''}${h.purpose ?? ''}`)) return;
    try {
      const today = day(), db = o.db!;
      if (tidied !== today) { tidied = today; db.prepare('DELETE FROM page_views WHERE day < ?').run(day(now() - 400 * 86_400_000)); }
      // A stranger can send any referrer. Past a few hundred different ones a day they count as one.
      let ref = refOf(req);
      if (ref && !db.prepare('SELECT 1 FROM page_views WHERE day = ? AND ref = ? LIMIT 1').get(today, ref) && (db.prepare('SELECT COUNT(DISTINCT ref) AS n FROM page_views WHERE day = ?').get(today) as { n: number }).n >= 300) ref = '(other)';
      db.prepare('INSERT INTO page_views (day, path, ref, n) VALUES (?, ?, ?, 1) ON CONFLICT (day, path, ref) DO UPDATE SET n = n + 1').run(today, found.name, ref);
    } catch (e) { console.error('[visits]', e); }
  };
  const visits = (days: number) => {
    const db = o.db!, since = day(now() - (days - 1) * 86_400_000), sum = (by: string) => db.prepare(`SELECT ${by} AS k, SUM(n) AS n FROM page_views WHERE day >= ? GROUP BY ${by} ORDER BY ${by === 'day' ? 'day' : 'n DESC, k'} LIMIT 400`).all(since) as { k: string; n: number }[];
    const byDay = sum('day');
    return { on: true, since, total: byDay.reduce((n, d) => n + d.n, 0), days: byDay.map((d) => ({ day: d.k, views: d.n })), pages: sum('path').map((d) => ({ path: d.k, views: d.n })), referrers: sum('ref').filter((d) => d.k).map((d) => ({ host: d.k, views: d.n })) };
  };

  /* ---------- the files ---------- */
  const group = (agents: readonly string[]) => [...agents.map((a) => `User-agent: ${a}`), 'Allow: /', ...DISALLOW.map((d) => `Disallow: ${d}`)].join('\n');
  const robots = () => (!open ? `# This copy of ${BRAND.name} is private.\nUser-agent: *\nDisallow: /\n` : [
    `# ${BRAND.name}. The public pages may be read, quoted and linked by everybody: search engines, AI crawlers and AI assistants.`,
    '# Not for robots: what belongs to one visitor or one client, the tools behind a pack, and the API.',
    '', group(['*']), '',
    '# AI crawlers and assistants get the same rules. They are named so that there is no doubt about it.',
    group(AI_AGENTS), '',
    `# A short description for language models is at ${origin}/llms.txt`,
    `Sitemap: ${origin}/sitemap.xml`, '',
  ].join('\n'));
  const sitemap = () => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${publicPaths().map((p) => `  <url><loc>${xml(origin + p)}</loc><lastmod>${UPDATED}</lastmod></url>`).join('\n')}\n</urlset>\n`;
  const keyFacts = (f: Facts) => [
    `${f.brand} is a web tool that checks an online shop. You paste the shop's address.`,
    `It reads up to ${f.pages} pages of the shop and opens the main pages on a simulated phone.`,
    `It runs ${f.checks} built-in checks: ${f.areas.map((a) => `${a.name.toLowerCase()} (${a.count})`).join(', ')}.`,
    `The score is a number from 0 to 100, computed only from those checks. A shop with no findings scores 100, and each finding takes up to ${f.bite}% of what is left.`,
    `Free: the score, the first ${f.freeFixes} fixes in full, ${f.freeADay} shops a day, no account.`,
    ...(f.packs ? [`Paid: packs of credits, paid once, no subscription. ${f.packs.map((p) => `${p.name}: ${p.price} for ${p.credits} credits.`).join(' ')} One credit opens one shop: every fix, an audit by Claude with rewritten copy and buyer doubts, and ${f.questions} questions.`, `Credits do not run out. What a pack opens besides its credits lasts ${f.termDays} days from the last purchase.`, ...(f.provider ? [] : ['Buying is not open on this site yet. The free checks work.'])] : []),
    `Claude's claims are looked up by a program before they are shown. What is not on the shop's pages is left out.`,
    `Privacy: no accounts, at most two cookies (owner login and access code), no third-party trackers. A visitor's check is deleted after ${f.keepDays} days.`,
    `It does not forecast sales. ${f.brand} is independent and is not connected to Shopify or Anthropic.`,
  ];
  const llms = (full: boolean) => {
    const { facts: f, pages } = current(), all = [...appPages(f), ...pages], open = new Set(publicPaths());
    const out = [`# ${f.brand}`, '', `> ${all[0].lead}`, '', ...keyFacts(f).map((x) => `- ${x}`), ''];
    if (!full) return [...out, '## Pages', '', ...all.filter((p) => open.has(p.path)).map((p) => `- [${p.title}](${origin}${p.path}): ${p.description}`), '', '## Optional', '', `- [Everything on one page](${origin}/llms-full.txt): the full text of the pages above`, ''].join('\n');
    return [...out, ...all.filter((p) => p.slug !== 'home' && (open.has(p.path) || p.gaps)).flatMap((p) => [`Source: ${origin}${p.path}`, '', markdown(p, origin), '', '---', '']), `Last changed: ${UPDATED}`, ''].join('\n');
  };
  const expires = new Date(now() + 180 * 86_400_000).toISOString().slice(0, 10) + 'T00:00:00.000Z';
  const securityContact = () => { const v = clean(env.SECURITY_CONTACT, 200); return v && /^(https:\/\/|mailto:)[^\s]+$/.test(v) ? v : mailOk ? `mailto:${email}` : null; };
  const manifest = (template: string | null) => {
    const { facts: f } = current(), icons = [[first(ICONS.png192), '192x192', 'image/png', 'any'], [first(ICONS.png512), '512x512', 'image/png', 'any'], [first(ICONS.mask), '512x512', 'image/png', 'maskable'], [first(ICONS.svg), 'any', 'image/svg+xml', 'any']] as const;
    return JSON.stringify({ name: f.brand, short_name: f.brand, description: describe(f), id: '/', start_url: '/', scope: '/', display: 'minimal-ui', lang: 'en', theme_color: themeOf(template ?? ''), background_color: '#f2f1ea', icons: icons.filter(([src]) => src).map(([src, sizes, type, purpose]) => ({ src, sizes, type, purpose })) });
  };
  const templateNow = () => { try { return o.assets ? readFileSync(join(o.assets, 'index.html'), 'utf8') : null; } catch { return null; } };

  const send = (req: IncomingMessage, res: ServerResponse, status: number, type: string, text: string, more: Record<string, string> = {}) => {
    const bytes = Buffer.from(text);
    res.writeHead(status, { 'content-type': type, 'content-length': String(bytes.length), 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'cache-control': 'public, max-age=3600', ...more }).end(req.method === 'HEAD' ? undefined : bytes);
    return true;
  };
  const TEXT = 'text/plain; charset=utf-8', JSON_TYPE = 'application/json; charset=utf-8', PRIVATE_JSON = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };

  const answer: Site['answer'] = (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    let url: URL;
    try { url = new URL(req.url ?? '/', 'http://x'); } catch { return false; }
    const path = url.pathname;
    // Says that the server answers and its database can be read, and nothing else.
    if (path === '/healthz') { let ok = true; try { o.db?.prepare('SELECT 1').get(); } catch { ok = false; } return send(req, res, ok ? 200 : 503, TEXT, ok ? 'ok\n' : 'unavailable\n', { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' }); }
    if (path === '/robots.txt') return send(req, res, 200, TEXT, robots());
    if (path === '/sitemap.xml') return send(req, res, 200, 'application/xml; charset=utf-8', sitemap());
    // A private copy has nothing to tell a language model.
    if (path === '/llms.txt' || path === '/llms-full.txt') return open ? send(req, res, 200, TEXT, llms(path === '/llms-full.txt')) : send(req, res, 404, TEXT, 'Not found\n', { 'cache-control': 'no-cache' });
    if (path === '/site.webmanifest') return send(req, res, 200, 'application/manifest+json; charset=utf-8', manifest(templateNow()));
    if (path === '/.well-known/security.txt' || path === '/security.txt') {
      const contact = securityContact();
      // A security.txt without a contact is not valid, so there is none until the owner has given one.
      return contact ? send(req, res, 200, TEXT, [`Contact: ${contact}`, `Expires: ${expires}`, 'Preferred-Languages: en', `Canonical: ${origin}/.well-known/security.txt`, ''].join('\n')) : send(req, res, 404, TEXT, 'Not found\n', { 'cache-control': 'no-cache' });
    }
    const slug = path.match(/^\/site\/([a-z-]{1,40})\.json$/)?.[1];
    if (slug) { const page = current().pages.find((p) => p.slug === slug); return page ? send(req, res, 200, JSON_TYPE, JSON.stringify(page), { 'cache-control': 'no-cache', 'x-robots-tag': 'noindex' }) : send(req, res, 404, JSON_TYPE, '{"error":"Not found"}', PRIVATE_JSON); }
    if (path === '/api/visits') {
      if (!analytics) return send(req, res, 404, JSON_TYPE, '{"error":"Not found"}', PRIVATE_JSON);
      void Promise.resolve().then(() => o.owner?.(req) ?? false).catch(() => false).then((ok) => {
        if (!ok) return void send(req, res, 401, JSON_TYPE, '{"error":"Log in first."}', PRIVATE_JSON);
        const days = Math.min(400, Math.max(1, Math.round(Number(url.searchParams.get('days')) || 30)));
        send(req, res, 200, JSON_TYPE, JSON.stringify(visits(days)), PRIVATE_JSON);
      }).catch((e) => { console.error('[visits]', e); try { res.headersSent ? res.destroy() : send(req, res, 500, JSON_TYPE, '{"error":"Something went wrong on our side."}', PRIVATE_JSON); } catch { res.destroy(); } });
      return true;
    }
    // What the API answers is never a page for a search engine, whoever links to it.
    if (NOT_PAGES.test(path)) res.setHeader('x-robots-tag', 'noindex');
    return false;
  };

  return { answer, shell, facts: () => current().facts, pages: () => current().pages, publicPaths };
}

/**
 * Asks the app itself whether a request comes from the owner, with the visitor's own cookie.
 * So the login stays in one place. `fetch` is `app.fetch`, and `origin` one of the addresses the app accepts.
 */
export const ownerVia = (fetch: (r: Request) => Response | Promise<Response>, origin: string) => async (req: IncomingMessage): Promise<boolean> => {
  try {
    const r = await fetch(new Request(`${origin}/api/session`, { headers: { host: new URL(origin).host, cookie: String(req.headers.cookie ?? '') } }));
    return r.ok && ((await r.json()) as { inside?: unknown }).inside === true;
  } catch { return false; }
};
