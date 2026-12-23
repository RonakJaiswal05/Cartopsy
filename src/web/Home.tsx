import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import { BRAND } from '../brand.ts';
import type { Shot } from '../inspect/crawl.ts';
import type { PlansView } from '../plans/types.ts';
import { post, useApi } from './api.ts';
import { Inline, usePage } from './Text.tsx';
import { Arrow, Barcode, fmtTime, Pill, Problem, Score, Scroll, Shell, useAccess, useTitle } from './ui.tsx';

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

/** The line in four parts, so that it sets in two lines on a wide screen (1+2, 3+4) and in three on a phone (1, 2+3, 4), whatever the line is. */
export function fourParts(line: string): string[] {
  const w = line.trim().split(/\s+/);
  if (w.length < 4) return w;
  const len = (a: number, b: number) => w.slice(a, b).join(' ').length;
  let best: [number, number, number] = [1, 2, 3], cost = Infinity;
  for (let a = 1; a < w.length - 2; a++) for (let b = a + 1; b < w.length - 1; b++) for (let c = b + 1; c < w.length; c++) {
    const wide = Math.abs(len(0, b) - len(b, w.length)), narrow = Math.max(len(0, a), len(a, c), len(c, w.length)) - Math.min(len(0, a), len(a, c), len(c, w.length));
    if (wide * 2 + narrow < cost) { cost = wide * 2 + narrow; best = [a, b, c]; }
  }
  const [a, b, c] = best;
  return [w.slice(0, a), w.slice(a, b), w.slice(b, c), w.slice(c)].map((p) => p.join(' '));
}

/** What shoppers think while they look. A click on the hero sticks the next one where it landed (fx.js). */
const DOUBTS = ['How much is delivery?', 'Which size am I?', 'Can I send it back?', 'Is this real?', 'When does it come?', 'Who are you?', 'Why this one?'];
/** Three real issues from the sock shop's audit, and where they are on its product page (public/brand/shop-phone.jpg), in percent. */
const STOPS = [
  { x: 3.59, y: 7.67, w: 92.82, h: 23.64, at: 6, level: 'high', title: 'You never see the socks on a foot', how: 'It looks at what a shopper sees first. Two socks on pink, and no person in sight.', fix: <>Add one picture of them worn, with ordinary shoes.</> },
  { x: 5.13, y: 49.11, w: 89.74, h: 2.46, at: 40, level: 'mid', title: 'Prices are in dollars, sizes are European', how: 'It reads every button and every label, and notices when they speak to two different countries.', fix: <>Write both sizes on the buttons: <b>M · US 7–9 · EU 39–42</b>.</> },
  { x: 5.13, y: 52.76, w: 89.74, h: 3.24, at: 44, level: 'high', title: 'Nobody can tell what delivery costs', how: <>It looks for the words a buyer looks for. Here it searched 10 pages for <span className="term">deliver</span><span className="term">shipping</span><span className="term">postage</span> and found none.</>, fix: <>One line under the button: Delivery <span className="gap">[price]</span>, arrives in <span className="gap">[number]</span> days.</> },
] as const;
const levelWord = { high: 'Fix first', mid: 'Worth doing' } as const;

