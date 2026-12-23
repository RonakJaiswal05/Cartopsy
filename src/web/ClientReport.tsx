import type { CSSProperties } from 'react';
import { LENSES, type Audit } from '../audit/types.ts';
import { BRAND } from '../brand.ts';
import type { Comparison } from '../inspect/compare.ts';
import type { Inspection } from '../inspect/crawl.ts';
import { checksScore } from '../inspect/score.ts';
import type { Evidence } from '../inspect/types.ts';
import type { Agency } from '../server/app.ts';
import { colours } from './agency.ts';
import { useApi } from './api.ts';
import { effortWord, Gaps, impactWord, pageLabel, Proof } from './AuditParts.tsx';
import { Changes } from './Compare.tsx';
import { FindingBody, severityWord } from './Report.tsx';
import { fmtDate, fmtMs, pageName, Pill, Problem, scoreLevel, useTitle, Waiting } from './ui.tsx';
import './agency.css';
import './client-report.css';

type Region = Extract<Evidence, { type: 'region' }>;
const levelOf = { high: 'high', medium: 'mid', low: 'plain' } as const;
/** The number of a finding: the same on its title, in the list at the front and on the picture. */
const Num = ({ n, level }: { n: number; level: 'high' | 'mid' | 'plain' }) => <span className={`n ${level === 'high' ? '' : `n--${level}`}`.trim()} aria-hidden="true">{n}</span>;

