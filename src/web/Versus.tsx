import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { LENSES } from '../audit/types.ts';
import type { Inspection } from '../inspect/crawl.ts';
import { checksScore } from '../inspect/score.ts';
import { post, useApi } from './api.ts';
import { Gate, PracticePairs } from './Gate.tsx';
import type { StoreRow } from './Home.tsx';
import type { Job } from './Report.tsx';
import { fmtBytes, fmtMs, Problem, Scroll, Shell, useAccess, useTitle, Waiting } from './ui.tsx';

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
    <Shell band={<>
      <h1>Which shop would you buy from?</h1>
      <p className="lead">Paste your shop and one you compete with. Both are read in the same way, then put next to each other.{sells && ' The built-in checks compare them for free. Shops you open with a credit are compared by what Claude thinks too.'}</p>
      <form className="twoshops" onSubmit={(e) => void submit(e)} noValidate>
        <label>Your shop<input value={mine} onChange={(e) => setMine(e.target.value)} placeholder="yourshop.com" autoCapitalize="none" spellCheck={false} /></label>
        <label>The other shop<input value={other} onChange={(e) => setOther(e.target.value)} placeholder="theirshop.com" autoCapitalize="none" spellCheck={false} /></label>
        <button className="btn" disabled={busy || !mine.trim() || !other.trim()}>{busy ? 'Starting…' : 'Compare them'}</button>
      </form>
      {error && <p className="field-error" role="alert">{error}</p>}
      {ready.length > 1 && <p>Or see an example: <Link href={`/versus/${ready[0].id}/${ready[1].id}`}>{ready[0].name} next to {ready[1].name}</Link></p>}
    </>} />
  );
}

const settled = (j?: Job) => j?.status === 'failed' || (j?.status === 'done' && j.audit?.status !== 'waiting' && j.audit?.status !== 'running');
function Both({ a, b }: { a: string; b: string }) {
  const one = useApi<Job>(`/api/inspections/${a}`), two = useApi<Job>(`/api/inspections/${b}`);
  const waitA = !!one.data && !settled(one.data), waitB = !!two.data && !settled(two.data);
  useEffect(() => { if (!waitA && !waitB) return; const t = setInterval(() => { if (waitA) void one.reload(); if (waitB) void two.reload(); }, 1500); return () => clearInterval(t); }, [waitA, waitB, one.reload, two.reload]);
  const { ready, sells, can } = useAccess();
  const x = one.data?.result, y = two.data?.result, name = (j: Job) => j.result?.profile.name ?? j.host;
  useTitle(x && y ? `${x.profile.name} and ${y.profile.name}` : 'Compare two shops');
  if (one.error || two.error) return <Shell><Problem>{one.error ?? two.error}</Problem></Shell>;
  if (!one.data || !two.data || !ready) return <Shell><Waiting /></Shell>;
  // The practice shops are open to everybody.
  if (sells && !can('compare') && ![one.data, two.data].every((j) => j.host.endsWith('.test'))) return <Gate feature="compare"><PracticePairs /></Gate>;
  for (const j of [one.data, two.data]) if (j.status === 'failed') return <Shell band={<h1>{j.host} could not be read</h1>}><Problem>{j.error}</Problem><p><Link className="btn" href="/versus">Try other shops</Link></p></Shell>;
  if (waitA || waitB || !x || !y) return <Shell band={<><h1>Reading both shops</h1><ul className="both" role="status">{[one.data, two.data].map((j) => <li key={j.id}><b>{name(j)}</b> {settled(j) ? 'Ready' : j.status === 'done' ? 'Claude is writing the audit' : j.status === 'queued' ? 'Waiting for its turn' : j.steps.at(-1)?.step ?? 'Starting'}</li>)}</ul><p>This takes a few minutes. You can leave this page open and come back.</p></>} />;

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
  return (
    <Shell band={<>
      <h1>{A} next to {B}</h1>
      {p && q && <><p className="verdict">{ahead.length ? `${B} is ahead on ${list(ahead)}.` : `${B} is not ahead on anything Claude judged.`} {lead.length ? `${A} is ahead on ${list(lead)}.` : ''}</p>
        <div className="oldduel"><p className="is-a"><b>{p.score}</b><Link href={`/i/${a}`}>{A}</Link></p><p className="is-b"><b>{q.score}</b><Link href={`/i/${b}`}>{B}</Link></p></div></>}
      {!(p && q) && <><p className="verdict">{sells ? `These scores come from the built-in checks. Claude has not audited ${!p && !q ? 'either shop' : !p ? A : B}.` : `Only the measurements can be compared, because there is no audit for ${!p && !q ? 'either shop' : !p ? A : B}.`}</p>
        {sells && <><div className="oldduel"><p className="is-a"><b>{checksScore(x.findings)}</b><Link href={`/i/${a}`}>{A}</Link></p><p className="is-b"><b>{checksScore(y.findings)}</b><Link href={`/i/${b}`}>{B}</Link></p></div><p className="note duel__note">To have Claude judge a shop too, open its report and use a credit.</p></>}</>}
    </>}>
      {lenses.length > 0 && <section><h2>What Claude thought of each</h2>
        <ul className="heads" role="list">{lenses.map((l) => <li key={l.id} className="card"><h3>{LENSES[l.id].name}</h3>{([[A, l.mine, 'a'], [B, l.theirs, 'b']] as const).map(([n, k, c]) => <div key={c} className={`is-${c}`}><span className="heads__name">{n}</span><b>{k.score}</b><span className="lenses__bar" aria-hidden="true"><i style={{ width: `${k.score * 10}%` }} /></span><p>{k.reason}</p></div>)}</li>)}</ul></section>}
      {q && q.strengths.length > 0 && <section><h2>Worth learning from {B}</h2><ul className="plain">{q.strengths.map((s) => <li key={s.title}><b>{s.title}</b><small>{s.detail}{s.quote && <> <q>{s.quote}</q></>}</small></li>)}</ul></section>}
      <div className="twocol">
        <section><h2>Fine at {B}, a problem at {A}</h2>{theirs.length ? <ul className="plain">{theirs.map((f) => <li key={f.id}><b>{f.title}</b>{f.summary && <small>{f.summary}</small>}</li>)}</ul> : <p className="empty">Nothing we measured.</p>}</section>
        <section><h2>Fine at {A}, a problem at {B}</h2>{mine.length ? <ul className="plain">{mine.map((f) => <li key={f.id}><b>{f.title}</b>{f.summary && <small>{f.summary}</small>}</li>)}</ul> : <p className="empty">Nothing we measured.</p>}</section>
      </div>
      <section><h2>In numbers</h2><Scroll><table className="table"><thead><tr><th>Measured</th><th className="num-col">{A}</th><th className="num-col">{B}</th></tr></thead><tbody>{rows.map(([n, get, f]) => { const u = get(x), v = get(y); return <tr key={n}><td>{n}</td>{[[u, v], [v, u]].map(([k, o], i) => <td key={i} className={`num-col ${k != null && o != null && k < o ? 'good' : ''}`}>{k == null ? 'Not measured' : f(k)}</td>)}</tr>; })}</tbody></table></Scroll><p className="note">Lower is better in every row. One visit to each shop, on a simulated mid-range phone.</p></section>
      <p><Link className="btn quiet" href="/versus">Compare other shops</Link></p>
    </Shell>
  );
}
