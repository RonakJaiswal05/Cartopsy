/**
 * Opens pages in a real browser and measures them. Everything the browser
 * fetches goes through the guard proxy, the profile is thrown away after each
 * inspection, and the page's scripts never run anywhere near our own origin.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from 'playwright-core';
import { startGuardProxy, type GuardProxy } from '../net/proxy.ts';
import { GuardError } from '../net/guard.ts';
import { appOf } from './parse.ts';
import type { Resource, Tokens, View } from './types.ts';

/** A consent or sign-up pop-up would hide the page in every screenshot, so it is put out of sight. Nothing is accepted or clicked. */
const HIDE_POPUPS = `(() => {
  const words = /cookie|consent|gdpr|newsletter|subscribe|sign up|% off your|klaviyo|onetrust/i, w = innerWidth, h = innerHeight;
  const safe = (el) => el && !/^(html|body|main|header)$/.test(el.localName) && !el.querySelector('main,h1');
  for (let round = 0; round < 5; round++) {
    let found = null;
    for (const [x, y] of [[0.5, 0.5], [0.5, 0.3], [0.5, 0.7], [0.5, 0.9], [0.15, 0.93]]) {
      let el = document.elementFromPoint(w * x, h * y), best = null;
      for (; safe(el); el = el.parentElement) { const s = getComputedStyle(el); if (/fixed|absolute|sticky/.test(s.position) || el.localName === 'dialog' || el.shadowRoot || Number(s.zIndex) > 100) best = el; }
      if (best && words.test([best.id, best.className, best.localName, best.title, best.textContent.slice(0, 3000), best.shadowRoot ? best.shadowRoot.textContent.slice(0, 3000) : ''].join(' '))) { found = best; break; }
    }
    if (!found) break;
    found.style.setProperty('display', 'none', 'important');
  }
})()`;
const COLLECT = readFileSync(join(fileURLToPath(new URL('.', import.meta.url)), 'collect.browser.js'), 'utf8');
/**
 * Installed before any page script, so nothing is missed. Shifts are counted even
 * when Chrome says `hadRecentInput`: nobody touches the page while we measure, but
 * phone emulation sets that flag at the start and would hide the worst shifts.
 */
const OBSERVE = `(() => {
  const lab = (window.__storewright = { cls: 0, shifted: [], long: 0, lcp: null });
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) lab.lcp = { time: e.startTime, el: e.element, url: e.url }; }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) { lab.cls += e.value; for (const s of e.sources || []) if (s.node && lab.shifted.length < 40) lab.shifted.push({ el: s.node.nodeType === 1 ? s.node : s.node.parentElement, size: e.value * s.currentRect.width * s.currentRect.height }); } }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) lab.long += e.duration; }).observe({ type: 'longtask', buffered: true });
  } catch {}
})();`;

export const PROFILES = {
  phone: { width: 390, height: 844, dpr: 2, mobile: true, cpu: 4, network: { latency: 165, down: 1_012_500, up: 84_375 }, label: 'Phone, 390 x 844, processor slowed 4 times, fast 4G (8.1 Mbit/s, 165 ms)' },
  desktop: { width: 1280, height: 900, dpr: 1, mobile: false, cpu: 1, network: null, label: 'Desktop, 1280 x 900, not slowed' },
} as const;
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36 StorewrightInspector/1.0';
const DESKTOP_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 StorewrightInspector/1.0';

let sandbox = true;
/** Chrome's own sandbox stays on. It cannot start as root, which is common in containers, and only then is it left out, with a warning. */
export async function launchBrowser(proxy?: string): Promise<Browser | null> {
  if (process.env.STOREWRIGHT_BROWSER === 'off') return null;
  // WebRTC and QUIC use UDP, which would go around the proxy and so around the address check.
  const args = ['--disable-dev-shm-usage', '--disable-background-networking', '--force-color-profile=srgb', '--hide-scrollbars', '--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--webrtc-ip-handling-policy=disable_non_proxied_udp'];
  const options = { args, ...(proxy ? { proxy: { server: proxy, bypass: '<-loopback>' } } : {}) };
  const path = [process.env.CHROME_PATH, '/opt/pw-browsers/chromium'].find((p) => p && existsSync(p));
  const attempts = path ? [{ executablePath: path }] : [{ channel: 'chrome' }, { channel: 'msedge' }, { channel: 'chromium' }];
  for (const chromiumSandbox of sandbox ? [true, false] : [false]) {
    for (const a of attempts) {
      try {
        const browser = await chromium.launch({ ...options, ...a, chromiumSandbox, timeout: 20_000 });
        if (sandbox && !chromiumSandbox) {
          sandbox = false;
          console.warn('[browser] Chrome could not start with its sandbox (usual when running as root in a container), so it runs without. Run Storewright as a normal user to get it back.');
        }
        return browser;
      } catch { /* try the next one */ }
    }
  }
  return null;
}

