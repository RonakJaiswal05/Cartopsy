/**
 * The public face on the production build: what a crawler without JavaScript gets, what a person
 * with a browser gets, and that the two are the same words.
 * On a private copy (reachable by others, but without PUBLIC_AUDITS) every page is kept out of
 * search results, and the spec expects that instead.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const TEXT = ['/how-it-works', '/faq', '/privacy', '/terms', '/refunds', '/contact'], APP = ['/', '/plans', '/checks'];
const PRIVATE = ['/i/abc', '/r/abc', '/c/abc', '/sales', '/clients', '/watching', '/studio', '/tests', '/plans/done', '/versus'];
const words = (html: string) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const inRoot = (html: string) => html.slice(html.indexOf('<div id="root">'), html.indexOf('<script type="application/json" id="site-page">') > 0 ? html.indexOf('<script type="application/json" id="site-page">') : html.lastIndexOf('</body>'));
/** Whether this copy offers its pages to search engines. A private one, behind its login, tells every robot to stay out. */
const isOpen = async (page: Page) => (await (await page.request.get('/robots.txt')).text()).includes('Sitemap: ');
const metaOf = (html: string, name: string) => html.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`))?.[1] ?? null;
const canonicalOf = (html: string) => html.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? null;

test('every public page answers a reader without JavaScript: head, words and data', async ({ page }) => {
  const open = await isOpen(page), home = await (await page.request.get('/')).text(), origin = canonicalOf(home)!.replace(/\/$/, '');
  if (process.env.PUBLIC_ORIGIN) expect(origin).toBe(process.env.PUBLIC_ORIGIN.replace(/\/$/, ''));
  const titles = new Set<string>();
  for (const path of [...APP, ...TEXT]) {
    const r = await page.request.get(path), html = await r.text(), h = r.headers();
    expect(r.status(), path).toBe(200);
    expect(h['content-security-policy'], path).toContain("script-src 'self'"); expect(h['x-content-type-options']).toBe('nosniff'); expect(h['referrer-policy']).toBe('same-origin');
    const title = html.match(/<title>([^<]*)<\/title>/)![1]; titles.add(title);
    expect(html.match(/<title>/g), path).toHaveLength(1); expect(metaOf(html, 'description')!.length, path).toBeGreaterThan(40);
    expect(canonicalOf(html), path).toBe(origin + path);
    expect(metaOf(html, 'og:url')).toBe(origin + path); expect(metaOf(html, 'og:image')).toBe(`${origin}/brand/og.jpg`); expect(metaOf(html, 'twitter:card')).toBe('summary_large_image');
    const indexed = metaOf(html, 'robots')!.startsWith('index');
    if (!open) expect(indexed, path).toBe(false);
    expect(h['x-robots-tag'], path).toBe(indexed ? undefined : 'noindex');
    // The words are in the page itself.
    const text = words(inRoot(html));
    expect(text.length, path).toBeGreaterThan(300); expect(inRoot(html).match(/<h1[ >]/g), path).toHaveLength(1);
    // Structured data parses, on every page that is offered to search engines.
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]) as { '@context': string; '@graph': { '@type': string }[] });
    expect(blocks.length, path).toBe(indexed ? 1 : 0);
    if (indexed) { expect(blocks[0]['@context']).toBe('https://schema.org'); expect(blocks[0]['@graph'].length).toBeGreaterThan(0); }
    if (indexed && path === '/faq') expect(blocks[0]['@graph'].map((t) => t['@type'])).toContain('FAQPage');
    if (indexed && path === '/how-it-works') expect(blocks[0]['@graph'].map((t) => t['@type'])).toContain('HowTo');
    if (indexed && path === '/') expect(blocks[0]['@graph'].map((t) => t['@type'])).toEqual(expect.arrayContaining(['Organization', 'WebSite', 'SoftwareApplication']));
  }
  expect(titles.size).toBe(APP.length + TEXT.length);
});

test('the files for robots and for language models are there and agree with each other', async ({ page }) => {
  const open = await isOpen(page), get = async (path: string) => { const r = await page.request.get(path); return { status: r.status(), type: r.headers()['content-type'], text: await r.text() }; };
  const robots = await get('/robots.txt'), sitemap = await get('/sitemap.xml'), llms = await get('/llms.txt'), full = await get('/llms-full.txt');
  for (const f of [robots, sitemap]) expect(f.status).toBe(200);
  for (const f of [llms, full]) expect(f.status).toBe(open ? 200 : 404);
  expect(robots.type).toBe('text/plain; charset=utf-8'); expect(sitemap.type).toBe('application/xml; charset=utf-8');
  const listed = [...sitemap.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
  if (open) {
    for (const agent of ['*', 'GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) expect(robots.text).toContain(`User-agent: ${agent}\n`);
    expect(robots.text).toContain('Disallow: /api/'); expect(robots.text).toMatch(/Sitemap: https?:\/\/\S+\/sitemap\.xml/);
    expect(listed).toEqual(expect.arrayContaining(['/', '/checks', '/how-it-works', '/faq']));
  } else { expect(robots.text).toContain('Disallow: /\n'); expect(listed).toEqual([]); }
  // Everything in the sitemap is a page that answers, says it may be indexed, and names itself as canonical.
  for (const path of listed) { const html = await (await page.request.get(path)).text(); expect(metaOf(html, 'robots'), path).toMatch(/^index/); expect(new URL(canonicalOf(html)!).pathname).toBe(path); expect(PRIVATE.some((p) => path.startsWith(p))).toBe(false); }
  if (open) { expect(llms.text).toMatch(/^# \S+/); expect(llms.text).toMatch(/\d+ built-in checks/); expect(full.text).toContain('How the score is computed'); expect(full.text.length).toBeGreaterThan(llms.text.length); }
  const health = await page.request.get('/healthz'); expect(health.status()).toBe(200); expect(await health.text()).toBe('ok\n');
  const manifest = await page.request.get('/site.webmanifest'); expect(manifest.headers()['content-type']).toContain('application/manifest+json'); expect(((await manifest.json()) as { start_url: string }).start_url).toBe('/');
  // The API keeps answering as before, and is never a page for a search engine.
  const api = await page.request.get('/api/session'); expect(api.status()).toBe(200); expect(api.headers()['x-robots-tag']).toBe('noindex'); expect(api.headers()['cache-control']).toBe('no-store');
  expect((await page.request.get('/api/visits')).status()).toBe(process.env.ANALYTICS === '1' ? 401 : 404);
});

test('private pages and unknown addresses stay out of search results', async ({ page }) => {
  for (const path of PRIVATE) {
    const r = await page.request.get(path), html = await r.text();
    expect(r.status(), path).toBe(200); expect(r.headers()['x-robots-tag'], path).toBe('noindex'); expect(metaOf(html, 'robots'), path).toBe('noindex, nofollow'); expect(canonicalOf(html), path).toBeNull();
  }
  const missing = await page.request.get('/no-such-page'), html = await missing.text();
  expect(missing.status()).toBe(404); expect(missing.headers()['content-security-policy']).toContain("default-src 'self'"); expect(metaOf(html, 'robots')).toBe('noindex, nofollow'); expect(words(inRoot(html))).toContain('Nothing here');
  expect((await page.request.get('/no-such-file.png')).status()).toBe(404);
  const moved = await page.request.get('/faq/', { maxRedirects: 0 }); expect(moved.status()).toBe(308); expect(moved.headers().location).toBe('/faq');
  // With a browser the app still draws its own page for a wrong address.
  const r = await page.goto('/no-such-page'); expect(r!.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nothing here'); await expect(page.locator('[data-static]')).toHaveCount(0);
});

for (const path of TEXT) {
  test(`${path}: a browser shows the same words as the page source, once, without a flash`, async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
    page.on('pageerror', (e) => problems.push(e.message));
    const source = await (await page.request.get(path)).text(), article = source.slice(source.indexOf('<article class="text">'), source.indexOf('</article>'));
    // From the first paint on, every frame is asked whether the main heading is there.
    await page.addInitScript(() => {
      const w = window as unknown as { seen: string[] }; w.seen = [];
      const look = () => { const h = document.querySelectorAll('h1'); if (document.body) w.seen.push(h.length === 1 ? h[0].textContent ?? '' : `${h.length} headings`); requestAnimationFrame(look); };
      requestAnimationFrame(look);
    });
    await page.goto(path);
    await expect(page.locator('[data-static]')).toHaveCount(0); // React has taken over
    await expect(page.locator('main h1')).toHaveCount(1); await expect(page.locator('article.text')).toHaveCount(1);
    const h1 = (await page.locator('main h1').textContent()) ?? ''; // the words, not the capitals the style sheet sets them in
    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
    expect(seen.length).toBeGreaterThan(0); expect([...new Set(seen)]).toEqual([h1]);
    expect(words(await page.locator('article.text').innerHTML())).toBe(words(article.slice(article.indexOf('>') + 1)));
    expect(await page.title()).toBe(source.match(/<title>([^<]*)<\/title>/)![1].replace(/&#39;/g, "'").replace(/&amp;/g, '&'));
    await expect(page.locator('#site-page')).toHaveCount(1); // the data is not shown, and the policy lets it be read
    expect(problems).toEqual([]);
    const ids = await page.evaluate(() => [...document.querySelectorAll('[id]')].map((e) => e.id)); expect(new Set(ids).size).toBe(ids.length);
    const axe = await new AxeBuilder({ page }).include('article.text').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
  });
}

test('moving between text pages inside the app fetches the words and renames the tab', async ({ page }) => {
  await page.goto('/faq');
  await page.locator('nav.text-more').getByRole('link', { name: 'How it works' }).click();
  await expect(page).toHaveURL(/\/how-it-works$/); await expect(page.locator('main h1')).toContainText('works'); await expect(page.locator('ol.steps > li').first()).toBeVisible();
  await expect(page).toHaveTitle(/^How it works \| /);
  expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toMatch(/\/how-it-works$/);
  await page.goBack(); await expect(page.locator('main h1')).toHaveText('Questions and answers'); await expect(page.locator('.qa details').first()).toBeVisible();
  // A link to one question lands on it.
  await page.goto('/faq#score'); await expect(page.locator('#score')).toBeInViewport();
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the text pages can be read and the app pages say what they are', async ({ page }) => {
    for (const path of [...TEXT, ...APP]) {
      await page.goto(path);
      await expect(page.locator('h1'), path).toBeVisible(); await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('#root nav[aria-label="Main"] a').first()).toBeVisible();
    }
    await page.goto('/faq'); await page.locator('footer').getByRole('link', { name: 'Privacy' }).click();
    await expect(page.locator('h1')).toHaveText('Privacy'); await expect(page.getByText('sw_wallet')).toBeVisible();
  });
});

test('with JavaScript the app pages do not show their plain version first', async ({ page }) => {
  // Held back, the script cannot draw yet: what is on the screen now is what a visitor sees before the app starts.
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  await page.route('**/assets/*.js', async (route) => { await held; await route.continue(); });
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.locator('[data-static="app"]')).toHaveCount(1);
  await expect(page.locator('[data-static="app"]')).toBeHidden();
  release();
  await expect(page.locator('[data-static]')).toHaveCount(0); await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});
