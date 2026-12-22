import baseCss from '../../theme/demo/base.css?raw';
import type { StoreProfile } from '../inspect/crawl.ts';
import type { Tokens } from '../inspect/types.ts';
import { contrast, mix, parseColor, readableOn } from '../liquid/color.ts';
import { makeCollection, makeProduct, type CartLine, type RawProduct } from '../liquid/objects.ts';
import { createRuntime, type ImageUrl } from '../liquid/runtime.ts';
import { presetInstance, type SectionInstance, type SectionSchema, type Setting } from '../liquid/schema.ts';
import { CART_PAGE, PRODUCT_PAGE } from './page.ts';

export interface StudioShop { host: string; key?: string; name: string; currency: string; moneyFormat: string; products: RawProduct[]; tokens: Tokens; imageUrl?: ImageUrl; fontCss?: string }
export const toShop = (host: string, p: StoreProfile): StudioShop => ({ host, name: p.name, currency: p.currency, moneyFormat: p.moneyFormat, products: p.products, tokens: p.tokens });

export type Slot = 'gallery' | 'product_form' | 'product' | 'cart';
const SLOT: Record<string, Slot> = { 'sw-product-gallery': 'gallery', 'sw-delivery-estimate': 'product_form', 'sw-size-help': 'product_form', 'sw-free-shipping-progress': 'cart' };
export const slotOf = (name: string): Slot => SLOT[name] ?? 'product';

/** What the frame needs to stand in for the shop's cart. */
interface CatalogueLine { id: number; title: string; price: number; available: boolean }
export interface Frame { html: string; css: string; js: string; catalogue: CatalogueLine[]; cart: CartLine[]; alone: boolean }

const cssName = (s: string) => s.replace(/[^\w \-]/g, '');
const cssColor = (s: string, fallback: string) => String(parseColor(s) ?? fallback);
export function shopCss(shop: StudioShop): string {
  const t = shop.tokens;
  const faces = shop.fontCss ?? (t.fontFaces ?? []).filter((f) => /^https?:\/\/[^\s"')]+$/.test(f.url)).map((f) => `@font-face{font-family:'${cssName(f.family)}';font-weight:${f.weight.replace(/[^\d ]/g, '') || 400};font-style:${f.style === 'italic' ? 'italic' : 'normal'};font-display:swap;src:url("${f.url}")}`).join('\n');
  return `${faces}\n:root{--bg:${cssColor(t.background, '#ffffff')};--text:${cssColor(t.text, '#111111')};--button:${cssColor(t.button, '#111111')};--button-text:${cssColor(t.buttonText, '#ffffff')};--accent:${cssColor(t.accent, '#111111')};--heading:'${cssName(t.headingFont)}';--body:'${cssName(t.bodyFont)}';--radius:${Math.min(40, Math.max(0, Number(t.radius) || 0))}px;--aspect:1;--hw:${/sans|grotesk|inter/i.test(t.headingFont) ? 700 : 400}}\n${baseCss}`;
}

/** One runtime per shop. Building it converts every product, so it is kept. */
export function openShop(shop: StudioShop) {
  const info = { name: shop.name, domain: shop.host, url: `https://${shop.host}`, currency: shop.currency, moneyFormat: shop.moneyFormat, locale: 'en' };
  const products = shop.products.map((p) => makeProduct(p, info));
  const runtime = createRuntime({ shop: info, products, imageUrl: shop.imageUrl });
  const css = shopCss(shop);
  const catalogue = products.flatMap((p) => p.variants.map((v) => ({ id: v.id, title: p.title, price: v.price, available: v.available })));
  return {
    shop, products, runtime,
    render(o: { name: string; source: string; instance: SectionInstance; product?: string; cart?: number; locale?: string; alone?: boolean }): Frame {
      const slot = slotOf(o.name);
      const product = products.find((p) => p.handle === o.product) ?? products[0] ?? null;
      const cart: CartLine[] = products.flatMap((p) => p.variants.filter((v) => v.available).slice(0, 1)).slice(0, o.cart ?? 0).map((v) => ({ variantId: v.id, quantity: 1 }));
      const ctx = { product, cart, collection: makeCollection('All', 'all', products), pageType: slot === 'cart' ? 'cart' : 'product', locale: o.locale, designMode: true };
      const out = runtime.renderSection(o.source, 'studio', o.instance, ctx);
      // Going to the cart after adding would leave the preview, so here it always stays.
      const section = out.html.replace(/data-after="cart"/g, 'data-after="stay"');
      const html = o.alone ? `<main>${section}</main>` : runtime.renderTemplate(slot === 'cart' ? CART_PAGE : PRODUCT_PAGE, { ...ctx, globals: { products: products.filter((p) => p !== product), slots: { [slot]: section } } });
      return { html, css: `${css}\n${out.css}`, js: out.js, catalogue, cart, alone: !!o.alone };
    },
  };
}
export type OpenShop = ReturnType<typeof openShop>;

/** Starts a section off in the shop's own colours, corners and products. */
export function dress(schema: SectionSchema, shop: StudioShop): SectionInstance {
  const instance = presetInstance(schema);
  const { tokens: t } = shop;
  const bg = parseColor(t.background), accent = parseColor(t.accent);
  // An accent that is hard to see on the page would make a poor bar or icon.
  const marks = bg && accent && contrast(bg, accent) >= 3 ? t.accent : t.text;
  const colours: Record<string, string> = { background: t.background, text: t.text, button: t.button, button_text: t.buttonText, accent: marks, bar: marks, stars: marks, highlight: bg && accent ? String(mix(accent, bg, 14)).slice(0, 7) : t.background, accent_text: readableOn(parseColor(marks)!) };
  const fit = (s: Setting, v: number) => Math.min(s.max ?? v, Math.max(s.min ?? v, Math.round(v / (s.step ?? 1)) * (s.step ?? 1)));
  const stocked = shop.products.filter((p) => p.variants.some((v) => v.available));
  const pick = stocked.length ? stocked : shop.products;
  const photos = pick.flatMap((p) => p.images.slice(0, 1).map((i) => i.src));
  let photo = 0;
  for (const s of schema.settings ?? []) {
    if (!s.id) continue;
    if (s.type === 'color' && colours[s.id]) instance.settings[s.id] = colours[s.id];
    if (s.id === 'radius' && s.type === 'range') instance.settings.radius = fit(s, t.radius);
    if (s.type === 'product_list') instance.settings[s.id] = pick.slice(0, 3).map((p) => p.handle);
    if (s.type === 'image_picker' && s.id !== 'guide') instance.settings[s.id] = photos[photo++ % Math.max(1, photos.length)] ?? null;
  }
  let next = 0;
  for (const b of instance.blocks) for (const s of schema.blocks?.find((x) => x.type === b.type)?.settings ?? []) if (s.type === 'product' && s.id) b.settings[s.id] = pick[next++]?.handle ?? null;
  return instance;
}