type Rendered = { view: View; tokens: Tokens; html: string; widgetText: string };
export interface Renderer {
  /** Pages that had to be cut off. */
  readonly hung: number;
  render(url: string, device: 'phone' | 'desktop', shotName: string, limitMs?: number): Promise<Rendered>;
  close(): Promise<void>;
}
/** Playwright kills a browser that does not close by itself, so nobody has to wait for that. */
const shut = (b: Browser | null) => Promise.race([b?.close().catch(() => {}), new Promise<void>((r) => setTimeout(r, 4000).unref())]);

export async function startRenderer(shotDir: string): Promise<Renderer | null> {
  const proxy: GuardProxy = await startGuardProxy();
  let browser = await launchBrowser(proxy.url), hung = 0, closed = false;
  if (!browser) {
    await proxy.close();
    return null;
  }
  return {
    get hung() { return hung; },
    async render(url, device, shotName, limitMs = 45_000) {
      if (closed) throw new Error('The browser is closed');
      const mine = (browser ??= await launchBrowser(proxy.url));
      if (!mine) throw new Error('The browser did not start again');
      // A script that never ends blocks every question we ask the page, with no error. Only killing the browser helps.
      let timer: NodeJS.Timeout | undefined;
      const work = measure(mine, proxy, shotDir, url, device, shotName);
      work.catch(() => {});
      try {
        return await Promise.race([work, new Promise<never>((_, no) => {
          timer = setTimeout(() => { hung++; if (browser === mine) browser = null; void shut(mine); no(new GuardError('timeout', 'The page never came to rest.')); }, limitMs);
        })]);
      } finally {
        clearTimeout(timer);
      }
    },
    async close() {
      closed = true;
      await Promise.all([shut(browser), proxy.close()]);
    },
  };
}

