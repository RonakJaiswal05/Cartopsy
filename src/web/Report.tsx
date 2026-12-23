import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'wouter';
import type { Inspection } from '../inspect/crawl.ts';
import type { Evidence, Finding } from '../inspect/types.ts';
import { checksScore } from '../inspect/score.ts';
import { LENSES } from '../audit/types.ts';
import type { AuditView } from '../server/audits.ts';
import { post, useApi } from './api.ts';
import Ask from './Ask.tsx';
import { Doubts, Fix, Issues, LevelPill, levelWord, Rewrites, Shot, Specimen, TestIdeas, useFixes, type Level, type Region } from './AuditParts.tsx';
import type { DemoRow, StoreRow } from './Home.tsx';
import { useInspect } from './Home.tsx';
import OpenShop from './OpenShop.tsx';
import ShareDialog from './Share.tsx';
import { loadWallet } from './wallet.ts';
import { CopyButton, fmtBytes, fmtMs, fmtTime, NumberBox, num, pageName, pct, Pill, Problem, Prose, scoreLevel, Scroll, Shell, useAccess, useTitle, Waiting } from './ui.tsx';
import './report.css';

/** Someone without a credit gets most findings with their title and weight only. The rest never leaves the server. */
export type Seen = Inspection & { locked?: number };
const isLocked = (f: Finding & { locked?: boolean }) => !!f.locked;
export type View = Omit<AuditView, 'status'> & { status: AuditView['status'] | 'locked'; /** This browser's code paid for it. */ mine?: boolean; /** Null means no limit. */ questionsLeft?: number | null; reports?: boolean };
export interface Job { id: string; host: string; url: string; status: 'queued' | 'running' | 'done' | 'failed'; error: string | null; started: number; finished: number | null; steps: { step: string; detail?: string; at: number }[]; result?: Seen; audit?: View }

const Crumb = ({ children }: { children: ReactNode }) => <ol className="crumb" role="list"><li><Link href="/">Audits</Link></li><li>{children}</li></ol>;

export default function Report({ id }: { id: string }) {
  const job = useApi<Job>(`/api/inspections/${id}`);
  const live = job.data?.status === 'queued' || job.data?.status === 'running', reading = job.data?.audit?.status === 'waiting' || job.data?.audit?.status === 'running';
  useEffect(() => { if (!live && !reading) return; const t = setInterval(() => void job.reload(), live ? 700 : 2500); return () => clearInterval(t); }, [live, reading, job.reload]);
  useTitle(job.data?.result?.profile.name ?? job.data?.host ?? 'Audit');
  if (job.error) return <Shell><Problem retry={job.reload}>{job.error}</Problem></Shell>;
  if (!job.data) return <Shell><Waiting /></Shell>;
  if (job.data.status === 'failed') return (
    <Shell bare><div className="frame rp-end">
      <header className="report-head report-head--plain"><div>
        <Crumb>{job.data.host}</Crumb>
        <span className="sticker sticker--hot rp-flag"><b>Nothing was read</b></span>
        <h1>{job.data.host} could not be read</h1>
      </div></header>
      <Problem>{job.data.error}</Problem>
      <p className="row"><Link href="/" className="btn">Try another address</Link></p>
    </div></Shell>
  );
  if (!job.data.result) return <Shell bare cta={false}><Progress job={job.data} /></Shell>;
  return <Whole job={job.data} x={job.data.result} reload={job.reload} />;
}

/** The page before there is a report: a scanner goes down an empty screen and a receipt prints one line for each step. */
function Progress({ job }: { job: Job }) {
  // How many pages there are is not known at the start. The bar slows down as it goes and never claims to be done.
  const n = job.steps.length, share = Math.min(0.97, (n + 0.4) / (n + 7)), first = Math.max(0, n - 9);
  const slow = Date.now() - job.started > 60_000;
  return (
    <div className="frame">
      <header className="report-head report-head--plain">
        <div>
          <Crumb>{job.host}</Crumb>
          <h1>Reading {job.host}</h1>
          <p className="verdict">{job.status === 'queued' ? 'Waiting for its turn.' : 'This takes one to three minutes. Pages are opened one at a time, so the shop does not notice.'}</p>
        </div>
        <div className="report-head__score" aria-hidden="true"><div className="score score--none"><b>…</b><small>out of 100</small></div></div>
      </header>
      <div className="report rp-reading">
        <figure className="shot shot--phone shot--reading" aria-hidden="true">
          <div className="shot__view"><div className="shot__page"><span className="skel skel--shot" /></div></div>
          <figcaption className="shot__foot"><span>{job.host}</span><span>{job.status === 'queued' ? 'In the queue' : 'Reading'}</span></figcaption>
        </figure>
        <div>
          <div className="receipt rp-slip">
            <h2 className="receipt__title">So far</h2>
            <dl className="lines rp-printing" aria-live="polite">{job.steps.slice(-9).map((s, i) => <div key={first + i}><dt>{s.step}</dt><dd>{s.detail ?? 'done'}</dd></div>)}</dl>
            {n === 0 && <><p className="receipt__center">Nothing yet.</p><div aria-hidden="true"><span className="skel skel--line" /><span className="skel skel--line" /><span className="skel skel--line" /></div></>}
            <hr />
            <div className="progress" style={{ '--p': share } as CSSProperties} aria-hidden="true" />
            <p className="waiting">{job.status === 'queued' ? 'In the queue' : 'Reading the shop'}</p>
          </div>
          {slow && <p className="note rp-slow">This one is taking longer than most. It keeps going if you close this page.</p>}
        </div>
      </div>
    </div>
  );
}

