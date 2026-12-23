/** What Claude found, on paper: issues with their proof, rewrites, doubts and tests. */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'wouter';
import type { Inspection } from '../inspect/crawl.ts';
import type { Box, PageKind } from '../inspect/types.ts';
import { LENSES, type Audit, type Issue, type PageRef } from '../audit/types.ts';
import { CopyButton, fmtDate, pageName, Pill } from './ui.tsx';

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
const Unsure = ({ figures }: { figures: string[] }) => figures.length ? <p className="warn">We did not find {figures.join(' or ')} anywhere in the shop. Check it before you publish this.</p> : null;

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

export type Level = 'high' | 'mid' | 'low';
export type At = { page: PageKind; device: 'phone' | 'desktop' };
/** A place on one screenshot that belongs to a numbered fix. */
export type Region = { n: number; id: string; shot: string; box: Box; label: string; level: Level };
export const levelWord = { high: 'Fix first', mid: 'Worth fixing', low: 'Tidy up' } as const;
export const LevelPill = ({ level }: { level: Level }) => <Pill level={level === 'low' ? 'plain' : level}>{levelWord[level]}</Pill>;
const nClass = { high: 'n', mid: 'n n--mid', low: 'n n--plain' } as const;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The height of the screens the inspector opens pages on. */
const FOLD = { phone: 844, desktop: 900 };
const shortPage = { home: 'Home', collection: 'Collection', product: 'Product', cart: 'Cart' } as const;

/** Where a screenshot file is: which page, and on which screen. */
export function locate(x: Pick<Inspection, 'pages'>, file?: string | null): At | null {
  if (file) for (const p of x.pages) for (const d of ['phone', 'desktop'] as const) if (p[d]?.file === file) return { page: p.kind, device: d };
  return null;
}

