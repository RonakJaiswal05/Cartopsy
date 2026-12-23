import { BRAND } from '../brand.ts';
import type { Feature } from '../plans/types.ts';
import { post, useApi } from './api.ts';
import { STATIC } from './static.ts';
import { credits, useWallet } from './wallet.ts';
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';

export const fmtBytes = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);
export const fmtMs = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`);
export const fmtDate = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
export const fmtTime = (t: number) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const pct = (n: number, d = 1) => `${(n * 100).toFixed(d)}%`.replace('-', '−');
export const num = (n: number) => Math.round(n).toLocaleString('en-GB');
export const pageName = { home: 'Home page', collection: 'Collection page', product: 'Product page', cart: 'Cart' } as const;

/** A wide table on a narrow screen. It takes keyboard focus only while there is something to scroll to. */
export function Scroll({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const el = ref.current!, look = () => setWide(el.scrollWidth > el.clientWidth + 1);
    const watch = new ResizeObserver(look);
    watch.observe(el);
    if (el.firstElementChild) watch.observe(el.firstElementChild);
    return () => watch.disconnect();
  }, []);
  return <div className="scroll" ref={ref} {...(wide ? { tabIndex: 0, role: 'group', 'aria-label': 'Table, scrolls sideways' } : {})}>{children}</div>;
}

export interface Session { needed: boolean; inside: boolean; public: boolean; claude: boolean; /** Visitors get the free checks here, and the rest for a credit. */ plans?: boolean }
export const useSession = () => useApi<Session>('/api/session').data;
/** What this browser may use. The server decides; this only keeps doors that would not open off the screen. */
export function useAccess() {
  const session = useSession(), { wallet, error } = useWallet(!!session?.plans), inside = !!session?.inside;
  const can = (f: Feature) => inside || !!wallet?.features?.includes(f);
  return { session, wallet, inside, can, ready: !!session && (inside || !session.plans || wallet !== undefined || !!error), sells: !!session?.plans && !inside };
}

/** The mark: a price sticker with a peeled corner and a 1 on it. Its colours are tokens, set in shell.css. */
export const Logo = () => <svg className="brand__mark" viewBox="0 0 64 64" width="34" height="34" aria-hidden="true"><g transform="rotate(-8 32 32)" strokeWidth="4" strokeLinejoin="round"><path className="brand__tag" d="M11 7h42a5 5 0 0 1 5 5v27L41 57H11a5 5 0 0 1-5-5V12a5 5 0 0 1 5-5z" /><path className="brand__peel" d="M58 39H46a5 5 0 0 0-5 5v13z" /><path className="brand__one" d="M24 23l10-7h6v30h-9V28l-7 3z" /></g></svg>;
/** The arrow at the end of a button that leads somewhere. */
export const Arrow = () => <span className="btn__arrow" aria-hidden="true" />;
/** A level, as its word on a small sticker. The word carries the meaning. */
export const Pill = ({ level = 'plain', children }: { level?: 'high' | 'mid' | 'good' | 'info' | 'paid' | 'plain'; children: ReactNode }) => <span className={`pill pill--${level}`}>{children}</span>;
export const scoreLevel = (n: number | null | undefined) => (n == null ? 'none' : n < 50 ? 'low' : n < 75 ? 'mid' : 'good');
/** The score burst. `size` is small (in a row), nothing (the report head) or huge. */
export const Score = ({ value, size, of }: { value: number | null | undefined; size?: 'small' | 'huge'; of?: boolean }) => <span className={`score score--${scoreLevel(value)} ${size ? `score--${size}` : ''}`.trim()}><b>{value ?? '…'}</b>{of ? <small>out of 100</small> : value != null && <span className="sr"> out of 100</span>}</span>;
/** Bars drawn from a text by fx.js. Decoration unless it is given a label. */
export const Barcode = ({ text, label }: { text: string; label?: string }) => <span className="barcode" data-barcode={text} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} />;

const FOOT: [title: string, links: [href: string, text: string][]][] = [
  ['Product', [['/', 'Audit a shop'], ['/versus', 'Compare two shops'], ['/checks', 'What is checked'], ['/plans', 'Prices']]],
  ['Help', [['/how-it-works', 'How it works'], ['/faq', 'Questions and answers'], ['/contact', 'Contact']]],
  ['Small print', [['/privacy', 'Privacy'], ['/terms', 'Terms'], ['/refunds', 'Refunds']]],
];

/** Only in the demo without a server (static.ts). */
const DemoNote = () => <aside className="frame" aria-label="About this demo"><p className="note" style={{ margin: 'var(--s3) 0 0' }}><b>Read-only demo.</b> Three practice shops, saved as files on GitHub. Checking your own shop needs the full version.</p></aside>;

/**
 * Every page: the bar, main#main and the footer.
 * `band` is the opening of a page: it becomes header.opener inside the frame. Children go into a frame under it.
 * `wide` makes both frames wide. `bare` leaves the framing of the children to the page itself. `cta={false}` leaves the footer's button out.
 */
export function Shell({ children, band, bandClass = '', wide, bare, cta = true }: { children?: ReactNode; band?: ReactNode; bandClass?: string; wide?: boolean; bare?: boolean; cta?: boolean }) {
  const [path] = useLocation();
  const { session, wallet, can, inside } = useAccess(), visitor = !!session && !inside;
  const [open, setOpen] = useState(false), menu = useRef<HTMLButtonElement>(null);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); menu.current?.focus(); } };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [open]);
  const item = (href: string, text: string, match: RegExp) => <Link href={href} aria-current={match.test(path) ? 'page' : undefined}>{text}</Link>;
  const frame = wide ? 'frame frame--wide' : 'frame';
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="bar" data-open={open || undefined}>
        <Link href="/" className="brand"><Logo />{BRAND.name}</Link>
        <nav id="bar-nav" aria-label="Main" onClick={(e) => { if ((e.target as Element).closest('a')) setOpen(false); }}>
          {item('/', 'Audit', /^\/($|i\/|compare)/)}{item('/versus', 'Compare', /^\/versus/)}{(!visitor || can('studio')) && item('/studio', 'Studio', /^\/studio/)}{(!visitor || can('tests')) && item('/tests', 'A/B tests', /^\/tests/)}{can('clients') && item('/clients', 'Clients', /^\/clients/)}{(inside || !!wallet?.watches) && item('/watching', 'Watching', /^\/watching/)}{item('/checks', 'Checks', /^\/checks/)}{(session?.plans || inside) && item('/plans', 'Plans', /^\/plans/)}{inside && item('/sales', 'Sales', /^\/sales/)}
          {visitor && !STATIC && <a className="bar__out" href="/login">{session.plans ? 'Owner log in' : 'Log in'}</a>}{session?.needed && session.inside && <button className="bar__out" onClick={() => void post('/api/logout').then(() => location.assign(session.public ? '/' : '/login'))}>Log out</button>}
        </nav>
        <div className="bar__side">
          {!!wallet?.granted && <Link className="bar__credits" href="/plans"><b>{wallet.credits}</b> <span className="bar__word">{wallet.credits === 1 ? 'credit' : 'credits'}</span><span className="sr"> left</span></Link>}
          <button ref={menu} type="button" className="bar__menu" aria-expanded={open} aria-controls="bar-nav" onClick={() => setOpen(!open)}><i aria-hidden="true" /><span>Menu</span></button>
        </div>
      </header>
      {STATIC && <DemoNote />}
      <main id="main" tabIndex={-1}>
        {band && <div className={frame}><header className={`opener ${bandClass}`.trim()}>{band}</header></div>}
        {bare ? children : children && <div className={`${frame} inner`}>{children}</div>}
      </main>
      <footer className="foot ink-band">
        <div className="frame">
          <p className="foot__name" aria-hidden="true" style={{ '--chars': BRAND.name.length } as CSSProperties}>{BRAND.name}</p>
          <div className="foot__cols">
            <div><p className="lead">Paste a link to a shop. Get a score, the problems marked on its own screens, and the fixes.</p>{cta && <Link className="btn btn--hot" href="/">Check a shop <Arrow /></Link>}</div>
            {FOOT.map(([title, links]) => <nav key={title} aria-label={title}><h2>{title}</h2><ul>{links.map(([href, text]) => <li key={href}><Link href={href}>{text}</Link></li>)}</ul></nav>)}
          </div>
          <div className="foot__end"><p>*** Nothing was bought or changed ***<br />It reads public pages only. Thank you, come again.</p><Barcode text={`${BRAND.name}-${new Date().getFullYear()}`} /></div>
        </div>
      </footer>
    </>
  );
}
export function useTitle(title: string) { useEffect(() => { document.title = title === BRAND.name ? title : `${title} | ${BRAND.name}`; }, [title]); }
export const Problem = ({ children, retry }: { children: ReactNode; retry?: () => void }) => <div className="problem" role="alert"><p>{children}</p>{retry && <button className="btn btn--quiet btn--small" onClick={retry}>Try again</button>}</div>;
export const Waiting = ({ text = 'Loading' }: { text?: string }) => <p className="waiting" role="status">{text}…</p>;

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <div className="dialog"><header><h2 id={id}>{title}</h2><button className="btn btn--quiet btn--small" onClick={() => ref.current?.close()}>Close</button></header>{children}</div>
    </dialog>
  );
}
export function CopyButton({ text, children = 'Copy', className = 'btn btn--quiet' }: { text: string | (() => string); children?: ReactNode; className?: string }) {
  const [state, set] = useState<'idle' | 'done' | 'failed'>('idle');
  useEffect(() => { if (state === 'idle') return; const t = setTimeout(() => set('idle'), 1800); return () => clearTimeout(t); }, [state]);
  return <button type="button" className={className} onClick={() => navigator.clipboard.writeText(typeof text === 'string' ? text : text()).then(() => set('done'), () => set('failed'))}><span aria-live="polite">{state === 'done' ? 'Copied' : state === 'failed' ? 'Could not copy' : children}</span></button>;
}
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
/** A number typed as a percentage, kept as text while typing so "0." does not jump. */
export function NumberBox({ value, onChange, unit, min, max, step = 'any', id }: { value: number; onChange: (n: number) => void; unit?: string; min?: number; max?: number; step?: number | 'any'; id?: string }) {
  const [text, set] = useState(String(value));
  useEffect(() => { if (Number(text) !== value) set(String(value)); }, [value]);
  return <span className="numbox"><input id={id} type="number" inputMode="decimal" value={text} min={min} max={max} step={step} onChange={(e) => { set(e.target.value); const n = e.target.valueAsNumber; if (Number.isFinite(n) && (min == null || n >= min) && (max == null || n <= max)) onChange(n); }} onBlur={() => set(String(value))} />{unit && <i>{unit}</i>}</span>;
}
export const Prose = ({ html }: { html: string }) => <>{html.split(/(`[^`]+`)/).map((p, i) => (p.startsWith('`') && p.endsWith('`') && p.length > 1 ? <code key={i}>{p.slice(1, -1)}</code> : p))}</>;
