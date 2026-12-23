/**
 * The section studio. Everything here runs in the browser: the Liquid is
 * rendered by our own runtime and shown in a frame that has no origin.
 */
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { lintSchema, splitSection, type SectionInstance } from '../liquid/schema.ts';
import { customise, installSteps, readme } from '../studio/export.ts';
import { buildExperiment, pixelCode } from '../studio/experiment.ts';
import { dress, openShop, slotOf, type Frame, type StudioShop } from '../studio/preview.ts';
import { Glyph } from './glyphs.tsx';
import SchemaForm from './SchemaForm.tsx';
import { CopyButton, Dialog } from './ui.tsx';
import './studio.css';

export interface SectionFile { name: string; source: string }
export interface TestSetup { key: string; name: string; control: 'variant' | 'nothing'; shareB: number }
interface Props {
  sections: SectionFile[]; shops: StudioShop[]; section: string; shop: string; onSection: (name: string) => void; onShop: (host: string) => void;
  frame: { src?: string; srcDoc?: string; files?: Record<string, Blob> }; canDownload?: boolean; collector?: string;
  install?: (shop: StudioShop, section: string, instance: SectionInstance) => Promise<ReactNode>;
  createTest?: (o: { section: string; host: string; name: string; control: 'variant' | 'nothing' }) => Promise<TestSetup>;
}
export const blurb: Record<string, string> = {
  'sw-sticky-buy-bar': 'Keeps the buy button in reach', 'sw-delivery-estimate': 'Says when it will arrive', 'sw-comparison-table': 'Settles "which one?"', 'sw-size-help': 'Turns a measurement into a size', 'sw-reviews-summary': 'Shows the score you really have',
  'sw-bundle-builder': 'Sells things that go together', 'sw-faq': 'Answers what stops people', 'sw-before-after': 'Shows the difference it makes', 'sw-free-shipping-progress': 'Says how far to free delivery', 'sw-product-gallery': 'Swipe, zoom, no library',
};
interface Draft { a: SectionInstance; b: SectionInstance | null; source: string | null; control: 'variant' | 'nothing' }
const key = (shop: string, name: string) => `sw:${shop}:${name}`;
const load = (k: string): Draft | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const save = (k: string, d: Draft | null) => { try { d ? localStorage.setItem(k, JSON.stringify(d)) : localStorage.removeItem(k); } catch { /* private window or full */ } };

export default function Studio(p: Props) {
  const file = p.sections.find((s) => s.name === p.section) ?? p.sections[0];
  const shop = p.shops.find((s) => s.host === p.shop) ?? p.shops[0];
  return <Bench key={`${shop.host} ${file.name}`} {...p} file={file} current={shop} />;
}

