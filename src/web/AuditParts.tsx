/** What Claude found, on paper: issues with their proof, rewrites, doubts and tests. */
import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import type { Inspection } from '../inspect/crawl.ts';
import type { PageKind } from '../inspect/types.ts';
import { LENSES, type Audit, type Issue, type PageRef } from '../audit/types.ts';
import { Drawing } from './Report.tsx';
import { CopyButton, fmtDate, pageName } from './ui.tsx';

const words = (s: string) => { const t = decodeURIComponent(s).replace(/[-_]+/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
const special: Partial<Record<PageRef['kind'], string>> = { ...pageName, delivery: 'Delivery page', returns: 'Returns page', questions: 'Questions page', sizing: 'Size guide', about: 'About page', contact: 'Contact page' };
/** The first four pages have fixed names. The rest are known by their address, because many shops give every page the same title. */
export function pageLabel(p: PageRef): string {
  const last = new URL(p.url).pathname.split('/').filter(Boolean).at(-1) ?? '';
  let name = last; try { name = words(last.replace(/-\d$/, '')); } catch { /* an odd address stays as it is */ }
  const title = p.title.split(/ [|–—-] /)[0].trim();
  if (title.toLowerCase().replace(/\W+/g, '') === last.toLowerCase().replace(/\W+/g, '')) name = title;
  return p.n <= 4 || !['product', 'collection', 'article', 'page'].includes(p.kind) ? special[p.kind] ?? name : name;
}
export const effortWord = (e: Issue['effort']) => (e === 'minutes' ? 'Takes minutes' : `Takes about ${e}`);
const levelOf = { high: 'high', medium: 'mid', low: 'low' } as const;
export const impactWord = { high: 'Fix first', medium: 'Worth fixing', low: 'Tidy up' } as const;
const PageLink = ({ p }: { p: PageRef }) => <a href={p.url} target="_blank" rel="noreferrer noopener">{pageLabel(p)}</a>;
/** [Square brackets] are for the owner to fill in, so they stand out. */
export const Gaps = ({ text }: { text: string }) => <>{text.split(/(\[[^\]]+\])/).map((s, i) => (i % 2 ? <mark key={i} className="gap">{s}</mark> : s))}</>;
const Unsure = ({ figures }: { figures: string[] }) => figures.length ? <p className="unsure">We did not find {figures.join(' or ')} anywhere in the shop. Check it before you publish this.</p> : null;

export function Proof({ i, x, pages, plain }: { i: Issue; x: Pick<Inspection, 'findings'>; pages: number; plain?: boolean }) {
  const f = x.findings.find((y) => y.id === i.check);
  const where = plain ? pageLabel(i.page) : <PageLink p={i.page} />;
  return (
    <dl className="proof">
      {i.quote && <div><dt>On the page</dt><dd><q>{i.quote}</q> <small>{where}</small></dd></div>}
      {i.missing.length > 0 && <div><dt>Looked for</dt><dd>{i.missing.map((m) => <span key={m} className="term">{m}</span>)} <small>Not found {i.missingFrom === 'shop' ? `on any of the ${pages} pages we read` : <>on this page: {where}</>}</small></dd></div>}
      {i.seen && <div><dt>In the picture</dt><dd>{i.seen}</dd></div>}
      {f && <div><dt>Measured</dt><dd>{f.summary}</dd></div>}
    </dl>
  );
}

export function Issues({ a, x, inside }: { a: Audit; x: Inspection; inside: boolean }) {
  const kinds = x.pages.filter((p) => p.phone || p.desktop).map((p) => p.kind);
  const first = a.issues.find((i) => i.mark) ?? a.issues[0];
  const locate = (i?: Issue) => { for (const p of x.pages) for (const d of ['phone', 'desktop'] as const) if (i?.mark && p[d]?.file === i.mark.shot) return { page: p.kind, device: d }; return null; };
  const [open, setOpen] = useState<string | null>(first?.id ?? null);
  const [at, setAt] = useState<{ page: PageKind; device: 'phone' | 'desktop' }>(locate(first) ?? { page: kinds[0] ?? 'home', device: 'phone' });
  const shot = x.pages.find((p) => p.kind === at.page)?.[at.device];
  const file = shot?.file, regions = useMemo(() => a.issues.flatMap((i, n) => (i.mark && i.mark.shot === file ? [{ n: n + 1, id: i.id, box: i.mark.box, label: i.mark.label }] : [])), [a, file]);
  const show = (i: Issue, scroll = false) => {
    setOpen(open === i.id && !scroll ? null : i.id);
    const l = locate(i); if (l) setAt(l);
    if (scroll) requestAnimationFrame(() => document.getElementById(`i-${i.id}`)?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  };
  return (
    <>
      <div className="inspect">
        <section className="sheet mat" aria-label="Screenshots with the issues marked">
          <div className="sheet__tools">
            <div className="tabs" role="group" aria-label="Page">{kinds.map((k) => <button key={k} aria-pressed={k === at.page} onClick={() => setAt({ ...at, page: k })}>{{ home: 'Home', collection: 'Collection', product: 'Product', cart: 'Cart' }[k]}</button>)}</div>
            <div className="tabs" role="group" aria-label="Device">{(['phone', 'desktop'] as const).map((d) => <button key={d} aria-pressed={d === at.device} onClick={() => setAt({ ...at, device: d })}>{d === 'phone' ? 'Phone' : 'Desktop'}</button>)}</div>
          </div>
          {shot ? <Drawing file={shot.file} w={shot.w} h={shot.h} device={at.device} regions={regions} active={open} onPick={(id) => { const i = a.issues.find((y) => y.id === id); if (i) show(i, true); }} alt={`${pageName[at.page]} on a ${at.device}`} /> : <p className="empty pad">No screenshot of this page.</p>}
        </section>
        <section className="findings" aria-labelledby="issues-h">
          <h2 id="issues-h">{a.issues.length} {a.issues.length === 1 ? 'thing' : 'things'} to fix, most costly first</h2>
          <ol className="flist">
            {a.issues.map((i, n) => (
              <li key={i.id} id={`i-${i.id}`} className={`f f--${levelOf[i.impact]}`}>
                <h3><button aria-expanded={open === i.id} onClick={() => show(i)}>
                  <span className="balloon" aria-hidden="true">{n + 1}</span>
                  <span className="f__title">{i.title}<small>{pageLabel(i.page)}. {effortWord(i.effort)}</small></span>
                  <span className="f__level"><span className={`pill pill--${levelOf[i.impact]}`}>{impactWord[i.impact]}</span></span>
                </button></h3>
                {open === i.id && <div className="f__body">
                  <p className="f__summary">{i.what}</p>
                  <p>{i.why}</p>
                  <div className="do"><h4>What to do</h4><p className="lines"><Gaps text={i.fix} /></p></div>
                  <Proof i={i} x={x} pages={x.read?.length ?? x.pages.length} />
                  <div className="row"><CopyButton text={`${i.title}\n\n${i.what}\n${i.why}\n\nWhat to do: ${i.fix}`}>Copy for a colleague</CopyButton>{i.section && inside && <Link className="btn" href={`/studio/${i.section}?shop=${encodeURIComponent(x.host)}`}>Build the fix in the studio</Link>}</div>
                  {i.certainty === 'low' && <p className="note">Claude is not sure about this one. Look at it yourself first.</p>}
                </div>}
              </li>
            ))}
          </ol>
        </section>
      </div>
      <div className="twocol">
        {a.strengths.length > 0 && <section className="sheet-card"><h2>Keep these</h2><ul className="keep" role="list">{a.strengths.map((s) => <li key={s.title}><b>{s.title}</b>{s.quote && <q>{s.quote}</q>}<span>{s.detail}</span> <small><PageLink p={s.page} /></small></li>)}</ul></section>}
        <Checked a={a} x={x} />
      </div>
    </>
  );
}

function Checked({ a, x }: { a: Audit; x: Inspection }) {
  const { claims, held, dropped } = a.checked;
  return (
    <section className="sheet-card">
      <h2>How we checked Claude</h2>
      <p>Claude can be wrong. So a program looked up everything it quoted, and searched for everything it said was missing. <b>{held} of {claims} claims held up.</b> {dropped.length ? `${dropped.length} did not, and ${dropped.length === 1 ? 'was' : 'were'} left out.` : 'Nothing had to be left out.'}</p>
      {dropped.length > 0 && <details><summary>See what was left out</summary><ul className="dropped">{dropped.map((d, i) => <li key={i}><b>{d.what}</b> {d.reason}</li>)}</ul></details>}
      <p>What costs you most, and how to fix it, is Claude's judgement. It is not a forecast of sales.</p>
      <details><summary>The {x.read?.length ?? x.pages.length} pages Claude read</summary><ul className="pages" role="list">{(x.read ?? []).map((p) => <li key={p.n}><PageLink p={p} /><small>{p.words.toLocaleString('en-GB')} words</small></li>)}</ul>{!!x.left && <p className="note">{x.left} more pages were found and not read.</p>}</details>
      <p className="note">{a.saved ? `This example was written by Claude on ${fmtDate(a.at)} and saved. It went through the same checks as a live one.` : `Written on ${fmtDate(a.at)}.`}</p>
    </section>
  );
}

export const Rewrites = ({ a }: { a: Audit }) => (
  <section aria-labelledby="rw-h">
    <h2 id="rw-h">Words to paste in</h2>
    <p className="under">Written from facts we found in the shop. A <mark className="gap">[gap]</mark> is something only you know.</p>
    <ol className="rewrites" role="list">{a.rewrites.map((r, i) => (
      <li key={i} className="sheet-card">
        <header><h3>{r.place}</h3><small><PageLink p={r.page} /></small></header>
        <div className="swap"><div><h4>Now</h4><p>{r.before}</p></div><div><h4>Instead</h4><p className="lines"><Gaps text={r.after} /></p></div></div>
        <Unsure figures={r.unsure} />
        <footer><p>{r.why}</p><CopyButton text={r.after} className="btn">Copy the new text</CopyButton></footer>
      </li>))}</ol>
    {a.rewrites.length === 0 && <p className="empty">Claude did not suggest new words.</p>}
  </section>
);

const state = { answered: ['good', 'Answered'], 'hard to find': ['mid', 'Hard to find'], 'not answered': ['high', 'Not answered'] } as const;
export function Doubts({ a }: { a: Audit }) {
  const order = ['not answered', 'hard to find', 'answered'] as const, sorted = [...a.doubts].sort((p, q) => order.indexOf(p.answer) - order.indexOf(q.answer));
  return (
    <section aria-labelledby="db-h">
      <h2 id="db-h">What shoppers ask themselves before they pay</h2>
      <p className="under">{order.map((o) => `${a.doubts.filter((d) => d.answer === o).length} ${o}`).join(', ')}.</p>
      <ul className="doubts" role="list">{sorted.map((d) => (
        <li key={d.question} className="sheet-card">
          <span className={`pill pill--${state[d.answer][0]}`}>{state[d.answer][1]}</span>
          <h3>{d.question}</h3>
          {d.quote && d.page && <p><q>{d.quote}</q> <small><PageLink p={d.page} /></small></p>}
          {d.say && <div className="say"><p><small>{d.answer === 'hard to find' ? 'Say it where they ask' : 'Add'}</small><Gaps text={d.say} /></p><CopyButton text={d.say} className="btn quiet small" /></div>}
          <Unsure figures={d.unsure} />
        </li>))}</ul>
    </section>
  );
}

export const TestIdeas = ({ a, inside }: { a: Audit; inside: boolean }) => (
  <section aria-labelledby="ti-h">
    <h2 id="ti-h">Worth testing</h2>
    <p className="under">Changes that could go either way. Everything else in this audit is safe to just do.</p>
    <ul className="ideas" role="list">{a.tests.map((t) => (
      <li key={t.name} className="sheet-card">
        <h3>{t.name}</h3>
        <p>{t.because}</p>
        <dl><div><dt>Change</dt><dd>{t.change}</dd></div><div><dt>What should happen</dt><dd>{t.expect}</dd></div><div><dt>Count</dt><dd>Visitors who {t.measure === 'cart' ? 'add something to the cart' : 'order'}</dd></div></dl>
        {inside && <Link className="btn quiet" href={`/tests?${new URLSearchParams({ name: t.name, goal: t.measure, ...(t.section ? { section: t.section } : {}) })}`}>Plan this test</Link>}
      </li>))}</ul>
    {a.tests.length === 0 && <p className="empty">Nothing here is uncertain enough to test.</p>}
  </section>
);

export const Lenses = ({ a }: { a: Audit }) => (
  <dl className="lenses">{a.lenses.map((l) => <div key={l.lens}><dt>{LENSES[l.lens].name}</dt><dd><b>{l.score}</b><span className="lenses__bar" aria-hidden="true"><i style={{ width: `${l.score * 10}%` }} /></span><span>{l.reason}</span></dd></div>)}</dl>
);
