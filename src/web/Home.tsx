import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'wouter';
import type { Shot } from '../inspect/crawl.ts';
import { post, useApi } from './api.ts';
import { fmtMs, fmtTime, Problem, Shell, Ticks, useTitle } from './ui.tsx';

export interface StoreRow { host: string; name: string; demo: boolean; shot: Shot | null; runs: { id: string; started: number; findings: number; top: number; lcpMs: number | null }[] }
export interface DemoRow { key: string; host: string; name: string; brief: string; tagline: string; port: number; hero: string; repairs: string[]; installed: { section: string; slot: string }[] }

export function useInspect() {
  const [, go] = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return { busy, error, start: async (url: string) => {
    setBusy(true); setError('');
    try { go(`/i/${(await post<{ id: string }>('/api/inspections', { url })).id}`); } catch (e) { setError((e as Error).message); setBusy(false); }
  } };
}

/** A real result, from one of the practice shops, drawn to scale. */
function Sample() {
  return (
    <figure className="sample">
      <div className="sample__page"><img src="/sample.jpg" width={390} height={1480} alt="A sock shop's product page on a phone. The buy button is near the bottom, after three paragraphs of text." /><span className="sample__fold" style={{ top: `${(844 / 1480) * 100}%` }}>first screen ends</span><span className="sample__box" /></div>
      <div className="sample__tape" aria-hidden="true">{Array.from({ length: 27 }, (_, i) => <i key={i} className={i % 5 === 4 ? 'major' : ''} />)}<b>1.7 screens</b></div>
      <figcaption>How far a phone shopper scrolls to reach the buy button in a practice shop.</figcaption>
    </figure>
  );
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
    <Shell>
      <section className="start">
        <div className="start__top"><div>
        <h1>Measure a shop before you change it.</h1>
        <p className="lead">Paste a Shopify store. Storewright opens it like a shopper on a phone, marks what gets in the way of buying, and gives you the theme section that fixes it.</p>
        </div><Sample /></div>
        <form onSubmit={submit} className="pull" noValidate>
          <div className="pull__case">
            <label htmlFor="url">Store address</label>
            <input id="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yourshop.com" autoComplete="url" autoCapitalize="none" spellCheck={false} aria-describedby={error ? 'url-error' : 'url-note'} aria-invalid={!!error} />
            <button className="btn" disabled={busy}>{busy ? 'Starting…' : 'Inspect'}</button>
          </div>
          <div className="pull__tape"><Ticks length={2400} height={30} /></div>
          {error ? <p id="url-error" className="field-error" role="alert">{error}</p> : <p id="url-note" className="note">It reads four public pages, slowly, and respects robots.txt. Nothing is submitted, bought or changed.</p>}
        </form>
      </section>

      <section aria-labelledby="demo-h">
        <h2 id="demo-h">Three practice shops</h2>
        <p className="under">Invented shops that run on this computer, each with different faults planted in it. Inspect one, build a fix in the studio, install it, and inspect again.</p>
        {demo.error && <Problem retry={demo.reload}>{demo.error}</Problem>}
        <ul className="bench" role="list">
          {demo.data?.stores.map((d) => {
            const s = stores.data?.stores.find((x) => x.host === d.host), last = s?.runs[0];
            return (
              <li key={d.key}>
                <div className="bench__pic">{s?.shot ? <img src={`/shots/${s.shot.file}`} alt={`The home page of ${d.name}`} /> : <img src={d.hero} alt="" />}</div>
                <div className="bench__text">
                  <h3>{d.name}</h3>
                  <p>{d.brief}</p>
                  {last ? <p className="bench__last"><Link href={`/i/${last.id}`}>{last.findings} findings</Link>{last.lcpMs ? `, main picture on the product page after ${fmtMs(last.lcpMs)}` : ''}</p> : <p className="bench__last">{stores.data ? 'First inspection is running…' : ''}</p>}
                  <div className="row">
                    {last && <Link className="btn" href={`/i/${last.id}`}>Read the inspection</Link>}
                    <button className="btn quiet" disabled={busy} onClick={() => void start(`http://${d.host}`)}>{last ? 'Inspect again' : 'Inspect'}</button>
                    <a className="btn quiet" href={`http://localhost:${d.port}`} target="_blank" rel="noreferrer">Visit the shop</a>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {others.length > 0 && (
        <section aria-labelledby="past-h">
          <h2 id="past-h">Shops you have inspected</h2>
          <div className="scroll"><table className="list"><thead><tr><th>Shop</th><th className="n">Inspections</th><th className="n">Findings</th><th className="n">Main picture, product page</th><th>Last looked at</th></tr></thead>
            <tbody>{others.map((s) => <tr key={s.host}><td><Link href={`/i/${s.runs[0].id}`}>{s.name}</Link><small>{s.host}</small></td><td className="n">{s.runs.length}</td><td className="n">{s.runs[0].findings}</td><td className="n">{s.runs[0].lcpMs ? fmtMs(s.runs[0].lcpMs) : 'Not measured'}</td><td>{fmtTime(s.runs[0].started)}</td></tr>)}</tbody></table></div>
        </section>
      )}
    </Shell>
  );
}