async function measure(browser: Browser, proxy: GuardProxy, shotDir: string, url: string, device: 'phone' | 'desktop', shotName: string): Promise<Rendered> {
  const profile = PROFILES[device];
  const context = await browser.newContext({
    viewport: { width: profile.width, height: profile.height }, deviceScaleFactor: profile.dpr, isMobile: profile.mobile, hasTouch: profile.mobile,
    userAgent: profile.mobile ? PHONE_UA : DESKTOP_UA, locale: 'en-GB', acceptDownloads: false, serviceWorkers: 'block', permissions: [],
  });
  try {
    await context.addInitScript(OBSERVE);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('dialog', (d) => void d.dismiss().catch(() => {}));
    context.on('page', (p) => p !== page && void p.close().catch(() => {}));
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    if (profile.network) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: profile.network.latency, downloadThroughput: profile.network.down, uploadThroughput: profile.network.up });
    if (profile.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });

    const live = new Map<string, Resource & { start: number }>();
    const host = new URL(url).hostname.replace(/^www\./, '');
    cdp.on('Network.requestWillBeSent', (e) => live.size < 3000 && live.set(e.requestId, { url: e.request.url.slice(0, 2000), type: (e.type ?? 'Other').toLowerCase(), bytes: 0, ms: 0, blocking: (e as { renderBlockingBehavior?: string }).renderBlockingBehavior === 'Blocking', thirdParty: isThirdParty(e.request.url, host), app: appOf(e.request.url), start: e.timestamp }));
    cdp.on('Network.loadingFinished', (e) => {
      const r = live.get(e.requestId);
      if (r) (r.bytes = Math.max(0, e.encodedDataLength)), (r.ms = Math.round((e.timestamp - r.start) * 1000));
    });

    let timedOut = false;
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25_000 });
    await page.waitForLoadState('load', { timeout: 18_000 }).catch(() => (timedOut = true));
    await page.waitForTimeout(600);
    // LCP is final once the page is touched, so read it before scrolling.
    const early = (await page.evaluate('({ lcp: window.__storewright.lcp && window.__storewright.lcp.time, cls: window.__storewright.cls, long: window.__storewright.long, _: (window.__storewright.early = window.__storewright.lcp && { ...window.__storewright.lcp }) && 0 })')) as { lcp: number | null; cls: number; long: number };
    const transferEarly = [...live.values()].reduce((n, r) => n + r.bytes, 0);
    // Undo the slow-down, then walk the page so lazy pictures load for the screenshot.
    if (profile.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    if (profile.network) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await page.evaluate(`(async () => { for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 7000); y += innerHeight * 0.8) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } scrollTo(0, 0); await new Promise((r) => setTimeout(r, 250)); })()`).catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});

    await page.evaluate(HIDE_POPUPS).catch(() => {});
    const data = (await page.evaluate(COLLECT)) as Omit<View, 'device' | 'shot' | 'width' | 'screen' | 'dpr' | 'resources' | 'transferBytes' | 'blocked' | 'timedOut' | 'views'> & { tokens: Tokens; html: string; widgetText: string };
    const { tokens, html, widgetText, ...rest } = data;
    const height = Math.min(rest.height, 5600);
    await page.evaluate(HIDE_POPUPS).catch(() => {}); // some arrive late
    const jpeg = await page.screenshot({ type: 'jpeg', quality: 72, scale: device === 'phone' ? 'device' : 'css', clip: { x: 0, y: 0, width: profile.width, height }, fullPage: true, animations: 'disabled', timeout: 12_000 });
    writeFileSync(join(shotDir, shotName), jpeg);
    const views = await pieces(page, shotDir, shotName, device, height);

    const resources = [...live.values()].filter((r) => !r.url.startsWith('data:')).map(({ start: _, ...r }) => r);
    const bytes = new Map(resources.map((r) => [r.url, r.bytes]));
    for (const i of rest.images) i.bytes = bytes.get(i.src) ?? 0;
    return {
      tokens, html: String(html).slice(0, 5_000_000), widgetText: String(widgetText).slice(0, 60_000),
      view: { ...rest, lcpMs: early.lcp ? Math.round(early.lcp) : rest.lcpMs, cls: Math.round(early.cls * 1000) / 1000, longTaskMs: Math.round(early.long), device, shot: shotName, width: profile.width, height, screen: profile.height, dpr: profile.dpr, resources: resources.sort((a, b) => b.bytes - a.bytes).slice(0, 200), transferBytes: Math.max(transferEarly, 0), blocked: proxy.blocked.length, timedOut, views, texts: cleanTexts(rest.texts) },
    };
  } finally {
    await context.close();
  }
}

/** Pages come from strangers, and this list came from inside one. */
const cleanTexts = (list: unknown): View['texts'] => (Array.isArray(list) ? list : []).slice(0, 500).flatMap((x) => {
  const b = x?.box, ok = typeof x?.t === 'string' && b && [b.x, b.y, b.w, b.h].every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 100_000);
  return ok ? [{ t: x.t.slice(0, 400), box: { x: b.x, y: b.y, w: b.w, h: b.h } }] : [];
});

/** How many screens' worth of pieces Claude gets of each page. One tall picture would be shrunk until nobody can read it. */
const PIECE = { phone: { h: 1000, most: 3 }, desktop: { h: 900, most: 1 } };
async function pieces(page: import('playwright-core').Page, shotDir: string, shotName: string, device: 'phone' | 'desktop', height: number): Promise<View['views']> {
  const { width, dpr } = PROFILES[device], { h, most } = PIECE[device], out: View['views'] = [];
  for (let i = 0; i < most && i * h < height - 60; i++) {
    const file = shotName.replace(/\.jpg$/, `-part${i + 1}.jpg`), tall = Math.min(h, height - i * h);
    try {
      writeFileSync(join(shotDir, file), await page.screenshot({ type: 'jpeg', quality: 70, scale: device === 'phone' ? 'device' : 'css', clip: { x: 0, y: i * h, width, height: tall }, fullPage: true, animations: 'disabled', timeout: 8000 }));
      out.push({ file, device, from: i * h, w: width * (device === 'phone' ? dpr : 1), h: tall * (device === 'phone' ? dpr : 1) });
    } catch { break; }
  }
  return out;
}

/** Same shop, or Shopify serving the shop's own files. */
function isThirdParty(url: string, host: string): boolean {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '');
    return !(h === host || h.endsWith(`.${host}`) || h === 'cdn.shopify.com' || h.endsWith('.shopifycdn.com') || h.endsWith('.myshopify.com') || h.endsWith('.shopify.com') || h === 'shop.app' || h.endsWith('.shop.app'));
  } catch {
    return false;
  }
}
