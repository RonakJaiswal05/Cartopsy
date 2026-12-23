import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'wouter';
import { BRAND } from '../brand.ts';
import type { WatchRun, WatchView, WatchesView } from '../server/watch.ts';
import { api, ApiError, post } from './api.ts';
import { Barcode, Dialog, Field, fmtDate, fmtTime, Pill, Problem, Score, Scroll, Shell, useTitle, Waiting } from './ui.tsx';
import './watching.css';

type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'closed'; message: string } | { kind: 'ready'; data: WatchesView };
const shortDate = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const problems = (n: number) => `${n} ${n === 1 ? 'problem' : 'problems'}`;
const shops = (n: number) => `${n} ${n === 1 ? 'shop' : 'shops'}`;

export default function Watching() {
  useTitle('Watching');
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [busy, setBusy] = useState(''), [said, setSaid] = useState(''), [failed, setFailed] = useState<{ id: string; message: string } | null>(null), [removing, setRemoving] = useState<WatchView | null>(null);
  const heading = useRef<HTMLHeadingElement>(null), acting = useRef(false), back = useRef(false);
  // The button that opened the dialog is gone with the shop, so focus goes to the top of the list.
  useEffect(() => { if (!removing && back.current) { back.current = false; heading.current?.focus(); } }, [removing]);
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setState({ kind: 'loading' });
    try { setState({ kind: 'ready', data: await api<WatchesView>('/api/watches', { stay: true }) }); } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      // A check that was only asked again in the background does not take the page away when it fails once.
      if (status === 401 || status === 403) setState({ kind: 'closed', message: (e as Error).message }); else if (!quiet) setState({ kind: 'error', message: (e as Error).message });
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const data = state.kind === 'ready' ? state.data : null, checking = !!data?.watches.some((w) => w.checking);
  useEffect(() => { if (!checking) return; const t = setInterval(() => void load(true), 5000); return () => clearInterval(t); }, [checking, load]);

  /** One change at a time. The answer is the watch as it is now. */
  const act = async (w: WatchView, what: 'seen' | 'run' | 'remove') => {
    if (acting.current) return false;
    acting.current = true; setBusy(`${what}:${w.id}`); setFailed(null); setSaid('');
    try {
      if (what === 'remove') await api(`/api/watches/${w.id}`, { method: 'DELETE', stay: true }); else await api<WatchView>(`/api/watches/${w.id}/${what}`, { method: 'POST', stay: true });
      await load(true);
      setSaid(what === 'remove' ? `${w.name} is no longer watched.` : what === 'run' ? `${w.name} is being checked now.` : `Marked as seen for ${w.name}.`);
      return true;
    } catch (e) { setFailed({ id: w.id, message: (e as Error).message }); return false; } finally { acting.current = false; setBusy(''); }
  };

  const band = <><span className="eyebrow">Weekly re-checks</span><h1>Watching</h1><p className="lead">Every week {BRAND.name} reads your shops again and tells you here when a score got worse or better.</p></>;
  if (state.kind === 'loading') return <Shell band={band}><div className="watching"><Waiting text="Loading your shops" /><div className="watching__skel" aria-hidden="true"><span className="skel skel--title" /><span className="skel skel--line" /><span className="skel skel--line" /><span className="skel skel--line" /></div></div></Shell>;
  if (state.kind === 'error') return <Shell band={band}><div className="watching"><Problem retry={() => void load()}>{state.message}</Problem></div></Shell>;
  if (state.kind === 'closed') return (
    <Shell band={band}>
      <section className="watching watch-closed" aria-labelledby="closed-h">
        <span className="sticker sticker--sun" style={{ '--tilt': '-3deg' } as CSSProperties}><b>Paid packs only</b></span>
        <h2 id="closed-h">Watching comes with a paid pack</h2>
        <p className="lead">A watched shop is checked again every week with the built-in checks. You see its score over time, and what got worse or was fixed since the last check.</p>
        <p className="note">{state.message}</p>
        <p><Link className="btn btn--hot" href="/plans">See the plans</Link></p>
      </section>
    </Shell>
  );
  const { limit, watches } = state.data, unseen = watches.filter((w) => w.change && !w.change.seen).length;
  return (
    <Shell band={band}>
      <p className="sr" role="status">{said}</p>
      <div className="watching grid">
        <AddForm used={watches.length} limit={limit} added={(w) => { setSaid(`${w.name} is now watched.`); void load(true); }} />
        <section className="watch-section span-8" aria-labelledby="watched-h">
          <header className="watch-section__head">
            <h2 id="watched-h" tabIndex={-1} ref={heading}>Watched shops</h2>
            {watches.length > 0 && <p className="micro">{unseen ? `${unseen} of ${shops(watches.length)} changed since you last looked.` : 'Nothing new since you last looked.'}</p>}
          </header>
          {watches.length === 0 ? (
            <div className="empty watch-empty">
              <p className="h3">You are not watching a shop yet.</p>
              <p>Add the address of a shop. It is checked right away and then once a week, with the same built-in checks as a free audit, so it costs no credits.</p>
              <p>When a score drops or a problem is fixed, you see it here the next time you come by. Nothing is sent by email.</p>
            </div>
          ) : (
            <ul className="watch-list" role="list">
              {watches.map((w) => <li key={w.id}><WatchCard w={w} limit={limit} busy={busy} error={failed?.id === w.id ? failed.message : ''} act={act} remove={() => { setFailed(null); setRemoving(w); }} /></li>)}
            </ul>
          )}
        </section>
      </div>
      {removing && createPortal(
        <Dialog title={`Stop watching ${removing.name}?`} onClose={() => setRemoving(null)}>
          <p>Its scores over time are removed with it. The reports that were made stay where they are.</p>
          {failed?.id === removing.id && <p className="field-error" role="alert">{failed.message}</p>}
          <footer>
            <button className="btn" disabled={!!busy} onClick={() => void act(removing, 'remove').then((ok) => { if (ok) { back.current = true; setRemoving(null); } })}>{busy === `remove:${removing.id}` ? 'Removing…' : 'Stop watching'}</button>
            <button className="btn btn--quiet" onClick={() => setRemoving(null)}>Keep it</button>
          </footer>
        </Dialog>, document.body)}
    </Shell>
  );
}

