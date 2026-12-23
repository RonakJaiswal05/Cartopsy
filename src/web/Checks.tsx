import { Link } from 'wouter';
import type { Finding } from '../inspect/types.ts';
import { useApi } from './api.ts';
import { Problem, Prose, Shell, useAccess, useTitle, Waiting } from './ui.tsx';

const slug = (a: string) => a.toLowerCase().replace(/\W+/g, '-');
export default function Checks() {
  useTitle('What is checked');
  const { data, error } = useApi<{ rules: (Finding & { needsBrowser?: boolean })[]; reach: Record<string, number> }>('/api/rules');
  const inside = useAccess().can('studio');
  if (error) return <Shell><Problem>{error}</Problem></Shell>;
  if (!data) return <Shell><Waiting /></Shell>;
  const areas = [...new Set(data.rules.map((r) => r.area))];
  return (
    <Shell band={<>
      <h1>What is checked, and why</h1>
      <p className="lead">{data.rules.length} rules. Each has a fixed impact from 1 to 5, which is our judgement, with the reason next to it. Disagree with one? Ignore it with a clear conscience.</p>
    </>}>
      <div className="rules-page">
        <nav className="areas" aria-label="Areas">{areas.map((a) => <a key={a} href={`#${slug(a)}`}>{a}<span>{data.rules.filter((r) => r.area === a).length}</span></a>)}</nav>
        <div>
          <section className="sheet-card"><h2>How a finding is scored</h2><p>Impact × reach × confidence × extent. Reach is how many shoppers meet the page: product {data.reach.product}, home {data.reach.home}, cart {data.reach.cart}, collection {data.reach.collection}. Those are our estimates, not figures from your shop. Extent is how bad it is here, from what we measured.</p></section>
          {areas.map((a) => (
            <section key={a} id={slug(a)} aria-labelledby={`${slug(a)}-h`}><h2 id={`${slug(a)}-h`}>{a}</h2>
              <ul className="rules" role="list">{data.rules.filter((r) => r.area === a).map((r) => (
                <li key={r.id}>
                  <div><h3>{r.title}</h3><p>{r.impactReason}</p><p className="note"><span className="impact" aria-hidden="true">{[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= r.impact ? 'on' : ''} />)}</span>Impact {r.impact} of 5. {r.needsBrowser ? 'Needs a browser' : 'Read from the page source'}.</p></div>
                  <div><p><Prose html={r.fix} />{r.section && inside && <> <Link href={`/studio/${r.section}`}>Open the section</Link></>}</p></div>
                </li>))}</ul></section>
          ))}
        </div>
      </div>
    </Shell>
  );
}