export default function Home() {
  useTitle(BRAND.name);
  const stores = useApi<{ stores: StoreRow[] }>('/api/stores');
  const demo = useApi<{ stores: DemoRow[] }>('/api/demo');
  const { start, busy, error } = useInspect();
  const { session, sells } = useAccess(), plans = useApi<PlansView>(sells ? '/api/plans' : null).data;
  const faq = usePage('faq').page;
  const [url, setUrl] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); void start(url); };
  const waiting = demo.data?.stores.some((d) => !stores.data?.stores.some((s) => s.host === d.host));
  // The demo shops are inspected on the first start; look again until they are in.
  useEffect(() => { if (!waiting) return; const t = setInterval(() => void stores.reload(), 4000); return () => clearInterval(t); }, [waiting, stores.reload]);
  const others = stores.data?.stores.filter((s) => !s.demo) ?? [];
  const lastOf = (host: string) => { const s = stores.data?.stores.find((x) => x.host === host); return s?.runs.find((y) => y.score != null) ?? s?.runs[0]; };
  const socks = demo.data?.stores.find((d) => /sock|motley/i.test(d.key + d.name)), sum = socks && lastOf(socks.host);
  const questions = faq?.blocks.flatMap((b) => (b.t === 'qa' ? b.items : [])).slice(0, 4) ?? [];
  const paid = <Pill level="paid">{sells ? '1 credit' : 'In the audit'}</Pill>;

  return (
    <Shell bare>
      <section className="hero" data-throw={DOUBTS.join('|')} data-pointer="" aria-labelledby="hero-h">
        <div className="frame">
          <h1 className="hero__title" id="hero-h">{fourParts(BRAND.line).map((p, i, all) => <span key={i}>{p}{i < all.length - 1 && ' '}</span>)}</h1>
          <span className="sticker sticker--hot sticker--big hero__stuck hero__stuck--a drift only-wide" style={{ '--tilt': '5deg', '--depth': '14px' } as CSSProperties} aria-hidden="true" data-fx="slap"><small>Shopper, 0:04</small><b>{DOUBTS[0]}</b></span>
          <span className="sticker sticker--sun hero__stuck hero__stuck--b drift only-wide" style={{ '--tilt': '-5deg', '--depth': '-10px', '--i': 2 } as CSSProperties} aria-hidden="true" data-fx="slap"><small>Shopper, 0:11</small><b>{DOUBTS[1]}</b></span>
          <div className="hero__grid">
            <div className="stack">
              {/* Kept out of sight until it is known which of the two is true here. */}
              <p className="lead" style={session ? undefined : { visibility: 'hidden' }}>{sells ? 'Paste a link to an online shop. You get a score and its biggest problems with their fixes, free. Then Claude can read the whole shop like a shopper would, and write new words for it. That takes a credit.' : 'Paste a link to an online shop. Claude reads the whole site like a shopper would, shows you what stops people, and writes the fix.'}</p>
              <form onSubmit={submit} className="ask" noValidate>
                <label className="label" htmlFor="url">Link to the shop</label>
                <div className="ask__box">
                  <input id="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yourshop.com" autoComplete="url" autoCapitalize="none" spellCheck={false} aria-describedby={error ? 'url-error' : 'url-note'} aria-invalid={!!error} />
                  <button className="btn btn--hot" disabled={busy}>{busy ? 'Starting…' : sells ? 'Check it free' : 'Audit it'} <Arrow /></button>
                </div>
                {error ? <p id="url-error" className="field-error" role="alert">{error}</p> : <p id="url-note" className="note">{sells ? `${plans ? `${plans.freeADay} shops a day are free. ` : ''}Made for Shopify, works with most shops. It reads public pages only. Nothing is bought or changed.` : session && !session.claude ? 'Claude is not connected on this server, so a new shop gets the measurements only. The examples below have the full audit.' : 'Made for Shopify, works with most shops. It reads public pages only. Nothing is bought or changed.'}</p>}
              </form>
            </div>
            <div className="only-wide"><p className="micro hero__hint">Click anywhere up here. That is what your shoppers are thinking.</p></div>
            <div className="only-narrow"><p className="micro hero__hint">Tap the headline. That is what your shoppers are thinking.</p></div>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="story-h">
        <div className="frame">
          <span className="eyebrow">How it reads a shop</span>
          <h2 id="story-h" className="h1 home__h">It shops like a stranger with a phone.</h2>
          <div className="story" data-story="">
            <figure className="shot shot--phone story__stage">
              <div className="shot__view"><div className="shot__page">
                <img src="/brand/shop-phone.jpg" width={585} height={2538} alt="The product page of an invented sock shop on a phone. Three places are marked: the product picture, the size buttons and the Add to cart button." />
                {STOPS.map((s, i) => <span key={i} className="mark" data-when={i} style={{ '--x': s.x, '--y': s.y, '--w': s.w, '--h': s.h } as CSSProperties} aria-hidden="true"><span className={`n ${s.level === 'mid' ? 'n--mid' : ''}`}>{i + 1}</span></span>)}
              </div></div>
              <figcaption className="shot__foot"><span>An example shop</span><span>390 px wide</span></figcaption>
            </figure>
            <ol className="story__steps" role="list">
              {STOPS.map((s, i) => (
                <li key={i} className="story__step" data-step="" data-y={s.at}>
                  <span className={`n ${s.level === 'mid' ? 'n--mid' : ''}`} aria-hidden="true">{i + 1}</span>
                  <h3>{s.title}</h3><p className="lead">{s.how}</p><p><Pill level={s.level}>{levelWord[s.level]}</Pill></p>
                  <div className="todo"><p className="todo__h">What to do</p><p>{s.fix}</p></div>
                </li>
              ))}
              <li className="story__step" data-step="" data-y={44}>
                <span className="n n--plain" aria-hidden="true">=</span><h3>Then it adds it up</h3>
                <div className="receipt" data-fx="print">
                  <p className="receipt__title">The sock shop</p><p className="receipt__center">Read on a phone, page by page</p><hr />
                  <dl className="lines"><div><dt>Things to fix</dt><dd>{sum ? sum.issues ?? sum.findings : '…'}</dd></div><div><dt>Marked on its own screens</dt><dd>Yes</dd></div><div><dt>Proof for every claim</dt><dd>Yes</dd></div></dl><hr />
                  <p className="receipt__total"><span>Score</span><span>{sum?.score ?? '…'}<small className="micro"> /100</small></span></p><hr />
                  <p className="receipt__center">{sells ? <>Free: the score and the top {plans?.freeFixes ?? 3} fixes.<br />One credit: all of them, with new words.</> : <>The score, every fix, and new words.</>}</p>
                  <Barcode text={`AUDIT-${sum?.id.slice(0, 8) ?? '0000'}`} />
                  {sum && <p className="receipt__center home__more"><Link href={`/i/${sum.id}`}>Open this audit</Link></p>}
                </div>
              </li>
            </ol>
          </div>
        </div>
      </section>

      <section className="section shelf" aria-labelledby="get-h">
        <div className="frame">
          <span className="eyebrow">{sells ? 'Free, and with a credit' : 'In every audit'}</span>
          <h2 id="get-h" className="h1 home__h">{sells ? 'What Claude adds for a credit' : 'What you get'}</h2>
          {sells && plans && <p className="lead">One credit opens one shop: every fix from the checks, these three things, and up to {plans.questions} questions. <Link href="/plans">See the plans</Link></p>}
          <div className="cols-3 home__get">
            <article className="stack">{paid}<h3>Words you can paste in</h3>
              <div className="swap home__swap"><p className="swap__old">If a pair ever lets you down, we want to hear about it.</p><p className="swap__new">Get a hole in the first year and we send you a new pair. Keep the old one.</p></div>
              <p>New headlines, product texts and buttons, written from what is true about the shop. It never makes up a promise.</p></article>
            <article className="stack">{paid}<h3>The questions shoppers have</h3>
              <ul className="doubts" role="list"><li className="doubt doubt--high"><p className="doubt__q">I wear a US 9. Which size is that?</p><div className="doubt__a"><p><Pill level="high">Not answered</Pill></p></div></li><li className="doubt doubt--good"><p className="doubt__q">Do the colours fade?</p><div className="doubt__a"><p><Pill level="good">Answered</Pill></p></div></li></ul>
              <p>What people ask themselves before they pay, whether the shop answers it, and the line to add if it does not.</p></article>
            <article className="stack"><Pill level="good">Always</Pill><h3>Proof for every claim</h3>
              <dl className="proof card card--flat"><div><dt>Looked for</dt><dd><span className="term">deliver</span><span className="term">shipping</span><span className="term">postage</span></dd></div><div><dt>Result</dt><dd>Not found on any of the 10 pages we read</dd></div></dl>
              <p>AI can get things wrong. So a program looks up every quote and searches for everything Claude says is missing. What does not hold is left out.</p></article>
          </div>
        </div>
      </section>

      <section className="section shelf" aria-labelledby="demo-h">
        <div className="frame">
          <span className="eyebrow">Three invented shops, each with something different wrong with it</span>
          <h2 id="demo-h" className="h1">Read a finished audit</h2>
          {sells && <p className="lead">Everything in them is open, so you see what a credit gets you.</p>}
          {demo.error && <Problem retry={demo.reload}>{demo.error}</Problem>}
          <ul className="rows home__rows" role="list">
            {demo.data?.stores.map((d) => {
              const last = lastOf(d.host), n = last ? last.issues ?? last.findings : 0;
              return (
                <li key={d.key}>
                  <div className="rows__item">
                    <div>
                      <h3 className="rows__title">{d.name}</h3>
                      <p className="rows__meta"><span>{d.tagline}</span>{last ? <Pill level={n > 6 ? 'high' : n > 0 ? 'mid' : 'good'}>{n} {n === 1 ? 'thing' : 'things'} to fix</Pill> : stores.data && <span className="waiting">Being read right now</span>}</p>
                      <p className="row home__go">
                        {last && <Link className="btn btn--small" href={`/i/${last.id}`}>Read the audit</Link>}
                        {session?.inside && <button className="btn btn--quiet btn--small" disabled={busy} onClick={() => void start(`http://${d.host}`)}>{last ? 'Audit again' : 'Audit it'}</button>}
                        {d.visit && <a className="btn btn--quiet btn--small" href={d.visit} target="_blank" rel="noreferrer">Visit the shop</a>}
                      </p>
                    </div>
                    {last?.score != null && <Score value={last.score} size="small" />}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="section ink-band" aria-labelledby="vs-h">
        <div className="frame">
          <div className="duel">
            <div className="side side--a"><p className="side__name">Your shop</p><p className="lead">Where you are ahead, mark by mark.</p></div>
            <p className="duel__vs" aria-hidden="true">vs</p>
            <div className="side side--b"><p className="side__name">Theirs</p><p className="lead">What they do that is worth copying.</p></div>
          </div>
          <div className="row row--between home__vs"><div><h2 id="vs-h">Put it next to a competitor</h2><p className="lead">Paste two shops and see where each one is ahead, and what is worth copying.</p></div><Link className="btn btn--hot btn--big" href="/versus">{sells ? 'See how it works' : 'Compare two shops'} <Arrow /></Link></div>
        </div>
      </section>

      {questions.length > 0 && (
        <section className="section" aria-labelledby="faq-h">
          <div className="frame grid">
            <div className="span-4"><span className="eyebrow">Before you paste a link</span><h2 id="faq-h">Fair questions</h2><p><Link href="/faq">All questions and answers</Link></p></div>
            <div className="faq span-8">{questions.map((q, i) => <details key={q.id} open={i === 0}><summary><Inline text={q.q} /></summary><p><Inline text={q.a} /></p></details>)}</div>
          </div>
        </section>
      )}

      {others.length > 0 && (
        <section className="section shelf" aria-labelledby="past-h">
          <div className="frame">
            <h2 id="past-h">{sells ? 'Shops you have checked' : 'Shops you have audited'}</h2>
            <Scroll><table className="table table--stack"><thead><tr><th>Shop</th><th className="num-col">Audits</th><th className="num-col">Score</th><th className="num-col">Things to fix</th><th>Last looked at</th></tr></thead>
              <tbody>{others.map((s) => <tr key={s.host}><th scope="row"><Link href={`/i/${s.runs[0].id}`}>{s.name}</Link><small>{s.host}</small></th><td className="num-col" data-label="Audits">{s.runs.length}</td><td className="num-col" data-label="Score">{s.runs[0].score ?? 'Measured only'}</td><td className="num-col" data-label="Things to fix">{s.runs[0].issues ?? s.runs[0].findings}</td><td data-label="Last looked at">{fmtTime(s.runs[0].started)}</td></tr>)}</tbody></table></Scroll>
          </div>
        </section>
      )}
    </Shell>
  );
}
