/** What changed between two inspections of the same shop. */
import type { Inspection } from './crawl.ts';
import type { Finding, PageKind } from './types.ts';

type Run = Inspection & { id: string; started: number };
export interface Comparison {
  before: { id: string; started: number; findings: number }; after: { id: string; started: number; findings: number };
  fixed: Finding[]; better: { finding: Finding; was: number }[]; same: Finding[]; worse: { finding: Finding; was: number }[]; appeared: Finding[];
  /** Rules that ran in only one of the two, so nothing can be said about them. */
  notComparable: string[];
  metrics: { page: PageKind; key: 'lcpMs' | 'cls' | 'longTaskMs' | 'transferBytes'; before: number; after: number }[];
}
export function compare(before: Run, after: Run): Comparison {
  const was = new Map(before.findings.map((f) => [f.id, f])), now = new Map(after.findings.map((f) => [f.id, f]));
  const checkedAfter = new Set([...after.passed.map((p) => p.id), ...now.keys()]), checkedBefore = new Set([...before.passed.map((p) => p.id), ...was.keys()]);
  const out: Comparison = { before: { id: before.id, started: before.started, findings: before.findings.length }, after: { id: after.id, started: after.started, findings: after.findings.length }, fixed: [], better: [], same: [], worse: [], appeared: [], notComparable: [], metrics: [] };
  for (const [id, f] of was) {
    const g = now.get(id);
    if (!g) (checkedAfter.has(id) ? out.fixed.push(f) : out.notComparable.push(f.title));
    // Lab measurements wobble, so small score changes are not called progress.
    else if (g.score <= f.score - 5) out.better.push({ finding: g, was: f.score });
    else if (g.score >= f.score + 5) out.worse.push({ finding: g, was: f.score });
    else out.same.push(g);
  }
  for (const [id, f] of now) if (!was.has(id)) (checkedBefore.has(id) ? out.appeared.push(f) : out.notComparable.push(f.title));
  for (const m of after.metrics) {
    const b = before.metrics.find((x) => x.page === m.page);
    if (b) for (const key of ['lcpMs', 'cls', 'longTaskMs', 'transferBytes'] as const) if (b[key] != null && m[key] != null) out.metrics.push({ page: m.page, key, before: b[key]!, after: m[key]! });
  }
  return out;
}
