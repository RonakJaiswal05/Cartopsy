import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'wouter';
import type { Inspection } from '../inspect/crawl.ts';
import type { Box, Evidence, Finding, PageKind } from '../inspect/types.ts';
import { checksScore } from '../inspect/score.ts';
import type { AuditView } from '../server/audits.ts';
import { post, useApi } from './api.ts';
import Ask from './Ask.tsx';
import { Doubts, Issues, Lenses, Rewrites, TestIdeas } from './AuditParts.tsx';
import type { DemoRow, StoreRow } from './Home.tsx';
import { useInspect } from './Home.tsx';
import OpenShop, { Padlock } from './OpenShop.tsx';
import ShareDialog from './Share.tsx';
import { loadWallet } from './wallet.ts';
import { DownTicks, Ticks } from './legacy.tsx';
import { CopyButton, fmtBytes, fmtMs, fmtTime, NumberBox, num, pageName, pct, Problem, Prose, Shell, useAccess, useTitle, Waiting, Scroll } from './ui.tsx';

/** Someone without a credit gets most findings with their title and weight only. The rest never leaves the server. */
export type Seen = Inspection & { locked?: number };
const isLocked = (f: Finding & { locked?: boolean }) => !!f.locked;
export type View = Omit<AuditView, 'status'> & { status: AuditView['status'] | 'locked'; /** This browser's code paid for it. */ mine?: boolean; /** Null means no limit. */ questionsLeft?: number | null; reports?: boolean };
export interface Job { id: string; host: string; url: string; status: 'queued' | 'running' | 'done' | 'failed'; error: string | null; started: number; finished: number | null; steps: { step: string; detail?: string; at: number }[]; result?: Seen; audit?: View }

export default function Report({ id }: { id: string }) {
  const job = useApi<Job>(`/api/inspections/${id}`);
  const live = job.data?.status === 'queued' || job.data?.status === 'running', reading = job.data?.audit?.status === 'waiting' || job.data?.audit?.status === 'running';
  useEffect(() => { if (!live && !reading) return; const t = setInterval(() => void job.reload(), live ? 700 : 2500); return () => clearInterval(t); }, [live, reading, job.reload]);
  useTitle(job.data?.result?.profile.name ?? job.data?.host ?? 'Audit');
  if (job.error) return <Shell><Problem retry={job.reload}>{job.error}</Problem></Shell>;
  if (!job.data) return <Shell><Waiting /></Shell>;
  if (job.data.status === 'failed') return <Shell band={<h1>{job.data.host} could not be read</h1>}><Problem>{job.data.error}</Problem><p><Link href="/" className="btn">Try another address</Link></p></Shell>;
  if (!job.data.result) return <Shell band={<Progress job={job.data} />} />;
  return <Whole job={job.data} x={job.data.result} reload={job.reload} />;
}

function Progress({ job }: { job: Job }) {
  // How many pages there are is not known at the start. The tape slows down as it goes and never claims to be done.
  const n = job.steps.length, share = Math.min(0.97, (n + 0.4) / (n + 7));
  return (
    <section className="measuring">
      <h1>Reading {job.host}</h1>
      <p className="lead">{job.status === 'queued' ? 'Waiting for its turn.' : 'This takes one to three minutes. Pages are opened one at a time, so the shop does not notice.'}</p>
      <div className="measuring__track"><div className="measuring__tape" style={{ width: `${share * 100}%` }}><Ticks length={2400} height={46} /></div></div>
      <ol className="oldsteps" aria-live="polite">{job.steps.slice(-9).map((s, i) => <li key={Math.max(0, n - 9) + i}>{s.step}{s.detail && <small>{s.detail}</small>}</li>)}</ol>
    </section>
  );
}

