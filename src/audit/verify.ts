/**
 * Claude reads well and can still be wrong. Every quote is looked up in the text
 * we fetched, and everything said to be missing is searched for. What does not
 * hold is taken out and counted, and the reader sees the count.
 */
import type { Inspection } from '../inspect/crawl.ts';
import type { ReadPage, Reading } from '../inspect/survey.ts';
import type { AuditAnswer } from './schema.ts';
import { LENSES, type Audit, type Issue, type Lens, type Mark, type PageRef, type Proof } from './types.ts';

/** Letters and figures only: quotation marks, dashes, line breaks and the spaces between elements differ, and none of them matter. */
export const squash = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** A quote may leave out the middle. Each part has to be there, in order. */
const partsOf = (quote: string) => quote.split(/\s*(?:…|\.{3}|\[\.\.\.\])\s*/).map(squash).filter((p) => p.length > 1);
export function holds(text: string, quote: string): boolean {
  const parts = partsOf(quote);
  if (!parts.length || parts.join('').length < 3) return false;
  let at = 0;
  for (const p of parts) { const found = text.indexOf(p, at); if (found < 0) return false; at = found + p.length; }
  return true;
}
/** "return" finds "returns" and "returned", and "size" does not find "oversized". */
export const mentions = (text: string, term: string) => within(plain(text), term);
/** One sign can become eighteen when it is written out, so a page of them is cut afterwards. */
const plain = (s: string) => s.normalize('NFKC').toLowerCase().slice(0, 150_000);
function within(t: string, term: string): boolean {
  const words = plain(term).trim();
  if (words.length < 2) return false;
  for (let i = t.indexOf(words); i >= 0; i = t.indexOf(words, i + 1)) if (i === 0 || !/[\p{L}\p{N}]/u.test(t[i - 1])) return true;
  return false;
}
/** Figures the shop never gives. A promise nobody made must not slip into a headline. Text in [square brackets] is a gap for the owner to fill. */
export function unsureFigures(after: string, shop: string): string[] {
  const own = new Set([...shop.matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => m[0].replace(/,/g, '.')));
  return [...new Set([...after.replace(/\[[^\]]*\]/g, '').matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => m[0]).filter((n) => !own.has(n.replace(/,/g, '.'))))];
}

const clip = (s: unknown, n: number) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const rank = { high: 0, medium: 1, low: 2 };

