import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { BRAND } from '../brand.ts';
import type { Shot } from '../inspect/crawl.ts';
import type { PlansView } from '../plans/types.ts';
import { post, useApi } from './api.ts';
import { fmtTime, Problem, Shell, useAccess, useTitle, Scroll } from './ui.tsx';

export interface StoreRow { host: string; name: string; demo: boolean; shot: Shot | null; runs: { id: string; started: number; findings: number; top: number; lcpMs: number | null; score: number | null; issues: number | null }[] }
export interface DemoRow { key: string; host: string; name: string; brief: string; tagline: string; visit: string | null; hero: string; repairs: string[]; installed: { section: string; slot: string }[] }

export function useInspect() {
  const [, go] = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return { busy, error, start: async (url: string) => {
    setBusy(true); setError('');
    try { go(`/i/${(await post<{ id: string }>('/api/inspections', { url })).id}`); } catch (e) { setError((e as Error).message); setBusy(false); }
  } };
}

/** Three real issues from the sock shop's audit, where they are on its page. Runs through them once, then waits for you. */
const PAGE = { w: 390, h: 1736 };
const STOPS = [
  { y: 127, h: 425, x: 15, w: 360, title: 'You never see the socks on a foot', fix: 'Add a picture of them worn, with ordinary shoes.' },
  { y: 1186, h: 96, x: 28, w: 236, title: 'Prices are in dollars, sizes are European', fix: 'Write both sizes on the buttons, and add a small chart.' },
  { y: 1358, h: 48, x: 30, w: 330, title: 'Nobody can tell what delivery costs', fix: 'Put one line under the button: the price and the days.' },
];
function Look() {
  const [at, setAt] = useState(0), [touched, setTouched] = useState(false);
  useEffect(() => {
    if (touched || at === STOPS.length - 1) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setTimeout(() => setAt(at + 1), 2100);
    return () => clearTimeout(t);
  }, [at, touched]);
  const s = STOPS[at], p = (v: number, of: number) => `${(v / of) * 100}%`;
  return (
    <figure className="look">
      <div className="look__phone"><div className="look__strip" style={{ transform: `translateY(${p(-Math.max(0, Math.min(PAGE.h - 870, s.y + s.h / 2 - 330)), PAGE.h)})` }}>
        <img src="/sample.jpg" width={PAGE.w} height={PAGE.h} alt="The product page of an example sock shop on a phone, with one problem marked at a time." />
        <span key={at} className="look__mark" style={{ left: p(s.x, PAGE.w), width: p(s.w, PAGE.w), top: p(s.y, PAGE.h), height: p(s.h, PAGE.h) }} />
      </div></div>
      <figcaption><ol role="list">{STOPS.map((x, i) => <li key={i}><button type="button" aria-pressed={i === at} onClick={() => { setTouched(true); setAt(i); }}><span className="balloon" aria-hidden="true">{i + 1}</span><span><b>{x.title}</b><span className="look__fix">{x.fix}</span></span></button></li>)}</ol></figcaption>
    </figure>
  );
}

