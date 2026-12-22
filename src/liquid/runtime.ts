/**
 * Runs Shopify section files outside Shopify.
 *
 * liquidjs supplies the language; this file supplies what Shopify adds to it:
 * the form, style and section tags, the money / image / colour / translation
 * filters, and the objects a section can see. It has no Node dependency, so
 * the same code renders the studio preview in the browser, the demo stores on
 * the server, and the fixtures in the tests.
 */
import { Hash, Liquid, Tag, type Context, type Emitter, type TagToken, type Template, type TopLevelToken, type Tokenizer, type Parser } from 'liquidjs';
import { ColorDrop, mix, parseColor, contrast, over } from './color.ts';
import { ImageDrop, makeCart, type CartLine, type ProductDrop, type Shop } from './objects.ts';
import { splitSection, type BlockInstance, type SectionInstance, type SectionParts, type Setting } from './schema.ts';

export const escapeHtml = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Order the arguments of a tag: quoted or bare positional values first, then key: value pairs. */
function splitArgs(args: string): { positional: string[]; named: string } {
  const parts = args.match(/(?:[^,'"]|'[^']*'|"[^"]*")+/g)?.map((p) => p.trim()).filter(Boolean) ?? [];
  const firstNamed = parts.findIndex((p) => /^[\w-]+\s*:/.test(p));
  const cut = firstNamed < 0 ? parts.length : firstNamed;
  return { positional: parts.slice(0, cut), named: parts.slice(cut).join(', ') };
}

abstract class BlockTag extends Tag {
  tpls: Template[] = [];
  constructor(token: TagToken, remain: TopLevelToken[], liquid: Liquid, parser: Parser) {
    super(token, remain, liquid);
    const end = `end${token.name}`;
    while (remain.length) {
      const next = remain.shift()!;
      if ((next as TagToken).name === end) return;
      this.tpls.push(parser.parseToken(next, remain));
    }
    throw new Error(`{% ${token.name} %} is never closed`);
  }
}

class FormTag extends BlockTag {
  positional: string[];
  named: Hash;
  constructor(token: TagToken, remain: TopLevelToken[], liquid: Liquid, parser: Parser) {
    super(token, remain, liquid, parser);
    const { positional, named } = splitArgs(token.args);
    this.positional = positional;
    this.named = new Hash(named);
  }
  *render(ctx: Context, emitter: Emitter): Generator<unknown, void, unknown> {
    const kind = String(yield this.liquid._evalValue(this.positional[0], ctx));
    const subject = this.positional[1] ? ((yield this.liquid._evalValue(this.positional[1], ctx)) as { id?: number } | null) : null;
    const attrs = (yield this.named.render(ctx)) as Record<string, unknown>;
    const action = { product: '/cart/add', cart: '/cart', contact: '/contact#contact_form', customer: '/contact#contact_form', localization: '/localization' }[kind] ?? `/${kind}`;
    const extra = Object.entries(attrs).filter(([k, v]) => k !== 'return_to' && v != null && v !== false).map(([k, v]) => ` ${k}="${escapeHtml(v)}"`).join('');
    emitter.write(`<form method="post" action="${action}" accept-charset="UTF-8"${kind === 'product' ? ' enctype="multipart/form-data"' : ''}${extra}><input type="hidden" name="form_type" value="${escapeHtml(kind)}"><input type="hidden" name="utf8" value="✓">`);
    ctx.push({ form: { id: attrs.id, 'posted_successfully?': false, errors: null } });
    yield this.liquid.renderer.renderTemplates(this.tpls, ctx, emitter);
    ctx.pop();
    if (kind === 'product' && subject?.id) emitter.write(`<input type="hidden" name="product-id" value="${subject.id}">`);
    emitter.write('</form>');
  }
}
class StyleTag extends BlockTag {
  *render(ctx: Context, emitter: Emitter): Generator<unknown, void, unknown> {
    emitter.write('<style data-shopify>');
    yield this.liquid.renderer.renderTemplates(this.tpls, ctx, emitter);
    emitter.write('</style>');
  }
}

export type Messages = Record<string, unknown>;
const lookup = (messages: Messages | undefined, path: string): unknown => path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Messages)[k] : undefined), messages);

export function translate(messages: Messages, key: string, vars: Record<string, unknown> = {}, fallback?: Messages): string {
  let found = lookup(messages, key) ?? lookup(fallback, key);
  if (found && typeof found === 'object') {
    const count = Number(vars.count ?? 0);
    const forms = found as Record<string, string>;
    found = (count === 0 && forms.zero) || (count === 1 ? forms.one : forms.other) || forms.other;
  }
  if (typeof found !== 'string') return `Translation missing: ${key}`;
  const raw = key.endsWith('_html');
  return found.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name) => (raw ? String(vars[name] ?? '') : escapeHtml(vars[name] ?? '')));
}

