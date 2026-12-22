/**
 * Which other pages of a shop are worth reading. The four pages a buyer passes
 * through are opened in a browser; these are read as text, because a shop's best
 * argument is often on a page nobody visits.
 */
import type { RawProduct } from '../liquid/objects.ts';
import type { Box, PageKind } from './types.ts';

export type ReadKind = PageKind | 'delivery' | 'returns' | 'questions' | 'contact' | 'about' | 'sizing' | 'reviews' | 'article' | 'page';
/** One page as Claude gets to read it. `n` is how the audit refers to it. */
export interface ReadPage {
  n: number; kind: ReadKind; url: string; title: string; description: string | null;
  /** The home page with its header and footer; every other page without them, or "Delivery" in a footer would count as an answer everywhere. Claude gets the start of a very long page; claims are checked against all of this. */
  text: string;
  /** Pieces of text with their place on the phone screenshot, so that a quote can be pointed at. */
  spots: { t: string; box: Box }[];
  shot: { file: string; w: number; h: number } | null;
  /** Screenshots in pieces small enough to read. */
  views: { file: string; device: 'phone' | 'desktop'; from: number; w: number; h: number }[];
}
export interface Reading { pages: ReadPage[]; /** Pages we found and did not read. */ left: number }

/** How many of each kind to read, in the order they are fetched. */
const ROOM: [ReadKind, number][] = [['delivery', 1], ['returns', 1], ['questions', 1], ['about', 1], ['contact', 1], ['sizing', 1], ['reviews', 1], ['product', 5], ['collection', 3], ['page', 2], ['article', 1]];
export const MOST_PAGES = ROOM.reduce((n, [, room]) => n + room, 0);

const KINDS: [ReadKind, RegExp][] = [
  ['returns', /refund|return|exchange|r[üu]ckgabe|widerruf|retour|remboursement|devoluc/i],
  ['delivery', /shipping|delivery|versand|liefer|livraison|env[ií]o/i],
  ['sizing', /siz(e|ing)[-_ ]?(guide|chart|help)?|fit[-_ ]guide|gr[öo](ss|ß)en/i],
  ['questions', /\bfaqs?\b|frequently|questions|\bhelp\b|h[äa]ufige/i],
  ['reviews', /reviews?|testimonials?|bewertungen|love[-_ ]notes/i],
  ['contact', /contact|kontakt|get[-_ ]in[-_ ]touch/i],
  ['about', /about|our[-_ ]story|\bstory\b|mission|who[-_ ]we|[üu]ber[-_ ]uns|a[-_ ]propos|craft|sustainab|materials/i],
];
const SKIP = /privacy|terms|cookie|legal|imprint|impressum|accessib|career|jobs|press|affiliate|wholesale|stockist|store[-_ ]locator|account|login|register|search|checkout|sitemap|unsubscribe|do[-_ ]not[-_ ]sell|data[-_ ]sharing|gift[-_ ]?card|formular|[-_ ]form$/i;

/** A shop links the same page as /products/x, /collections/y/products/x and /en-gb/products/x. */
export function pathKey(path: string): string {
  const product = path.match(/\/products\/([^/]+)\/?$/);
  if (product) return `/products/${product[1]}`;
  return path.replace(/\/+$/, '') || '/';
}

export function kindOf(path: string, text = ''): ReadKind | null {
  if (/\/products\/[^/]+$/.test(path)) return SKIP.test(path) ? null : 'product';
  if (/\/collections\/[^/]+$/.test(path)) return /\/(all|frontpage|vendors|types)$/.test(path) || SKIP.test(path) ? null : 'collection';
  if (/\/blogs\/[^/]+\/[^/]+$/.test(path)) return /\/tagged$/.test(path) ? null : 'article';
  if (!/\/(pages|policies|apps)\/[^/]+$/.test(path)) return null;
  const what = `${path.split('/').pop()} ${text}`;
  if (SKIP.test(what)) return null;
  return KINDS.find(([, test]) => test.test(what))?.[0] ?? 'page';
}

