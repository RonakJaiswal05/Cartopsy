import type { Comparison } from '../inspect/compare.ts';
import type { Inspection } from '../inspect/crawl.ts';
import type { Evidence } from '../inspect/types.ts';
import { contrast, parseColor } from '../liquid/color.ts';
import type { Agency } from '../server/app.ts';
import { useApi } from './api.ts';
import { Changes } from './Compare.tsx';
import { FindingBody, severityWord } from './Report.tsx';
import { fmtDate, fmtMs, pageName, Problem, useTitle, Waiting } from './ui.tsx';

interface Data { agency: Agency; client: string; note: string; created: number; inspection: Omit<Inspection, 'profile'> & { name: string }; comparison: Comparison | null }
export default function ClientReport({ token }: { token: string }) {
  const { data, error } = useApi<Data>(`/api/reports/${token}`);
  useTitle(data ? `Shop inspection for ${data.client}` : 'Shop inspection');
  if (error) return <main className="client"><Problem>{error}</Problem></main>;
  if (!data) return <main className="client"><Waiting /></main>;
  const { agency, inspection: x } = data;
  const main = x.findings.filter((f) => f.score >= 35).slice(0, 8), rest = x.findings.filter((f) => !main.includes(f));
  const product = x.metrics.find((m) => m.page === 'product');
  const quick = main.filter((f) => f.effort === 'minutes');
  return (
    <main className="client" data-report-ready style={colours(agency.accent)}>
      <header className="client__head">
        <div className="client__by">{agency.logo ? <img src={agency.logo} alt={agency.name} /> : <b>{agency.name}</b>}<a className="btn quiet noprint" href={`/r/${token}/report.pdf`} download>Download PDF</a></div>
        <h1>Shop inspection for {data.client}</h1>
        <p>{x.host}, {fmtDate(data.created)}. Prepared by {agency.name}.</p>
      </header>
      {data.note && <p className="client__note">{data.note}</p>}
      <section><h2>In short</h2>
        <p className="lead">{main.length === 0 ? 'We found no serious obstacles.' : `We found ${main.length} ${main.length === 1 ? 'thing that gets' : 'things that get'} in the way of buying${quick.length ? `, and ${quick.length === main.length ? 'all' : quick.length} of them can be fixed in minutes` : ''}.`}{product?.lcpMs ? ` On a mid-range phone the main picture of a product page appears after ${fmtMs(product.lcpMs)}. Under 2.5 s is considered good.` : ''}</p>
        <ol className="client__toc">{main.map((f) => <li key={f.id}><a href={`#c-${f.id}`}>{f.title}</a><small>{pageName[f.page]}, {f.effort === 'minutes' ? 'minutes' : `about ${f.effort}`}</small></li>)}</ol>
      </section>
      {data.comparison && <Changes c={data.comparison} forClient />}
      <h2 className="client__sec">What to fix, in order</h2>
      {main.map((f, i) => { const r = f.evidence.find((e): e is Extract<Evidence, { type: 'region' }> => e.type === 'region'); return (
        <article key={f.id} id={`c-${f.id}`} className="client__f"><div className="client__text"><h3><span className="balloon" aria-hidden="true">{i + 1}</span>{f.title}</h3><p className="note">{severityWord[f.score >= 60 ? 'high' : 'mid']}. {pageName[f.page]}. {f.effort === 'minutes' ? 'Takes minutes' : `Takes about ${f.effort}`}.</p><FindingBody f={f} forClient /></div>{r && <Crop e={r} />}</article>
      ); })}
      {rest.length > 0 && <section><h2>Smaller things</h2><ul className="plain">{rest.map((f) => <li key={f.id}><b>{f.title}</b><small>{f.summary}</small></li>)}</ul></section>}
      <section><h2>Already good</h2><p className="client__good">{x.passed.map((p) => p.title).join('. ')}.</p></section>
      <footer className="client__foot"><p>Measured with one visit to each page on a simulated phone. The order is a judgement about what helps shoppers most. It is not a forecast of sales.</p><p>{[agency.name, agency.email].filter(Boolean).join(', ')}</p></footer>
    </main>
  );
}
/** The studio's colour can be anything, so the text on it is whichever of black and white reads better. */
function colours(accent: string) {
  const own = parseColor(accent), on = (c: string) => (own ? contrast(own, parseColor(c)!) : 1);
  return { '--agency': accent, '--on-agency': on('#ffffff') >= on('#10201b') ? '#fff' : '#10201b', '--agency-text': on('#ffffff') >= 4.5 ? accent : '#10201b' } as React.CSSProperties;
}
/** The part of the screenshot around the marked region. */
function Crop({ e }: { e: Extract<Evidence, { type: 'region' }> }) {
  const w = e.shotW, h = Math.min(e.shotH, Math.max(w * 0.9, Math.min(w * 1.7, e.box.h + w * 0.5)));
  const top = Math.max(0, Math.min(e.shotH - h, e.box.y + e.box.h / 2 - h / 2));
  const p = (v: number, t: number) => `${(v / t) * 100}%`;
  return <figure className={`crop ${w > 800 ? 'crop--wide' : ''}`}><div style={{ aspectRatio: `${w} / ${h}` }}><img src={`/shots/${e.shot}`} alt="" style={{ top: p(-top, h) }} /><span className="mark" style={{ left: p(e.box.x, w), top: p(e.box.y - top, h), width: p(e.box.w, w), height: p(Math.min(e.box.h, h), h) }} /></div><figcaption>{e.label}</figcaption></figure>;
}
