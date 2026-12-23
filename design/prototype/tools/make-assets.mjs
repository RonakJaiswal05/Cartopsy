// Makes every picture the design needs, in code: the drawn shop page, the icons, the social preview.
// Run from the repository root:  node design/prototype/tools/make-assets.mjs
// The product's name is read from src/brand.ts, so after a rename you only run this again.
import { chromium } from 'playwright-core';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../../..'), out = resolve(root, 'public/brand');
const brandSrc = readFileSync(resolve(root, 'src/brand.ts'), 'utf8');
const BRAND = { name: /name:\s*'([^']+)'/.exec(brandSrc)?.[1] ?? 'Shop audit', line: /line:\s*"([^"]+)"/.exec(brandSrc)?.[1] ?? /line:\s*'([^']+)'/.exec(brandSrc)?.[1] ?? '' };
const path = [process.env.CHROME_PATH, '/opt/pw-browsers/chromium'].find((p) => p && existsSync(p));
const browser = await chromium.launch(path ? { executablePath: path } : {});
const font = (f) => pathToFileURL(resolve(root, 'src/web/design/fonts', f)).href;
const logo = readFileSync(resolve(out, 'logo.svg'), 'utf8');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

// 1. The shop page, and where its marks are (percent of the picture).
{
  const page = await browser.newPage({ viewport: { width: 390, height: 800 }, deviceScaleFactor: 1.5 });
  await page.goto(pathToFileURL(resolve(here, '../assets/shop.html')).href);
  await page.evaluate(() => document.fonts.ready);
  const marks = await page.evaluate(() => { const H = document.documentElement.scrollHeight; return { width: 390, height: H, marks: Object.fromEntries([...document.querySelectorAll('[data-mark]')].map((el) => { const r = el.getBoundingClientRect(); return [el.dataset.mark, { x: +(r.left / 3.9).toFixed(2), y: +((r.top + scrollY) / H * 100).toFixed(2), w: +(r.width / 3.9).toFixed(2), h: +(r.height / H * 100).toFixed(2) }]; })) }; });
  writeFileSync(resolve(out, 'shop-phone.jpg'), await page.screenshot({ fullPage: true, type: 'jpeg', quality: 62 }));
  writeFileSync(resolve(here, '../assets/shop-marks.json'), JSON.stringify(marks, null, 1));
  await page.close();
}
// 2. Icons.
{
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
  const shoot = async (file, size, pad, bg) => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;background:${bg}"><div style="width:${size - 2 * pad}px;height:${size - 2 * pad}px">${logo}</div></body>`);
    const png = await page.screenshot({ type: 'png', omitBackground: bg === 'transparent' });
    writeFileSync(resolve(out, file), png);
    return png;
  };
  const p32 = await shoot('favicon-32.png', 32, 0, 'transparent');
  await shoot('apple-touch-icon.png', 180, 22, '#f2f1ea');
  await shoot('icon-192.png', 192, 20, '#f2f1ea');
  await shoot('icon-512.png', 512, 56, '#f2f1ea');
  await shoot('icon-maskable-512.png', 512, 112, '#ffe227');
  // An .ico that simply wraps the 32 px PNG.
  const head = Buffer.alloc(22); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); head[6] = 32; head[7] = 32; head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); head.writeUInt32LE(p32.length, 14); head.writeUInt32LE(22, 18);
  writeFileSync(resolve(out, 'favicon.ico'), Buffer.concat([head, p32]));
  await page.close();
}
// 3. The picture that shows when a link is shared: 1200 x 630.
{
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  const shop = pathToFileURL(resolve(out, 'shop-phone.jpg')).href;
  const words = BRAND.line.replace(/\.$/, '').split(' '), per = Math.ceil(words.length / 3), lines = [0, 1, 2].map((i) => words.slice(i * per, (i + 1) * per).join(' ')).filter(Boolean);
  const tmp = resolve(here, '../assets/.og.html');
  writeFileSync(tmp, `<meta charset="utf-8"><style>
    @font-face{font-family:D;src:url(${font('big-shoulders-display-latin-wght-normal.woff2')});font-weight:100 900}
    *{box-sizing:border-box;margin:0} body{width:1200px;height:630px;background:#f2f1ea;color:#121210;overflow:hidden;position:relative;font-family:D}
    h1{position:absolute;left:56px;top:150px;font:900 140px/.84 D;text-transform:uppercase;white-space:nowrap}
    .top{position:absolute;left:56px;top:44px;display:flex;align-items:center;gap:14px;font:900 46px/1 D;text-transform:uppercase;letter-spacing:.02em} .top div{width:58px;height:58px}
    .rule{position:absolute;left:0;right:0;top:118px;border-top:6px solid #121210}
    .phone{position:absolute;right:70px;top:150px;width:330px;height:560px;background:#121210;border-radius:14px;padding:10px;rotate:4deg} .phone i{display:block;height:100%;background:url(${shop}) 0 -72px/100% auto;border-radius:4px}
    .s{position:absolute;padding:10px 16px 12px;border-radius:4px;font:900 40px/.9 D;text-transform:uppercase;box-shadow:0 2px 0 rgb(18 18 16/.35),0 6px 10px -2px rgb(18 18 16/.3)}
    .n{position:absolute;display:grid;place-items:center;width:58px;height:50px;background:#f5450f;border-radius:4px;font:900 40px/1 D;box-shadow:0 2px 0 rgb(18 18 16/.35)}
    .bar{position:absolute;left:56px;bottom:40px;width:300px;height:46px;background:repeating-linear-gradient(90deg,#121210 0 3px,#0000 3px 7px,#121210 7px 9px,#0000 9px 12px,#121210 12px 18px,#0000 18px 21px,#121210 21px 22px,#0000 22px 28px)}
  </style><div class="top"><div>${logo}</div>${esc(BRAND.name)}</div><div class="rule"></div>
  <h1>${lines.map(esc).join('<br>')}.</h1>
  <div class="phone"><i></i></div>
  <span class="n" style="right:360px;top:200px;rotate:-8deg">1</span><span class="n" style="right:50px;top:470px;rotate:6deg;background:#ffe227">2</span><span class="n" style="right:372px;top:540px;rotate:-4deg">3</span>
  <span class="s" style="left:56px;bottom:44px;background:#ffe227;rotate:-3deg">A score. The problems, marked. The fixes.</span>
`);
  await page.goto(pathToFileURL(tmp).href);
  await page.evaluate(() => document.fonts.ready);
  rmSync(tmp);
  writeFileSync(resolve(out, 'og.jpg'), await page.screenshot({ type: 'jpeg', quality: 82 }));
  await page.close();
}
// 4. The manifest.
writeFileSync(resolve(out, 'site.webmanifest'), JSON.stringify({ name: BRAND.name, short_name: BRAND.name, description: BRAND.line, start_url: '/', display: 'standalone', background_color: '#f2f1ea', theme_color: '#f2f1ea', icons: [{ src: '/brand/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/brand/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/brand/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] }, null, 1));
await browser.close();
console.log('made', BRAND.name);
