// The proof: screenshots at 390 and 1360 px, axe on every prototype (light, and home in dark),
// no sideways scroll at 320 px, and the weight of what a page loads.
// Run from the repository root:  node design/prototype/tools/proof.mjs [folder for the screenshots]
import { chromium } from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const out = resolve(process.argv[2] ?? 'design-shots');
mkdirSync(out, { recursive: true });
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
const server = createServer((req, res) => {
  const file = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
}).listen(0);
const base = `http://localhost:${server.address().port}/design/prototype/`;
const path = [process.env.CHROME_PATH, '/opt/pw-browsers/chromium'].find((p) => p && existsSync(p));
const browser = await chromium.launch(path ? { executablePath: path } : {});
const pages = ['home', 'report', 'plans', 'text'];
let bad = 0;
const walk = async (page) => { const h = await page.evaluate(() => document.documentElement.scrollHeight); for (let y = 0; y < h; y += 300) { await page.evaluate((v) => scrollTo(0, v), y); await page.waitForTimeout(60); } await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(500); };

for (const name of pages) {
  for (const width of [390, 1360]) {
    const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 850 }, deviceScaleFactor: 2, hasTouch: width === 390, isMobile: width === 390 });
    const page = await ctx.newPage();
    const loaded = [];
    page.on('response', async (r) => { try { loaded.push([r.url(), (await r.body()).length]); } catch { /* cached */ } });
    page.on('pageerror', (e) => { bad++; console.log('PAGE ERROR', name, e.message); });
    page.on('console', (m) => { if (m.type() === 'error') { bad++; console.log('CONSOLE', name, m.text()); } });
    await page.goto(`${base}${name}.html`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(out, `${name}-${width}-top.png`) });
    await walk(page);
    await page.screenshot({ path: join(out, `${name}-${width}.png`), fullPage: true });
    if (width === 1360) {
      const sum = (re) => loaded.filter(([u]) => re.test(u)).reduce((a, [, n]) => a + n, 0);
      console.log(`${name}: html ${(sum(/\.html$/) / 1024).toFixed(1)} KB, fonts ${(sum(/\.woff2$/) / 1024).toFixed(1)} KB, images ${(sum(/\.(jpg|png|svg)$/) / 1024).toFixed(1)} KB, requests ${loaded.length}`);
    }
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
    for (const v of axe.violations) { bad++; console.log(`AXE ${name} ${width}: ${v.id} (${v.nodes.length}) ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`); }
    await ctx.close();
  }
  // 320 px: nothing may stick out sideways.
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto(`${base}${name}.html`, { waitUntil: 'networkidle' });
  await walk(page);
  const over = await page.evaluate(() => { const w = document.documentElement.clientWidth, list = []; for (const el of document.querySelectorAll('body *')) { const r = el.getBoundingClientRect(); if (r.width && r.right > w + 1 && !el.closest('.scroll, .tabs, .bar nav, .seg, pre, .thrown, .foot__name, .shot__view')) list.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} ${Math.round(r.right)}`); } return { doc: document.documentElement.scrollWidth, w, list: list.slice(0, 6) }; });
  if (over.doc > over.w || over.list.length) { bad++; console.log(`OVERFLOW ${name} at 320: page ${over.doc}/${over.w}`, over.list.join(', ')); } else console.log(`${name}: no sideways scroll at 320`);
  await page.screenshot({ path: join(out, `${name}-320.png`), fullPage: true });
  await ctx.close();
}
// Dark, and the tabs of the report.
{
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  for (const name of pages) {
    await page.goto(`${base}${name}.html`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await walk(page);
    if (name === 'home' || name === 'report') await page.screenshot({ path: join(out, `${name}-1360-dark.png`), fullPage: true });
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    for (const v of axe.violations) { bad++; console.log(`AXE dark ${name}: ${v.id} (${v.nodes.length}) ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`); }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
  await page.goto(`${base}report.html`, { waitUntil: 'networkidle' });
  for (const id of ['words', 'doubts', 'tests', 'measured', 'ask']) {
    await page.click(`#t-${id}`);
    await page.waitForTimeout(250);
    await page.screenshot({ path: join(out, `report-1360-tab-${id}.png`) });
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    for (const v of axe.violations) { bad++; console.log(`AXE report tab ${id}: ${v.id} ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`); }
  }
  // The crazy parts, caught in the act.
  await page.goto(`${base}home.html`, { waitUntil: 'networkidle' });
  for (const [x, y] of [[300, 180], [760, 330], [1100, 520], [520, 470]]) await page.mouse.click(x, y);
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(out, 'home-1360-thrown.png') });
  for (const [i, sel] of ['[data-step]:nth-child(2)', '[data-step]:nth-child(4)'].entries()) { await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), sel); await page.waitForTimeout(1200); await page.screenshot({ path: join(out, `home-1360-story-${i + 1}.png`) }); }
  await ctx.close();
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mp = await m.newPage();
  await mp.goto(`${base}home.html`, { waitUntil: 'networkidle' });
  await mp.evaluate(() => document.querySelector('[data-step]:nth-child(3)').scrollIntoView({ block: 'center' }));
  await mp.waitForTimeout(1200);
  await mp.screenshot({ path: join(out, 'home-390-story.png') });
  await m.close();
}
// Weights.
const css = ['fonts', 'tokens', 'base', 'components', 'screens', 'motion'].map((f) => readFileSync(join(root, 'src/web/design', `${f}.css`)));
const all = Buffer.concat(css), js = readFileSync(join(root, 'src/web/design/fx.js'));
console.log(`\nCSS ${(all.length / 1024).toFixed(1)} KB, gzipped ${(gzipSync(all, { level: 9 }).length / 1024).toFixed(1)} KB (budget 30)`);
console.log(`JS (fx.js) ${(js.length / 1024).toFixed(1)} KB, gzipped ${(gzipSync(js, { level: 9 }).length / 1024).toFixed(1)} KB`);
for (const f of ['src/web/design/fonts/big-shoulders-display-latin-wght-normal.woff2', 'src/web/design/fonts/instrument-sans-latin-wght-normal.woff2', 'public/brand/shop-phone.jpg', 'public/brand/og.jpg', 'public/brand/logo.svg', 'public/brand/favicon.svg', 'public/brand/favicon.ico', 'public/brand/favicon-32.png', 'public/brand/apple-touch-icon.png', 'public/brand/icon-192.png', 'public/brand/icon-512.png', 'public/brand/icon-maskable-512.png']) console.log(`${f} ${(statSync(join(root, f)).size / 1024).toFixed(1)} KB`);
await browser.close(); server.close();
console.log(bad ? `\n${bad} problems` : '\nall clean');
process.exit(bad ? 1 : 0);
