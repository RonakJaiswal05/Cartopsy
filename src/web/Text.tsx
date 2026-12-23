/**
 * A public text page: how it works, privacy, terms, refunds, contact, and the questions (Faq.tsx).
 * The words are not here. They live in src/server/site/content.ts, and the server has already written
 * them into the page, as HTML for readers without scripts and as data next to it. This draws the same
 * blocks with the same markup, so what a crawler reads and what a person sees cannot drift apart.
 * Plain structure on purpose: the look is the design's business (text.css holds only what reading needs).
 */
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { BRAND } from '../brand.ts';
import { pieces, type Block, type Page } from '../server/site/content.ts';
import { Problem, Shell, Waiting } from './ui.tsx';
import './text.css';

export type TextSlug = 'how-it-works' | 'faq' | 'privacy' | 'terms' | 'refunds' | 'contact';
const MORE: [href: string, text: string][] = [['/how-it-works', 'How it works'], ['/faq', 'Questions and answers'], ['/privacy', 'Privacy'], ['/terms', 'Terms'], ['/refunds', 'Refunds'], ['/contact', 'Contact']];

/** The page the server sent along, read once before the first paint, so the words are there at once. */
const known = new Map<string, Page>();
try { const sent = document.getElementById('site-page')?.textContent; if (sent) { const p = JSON.parse(sent) as Page; known.set(p.slug, p); } } catch { /* then it is fetched like any other */ }

export function usePage(slug: TextSlug) {
  const [state, set] = useState<{ slug: string; page?: Page; error?: string }>({ slug, page: known.get(slug) });
  const now = state.slug === slug ? state : { slug, page: known.get(slug) };
  useEffect(() => {
    if (known.has(slug)) return;
    let gone = false;
    fetch(`/site/${slug}.json`).then((r) => (r.ok ? (r.json() as Promise<Page>) : Promise.reject(new Error('This page could not be loaded.')))).then((page) => { known.set(slug, page); if (!gone) set({ slug, page }); }, (e: Error) => { if (!gone) set({ slug, error: e.message || 'This page could not be loaded.' }); });
    return () => { gone = true; };
  }, [slug]);
  return now;
}

/** Our own pages change without a reload. A place on a page, a file or a letter is an ordinary link. */
const Anchor = ({ href, children }: { href: string; children: ReactNode }) => (/^\/[\w/-]*$/.test(href) ? <Link href={href}>{children}</Link> : /^(\/(?!\/)|#|mailto:)/.test(href) ? <a href={href}>{children}</a> : <>{children}</>);
export const Inline = ({ text }: { text: string }) => <>{pieces(text).map((p, i) => (typeof p === 'string' ? <Fragment key={i}>{p}</Fragment> : 'a' in p ? <Anchor key={i} href={p.a}>{p.text}</Anchor> : 'b' in p ? <strong key={i}>{p.b}</strong> : 'code' in p ? <code key={i}>{p.code}</code> : <mark key={i} className="gap">[{p.gap}]</mark>))}</>;

export function Blocks({ blocks }: { blocks: Block[] }) {
  return <>{blocks.map((b, i) => {
    switch (b.t) {
      case 'h2': return <h2 key={i} id={b.id}><Inline text={b.text} /></h2>;
      case 'h3': return <h3 key={i} id={b.id}><Inline text={b.text} /></h3>;
      case 'p': return <p key={i}><Inline text={b.text} /></p>;
      case 'note': return <p key={i} className="note" role="note"><Inline text={b.text} /></p>;
      case 'ul': return <ul key={i}>{b.items.map((x, n) => <li key={n}><Inline text={x} /></li>)}</ul>;
      case 'ol': return <ol key={i}>{b.items.map((x, n) => <li key={n}><Inline text={x} /></li>)}</ol>;
      case 'dl': return <dl key={i}>{b.items.map(([term, meaning], n) => <div key={n}><dt><Inline text={term} /></dt><dd><Inline text={meaning} /></dd></div>)}</dl>;
      case 'steps': return <ol key={i} className="steps">{b.items.map((s, n) => <li key={n}><h3><Inline text={s.name} /></h3><p><Inline text={s.text} /></p></li>)}</ol>;
      case 'qa': return <div key={i} className="qa">{b.items.map((x) => <section key={x.id} id={x.id}><h3><Inline text={x.q} /></h3><p><Inline text={x.a} /></p></section>)}</div>;
      case 'table': return <div key={i} className="scroll"><table><caption><Inline text={b.caption} /></caption><thead><tr>{b.head.map((h, n) => (h ? <th key={n} scope="col"><Inline text={h} /></th> : <td key={n} />))}</tr></thead><tbody>{b.rows.map((r, n) => <tr key={n}>{r.map((c, k) => (k ? <td key={k}><Inline text={c} /></td> : <th key={k} scope="row"><Inline text={c} /></th>))}</tr>)}</tbody></table></div>;
    }
  })}</>;
}

/** After moving here inside the app, the tab and what a share button reads should name this page, as the server does on a fresh load. */
function useHead(page?: Page) {
  useEffect(() => {
    if (!page) return;
    document.title = `${page.title} | ${BRAND.name}`;
    document.querySelector('meta[name="description"]')?.setAttribute('content', page.description);
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', location.origin + page.path);
    const at = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (at) at.scrollIntoView();
  }, [page]);
}

export default function Text({ slug, className = '' }: { slug: TextSlug; className?: string }) {
  const { page, error } = usePage(slug);
  useHead(page);
  return (
    <Shell>
      {error ? <Problem>{error}</Problem> : !page ? <Waiting /> : (
        <article className={`text ${className}`.trim()}>
          <header><h1><Inline text={page.h1} /></h1>{page.lead && <p className="lead"><Inline text={page.lead} /></p>}</header>
          <Blocks blocks={page.blocks} />
        </article>
      )}
      <nav className="text-more" aria-label="About this site">{MORE.filter(([href]) => href !== `/${slug}`).map(([href, text]) => <Link key={href} href={href}>{text}</Link>)}</nav>
    </Shell>
  );
}