/** The shop's own screenshot in a dark frame, with a numbered sticker on every place a fix talks about. */
export function Shot({ x, at, setAt, regions, active, onPick, reading, label }: { x: Pick<Inspection, 'pages'>; at: At; setAt: (a: At) => void; regions: Region[]; active: string | null; onPick: (id: string) => void; reading?: boolean; label: string }) {
  const view = useRef<HTMLDivElement>(null), file = useRef<string>(undefined);
  const kinds = x.pages.filter((p) => p.phone || p.desktop).map((p) => p.kind);
  const shot = x.pages.find((p) => p.kind === at.page)?.[at.device] ?? null;
  // One sticker a fix on each picture. Small places are laid over big ones, so both can be pressed.
  const here = shot ? regions.filter((r, i) => r.shot === shot.file && regions.findIndex((o) => o.id === r.id && o.shot === r.shot) === i).sort((p, q) => q.box.w * q.box.h - p.box.w * p.box.h) : [];
  // Two stickers in the same corner would hide each other, so the later one moves aside. Distances are in the pixels of the screen it is drawn on.
  const drawn = at.device === 'phone' ? 1 : 0.42, corners: { x: number; y: number }[] = [];
  const nudge = new Map([...here].sort((p, q) => p.n - q.n).map((r) => {
    const right = (r.box.x + r.box.w) * drawn, y = r.box.y * drawn; let k = 0;
    while (k < 6 && right - (k + 1) * 38 > 0 && corners.some((c) => Math.abs(c.x - (right - k * 38)) < 36 && Math.abs(c.y - y) < 30)) k++;
    corners.push({ x: right - k * 38, y });
    return [r.id, k];
  }));
  const on = here.some((r) => r.id === active) ? active : null;
  useEffect(() => {
    const el = view.current, mark = el?.querySelector<HTMLElement>('.mark[aria-pressed="true"]');
    if (!el) return;
    // A new picture without the open mark starts at its top, not where the last one was left.
    if (mark) el.scrollTo({ top: Math.max(0, mark.offsetTop - el.clientHeight / 3), behavior: calm() ? 'auto' : 'smooth' }); else if (file.current !== shot?.file) el.scrollTo({ top: 0, behavior: 'instant' });
    file.current = shot?.file;
  }, [on, shot?.file]);
  const name = `${pageName[at.page]} on a ${at.device}`;
  return (
    <figure className={`shot ${at.device === 'phone' ? 'shot--phone' : 'shot--desktop'} ${reading ? 'shot--reading' : ''}`.trim()} aria-label={label}>
      <div className="shot__tools">
        <div className="seg" role="group" aria-label="Page">{kinds.map((k) => <button key={k} type="button" aria-pressed={k === at.page} onClick={() => setAt({ ...at, page: k })}>{shortPage[k]}</button>)}</div>
        <div className="seg" role="group" aria-label="Screen">{(['phone', 'desktop'] as const).map((d) => <button key={d} type="button" aria-pressed={d === at.device} onClick={() => setAt({ ...at, device: d })}>{d === 'phone' ? 'Phone' : 'Desktop'}</button>)}</div>
      </div>
      {shot ? (
        <div className="shot__view" ref={view} tabIndex={0} role="group" aria-label={`${name}, scrolls`}>
          <div className="shot__page">
            <img key={shot.file} src={`/shots/${shot.file}`} width={shot.w} height={shot.h} alt={`${name}.`} />
            {shot.h > FOLD[at.device] + 60 && <div className="shot__fold" style={{ top: `${(FOLD[at.device] / shot.h) * 100}%` }} aria-hidden="true"><span>First screen ends</span></div>}
            {here.map((r) => {
              const w = Math.min(97, Math.max((r.box.w / shot.w) * 100, 3)), left = Math.min(98.5 - w, Math.max(1.5, (r.box.x / shot.w) * 100)), top = (r.box.y / shot.h) * 100, end = left + w / 2 > 50 && left > 20;
              const place = { '--x': left.toFixed(2), '--y': top.toFixed(2), '--w': w.toFixed(2), '--h': Math.min(100 - top, (r.box.h / shot.h) * 100).toFixed(2), '--nudge': nudge.get(r.id), '--room': (end ? left + w : 100 - left).toFixed(1) } as CSSProperties;
              return (
                <button key={r.id} type="button" className={`mark${r.box.y * drawn < 90 ? ' mark--under' : ''}${end ? ' mark--end' : ''}`} style={place} aria-pressed={r.id === on} onClick={() => onPick(r.id)}>
                  <span className="sr">Problem {r.n}: {r.label}</span><span className={`${nClass[r.level]} n--peel`} aria-hidden="true">{r.n}</span><span className="mark__label" aria-hidden="true">{r.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : <p className="shot__none">No screenshot of this page.</p>}
      <figcaption className="shot__foot"><span>{pageName[at.page]} · {at.device}</span><span>{here.length === 0 ? 'No marks here' : here.length === 1 ? '1 mark here' : `${here.length} marks here`}</span></figcaption>
    </figure>
  );
}

/** One thing to fix: its number, what it is, and under it the proof and what to do. Only the open one is written out. */
export function Fix({ id, n, level, title, meta, open, onOpen, children }: { id: string; n: number; level: Level; title: string; meta: string; open: boolean; onOpen: (open: boolean) => void; children: ReactNode }) {
  return (
    <li>
      <details className={`fix fix--${level}`} id={id} open={open} onToggle={(e) => { const now = e.currentTarget.open; if (now !== open) onOpen(now); }}>
        <summary><span className={nClass[level]} aria-hidden="true">{n}</span><div><h3 className="fix__title">{title}</h3><p className="fix__meta"><LevelPill level={level} /><span>{meta}</span></p></div></summary>
        {open && <div className="fix__body">{children}</div>}
      </details>
    </li>
  );
}

/** Which fix is open, and which screenshot shows it. Pressing a mark opens its fix; opening a fix shows its mark. */
export function useFixes<T extends { id: string }>(x: Pick<Inspection, 'pages'>, items: T[], shotOf: (t: T) => string | null | undefined, prefix: string) {
  const first = items.find((i) => shotOf(i)) ?? items[0];
  const kinds = x.pages.filter((p) => p.phone || p.desktop).map((p) => p.kind);
  const [open, setOpen] = useState<string | null>(first?.id ?? null);
  const [at, setAt] = useState<At>(locate(x, first && shotOf(first)) ?? { page: kinds[0] ?? 'home', device: 'phone' });
  const show = (id: string | null) => { setOpen(id); const item = items.find((i) => i.id === id), l = item && locate(x, shotOf(item)); if (l) setAt(l); };
  const pick = (id: string) => {
    show(id);
    requestAnimationFrame(() => document.getElementById(`${prefix}-${id}`)?.scrollIntoView({ block: matchMedia('(min-width: 1000px)').matches ? 'nearest' : 'start', behavior: calm() ? 'auto' : 'smooth' }));
  };
  return { open, at, setAt, show, pick };
}

export function Issues({ a, x, inside }: { a: Audit; x: Inspection; inside: boolean }) {
  const { open, at, setAt, show, pick } = useFixes(x, a.issues, (i) => i.mark?.shot, 'i');
  const regions: Region[] = a.issues.flatMap((i, n) => (i.mark ? [{ n: n + 1, id: i.id, shot: i.mark.shot, box: i.mark.box, label: i.mark.label, level: levelOf[i.impact] }] : []));
  const pages = x.read?.length ?? x.pages.length;
  return (
    <>
      <div className="report">
        <Shot x={x} at={at} setAt={setAt} regions={regions} active={open} onPick={pick} label="Screenshots with the issues marked" />
        <section aria-labelledby="issues-h">
          <h2 id="issues-h">{a.issues.length} {a.issues.length === 1 ? 'thing' : 'things'} to fix, most costly first</h2>
          <ol className="fixes" role="list">
            {a.issues.map((i, n) => (
              <Fix key={i.id} id={`i-${i.id}`} n={n + 1} level={levelOf[i.impact]} title={i.title} meta={`${pageLabel(i.page)} · ${effortWord(i.effort).toLowerCase()}`} open={open === i.id} onOpen={(now) => show(now ? i.id : null)}>
                <p className="fix__said">{i.what}</p>
                <p>{i.why}</p>
                <div className="todo"><h4>What to do</h4><p className="pre"><Gaps text={i.fix} /></p></div>
                <Proof i={i} x={x} pages={pages} />
                {i.certainty === 'low' && <p className="warn">Claude is not sure about this one. Look at it yourself first.</p>}
                <div className="row">{i.section && inside && <Link className="btn btn--small" href={`/studio/${i.section}?shop=${encodeURIComponent(x.host)}`}>Build the fix in the studio</Link>}<CopyButton className="btn btn--quiet btn--small" text={`${i.title}\n\n${i.what}\n${i.why}\n\nWhat to do: ${i.fix}`}>Copy for a colleague</CopyButton></div>
              </Fix>
            ))}
          </ol>
        </section>
      </div>
      <div className="rp-after cols-2">
        {a.strengths.length > 0 && <section aria-labelledby="keep-h"><h2 id="keep-h">Keep these</h2><ul className="keeps" role="list">{a.strengths.map((s) => <li key={s.title}><Pill level="good">Works</Pill><h3>{s.title}</h3>{s.quote && <blockquote className="quote">{s.quote}</blockquote>}<p>{s.detail} <small><PageLink p={s.page} /></small></p></li>)}</ul></section>}
        <Checked a={a} x={x} />
      </div>
    </>
  );
}

function Checked({ a, x }: { a: Audit; x: Inspection }) {
  const { claims, held, dropped } = a.checked, pages = x.read?.length ?? x.pages.length;
  return (
    <section className="checked" aria-labelledby="checked-h">
      <h2 id="checked-h">How we checked Claude</h2>
      <div className="checked__slip receipt">
        <dl className="lines"><div><dt>Claims made</dt><dd>{claims}</dd></div><div><dt>Looked up and true</dt><dd>{held}</dd></div><div><dt>Left out</dt><dd>{dropped.length}</dd></div><div><dt>Pages read</dt><dd>{pages}</dd></div></dl>
        <span className={`stamp ${dropped.length ? '' : 'stamp--good'}`.trim()} aria-hidden="true">Checked</span>
      </div>
      <p>Claude can be wrong. So a program looked up everything it quoted, and searched for everything it said was missing. <b>{held} of {claims} claims held up.</b> {dropped.length ? `${dropped.length} did not, and ${dropped.length === 1 ? 'was' : 'were'} left out.` : 'Nothing had to be left out.'}</p>
      {dropped.length > 0 && <details className="more"><summary>See what was left out</summary><ul>{dropped.map((d, i) => <li key={i}><b>{d.what}</b> {d.reason}</li>)}</ul></details>}
      <p>What costs you most, and how to fix it, is Claude's judgement. It is not a forecast of sales.</p>
      <details className="more"><summary>The {pages} pages Claude read</summary><ul className="pagelist" role="list">{(x.read ?? []).map((p) => <li key={p.n}><PageLink p={p} /><small>{p.words.toLocaleString('en-GB')} words</small></li>)}</ul>{!!x.left && <p className="note">{x.left} more pages were found and not read.</p>}</details>
      <p className="note">{a.saved ? `This example was written by Claude on ${fmtDate(a.at)} and saved. It went through the same checks as a live one.` : `Written on ${fmtDate(a.at)}.`}</p>
    </section>
  );
}

const texts = (n: number) => (n === 1 ? '1 text' : `${n} texts`);
export const Rewrites = ({ a }: { a: Audit }) => (
  <section className="rp-part" aria-labelledby="rw-h">
    <h2 id="rw-h">{texts(a.rewrites.length)}, rewritten from what is true about the shop</h2>
    <p className="lead">Paste them in as they are. A <mark className="gap">[gap]</mark> is something only you know.</p>
    <ol className="swaps" role="list">{a.rewrites.map((r, i) => (
      <li key={i} className="swap">
        <span className="swap__where">{r.place} · <PageLink p={r.page} /></span>
        <p className="swap__old"><span className="sr">Now: </span>{r.before}</p>
        <p className="swap__new pre"><span className="sr">Instead: </span><Gaps text={r.after} /></p>
        <p className="swap__why">{r.why}</p>
        <Unsure figures={r.unsure} />
        <div className="row"><CopyButton text={r.after} className="btn btn--small">Copy the new text</CopyButton></div>
      </li>))}</ol>
    {a.rewrites.length === 0 && <p className="empty">Claude did not suggest new words.</p>}
  </section>
);

const state = { answered: ['good', 'Answered'], 'hard to find': ['mid', 'Hard to find'], 'not answered': ['high', 'Not answered'] } as const;
export function Doubts({ a }: { a: Audit }) {
  const order = ['not answered', 'hard to find', 'answered'] as const, sorted = [...a.doubts].sort((p, q) => order.indexOf(p.answer) - order.indexOf(q.answer));
  return (
    <section className="rp-part" aria-labelledby="db-h">
      <h2 id="db-h">{a.doubts.length} {a.doubts.length === 1 ? 'thing a buyer asks' : 'things a buyer asks'} before paying</h2>
      <p className="lead">{order.map((o) => `${a.doubts.filter((d) => d.answer === o).length} ${o}`).join(', ')}.</p>
      <ul className="doubts" role="list">{sorted.map((d) => (
        <li key={d.question} className={`doubt doubt--${state[d.answer][0]}`}>
          <p className="doubt__q">{d.question}</p>
          <div className="doubt__a">
            <p><Pill level={state[d.answer][0]}>{state[d.answer][1]}</Pill></p>
            {d.quote && d.page && <p><q>{d.quote}</q> <small><PageLink p={d.page} /></small></p>}
            {d.say && <div className="say"><p><span className="micro">{d.answer === 'hard to find' ? 'Say it where they ask' : 'Add'}</span><Gaps text={d.say} /></p><CopyButton text={d.say} className="btn btn--quiet btn--small" /></div>}
            <Unsure figures={d.unsure} />
          </div>
        </li>))}</ul>
      {a.doubts.length === 0 && <p className="empty">Claude found no open questions.</p>}
    </section>
  );
}

export const TestIdeas = ({ a, inside }: { a: Audit; inside: boolean }) => (
  <section className="rp-part" aria-labelledby="ti-h">
    <h2 id="ti-h">{a.tests.length} {a.tests.length === 1 ? 'idea' : 'ideas'} worth testing instead of guessing</h2>
    <p className="lead">Changes that could go either way. Everything else in this audit is safe to just do.</p>
    <ul className="rows" role="list">{a.tests.map((t) => (
      <li key={t.name}><div className="rows__item idea">
        <div>
          <h3 className="rows__title">{t.name}</h3>
          <p className="idea__why">{t.because}</p>
          <dl className="proof"><div><dt>A</dt><dd>The page as it is now</dd></div><div><dt>B</dt><dd>{t.change}</dd></div><div><dt>Should happen</dt><dd>{t.expect}</dd></div></dl>
          <p className="rows__meta"><Pill level="info">Count: visitors who {t.measure === 'cart' ? 'add something to the cart' : 'order'}</Pill></p>
        </div>
        {inside && <Link className="btn btn--small" href={`/tests?${new URLSearchParams({ name: t.name, goal: t.measure, ...(t.section ? { section: t.section } : {}) })}`}>Plan this test</Link>}
      </div></li>))}</ul>
    {a.tests.length === 0 && <p className="empty">Nothing here is uncertain enough to test.</p>}
  </section>
);

/** What a paid part looks like, shown with a made-up shop to somebody who has not opened theirs. */
export function Specimen({ part, children }: { part: 'words' | 'doubts' | 'tests' | 'ask'; children: ReactNode }) {
  const title = { words: 'New words, written from what is true about your shop', doubts: 'What a buyer asks before paying', tests: 'Ideas worth testing instead of guessing', ask: 'Ask about your shop' }[part];
  return (
    <section className="rp-part specimen" aria-labelledby="specimen-h">
      <h2 id="specimen-h">{title}</h2>
      <p className="lead">This part comes with a credit. Below is how it looks for a sock shop we made up.</p>
      <div className="specimen__it">
        <span className="sticker sticker--sky specimen__flag">Example</span>
        {part === 'words' && <div className="swap"><span className="swap__where">Product page · under the description</span><p className="swap__old">If a pair ever lets you down, we want to hear about it.</p><p className="swap__new">Get a hole in the first year and we send you a new pair. Keep the old one.</p><p className="swap__why">The promise is already on the About page. Here it is where the buying happens.</p></div>}
        {part === 'doubts' && <ul className="doubts" role="list">
          <li className="doubt doubt--high"><p className="doubt__q">I wear a US 9. Which size is that?</p><div className="doubt__a"><p><Pill level="high">Not answered</Pill></p><p>No page gives US sizes. Add them to the size buttons.</p></div></li>
          <li className="doubt doubt--good"><p className="doubt__q">Do the colours fade?</p><div className="doubt__a"><p><Pill level="good">Answered</Pill></p><p>On the product page: <q>dyed before knitting, wash at 40</q>.</p></div></li>
        </ul>}
        {part === 'tests' && <ul className="rows" role="list"><li><div className="rows__item"><div><p className="rows__title">Delivery line under the button</p><p className="rows__meta"><span>A: nothing · B: “Delivery $4, 3 days”</span><Pill level="info">Count: orders</Pill></p></div></div></li></ul>}
        {part === 'ask' && <ol className="chat" role="list"><li className="chat__msg chat__msg--me"><p>Which one fix would you do today?</p></li><li className="chat__msg"><p>The delivery line under the button. It takes an hour, it is on every product page, and it removes the reason people go to the checkout just to look.</p></li></ol>}
      </div>
      <div className="locked">{children}</div>
    </section>
  );
}

export const Lenses = ({ a }: { a: Audit }) => (
  <dl className="lenses">{a.lenses.map((l) => <div key={l.lens}><dt>{LENSES[l.lens].name}</dt><dd><b>{l.score}</b><span className="lenses__bar" aria-hidden="true"><i style={{ width: `${l.score * 10}%` }} /></span><span>{l.reason}</span></dd></div>)}</dl>
);