export function verify(raw: AuditAnswer, reading: Reading, x: Inspection, by: { model: string; at: number; saved: boolean }): Audit {
  const pages = reading.pages.map((p) => { const words = `${p.title} ${p.description ?? ''} ${p.text}`, low = plain(words); return { ...p, flat: squash(low), words, low }; });
  type P = (typeof pages)[number];
  const everything = pages.map((p) => p.words).join(' '), all = pages.map((p) => p.low).join(' ');
  const ref = (p: ReadPage): PageRef => ({ n: p.n, kind: p.kind, url: p.url, title: p.title });
  const at = (n: number | null) => pages.find((p) => p.n === n);
  const dropped: Audit['checked']['dropped'] = [];
  let claims = 0, held = 0;
  /** The page a quote is on: the one it was said to be on, or wherever it turns out to be. */
  const find = (quote: string | null | undefined, on?: P): P | null => {
    if (!quote?.trim()) return null;
    claims++;
    const p = on && holds(on.flat, quote) ? on : pages.find((q) => holds(q.flat, quote)) ?? null;
    if (p) held++;
    return p;
  };
  const pointAt = (p: P | undefined, quote: string | null | undefined, label: string): Mark | null => {
    if (!p?.shot || !quote) return null;
    const first = partsOf(quote)[0];
    if (!first) return null;
    // The smallest piece of text that has the quote in it; failing that, the largest that is part of the quote.
    const flat = p.spots.map((s) => ({ ...s, f: squash(s.t) }));
    // Said twice, as a price often is, the one higher up is meant. An element and its parent start at nearly the same height, and there the smaller box is better.
    const have = flat.filter((s) => s.f.includes(first)), least = Math.min(...have.map((s) => s.f.length)), short = have.filter((s) => s.f.length === least), top = Math.min(...short.map((s) => s.box.y));
    const around = short.filter((s) => s.box.y < top + 40).sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h)[0];
    const within = around ?? flat.filter((s) => s.f.length > 3 && s.f.length >= first.length * 0.3 && first.includes(s.f)).sort((a, b) => b.f.length - a.f.length)[0];
    if (!within || within.box.y > p.shot.h) return null;
    return { shot: p.shot.file, w: p.shot.w, h: p.shot.h, box: within.box, label: clip(label, 90) };
  };

  const used = new Set<string>();
  const issues = raw.issues.slice(0, 16).flatMap((i, n): Issue[] => {
    let page = at(i.page);
    const drop = (reason: string) => { dropped.push({ what: clip(i.title, 120), reason }); return []; };
    if (!page) return drop('It named a page we did not read.');
    const proofs: Proof[] = [];
    const finding = i.check && !used.has(i.check) ? x.findings.find((f) => f.id === i.check) : undefined;
    if (i.check) { claims++; if (x.findings.some((f) => f.id === i.check)) held++; }
    if (finding) { proofs.push('measured'); used.add(finding.id); }
    const quoted = find(i.quote, page);
    if (quoted) { proofs.push('quoted'); if (!holds(page.flat, i.quote!)) page = quoted; }
    const terms = i.missing.map((t) => clip(t, 60)).filter((t) => t.length > 1).slice(0, 8);
    if (terms.length) {
      claims++;
      const where = i.missing_from === 'shop' ? all : page.low, there = terms.find((t) => within(where, t));
      if (there && !finding) return drop(`It said "${there}" was missing, and we found it on ${i.missing_from === 'shop' ? 'the site' : 'that page'}.`);
      if (!there) { proofs.push('absent'); held++; }
    }
    if (i.seen?.trim() && page.views.length) proofs.push('seen');
    if (!proofs.length) return drop(i.quote ? 'The words it quoted are not on the site.' : 'It gave nothing we could look up.');
    const region = finding?.evidence.find((e) => e.type === 'region');
    const mark = (quoted && pointAt(page, i.quote, i.title)) || pointAt(page, i.near, i.title) || (region?.type === 'region' ? { shot: region.shot, w: region.shotW, h: region.shotH, box: region.box, label: region.label } : null);
    return [{
      id: `a${n + 1}`, title: clip(i.title, 120), lens: i.lens, page: ref(page), what: clip(i.what, 600), why: clip(i.why, 600), fix: clip(i.fix, 1200), impact: i.impact, certainty: i.certainty, effort: i.effort,
      proofs, quote: quoted ? clip(i.quote, 400) : null, missing: proofs.includes('absent') ? terms : [], missingFrom: i.missing_from, seen: proofs.includes('seen') ? clip(i.seen, 400) : null, mark, check: finding?.id ?? null, section: i.section,
    }];
  }).sort((a, b) => rank[a.impact] - rank[b.impact]);

  const rewrites = raw.rewrites.slice(0, 12).flatMap((r) => {
    const p = find(r.before, at(r.page));
    if (!p) { dropped.push({ what: `A rewrite: ${clip(r.place, 90)}`, reason: 'The words it wanted to replace are not on the site.' }); return []; }
    return [{ page: ref(p), place: clip(r.place, 120), before: clip(r.before, 800), after: String(r.after).trim().slice(0, 1500), why: clip(r.why, 400), mark: pointAt(p, r.before, r.place), unsure: unsureFigures(r.after, everything) }];
  });
  const doubts = raw.doubts.slice(0, 12).map((d) => {
    const p = find(d.quote, at(d.page));
    // Without the words that answer it, a question is not answered.
    const answer = p ? d.answer : 'not answered';
    return { question: clip(d.question, 200), answer: answer as typeof d.answer, page: p ? ref(p) : null, quote: p && answer !== 'not answered' ? clip(d.quote, 400) : null, say: clip(d.say, 400), unsure: unsureFigures(d.say, everything) };
  });
  const strengths = raw.strengths.slice(0, 8).flatMap((s) => {
    const p = find(s.quote, at(s.page));
    if (s.quote && !p) { dropped.push({ what: clip(s.title, 120), reason: 'The words it quoted are not on the site.' }); return []; }
    const where = p ?? at(s.page);
    return where ? [{ title: clip(s.title, 120), page: ref(where), detail: clip(s.detail, 400), quote: p ? clip(s.quote, 300) : null }] : [];
  });
  const tests = raw.tests.slice(0, 6).flatMap((t) => { const p = at(t.page); return p ? [{ name: clip(t.name, 80), page: ref(p), because: clip(t.because, 400), change: clip(t.change, 500), expect: clip(t.expect, 400), measure: t.measure, section: t.section }] : []; });
  const lenses = (Object.keys(LENSES) as Lens[]).flatMap((lens) => { const l = raw.lenses.find((y) => y.lens === lens); return l ? [{ lens, score: Math.min(10, Math.max(1, Math.round(l.score))), reason: clip(l.reason, 300) }] : []; });
  return {
    shop: { sells: clip(raw.shop.sells, 300), buyer: clip(raw.shop.buyer, 300), promise: clip(raw.shop.promise, 400) }, verdict: clip(raw.verdict, 900),
    score: lenses.length ? Math.round((lenses.reduce((n, l) => n + l.score, 0) / lenses.length) * 10) : 0, lenses, issues, rewrites, doubts, tests, strengths, checked: { claims, held, dropped }, ...by,
  };
}