export function formatMoney(cents: unknown, format: string): string {
  if (cents == null || cents === '' || Number.isNaN(Number(cents))) return '';
  const value = Number(cents) / 100;
  const group = (n: string, thousands: string) => n.replace(/\B(?=(\d{3})+(?!\d))/g, thousands);
  const make = (decimals: number, thousands: string, point: string) => {
    const [whole, part] = Math.abs(value).toFixed(decimals).split('.');
    return (value < 0 ? '-' : '') + group(whole, thousands) + (part ? point + part : '');
  };
  return format.replace(/\{\{\s*(\w+)\s*\}\}/, (_, kind) => {
    switch (kind) {
      case 'amount_no_decimals': return make(0, ',', '.');
      case 'amount_with_comma_separator': return make(2, '.', ',');
      case 'amount_no_decimals_with_comma_separator': return make(0, '.', ',');
      case 'amount_with_space_separator': return make(2, ' ', ',');
      case 'amount_with_apostrophe_separator': return make(2, "'", '.');
      default: return make(2, ',', '.');
    }
  });
}

export type ImageUrl = (src: string, opts: { width?: number; height?: number; crop?: string }) => string;
const cdnImageUrl: ImageUrl = (src, o) => {
  if (src.startsWith('data:')) return src;
  const extra = (['width', 'height', 'crop'] as const).filter((k) => o[k]).map((k) => `${k}=${o[k]}`);
  return extra.length ? `${src}${src.includes('?') ? '&' : '?'}${extra.join('&')}` : src;
};
const named = (args: unknown[]) => Object.fromEntries(args.filter((a): a is [string, unknown] => Array.isArray(a) && a.length === 2)) as Record<string, any>;
const imageOf = (input: any): ImageDrop | null => (input instanceof ImageDrop ? input : (input?.featured_image ?? input?.image ?? (typeof input === 'string' && input ? new ImageDrop({ src: input }) : null)));

const PLACEHOLDER = '<svg class="{c}" viewBox="0 0 525 525" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="525" height="525" fill="currentColor" opacity=".08"/><path d="M120 360l95-120 70 85 45-52 75 87z" fill="currentColor" opacity=".25"/><circle cx="350" cy="185" r="32" fill="currentColor" opacity=".25"/></svg>';

export interface RuntimeOptions {
  shop: Shop;
  products: ProductDrop[];
  imageUrl?: ImageUrl;
  messages?: Messages;
  templates?: Record<string, string>;
  assetUrl?: (name: string) => string;
}
export interface RenderContext { product?: ProductDrop | null; collection?: unknown; cart?: CartLine[]; pageType?: string; path?: string; locale?: string; designMode?: boolean; globals?: Record<string, unknown> }
export interface RenderedSection { html: string; css: string; js: string }

