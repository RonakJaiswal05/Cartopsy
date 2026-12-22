import type { RawProduct } from '../liquid/objects.ts';

/** products.json comes from a stranger: keep known fields, cap lengths, drop anything that is not the expected type. */
export function cleanProducts(input: unknown): RawProduct[] {
  if (!Array.isArray(input)) return [];
  const s = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const price = (v: unknown) => (/^\d{1,9}(\.\d{1,3})?$/.test(String(v ?? '')) ? String(v) : null);
  const img = (i: any) => { const src = s(i?.src, 600); return /^https?:\/\//.test(src) ? { id: num(i.id), src, width: num(i.width) || 1200, height: num(i.height) || 1200, alt: typeof i.alt === 'string' ? i.alt.slice(0, 300) : null, position: num(i.position) || 1, variant_ids: Array.isArray(i.variant_ids) ? i.variant_ids.slice(0, 100).filter((x: unknown) => typeof x === 'number') : [] } : null; };
  return input.slice(0, 30).flatMap((p: any): RawProduct[] => {
    if (!p || typeof p !== 'object' || !/^[\p{L}\p{N}_%.-]{1,255}$/u.test(String(p.handle))) return [];
    const variants = (Array.isArray(p.variants) ? p.variants : []).slice(0, 60).flatMap((v: any) => (price(v?.price) ? [{ id: num(v.id), title: s(v.title, 200), price: price(v.price)!, compare_at_price: price(v.compare_at_price), available: v.available !== false, sku: s(v.sku, 100), option1: v.option1 == null ? null : s(v.option1, 120), option2: v.option2 == null ? null : s(v.option2, 120), option3: v.option3 == null ? null : s(v.option3, 120), grams: num(v.grams) }] : []));
    if (!variants.length) return [];
    return [{ id: num(p.id), title: s(p.title, 300), handle: String(p.handle), body_html: `<p>${s(p.body_html, 20_000).replace(/<[^<>]*>/g, ' ').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 600)}</p>`, vendor: s(p.vendor, 200), product_type: s(p.product_type, 200), tags: [], variants, images: (Array.isArray(p.images) ? p.images : []).slice(0, 10).map(img).filter((i: unknown): i is NonNullable<ReturnType<typeof img>> => !!i), options: (Array.isArray(p.options) ? p.options : []).slice(0, 3).map((o: any) => ({ name: s(o?.name, 100), values: (Array.isArray(o?.values) ? o.values : []).slice(0, 100).map((v: unknown) => s(v, 120)) })) }];
  });
}
