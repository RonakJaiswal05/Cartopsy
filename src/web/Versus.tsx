import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { LENSES } from '../audit/types.ts';
import type { Inspection } from '../inspect/crawl.ts';
import { checksScore } from '../inspect/score.ts';
import { post, useApi } from './api.ts';
import { Gate, PracticePairs } from './Gate.tsx';
import type { StoreRow } from './Home.tsx';
import type { Job } from './Report.tsx';
import { Arrow, fmtBytes, fmtMs, Problem, Score, Shell, useAccess, useTitle, Waiting } from './ui.tsx';
import './compare.css';

export default function Versus({ a, b }: { a?: string; b?: string }) {
  const { ready, sells, can } = useAccess();
  if (a && b) return <Both a={a} b={b} />;
  if (!ready) return <Shell><Waiting /></Shell>;
  return sells && !can('compare') ? <Gate feature="compare"><PracticePairs /></Gate> : <Pick />;
}

function Pick() {
  useTitle('Compare two shops');
  const [, go] = useLocation(), { sells } = useAccess();
  const [mine, setMine] = useState(() => new URLSearchParams(location.search).get('mine')?.slice(0, 200) ?? ''), [other, setOther] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const stores = useApi<{ stores: StoreRow[] }>('/api/stores');
  const ready = stores.data?.stores.filter((s) => s.demo).flatMap((s) => { const r = s.runs.find((x) => x.score != null); return r ? [{ name: s.name, id: r.id }] : []; }) ?? [];
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const one = await post<{ id: string }>('/api/inspections', { url: mine }), two = await post<{ id: string }>('/api/inspections', { url: other });
      go(`/versus/${one.id}/${two.id}`);
    } catch (x) { setError((x as Error).message); setBusy(false); }
  };
  return (
    <Shell cta={false} band={<>
      <span className="eyebrow">Two shops, side by side</span>
      <h1>Which shop would you buy from?</h1>
      <p className="lead">Paste your shop and one you compete with. Both are read in the same way, then put next to each other.{sells && ' The built-in checks compare them for free. Shops you open with a credit are compared by what Claude thinks too.'}</p>
    </>}>
      <form className="pick" onSubmit={(e) => void submit(e)} noValidate>
        <div className="duel">
          <div className="side side--a"><label className="side__name" htmlFor="pick-a">Your shop</label><div className="ask__box pick__box"><input id="pick-a" value={mine} onChange={(e) => setMine(e.target.value)} placeholder="yourshop.com" autoCapitalize="none" spellCheck={false} inputMode="url" /></div></div>
          <p className="duel__vs" aria-hidden="true">vs</p>
          <div className="side side--b"><label className="side__name" htmlFor="pick-b">The other shop</label><div className="ask__box pick__box"><input id="pick-b" value={other} onChange={(e) => setOther(e.target.value)} placeholder="theirshop.com" autoCapitalize="none" spellCheck={false} inputMode="url" /></div></div>
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="pick__go">
          <button className="btn btn--hot btn--big" disabled={busy || !mine.trim() || !other.trim()}>{busy ? 'Starting…' : 'Compare them'} <Arrow /></button>
          <p className="note">{!mine.trim() || !other.trim() ? 'Fill in both addresses first. ' : ''}Reading two shops takes a few minutes. Nothing is bought or changed.</p>
        </div>
      </form>
      {ready.length > 1 && <p className="pick__example"><span className="micro">No shop at hand?</span> Or see an example: <Link href={`/versus/${ready[0].id}/${ready[1].id}`}>{ready[0].name} next to {ready[1].name}</Link></p>}
    </Shell>
  );
}

const settled = (j?: Job) => j?.status === 'failed' || (j?.status === 'done' && j.audit?.status !== 'waiting' && j.audit?.status !== 'running');
type Tug = { key: string; name: ReactNode; a: ReactNode; b: ReactNode; share: number; win: 'a' | 'b' | null; more?: ReactNode };
/** One row per part: A's number, a rope pulled towards whoever is ahead, B's number. Only the one ahead is marked. */
function Tugs({ rows, A, B }: { rows: Tug[]; A: string; B: string }) {
  const side = (r: Tug, s: 'a' | 'b') => <span className={`tugs__n ${r.win === s ? 'winner' : ''}`}><span className="sr">{s === 'a' ? A : B}: </span>{s === 'a' ? r.a : r.b}{r.win === s && <small>ahead</small>}</span>;
  return (
    <ul className="tugs" role="list">{rows.map((r) => (
      <li key={r.key}>
        <h3 className="tugs__name">{r.name}</h3>
        <div className="tugs__row">{side(r, 'a')}<span className="tug" aria-hidden="true" style={{ '--a': r.share } as CSSProperties} />{side(r, 'b')}</div>
        {r.more}
      </li>))}</ul>
  );
}
const Names = ({ A, B }: { A: string; B: string }) => <ul className="legend duel__key" role="list"><li><i className="k2" />{A}</li><li><i className="k3" />{B}</li></ul>;

