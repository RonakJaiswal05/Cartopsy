import { useState, type CSSProperties } from 'react';
import { Link, useLocation } from 'wouter';
import type { Verdict } from '../stats/index.ts';
import { api, post, useApi } from './api.ts';
import { DifferenceChart, Key, LiftChart, type Day } from './charts.tsx';
import { verdictFill, verdictWord, type Experiment } from './Tests.tsx';
import { fmtDate, NumberBox, num, pct, Problem, Shell, useTitle, Waiting, Scroll } from './ui.tsx';
import './tests.css';

interface Results { verdict: Verdict; ratio: { p: number; ok: boolean }; seq: { diff: number; low: number; high: number; decided: boolean }; progress: number; fullWeek: boolean; elapsed: number; plannedPerArm: number; a: { n: number; x: number }; b: { n: number; x: number }; history: Day[]; posterior: { chanceB: number; low: number; median: number; high: number; expectedLoss: number; lo: number; hi: number; bins: number[] } }
interface Data { experiment: Experiment; results: Results }
const points = (d: number) => `${d >= 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(2)}`;
const stampFor: Partial<Record<Verdict, [word: string, kind: string]>> = { 'b-better': ['Decided', 'stamp--good'], 'a-better': ['Decided', 'stamp--good'], 'no-difference': ['Finished', ''], broken: ['Broken', 'stamp--hot'] };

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
  const empty = r.a.n + r.b.n === 0, stamp = empty ? undefined : stampFor[r.verdict];
  const bins = r.posterior.bins, total = bins.reduce((a, b) => a + b, 0) || 1, edge = (i: number) => r.posterior.lo + (i / bins.length) * (r.posterior.hi - r.posterior.lo);
  return (
    <Shell cta={false} bandClass="thead" band={<>
      <ul className="crumb" role="list"><li><Link href="/tests">All tests</Link></li><li>{e.simulated ? 'Practice test' : `Started ${fmtDate(e.created)}`}</li></ul>
      <div className="thead__row"><h1>{e.name}</h1>{stamp && <span className={`stamp ${stamp[1]} thead__stamp`}>{stamp[0]}</span>}</div>
      <p className="thead__meta micro">Section {e.section}. A is {e.control === 'nothing' ? 'the page without it' : 'the first version'}. {e.stopped ? 'Stopped.' : ''}</p>
      <div className="row thead__do">{!e.stopped && !e.simulated && <button className="btn btn--quiet btn--small" onClick={() => void post(`/api/experiments/${id}/stop`).then(reload)}>Stop counting</button>}<button className="btn btn--quiet btn--small" onClick={() => (sure ? void api(`/api/experiments/${id}`, { method: 'DELETE' }).then(() => go('/tests')) : setSure(true))}>{sure ? 'Delete for good?' : 'Delete'}</button></div>
    </>}>
      <section className="tread" aria-live="polite" aria-label="The verdict">
        <div className="tread__say">
          <h2 className={`sticker sticker--big sticker--${empty ? 'white' : verdictFill[r.verdict]} tread__verdict`}><b>{empty ? 'Waiting for the first visitor' : verdictWord[r.verdict]}</b></h2>
          <p className="lead">{empty ? 'Nothing has been recorded. Install the section and the pixel, then open the page once yourself.' : explain(r, goal)}</p>
          <div className="progress" aria-hidden="true" style={{ '--p': Math.min(1, r.progress) } as CSSProperties} />
          <p className="note">{num(Math.min(r.a.n, r.b.n))} of {num(r.plannedPerArm)} planned visitors in the smaller variant, {r.elapsed} full {r.elapsed === 1 ? 'day' : 'days'}{r.fullWeek ? '' : '. Nothing is called before a full week'}.</p>
        </div>
        {!empty && r.verdict !== 'broken' && <Span low={r.seq.low} high={r.seq.high} diff={r.seq.diff} />}
      </section>
      {!!e.simulated && <p className="callout callout--sun madeup"><b>These visitors are made up.</b> They come from the simulator below, not from a shop.</p>}

      {!empty && <>
        <section aria-labelledby="counts-h"><h2 id="counts-h">The counts</h2>
          <dl className="measures counts">
            {(['a', 'b'] as const).map((v) => <div key={v} className={`counts__${v}`}><dt>{v.toUpperCase()}: {goal}</dt><dd>{rate(r[v])}</dd><dd className="counts__of">{num(r[v].x)} of {num(r[v].n)} {goal}</dd></div>)}
            <div><dt>Visitors</dt><dd>{num(r.a.n + r.b.n)}</dd><dd className="counts__of">{num(r.plannedPerArm * 2)} planned</dd></div>
            <div><dt>Full days</dt><dd>{r.elapsed}</dd><dd className="counts__of">{r.fullWeek ? 'A full week has passed' : 'Not a full week yet'}</dd></div>
          </dl>
          <p className={r.ratio.ok ? 'note' : 'problem'}>{r.ratio.ok ? `The split is what it should be (${pct(1 - e.share_b, 0)} to ${pct(e.share_b, 0)}).` : `The split is wrong. With ${pct(e.share_b, 0)} meant for B, counts this uneven would happen by chance about once in ${num(Math.min(1e9, 1 / Math.max(r.ratio.p, 1e-9)))} tests. Something loses visitors from one side, often a slow page, a redirect or a bot filter. Fix that and start again.`}</p>
        </section>
        <div className="cols-2 tcharts"><section aria-labelledby="diff-h"><h2 id="diff-h" className="h3">The difference, day by day</h2>
          <p>B minus A, in percentage points. The band is where the true difference plausibly lies. When the whole band leaves the zero line, the result is safe to act on.</p>
          <DifferenceChart days={r.history} planned={r.plannedPerArm} madeUp={!!e.simulated} />
          <details className="tnumbers"><summary>Show the numbers</summary><Scroll><table className="table"><thead><tr><th className="num-col">Day</th><th className="num-col">A visitors</th><th className="num-col">A {goal}</th><th className="num-col">B visitors</th><th className="num-col">B {goal}</th><th className="num-col">Difference</th><th className="num-col">Range</th></tr></thead><tbody>{r.history.map((d) => <tr key={d.day}><td className="num-col">{d.day}</td><td className="num-col">{num(d.an)}</td><td className="num-col">{num(d.ax)}</td><td className="num-col">{num(d.bn)}</td><td className="num-col">{num(d.bx)}</td><td className="num-col">{points(d.diff)}</td><td className="num-col">{points(d.low)} to {points(d.high)}</td></tr>)}</tbody></table></Scroll></details>
        </section>
        <section aria-labelledby="size-h"><h2 id="size-h" className="h3">How big is the effect?</h2>
          <p>There is {r.posterior.chanceB > 0.99 ? 'a more than 99%' : r.posterior.chanceB < 0.01 ? 'a less than 1%' : `a ${pct(r.posterior.chanceB, 0)}`} chance that B is better. The most likely size is around {pct(r.posterior.median, 0)}, and 95% of the possibilities lie between {pct(r.posterior.low, 0)} and {pct(r.posterior.high, 0)}. This is for judging size. The verdict above does not use it, because it does not protect against peeking.</p>
          <Key items={[['k2', 'A is better'], ['k3', 'B is better']]} />
          <LiftChart lo={r.posterior.lo} hi={r.posterior.hi} bins={bins} />
          <details className="tnumbers"><summary>Show the numbers</summary><Scroll><table className="table"><thead><tr><th>Lift of B over A</th><th className="num-col">How likely</th></tr></thead><tbody>{bins.map((b, i) => b / total >= 0.0005 && <tr key={i}><td>{pct(edge(i))} to {pct(edge(i + 1))}</td><td className="num-col">{pct(b / total)}</td></tr>)}</tbody></table></Scroll></details>
        </section></div>
      </>}
      {!!e.simulated && <Simulator id={id} e={e} done={(d) => set(d)} />}
    </Shell>
  );
}
/** The answer as a picture: the range the true difference could be in, set against zero. */
function Span({ low, high, diff }: { low: number; high: number; diff: number }) {
  const most = Math.max(Math.abs(low), Math.abs(high)) * 1.7 || 1, at = (v: number) => `${50 + (v / most) * 50}%`;
  return <div className="range" role="img" aria-label={`The true difference is plausibly between ${points(low)} and ${points(high)} percentage points.`}>
    <p className="micro range__h" aria-hidden="true">Where the true difference plausibly is, in points</p>
    <div className="range__plot" aria-hidden="true">
      <div className="range__line" /><div className="range__bar" style={{ left: at(low), width: `${((high - low) / most) * 50}%` }} /><div className="range__zero"><span>no difference</span></div><div className="range__dot" style={{ left: at(diff) }} />
      <b className="lo" style={{ left: at(low) }}>{points(low)}</b><b style={{ left: at(high) }}>{points(high)}</b>
    </div>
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
    <section className="panel tsim" aria-labelledby="sim-h"><div><span className="eyebrow">What if</span><h2 id="sim-h">Simulator</h2><p>You set the truth, chance does the rest. Try a lift of zero and see what the page says.</p></div>
      <form onSubmit={(x) => { x.preventDefault(); void run(s.seed); }}>
        <div className="tfields tfields--across">
          <label className="field"><span>True share in A</span><NumberBox value={s.rateA} min={0.1} max={80} unit="%" onChange={(rateA) => set({ ...s, rateA })} /></label>
          <label className="field"><span>True lift of B</span><NumberBox value={s.lift} min={-90} max={300} unit="%" onChange={(lift) => set({ ...s, lift })} /></label>
          <label className="field"><span>Visitors a day</span><NumberBox value={s.perDay} min={10} max={200000} step={1} onChange={(perDay) => set({ ...s, perDay })} /></label>
          <label className="field"><span>Days</span><NumberBox value={s.days} min={1} max={90} step={1} onChange={(days) => set({ ...s, days })} /></label>
          <label className="field"><span>Visitors B loses</span><NumberBox value={s.lossB} min={0} max={50} unit="%" onChange={(lossB) => set({ ...s, lossB })} /></label>
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="row tsim__go"><button className="btn btn--hot" disabled={busy}>Make up visitors</button><button type="button" className="btn btn--quiet" disabled={busy} onClick={() => void run(s.seed + 1)}>Same truth, different luck</button></div>
      </form></section>
  );
}
