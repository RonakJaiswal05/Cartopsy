import { useState, type CSSProperties } from 'react';
import { Link } from 'wouter';
import type { Finding } from '../inspect/types.ts';
import { useApi } from './api.ts';
import { Barcode, Problem, Prose, Shell, useAccess, useTitle, Waiting } from './ui.tsx';
import './checks.css';

const slug = (a: string) => a.toLowerCase().replace(/\W+/g, '-');
type Rule = Finding & { needsBrowser?: boolean };
export default function Checks() {
  useTitle('What is checked');
  const { data, error, reload } = useApi<{ rules: Rule[]; reach: Record<string, number> }>('/api/rules');
  const inside = useAccess().can('studio');
  const [q, setQ] = useState(''), [picked, setPicked] = useState(() => location.hash.slice(1)); // /checks#cart opens one area
  const head = <><span className="eyebrow">Reference</span><h1>What is checked, and why</h1></>;
  if (error) return <Shell band={head}><Problem retry={reload}>{error}</Problem></Shell>;
  if (!data) return <Shell band={head}><Waiting /></Shell>;
  const areas = [...new Set(data.rules.map((r) => r.area))], area = areas.find((a) => slug(a) === picked);
  const pick = (a?: string) => { setPicked(a ? slug(a) : ''); history.replaceState(history.state, '', a ? `#${slug(a)}` : location.pathname); };
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // Every rule stays in the page: a search or an area only hides the ones it does not match.
  const found = (r: Rule) => { const text = `${r.title} ${r.area} ${r.impactReason} ${r.fix} ${r.id}`.toLowerCase(); return words.every((w) => text.includes(w)); };
  const hit = (r: Rule) => (!area || r.area === area) && found(r);
  const shown = data.rules.filter(hit).length, matches = data.rules.filter(found).length;
  return (
    <Shell band={<>
      {head}
      <p className="lead">{data.rules.length} rules. Each has a fixed impact from 1 to 5, which is our judgement, with the reason next to it. Disagree with one? Ignore it with a clear conscience.</p>
    </>}>
      <div className="grid checks">
        <aside className="span-4 checks__side">
          <div className="receipt checks__areas" role="group" aria-label="Show one area">
            <p className="receipt__title" aria-hidden="true">Areas</p>
            <ul className="checks__list" role="list">
              <li><button type="button" aria-pressed={!area} onClick={() => pick()}><span>All areas</span> <b>{matches}</b></button></li>
              {areas.map((a) => <li key={a}><button type="button" aria-pressed={a === area} onClick={() => pick(a)}><span>{a}</span> <b>{data.rules.filter((r) => r.area === a && found(r)).length}</b></button></li>)}
            </ul>
            <hr />
            <p className="receipt__total"><span>Checks</span><span>{data.rules.length}</span></p>
            <Barcode text={`checks-${data.rules.length}`} />
          </div>
        </aside>
        <div className="span-8 checks__main">
          <form className="checks__find" role="search" onSubmit={(e) => e.preventDefault()}>
            <label className="field"><span>Search the checks</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="delivery, images, cart…" autoComplete="off" spellCheck={false} /></label>
            <p className="micro checks__count" role="status">{words.length || area ? `${shown} of ${data.rules.length} checks${area ? ` in ${area}` : ''}${words.length ? ' match' : ''}` : `All ${data.rules.length} checks`}</p>
          </form>
          {words.length > 0 && shown === 0 && <div className="empty"><p>No check{area && ` in ${area}`} mentions "{q.trim()}".</p><p><button type="button" className="btn btn--quiet btn--small" onClick={() => { setQ(''); pick(); }}>Show all checks</button></p></div>}
          <section className="callout checks__how" aria-labelledby="how-h"><h2 id="how-h" className="h3">How a finding is scored</h2><p className="formula checks__formula">Impact × reach × confidence × extent</p><p>Reach is how many shoppers meet the page: product {data.reach.product}, home {data.reach.home}, cart {data.reach.cart}, collection {data.reach.collection}. Those are our estimates, not figures from your shop. Extent is how bad it is here, from what we measured.</p></section>
          {areas.map((a) => { const rules = data.rules.filter((r) => r.area === a); return (
            <section key={a} id={slug(a)} className="checks__area" aria-labelledby={`${slug(a)}-h`} hidden={!rules.some(hit)}><h2 id={`${slug(a)}-h`}>{a} <span className="checks__n">{rules.length}</span></h2>
              <ul className="fixes" role="list">{rules.map((r) => (
                <li key={r.id} hidden={!hit(r)}>
                  <details className="fix fix--mid rule">
                    <summary><span className="rule__head"><h3 className="rule__title">{r.title}</h3><span className="rule__w"><span className="blocks" aria-hidden="true" style={{ '--v': r.impact * 2 } as CSSProperties} /><span className="micro">Impact {r.impact} of 5</span></span></span></summary>
                    <div className="rule__body">
                      <p className="rule__why">{r.impactReason}</p>
                      <div className="todo"><h4>What to do</h4><p><Prose html={r.fix} />{r.section && inside && <> <Link href={`/studio/${r.section}`}>Open the section</Link></>}</p></div>
                      <p className="micro rule__how">{r.needsBrowser ? 'Needs a browser' : 'Read from the page source'}.</p>
                    </div>
                  </details>
                </li>))}</ul></section>
          ); })}
        </div>
      </div>
    </Shell>
  );
}