function Bench({ sections, shops, file, current: shop, onSection, onShop, frame, canDownload = true, collector = '', install, createTest }: Props & { file: SectionFile; current: StudioShop }) {
  const original = useMemo(() => splitSection(file.source).schema, [file]);
  const fresh = useCallback((): Draft => ({ a: dress(original, shop), b: null, source: null, control: 'variant' }), [original, shop]);
  const [draft, setDraft] = useState<Draft>(() => load(key(shop.host, file.name)) ?? fresh());
  const [variant, setVariant] = useState<'a' | 'b'>('a');
  const [view, setView] = useState<'preview' | 'code'>('preview');
  const [width, setWidth] = useState(390);
  const [alone, setAlone] = useState(false);
  const [locale, setLocale] = useState('en');
  const [product, setProduct] = useState(() => (shop.products.find((x) => x.variants.length > 1 && x.variants.some((v) => v.available)) ?? shop.products[0])?.handle ?? '');
  const [cart, setCart] = useState(1);
  const [openBlock, setOpenBlock] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'export' | 'test' | null>(null);
  const [notice, setNotice] = useState<ReactNode>('');
  const [touched, setTouched] = useState(false);
  useEffect(() => { if (touched) save(key(shop.host, file.name), draft); }, [draft, touched, shop.host, file.name]);
  const change = (d: Partial<Draft>) => { setTouched(true); setDraft((x) => ({ ...x, ...d })); };

  const source = draft.source ?? file.source;
  const parsed = useMemo(() => { try { const { schema } = splitSection(source); return { schema, problems: lintSchema(schema) }; } catch (e) { return { schema: null, problems: [(e as Error).message] }; } }, [source]);
  const schema = parsed.schema ?? original;
  const testing = !!draft.b;
  const nothing = testing && variant === 'a' && draft.control === 'nothing';
  const instance = variant === 'b' && draft.b ? { ...draft.b, blocks: draft.a.blocks } : draft.a;
  const engine = useMemo(() => openShop(shop), [shop]);
  const wanted = useDeferredValue(useMemo(() => ({ source, instance, product, cart, locale, alone, nothing }), [source, instance, product, cart, locale, alone, nothing]));
  const lastGood = useRef<Frame | null>(null);
  const rendered = useMemo(() => {
    try {
      const f = engine.render({ name: file.name, ...wanted });
      if (wanted.nothing) f.html = f.html.replace(/<div id="shopify-section-studio"[\s\S]*?<\/div>\s*(?=<|$)/, '');
      lastGood.current = f;
      return { frame: f, error: '' };
    } catch (e) { return { frame: lastGood.current, error: (e as Error).message }; }
  }, [engine, file.name, wanted]);
  const problem = parsed.problems[0] ?? rendered.error;

  const setInstance = (next: SectionInstance) => (variant === 'b' && draft.b ? change({ b: next, a: { ...draft.a, blocks: next.blocks } }) : change({ a: next }));
  const pickSection = (name: string) => onSection(name);
  const locales = Object.keys(schema.locales ?? { en: 1 });
  const slot = slotOf(file.name);

  return (
    <div className="studio bench">
      <aside className="bench__shelf" aria-label="Sections">
        <header className="bench__title"><h1>Section studio</h1><p className="micro">{sections.length} sections, ready to paste into a theme</p></header>
        <label className="field"><span>Shop</span><select value={shop.host} onChange={(e) => onShop(e.target.value)}>{shops.map((s) => <option key={s.host} value={s.host}>{s.name}</option>)}</select></label>
        <label className="field bench__pick"><span>Section</span><select value={file.name} onChange={(e) => pickSection(e.target.value)}>{sections.map((s) => <option key={s.name} value={s.name}>{splitSection(s.source).schema.name}</option>)}</select></label>
        <ul className="stock" role="list">{sections.map((s) => <li key={s.name}><button aria-current={s.name === file.name ? 'true' : undefined} onClick={() => pickSection(s.name)}><Glyph name={s.name} /><span className="stock__name">{splitSection(s.source).schema.name}<small>{blurb[s.name]}</small></span></button></li>)}</ul>
      </aside>

      <section className="stage" aria-label="Preview">
        <div className="stage__tools ink-band">
          <div className="seg" role="group" aria-label="View"><button aria-pressed={view === 'preview'} onClick={() => setView('preview')}>Preview</button><button aria-pressed={view === 'code'} onClick={() => setView('code')}>Code</button></div>
          {view === 'preview' && <>
            <div className="seg" role="group" aria-label="Screen size"><button aria-pressed={width === 390} onClick={() => setWidth(390)}>Phone</button><button aria-pressed={width === 1280} onClick={() => setWidth(1280)}>Desktop</button></div>
            <span className="stage__width"><input type="range" aria-label="Preview width in pixels" min={320} max={1440} step={10} value={width} aria-valuenow={width} onChange={(e) => setWidth(Number(e.target.value))} /><output aria-hidden="true">{width} px</output></span>
            {slot === 'cart' ? <label className="tool"><span>Cart</span><select value={cart} onChange={(e) => setCart(Number(e.target.value))}><option value={0}>empty</option><option value={1}>one item</option><option value={2}>two items</option><option value={4}>four items</option></select></label>
              : <label className="tool"><span>Product</span><select value={product} onChange={(e) => setProduct(e.target.value)}>{shop.products.map((x) => <option key={x.handle} value={x.handle}>{x.title}</option>)}</select></label>}
            {locales.length > 1 && <label className="tool"><span>Language</span><select value={locale} onChange={(e) => setLocale(e.target.value)}>{locales.map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}</select></label>}
            <label className="tool tool--switch"><input type="checkbox" className="switch" checked={alone} onChange={(e) => setAlone(e.target.checked)} /> Section only</label>
          </>}
        </div>
        {problem && <p className="problem" role="alert">{view === 'preview' ? 'Showing the last version that worked. ' : ''}{problem}</p>}
        <div className="stage__view" hidden={view !== 'preview'}><Preview frame={frame} data={rendered.frame} width={width} onBlock={(id) => { setOpenBlock(id); requestAnimationFrame(() => document.querySelector(`[data-block="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' })); }} /></div>
        {view === 'code' && <CodeEditor name={`${file.name}.liquid`} value={source} changed={draft.source != null} onChange={(v) => change({ source: v === file.source ? null : v })} onReset={() => change({ source: null })} />}
      </section>

      <aside className="panel bench__panel" aria-label="Settings">
        <header className="bench__head"><p className="micro">Settings</p><h2>{schema.name}</h2><p className="note">{blurb[file.name]}</p><button className="link" onClick={() => { save(key(shop.host, file.name), null); setTouched(false); setDraft(fresh()); setVariant('a'); setNotice('Back to the start.'); }}>Start over</button></header>
        {testing && (
          <div className="ab on-tag">
            <p className="micro">A/B test</p>
            <div className="seg" role="group" aria-label="Variant"><button aria-pressed={variant === 'a'} onClick={() => setVariant('a')}>Variant A</button><button aria-pressed={variant === 'b'} onClick={() => setVariant('b')}>Variant B</button></div>
            {variant === 'a' && <label className="check"><input type="checkbox" checked={draft.control === 'nothing'} onChange={(e) => change({ control: e.target.checked ? 'nothing' : 'variant' })} /> A is the page without this section</label>}
            <p className="note">{variant === 'b' ? 'Change what you want to test. Both variants share the same blocks.' : 'What shoppers get today.'}</p>
            <button className="btn btn--quiet btn--small" onClick={() => { setVariant('a'); change({ b: null }); }}>Stop testing, keep A</button>
          </div>
        )}
        <div className="bench__form">{nothing ? <p className="note">Nothing to set. Half the visitors see the page as it is now.</p> : <SchemaForm key={variant} schema={schema} instance={instance} shop={shop} onChange={setInstance} openBlock={openBlock} setOpenBlock={setOpenBlock} noBlocks={variant === 'b'} />}</div>
        <footer className="bench__foot">
          <button className="btn btn--hot" disabled={!!parsed.problems.length || !!rendered.error} onClick={() => setDialog('export')}>{testing ? 'Get the test' : 'Get the section'}</button>
          {!testing && <button className="btn btn--quiet" onClick={() => { change({ b: structuredClone(draft.a) }); setVariant('b'); }}>Test a change</button>}
          {install && shop.key && !testing && <button className="btn btn--quiet" disabled={draft.source != null} title={draft.source != null ? 'Only unedited sections can be installed in a practice shop' : undefined} onClick={() => void install(shop, file.name, draft.a).then(setNotice, (e) => setNotice(e.message))}>Install in {shop.name}</button>}
          <p className="note" role="status">{notice}</p>
        </footer>
      </aside>
      {dialog && <ExportDialog {...{ file, source, draft, canDownload, collector, shop, createTest }} onClose={() => setDialog(null)} />}
    </div>
  );
}

function Preview({ frame, data, width, onBlock }: { frame: Props['frame']; data: Frame | null; width: number; onBlock: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null), iframe = useRef<HTMLIFrameElement>(null);
  const [room, setRoom] = useState({ w: 700, h: 600 });
  const [ready, setReady] = useState(0);
  const latest = useRef(onBlock), pictures = useRef(frame.files);
  latest.current = onBlock;
  useEffect(() => { const el = box.current!; const o = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight })); o.observe(el); return () => o.disconnect(); }, []);
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (e.source !== iframe.current?.contentWindow || typeof e.data !== 'object' || !e.data) return;
      if (e.data.sw === 'ready') { if (pictures.current) iframe.current?.contentWindow?.postMessage({ sw: 'files', files: pictures.current }, '*'); setReady((n) => n + 1); }
      if (e.data.sw === 'block' && typeof e.data.id === 'string' && /^b\w{1,12}$/.test(e.data.id)) latest.current(e.data.id);
    };
    addEventListener('message', hear);
    return () => removeEventListener('message', hear);
  }, []);
  // The frame has no origin, so there is no address to name here. It only ever receives what it is about to show.
  const shown = useRef(width);
  useEffect(() => {
    if (!ready || !data) return;
    // Jumping between phone and desktop moves the section a long way, so bring it back into view.
    const focus = Math.abs(shown.current - width) > 200;
    shown.current = width;
    iframe.current?.contentWindow?.postMessage({ sw: 'render', ...data, focus }, '*');
  }, [ready, data, width]);
  const scale = Math.min(1, Math.max(200, room.w - 20) / width), height = Math.max(320, room.h - 62);
  return (
    <div className="preview" ref={box}>
      <div className="preview__frame" style={{ width: width * scale, height }}>
        <iframe ref={iframe} title="Section preview" {...(frame.src ? { src: frame.src } : { srcDoc: frame.srcDoc })} sandbox="allow-scripts allow-forms" style={{ width, height: height / scale, transform: `scale(${scale})` }} />
      </div>
      <p className="preview__foot"><span>{width} px wide</span><span>{scale < 1 ? `Shown at ${Math.round(scale * 100)}%` : 'Actual size'}</span></p>
    </div>
  );
}

const paint = (code: string) => code.split(/(\{%-?\s*(?:end)?(?:comment|doc)\s*-?%\}|\{%[\s\S]*?%\}|\{\{[\s\S]*?\}\}|<!--[\s\S]*?-->|<\/?[a-z][\w-]*)/g).map((t, i) => (i % 2 ? <span key={i} className={t.startsWith('{') ? 'k' : t.startsWith('<!') ? 'c' : 'v'}>{t}</span> : t));
function CodeEditor({ name, value, changed, onChange, onReset }: { name: string; value: string; changed: boolean; onChange: (v: string) => void; onReset: () => void }) {
  const lines = value.split('\n').length;
  const view = useDeferredValue(value);
  const painted = useMemo(() => paint(view), [view]);
  return (
    <div className="code editor">
      <header><span>{name}</span><span className="editor__acts">{changed && <button className="btn btn--quiet btn--small" onClick={onReset}>Undo my edits</button>}<CopyButton text={value} className="btn btn--small">Copy</CopyButton></span></header>
      <p className="editor__top"><label htmlFor="code">{lines} lines, {(new Blob([value]).size / 1024).toFixed(1)} KB. Edit it and the preview follows.</label></p>
      <div className="editor__scroll"><div className="editor__size"><pre aria-hidden="true">{painted}{'\n'}</pre><textarea id="code" value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} autoCapitalize="none" autoCorrect="off" wrap="off" /></div></div>
    </div>
  );
}

function ExportDialog({ file, source, draft, canDownload, collector, shop, createTest, onClose }: { file: SectionFile; source: string; draft: Draft; canDownload: boolean; collector: string; shop: StudioShop; createTest?: Props['createTest']; onClose: () => void }) {
  const [test, setTest] = useState<TestSetup | null>(null);
  const [error, setError] = useState('');
  const [address, setAddress] = useState(collector);
  const [name, setName] = useState(`${splitSection(source).schema.name}: A against B`);
  const isTest = !!draft.b;
  const built = useMemo(() => (isTest ? buildExperiment(source, file.name, draft.a, draft.b!, { key: test?.key ?? 'my-test', collector: address, shareB: test?.shareB, control: draft.control }) : { name: file.name, source: customise(source, draft.a) }), [isTest, source, file.name, draft, test, address]);
  const schema = splitSection(built.source).schema;
  const steps = installSteps(built.name, isTest ? { ...schema, name: schema.name } : schema, isTest);
  const zip = async () => {
    const { zipSync, strToU8 } = await import('fflate');
    const files: Record<string, Uint8Array> = { [`sections/${built.name}.liquid`]: strToU8(built.source), 'README.md': strToU8(readme(built.name, schema, isTest)) };
    if (isTest) files['pixel.js'] = strToU8(pixelCode(address));
    download(new Blob([zipSync(files) as BlobPart], { type: 'application/zip' }), `${built.name}.zip`);
  };
  if (isTest && createTest && !test) {
    return (
      <Dialog title="Set up the test" onClose={onClose}>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); createTest({ section: file.name, host: shop.host, name, control: draft.control }).then(setTest, (x) => setError(x.message)); }}>
          <label className="field"><span>Name of the test</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></label>
          <label className="field"><span>Collector address</span><input value={address} onChange={(e) => setAddress(e.target.value)} type="url" /><small>Where shoppers' browsers send anonymous counts. A live shop cannot reach localhost: put this server online first and use its https address.</small></label>
          {error && <p className="field-error" role="alert">{error}</p>}
          <button className="btn btn--hot">Create the test</button>
        </form>
      </Dialog>
    );
  }
  return (
    <Dialog title={isTest ? 'Your test is ready' : `${schema.name} is ready`} onClose={onClose}>
      <div className="export">
        {canDownload && <div className="row"><button className="btn btn--hot" onClick={() => void zip()}>Download zip</button><button className="btn btn--quiet" onClick={() => download(new Blob([built.source], { type: 'text/plain' }), `${built.name}.liquid`)}>Only the .liquid file</button></div>}
        {!canDownload && <div className="row"><CopyButton text={built.source} className="btn btn--hot">Copy the section</CopyButton><CopyButton text={readme(built.name, schema, isTest)}>Copy the instructions</CopyButton></div>}
        <div className="code export__code"><header><span>sections/{built.name}.liquid</span>{canDownload && <CopyButton text={built.source} className="btn btn--small">Copy the code</CopyButton>}</header><pre tabIndex={0} role="group" aria-label={`The code of ${built.name}.liquid`}><code>{built.source}</code></pre></div>
        <p className="note">{(new Blob([built.source]).size / 1024).toFixed(1)} KB, no libraries. Your settings are saved as the section's defaults.</p>
        <h3>How to install it</h3>
        <ol className="steps">{steps.map((s) => <li key={s}><p>{s}</p></li>)}</ol>
        {isTest && <><h3>pixel.js, for counting orders</h3><div className="code"><header><span>pixel.js</span><CopyButton text={pixelCode(address)} className="btn btn--small" /></header><pre tabIndex={0} role="group" aria-label="The code of pixel.js"><code>{pixelCode(address)}</code></pre></div>{test && <p><a href={`/tests/${test.key}`}>Plan the size of the test and see results</a></p>}</>}
      </div>
    </Dialog>
  );
}
function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