export interface Candidate { path: string; text?: string }
/**
 * What a shop is really about. A coffee shop often lists more T-shirts than
 * coffee, so a type that is in the shop's own name or title wins over the most
 * common one. `sure` says which of the two it was: the most common type is only a hint.
 */
export function sells(products: RawProduct[], about: string): { sure: boolean; main: (path: string) => boolean } {
  const count = new Map<string, number>(), byPath = new Map(products.map((p) => [`/products/${p.handle}`, p]));
  for (const p of products) if (p.product_type) count.set(p.product_type, (count.get(p.product_type) ?? 0) + 1);
  const ranked = [...count].sort((a, b) => b[1] - a[1]), stem = (t: string) => t.toLowerCase().trim().replace(/(?<=\w{3})s$/, '');
  const named = ranked.find(([t]) => stem(t).length > 2 && about.toLowerCase().includes(stem(t)));
  const main = named ?? ranked[0];
  if (!main || (!named && main[1] < 2)) return { sure: false, main: () => false };
  // The public list is short. What is not on it can still say what it is in its address.
  return { sure: !!named, main: (path) => { const p = byPath.get(path); return p ? p.product_type === main[0] : !!named && path.toLowerCase().includes(stem(main[0]).replace(/\s+/g, '-')); } };
}

/**
 * Links come in the order the shop shows them, which is its own idea of what
 * matters. Products are the exception: after the first two we want the cheapest,
 * the dearest and another type, because one product page says little about a shop.
 */
export function choosePages(links: Candidate[], products: RawProduct[], seen: Iterable<string>, about = ''): { chosen: { path: string; kind: ReadKind }[]; found: number } {
  const done = new Set([...seen].map(pathKey));
  const byKind = new Map<ReadKind, string[]>();
  for (const { path, text } of links) {
    const key = pathKey(path);
    if (key.length > 300 || done.has(key)) continue;
    const kind = kindOf(key, text);
    if (!kind) continue;
    done.add(key);
    byKind.set(kind, [...(byKind.get(kind) ?? []), key]);
  }
  const shown = byKind.get('product') ?? [], known = new Map(products.map((p) => [`/products/${p.handle}`, p]));
  const price = (path: string) => Number(known.get(path)?.variants[0]?.price ?? NaN);
  const priced = [...new Set([...shown, ...known.keys()])].filter((p) => !done.has(p) || shown.includes(p)).filter((p) => price(p) > 0 && !SKIP.test(p)).sort((a, b) => price(a) - price(b));
  // Three from the shop window, first what the shop is about. Then the dearest, the cheapest and something of another type.
  const type = (path: string) => known.get(path)?.product_type || undefined, { main } = sells(products, about);
  const usual = (list: string[]) => [...list.filter(main), ...list.filter((p) => !main(p))];
  const window = [...new Set([...usual(shown).slice(0, 2), ...shown])].slice(0, 3), types = new Set(window.map(type));
  const other = priced.find((p) => type(p) && !types.has(type(p)));
  byKind.set('product', [...new Set([...window, priced.at(-1), priced[0], other, ...usual(shown), ...usual(priced)].filter((p): p is string => !!p))]);
  return { chosen: ROOM.flatMap(([kind, room]) => (byKind.get(kind) ?? []).slice(0, room).map((path) => ({ path, kind }))), found: [...byKind.values()].reduce((n, l) => n + l.length, 0) };
}

/** The addresses in a sitemap. A shop's sitemap can be huge, so this reads the start of it and no more. */
export function sitemapUrls(xml: string, most = 400): string[] {
  const out: string[] = [];
  for (const m of xml.slice(0, 1_500_000).matchAll(/<loc>\s*([^<\s]{1,2000})\s*<\/loc>/g)) {
    out.push(m[1].replace(/&amp;/g, '&'));
    if (out.length >= most) break;
  }
  return out;
}