export function createRuntime(options: RuntimeOptions) {
  const { shop, products, imageUrl = cdnImageUrl, messages = {} } = options;
  const engine = new Liquid({ cache: true, templates: options.templates ?? {}, ownPropertyOnly: true, strictFilters: true, lenientIf: true, parseLimit: 2_000_000, renderLimit: 5000, memoryLimit: 50_000_000 });
  engine.registerTag('form', FormTag as never);
  engine.registerTag('style', StyleTag as never);

  let sectionMessages: Messages = {};
  let sectionFallback: Messages = {};

  const money = (format: string) => (v: unknown) => formatMoney(v, format);
  const plain = shop.moneyFormat.replace(/<[^>]*>/g, '');
  engine.registerFilter('money', money(plain));
  engine.registerFilter('money_with_currency', (v: unknown) => (v == null ? '' : `${formatMoney(v, plain)} ${shop.currency}`));
  engine.registerFilter('money_without_currency', money('{{ amount }}'));
  engine.registerFilter('money_without_trailing_zeros', (v: unknown) => formatMoney(v, Number(v) % 100 === 0 ? plain.replace(/\{\{\s*amount(_with_comma_separator)?\s*\}\}/, (_, comma) => `{{ amount_no_decimals${comma ?? ''} }}`) : plain));

  const toUrl = (input: unknown, args: unknown[]) => {
    const image = imageOf(input);
    if (!image) return '';
    return imageUrl(image.src, named(args));
  };
  engine.registerFilter('image_url', (input: unknown, ...args: unknown[]) => toUrl(input, args));
  engine.registerFilter('img_url', (input: unknown, size = '') => {
    const [w, h] = String(size).split('x').map(Number);
    return toUrl(input, ([['width', w || undefined], ['height', h || undefined]]).filter(([, v]) => v));
  });
  engine.registerFilter('image_tag', (src: string, ...args: unknown[]) => {
    if (!src) return '';
    const o = named(args);
    const { widths, preload: _p, alt, width, height, ...rest } = o;
    const w = Number(src.match(/[?&]width=(\d+)/)?.[1]) || undefined;
    const image = products.flatMap((p) => p.images).find((i) => src.startsWith(i.src.split('?')[0]) || decodeURIComponent(src).includes(i.src.split('?')[0])) ;
    const ratio = image?.aspect_ratio ?? 1;
    const list = widths ? String(widths).split(',').map((x) => Number(x.trim())).filter((x) => !w || x <= w) : [];
    const attrs: Record<string, unknown> = {
      src, alt: alt ?? image?.alt ?? '',
      srcset: list.length ? list.map((x) => `${src.replace(/([?&]width=)\d+/, `$1${x}`)} ${x}w`).join(', ') : undefined,
      width: width ?? w, height: height ?? (w ? Math.round(w / ratio) : undefined), ...rest,
    };
    return `<img ${Object.entries(attrs).filter(([, v]) => v != null).map(([k, v]) => `${k}="${escapeHtml(v)}"`).join(' ')}>`;
  });
  engine.registerFilter('placeholder_svg_tag', (_: string, cls = '') => PLACEHOLDER.replace('{c}', escapeHtml(cls)));
  engine.registerFilter('asset_url', (name: string) => options.assetUrl?.(name) ?? `/cdn/shop/t/1/assets/${name}`);
  engine.registerFilter('stylesheet_tag', (url: string) => `<link href="${escapeHtml(url)}" rel="stylesheet" type="text/css" media="all">`);
  engine.registerFilter('script_tag', (url: string) => `<script src="${escapeHtml(url)}" type="text/javascript"></script>`);

  engine.registerFilter('t', (key: string, ...args: unknown[]) => {
    const own = key.match(/^sections\.[\w-]+\.(.+)$/);
    if (own && lookup(sectionMessages, own[1]) !== undefined) return translate(sectionMessages, own[1], named(args), sectionFallback);
    if (own && lookup(sectionFallback, own[1]) !== undefined) return translate(sectionFallback, own[1], named(args));
    return translate(messages, key, named(args));
  });
  engine.registerFilter('json', (v: unknown) => (v === undefined ? 'null' : JSON.stringify(v instanceof ColorDrop ? String(v) : v)?.replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')));
  engine.registerFilter('handleize', (s: unknown) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, ''));
  engine.registerFilter('handle', (s: unknown) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, ''));
  engine.registerFilter('pluralize', (n: number, one: string, many: string) => (Number(n) === 1 ? one : many));
  engine.registerFilter('item_count_for_variant', (cart: { items?: { variant_id: number; quantity: number }[] }, id: number) => cart?.items?.filter((i) => i.variant_id === id).reduce((n, i) => n + i.quantity, 0) ?? 0);
  engine.registerFilter('payment_button', () => '');
  engine.registerFilter('payment_terms', () => '');
  engine.registerFilter('link_to', (text: string, href: string) => `<a href="${escapeHtml(href)}">${text}</a>`);
  engine.registerFilter('metafield_tag', (m: { value?: unknown }) => escapeHtml(m?.value ?? ''));

  const color = (v: unknown) => parseColor(v) ?? new ColorDrop(0, 0, 0);
  engine.registerFilter('color_to_rgb', (v: unknown) => { const c = color(v); return `rgb(${c.red}, ${c.green}, ${c.blue})`; });
  engine.registerFilter('color_to_hex', (v: unknown) => String(new ColorDrop(color(v).red, color(v).green, color(v).blue)));
  engine.registerFilter('color_brightness', (v: unknown) => { const c = color(v); return Math.round(((c.red * 299 + c.green * 587 + c.blue * 114) / 1000) * 100) / 100; });
  engine.registerFilter('color_contrast', (a: unknown, b: unknown) => Math.round(contrast(over(color(a), new ColorDrop(255, 255, 255)), over(color(b), new ColorDrop(255, 255, 255))) * 10) / 10);
  engine.registerFilter('color_mix', (a: unknown, b: unknown, pct: number) => String(mix(color(a), color(b), pct)));
  engine.registerFilter('color_modify', (v: unknown, prop: string, value: number) => {
    const c = color(v);
    const next = { red: c.red, green: c.green, blue: c.blue, alpha: c.alpha, [prop]: Number(value) };
    return String(new ColorDrop(next.red, next.green, next.blue, next.alpha));
  });

  /** Turn stored setting values into the objects Shopify would hand the template. */
  const hydrate = (settings: Setting[] = [], values: Record<string, unknown>) => {
    const out: Record<string, unknown> = {};
    for (const s of settings) {
      if (!s.id) continue;
      const v = values[s.id];
      switch (s.type) {
        case 'color': out[s.id] = parseColor(v); break;
        case 'product': out[s.id] = products.find((p) => p.handle === v) ?? null; break;
        case 'product_list': out[s.id] = (Array.isArray(v) ? v : []).map((h) => products.find((p) => p.handle === h)).filter(Boolean).slice(0, s.limit ?? 50); break;
        case 'image_picker': {
          const found = products.flatMap((p) => p.images).find((i) => i.src === v);
          out[s.id] = v ? (found ?? new ImageDrop({ src: String(v) })) : null;
          break;
        }
        case 'range': case 'number': out[s.id] = v == null || v === '' ? null : Number(v); break;
        case 'checkbox': out[s.id] = v === true || v === 'true'; break;
        default: out[s.id] = v ?? null;
      }
    }
    return out;
  };

  const globals = (ctx: RenderContext) => ({
    shop: { name: shop.name, domain: shop.domain, url: shop.url, secure_url: shop.url, currency: shop.currency, money_format: shop.moneyFormat, permanent_domain: shop.domain, enabled_payment_types: ['visa', 'master', 'paypal'], policies: [], refund_policy: null, shipping_policy: null, locale: shop.locale },
    product: ctx.product ?? null,
    collection: ctx.collection ?? null,
    cart: makeCart(ctx.cart ?? [], products, shop),
    all_products: Object.fromEntries(products.map((p) => [p.handle, p])),
    routes: { root_url: '/', cart_url: '/cart', cart_add_url: '/cart/add', cart_change_url: '/cart/change', cart_update_url: '/cart/update', cart_clear_url: '/cart/clear', all_products_collection_url: '/collections/all', search_url: '/search', predictive_search_url: '/search/suggest', product_recommendations_url: '/recommendations/products' },
    request: { locale: { iso_code: ctx.locale ?? shop.locale, root_url: '/', primary: true }, page_type: ctx.pageType ?? 'product', path: ctx.path ?? '/', host: shop.domain, origin: shop.url, design_mode: ctx.designMode ?? false, 'visual_preview_mode': false },
    localization: { country: { iso_code: 'GB', name: 'United Kingdom', currency: { iso_code: shop.currency } }, language: { iso_code: ctx.locale ?? shop.locale } },
    template: { name: ctx.pageType ?? 'product', suffix: null },
    settings: {}, canonical_url: `${shop.url}${ctx.path ?? '/'}`, page_title: ctx.product?.title ?? shop.name, page_description: '',
    ...ctx.globals,
  });

  const parts = new Map<string, SectionParts>();
  const split = (source: string) => {
    let p = parts.get(source);
    if (!p) {
      if (parts.size > 60) parts.clear();
      parts.set(source, (p = splitSection(source)));
    }
    return p;
  };

  return {
    engine,
    split,
    renderTemplate: (source: string, ctx: RenderContext = {}) => engine.parseAndRenderSync(source, globals(ctx)) as string,
    renderFile: (name: string, ctx: RenderContext = {}, extra: Record<string, unknown> = {}) => engine.renderFileSync(name, { ...globals(ctx), ...extra }) as string,
    renderSection(source: string, id: string, instance: SectionInstance, ctx: RenderContext = {}): RenderedSection {
      const { markup, css, js, schema } = split(source);
      const locale = ctx.locale ?? shop.locale;
      sectionFallback = (schema.locales?.en ?? {}) as Messages;
      sectionMessages = (schema.locales?.[locale] ?? schema.locales?.[locale.split('-')[0]] ?? sectionFallback) as Messages;
      const blocks = instance.blocks.map((b: BlockInstance) => ({
        id: b.id, type: b.type, name: b.type, settings: hydrate(schema.blocks?.find((x) => x.type === b.type)?.settings, b.settings),
        shopify_attributes: ctx.designMode ? `data-shopify-editor-block='${JSON.stringify({ id: b.id, type: b.type })}'` : '',
      }));
      const scope = { ...globals(ctx), section: { id, settings: hydrate(schema.settings, instance.settings), blocks, index: 1, index0: 0, location: 'template' } };
      const inner = engine.parseAndRenderSync(markup, scope) as string;
      const tag = schema.tag && ['article', 'aside', 'div', 'footer', 'header', 'section'].includes(schema.tag) ? schema.tag : 'div';
      return { html: `<${tag} id="shopify-section-${id}" class="shopify-section${schema.class ? ` ${schema.class}` : ''}">${inner}</${tag}>`, css, js };
    },
  };
}
export type Runtime = ReturnType<typeof createRuntime>;
