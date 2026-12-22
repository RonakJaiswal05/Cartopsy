import { Link } from 'wouter';
import type { Finding } from '../inspect/types.ts';
import { useApi } from './api.ts';
import { Problem, Prose, Shell, useTitle, Waiting } from './ui.tsx';

export default function Checks() {
  useTitle('What is checked');
  const { data, error } = useApi<{ rules: (Finding & { needsBrowser?: boolean })[]; reach: Record<string, number> }>('/api/rules');
  if (error) return <Shell><Problem>{error}</Problem></Shell>;
  if (!data) return <Shell><Waiting /></Shell>;
  const areas = [...new Set(data.rules.map((r) => r.area))];
  return (
    <Shell>
      <h1>What is checked, and why</h1>
      <p className="lead">{data.rules.length} rules. Each has a fixed impact from 1 to 5, which is our judgement, with the reason next to it. Disagree with one? Ignore it with a clear conscience.</p>
      <p>The score is impact × reach × confidence × extent. Reach is how many shoppers meet the page: product {data.reach.product}, home {data.reach.home}, cart {data.reach.cart}, collection {data.reach.collection}. Those are our estimates, not figures from your shop. Extent is how bad it is here, from what we measured.</p>
      {areas.map((a) => (
        <section key={a}><h2>{a}</h2><div className="scroll"><table className="list rules"><thead><tr><th>Check</th><th className="n">Impact</th><th>Why that impact</th><th>Fix</th></tr></thead>
          <tbody>{data.rules.filter((r) => r.area === a).map((r) => <tr key={r.id}><td><b>{r.title}</b><small>{r.needsBrowser ? 'Needs a browser' : 'Read from the page source'}</small></td><td className="n">{r.impact}</td><td>{r.impactReason}</td><td><Prose html={r.fix} />{r.section && <> <Link href={`/studio/${r.section}`}>Open the section</Link></>}</td></tr>)}</tbody></table></div></section>
      ))}
    </Shell>
  );
}
