import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import type { Shot } from '../inspect/crawl.ts';
import { post, useApi } from './api.ts';
import { DownTicks, fmtMs, fmtTime, Problem, Shell, useTitle, Scroll } from './ui.tsx';

export interface StoreRow { host: string; name: string; demo: boolean; shot: Shot | null; runs: { id: string; started: number; findings: number; top: number; lcpMs: number | null }[] }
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

/** A practice shop's product page, scrolled the way a shopper has to scroll it, with the tape running alongside. */
const SHOT = { h: 1736, fold: 844, buy: [1358, 1406] };
function Probe() {
  const strip = useRef<HTMLDivElement>(null), tape = useRef<SVGSVGElement | null>(null), box = useRef<HTMLElement>(null);
  const [px, setPx] = useState(0), [done, setDone] = useState(false), [run, setRun] = useState(0);
  // A layout effect, so that leaving the page stops the animation before its elements are gone.
  useLayoutEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const el = box.current!, width = strip.current!.offsetWidth, scale = width / 390;
    // The readout hangs where the button comes to rest: that is the point the tape has reached.
    const rest = Math.min(el.clientHeight - 150, 480), end = SHOT.buy[1] * scale - rest;
    el.style.setProperty('--rest', `${rest}px`);
    const at = (t: number) => {
      const move = `translateY(${-end * t}px)`;
      strip.current!.style.transform = move; if (tape.current) tape.current.style.transform = move;
      setPx(Math.round((rest + end * t) / scale)); setDone(t === 1);
    };
    if (still) return at(1);
    let frame = 0, from = 0;
    at(0);
    const go = (now: number) => { from ||= now; const t = Math.min(1, Math.max(0, (now - from - 500) / 3200)); at(t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2); if (t < 1) frame = requestAnimationFrame(go); };
    frame = requestAnimationFrame(go);
    return () => cancelAnimationFrame(frame);
  }, [run]);
  return (
    <figure className={`probe ${done ? 'done' : ''}`} ref={box}>
      <figcaption className="sr">In a practice shop, the buy button on a phone is {SHOT.buy[1]} pixels down the page. That is 1.7 screens of scrolling.</figcaption>
      <div className="probe__phone"><div className="probe__strip" ref={strip}>
        <img src="/sample.jpg" width={390} height={SHOT.h} alt="A sock shop's product page on a phone. Three paragraphs of text come before the sizes and the buy button." />
        <div className="probe__fold" style={{ top: `${(SHOT.fold / SHOT.h) * 100}%` }}><span>First screen ends here</span></div>
        <div className="probe__found" style={{ top: `${(SHOT.buy[0] / SHOT.h) * 100}%`, height: `${((SHOT.buy[1] - SHOT.buy[0]) / SHOT.h) * 100}%` }} />
      </div></div>
      <Rule tape={tape} strip={strip} />
      <div className="probe__read" aria-hidden="true"><b>{px.toLocaleString('en-GB')} px</b><span>{done ? '1.7 screens to buy it' : `${(px / SHOT.fold).toFixed(1)} screens`}</span></div>
      <button type="button" className="replay" onClick={() => setRun(run + 1)} disabled={!done}>Measure again</button>
    </figure>
  );
}
function Rule({ tape, strip }: { tape: React.RefObject<SVGSVGElement | null>; strip: React.RefObject<HTMLDivElement | null> }) {
  const [w, setW] = useState(300);
  useEffect(() => setW(strip.current!.offsetWidth), [strip]);
  return <div className="probe__tape" ref={(el) => { tape.current = el?.querySelector('svg') ?? null; }}><DownTicks length={SHOT.h} width={52} height={SHOT.h * (w / 390)} /></div>;
}