function AddForm({ used, limit, added }: { used: number; limit: number; added: (w: WatchView) => void }) {
  const [url, setUrl] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const adding = useRef(false), box = useRef<HTMLInputElement>(null), full = used >= limit;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (adding.current) return;
    if (!url.trim()) { setError('Type the address of a shop first.'); box.current?.focus(); return; }
    adding.current = true; setBusy(true); setError('');
    try { const w = await api<WatchView>('/api/watches', { method: 'POST', body: { url: url.trim() }, stay: true }); setUrl(''); added(w); } catch (x) { setError((x as Error).message); box.current?.focus(); }
    adding.current = false; setBusy(false);
  };
  const left = Math.max(0, limit - used);
  return (
    <section className="watch-add span-4" aria-labelledby="add-h">
      <div className="receipt receipt--wide">
        <h2 id="add-h">Watch a shop</h2>
        <p className="receipt__center watch-add__count">You watch {used} of {shops(limit)}.</p>
        <hr />
        <dl className="lines" aria-hidden="true"><div><dt>Watched now</dt><dd>{used}</dd></div><div><dt>Room in your pack</dt><dd>{limit}</dd></div><div><dt>Credits used</dt><dd>0</dd></div></dl>
        <hr />
        <p className="receipt__total" aria-hidden="true"><span>Room left</span><span>{left}</span></p>
        <hr />
        {full ? <p className="watch-add__full">That is all your pack has room for. Remove a shop to watch another one, or <Link href="/plans">see the plans</Link>.</p> : (
          <form onSubmit={(e) => void submit(e)} noValidate>
            <Field label="Shop address" hint="It is checked right away, then once a week. This uses no credits."><input ref={box} type="url" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={300} placeholder="yourshop.com" value={url} onChange={(e) => setUrl(e.target.value)} aria-invalid={!!error} /></Field>
            {error && <p className="field-error" role="alert">{error}</p>}
            <button className="btn btn--hot btn--wide" disabled={busy}>{busy ? 'Adding…' : 'Watch this shop'}</button>
          </form>
        )}
        <Barcode text={`watch-${used}-${limit}`} />
      </div>
    </section>
  );
}

