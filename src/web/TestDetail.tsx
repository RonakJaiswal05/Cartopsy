import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import type { Verdict } from '../stats/index.ts';
import { api, post, useApi } from './api.ts';
import { DifferenceChart, Key, LiftChart, type Day } from './charts.tsx';
import { verdictWord, type Experiment } from './Tests.tsx';
import { fmtDate, NumberBox, num, pct, Problem, Shell, useTitle, Waiting, Scroll } from './ui.tsx';

interface Results { verdict: Verdict; ratio: { p: number; ok: boolean }; seq: { diff: number; low: number; high: number; decided: boolean }; progress: number; fullWeek: boolean; elapsed: number; plannedPerArm: number; a: { n: number; x: number }; b: { n: number; x: number }; history: Day[]; posterior: { chanceB: number; low: number; median: number; high: number; expectedLoss: number; lo: number; hi: number; bins: number[] } }
interface Data { experiment: Experiment; results: Results }
const points = (d: number) => `${d >= 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(2)}`;

export default function TestDetail({ id }: { id: string }) {
  const [, go] = useLocation();
  const { data, error, reload, set } = useApi<Data>(`/api/experiments/${id}`);
  const [sure, setSure] = useState(false);
  useTitle(data?.experiment.name ?? 'Test');
  if (error) return <Shell><Problem retry={reload}>{error}</Problem></Shell>;
  if (!data) return <Shell><Waiting /></Shell>;
  const { experiment: e, results: r } = data;
  const rate = (x: { n: number; x: number }) => (x.n ? pct(x.x / x.n, 2) : 'No visitors');
  const goal = e.goal === 'cart' ? 'added to cart' : 'ordered';
  const empty = r.a.n + r.b.n === 0;
  return (
    <Shell bandClass={`reading reading--${empty ? 'none' : r.verdict}`} band={<>
      <header className="report-head"><div><p className="crumb"><Link href="/tests">All tests</Link></p><h1>{e.name}</h1><p>{e.simulated ? 'Practice test' : `Started ${fmtDate(e.created)}`}. Section {e.section}. A is {e.control === 'nothing' ? 'the page without it' : 'the first version'}. {e.stopped ? 'Stopped.' : ''}</p></div>
        <div className="row">{!e.stopped && !e.simulated && <button className="btn quiet" onClick={() => void post(`/api/experiments/${id}/stop`).then(reload)}>Stop counting</button>}<button className="btn quiet" onClick={() => (sure ? void api(`/api/experiments/${id}`, { method: 'DELETE' }).then(() => go('/tests')) : setSure(true))}>{sure ? 'Delete for good?' : 'Delete'}</button></div></header>
      <div aria-live="polite">
        <div className="reading__grid">
          <div><h2 className="big">{empty ? 'Waiting for the first visitor' : verdictWord[r.verdict]}</h2>
            <p className="lead">{empty ? 'Nothing has been recorded. Install the section and the pixel, then open the page once yourself.' : explain(r, goal)}</p>
            <div className="toward" aria-hidden="true"><span style={{ width: pct(Math.min(1, r.progress), 1) }} /></div>
            <p className="note">{num(Math.min(r.a.n, r.b.n))} of {num(r.plannedPerArm)} planned visitors in the smaller variant, {r.elapsed} full {r.elapsed === 1 ? 'day' : 'days'}{r.fullWeek ? '' : '. Nothing is called before a full week'}.</p></div>
          {!empty && r.verdict !== 'broken' && <Span low={r.seq.low} high={r.seq.high} diff={r.seq.diff} />}
        </div>
      </div>
    </>}>
      {!!e.simulated && <p className="madeup"><b>These visitors are made up.</b> They come from the simulator below, not from a shop.</p>}

      {!empty && <>
        <section><h2>The counts</h2>
          <div className="versus">{(['a', 'b'] as const).map((v) => <article key={v}><h3>{v.toUpperCase()}</h3><b>{rate(r[v])}</b><p>{num(r[v].x)} of {num(r[v].n)} {goal}</p></article>)}</div>
          <p className={r.ratio.ok ? 'note' : 'problem'}>{r.ratio.ok ? `The split is what it should be (${pct(1 - e.share_b, 0)} to ${pct(e.share_b, 0)}).` : `The split is wrong. With ${pct(e.share_b, 0)} meant for B, counts this uneven would happen by chance about once in ${num(Math.min(1e9, 1 / Math.max(r.ratio.p, 1e-9)))} tests. Something loses visitors from one side, often a slow page, a redirect or a bot filter. Fix that and start again.`}</p>
        </section>
        <div className="pair-cols"><section><h2>The difference, day by day</h2>
          <p className="under">B minus A, in percentage points. The band is where the true difference plausibly lies. When the whole band leaves the zero line, the result is safe to act on.</p>
          <DifferenceChart days={r.history} planned={r.plannedPerArm} />
          <details><summary>Show the numbers</summary><Scroll><table className="table"><thead><tr><th className="num-col">Day</th><th className="num-col">A visitors</th><th className="num-col">A {goal}</th><th className="num-col">B visitors</th><th className="num-col">B {goal}</th><th className="num-col">Difference</th><th className="num-col">Range</th></tr></thead><tbody>{r.history.map((d) => <tr key={d.day}><td className="num-col">{d.day}</td><td className="num-col">{num(d.an)}</td><td className="num-col">{num(d.ax)}</td><td className="num-col">{num(d.bn)}</td><td className="num-col">{num(d.bx)}</td><td className="num-col">{points(d.diff)}</td><td className="num-col">{points(d.low)} to {points(d.high)}</td></tr>)}</tbody></table></Scroll></details>
        </section>
        <section><h2>How big is the effect?</h2>
          <p className="under">There is {r.posterior.chanceB > 0.99 ? 'a more than 99%' : r.posterior.chanceB < 0.01 ? 'a less than 1%' : `a ${pct(r.posterior.chanceB, 0)}`} chance that B is better. The most likely size is around {pct(r.posterior.median, 0)}, and 95% of the possibilities lie between {pct(r.posterior.low, 0)} and {pct(r.posterior.high, 0)}. This is for judging size. The verdict above does not use it, because it does not protect against peeking.</p>
          <LiftChart lo={r.posterior.lo} hi={r.posterior.hi} bins={r.posterior.bins} />
          <Key items={[['bar-a', 'A is better'], ['bar-b', 'B is better']]} />
        </section></div>
      </>}
      {!!e.simulated && <Simulator id={id} e={e} done={(d) => set(d)} />}
    </Shell>
  );
}
/** The answer as a picture: the range the true difference could be in, set against zero. */
function Span({ low, high, diff }: { low: number; high: number; diff: number }) {
  const most = Math.max(Math.abs(low), Math.abs(high)) * 1.3 || 1, at = (v: number) => `${50 + (v / most) * 50}%`;
  return <div className="span" role="img" aria-label={`The true difference is plausibly between ${points(low)} and ${points(high)} percentage points.`}>
    <div className="span__line" /><div className="span__bar" style={{ left: at(low), width: `${((high - low) / most) * 50}%` }} /><div className="span__zero"><span>no difference</span></div><div className="span__dot" style={{ left: at(diff) }} />
    <b className={low < 0 ? 'lo' : ''} style={{ left: at(low) }}>{points(low)}</b><b className={high < 0 ? '' : 'close'} style={{ left: at(high) }}>{points(high)}</b>
  </div>;
}
function explain(r: Results, goal: string) {
  const range = `The true difference is plausibly between ${points(r.seq.low)} and ${points(r.seq.high)} percentage points`;
  switch (r.verdict) {
    case 'broken': return 'The two groups are not the size they should be, so they are not comparable. Ignore every other number on this page until that is fixed.';
    case 'b-better': return `More visitors ${goal} with B. ${range}, and zero is not in it. You can stop now and keep B.`;
    case 'a-better': return `Fewer visitors ${goal} with B. ${range}, and zero is not in it. Keep A.`;
    case 'no-difference': return `You reached the size you planned and the difference is too small to call. ${range}. Keep whichever is simpler, and test something bolder.`;
    default: return `${r.seq.decided ? 'The difference already looks real, but a full week has not passed.' : `${range}, so it could still go either way.`} If you stop now because it looks good, you are likely to be wrong. Let it run.`;
  }
}
function Simulator({ id, e, done }: { id: string; e: Experiment; done: (d: Data) => void }) {
  const [s, set] = useState({ rateA: +(e.base_rate * 100).toFixed(2), lift: 10, perDay: 1000, days: 21, lossB: 0, seed: 1 });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (seed: number) => { setBusy(true); set({ ...s, seed }); try { done(await post<Data>(`/api/experiments/${id}/simulate`, { rateA: s.rateA / 100, rateB: (s.rateA / 100) * (1 + s.lift / 100), perDay: s.perDay, days: s.days, lossB: s.lossB / 100, seed })); setError(''); } catch (x) { setError((x as Error).message); } setBusy(false); };
  return (
    <section className="card"><h2>Simulator</h2><p className="under">You set the truth, chance does the rest. Try a lift of zero and see what the page says.</p>
      <form onSubmit={(x) => { x.preventDefault(); void run(s.seed); }}>
        <div className="whatif across">
          <label>True share in A <NumberBox value={s.rateA} min={0.1} max={80} unit="%" onChange={(rateA) => set({ ...s, rateA })} /></label>
          <label>True lift of B <NumberBox value={s.lift} min={-90} max={300} unit="%" onChange={(lift) => set({ ...s, lift })} /></label>
          <label>Visitors a day <NumberBox value={s.perDay} min={10} max={200000} step={1} onChange={(perDay) => set({ ...s, perDay })} /></label>
          <label>Days <NumberBox value={s.days} min={1} max={90} step={1} onChange={(days) => set({ ...s, days })} /></label>
          <label>Visitors B loses <NumberBox value={s.lossB} min={0} max={50} unit="%" onChange={(lossB) => set({ ...s, lossB })} /></label>
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="row"><button className="btn" disabled={busy}>Make up visitors</button><button type="button" className="btn quiet" disabled={busy} onClick={() => void run(s.seed + 1)}>Same truth, different luck</button></div>
      </form></section>
  );
}
