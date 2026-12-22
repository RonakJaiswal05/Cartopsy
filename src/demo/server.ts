/**
 * Serves the invented shops the way Shopify would: products.json, robots.txt,
 * sitemap, cart Ajax API, a CDN that resizes, and pages rendered from Liquid.
 * Sections installed from the studio are rendered by the same runtime.
 */
import { createServer, type Server } from 'node:http';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRuntime, type Runtime } from '../liquid/runtime.ts';
import { makeCart, makeCollection, makeProduct, type CartLine } from '../liquid/objects.ts';
import type { SectionInstance } from '../liquid/schema.ts';
import { demoStores, type DemoStore } from './catalogue.ts';
import { activeFaults, demoApps, type Repair } from './faults.ts';

export type Slot = 'header' | 'gallery' | 'product_form' | 'product' | 'cart';
export interface Installed { section: string; slot: Slot; instance: SectionInstance; source?: string }
export interface DemoState { repairs: Repair[]; installed: Installed[] }

const IMAGES = resolve('theme/demo/images');
const TEMPLATES = resolve('theme/demo/templates');
const SECTIONS = resolve('theme/sections');
export const sectionSource = (name: string) => readFileSync(join(SECTIONS, `${name}.liquid`), 'utf8');
export const sectionNames = () => readdirSync(SECTIONS).map((f) => f.replace('.liquid', '')).sort();

const fontFiles: Record<string, [string, number][]> = {
  'Gilda Display': [['gilda-display', 400]], Figtree: [['figtree', 400], ['figtree', 600]], 'Rethink Sans': [['rethink-sans', 400], ['rethink-sans', 700]],
  'Bagel Fat One': [['bagel-fat-one', 400]], 'DM Sans': [['dm-sans', 400], ['dm-sans', 600]],
};
export const fontFaces = (families: string[], base = '/cdn/fonts') =>
  [...new Set(families)].flatMap((f) => (fontFiles[f] ?? []).map(([pkg, w]) => `@font-face{font-family:'${f}';font-weight:${w};font-display:swap;src:url(${base}/${pkg}-${w}.woff2) format('woff2')}`)).join('\n');
export function fontFile(name: string): Buffer | null {
  const m = name.match(/^([a-z-]+)-(400|600|700)\.woff2$/);
  if (!m || !Object.values(fontFiles).flat().some(([pkg]) => pkg === m[1])) return null;
  const path = resolve(`node_modules/@fontsource/${m[1]}/files/${m[1]}-latin-${m[2]}-normal.woff2`);
  return existsSync(path) ? readFileSync(path) : null;
}
/** The demo CDN: picks the nearest pre-rendered size for ?width=. */
export function imageFile(name: string, width?: number): Buffer | null {
  const m = name.match(/^([a-z0-9-]+?)(_original)?\.jpg$/);
  if (!m) return null;
  const suffix = m[2] ?? (width && width <= 400 ? '_400' : width && width <= 800 ? '_800' : '');
  for (const s of [suffix, '']) {
    const path = join(IMAGES, `${m[1]}${s}.jpg`);
    if (existsSync(path)) return readFileSync(path);
  }
  return null;
}

const appScript = (kb: number, busyMs: number, handle: string) =>
  `/* ${handle} (invented app) */\n(function(){var t=performance.now();while(performance.now()-t<${busyMs}){Math.sqrt(t)}})();\nwindow.__${handle.replace(/-/g, '_')}="${'x7Kq'.repeat((kb * 1024) / 4)}";`;

const page = (title: string, content: string) => ({ title, content });
const PAGES: Record<string, { title: string; content: string }> = {
  '/pages/about': page('Our story', '<p>We started at a kitchen table and still do most of our thinking there.</p>'),
  '/pages/contact': page('Contact', '<p>Write to hello@example.test and a person will answer within one working day.</p>'),
  '/policies/shipping-policy': page('Delivery', '<p>Orders leave within two working days and arrive three to five days later.</p>'),
  '/policies/refund-policy': page('Returns and refunds', '<p>Send anything back unused within 30 days for a full refund.</p>'),
  '/policies/privacy-policy': page('Privacy', '<p>We keep what we need to send your order and nothing else.</p>'),
};

export interface RunningDemo { store: DemoStore; port: number; server: Server }

export async function startDemoStores(getState: (key: string) => DemoState, basePort: number): Promise<RunningDemo[]> {
  return Promise.all(demoStores.map((store, i) => new Promise<RunningDemo>((done, fail) => {
    const server = createDemoServer(store, () => getState(store.key));
    server.once('error', fail);
    server.listen(basePort ? basePort + i : 0, '127.0.0.1', () => done({ store, server, port: (server.address() as { port: number }).port }));
  })));
}

