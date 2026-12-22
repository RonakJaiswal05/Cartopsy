import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import type { Verdict } from '../stats/index.ts';
import { peekingRisk, sampleSize } from '../stats/index.ts';
import { post, useApi } from './api.ts';
import { fmtDate, NumberBox, num, pct, Problem, Shell, useTitle, Waiting } from './ui.tsx';

export interface Experiment { key: string; name: string; section: string; host: string | null; control: string; share_b: number; goal: 'cart' | 'order'; base_rate: number; lift: number; simulated: number; created: number; stopped: number | null }
export const verdictWord: Record<Verdict, string> = { broken: 'Do not trust this', 'too-early': 'Too early to say', 'b-better': 'B is better', 'a-better': 'A is better', 'no-difference': 'No clear difference' };

export default function Tests() {
  useTitle('A/B tests');
  const [, go] = useLocation();
  const list = useApi<{ experiments: (Experiment & { verdict: Verdict; progress: number; visitors: number })[] }>('/api/experiments');
  const sections = useApi<{ sections: { name: string }[] }>('/api/sections');
  const [idea] = useState(() => new URLSearchParams(location.search)); // an idea from an audit fills in the form
  const [plan, set] = useState({ rate: 3, lift: 10, visits: 1200, goal: (idea.get('goal') === 'order' ? 'order' : 'cart') as 'cart' | 'order' });
  const perArm = sampleSize(plan.rate / 100, plan.lift / 100), days = Math.ceil((perArm * 2) / Math.max(1, plan.visits));
  const [risk, setRisk] = useState<{ naive: number; safe: number; runs: number } | null>(null);
  const [form, setForm] = useState({ name: idea.get('name')?.slice(0, 80) ?? '', section: idea.get('section') ?? 'sw-delivery-estimate', simulated: true });
  const [error, setError] = useState('');
  useEffect(() => { if (idea.has('name')) document.getElementById('plan')?.scrollIntoView({ block: 'center' }); }, [idea]);
  const words = useMemo(() => (days > 60 ? 'That is longer than most shops can keep a page still. Test a bigger change, or a page more people see.' : days < 7 ? 'Run it for a full week anyway: weekdays and weekends shop differently.' : 'Run it for whole weeks, and decide the end before you start.'), [days]);
  return (
    <Shell band={<>
      <h1>Find out whether it worked</h1>
      <p className="lead">Show half the visitors a change and compare. You can look at the results every day without fooling yourself, which ordinary significance tests do not allow.</p>
    </>}>
      <section>
        <h2>Tests</h2>
        {list.error && <Problem retry={list.reload}>{list.error}</Problem>}
        {!list.data && !list.error && <Waiting />}
        {list.data && <ul className="tests" role="list">{list.data.experiments.map((e) => (
          <li key={e.key} className={`is-${e.verdict}`}>
            <h3><Link href={`/tests/${e.key}`}>{e.name}</Link></h3>
            <p className="big">{verdictWord[e.verdict]}</p>
            <div className="toward" aria-hidden="true"><span style={{ width: pct(Math.min(1, e.progress), 1) }} /></div>
            <p className="note">{pct(e.progress, 0)} of the planned size, {num(e.visitors)} visitors, counting who {e.goal === 'cart' ? 'added to cart' : 'ordered'}. {e.simulated ? 'Made-up visitors, for practice' : `Started ${fmtDate(e.created)}`}{e.stopped ? ', stopped' : ''}.</p>
          </li>))}</ul>}
        {list.data?.experiments.length === 0 && <p className="empty">No tests yet. Open a section in the studio and choose "Test a change".</p>}
      </section>
      <div className="twocol">
        <section className="sheet-card">
          <h2>How long will it take?</h2>
          <div className="whatif">
            <label>Visitors who do it now <NumberBox value={plan.rate} min={0.1} max={90} unit="%" onChange={(rate) => set({ ...plan, rate })} /></label>
            <label>Smallest rise worth finding <NumberBox value={plan.lift} min={1} max={500} unit="%" onChange={(lift) => set({ ...plan, lift })} /></label>
            <label>Visitors a day to that page <NumberBox value={plan.visits} min={1} onChange={(visits) => set({ ...plan, visits })} /></label>
          </div>
          <p className="whatif__out"><strong>About {num(days)} {days === 1 ? 'day' : 'days'}</strong> {num(perArm)} visitors in each variant.</p>
          <p>{words}</p>
          <p className="note">From {pct(plan.rate / 100)} to {pct((plan.rate / 100) * (1 + plan.lift / 100), 2)}, found 8 times out of 10 when it is real, with a 5% chance of a false alarm.</p>
          <form className="stackform" id="plan" onSubmit={(e) => { e.preventDefault(); post<{ key: string }>('/api/experiments', { ...form, baseRate: plan.rate / 100, lift: plan.lift / 100, shareB: 0.5, goal: plan.goal }).then((r) => go(`/tests/${r.key}`), (x) => setError(x.message)); }}>
            <h3>Save this plan as a test</h3>
            <label className="field"><span>Name</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={80} /></label>
            <div className="row">
              <label className="field"><span>Section</span><select value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })}>{sections.data?.sections.map((s) => <option key={s.name}>{s.name}</option>)}</select></label>
              <label className="field"><span>Count visitors who</span><select value={plan.goal} onChange={(e) => set({ ...plan, goal: e.target.value as 'cart' })}><option value="cart">add to cart</option><option value="order">order</option></select></label>
            </div>
            <label className="check"><input type="checkbox" checked={form.simulated} onChange={(e) => setForm({ ...form, simulated: e.target.checked })} /> Practise with made-up visitors</label>
            {error && <p className="field-error" role="alert">{error}</p>}
            <button className="btn">Save the test</button>
          </form>
        </section>
        <section className="bench-panel mat">
          <h2>Why not just check for "95% significant"?</h2>
          <p>Because looking is part of the experiment. If you check an ordinary test every day and stop when it says "significant", two <em>identical</em> pages will often look different.</p>
          <p>Try it. This runs 400 made-up tests in your browser where A and B are exactly the same, checked daily for 28 days.</p>
          <button className="btn quiet" onClick={() => setRisk({ ...peekingRisk({ rate: Math.min(0.5, plan.rate / 100), perDay: Math.max(50, Math.min(20000, plan.visits)), days: 28, runs: 400, seed: Math.floor(Math.random() * 1e6) }), runs: 400 })}>Run 400 identical tests</button>
          <div aria-live="polite">{risk && <><dl className="risk"><div className="bad"><dt>Ordinary 95% test, checked daily</dt><dd>{pct(risk.naive, 1)}</dd><i style={{ width: `${Math.max(risk.naive * 100, 0.4)}%` }} /></div><div><dt>The method used here, checked daily</dt><dd>{pct(risk.safe, 1)}</dd><i style={{ width: `${Math.max(risk.safe * 100, 0.4)}%` }} /></div></dl><p className="note">Share of identical tests that were wrongly called a win.</p></>}</div>
          <p className="note">The method is a confidence sequence. Its promise holds at every look, not only at the end. The price is patience: it needs somewhat more visitors before it calls a winner.</p>
        </section>
      </div>
    </Shell>
  );
}