function Both({ a, b }: { a: string; b: string }) {
  const one = useApi<Job>(`/api/inspections/${a}`), two = useApi<Job>(`/api/inspections/${b}`);
  const waitA = !!one.data && !settled(one.data), waitB = !!two.data && !settled(two.data);
  useEffect(() => { if (!waitA && !waitB) return; const t = setInterval(() => { if (waitA) void one.reload(); if (waitB) void two.reload(); }, 1500); return () => clearInterval(t); }, [waitA, waitB, one.reload, two.reload]);
  const { ready, sells, can } = useAccess();
  const x = one.data?.result, y = two.data?.result, name = (j: Job) => j.result?.profile.name ?? j.host;
  useTitle(x && y ? `${x.profile.name} and ${y.profile.name}` : 'Compare two shops');
  if (one.error || two.error) return <Shell band={<><span className="eyebrow">Two shops, side by side</span><h1>This comparison did not open</h1></>}><Problem>{one.error ?? two.error}</Problem><p className="versus__again"><Link className="btn" href="/versus">Compare two shops</Link></p></Shell>;
  if (!one.data || !two.data || !ready) return <Shell><Waiting /></Shell>;
  // The practice shops are open to everybody.
  if (sells && !can('compare') && ![one.data, two.data].every((j) => j.host.endsWith('.test'))) return <Gate feature="compare"><PracticePairs /></Gate>;
  for (const j of [one.data, two.data]) if (j.status === 'failed') return <Shell band={<><span className="eyebrow">Two shops, side by side</span><h1>{j.host} could not be read</h1></>}><Problem>{j.error}</Problem><p className="versus__again"><Link className="btn" href="/versus">Try other shops</Link></p></Shell>;
  if (waitA || waitB || !x || !y) {
    const state = (j: Job) => (settled(j) ? 'Ready' : j.status === 'done' ? 'Claude is writing the audit' : j.status === 'queued' ? 'Waiting for its turn' : j.steps.at(-1)?.step ?? 'Starting');
    return (
      <Shell cta={false} band={<><span className="eyebrow">Two shops, side by side</span><h1>Reading both shops</h1><p className="lead">This takes a few minutes. You can leave this page open and come back.</p></>}>
        <div className="duel reading-two" role="status">{[one.data, two.data].map((j, i) => [i === 1 && <p key="vs" className="duel__vs" aria-hidden="true">vs</p>,
          <div key={i} className={`side side--${i ? 'b' : 'a'}`}><p className="side__name">{name(j)}</p><div className="receipt"><p className="micro">{i ? 'The other shop' : 'Your shop'}</p><p className="reading-two__now">{settled(j) ? <span className="stamp stamp--good">Ready</span> : <span className="waiting">{state(j)}</span>}</p><hr /><p>{j.host}</p></div></div>])}</div>
      </Shell>
    );
  }

  const p = one.data.audit?.result, q = two.data.audit?.result;
  const lenses = p && q ? p.lenses.flatMap((l) => { const m = q.lenses.find((k) => k.lens === l.lens); return m ? [{ id: l.lens, mine: l, theirs: m }] : []; }) : [];
  const ahead = lenses.filter((l) => l.theirs.score > l.mine.score), lead = lenses.filter((l) => l.mine.score > l.theirs.score);
  const list = (i: typeof lenses) => i.map((l) => LENSES[l.id].name.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1');
  const passes = (i: Inspection) => new Set(i.passed.map((r) => r.id));
  const only = (has: Inspection, lacks: Inspection) => lacks.findings.filter((f) => passes(has).has(f.id));
  const theirs = only(y, x), mine = only(x, y);
  const product = (i: Inspection) => i.metrics.find((m) => m.page === 'product');
  const rows: [string, (i: Inspection) => number | null | undefined, (n: number) => string][] = [
    ['Main picture on the product page, on a phone', (i) => product(i)?.lcpMs, fmtMs], ['Size of the product page', (i) => product(i)?.transferBytes, fmtBytes], ['Scripts on the product page', (i) => product(i)?.scriptBytes, fmtBytes], ['Measured problems', (i) => i.findings.length, String],
  ];
  const A = x.profile.name, B = y.profile.name;
  const scores = p && q ? [p.score, q.score] : sells ? [checksScore(x.findings), checksScore(y.findings)] : null;
  const shot = (i: Inspection) => i.pages.find((g) => g.kind === 'home')?.phone ?? i.pages.find((g) => g.phone)?.phone ?? null;
  const side = (s: 'a' | 'b', id: string, n: string, i: Inspection, score: number | undefined) => {
    const pic = shot(i), wins = scores && score != null && score > scores[s === 'a' ? 1 : 0];
    return (
      <div className={`side side--${s}`}>
        <h2 className="side__name"><Link href={`/i/${id}`}>{n}</Link></h2>
        <div className="side__top">
          {score != null && <Score value={score} of />}
          <p className="side__facts"><span className="micro">{s === 'a' ? 'Your shop' : 'The other shop'}</span><span>{i.host}</span><span>{i.findings.length} measured {i.findings.length === 1 ? 'problem' : 'problems'}</span>{wins && <span className="stamp stamp--good">Ahead</span>}</p>
        </div>
        {pic && <div className="shot shot--phone side__shot"><div className="shot__view" tabIndex={0} role="group" aria-label={`Home page of ${n} on a phone, scrollable`}><div className="shot__page"><img src={`/shots/${pic.file}`} alt={`The home page of ${n} on a phone`} width={pic.w} height={pic.h} loading="lazy" /></div></div></div>}
      </div>
    );
  };
  return (
    <Shell band={<>
      <span className="eyebrow">Two shops, side by side</span>
      <h1>{A} next to {B}</h1>
      {p && q && <p className="verdict">{ahead.length ? `${B} is ahead on ${list(ahead)}.` : `${B} is not ahead on anything Claude judged.`} {lead.length ? `${A} is ahead on ${list(lead)}.` : ''}</p>}
      {!(p && q) && <><p className="verdict">{sells ? `These scores come from the built-in checks. Claude has not audited ${!p && !q ? 'either shop' : !p ? A : B}.` : `Only the measurements can be compared, because there is no audit for ${!p && !q ? 'either shop' : !p ? A : B}.`}</p>
        {sells && <p className="note">To have Claude judge a shop too, open its report and use a credit.</p>}</>}
    </>}>
      <section className="duel versus__duel" aria-label="The two shops">
        {side('a', a, A, x, scores?.[0])}
        <p className="duel__vs" aria-hidden="true">vs</p>
        {side('b', b, B, y, scores?.[1])}
      </section>
      {lenses.length > 0 && <section aria-labelledby="thought-h"><span className="eyebrow">Marks out of 10, part by part</span><h2 id="thought-h">What Claude thought of each</h2>
        <Names A={A} B={B} />
        <Tugs A={A} B={B} rows={lenses.map((l) => ({ key: l.id, name: LENSES[l.id].name, a: l.mine.score, b: l.theirs.score, share: l.mine.score + l.theirs.score ? (l.mine.score / (l.mine.score + l.theirs.score)) * 100 : 50, win: l.mine.score > l.theirs.score ? 'a' : l.theirs.score > l.mine.score ? 'b' : null,
          more: <div className="tugs__why"><p className="side--a"><span className="sr">{A}: </span>{l.mine.reason}</p><p className="side--b"><span className="sr">{B}: </span>{l.theirs.reason}</p></div> }))} />
      </section>}
      {q && q.strengths.length > 0 && <section aria-labelledby="copy-h"><span className="eyebrow">Worth copying</span><h2 id="copy-h">Worth learning from {B}</h2>
        <ol className="fixes copy" role="list">{q.strengths.map((s, i) => <li key={s.title} className="fix copy__item"><span className="n n--mid" aria-hidden="true">{i + 1}</span><div><h3 className="fix__title">{s.title}</h3><p>{s.detail}</p>{s.quote && <blockquote className="quote">{s.quote}</blockquote>}</div></li>)}</ol></section>}
      <div className="cols-2 versus__only">
        <section className="side side--a"><h2 className="side__name h3">Fine at {B}, a problem at {A}</h2>{theirs.length ? <ul className="rows only" role="list">{theirs.map((f) => <li key={f.id}><b>{f.title}</b>{f.summary && <small>{f.summary}</small>}</li>)}</ul> : <p className="empty">Nothing we measured.</p>}</section>
        <section className="side side--b"><h2 className="side__name h3">Fine at {A}, a problem at {B}</h2>{mine.length ? <ul className="rows only" role="list">{mine.map((f) => <li key={f.id}><b>{f.title}</b>{f.summary && <small>{f.summary}</small>}</li>)}</ul> : <p className="empty">Nothing we measured.</p>}</section>
      </div>
      <section aria-labelledby="numbers-h"><span className="eyebrow">Measured on a phone</span><h2 id="numbers-h">In numbers</h2>
        <Names A={A} B={B} />
        <Tugs A={A} B={B} rows={rows.map(([n, get, f]) => { const u = get(x), v = get(y), both = u != null && v != null; return { key: n, name: n, a: u == null ? 'Not measured' : f(u), b: v == null ? 'Not measured' : f(v), share: both && u + v > 0 ? (v / (u + v)) * 100 : 50, win: both && u < v ? 'a' as const : both && v < u ? 'b' as const : null }; })} />
        <p className="note">Lower is better in every row, and the bar leans towards the shop that does better. One visit to each shop, on a simulated mid-range phone.</p></section>
      <p className="versus__again"><Link className="btn btn--quiet" href="/versus">Compare other shops</Link></p>
    </Shell>
  );
}