type Tab = 'fix' | 'words' | 'doubts' | 'tests' | 'measured' | 'ask';
type TabDef = { id: Tab; label: string; n?: number; locked?: boolean };
function Whole({ job, x, reload }: { job: Job; x: Seen; reload: () => Promise<void> }) {
  const view = job.audit, a = view?.result ?? null;
  const { inside, sells, can } = useAccess(), practice = x.host.endsWith('.test');
  const [share, setShare] = useState(false), [error, setError] = useState('');
  const stores = useApi<{ stores: StoreRow[] }>('/api/stores');
  const history = stores.data?.stores.find((s) => s.host === x.host);
  const at = history?.runs.findIndex((r) => r.id === job.id) ?? -1;
  const before = at >= 0 ? history?.runs[at + 1] : undefined, newer = at > 0 ? history?.runs[0] : undefined;
  const again = () => post(`/api/inspections/${job.id}/audit`).then(() => { setError(''); return reload(); }, (e) => setError((e as Error).message));
  const pages = x.read?.length ?? x.pages.length;
  const working = view?.status === 'waiting' || view?.status === 'running';
  // The credits in the header change when an audit ends: a failed one gives its credit back.
  useEffect(() => { if (view?.mine && !working) void loadWallet(); }, [view?.mine, working]);
  // A server that takes a failed audit off the code answers "locked" again. Whoever was watching still has to hear what happened.
  const watching = useRef(false), [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (working && view?.mine) { watching.current = true; setGaveUp(false); } else if (view?.status === 'locked' && watching.current) { watching.current = false; setGaveUp(true); void loadWallet(); }
  }, [working, view?.mine, view?.status]);
  const failed = view?.status === 'failed' || gaveUp;
  const offer = sells && !a && !!view && !working && (view.status === 'locked' || view.status === 'failed' || !!x.locked || (view.status === 'off' && !practice));

  // Parts that take a credit stay in the row with a padlock, so a visitor sees what there is.
  const closed = (id: Tab, label: string): TabDef[] => (offer ? [{ id, label, locked: true }] : []);
  const tabs: TabDef[] = a
    ? [{ id: 'fix', label: 'What to fix', n: a.issues.length }, { id: 'words', label: 'New words', n: a.rewrites.length }, { id: 'doubts', label: 'Doubts', n: a.doubts.length }, { id: 'tests', label: 'Tests', n: a.tests.length }, { id: 'measured', label: 'Measured', n: x.findings.length }, { id: 'ask', label: 'Ask' }]
    : [{ id: 'fix', label: 'What to fix', n: x.findings.length }, ...closed('words', 'New words'), ...closed('doubts', 'Doubts'), ...closed('tests', 'Tests'), { id: 'measured', label: 'Measured' }, ...closed('ask', 'Ask')];
  const wanted = () => location.hash.slice(1) as Tab;
  const [chosen, setChosen] = useState<Tab>(wanted);
  useEffect(() => { const f = () => setChosen(wanted()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const tab: Tab = tabs.some((t) => t.id === chosen) ? chosen : 'fix';
  useEffect(() => { const el = document.getElementById(`tab-${tab}`), bar = el?.parentElement; if (el && bar) bar.scrollLeft = el.offsetLeft - bar.offsetLeft - 24; }, [tab]);
  const pick = (t: Tab) => { rememberTab(t); setChosen(t); };
  const keys = (e: KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.id === tab), to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault(); const next = tabs[(to + tabs.length) % tabs.length].id; pick(next); document.getElementById(`tab-${next}`)?.focus();
  };

  const score = a ? a.score : working ? null : checksScore(x.findings);
  const count = (l: Level) => x.findings.filter((f) => severity(f.score) === l).length;
  const compare = !sells || practice || can('compare');
  const gate = offer ? <OpenShop id={job.id} name={x.profile.name} host={x.host} locked={x.locked ?? 0} failed={failed} reload={reload} /> : null;
  const findings = <Findings x={x} studio={can('studio')} reading={working} gate={gate} />;
  return (
    <Shell bare>
      <div className="frame">
        <header className="report-head">
          <div>
            <Crumb><a href={x.url} rel="noreferrer noopener" target="_blank">{x.host}</a></Crumb>
            <h1 style={{ '--long': Math.max(6, ...x.profile.name.split(/\s+/).map((w) => w.length)) } as CSSProperties}>{x.profile.name}</h1>
            <p className="verdict">{a ? a.verdict : summary(x)}</p>
            {!a && !working && view?.status !== 'off' && <p className="note rp-from">This score comes from the built-in checks. Claude has not looked at the words, the offer or the pictures.</p>}
            <ul className="report-head__meta" role="list">
              <li>Audit {job.id.slice(0, 8)}</li><li>{pages} pages read</li><li>{fmtTime(job.started)}</li>
              {x.theme && <li>Theme: {x.theme.name}{x.theme.version ? ` ${x.theme.version}` : ''}</li>}
              {view?.cost != null && <li>This audit cost ${view.cost.toFixed(2)}</li>}
              {a && view?.mine && <li><Pill level="paid">Opened with 1 credit</Pill></li>}
            </ul>
            {!x.isShopify && <p className="note">This does not look like a Shopify store, so some checks may not fit.</p>}
            <div className="row rp-do">
              {(inside || view?.reports) && <button className="btn btn--small" onClick={() => setShare(true)}>Make a client report</button>}
              {newer && <Link className="btn btn--quiet btn--small" href={`/i/${newer.id}`}>Go to the latest</Link>}
              {before && compare && <Link className="btn btn--quiet btn--small" href={`/compare/${before.id}/${job.id}`}>Compare with {fmtTime(before.started)}</Link>}
              <Link className="btn btn--quiet btn--small" href={`/versus?mine=${encodeURIComponent(x.host)}`}>Compare with another shop</Link>
            </div>
          </div>
          <div className="report-head__score">
            {score == null
              ? <div className="score score--none" role="img" aria-label="No score yet"><b>…</b><small>out of 100</small></div>
              : <div key={score} className={`score score--${scoreLevel(score)}`} role="img" aria-label={`Score: ${score} out of 100`} data-fx="slap"><b data-count={score}>{score}</b><small>out of 100</small></div>}
            {a ? (
              <div className="receipt rp-marks">
                <dl className="lines">{a.lenses.map((l) => <div key={l.lens}><dt>{LENSES[l.lens].name}</dt><dd><span className={`blocks ${l.score < 5 ? 'blocks--low' : ''}`.trim()} style={{ '--v': l.score } as CSSProperties} role="img" aria-label={`${l.score} out of 10`} /></dd></div>)}</dl>
                <details className="rp-why"><summary>Why these marks</summary><dl>{a.lenses.map((l) => <div key={l.lens}><dt>{LENSES[l.lens].name}, {l.score}</dt><dd>{l.reason}</dd></div>)}</dl></details>
              </div>
            ) : (
              <div className="receipt rp-marks">
                <dl className="lines">{(['high', 'mid', 'low'] as const).map((l) => <div key={l}><dt>{levelWord[l]}</dt><dd>{count(l)}</dd></div>)}<div><dt>Checks passed</dt><dd>{x.passed.length}</dd></div></dl>
                <hr />
                <p className="receipt__total"><span>To fix</span><span>{x.findings.length}</span></p>
              </div>
            )}
          </div>
        </header>

        {offer && failed && <div className="callout callout--hot rp-state rp-back"><p role="alert">{failedText({ ...view, mine: view.mine || gaveUp }, !x.locked)}</p>{(view.mine || gaveUp) && <span className="stamp stamp--good" data-fx="stamp" aria-hidden="true">Credit back</span>}</div>}
        {!a && view && !offer && <Pending view={view} host={x.host} pages={pages} inside={inside} error={error} again={again} />}
        {!x.browser && <Problem>Chrome or Chromium was not found on this computer, so speed, contrast and layout were not measured. {x.skipped.length} checks were skipped.</Problem>}

        <div className="tabs" role="tablist" aria-label="Parts of the audit" onKeyDown={keys}>{tabs.map((t) => (
          <button key={t.id} id={`tab-${t.id}`} role="tab" aria-selected={t.id === tab} aria-controls="part" tabIndex={t.id === tab ? 0 : -1} onClick={() => pick(t.id)}>{t.label}{t.n != null && <span className="count">{t.n}</span>}{t.locked && <><span className="lock" aria-hidden="true" /><span className="sr"> (takes a credit)</span></>}</button>))}</div>
        <div id="part" role="tabpanel" aria-labelledby={`tab-${tab}`} className="rp-panel">
          {tab === 'fix' && (a ? <Issues a={a} x={x} inside={can('studio')} /> : findings)}
          {a && tab === 'words' && <Rewrites a={a} />}
          {a && tab === 'doubts' && <Doubts a={a} />}
          {a && tab === 'tests' && <TestIdeas a={a} inside={can('tests')} />}
          {a && tab === 'ask' && <Ask id={job.id} name={x.profile.name} view={view!} reload={reload} />}
          {!a && (tab === 'words' || tab === 'doubts' || tab === 'tests' || tab === 'ask') && <Specimen part={tab}>{gate}</Specimen>}
          {tab === 'measured' && <>{a && findings}<Numbers job={job} x={x} inside={inside} compare={compare} history={history} /></>}
        </div>
      </div>
      {share && <ShareDialog inspection={job.id} before={before?.id} name={x.profile.name} onClose={() => setShare(false)} />}
    </Shell>
  );
}
/** The tab is part of the address, so it can be shared, without filling up the back button. */
const rememberTab = (t: Tab) => window.history.replaceState(null, '', `${location.pathname}#${t}`);

/** A paid audit that failed has its credit back, unless the server says something else about it. */
const failedText = (v: View, open: boolean) => `Claude could not finish this audit. ${v.error ?? ''}${v.mine && !/credit/i.test(v.error ?? '') ? ' Your credit is back.' : ''}${v.mine && open ? ' The fixes below stay open.' : ''}`;

/** Why there is no audit by Claude on this page, for whoever cannot buy one here. */
function Pending({ view, host, pages, inside, error, again }: { view: View; host: string; pages: number; inside: boolean; error: string; again: () => void }) {
  if (view.status === 'waiting' || view.status === 'running') return (
    <div className="callout callout--sun rp-state" role="status">
      <p className="rp-state__h">{view.status === 'waiting' ? 'The measurements are ready. Claude starts in a moment.' : `Claude is reading ${pages} pages and writing the audit.`}</p>
      <p>This takes a minute or two. {view.mine ? 'Every fix from the checks is open below already. You can close this page and come back: the audit is on the plans page under your audits.' : 'Until then, here is what we measured.'}</p>
      <p className="waiting">Writing the audit</p>
    </div>
  );
  if (view.status === 'failed') return (
    <div className="callout callout--hot rp-state" role="alert">
      <p className="rp-state__h">The audit is missing. {view.error}</p><p>The measurements below are complete.</p>
      {error && <p className="field-error">{error}</p>}{inside && view.open && <button className="btn btn--small" onClick={again}>Ask Claude again</button>}
    </div>
  );
  return (
    <div className="callout rp-state">
      <p className="rp-state__h">These are the measurements only. {host.endsWith('.test') ? 'The saved audit describes this shop before your repairs, so it is not shown here.' : 'Claude is not connected on this server, so nobody has judged the words, the offer or the trust.'}</p>
      {inside && !view.open && <p>Set ANTHROPIC_API_KEY to get audits here. Or use the Claude you already have: <code>npm run brief -- {host}</code></p>}
      {inside && view.open && <button className="btn btn--small" onClick={again}>Ask Claude for an audit</button>}{error && <p className="field-error">{error}</p>}
    </div>
  );
}

const severity = (score: number): Level => (score >= 60 ? 'high' : score >= 35 ? 'mid' : 'low');
export const severityWord = levelWord;
const effort = (f: Pick<Finding, 'effort'>) => (f.effort === 'minutes' ? 'takes minutes' : `takes about ${f.effort}`);

/** What the built-in checks found: the screenshots with their marks, and the list. Findings that are held back show their title and weight, and printed bars where the text would be. */
function Findings({ x, studio, reading, gate }: { x: Seen; studio: boolean; reading: boolean; gate: ReactNode }) {
  const regionOf = (f: Finding) => f.evidence.find((e): e is Extract<Evidence, { type: 'region' }> => e.type === 'region');
  const { open, at, setAt, show, pick } = useFixes(x, x.findings, (f) => regionOf(f)?.shot, 'f');
  const regions: Region[] = x.findings.flatMap((f, i) => f.evidence.flatMap((e) => (e.type === 'region' ? [{ n: i + 1, id: f.id, shot: e.shot, box: e.box, label: e.label, level: severity(f.score) }] : [])));
  const shown = x.findings.filter((f) => !isLocked(f)), held = x.findings.filter(isLocked);
  return (
    <div className="report">
      <Shot x={x} at={at} setAt={setAt} regions={regions} active={open} onPick={pick} reading={reading} label="Screenshots with the findings marked" />
      <section aria-labelledby="findings-h">
        <h2 id="findings-h">{x.findings.length} measured findings, most useful first</h2>
        <details className="more"><summary>How the order is decided</summary><p>Each finding gets a score out of 100: impact × how many shoppers meet it × how sure we are × how bad it is here. Impact is our judgement and the reason is written on every finding. The rest is measured. A higher score means "do this sooner". It is not a forecast of sales.</p></details>
        {shown.length > 0 && <ol className="fixes" role="list">
          {shown.map((f, i) => (
            <Fix key={f.id} id={`f-${f.id}`} n={i + 1} level={severity(f.score)} title={f.title} meta={`${pageName[f.page]} · ${effort(f)}`} open={open === f.id} onOpen={(now) => show(now ? f.id : null)}>
              <FindingText f={f} host={studio ? x.host : undefined} />
            </Fix>
          ))}
        </ol>}
        {gate && <div className="locked">{gate}</div>}
        {held.length > 0 && <section className="held" aria-labelledby="held-h">
          <h3 id="held-h">{held.length} more, locked</h3>
          <p>You see what they are and how much they matter. One credit opens the proof and the fix for each.</p>
          <ol className="fixes" role="list" start={shown.length + 1}>
            {held.map((f, i) => (
              <li key={f.id} className="fix fix--held">
                <div className="fix__summary"><span className="n n--plain" aria-hidden="true">{shown.length + i + 1}</span><div><h4 className="fix__title">{f.title}</h4><p className="fix__meta"><LevelPill level={severity(f.score)} /><span>{pageName[f.page]} · {effort(f)}</span></p></div></div>
                <span className="bars" aria-hidden="true" />
              </li>
            ))}
          </ol>
          <p className="held__go">{gate ? <a className="btn btn--quiet btn--small" href="#offer">Open them</a> : <Link className="btn btn--quiet btn--small" href="/plans">See the plans</Link>}</p>
        </section>}
        {x.findings.length === 0 && <p className="empty">Nothing to fix among the things we check. That is rare. Check the skipped list under Measured before you celebrate.</p>}
      </section>
    </div>
  );
}

/** One finding, written out: what was seen, why it costs, the proof, and what to do on the yellow sticker. */
function FindingText({ f, host }: { f: Finding; host?: string }) {
  return (
    <>
      <p className="fix__said">{f.summary}</p>
      <p>{f.why}</p>
      {f.evidence.map((e, i) => <Found key={i} e={e} />)}
      <div className="todo"><h4>What to do</h4><p><Prose html={f.fix} /></p></div>
      {f.code && <div className="code rp-code"><header><span>For the theme</span><CopyButton text={f.code} className="btn btn--small" /></header><pre><code>{f.code}</code></pre></div>}
      <dl className="proof"><div><dt>Order</dt><dd><span className="formula">Score {f.score} = impact {f.impact} of 5 × reach {pct(f.reach, 0)} × confidence {pct(f.confidence, 0)} × extent {pct(0.6 + 0.4 * f.extent, 0)}</span><small>Why impact {f.impact}: {f.impactReason}</small></dd></div></dl>
      {f.section && host && <div className="row"><Link className="btn btn--small" href={`/studio/${f.section}?shop=${encodeURIComponent(host)}`}>Build the fix in the studio</Link></div>}
    </>
  );
}
/** A piece of proof: the code in the page, a table of what was counted, or a measurement against its limits. */
function Found({ e }: { e: Evidence }) {
  if (e.type === 'region') return null;
  if (e.type === 'snippet') return <figure className="seen"><figcaption>{e.label ?? 'In the page'}{e.selector && <code>{e.selector}</code>}</figcaption><div className="code"><pre><code>{e.code}</code></pre></div></figure>;
  if (e.type === 'table') return <figure className="seen"><figcaption>{e.label}</figcaption><Scroll><table className="table"><thead><tr>{e.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead><tbody>{e.rows.slice(0, 12).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></Scroll></figure>;
  const top = Math.max(e.value, e.poor) * 1.15, at = (v: number) => `${Math.min(100, (v / top) * 100)}%`, level = e.value <= e.good ? 'ok' : e.value > e.poor ? 'bad' : 'mid';
  return (
    <figure className="seen meter">
      <figcaption>{e.label}</figcaption>
      <p className="meter__n"><b>{e.value.toLocaleString('en-GB')}</b> {e.unit} <Pill level={({ ok: 'good', mid: 'mid', bad: 'high' } as const)[level]}>{{ ok: 'Good', mid: 'So-so', bad: 'Poor' }[level]}</Pill></p>
      <div className="meter__track" aria-hidden="true"><i className={`is-${level}`} style={{ width: at(e.value) }} /><span style={{ left: at(e.good) }} /><span style={{ left: at(e.poor) }} /></div>
      <p className="meter__key">Good is up to {e.good.toLocaleString('en-GB')} {e.unit}, poor is over {e.poor.toLocaleString('en-GB')} {e.unit}.</p>
    </figure>
  );
}

/** Everything that was measured and not judged: speed on each page, the apps, the checks that passed, and every earlier audit. */
function Numbers({ job, x, inside, compare, history }: { job: Job; x: Seen; inside: boolean; compare: boolean; history?: StoreRow }) {
  const most = Math.max(1, ...x.apps.map((a) => a.bytes));
  return (
    <div className="rp-numbers">
      <section aria-labelledby="num-h">
        <h2 id="num-h">Measured on a mid-priced phone</h2>
        <p className="lead">One load per page on a simulated mid-range phone: a 4× slower processor and a fast 4G connection. Real shoppers vary, and these move a little every time.</p>
        {x.metrics.some((m) => m.lcpMs != null) && <><p className="eyebrow">Until the main picture shows</p><dl className="measures">{x.metrics.map((m) => { const l = m.lcpMs == null ? 'bad' : m.lcpMs <= 2500 ? 'ok' : m.lcpMs > 4000 ? 'bad' : 'mid'; return (
          <div key={m.page} className={`is-${l}`}><dt>{pageName[m.page]}</dt><dd>{m.lcpMs == null ? <span className="measures__none">Not seen</span> : <span>{m.lcpMs >= 1000 ? <>{(m.lcpMs / 1000).toFixed(1)}<small>s</small></> : <>{Math.round(m.lcpMs)}<small>ms</small></>}</span>}<span className="measures__word">{m.lcpMs == null ? 'The main picture did not appear' : { ok: 'Good', mid: 'So-so', bad: 'Poor' }[l]}</span></dd></div>); })}</dl></>}
        <Scroll><table className="table"><caption>Every page, one load each</caption><thead><tr><th>Page</th><th className="num-col">Main picture shown</th><th className="num-col">Layout movement</th><th className="num-col">Page frozen</th><th className="num-col">Downloaded</th><th className="num-col">Scripts</th><th className="num-col">Pictures</th><th className="num-col">Requests</th></tr></thead>
          <tbody>{x.metrics.map((m) => <tr key={m.page}><th>{pageName[m.page]}</th><Grade v={m.lcpMs} good={2500} poor={4000} f={fmtMs} /><Grade v={m.cls} good={0.1} poor={0.25} f={(n) => n.toFixed(2)} /><Grade v={m.longTaskMs} good={300} poor={900} f={fmtMs} /><td className="num-col">{fmtBytes(m.transferBytes)}</td><td className="num-col">{fmtBytes(m.scriptBytes)}</td><td className="num-col">{fmtBytes(m.imageBytes)}</td><td className="num-col">{m.requests}</td></tr>)}</tbody></table></Scroll>
        <p className="note">Main picture shown is Largest Contentful Paint: good is under 2.5 s, poor is over 4 s. Layout movement is Cumulative Layout Shift: good is under 0.1, poor is over 0.25. Page frozen is time in long tasks. Our own marks there are 300 and 900 ms.</p>
        {x.apps.length > 0 && <><h3 className="rp-h3">Apps found in the page</h3><table className="table weights"><thead><tr><th>App</th><th className="num-col">Weight</th><th aria-hidden="true" /></tr></thead><tbody>{x.apps.map((a) => <tr key={a.name}><th>{a.name}</th><td className="num-col">{fmtBytes(a.bytes)}</td><td aria-hidden="true"><i style={{ width: `${Math.max(2, (a.bytes / most) * 100)}%` }} /></td></tr>)}</tbody></table></>}
      </section>

      <div className="cols-2">
        <WhatIf currency={x.profile.currency} inside={inside} />
        <section aria-labelledby="passed-h">
          <h2 id="passed-h">{x.passed.length} checks passed</h2>
          <ul className="haves rp-passed">{x.passed.map((p) => <li key={p.id}>{p.title}</li>)}</ul>
          {x.skipped.length > 0 && <details className="more"><summary>{x.skipped.length} not checked</summary><p>{x.skipped.join('. ')}. A page these need was missing, or no browser was available.</p></details>}
          {x.robotsBlocked.length > 0 && <p className="note">Not visited because robots.txt asks machines not to: {x.robotsBlocked.join(', ')}.</p>}
        </section>
      </div>
      {inside && <DemoPanel host={x.host} />}
      {history && history.runs.length > 1 && <section aria-labelledby="runs-h"><h2 id="runs-h">Every audit of this shop</h2><Scroll><table className="table"><thead><tr><th>When</th><th className="num-col">Findings</th><th className="num-col">Main picture, product page</th>{compare && <th>Compare</th>}</tr></thead><tbody>{history.runs.map((r, i) => <tr key={r.id} aria-current={r.id === job.id ? 'true' : undefined}><td><Link href={`/i/${r.id}`}>{fmtTime(r.started)}</Link>{r.id === job.id && <small>You are here</small>}</td><td className="num-col">{r.findings}</td><td className="num-col">{r.lcpMs ? fmtMs(r.lcpMs) : 'Not measured'}</td>{compare && <td>{history.runs[i + 1] ? <Link href={`/compare/${history.runs[i + 1].id}/${r.id}`}>With the one before</Link> : 'The first one'}</td>}</tr>)}</tbody></table></Scroll></section>}
    </div>
  );
}

function summary(x: Inspection) {
  const high = x.findings.filter((f) => f.score >= 60), quick = high.filter((f) => f.effort === 'minutes');
  if (!x.findings.length) return `Everything we checked passed.`;
  if (!high.length) return `No serious obstacles. ${x.findings.length} smaller things are worth tidying.`;
  return `${high.length === 1 ? 'One thing stands' : `${high.length} things stand`} out. ${quick.length ? `${quick.length === high.length ? (high.length === 1 ? 'It takes' : 'All of them take') : quick.length === 1 ? 'One takes' : `${quick.length} take`} minutes to fix.` : 'None is a quick fix.'} Start with number one: ${high[0].title.charAt(0).toLowerCase()}${high[0].title.slice(1)}.`;
}
const Grade = ({ v, good, poor, f }: { v: number | null; good: number; poor: number; f: (n: number) => string }) => <td className={`num-col ${v == null ? '' : v <= good ? 'is-ok' : v > poor ? 'is-bad' : 'is-mid'}`}>{v == null ? 'Not seen' : <>{f(v)} <small>{v <= good ? 'good' : v > poor ? 'poor' : 'so-so'}</small></>}</td>;

function WhatIf({ currency, inside }: { currency: string; inside: boolean }) {
  const [v, set] = useState({ visits: 10000, rate: 2, order: 50, lift: 5 });
  const money = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n);
  let ok = true;
  try { money(1); } catch { ok = false; }
  const show = ok ? money : (n: number) => `${num(n)} ${currency}`;
  const now = v.visits * (v.rate / 100), then = now * (1 + v.lift / 100);
  return (
    <section className="whatifs" aria-labelledby="sum-h">
      <h2 id="sum-h">What if it worked?</h2>
      <p>Your numbers in, simple arithmetic out. We cannot know what a fix will earn, so replace these examples with your own.</p>
      <div>
        <label>Visits a month <NumberBox value={v.visits} min={0} onChange={(visits) => set({ ...v, visits })} /></label>
        <label>Visits that buy <NumberBox value={v.rate} min={0} max={100} unit="%" onChange={(rate) => set({ ...v, rate })} /></label>
        <label>Average order <NumberBox value={v.order} min={0} unit={currency} onChange={(order) => set({ ...v, order })} /></label>
        <label>If that share rose by <NumberBox value={v.lift} min={0} max={500} unit="%" onChange={(lift) => set({ ...v, lift })} /></label>
      </div>
      <p className="whatifs__out"><strong>{show((then - now) * v.order)} more a month</strong> {num(now)} orders would become {num(then)}.</p>
      <p className="note">An estimate made only from the four numbers above. To find out whether a change really works, {inside ? <Link href="/tests">test it</Link> : 'test it'}.</p>
    </section>
  );
}

function DemoPanel({ host }: { host: string }) {
  const demo = useApi<{ stores: DemoRow[]; repairs: { id: string; label: string; detail: string }[] }>(host.endsWith('.test') ? '/api/demo' : null);
  const { start, busy, error } = useInspect();
  const [failed, setFailed] = useState('');
  const [wanted, setWanted] = useState<string[] | null>(null);
  const d = demo.data?.stores.find((s) => s.host === host);
  if (!d || !demo.data) return null;
  const chosen = wanted ?? d.repairs;
  const toggle = async (id: string, on: boolean) => {
    if (wanted) return;
    const next = on ? [...chosen, id] : chosen.filter((r) => r !== id);
    setWanted(next); // The switch moves at once and goes back if the server says no.
    try { await post(`/api/demo/${d.key}/repair`, { repairs: next }); setFailed(''); await demo.reload(); } catch (e) { setFailed((e as Error).message); }
    setWanted(null);
  };
  return (
    <section className="repair ink-band" aria-labelledby="bench-h">
      <h2 id="bench-h">Repair this practice shop</h2>
      <p className="lead">Sections from the studio can be installed here. These switches do the theme work a section cannot. Then inspect again and compare.</p>
      <ul className="repair__list" role="list">{demo.data.repairs.map((r) => <li key={r.id}><label><input type="checkbox" className="switch" checked={chosen.includes(r.id)} onChange={(e) => void toggle(r.id, e.target.checked)} /><span><b>{r.label}</b>{r.detail}</span></label></li>)}</ul>
      <p>{d.installed.length ? `Installed sections: ${d.installed.map((i) => i.section).join(', ')}.` : 'No sections installed yet.'}</p>
      <div className="row"><button className="btn" disabled={busy} onClick={() => void start(`http://${host}`)}>Inspect again</button><button className="btn btn--quiet" onClick={() => post(`/api/demo/${d.key}/reset`).then(demo.reload, (e) => setFailed(e.message))}>Put all the faults back</button>{d.visit && <a className="btn btn--quiet" href={`${d.visit}`} target="_blank" rel="noreferrer">Visit the shop</a>}</div>
      {(error || failed) && <p className="field-error" role="alert">{error || failed}</p>}
    </section>
  );
}

/*
 * For the client report (ClientReport.tsx) only, until that page is redesigned: the old markup of a finding, styled by legacy.css.
 * The report itself uses FindingText and Found above.
 */
export function FindingBody({ f, host, forClient }: { f: Finding; host?: string; forClient?: boolean }) {
  return (
    <div className="f__body">
      <p className="f__summary">{f.summary}</p>
      <p>{f.why}</p>
      {f.evidence.map((e, i) => <EvidenceView key={i} e={e} forClient={forClient} />)}
      <h4>What to do</h4>
      <p><Prose html={f.fix} /></p>
      {f.code && !forClient && <div className="code oldcode"><pre>{f.code}</pre><CopyButton text={f.code} /></div>}
      {f.section && host && <p><Link className="btn" href={`/studio/${f.section}?shop=${encodeURIComponent(host)}`}>Build the fix in the studio</Link></p>}
      {!forClient && <p className="sum">Score {f.score} = impact {f.impact} of 5 × reach {pct(f.reach, 0)} × confidence {pct(f.confidence, 0)} × extent {pct(0.6 + 0.4 * f.extent, 0)}. <span>Why impact {f.impact}: {f.impactReason}</span></p>}
    </div>
  );
}
export function EvidenceView({ e, forClient }: { e: Evidence; forClient?: boolean }) {
  if (e.type === 'region') return null;
  if (e.type === 'snippet') return forClient ? null : <figure className="ev"><figcaption>{e.label ?? 'In the page'}{e.selector && <code>{e.selector}</code>}</figcaption><pre>{e.code}</pre></figure>;
  if (e.type === 'table') return <figure className="ev"><figcaption>{e.label}</figcaption><Scroll><table className="table"><thead><tr>{e.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead><tbody>{e.rows.slice(0, forClient ? 4 : 12).map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></Scroll></figure>;
  const top = Math.max(e.value, e.poor) * 1.15, at = (v: number) => `${Math.min(100, (v / top) * 100)}%`;
  return (
    <figure className="gauge">
      <figcaption>{e.label}</figcaption>
      <div className="gauge__track" role="img" aria-label={`${e.value} ${e.unit}. Good is up to ${e.good}, poor is over ${e.poor}.`}>
        <i style={{ width: at(e.value) }} className={e.value <= e.good ? 'good' : e.value > e.poor ? 'poor' : 'mid'}><b>{e.value.toLocaleString('en-GB')} {e.unit}</b></i>
        <span style={{ left: at(e.good) }}>good {e.good.toLocaleString('en-GB')}</span><span style={{ left: at(e.poor) }}>poor {e.poor.toLocaleString('en-GB')}</span>
      </div>
    </figure>
  );
}