type Tab = 'fix' | 'words' | 'doubts' | 'tests' | 'measured' | 'ask';
function Whole({ job, x, reload }: { job: Job; x: Seen; reload: () => Promise<void> }) {
  const view = job.audit, a = view?.result ?? null;
  const { inside, sells, can } = useAccess(), practice = x.host.endsWith('.test');
  const [share, setShare] = useState(false), [error, setError] = useState('');
  const stores = useApi<{ stores: StoreRow[] }>('/api/stores');
  const history = stores.data?.stores.find((s) => s.host === x.host);
  const at = history?.runs.findIndex((r) => r.id === job.id) ?? -1;
  const before = at >= 0 ? history?.runs[at + 1] : undefined, newer = at > 0 ? history?.runs[0] : undefined;
  const tabs: [Tab, string, number?][] = a ? [['fix', 'What to fix', a.issues.length], ['words', 'New words', a.rewrites.length], ['doubts', 'Doubts', a.doubts.length], ['tests', 'Tests', a.tests.length], ['measured', 'Measured', x.findings.length], ['ask', 'Ask Claude']] : [];
  const wanted = () => location.hash.slice(1) as Tab;
  const [chosen, setChosen] = useState<Tab>(wanted);
  useEffect(() => { const f = () => setChosen(wanted()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const tab: Tab = !a ? 'measured' : tabs.some((t) => t[0] === chosen) ? chosen : 'fix';
  useEffect(() => { const el = document.getElementById(`tab-${tab}`), bar = el?.parentElement; if (el && bar) bar.scrollLeft = el.offsetLeft - bar.offsetLeft - 24; }, [tab]);
  const pick = (t: Tab) => { rememberTab(t); setChosen(t); };
  const keys = (e: KeyboardEvent) => {
    const i = tabs.findIndex((t) => t[0] === tab), to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault(); const next = tabs[(to + tabs.length) % tabs.length][0]; pick(next); document.getElementById(`tab-${next}`)?.focus();
  };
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
  return (
    <Shell wide band={<>
      <header className="report-head">
        <div>
          <h1>{x.profile.name}</h1>
          <p><a href={x.url} rel="noreferrer noopener" target="_blank">{x.host}</a>, {pages} pages read {fmtTime(job.started)}{x.theme ? `. Theme: ${x.theme.name}${x.theme.version ? ` ${x.theme.version}` : ''}` : ''}{x.isShopify ? '' : '. This does not look like a Shopify store, so some checks may not fit'}.{view?.cost != null && ` This audit cost $${view.cost.toFixed(2)}.`}</p>
        </div>
        <div className="row">
          {newer && <Link className="btn quiet" href={`/i/${newer.id}`}>Go to the latest</Link>}
          {before && (!sells || practice || can('compare')) && <Link className="btn quiet" href={`/compare/${before.id}/${job.id}`}>Compare with {fmtTime(before.started)}</Link>}
          <Link className="btn quiet" href={`/versus?mine=${encodeURIComponent(x.host)}`}>Compare with another shop</Link>
          {(inside || view?.reports) && <button className="btn" onClick={() => setShare(true)}>Make a client report</button>}
        </div>
      </header>
      {a && <div className="judged">
        <div className="judged__score"><p><b>{a.score}</b> out of 100</p><p className="verdict">{a.verdict}</p></div>
        <Lenses a={a} />
      </div>}
      {offer && <div className="judged">
        <div className="judged__score">
          <p><b>{checksScore(x.findings)}</b> out of 100</p>
          <p className="verdict">This score comes from the built-in checks. Claude has not looked at the words, the offer or the pictures.</p>
          {failed && <p className="gaveup" role="alert">{failedText({ ...view, mine: view.mine || gaveUp }, !x.locked)}</p>}
        </div>
        <OpenShop id={job.id} name={x.profile.name} host={x.host} locked={x.locked ?? 0} failed={failed} reload={reload} />
      </div>}
      {!a && view && !offer && <Pending view={view} host={x.host} pages={pages} inside={inside} error={error} again={again} />}
    </>}>
      {!x.browser && <div className="problem">Chrome or Chromium was not found on this computer, so speed, contrast and layout were not measured. {x.skipped.length} checks were skipped.</div>}
      {a && <div className="parts" role="tablist" aria-label="Parts of the audit" onKeyDown={keys}>{tabs.map(([t, label, n]) => <button key={t} id={`tab-${t}`} role="tab" aria-selected={t === tab} aria-controls="part" tabIndex={t === tab ? 0 : -1} onClick={() => pick(t)}>{label}{n != null && <span>{n}</span>}</button>)}</div>}
      <div {...(a ? { id: 'part', role: 'tabpanel', 'aria-labelledby': `tab-${tab}` } : {})} className="part">
        {a && tab === 'fix' && <Issues a={a} x={x} inside={can('studio')} />}
        {a && tab === 'words' && <Rewrites a={a} />}
        {a && tab === 'doubts' && <Doubts a={a} />}
        {a && tab === 'tests' && <TestIdeas a={a} inside={can('tests')} />}
        {tab === 'measured' && <Findings job={job} x={x} inside={inside} studio={can('studio')} compare={!sells || practice || can('compare')} offer={offer} history={history} />}
        {a && tab === 'ask' && <Ask id={job.id} name={x.profile.name} view={view!} reload={reload} />}
      </div>
      {share && <ShareDialog inspection={job.id} before={before?.id} name={x.profile.name} onClose={() => setShare(false)} />}
    </Shell>
  );
}
/** The tab is part of the address, so it can be shared, without filling up the back button. */
const rememberTab = (t: Tab) => window.history.replaceState(null, '', `${location.pathname}#${t}`);

/** A paid audit that failed has its credit back, unless the server says something else about it. */
const failedText = (v: View, open: boolean) => `Claude could not finish this audit. ${v.error ?? ''}${v.mine && !/credit/i.test(v.error ?? '') ? ' Your credit is back.' : ''}${v.mine && open ? ' The fixes below stay open.' : ''}`;

function Pending({ view, host, pages, inside, error, again }: { view: View; host: string; pages: number; inside: boolean; error: string; again: () => void }) {
  if (view.status === 'waiting' || view.status === 'running') return <div className="pending" role="status"><p className="verdict">{view.status === 'waiting' ? 'The measurements are ready. Claude starts in a moment.' : `Claude is reading ${pages} pages and writing the audit.`}</p><p>This takes a minute or two. {view.mine ? 'Every fix from the checks is open below already. You can close this page and come back: the audit is on the plans page under your audits.' : 'Until then, here is what we measured.'}</p><div className="pending__tape" aria-hidden="true"><Ticks length={2400} height={28} /></div></div>;
  if (view.status === 'failed') return <div className="pending" role="alert"><p className="verdict">The audit is missing. {view.error}</p><p>The measurements below are complete.</p>{error && <p className="field-error">{error}</p>}{inside && view.open && <button className="btn" onClick={again}>Ask Claude again</button>}</div>;
  return <div className="pending"><p className="verdict">These are the measurements only. {host.endsWith('.test') ? 'The saved audit describes this shop before your repairs, so it is not shown here.' : 'Claude is not connected on this server, so nobody has judged the words, the offer or the trust.'}</p>
    {inside && !view.open && <p>Set ANTHROPIC_API_KEY to get audits here. Or use the Claude you already have: <code>npm run brief -- {host}</code></p>}
    {inside && view.open && <button className="btn" onClick={again}>Ask Claude for an audit</button>}{error && <p className="field-error">{error}</p>}</div>;
}

type Region = { n: number; box: Box; label: string; id: string };
const severity = (score: number) => (score >= 60 ? 'high' : score >= 35 ? 'mid' : 'low');
export const severityWord = { high: 'Fix first', mid: 'Worth fixing', low: 'Tidy up' } as const;

function Findings({ job, x, inside, studio, compare, offer, history }: { job: Job; x: Seen; inside: boolean; studio: boolean; compare: boolean; offer: boolean; history?: StoreRow }) {
  const kinds = x.pages.filter((p) => p.phone || p.desktop).map((p) => p.kind);
  const first = x.findings.find((f) => f.evidence.some((e) => e.type === 'region')) ?? x.findings[0];
  const [open, setOpen] = useState<string | null>(first?.id ?? null);
  const [page, setPage] = useState<PageKind>(first?.page ?? kinds[0] ?? 'home');
  const regionShot = (f?: Finding) => f?.evidence.find((e): e is Extract<Evidence, { type: 'region' }> => e.type === 'region')?.shot;
  const [device, setDevice] = useState<'phone' | 'desktop'>(regionShot(first)?.includes('desktop') ? 'desktop' : 'phone');

  const shot = x.pages.find((p) => p.kind === page)?.[device];
  const regions = useMemo<Region[]>(() => x.findings.flatMap((f, i) => f.evidence.flatMap((e) => (e.type === 'region' && e.shot === shot?.file ? [{ n: i + 1, box: e.box, label: e.label, id: f.id }] : [])).slice(0, 1)), [x, shot]);
  const show = (f: Finding, scroll = false) => {
    setOpen(open === f.id && !scroll ? null : f.id);
    const s = regionShot(f);
    if (s) { setPage(f.page); setDevice(s.includes('desktop') ? 'desktop' : 'phone'); }
    if (scroll) requestAnimationFrame(() => document.getElementById(`f-${f.id}`)?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  };

  const shown = x.findings.filter((f) => !isLocked(f)), held = x.findings.filter(isLocked);
  const count = (l: 'high' | 'mid' | 'low') => x.findings.filter((f) => severity(f.score) === l).length;
  return (
    <>
      <div className="tally tally--paper">
        <p className="verdict">{summary(x)}</p>
        {x.findings.length > 0 && <div><div className="levels__bar" aria-hidden="true">{(['high', 'mid', 'low'] as const).map((l) => count(l) > 0 && <i key={l} className={`l-${l}`} style={{ flex: count(l) }} />)}</div><dl className="levels">
          {(['high', 'mid', 'low'] as const).map((l) => <div key={l}><dt><i className={`l-${l}`} />{severityWord[l]}</dt><dd>{count(l)}</dd></div>)}
        </dl></div>}
      </div>
      {!x.browser && <div className="problem">Chrome or Chromium was not found on this computer, so speed, contrast and layout were not measured. {x.skipped.length} checks were skipped.</div>}
      <div className="inspect">
        <section className="sheet ink-band" aria-label="Screenshots with the findings marked">
          <div className="sheet__tools">
            <div className="seg" role="group" aria-label="Page">{kinds.map((k) => <button key={k} aria-pressed={k === page} onClick={() => setPage(k)}>{{ home: 'Home', collection: 'Collection', product: 'Product', cart: 'Cart' }[k]}</button>)}</div>
            <div className="seg" role="group" aria-label="Device"><button aria-pressed={device === 'phone'} onClick={() => setDevice('phone')}>Phone</button><button aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}>Desktop</button></div>
          </div>
          {shot ? <Drawing file={shot.file} w={shot.w} h={shot.h} device={device} regions={regions} active={open} onPick={(id) => { const f = x.findings.find((y) => y.id === id); if (f) show(f, true); }} alt={`${pageName[page]} on a ${device}`} /> : <p className="empty">No screenshot of this page.</p>}
        </section>

        <section className="findings" aria-labelledby="findings-h">
          <h2 id="findings-h">{x.findings.length} measured findings, most useful first</h2>
          <details className="how"><summary>How the order is decided</summary><p>Each finding gets a score out of 100: impact × how many shoppers meet it × how sure we are × how bad it is here. Impact is our judgement and the reason is written on every finding. The rest is measured. A higher score means "do this sooner". It is not a forecast of sales.</p></details>
          <ol className="flist">
            {shown.map((f, i) => (
              <li key={f.id} id={`f-${f.id}`} className={`f f--${severity(f.score)}`}>
                <h3><button aria-expanded={open === f.id} onClick={() => show(f)}>
                  <span className="balloon" aria-hidden="true">{i + 1}</span>
                  <span className="f__title">{f.title}<small>{pageName[f.page]}. {f.effort === 'minutes' ? 'Takes minutes' : `Takes about ${f.effort}`}</small></span>
                  <span className="f__level"><span className={`pill pill--${severity(f.score)}`}>{severityWord[severity(f.score)]}</span><span className="f__score" aria-hidden="true"><i style={{ width: `${f.score}%` }} /></span></span>
                </button></h3>
                {open === f.id && <FindingBody f={f} host={studio ? x.host : undefined} />}
              </li>
            ))}
          </ol>
          {held.length > 0 && <section className="held" aria-labelledby="held-h">
            <header><Padlock /><div><h3 id="held-h">{held.length} more, locked</h3><p>You see what they are and how much they matter. One credit opens the proof and the fix for each.</p></div>{offer ? <a className="btn quiet" href="#offer">Open them</a> : <Link className="btn quiet" href="/plans">See the plans</Link>}</header>
            <ol start={shown.length + 1}>{held.map((f, i) => <li key={f.id}><span className="held__n">{shown.length + i + 1}</span><span><b>{f.title}</b><small>{pageName[f.page]}. {f.effort === 'minutes' ? 'Takes minutes' : `Takes about ${f.effort}`}</small></span><span className={`pill pill--${severity(f.score)}`}>{severityWord[severity(f.score)]}</span></li>)}</ol>
          </section>}
          {x.findings.length === 0 && <p className="empty">Nothing to fix among the things we check. That is rare. Check the skipped list below before you celebrate.</p>}
        </section>
      </div>

      <section className="numbers" aria-labelledby="num-h">
        <h2 id="num-h">Lab measurements</h2>
        <p className="under">One load per page on a simulated mid-range phone: a 4× slower processor and a fast 4G connection. Real shoppers vary, and these move a little every time.</p>
        {x.metrics.some((m) => m.lcpMs != null) && <ul className="speeds" role="list">{x.metrics.map((m) => <li key={m.page}>{pageName[m.page]}<b>{m.lcpMs == null ? 'Not seen' : fmtMs(m.lcpMs)}</b><div className="zone" aria-hidden="true"><i /><i /><i />{m.lcpMs != null && <em style={{ left: `${Math.min(99, (m.lcpMs / 6000) * 100)}%` }} />}</div><small>{m.lcpMs == null ? 'The main picture did not appear' : `until the main picture. ${m.lcpMs <= 2500 ? 'Good' : m.lcpMs > 4000 ? 'Poor' : 'So-so'}`}</small></li>)}</ul>}
        <Scroll><table className="table"><thead><tr><th>Page</th><th className="num-col">Main picture shown</th><th className="num-col">Layout movement</th><th className="num-col">Page frozen</th><th className="num-col">Downloaded</th><th className="num-col">Scripts</th><th className="num-col">Pictures</th><th className="num-col">Requests</th></tr></thead>
          <tbody>{x.metrics.map((m) => <tr key={m.page}><td>{pageName[m.page]}</td><Grade v={m.lcpMs} good={2500} poor={4000} f={fmtMs} /><Grade v={m.cls} good={0.1} poor={0.25} f={(n) => n.toFixed(2)} /><Grade v={m.longTaskMs} good={300} poor={900} f={fmtMs} /><td className="num-col">{fmtBytes(m.transferBytes)}</td><td className="num-col">{fmtBytes(m.scriptBytes)}</td><td className="num-col">{fmtBytes(m.imageBytes)}</td><td className="num-col">{m.requests}</td></tr>)}</tbody></table></Scroll>
        <p className="note">Main picture shown is Largest Contentful Paint: good is under 2.5 s, poor is over 4 s. Layout movement is Cumulative Layout Shift: good is under 0.1, poor is over 0.25. Page frozen is time in long tasks. Our own marks there are 300 and 900 ms.</p>
        {x.apps.length > 0 && <><h3>Apps found in the page</h3><ul className="apps" role="list">{x.apps.map((a) => <li key={a.name}><span>{a.name}</span><i style={{ width: `${Math.max(2, (a.bytes / Math.max(...x.apps.map((b) => b.bytes))) * 100)}%` }} /><b>{fmtBytes(a.bytes)}</b></li>)}</ul></>}
      </section>

      <div className="twocol">
        <WhatIf currency={x.profile.currency} inside={inside} />
        <section className="card">
          <h2>{x.passed.length} checks passed</h2>
          <ul className="passed">{x.passed.map((p) => <li key={p.id}>{p.title}</li>)}</ul>
          {x.skipped.length > 0 && <details><summary>{x.skipped.length} not checked</summary><p>{x.skipped.join('. ')}. A page these need was missing, or no browser was available.</p></details>}
          {x.robotsBlocked.length > 0 && <p className="note">Not visited because robots.txt asks machines not to: {x.robotsBlocked.join(', ')}.</p>}
        </section>
      </div>
      {inside && <DemoPanel host={x.host} />}
      {history && history.runs.length > 1 && <section><h2>Every audit of this shop</h2><Scroll><table className="table"><thead><tr><th>When</th><th className="num-col">Findings</th><th className="num-col">Main picture, product page</th>{compare && <th>Compare</th>}</tr></thead><tbody>{history.runs.map((r, i) => <tr key={r.id} aria-current={r.id === job.id ? 'true' : undefined}><td><Link href={`/i/${r.id}`}>{fmtTime(r.started)}</Link>{r.id === job.id && <small>You are here</small>}</td><td className="num-col">{r.findings}</td><td className="num-col">{r.lcpMs ? fmtMs(r.lcpMs) : 'Not measured'}</td>{compare && <td>{history.runs[i + 1] ? <Link href={`/compare/${history.runs[i + 1].id}/${r.id}`}>With the one before</Link> : 'The first one'}</td>}</tr>)}</tbody></table></Scroll></section>}
    </>
  );
}

function summary(x: Inspection) {
  const high = x.findings.filter((f) => f.score >= 60), quick = high.filter((f) => f.effort === 'minutes');
  if (!x.findings.length) return `Everything we checked passed.`;
  if (!high.length) return `No serious obstacles. ${x.findings.length} smaller things are worth tidying.`;
  return `${high.length === 1 ? 'One thing stands' : `${high.length} things stand`} out. ${quick.length ? `${quick.length === high.length ? (high.length === 1 ? 'It takes' : 'All of them take') : quick.length === 1 ? 'One takes' : `${quick.length} take`} minutes to fix.` : 'None is a quick fix.'} Start with number one: ${high[0].title.charAt(0).toLowerCase()}${high[0].title.slice(1)}.`;
}
const Grade = ({ v, good, poor, f }: { v: number | null; good: number; poor: number; f: (n: number) => string }) => <td className={`num-col ${v == null ? '' : v <= good ? 'good' : v > poor ? 'poor' : 'mid'}`}>{v == null ? 'Not seen' : <>{f(v)} <small>{v <= good ? 'good' : v > poor ? 'poor' : 'so-so'}</small></>}</td>;

/** The height of the screens the inspector opens pages on. */
const FOLD = { phone: 844, desktop: 900 };
/** A screenshot treated like a technical drawing: numbered balloons, leader lines and a dimension for the marked part. */
export function Drawing({ file, w, h, device, regions, active, onPick, alt }: { file: string; w: number; h: number; device: 'phone' | 'desktop'; regions: Region[]; active: string | null; onPick?: (id: string) => void; alt: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const current = regions.find((r) => r.id === active);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !current) return;
    const scale = el.querySelector('img')!.clientWidth / w;
    el.scrollTo({ top: Math.max(0, (current.box.y + current.box.h / 2) * scale - el.clientHeight / 2), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [current, w]);
  // Balloons sit in the margin; push them down when two would touch.
  const gap = device === 'phone' ? 34 : 70;
  let last = -Infinity;
  const placed = [...regions].sort((a, b) => a.box.y - b.box.y).map((r) => { const y = Math.max(r.box.y + Math.min(r.box.h / 2, 60), last + gap); last = y; return { ...r, by: y }; });
  const p = (v: number, total: number) => `${(v / total) * 100}%`;
  return (
    <div className={`drawing ink-band drawing--${device}`} ref={scroller} tabIndex={0} role="group" aria-label={alt}>
      <div className="drawing__page">
        <div className="vtape"><DownTicks length={h} unit={device === 'phone' ? 1 : 1280 / 390} /></div>
        <img src={`/shots/${file}`} width={w} height={h} alt={alt} />
        {h > FOLD[device] + 60 && <div className="drawing__fold" style={{ top: p(FOLD[device], h) }}><span>First screen ends</span></div>}
        {current && <div className="mark" style={{ left: p(current.box.x, w), top: p(current.box.y, h), width: p(Math.max(current.box.w, 12), w), height: p(Math.max(current.box.h, 12), h) }}><span className="mark__label">{current.label}</span></div>}
        {placed.map((r) => (
          <button key={r.id} className={`balloon ${r.id === active ? 'on' : ''}`} style={{ top: p(r.by, h) }} onClick={() => onPick?.(r.id)} aria-label={`Finding ${r.n}: ${r.label}`}>{r.n}</button>
        ))}
        <svg className="leaders" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">{placed.map((r) => <line key={r.id} className={r.id === active ? 'on' : ''} x1={w} y1={r.by} x2={Math.min(w, r.box.x + r.box.w)} y2={r.box.y + r.box.h / 2} vectorEffect="non-scaling-stroke" />)}</svg>
      </div>
    </div>
  );
}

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

function WhatIf({ currency, inside }: { currency: string; inside: boolean }) {
  const [v, set] = useState({ visits: 10000, rate: 2, order: 50, lift: 5 });
  const money = (n: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency, maximumFractionDigits: 0 }).format(n);
  let ok = true;
  try { money(1); } catch { ok = false; }
  const show = ok ? money : (n: number) => `${num(n)} ${currency}`;
  const now = v.visits * (v.rate / 100), then = now * (1 + v.lift / 100);
  return (
    <section className="card">
      <h2>What if it worked?</h2>
      <p className="under">Your numbers in, simple arithmetic out. We cannot know what a fix will earn, so replace these examples with your own.</p>
      <div className="whatif">
        <label>Visits a month <NumberBox value={v.visits} min={0} onChange={(visits) => set({ ...v, visits })} /></label>
        <label>Visits that buy <NumberBox value={v.rate} min={0} max={100} unit="%" onChange={(rate) => set({ ...v, rate })} /></label>
        <label>Average order <NumberBox value={v.order} min={0} unit={currency} onChange={(order) => set({ ...v, order })} /></label>
        <label>If that share rose by <NumberBox value={v.lift} min={0} max={500} unit="%" onChange={(lift) => set({ ...v, lift })} /></label>
      </div>
      <p className="whatif__out"><strong>{show((then - now) * v.order)} more a month</strong> {num(now)} orders would become {num(then)}.</p>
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
    <section className="bench-panel ink-band" aria-labelledby="bench-h">
      <h2 id="bench-h">Repair this practice shop</h2>
      <p className="under">Sections from the studio can be installed here. These switches do the theme work a section cannot. Then inspect again and compare.</p>
      <ul className="switches" role="list">{demo.data.repairs.map((r) => <li key={r.id}><label><input type="checkbox" checked={chosen.includes(r.id)} onChange={(e) => void toggle(r.id, e.target.checked)} /><span><b>{r.label}</b>{r.detail}</span></label></li>)}</ul>
      <p>{d.installed.length ? `Installed sections: ${d.installed.map((i) => i.section).join(', ')}.` : 'No sections installed yet.'}</p>
      <div className="row"><button className="btn" disabled={busy} onClick={() => void start(`http://${host}`)}>Inspect again</button><button className="btn quiet" onClick={() => post(`/api/demo/${d.key}/reset`).then(demo.reload, (e) => setFailed(e.message))}>Put all the faults back</button>{d.visit && <a className="btn quiet" href={`${d.visit}`} target="_blank" rel="noreferrer">Visit the shop</a>}</div>
      {(error || failed) && <p className="field-error" role="alert">{error || failed}</p>}
    </section>
  );
}
