import { useEffect, useState } from 'react';
import { contrast, parseColor } from '../liquid/color.ts';
import type { PortalView } from '../server/clients.ts';
import { api } from './api.ts';
import { changeWord } from './Clients.tsx';
import { fmtDate, Problem, Waiting } from './ui.tsx';
import './clients.css';

/**
 * The studio's colour can be anything, so the text on it is whichever of white and ink reads better, as on a client report.
 * A few middling colours give neither of them 4.5 to 1. Black always does there, because white and black cross at 4.58.
 */
export function colours(accent: string) {
  const own = parseColor(accent), on = (c: string) => (own ? contrast(own, parseColor(c)!) : 1);
  return { '--agency': own ? accent : '#1d4f91', '--on-agency': !own || on('#ffffff') >= 4.5 ? '#fff' : on('#10201b') >= 4.5 ? '#10201b' : '#000', '--agency-text': own && on('#ffffff') >= 4.5 ? accent : '#10201b' } as React.CSSProperties;
}

/** What a client sees with their private link: their shops, the scores over time, and the reports. No way into the rest of the app. */
export default function Portal({ token }: { token: string }) {
  const [state, set] = useState<{ data?: PortalView; error?: string }>({});
  useEffect(() => { api<PortalView>(`/api/portal/${encodeURIComponent(token)}`, { stay: true }).then((data) => set({ data }), (e: Error) => set({ error: e.message })); }, [token]);
  const { data } = state;
  useEffect(() => { document.title = data ? `Shop reports for ${data.client} | ${data.agency.name}` : 'Shop reports'; }, [data]);
  if (state.error) return <main className="portal"><h1>This page is not available</h1><Problem>{state.error}</Problem></main>;
  if (!data) return <main className="portal"><Waiting /></main>;
  const { agency } = data;
  return (
    <main className="portal" style={colours(agency.accent)} data-portal-ready>
      <header className="portal__head">
        <div className="portal__by">{agency.logo ? <img src={agency.logo} alt={agency.name} /> : <b>{agency.name}</b>}<button className="btn quiet noprint" onClick={() => print()}>Print or save as PDF</button></div>
        <h1>Shop reports for {data.client}</h1>
        <p>Prepared by {agency.name}.</p>
      </header>
      {data.shops.length === 0 && <p className="empty">There are no shops on this page yet.</p>}
      {data.shops.map((s, i) => {
        const now = s.history.at(-1), first = s.history[0], change = s.history.length > 1 ? now!.score - first.score : null;
        return (
          <section key={s.host} className="portal-shop" aria-labelledby={`shop-${i}`}>
            <h2 id={`shop-${i}`}>{s.name}</h2>
            {s.name !== s.host && <p className="note">{s.host}</p>}
            {!now ? <p className="empty">This shop has not been checked yet.</p> : <>
              <p className="portal-shop__score"><b>{now.score}</b> out of 100 on {fmtDate(now.at)}</p>
              {change != null && <p className="portal-shop__change">{changeWord(change)} since the first check on {fmtDate(first.at)}, when it was {first.score}.</p>}
              {s.history.length > 1 && <ScoreChart name={s.name} history={s.history} />}
              <table className="table portal-shop__history">
                <caption>Every check of {s.name}</caption>
                <thead><tr><th scope="col">Date</th><th scope="col" className="num-col">Score out of 100</th></tr></thead>
                <tbody>{[...s.history].reverse().map((h, n) => <tr key={n}><td>{fmtDate(h.at)}</td><td className="num-col">{h.score}</td></tr>)}</tbody>
              </table>
            </>}
            <h3>Reports</h3>
            {s.reports.length === 0 ? <p className="empty">No reports of this shop yet.</p> : (
              <ul className="portal-shop__reports">{s.reports.map((r) => <li key={r.token}><a href={`/r/${r.token}`}>Report of {fmtDate(r.created)}<span className="sr"> for {s.name}</span></a></li>)}</ul>
            )}
          </section>
        );
      })}
      <footer className="portal__foot"><p>The score counts what a set of fixed checks found on the public pages of the shop, with one visit to each page on a simulated phone. A higher score means fewer things in a shopper's way. It is not a forecast of sales.</p><p>{agency.name}</p></footer>
    </main>
  );
}

const W = 640, H = 200, L = 34, R = 44, T = 14, B = 30;
/** One line, so no legend: the score from 0 to 100 over time, with the last value written at its end. The table under it has every number. */
function ScoreChart({ name, history }: { name: string; history: PortalView['shops'][number]['history'] }) {
  const [at, setAt] = useState<number | null>(null);
  const t0 = history[0].at, t1 = history.at(-1)!.at, last = history.at(-1)!;
  const x = (t: number) => L + (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0)) * (W - L - R), y = (v: number) => T + ((100 - v) / 100) * (H - T - B);
  const h = at == null ? null : history[at];
  return (
    <figure className="portal-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Score of ${name} over time: from ${history[0].score} on ${fmtDate(t0)} to ${last.score} on ${fmtDate(t1)}.`}
        onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W; setAt(history.reduce((best, p, i) => (Math.abs(x(p.at) - px) < Math.abs(x(history[best].at) - px) ? i : best), 0)); }} onPointerLeave={() => setAt(null)}>
        {[0, 50, 100].map((v) => <g key={v}><line className="portal-chart__grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
        <polyline className="portal-chart__line" points={history.map((p) => `${x(p.at).toFixed(1)},${y(p.score).toFixed(1)}`).join(' ')} />
        {history.length <= 24 && history.map((p, i) => <circle key={i} className="portal-chart__dot" cx={x(p.at)} cy={y(p.score)} r="4" />)}
        <circle className="portal-chart__dot" cx={x(last.at)} cy={y(last.score)} r="5" /><text className="portal-chart__last" x={x(last.at) + 10} y={y(last.score) + 5}>{last.score}</text>
        <text x={L} y={H - 8}>{fmtDate(t0)}</text><text x={W - R} y={H - 8} textAnchor="end">{fmtDate(t1)}</text>
        {h && <g><line className="portal-chart__cross" x1={x(h.at)} x2={x(h.at)} y1={T} y2={H - B} /><circle className="portal-chart__dot" cx={x(h.at)} cy={y(h.score)} r="6" /></g>}
      </svg>
      {h && <figcaption className="portal-chart__tip" aria-hidden="true">{fmtDate(h.at)}: {h.score} out of 100</figcaption>}
    </figure>
  );
}