function WatchCard({ w, limit, busy, error, act, remove }: { w: WatchView; limit: number; busy: string; error: string; act: (w: WatchView, what: 'seen' | 'run' | 'remove') => Promise<boolean>; remove: () => void }) {
  const id = useId(), c = w.change, fresh = !!c && !c.seen;
  const when = w.paused ? `Not checked at the moment. Your pack now has room for ${shops(limit)}, and this one was added later.` : w.checking ? 'Being checked now. This takes a minute or two.' : w.next == null ? 'The weekly check has stopped.' : `Next check on ${fmtDate(w.next)}.`;
  const prev = w.history.at(-2), move = c ? c.after - c.before : w.last && prev ? w.last.checks - prev.checks : 0;
  return (
    <article className="watch" aria-labelledby={`${id}-h`} data-unseen={fresh || undefined}>
      <header className="watch__head">
        <Score value={w.last?.checks} size="small" />
        <div className="watch__name">
          <h3 id={`${id}-h`}>{w.name}</h3>
          <p className="micro">{w.name !== w.host && <>{w.host}, </>}watched since {fmtDate(w.since)}</p>
          {w.last && <p className="watch__meta">{move !== 0 && <span className={`delta delta--${move > 0 ? 'up' : 'down'}`}><span className="sr">{move > 0 ? 'Up' : 'Down'} </span>{Math.abs(move)}</span>}{move <= -5 && <Pill level="high">Dropped</Pill>}{w.paused && <Pill>Paused</Pill>}<span>{problems(w.last.findings)}, {fmtDate(w.last.at)}</span></p>}
        </div>
        {fresh && <p className="watch__new"><strong className={`sticker sticker--${c.after < c.before ? 'hot' : c.after > c.before ? 'mint' : 'sun'}`}>New change</strong></p>}
      </header>

      {w.failing && <div className="problem watch__failing"><p>{w.failing}</p></div>}
      {!w.last ? <p className={w.checking ? 'waiting watch__wait' : 'watch__wait'} role={w.checking ? 'status' : undefined}>{w.checking ? 'The first check is running. The score appears here in a minute or two.' : 'There is no score yet.'}</p> : <ScoreChart name={w.name} runs={w.history} />}

      {c && (
        <section className="watch__change" aria-labelledby={`${id}-c`}>
          <h4 id={`${id}-c`} className="micro">What changed on {fmtDate(c.at)}</h4>
          <p className="watch__verdict">{c.after < c.before ? <><b className="watch__word watch__word--worse">Worse.</b> The score went down from {c.before} to {c.after}.</> : c.after > c.before ? <><b className="watch__word watch__word--better">Better.</b> The score went up from {c.before} to {c.after}.</> : <>The score stayed at {c.after}, but the problems are not the same.</>}</p>
          <div className="watch__lists">
            {c.worse.length > 0 && <div><h5><span className="pill pill--high">Got worse</span></h5><ul role="list">{c.worse.map((t) => <li key={t}>{t}</li>)}</ul></div>}
            {c.fixed.length > 0 && <div className="watch__fixed"><h5><span className="pill pill--good">Fixed</span></h5><ul role="list">{c.fixed.map((t) => <li key={t}>{t}</li>)}</ul></div>}
          </div>
          {fresh && <button className="btn btn--small" disabled={!!busy} onClick={() => void act(w, 'seen')}>{busy === `seen:${w.id}` ? 'Saving…' : 'Mark as seen'}<span className="sr"> for {w.name}</span></button>}
        </section>
      )}
      {!c && w.history.length > 1 && <p className="note">Nothing changed at the last check.</p>}

      <footer className="watch__foot">
        <p className="watch__when" role={w.checking ? 'status' : undefined}>{when}{w.runAgain != null && !w.checking && <> You checked it by hand today. You can do that again after {fmtTime(w.runAgain)}.</>}</p>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="row">
          {w.last && <Link className="btn btn--quiet btn--small" href={`/i/${w.last.id}`}>Open the last report<span className="sr"> of {w.name}</span></Link>}
          {!w.paused && !w.checking && w.runAgain == null && <button className="btn btn--quiet btn--small" disabled={!!busy} onClick={() => void act(w, 'run')}>{busy === `run:${w.id}` ? 'Starting…' : 'Check now'}<span className="sr"> for {w.name}</span></button>}
          <button className="btn btn--quiet btn--small watch__remove" disabled={!!busy} onClick={remove}>Remove<span className="sr"> {w.name}</span></button>
        </div>
      </footer>
    </article>
  );
}