export function createDemoServer(store: DemoStore, getState: () => DemoState): Server {
  // Pages use host-relative image paths so they work on localhost and on the .test name alike.
  const relative = (src: string) => src.replace(store.shop.url, '');
  const build = (described: boolean) => store.products.map((p) => makeProduct({ ...p, images: p.images.map((i) => ({ ...i, src: relative(i.src), alt: i.alt || !described ? i.alt : p.title })) }, store.shop));
  const products = build(false), described = build(true);
  const templates = Object.fromEntries(readdirSync(TEMPLATES).map((f) => [f.replace('.liquid', ''), readFileSync(join(TEMPLATES, f), 'utf8')]));
  // image_tag reads alt text from the runtime's own products, so each state needs its own runtime.
  const plain: Runtime = createRuntime({ shop: store.shop, products, templates });
  const repaired: Runtime = createRuntime({ shop: store.shop, products: described, templates });
  const { tokens } = store;
  const css = `${fontFaces([tokens.headingFont, tokens.bodyFont])}\n:root{--bg:${tokens.background};--text:${tokens.text};--button:${tokens.button};--button-text:${tokens.buttonText};--accent:${tokens.accent};--heading:'${tokens.headingFont}';--body:'${tokens.bodyFont}';--radius:${tokens.radius}px;--aspect:${store.aspect};--hw:${tokens.headingFont === 'Rethink Sans' ? 700 : 400}}\n${readFileSync(resolve('theme/demo/base.css'), 'utf8')}`;
  const hero = `/cdn/shop/files/${store.hero}.jpg?v=17`;
  const heroHeight = store.hero === 'kettle-hero' ? 700 : 788;

  return createServer((req, res) => {
    const url = new URL(req.url ?? '/', store.shop.url);
    const path = url.pathname;
    const send = (status: number, type: string, body: string | Buffer, extra: Record<string, string> = {}) => res.writeHead(status, { 'content-type': type, 'content-length': Buffer.byteLength(body), ...extra }).end(body);
    const json = (body: unknown, extra: Record<string, string> = {}, status = 200) => send(status, 'application/json; charset=utf-8', JSON.stringify(body), extra);
    const cookie = req.headers.cookie?.match(/(?:^|; )cart=([^;]*)/)?.[1] ?? '';
    const lines: CartLine[] = cookie.split('_').filter(Boolean).slice(0, 20).map((p) => ({ variantId: Number(p.split('x')[0]), quantity: Math.min(99, Number(p.split('x')[1]) || 1) }));
    const saveCart = (next: CartLine[]) => ({ 'set-cookie': `cart=${next.map((l) => `${l.variantId}x${l.quantity}`).join('_')}; Path=/; SameSite=Lax` });

    try {
      if (path.startsWith('/cdn/shop/files/')) {
        const file = imageFile(path.slice(16), Number(url.searchParams.get('width')) || undefined);
        return file ? send(200, 'image/jpeg', file, { 'cache-control': 'public, max-age=31536000' }) : send(404, 'text/plain', 'Not found');
      }
      if (path.startsWith('/cdn/fonts/')) {
        const file = fontFile(path.slice(11));
        return file ? send(200, 'font/woff2', file, { 'cache-control': 'public, max-age=31536000', 'access-control-allow-origin': '*' }) : send(404, 'text/plain', 'Not found');
      }
      if (path === '/cdn/shop/t/1/assets/base.css') return send(200, 'text/css', css);
      const app = path.match(/^\/cdn\/extensions\/[\w-]+\/([a-z-]+)-12\/assets\/app\.js$/);
      if (app) {
        const found = demoApps.find((a) => a.handle === app[1]);
        return found ? send(200, 'text/javascript', appScript(found.kb, found.busyMs, found.handle)) : send(404, 'text/plain', '');
      }
      if (path === '/robots.txt') return send(200, 'text/plain', `User-agent: *\nDisallow: /checkout\nDisallow: /account\nDisallow: /cart/\nSitemap: ${store.shop.url}/sitemap.xml\n`);
      if (path === '/sitemap.xml') return send(200, 'application/xml', `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', '/collections/all', ...products.map((p) => p.url)].map((p) => `<url><loc>${store.shop.url}${p}</loc></url>`).join('')}</urlset>`);
      if (path === '/products.json') return json({ products: store.products.slice(0, Number(url.searchParams.get('limit')) || 30).map(({ rating: _, ...p }) => p) });
      if (path === '/cart.js') return json(cartJson(lines));

      if (path.startsWith('/cart/') && req.method === 'POST') return readBody(req, (body, type) => {
        let next = [...lines];
        const add = (id: number, quantity: number) => {
          const line = next.find((l) => l.variantId === id);
          line ? (line.quantity += quantity) : next.push({ variantId: id, quantity });
        };
        const form = type.includes('json') ? null : new URLSearchParams(type.includes('multipart') ? multipart(body) : body);
        const data = form ? { id: form.get('id'), quantity: form.get('quantity'), items: null } : JSON.parse(body);
        const wanted: { id: number; quantity: number }[] = data.items ?? [data];
        for (const w of wanted) {
          const variant = products.flatMap((p) => p.variants).find((v) => v.id === Number(w.id));
          if (!variant?.available) return json({ status: 422, message: 'Cart Error', description: 'That one is sold out.' }, {}, 422);
          add(variant.id, Math.max(1, Number(w.quantity) || 1));
        }
        if (path === '/cart/clear.js') next = [];
        return path.endsWith('.js') ? json(cartJson(next), saveCart(next)) : res.writeHead(302, { location: '/cart', ...saveCart(next) }).end();
      });

      const state = getState();
      const faults = activeFaults(store.key, state.repairs);
      const shown = faults.no_alt ? products : described, runtime = faults.no_alt ? plain : repaired;
      const product = path.startsWith('/products/') ? shown.find((p) => path === p.url) : null;
      const kind = path === '/' ? 'index' : product ? 'product' : path === '/collections/all' ? 'collection' : path === '/cart' ? 'cart' : PAGES[path] && !(faults.no_policies && !path.endsWith('about')) ? 'page' : null;
      if (!kind) return send(404, 'text/html; charset=utf-8', '<!doctype html><title>Not found</title><h1>Not found</h1>');

      const collection = makeCollection('Shop all', 'all', shown);
      const ctx = { product, cart: lines, collection, pageType: kind, path };
      const slots: Record<string, string> = {};
      const styles = new Set<string>(), scripts = new Set<string>();
      state.installed.forEach((item, i) => {
        const wants = item.slot === 'cart' ? kind === 'cart' : item.slot === 'header' ? true : kind === 'product';
        if (!wants) return;
        const out = runtime.renderSection(item.source ?? sectionSource(item.section), `${item.section}-${i}`, item.instance, ctx);
        slots[item.slot] = (slots[item.slot] ?? '') + out.html;
        styles.add(out.css);
        scripts.add(out.js);
      });
      const description = product ? product.description.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : `${store.heroText} ${store.tagline} from ${store.shop.name}.`;
      const globals = {
        faults, slots, products: shown, hero, hero_height: heroHeight, page: PAGES[path], apps: store.key === 'saltandflax' ? (faults.blocking_apps ? demoApps : demoApps.slice(-1)) : [],
        demo: { key: store.key, tagline: store.tagline, theme: store.theme, hero_title: store.heroTitle, hero_text: store.heroText },
        page_title: product?.title ?? { index: `${store.tagline} | ${store.shop.name}`, collection: `Shop all ${store.shop.name}`, cart: 'Your cart', page: PAGES[path]?.title }[kind as 'index'], page_description: description,
        head: styles.size ? `<style>${[...styles].join('\n')}</style>` : '', foot: scripts.size ? `<script defer>${[...scripts].join('\n')}</script>` : '',
      };
      const content = runtime.renderFile(kind, { ...ctx, globals });
      send(200, 'text/html; charset=utf-8', runtime.renderFile('layout', { ...ctx, globals: { ...globals, content_for_layout: content } }), { 'x-shopid': String(store.theme.id), 'powered-by': 'Shopify', 'cache-control': 'no-store' });
    } catch (error) {
      console.error(`[demo ${store.key}]`, error);
      if (!res.headersSent) send(500, 'text/plain', 'The demo store hit an error.');
    }
  });

  function cartJson(lines: CartLine[]) {
    const cart = makeCart(lines, products, store.shop);
    return { ...cart, items: cart.items.map(({ product: _p, variant: _v, image, ...rest }) => ({ ...rest, image: image?.src })), currency: store.shop.currency };
  }
}

function readBody(req: import('node:http').IncomingMessage, done: (body: string, type: string) => unknown) {
  let body = '';
  req.on('data', (c) => (body = body.length < 100_000 ? body + c : body));
  req.on('end', () => {
    try {
      done(body, req.headers['content-type'] ?? '');
    } catch {
      req.socket.destroy();
    }
  });
}
const multipart = (body: string) => new URLSearchParams([...body.matchAll(/name="([^"]+)"\r\n\r\n([\s\S]*?)\r\n--/g)].map((m) => [m[1], m[2]])).toString();
