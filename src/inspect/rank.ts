/**
 * Ranking. Four numbers multiplied, all of them visible to the reader:
 *
 *   score = 100 x impact/5 x reach x confidence x (0.6 + 0.4 x extent)
 *
 * Impact is a judgement about where the problem sits between a shopper and a
 * purchase. It is not a forecast, and nothing here is turned into money.
 */
import { accessRules, searchRules } from './rules/search.ts';
import { imageRules, speedRules } from './rules/speed.ts';
import { mobileRules, productRules, trustRules } from './rules/selling.ts';
import type { Effort, Facts, Finding, PageKind, Rule } from './types.ts';

export const rules: Rule[] = [...speedRules, ...imageRules, ...searchRules, ...accessRules, ...productRules, ...trustRules, ...mobileRules];

/** How much of a buying journey passes through each page. Product pages are the one step no buyer skips. */
export const REACH: Record<PageKind, number> = { product: 1, cart: 0.8, home: 0.8, collection: 0.75 };
const effortOrder: Record<Effort, number> = { minutes: 0, 'an hour': 1, 'a day': 2 };

export const scoreOf = (impact: number, reach: number, confidence: number, extent: number) => Math.round(100 * (impact / 5) * reach * confidence * (0.6 + 0.4 * extent));

/** How a passed check reads. Rule titles describe the fault, so they cannot be reused. */
export const whenFine: Record<string, string> = {
  "speed.lcp": "The main picture or heading appears quickly",
  "speed.cls": "The page stays still while it loads",
  "speed.blocking": "Scripts do not hold up the first paint",
  "speed.apps": "Apps add little script",
  "speed.busy": "The phone stays free to respond",
  "speed.weight": "Pages are a reasonable weight",
  "images.oversized": "Pictures are sized to fit",
  "images.dimensions": "Pictures have a width and height",
  "images.lazy-main": "The main picture loads straight away",
  "images.alt": "Product pictures are described",
  "search.product-data": "Product data for search engines is complete",
  "search.title": "Page titles are distinct and fit",
  "search.description": "Pages have a search description",
  "search.canonical": "Canonical links are right",
  "search.h1": "Each page has one main heading",
  "search.noindex": "Pages can be found by search engines",
  "access.contrast": "Text is easy to read against its background",
  "access.names": "Buttons and fields have names",
  "access.lang": "The page says what language it is in",
  "access.zoom": "Pinch to zoom works",
  "access.headings": "Heading levels are in order",
  "product.buy-position": "The buy button is within reach on a phone",
  "product.delivery": "Delivery is mentioned on the product page",
  "product.returns": "Returns are mentioned on the product page",
  "product.reviews": "Reviews are shown on the product page",
  "product.size-help": "No size is left unexplained",
  "product.price": "The price is easy to find",
  "product.gallery": "There are enough pictures",
  "product.sold-out": "Sold-out options are marked",
  "product.questions": "Common questions are answered",
  "trust.policies": "Delivery and returns policies are linked",
  "trust.contact": "There is a way to ask a question",
  "cart.free-shipping": "The cart is clear about free shipping",
  "cart.empty": "The empty cart leads somewhere",
  "mobile.viewport": "The page is set up for phones",
  "mobile.targets": "Links and buttons are big enough to tap",
  "mobile.overflow": "The page fits the screen",
  "mobile.small-text": "Text is large enough on a phone",
};

/** A rule about a page we could not open has nothing to say, and must not count as passed. */
function canJudge(rule: Rule, facts: Facts): boolean {
  const kind: PageKind | null = rule.id.startsWith('product.') || rule.id === 'search.product-data' ? 'product' : rule.id.startsWith('cart.') ? 'cart' : null;
  const pages = facts.pages.filter((p) => p.status === 200 && (!kind || p.kind === kind));
  return pages.length > 0 && (!rule.needsBrowser || (facts.browser && pages.some((p) => p.phone)));
}

export function runRules(facts: Facts, set: Rule[] = rules): { findings: Finding[]; passed: { id: string; title: string; area: string }[]; skipped: string[] } {
  const findings: Finding[] = [], passed: { id: string; title: string; area: string }[] = [], skipped: string[] = [];
  for (const rule of set) {
    if (!canJudge(rule, facts)) {
      skipped.push(whenFine[rule.id] ?? rule.title);
      continue;
    }
    const { check, confidence: base, needsBrowser: _, ...rest } = rule;
    const problem = check(facts);
    if (!problem) {
      passed.push({ id: rule.id, title: whenFine[rule.id] ?? rule.title, area: rule.area });
      continue;
    }
    const confidence = problem.confidence ?? base;
    const reach = REACH[problem.page];
    findings.push({ ...rest, ...problem, confidence, reach, score: scoreOf(rule.impact, reach, confidence, problem.extent) });
  }
  findings.sort((a, b) => b.score - a.score || effortOrder[a.effort] - effortOrder[b.effort] || a.id.localeCompare(b.id));
  return { findings, passed, skipped };
}
