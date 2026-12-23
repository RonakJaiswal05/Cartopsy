import { BRAND } from '../brand.ts';
import type { Feature } from '../plans/types.ts';
import { post, useApi } from './api.ts';
import { credits, useWallet } from './wallet.ts';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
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

/** `band` is the opening of a page, on the mat, across the whole window. `bare` leaves the frame to the page itself. */
export interface Session { needed: boolean; inside: boolean; public: boolean; claude: boolean; /** Visitors get the free checks here, and the rest for a credit. */ plans?: boolean }
export const useSession = () => useApi<Session>('/api/session').data;
/** What this browser may use. The server decides; this only keeps doors that would not open off the screen. */
export function useAccess() {
  const session = useSession(), { wallet, error } = useWallet(!!session?.plans), inside = !!session?.inside;
  const can = (f: Feature) => inside || !!wallet?.features?.includes(f);
  return { session, wallet, inside, can, ready: !!session && (inside || !session.plans || wallet !== undefined || !!error), sells: !!session?.plans && !inside };
}

export function Shell({ children, band, bandClass = '', wide, bare }: { children?: ReactNode; band?: ReactNode; bandClass?: string; wide?: boolean; bare?: boolean }) {
  const [path] = useLocation();
  const { session, wallet, can, inside } = useAccess(), visitor = !!session && !inside;
  const item = (href: string, text: string, match: RegExp) => <Link href={href} aria-current={match.test(path) ? 'page' : undefined}>{text}</Link>;
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="bar">
        <Link href="/" className="mark"><svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#ffc917" /><path d="M4 32V18M10 32V23M16 32V14M22 32V23M28 32V18" stroke="#10201b" strokeWidth="2.4" /></svg>{BRAND.name}</Link>
        <nav aria-label="Main">{item('/', 'Audit', /^\/($|i\/|compare)/)}{item('/versus', 'Compare', /^\/versus/)}{(!visitor || can('studio')) && item('/studio', 'Studio', /^\/studio/)}{(!visitor || can('tests')) && item('/tests', 'A/B tests', /^\/tests/)}{can('clients') && item('/clients', 'Clients', /^\/clients/)}{(inside || !!wallet?.watches) && item('/watching', 'Watching', /^\/watching/)}{item('/checks', 'Checks', /^\/checks/)}{(session?.plans || inside) && item('/plans', 'Plans', /^\/plans/)}{inside && item('/sales', 'Sales', /^\/sales/)}</nav>
        {!!wallet?.granted && <Link className="bar__credits" href="/plans">{credits(wallet.credits)}<span className="sr"> left</span></Link>}
        {visitor && <a className="bar__out" href="/login">{session.plans ? 'Owner log in' : 'Log in'}</a>}{session?.needed && session.inside && <button className="bar__out" onClick={() => void post('/api/logout').then(() => location.assign(session.public ? '/' : '/login'))}>Log out</button>}
      </header>
      <main id="main" tabIndex={-1}>
        {band && <div className={`band mat ${wide ? 'band--wide' : ''} ${bandClass}`}><div>{band}</div></div>}
        {bare ? children : children && <div className={wide ? 'wide' : 'page'}>{children}</div>}
      </main>
    </>
  );
}
export function useTitle(title: string) { useEffect(() => { document.title = title === BRAND.name ? title : `${title} | ${BRAND.name}`; }, [title]); }
export const Problem = ({ children, retry }: { children: ReactNode; retry?: () => void }) => <div className="problem" role="alert"><p>{children}</p>{retry && <button className="btn quiet" onClick={retry}>Try again</button>}</div>;
export const Waiting = ({ text = 'Loading' }: { text?: string }) => <p className="waiting" role="status">{text}…</p>;

/** Ticks every 10 px, a taller one every 50, a number every 100: real CSS pixels at the given scale. */
export function Ticks({ length, scale = 1, height = 28 }: { length: number; scale?: number; height?: number }) {
  const marks: ReactNode[] = [];
  const step = scale < 0.55 ? 20 : 10;
  for (let px = step; px < length; px += step) {
    const x = px * scale, major = px % 100 === 0;
    marks.push(<line key={px} x1={x} x2={x} y1={height} y2={height - (major ? 13 : px % 50 === 0 ? 10 : 6)} />);
    if (major && x < length * scale - 22) marks.push(<text key={`t${px}`} x={x + 3} y={height - 12}>{px}</text>);
  }
  return <svg className="ticks" width={length * scale} height={height} aria-hidden="true">{marks}</svg>;
}
/** The same tape hung down the side of a page. One unit is one CSS pixel of the page that was measured. */
export function DownTicks({ length, unit = 1, width = 40, height }: { length: number; unit?: number; width?: number; height?: number }) {
  const marks: ReactNode[] = [], step = 10 * unit, w = width * unit;
  for (let i = 1; i * step < length; i++) {
    const y = i * step, major = i % 10 === 0;
    marks.push(<line key={i} x1={0} x2={(major ? 16 : i % 5 === 0 ? 11 : 6) * unit} y1={y} y2={y} strokeWidth={unit} />);
    if (major && y < length - 20 * unit) marks.push(<text key={`t${i}`} x={w - 3 * unit} y={y + 13 * unit} textAnchor="end" style={{ fontSize: 11 * unit }}>{y}</text>);
  }
  return <svg className="ticks" viewBox={`0 0 ${w} ${length}`} height={height} aria-hidden="true">{marks}</svg>;
}
/** A tape measure pulled out to a width. Drag its end, or use the arrow keys. */
export function Tape({ width, scale, min, max, onChange }: { width: number; scale: number; min: number; max: number; onChange: (w: number) => void }) {
  const start = useRef<{ x: number; w: number; s: number } | null>(null);
  const clamp = (w: number) => Math.round(Math.min(max, Math.max(min, w)));
  return (
    <div className="tape" style={{ width: width * scale }}>
      <Ticks length={width} scale={scale} />
      <button type="button" className="tape__hook" role="slider" aria-label="Preview width in pixels" aria-valuemin={min} aria-valuemax={max} aria-valuenow={width}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = { x: e.clientX, w: width, s: scale }; }}
        onPointerMove={(e) => { const s = start.current; if (s) onChange(clamp(s.w + ((e.clientX - s.x) * 2) / s.s)); }}
        onPointerUp={() => (start.current = null)} onPointerCancel={() => (start.current = null)}
        onKeyDown={(e) => { const d = { ArrowLeft: -10, ArrowDown: -10, ArrowRight: 10, ArrowUp: 10, PageDown: -100, PageUp: 100 }[e.key]; if (d) { e.preventDefault(); onChange(clamp(width + d)); } if (e.key === 'Home') onChange(min); if (e.key === 'End') onChange(max); }}>
        <span>{width}</span>
      </button>
    </div>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <div className="dialog"><header><h2 id={id}>{title}</h2><button className="btn quiet" onClick={() => ref.current?.close()}>Close</button></header>{children}</div>
    </dialog>
  );
}
export function CopyButton({ text, children = 'Copy', className = 'btn quiet' }: { text: string | (() => string); children?: ReactNode; className?: string }) {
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
