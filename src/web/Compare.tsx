import { useEffect, useRef } from 'react';
import { Link } from 'wouter';
import type { Comparison } from '../inspect/compare.ts';
import type { Inspection, Shot } from '../inspect/crawl.ts';
import type { Finding } from '../inspect/types.ts';
import { useApi } from './api.ts';
import { Gate, PracticePairs } from './Gate.tsx';
import { fmtBytes, fmtMs, fmtTime, pageName, Problem, Shell, useAccess, useTitle, Waiting, Scroll } from './ui.tsx';

const metric = { lcpMs: ['Main picture shown', fmtMs, 150, 2500], cls: ['Layout movement', (n: number) => n.toFixed(2), 0.05, 0.1], longTaskMs: ['Page frozen', fmtMs, 150, 300], transferBytes: ['Downloaded', fmtBytes, 50_000, 0] } as const;
export function Changes({ c, forClient }: { c: Comparison; forClient?: boolean }) {
  const list = (items: Finding[]) => <ul className="plain">{items.map((f) => <li key={f.id}><b>{f.title}</b><small>{pageName[f.page]}. {f.summary}</small></li>)}</ul>;
  const moved = c.metrics.filter((m) => Math.abs(m.before - m.after) > metric[m.key][2] && Math.max(m.before, m.after) > metric[m.key][3]); // good before and good after is not news
  return (
    <>
      {c.fixed.length > 0 && <section><h2>{c.fixed.length} fixed{forClient ? ' since last time' : ''}</h2><ul className="plain done">{c.fixed.map((f) => <li key={f.id}><b>{f.title}</b><small>{pageName[f.page]}</small></li>)}</ul></section>}
      {moved.length > 0 && <section><h2>What moved in the measurements</h2><Scroll><table className="table"><thead><tr><th>Page</th><th>Measurement</th><th className="num-col">Before</th><th className="num-col">After</th><th>Change</th></tr></thead>
        <tbody>{moved.map((m) => { const [name, f] = metric[m.key]; const max = Math.max(m.before, m.after); return <tr key={m.page + m.key}><td>{pageName[m.page]}</td><td>{name}</td><td className="num-col">{f(m.before)}</td><td className="num-col">{f(m.after)}</td><td className="ba"><i style={{ width: `${(m.before / max) * 100}%` }} /><i className={m.after < m.before ? 'good' : 'poor'} style={{ width: `${(m.after / max) * 100}%` }} /><span className="sr">{m.after < m.before ? 'better' : 'worse'}</span></td></tr>; })}</tbody></table></Scroll><p className="note">Small wobbles are left out: these numbers vary a little between any two visits. The grey bar is before, the coloured bar is after.</p></section>}
      {c.appeared.length > 0 && <section><h2>{c.appeared.length} new</h2>{list(c.appeared)}</section>}
      {c.worse.length > 0 && <section><h2>{c.worse.length} got worse</h2>{list(c.worse.map((w) => w.finding))}</section>}
      {c.better.length > 0 && <section><h2>{c.better.length} better, not finished</h2>{list(c.better.map((w) => w.finding))}</section>}
      {!forClient && c.same.length > 0 && <section><h2>{c.same.length} still open</h2>{list(c.same)}</section>}
      {c.notComparable.length > 0 && <p className="note">Checked in only one of the two, so not compared: {c.notComparable.join(', ')}.</p>}
    </>
  );
}
/** Two product pages that scroll together, opened where the changes usually are: around the buy button. */
function Pair({ before, after }: { before: Shot; after: Shot }) {
  const a = useRef<HTMLDivElement>(null), b = useRef<HTMLDivElement>(null);
  useEffect(() => { for (const el of [a.current, b.current]) if (el) el.scrollTop = el.clientWidth * 1.75; }, []);
  const sync = (from: HTMLDivElement | null, to: HTMLDivElement | null) => { if (from && to && Math.abs(to.scrollTop - from.scrollTop) > 1) to.scrollTop = from.scrollTop; };
  return <div className="pair">
    <figure><figcaption>Before</figcaption><div className="phone" ref={a} onScroll={() => sync(a.current, b.current)} tabIndex={0} role="group" aria-label="Before, scrollable"><img src={`/shots/${before.file}`} alt="The product page before" width={before.w} height={before.h} /></div></figure>
    <figure><figcaption>After</figcaption><div className="phone" ref={b} onScroll={() => sync(b.current, a.current)} tabIndex={0} role="group" aria-label="After, scrollable"><img src={`/shots/${after.file}`} alt="The product page after" width={after.w} height={after.h} /></div></figure>
  </div>;
}
export default function Compare({ a, b }: { a: string; b: string }) {
  const c = useApi<Comparison>(`/api/compare/${a}/${b}`, true), one = useApi<{ result: Inspection }>(`/api/inspections/${a}`), two = useApi<{ result: Inspection }>(`/api/inspections/${b}`);
  useTitle('Before and after');
  const error = c.error ?? one.error ?? two.error;
  const { sells, can, ready } = useAccess();
  if (error && !ready) return <Shell><Waiting /></Shell>;
  if (c.error && sells && !can('compare')) return <Gate feature="compare"><PracticePairs /></Gate>;
  if (error) return <Shell><Problem>{error}</Problem></Shell>;
  if (!c.data || !one.data || !two.data) return <Shell><Waiting /></Shell>;
  const shot = (x: Inspection) => x.pages.find((p) => p.kind === 'product')?.phone ?? x.pages[0]?.phone;
  const s1 = shot(one.data.result), s2 = shot(two.data.result);
  const net = c.data.before.findings - c.data.after.findings;
  return (
    <Shell band={
      <div className="ba-head">
        <div>
          <p className="crumb"><Link href={`/i/${b}`}>Back to the inspection</Link></p>
          <h1>{two.data.result.profile.name}: before and after</h1>
          <p className="fromto" aria-hidden="true"><s>{c.data.before.findings}</s><svg viewBox="0 0 40 40"><path d="M3 20h32M22 7l13 13-13 13" fill="none" stroke="#ffc917" strokeWidth="6" /></svg>{c.data.after.findings}</p>
          <p className="verdict">{net > 0 ? `${c.data.before.findings} findings then, ${c.data.after.findings} now.` : net < 0 ? `There are more findings than before: ${c.data.before.findings} then, ${c.data.after.findings} now.` : `The number of findings is the same: ${c.data.after.findings}.`}</p>
          <p className="note">{fmtTime(c.data.before.started)} against {fmtTime(c.data.after.started)}</p>
        </div>
        {s1 && s2 && <Pair before={s1} after={s2} />}
      </div>
    }>
      <div className="changes"><Changes c={c.data} /></div>
    </Shell>
  );
}