export default function Home() {
  useTitle(BRAND.name);
  const stores = useApi<{ stores: StoreRow[] }>('/api/stores');
  const demo = useApi<{ stores: DemoRow[] }>('/api/demo');
  const { start, busy, error } = useInspect();
  const { session, sells } = useAccess(), plans = useApi<PlansView>(sells ? '/api/plans' : null).data;
  const [url, setUrl] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); void start(url); };
  const waiting = demo.data?.stores.some((d) => !stores.data?.stores.some((s) => s.host === d.host));
  // The demo shops are inspected on the first start; look again until they are in.
  useEffect(() => { if (!waiting) return; const t = setInterval(() => void stores.reload(), 4000); return () => clearInterval(t); }, [waiting, stores.reload]);
  const others = stores.data?.stores.filter((s) => !s.demo) ?? [];

  return (
    <Shell bare>
      <section className="hero mat"><div>
        <div className="hero__text">
          <h1>Find out why people don't buy.</h1>
          {/* Kept out of sight until it is known which of the two is true here. */}
          <p className="lead" style={session ? undefined : { visibility: 'hidden' }}>{sells ? 'Paste a link to an online shop. You get a score and its biggest problems with their fixes, free. Then Claude can read the whole shop like a shopper would, and write new words for it. That takes a credit.' : 'Paste a link to an online shop. Claude reads the whole site like a shopper would, shows you what stops people, and writes the fix.'}</p>
          <form onSubmit={submit} className="ask" noValidate>
            <label htmlFor="url">Link to the shop</label>
            <div className="ask__box">
              <input id="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yourshop.com" autoComplete="url" autoCapitalize="none" spellCheck={false} aria-describedby={error ? 'url-error' : 'url-note'} aria-invalid={!!error} />
              <button className="btn" disabled={busy}>{busy ? 'Starting…' : sells ? 'Check it free' : 'Audit it'}</button>
            </div>
            {error ? <p id="url-error" className="field-error" role="alert">{error}</p> : <p id="url-note" className="note">{sells ? `${plans ? `${plans.freeADay} shops a day are free. ` : ''}Made for Shopify, works with most shops. It reads public pages only. Nothing is bought or changed.` : session && !session.claude ? 'Claude is not connected on this server, so a new shop gets the measurements only. The examples below have the full audit.' : 'Made for Shopify, works with most shops. It reads public pages only. Nothing is bought or changed.'}</p>}
          </form>
        </div>
        <Look />
      </div></section>
      <div className="page">

      <section aria-labelledby="demo-h">
        <h2 id="demo-h">Read a finished audit</h2>
        <p className="under">Three invented shops, each with something different wrong with it.{sells && ' Everything in them is open, so you see what a credit gets you.'}</p>
        {demo.error && <Problem retry={demo.reload}>{demo.error}</Problem>}
        <ul className="shops" role="list">
          {demo.data?.stores.map((d) => {
            const s = stores.data?.stores.find((x) => x.host === d.host), last = s?.runs.find((y) => y.score != null) ?? s?.runs[0];
            return (
              <li key={d.key}>
                <div className="shops__pic">{s?.shot ? <img src={`/shots/${s.shot.file}`} alt={`The home page of ${d.name}`} /> : <img src={d.hero} alt="" />}</div>
                <div className="shops__text">
                  <h3>{d.name}</h3>
                  <p>{d.tagline}</p>
                  {last ? <dl className="shops__stats">{last.score != null && <div><dt>out of 100</dt><dd>{last.score}</dd></div>}<div><dt>things to fix</dt><dd>{last.issues ?? last.findings}</dd></div></dl> : <p className="shops__wait">{stores.data ? 'Being read right now…' : ''}</p>}
                  <div className="row">
                    {last && <Link className="btn" href={`/i/${last.id}`}>Read the audit</Link>}
                    {session?.inside && <button className="btn quiet" disabled={busy} onClick={() => void start(`http://${d.host}`)}>{last ? 'Audit again' : 'Audit it'}</button>}
                    {d.visit && <a className="btn quiet" href={d.visit} target="_blank" rel="noreferrer">Visit the shop</a>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="get-h">
        <h2 id="get-h">{sells ? 'What Claude adds for a credit' : 'What you get'}</h2>
        {sells && plans && <p className="under">One credit opens one shop: every fix from the checks, these three things, and up to {plans.questions} questions. <Link href="/plans">See the plans</Link></p>}
        <div className="loop">
          <article>
            <div className="loop__pic mat"><div className="paperlet swaplet"><small>Now</small><p>If a pair ever lets you down, we want to hear about it.</p><small>Instead</small><p><b>Get a hole in the first year and we send you a new pair. Keep the old one.</b></p></div></div>
            <h3>Words you can paste in</h3><p>New headlines, product texts and buttons, written from what is true about the shop. It never makes up a promise.</p>
          </article>
          <article>
            <div className="loop__pic mat"><ul className="paperlet mini"><li><span className="pill pill--high">Not answered</span>I wear a US 9. Which size is that?</li><li><span className="pill pill--mid">Hard to find</span>Will they wear out like cheap ones?</li><li><span className="pill pill--good">Answered</span>Do the colours fade?</li></ul></div>
            <h3>The questions shoppers have</h3><p>What people ask themselves before they pay, whether the shop answers it, and the line to add if it does not.</p>
          </article>
          <article>
            <div className="loop__pic mat"><dl className="paperlet proof"><div><dt>Looked for</dt><dd><span className="term">deliver</span><span className="term">shipping</span><span className="term">postage</span></dd></div><div><dt>Result</dt><dd>Not found on any of the 10 pages we read</dd></div></dl></div>
            <h3>Proof for every claim</h3><p>AI can get things wrong. So a program looks up every quote and searches for everything Claude says is missing. What does not hold is left out.</p>
          </article>
        </div>
      </section>

      <section className="also mat" aria-labelledby="vs-h">
        <div><h2 id="vs-h">Put it next to a competitor</h2><p>Paste two shops and see where each one is ahead, and what is worth copying.</p></div>
        <Link className="btn" href="/versus">{sells ? 'See how it works' : 'Compare two shops'}</Link>
      </section>

      {others.length > 0 && (
        <section aria-labelledby="past-h">
          <h2 id="past-h">{sells ? 'Shops you have checked' : 'Shops you have audited'}</h2>
          <Scroll><table className="list"><thead><tr><th>Shop</th><th className="n">Audits</th><th className="n">Score</th><th className="n">Things to fix</th><th>Last looked at</th></tr></thead>
            <tbody>{others.map((s) => <tr key={s.host}><td><Link href={`/i/${s.runs[0].id}`}>{s.name}</Link><small>{s.host}</small></td><td className="n">{s.runs.length}</td><td className="n">{s.runs[0].score ?? 'Measured only'}</td><td className="n">{s.runs[0].issues ?? s.runs[0].findings}</td><td>{fmtTime(s.runs[0].started)}</td></tr>)}</tbody></table></Scroll>
        </section>
      )}
      </div>
    </Shell>
  );
}