interface Data { agency: Agency; client: string; note: string; created: number; inspection: Omit<Inspection, 'profile'> & { name: string }; comparison: Comparison | null; audit: Audit | null }
export default function ClientReport({ token }: { token: string }) {
  const { data, error } = useApi<Data>(`/api/reports/${token}`);
  useTitle(data ? `${data.audit ? 'Shop audit' : 'Shop inspection'} for ${data.client}` : 'Shop report');
  if (error) return <main className="paper-doc creport creport--gone"><div className="frame frame--text"><h1>This report is not available</h1><Problem>{error}</Problem></div></main>;
  if (!data) return <main className="paper-doc creport"><div className="frame"><Waiting /></div></main>;
  const { agency, inspection: x, audit: a } = data;
  // With an audit, Claude's issues lead and the measurements they do not mention follow.
  const used = new Set(a?.issues.map((i) => i.check));
  const main = a ? [] : x.findings.filter((f) => f.score >= 35).slice(0, 8), rest = x.findings.filter((f) => !main.includes(f) && !used.has(f.id));
  const title = a ? 'Shop audit' : 'Shop inspection';
  const product = x.metrics.find((m) => m.page === 'product');
  const quick = main.filter((f) => f.effort === 'minutes');
  const score = a ? a.score : checksScore(x.findings), count = a ? a.issues.length : main.length;
  const open = a?.doubts.filter((d) => d.answer !== 'answered') ?? [];
  return (
    <main className="paper-doc creport" data-report-ready style={colours(agency.accent)}>
      <div className="frame">
        <header className="cover">
          <div className="creport__by"><div className="agency">{agency.logo ? <img src={agency.logo} alt={agency.name} /> : <b>{agency.name}</b>}</div><a className="btn btn--agency btn--small no-print" href={`/r/${token}/report.pdf`} download>Download PDF</a></div>
          <div className="cover__title">
            <p className="eyebrow">{x.name !== data.client ? `${x.name}, ` : ''}{x.host}</p>
            <h1>{title} for {data.client}</h1>
          </div>
          <div className="cover__foot">
            <p className="creport__meta">{fmtDate(data.created)}<br />Prepared by {agency.name}.<br />{count} {count === 1 ? 'thing' : 'things'} to fix, in order.</p>
            <p className="creport__score"><span className={`score score--${scoreLevel(score)}`}><b>{score}</b><small> out of 100</small></span></p>
          </div>
        </header>

        {data.note && <p className="creport__note">{data.note}</p>}
        {a && <section className="creport__short"><h2>In short</h2>
          <div className="creport__cols">
            <div>
              <p className="creport__verdict">{a.verdict}</p>
              <h3 className="creport__sub">What to fix, in order</h3>
              <ol className="creport__toc" role="list">{a.issues.map((i, n) => <li key={i.id}><Num n={n + 1} level={levelOf[i.impact]} /><a href={`#c-${i.id}`}>{i.title}</a><small>{pageLabel(i.page)}, {i.effort === 'minutes' ? 'minutes' : `about ${i.effort}`}</small></li>)}</ol>
            </div>
            <div className="creport__marks">
              <h3 className="creport__sub">Marks out of ten</h3>
              <dl className="lens-list">{a.lenses.map((l) => <div key={l.lens}><dt>{LENSES[l.lens].name}</dt><dd><span className={`blocks ${l.score < 5 ? 'blocks--low' : ''}`} style={{ '--v': l.score } as CSSProperties} aria-hidden="true" /><b>{l.score}<span className="sr"> out of 10</span></b><span className="lens-list__why">{l.reason}</span></dd></div>)}</dl>
            </div>
          </div>
        </section>}
        {!a && <section className="creport__short"><h2>In short</h2>
          <p className="creport__verdict">{main.length === 0 ? 'We found no serious obstacles.' : `We found ${main.length} ${main.length === 1 ? 'thing that gets' : 'things that get'} in the way of buying${quick.length ? `, and ${quick.length === main.length ? 'all' : quick.length} of them can be fixed in minutes` : ''}.`}{product?.lcpMs ? ` On a mid-range phone the main picture of a product page appears after ${fmtMs(product.lcpMs)}. Under 2.5 s is considered good.` : ''}</p>
          <ol className="creport__toc" role="list">{main.map((f, n) => <li key={f.id}><Num n={n + 1} level={f.score >= 60 ? 'high' : 'mid'} /><a href={`#c-${f.id}`}>{f.title}</a><small>{pageName[f.page]}, {f.effort === 'minutes' ? 'minutes' : `about ${f.effort}`}</small></li>)}</ol>
        </section>}
        {data.comparison && <section className="creport__changes changes"><Changes c={data.comparison} forClient /></section>}

        {count > 0 && <h2 className="creport__sec">{a ? 'One by one' : 'What to fix, in order'}</h2>}
        {a?.issues.map((i, n) => (
          <article key={i.id} id={`c-${i.id}`} className="finding">
            <div className="finding__text">
              <header className="finding__head"><Num n={n + 1} level={levelOf[i.impact]} /><h3>{i.title}</h3><p className="finding__meta"><Pill level={levelOf[i.impact]}>{impactWord[i.impact]}</Pill><span>{pageLabel(i.page)}. {effortWord(i.effort)}.</span></p></header>
              <p className="finding__what">{i.what}</p><p>{i.why}</p>
              <div className="todo"><h4>What to do</h4><p className="creport__pre"><Gaps text={i.fix} /></p></div>
              <Proof i={i} x={x} pages={x.read?.length ?? x.pages.length} plain />
            </div>
            {i.mark && <Crop n={n + 1} level={levelOf[i.impact]} e={{ type: 'region', shot: i.mark.shot, shotW: i.mark.w, shotH: i.mark.h, box: i.mark.box, label: pageLabel(i.page) }} />}
          </article>))}
        {main.map((f, i) => { const r = f.evidence.find((e): e is Region => e.type === 'region'), level = f.score >= 60 ? 'high' : 'mid'; return (
          <article key={f.id} id={`c-${f.id}`} className="finding">
            <div className="finding__text">
              <header className="finding__head"><Num n={i + 1} level={level} /><h3>{f.title}</h3><p className="finding__meta"><Pill level={level}>{severityWord[level]}</Pill><span>{pageName[f.page]}. {f.effort === 'minutes' ? 'Takes minutes' : `Takes about ${f.effort}`}.</span></p></header>
              <FindingBody f={f} forClient />
            </div>
            {r && <Crop n={i + 1} level={level} e={r} />}
          </article>
        ); })}

        {a && a.rewrites.length > 0 && <section><h2>Words to paste in</h2><p className="note">Text in [brackets] is for you to fill in.</p>
          {a.rewrites.map((r, i) => <div key={i} className="reword"><h3>{r.place}</h3><div className="reword__pair"><div className="reword__old"><h4>Now</h4><p>{r.before}</p></div><div className="reword__new"><h4>Instead</h4><p className="creport__pre"><Gaps text={r.after} /></p></div></div><p className="note">{r.why}{r.unsure.length > 0 && ` Check before publishing: ${r.unsure.join(', ')}.`}</p></div>)}
        </section>}
        {open.length > 0 && <section><h2>Questions your shoppers cannot answer</h2><ul className="asked" role="list">{open.map((d) => <li key={d.question}><p className="asked__q">{d.question}</p><p className="asked__a">{d.answer === 'hard to find' && d.page ? `The answer is only on the ${pageLabel(d.page).toLowerCase()}. ` : ''}Add: <Gaps text={d.say} /></p></li>)}</ul></section>}
        {rest.length > 0 && <section><h2>{a ? 'Also measured' : 'Smaller things'}</h2><ul className="rows creport__rest" role="list">{rest.map((f) => <li key={f.id}><b>{f.title}</b><small>{f.summary}</small></li>)}</ul></section>}
        {x.passed.length > 0 && <section><h2>Already good</h2><ul className="creport__good" role="list">{x.passed.map((p) => <li key={p.id}>{p.title}</li>)}</ul></section>}
        <footer className="creport__foot">
          <p>Measured with one visit to each page on a simulated phone. {a && `The audit was written by Claude, an AI, from ${x.read?.length ?? x.pages.length} public pages. Every quote in it was looked up by a program. `}The order is a judgement about what helps shoppers most. It is not a forecast of sales.</p>
          <p className="creport__who">{[agency.name, agency.email].filter(Boolean).join(', ')}</p>
          <p className="micro">Measured with {BRAND.name}</p>
        </footer>
      </div>
    </main>
  );
}
/** The part of the screenshot around the marked region, with the finding's number on it. */
function Crop({ e, n, level }: { e: Region; n: number; level: 'high' | 'mid' | 'plain' }) {
  const w = e.shotW, h = Math.min(e.shotH, Math.max(w * 0.9, Math.min(w * 1.7, e.box.h + w * 0.5)));
  const top = Math.max(0, Math.min(e.shotH - h, e.box.y + e.box.h / 2 - h / 2));
  const p = (v: number, t: number) => `${(v / t) * 100}%`;
  return <figure className={`crop ${w > 800 ? 'crop--wide' : ''}`}><div className="crop__view" style={{ aspectRatio: `${w} / ${h}` }}><img src={`/shots/${e.shot}`} alt="" style={{ top: p(-top, h) }} /><span className="crop__mark" style={{ left: p(e.box.x, w), top: p(e.box.y - top, h), width: p(e.box.w, w), height: p(Math.min(e.box.h, h), h) }}><Num n={n} level={level} /></span></div><figcaption>{e.label}</figcaption></figure>;
}
