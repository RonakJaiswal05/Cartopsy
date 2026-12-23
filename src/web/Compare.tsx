import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'wouter';
import type { Comparison } from '../inspect/compare.ts';
import type { Inspection, Shot } from '../inspect/crawl.ts';
import type { Finding } from '../inspect/types.ts';
import { useApi } from './api.ts';
import { Gate, PracticePairs } from './Gate.tsx';
import { fmtBytes, fmtMs, fmtTime, pageName, Pill, Problem, Shell, useAccess, useTitle, Waiting } from './ui.tsx';
import './compare.css';

const metric = { lcpMs: ['Main picture shown', fmtMs, 150, 2500], cls: ['Layout movement', (n: number) => n.toFixed(2), 0.05, 0.1], longTaskMs: ['Page frozen', fmtMs, 150, 300], transferBytes: ['Downloaded', fmtBytes, 50_000, 0] } as const;
type Level = 'high' | 'mid' | 'good' | 'plain';
/** What changed between two readings of one shop: fixed first, then what got worse and what is new. Also printed in a client's report. */
export function Changes({ c, forClient }: { c: Comparison; forClient?: boolean }) {
  const list = (items: Finding[], level: Level, word: string) => <ul className="rows changed" role="list">{items.map((f) => <li key={f.id}><div className="changed__item"><b>{f.title}</b><Pill level={level}>{word}</Pill><small>{pageName[f.page]}. {f.summary}</small></div></li>)}</ul>;
  const part = (n: number, title: ReactNode, eyebrow: string, body: ReactNode) => n > 0 && <section className="changes__part"><span className="eyebrow">{eyebrow}</span><h2>{title}</h2>{body}</section>;
  const moved = c.metrics.filter((m) => Math.abs(m.before - m.after) > metric[m.key][2] && Math.max(m.before, m.after) > metric[m.key][3]); // good before and good after is not news
  const quiet = !c.fixed.length && !c.appeared.length && !c.worse.length && !c.better.length && !moved.length;
  return (
    <>
      {quiet && <p className="callout callout--sun changes__none"><b>Nothing changed between these two readings.</b> {c.same.length > 0 ? `The same ${c.same.length === 1 ? 'problem is' : `${c.same.length} problems are`} still open.` : 'There was nothing to fix, and there still is not.'}</p>}
      {part(c.fixed.length, <>{c.fixed.length} fixed{forClient ? ' since last time' : ''}</>, 'Gone since the first reading',
        <ul className="rows changed changed--fixed" role="list">{c.fixed.map((f, i) => <li key={f.id}><div className="changed__item"><b className="fixed-line">{f.title}</b>{i === 0 ? <span className="stamp stamp--good" {...(forClient ? {} : { 'data-fx': 'stamp' })}>Fixed</span> : <Pill level="good">Fixed</Pill>}<small>{pageName[f.page]}</small></div></li>)}</ul>)}
      {part(c.worse.length, <>{c.worse.length} got worse</>, 'There before, and bigger now', list(c.worse.map((w) => w.finding), 'high', 'Worse'))}
      {part(c.appeared.length, <>{c.appeared.length} new</>, 'Not there the first time', list(c.appeared, 'high', 'New'))}
      {part(moved.length, 'What moved in the measurements', 'Was, and now',
        <><ul className="moved" role="list">{moved.map((m) => { const [name, f] = metric[m.key], better = m.after < m.before, by = m.before ? Math.round((Math.abs(m.after - m.before) / m.before) * 100) : null; return (
          <li key={m.page + m.key}><p className="moved__what"><b>{name}</b><span className="micro">{pageName[m.page]}</span></p>
            <p className="was-now moved__nums"><span className="moved__was"><span className="sr">Before: </span>{f(m.before)}</span><span className="was-now__arrow" aria-hidden="true" /><span className="moved__now"><span className="sr">After: </span>{f(m.after)}</span></p>
            <p className={`delta ${better ? 'delta--good' : 'delta--bad'} moved__delta`}>{by != null && by < 1000 ? `${by}% ` : ''}{better ? 'better' : 'worse'}</p></li>); })}</ul>
          <p className="note">Lower is better for each of these. Small wobbles are left out: these numbers vary a little between any two visits.</p></>)}
      {part(c.better.length, <>{c.better.length} better, not finished</>, 'Smaller than it was', list(c.better.map((w) => w.finding), 'mid', 'Better'))}
      {!forClient && part(c.same.length, <>{c.same.length} still open</>, 'The same as before', list(c.same, 'plain', 'Still open'))}
      {c.notComparable.length > 0 && <p className="note changes__not">Checked in only one of the two, so not compared: {c.notComparable.join(', ')}.</p>}
    </>
  );
}
/** Two product pages that scroll together, opened where the changes usually are: around the buy button. */
function Pair({ before, after }: { before: Shot; after: Shot }) {
  const a = useRef<HTMLDivElement>(null), b = useRef<HTMLDivElement>(null);
  useEffect(() => { for (const el of [a.current, b.current]) if (el) el.scrollTop = el.clientWidth * 1.75; }, []);
  const sync = (from: HTMLDivElement | null, to: HTMLDivElement | null) => { if (from && to && Math.abs(to.scrollTop - from.scrollTop) > 1) to.scrollTop = from.scrollTop; };
  const one = (s: 'a' | 'b', word: string, shot: Shot, ref: typeof a, other: typeof a) => (
    <figure className={`side side--${s}`}><figcaption className="side__name h3">{word}</figcaption>
      <div className="shot shot--phone"><div className="shot__view" ref={ref} onScroll={() => sync(ref.current, other.current)} tabIndex={0} role="group" aria-label={`${word}, scrollable`}><div className="shot__page"><img src={`/shots/${shot.file}`} alt={`The product page ${word.toLowerCase()}`} width={shot.w} height={shot.h} /></div></div></div></figure>
  );
  return <div className="pair">{one('a', 'Before', before, a, b)}{one('b', 'After', after, b, a)}</div>;
}
export default function Compare({ a, b }: { a: string; b: string }) {
  const c = useApi<Comparison>(`/api/compare/${a}/${b}`, true), one = useApi<{ result: Inspection }>(`/api/inspections/${a}`), two = useApi<{ result: Inspection }>(`/api/inspections/${b}`);
  useTitle('Before and after');
  const error = c.error ?? one.error ?? two.error;
  const { sells, can, ready } = useAccess();
  if (error && !ready) return <Shell><Waiting /></Shell>;
  if (c.error && sells && !can('compare')) return <Gate feature="compare"><PracticePairs /></Gate>;
  if (error) return <Shell band={<><span className="eyebrow">Before and after</span><h1>This comparison did not open</h1></>}><Problem>{error}</Problem></Shell>;
  if (!c.data || !one.data || !two.data) return <Shell><Waiting /></Shell>;
  const shot = (x: Inspection) => x.pages.find((p) => p.kind === 'product')?.phone ?? x.pages[0]?.phone;
  const s1 = shot(one.data.result), s2 = shot(two.data.result);
  const was = c.data.before.findings, now = c.data.after.findings, net = was - now;
  return (
    <Shell bandClass="ba" band={<>
      <ul className="crumb" role="list"><li><Link href={`/i/${b}`}>Back to the inspection</Link></li><li aria-current="page">Before and after</li></ul>
      <h1>{two.data.result.profile.name}: before and after</h1>
      <div className="ba__sum">
        <div className="was-now ba__nums">
          <p className="side side--a"><span className="side__name h3">Before</span><span className="sticker sticker--white sticker--big ba__n" style={{ '--tilt': '-3deg' } as CSSProperties}><b>{was}</b><small>{was === 1 ? 'finding' : 'findings'}</small></span><span className="micro">{fmtTime(c.data.before.started)}</span></p>
          <span className="was-now__arrow" aria-hidden="true" />
          <p className="side side--b"><span className="side__name h3">After</span><span className={`sticker sticker--big ba__n sticker--${net > 0 ? 'mint' : net < 0 ? 'hot' : 'sun'}`} style={{ '--tilt': '3deg' } as CSSProperties} data-fx="slap"><b>{now}</b><small>{now === 1 ? 'finding' : 'findings'}</small></span><span className="micro">{fmtTime(c.data.after.started)}</span></p>
        </div>
        <div className="ba__say">
          <p className="verdict">{net > 0 ? `${was} findings then, ${now} now.` : net < 0 ? `There are more findings than before: ${was} then, ${now} now.` : `The number of findings is the same: ${now}.`}</p>
          <p className="ba__tally"><span className={`delta ${net > 0 ? 'delta--good' : net < 0 ? 'delta--bad' : ''}`}>{net > 0 ? `${net} fewer` : net < 0 ? `${-net} more` : 'No change'}</span><span className="micro">{c.data.fixed.length} fixed · {c.data.worse.length} worse · {c.data.appeared.length} new</span></p>
        </div>
      </div>
    </>}>
      <div className="ba__body">
        {s1 && s2 && <section className="ba__screens" aria-labelledby="screens-h"><span className="eyebrow">They scroll together</span><h2 id="screens-h" className="h3">The product page, then and now</h2><Pair before={s1} after={s2} /></section>}
        <div className="changes"><Changes c={c.data} /></div>
      </div>
    </Shell>
  );
}
