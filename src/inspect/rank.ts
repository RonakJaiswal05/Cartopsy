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

export function runRules(facts: Facts, set: Rule[] = rules): { findings: Finding[]; passed: { id: string; title: string; area: string }[]; skipped: string[] } {
  const findings: Finding[] = [], passed: { id: string; title: string; area: string }[] = [], skipped: string[] = [];
  for (const rule of set) {
    if (rule.needsBrowser && !facts.browser) {
      skipped.push(rule.title);
      continue;
    }
    const { check, confidence: base, needsBrowser: _, ...rest } = rule;
    const problem = check(facts);
    if (!problem) {
      passed.push({ id: rule.id, title: rule.title, area: rule.area });
      continue;
    }
    const confidence = problem.confidence ?? base;
    const reach = REACH[problem.page];
    findings.push({ ...rest, ...problem, confidence, reach, score: scoreOf(rule.impact, reach, confidence, problem.extent) });
  }
  findings.sort((a, b) => b.score - a.score || effortOrder[a.effort] - effortOrder[b.effort] || a.id.localeCompare(b.id));
  return { findings, passed, skipped };
}
