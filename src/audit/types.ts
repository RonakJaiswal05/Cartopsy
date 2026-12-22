/** What the reader gets, after verify.ts has checked it. Kept apart from schema.ts so the browser does not have to load a validator. */
import type { ReadKind } from '../inspect/survey.ts';
import type { Box, Effort } from '../inspect/types.ts';
import type { AuditAnswer } from './schema.ts';

export const LENSES = {
  clarity: { name: 'First impression', asks: 'Do you know what it sells, and for whom, in five seconds?' },
  offer: { name: 'The offer', asks: 'Is there a reason to buy here, and to buy now?' },
  product: { name: 'Product pages', asks: 'Do they answer what a buyer has to know?' },
  trust: { name: 'Trust', asks: 'Would a stranger hand over their card?' },
  words: { name: 'The words', asks: 'Do they sell, or only describe?' },
  path: { name: 'The way to checkout', asks: 'How much work is it to buy?' },
} as const;
export type Lens = keyof typeof LENSES;
export const SECTIONS = {
  'sw-sticky-buy-bar': 'a buy bar that stays in reach', 'sw-delivery-estimate': 'delivery dates and a returns line under the buy button', 'sw-size-help': 'a size chart with a finder',
  'sw-reviews-summary': 'the review score near the title', 'sw-faq': 'questions and answers', 'sw-free-shipping-progress': 'how far the cart is from free delivery', 'sw-bundle-builder': 'pick several and save',
  'sw-comparison-table': 'compare products side by side', 'sw-before-after': 'a before and after slider', 'sw-product-gallery': 'a gallery that swipes and zooms',
} as const;
export type Section = keyof typeof SECTIONS;

export type Proof = 'measured' | 'quoted' | 'absent' | 'seen';
export interface Mark { shot: string; w: number; h: number; box: Box; label: string }
export interface PageRef { n: number; kind: ReadKind; url: string; title: string }
export interface Issue {
  id: string; title: string; lens: Lens; page: PageRef; what: string; why: string; fix: string; impact: 'high' | 'medium' | 'low'; certainty: 'high' | 'medium' | 'low'; effort: Effort;
  proofs: Proof[]; quote: string | null; missing: string[]; missingFrom: 'page' | 'shop'; seen: string | null; mark: Mark | null; check: string | null; section: Section | null;
}
export interface Rewrite { page: PageRef; place: string; before: string; after: string; why: string; mark: Mark | null; /** Figures in the new text that the shop never mentions. */ unsure: string[] }
export interface Doubt { question: string; answer: 'answered' | 'hard to find' | 'not answered'; page: PageRef | null; quote: string | null; say: string; unsure: string[] }
export interface TestIdea { name: string; page: PageRef; because: string; change: string; expect: string; measure: 'cart' | 'order'; section: Section | null }
export interface Audit {
  shop: AuditAnswer['shop']; verdict: string; score: number; lenses: { lens: Lens; score: number; reason: string }[];
  issues: Issue[]; rewrites: Rewrite[]; doubts: Doubt[]; tests: TestIdea[]; strengths: { title: string; page: PageRef; detail: string; quote: string | null }[];
  /** How Claude's claims fared when we looked them up. */
  checked: { claims: number; held: number; dropped: { what: string; reason: string }[] };
  model: string; at: number; /** Written beforehand for a practice shop, not made on request. */ saved: boolean;
}