export default function Home() {
  useTitle('Storewright');
  const stores = useApi<{ stores: StoreRow[] }>('/api/stores');
  const demo = useApi<{ stores: DemoRow[] }>('/api/demo');
  const { start, busy, error } = useInspect();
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
          <h1>Measure a shop before you change it.</h1>
          <p className="lead">Paste a Shopify store. Storewright opens it like a shopper on a phone, marks what gets in the way of buying, and gives you the theme section that fixes it.</p>
          <form onSubmit={submit} className="ask" noValidate>
            <label htmlFor="url">Store address</label>
            <div className="ask__box">
              <input id="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yourshop.com" autoComplete="url" autoCapitalize="none" spellCheck={false} aria-describedby={error ? 'url-error' : 'url-note'} aria-invalid={!!error} />
              <button className="btn" disabled={busy}>{busy ? 'Starting…' : 'Inspect'}</button>
            </div>
            {error ? <p id="url-error" className="field-error" role="alert">{error}</p> : <p id="url-note" className="note">Reads four public pages, slowly, and respects robots.txt. Nothing is submitted, bought or changed.</p>}
          </form>
        </div>
        <Probe />
      </div></section>
      <div className="page">

      <section aria-labelledby="demo-h">
        <h2 id="demo-h">Three practice shops</h2>
        <p className="under">Invented shops that run on this computer, each with different faults planted in it. Inspect one, build a fix, install it, and inspect again.</p>
        {demo.error && <Problem retry={demo.reload}>{demo.error}</Problem>}
        <ul className="shops" role="list">
          {demo.data?.stores.map((d) => {
            const s = stores.data?.stores.find((x) => x.host === d.host), last = s?.runs[0];
            return (
              <li key={d.key}>
                <div className="shops__pic">{s?.shot ? <img src={`/shots/${s.shot.file}`} alt={`The home page of ${d.name}`} /> : <img src={d.hero} alt="" />}</div>
                <div className="shops__text">
                  <h3>{d.name}</h3>
                  <p>{d.brief}</p>
                  {last ? <dl className="shops__stats"><div><dt>findings</dt><dd>{last.findings}</dd></div>{last.lcpMs != null && <div><dt>to the main picture</dt><dd>{fmtMs(last.lcpMs)}</dd></div>}</dl> : <p className="shops__wait">{stores.data ? 'First inspection is running…' : ''}</p>}
                  <div className="row">
                    {last && <Link className="btn" href={`/i/${last.id}`}>Read the inspection</Link>}
                    <button className="btn quiet" disabled={busy} onClick={() => void start(`http://${d.host}`)}>{last ? 'Inspect again' : 'Inspect'}</button>
                    {d.visit && <a className="btn quiet" href={d.visit} target="_blank" rel="noreferrer">Visit the shop</a>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="loop-h">
        <h2 id="loop-h">Find it, fix it, prove it</h2>
        <div className="loop">
          <article>
            <div className="loop__pic mat" aria-hidden="true"><ol className="mini paperlet"><li><span className="balloon">1</span>No word on delivery near the price</li><li><span className="balloon">2</span>Sizes are offered with no help choosing</li><li><span className="balloon">3</span>The buy button is a long way down</li></ol></div>
            <h3>38 checks, in order of use</h3><p>Every finding shows its evidence on the screenshot, says how it was scored, and tells you what to do.</p><Link href="/checks">See what is checked</Link>
          </article>
          <article>
            <div className="loop__pic mat" aria-hidden="true"><div className="paperlet deliver"><i>Add to cart</i><b>Order today</b><span>and it arrives Tuesday to Thursday</span></div></div>
            <h3>Ten sections that fix them</h3><p>Real Liquid, rendered as you change it, in the shop's own colours. Download it and add it to the theme.</p><Link href="/studio">Open the section studio</Link>
          </article>
          <article>
            <div className="loop__pic mat" aria-hidden="true"><svg viewBox="0 0 300 180"><path d="M0 8C50 20 90 52 150 62s90 8 150 12v62c-60-3-90-4-150-12S50 178 0 178z" fill="#ffc917" opacity=".34" /><path d="M0 96l30-10 30 14 30-6 30-3 30 4 30-2 30 8 30-3 30 4 30 3" fill="none" stroke="#ffc917" strokeWidth="4" strokeLinejoin="round" /><path d="M0 150h300" stroke="#fff" strokeWidth="2" strokeDasharray="6 6" /></svg></div>
            <h3>A test you can look at every day</h3><p>Show half the visitors the change. The result stays honest however often you check it.</p><Link href="/tests">Plan an A/B test</Link>
          </article>
        </div>
      </section>

      {others.length > 0 && (
        <section aria-labelledby="past-h">
          <h2 id="past-h">Shops you have inspected</h2>
          <Scroll><table className="list"><thead><tr><th>Shop</th><th className="n">Inspections</th><th className="n">Findings</th><th className="n">Main picture, product page</th><th>Last looked at</th></tr></thead>
            <tbody>{others.map((s) => <tr key={s.host}><td><Link href={`/i/${s.runs[0].id}`}>{s.name}</Link><small>{s.host}</small></td><td className="n">{s.runs.length}</td><td className="n">{s.runs[0].findings}</td><td className="n">{s.runs[0].lcpMs ? fmtMs(s.runs[0].lcpMs) : 'Not measured'}</td><td>{fmtTime(s.runs[0].started)}</td></tr>)}</tbody></table></Scroll>
        </section>
      )}
      </div>
    </Shell>
  );
}
