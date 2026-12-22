/**
 * Shopify objects, built from the public storefront JSON (products.json).
 * Only fields a theme can really read are present, with Shopify's own names
 * and Shopify's own conventions: prices are integers in the minor currency
 * unit, option values are strings, `available` is per variant.
 */
export interface RawImage { id?: number; src: string; width?: number; height?: number; alt?: string | null; position?: number; variant_ids?: number[] }
export interface RawVariant {
  id: number; title: string; price: string; compare_at_price?: string | null; available?: boolean; sku?: string | null;
  option1?: string | null; option2?: string | null; option3?: string | null; grams?: number; featured_image?: RawImage | null; position?: number;
}
export interface RawProduct {
  id: number; title: string; handle: string; body_html?: string | null; vendor?: string; product_type?: string; tags?: string[] | string;
  variants: RawVariant[]; images: RawImage[]; options?: { name: string; position?: number; values: string[] }[]; published_at?: string; created_at?: string;
  /** Only when the store exposes them in its page; never made up. */
  rating?: { value: number; count: number } | null;
}
export interface Shop { name: string; domain: string; url: string; currency: string; moneyFormat: string; locale: string }

const cents = (price: string | number | null | undefined) => (price == null || price === '' ? null : Math.round(Number(price) * 100));

export class ImageDrop {
  id; src; width; height; alt; aspect_ratio; position; media_type = 'image'; variant_ids: number[];
  constructor(raw: RawImage, fallbackAlt = '') {
    this.id = raw.id ?? 0;
    this.src = raw.src;
    this.width = raw.width ?? 1200;
    this.height = raw.height ?? 1200;
    this.alt = raw.alt ?? fallbackAlt;
    this.position = raw.position ?? 1;
    this.aspect_ratio = this.width / this.height;
    this.variant_ids = raw.variant_ids ?? [];
  }
  toString() { return this.src; }
}

export function makeProduct(raw: RawProduct, shop: Shop) {
  const images = raw.images.map((i, n) => new ImageDrop({ ...i, position: i.position ?? n + 1 }, raw.title));
  const optionNames = raw.options?.map((o) => o.name) ?? (raw.variants[0]?.title === 'Default Title' ? ['Title'] : ['Option']);
  const url = `/products/${raw.handle}`;
  const variants = raw.variants.map((v) => {
    const options = [v.option1, v.option2, v.option3].filter((o): o is string => o != null);
    const own = images.find((i) => i.variant_ids.includes(v.id)) ?? (v.featured_image ? new ImageDrop(v.featured_image, raw.title) : null);
    return {
      id: v.id, title: v.title, price: cents(v.price) ?? 0, compare_at_price: cents(v.compare_at_price), available: v.available ?? true, sku: v.sku ?? '',
      option1: v.option1 ?? null, option2: v.option2 ?? null, option3: v.option3 ?? null, options, weight: v.grams ?? 0,
      featured_image: own, image: own, featured_media: own, url: `${url}?variant=${v.id}`, requires_shipping: true, taxable: true,
      inventory_management: null as string | null, inventory_policy: 'deny', inventory_quantity: null as number | null, unit_price: null, selected: false,
    };
  });
  const first = variants.find((v) => v.available) ?? variants[0];
  const prices = variants.map((v) => v.price);
  const compares = variants.map((v) => v.compare_at_price ?? 0);
  const options_with_values = optionNames.map((name, i) => {
    const key = `option${i + 1}` as 'option1';
    const values = raw.options?.[i]?.values ?? [...new Set(variants.map((v) => v[key]).filter(Boolean) as string[])];
    return {
      name, position: i + 1, selected_value: first?.[key] ?? null,
      values: values.map((value) => ({
        name: value, id: value, selected: value === first?.[key], available: variants.some((v) => v[key] === value && v.available),
        toString() { return value; },
      })),
    };
  });
  const product = {
    id: raw.id, title: raw.title, handle: raw.handle, url, description: raw.body_html ?? '', content: raw.body_html ?? '', vendor: raw.vendor ?? shop.name,
    type: raw.product_type ?? '', tags: Array.isArray(raw.tags) ? raw.tags : (raw.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean),
    price: first?.price ?? 0, price_min: Math.min(...prices), price_max: Math.max(...prices), price_varies: new Set(prices).size > 1,
    compare_at_price: first?.compare_at_price ?? null, compare_at_price_min: Math.min(...compares), compare_at_price_max: Math.max(...compares), compare_at_price_varies: new Set(compares).size > 1,
    available: variants.some((v) => v.available), variants, variants_count: variants.length, images, media: images,
    featured_image: images[0] ?? null, featured_media: images[0] ?? null, options: optionNames, options_with_values,
    has_only_default_variant: variants.length === 1 && variants[0].title === 'Default Title', selected_variant: null,
    selected_or_first_available_variant: first, first_available_variant: first, requires_selling_plan: false, selling_plan_groups: [],
    published_at: raw.published_at ?? '', created_at: raw.created_at ?? '', template_suffix: '', 'gift_card?': false,
    metafields: raw.rating
      ? { reviews: { rating: { type: 'rating', value: { rating: String(raw.rating.value), scale_min: '1.0', scale_max: '5.0' } }, rating_count: { type: 'number_integer', value: raw.rating.count } } }
      : {},
  };
  return product;
}
export type ProductDrop = ReturnType<typeof makeProduct>;

export interface CartLine { variantId: number; quantity: number }
export function makeCart(lines: CartLine[], products: ProductDrop[], shop: Shop) {
  const items = lines.flatMap((line, i) => {
    const product = products.find((p) => p.variants.some((v) => v.id === line.variantId));
    const variant = product?.variants.find((v) => v.id === line.variantId);
    if (!product || !variant) return [];
    const total = variant.price * line.quantity;
    return [{
      id: variant.id, key: `${variant.id}:${i}`, index: i, quantity: line.quantity, title: product.has_only_default_variant ? product.title : `${product.title} - ${variant.title}`,
      product, variant, product_id: product.id, variant_id: variant.id, url: variant.url, image: variant.image ?? product.featured_image,
      price: variant.price, original_price: variant.price, final_price: variant.price, line_price: total, original_line_price: total, final_line_price: total,
      requires_shipping: true, properties: {}, options_with_values: product.options.map((name, n) => ({ name, value: variant.options[n] })), discounts: [],
    }];
  });
  const total = items.reduce((n, i) => n + i.final_line_price, 0);
  return {
    items, item_count: items.reduce((n, i) => n + i.quantity, 0), total_price: total, items_subtotal_price: total, original_total_price: total, total_discount: 0,
    'empty?': items.length === 0, currency: { iso_code: shop.currency, symbol: '' }, note: '', attributes: {}, requires_shipping: items.length > 0, token: 'preview',
  };
}

export function makeCollection(title: string, handle: string, products: ProductDrop[]) {
  return {
    id: 1, title, handle, url: `/collections/${handle}`, description: '', products, products_count: products.length, all_products_count: products.length,
    image: null, featured_image: products[0]?.featured_image ?? null, metafields: {},
  };
}