const H = 220, L = 40, R = 44, T = 18, B = 30;
/** The score from the built-in checks at every weekly check. One series, so no legend: the last point carries its number. */
export function ScoreChart({ name, runs }: { name: string; runs: WatchRun[] }) {
  const [at, setAt] = useState<number | null>(null), [W, setW] = useState(720);
  const frame = useRef<HTMLDivElement>(null);
  // Drawn at the width it is shown at, so that the numbers stay readable on a phone.
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const look = () => setW(Math.max(240, Math.round(el.clientWidth)));
    look();
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, [runs.length > 1]);
  const table = (
    <details className="watch__table">
      <summary><span>Show the scores as a table<span className="sr"> for {name}</span></span></summary>
      <Scroll>
        <table className="table">
          <caption className="sr">Scores of {name} at every check, newest first</caption>
          <thead><tr><th scope="col">Checked on</th><th scope="col" className="num-col">Score out of 100</th><th scope="col" className="num-col">Problems</th><th scope="col">Report</th></tr></thead>
          <tbody>{[...runs].reverse().map((r) => <tr key={r.id}><th scope="row">{fmtDate(r.at)}</th><td className="num-col">{r.checks}</td><td className="num-col">{r.findings}</td><td><Link href={`/i/${r.id}`}>Open<span className="sr"> the report of {fmtDate(r.at)}</span></Link></td></tr>)}</tbody>
        </table>
      </Scroll>
    </details>
  );
  if (runs.length < 2) return <><p className="watch__wait">The line of scores appears after the second check, a week from the first.</p>{table}</>;
  const first = runs[0], last = runs.at(-1)!, all = runs.map((r) => r.checks);
  let lo = Math.max(0, Math.floor((Math.min(...all) - 4) / 10) * 10), hi = Math.min(100, Math.ceil((Math.max(...all) + 4) / 10) * 10);
  if (hi - lo < 20) { lo = Math.max(0, Math.min(lo, hi - 20)); hi = Math.min(100, lo + 20); }
  const step = hi - lo > 60 ? 20 : 10, ticks: number[] = [];
  for (let v = lo; v <= hi; v += step) ticks.push(v);
  const x = (t: number) => L + ((t - first.at) / Math.max(1, last.at - first.at)) * (W - L - R), y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T - B);
  const nearest = (px: number) => runs.reduce((best, r, i) => (Math.abs(x(r.at) - px) < Math.abs(x(runs[best].at) - px) ? i : best), 0);
  const move = (e: PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setAt(nearest(((e.clientX - r.left) / r.width) * W)); };
  const key = (e: KeyboardEvent) => {
    const to = { ArrowLeft: (at ?? runs.length) - 1, ArrowRight: (at ?? -1) + 1, Home: 0, End: runs.length - 1 }[e.key];
    if (e.key === 'Escape') setAt(null);
    if (to != null) { e.preventDefault(); setAt(Math.min(runs.length - 1, Math.max(0, to))); }
  };
  const h = at == null ? null : runs[at];
  // Dates along the bottom, as many as fit without touching.
  const room = Math.max(2, Math.floor((W - L - R) / 70)), every = Math.max(1, Math.ceil((runs.length - 1) / (room - 1))), dated = runs.filter((_, i) => (runs.length - 1 - i) % every === 0);
  const words = `Score of ${name} over time, from ${first.checks} on ${fmtDate(first.at)} to ${last.checks} on ${fmtDate(last.at)}. Lowest ${Math.min(...all)}, highest ${Math.max(...all)}, ${runs.length} checks.`;
  return (
    <figure className="watch__chart">
      <figcaption className="legend"><span><i aria-hidden="true" />Score out of 100 at every check</span></figcaption>
      <div className="watch__plot" ref={frame} tabIndex={0} role="group" aria-label={`Score chart of ${name}. Use the left and right arrow keys to read each check.`} onKeyDown={key} onBlur={() => setAt(null)}>
        <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={words} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
          {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className={t === lo ? 'axis' : 'rule'} /><text x={L - 8} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
          <polyline className="s1" points={runs.map((r) => `${x(r.at).toFixed(1)},${y(r.checks).toFixed(1)}`).join(' ')} />
          {runs.length <= 24 && runs.map((r) => <circle key={r.id} cx={x(r.at)} cy={y(r.checks)} r="4" className="f1 dot" />)}
          <circle cx={x(last.at)} cy={y(last.checks)} r="6" className="f1 dot" />
          <text className="watch__label" x={x(last.at) + 10} y={y(last.checks) + 6}>{last.checks}</text>
          {dated.map((r) => <text key={r.id} x={x(r.at)} y={H - 8} textAnchor={r === first ? 'start' : r === last ? 'end' : 'middle'}>{shortDate(r.at)}</text>)}
          {h && <g><line x1={x(h.at)} x2={x(h.at)} y1={T} y2={H - B} className="watch__cross" /><circle cx={x(h.at)} cy={y(h.checks)} r="7" className="f1 dot" /></g>}
        </svg>
        {h && <div className="watch__tip" style={{ left: `${(x(h.at) / W) * 100}%` }} data-flip={x(h.at) > W * 0.5}><b>{fmtDate(h.at)}</b><span>Score {h.checks} out of 100</span><span>{problems(h.findings)}</span></div>}
        <p className="sr" aria-live="polite">{h ? `${fmtDate(h.at)}: score ${h.checks} out of 100, ${problems(h.findings)}.` : ''}</p>
      </div>
      {table}
    </figure>
  );
}
