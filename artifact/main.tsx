/** The studio on its own, with no server: the same components, the same Liquid runtime, three invented shops. */
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/archivo/wdth.css';
import '../src/web/app.css';
import './page.css';
import { demoStores } from '../src/demo/catalogue.ts';
import { FRAME_DOC } from '../src/studio/frame.ts';
import type { StudioShop } from '../src/studio/preview.ts';
import Studio, { blurb } from '../src/web/Studio.tsx';

const only = <T,>(found: Record<string, T>) => Object.fromEntries(Object.entries(found).map(([path, v]) => [path.split('/').pop()!, v]));
const sections = Object.entries(only(import.meta.glob<string>('../theme/sections/*.liquid', { query: '?raw', import: 'default', eager: true }))).map(([f, source]) => ({ name: f.replace('.liquid', ''), source }));
const fonts = only(import.meta.glob<string>(['../node_modules/@fontsource/{gilda-display,bagel-fat-one}/files/*-latin-400-normal.woff2', '../node_modules/@fontsource/{figtree,dm-sans}/files/*-latin-{400,600}-normal.woff2', '../node_modules/@fontsource/rethink-sans/files/*-latin-{400,700}-normal.woff2'], { query: '?inline', import: 'default', eager: true }));

// The preview has no origin and so cannot load this page's files. It is handed the pictures and gives them addresses of its own.
const AT = 'https://pictures.invalid/';
const face = (family: string) => Object.entries(fonts).filter(([f]) => f.startsWith(`${family.toLowerCase().replace(/ /g, '-')}-latin`)).map(([f, url]) => `@font-face{font-family:'${family}';font-weight:${f.match(/latin-(\d+)/)![1]};src:url(${url}) format('woff2')}`).join('\n');
const shops: StudioShop[] = demoStores.map((s) => ({
  host: s.host, name: s.shop.name, currency: s.shop.currency, moneyFormat: s.shop.moneyFormat, products: s.products, tokens: s.tokens,
  imageUrl: (src, o) => `${AT}${src.split('/').pop()!.split('?')[0].replace('.jpg', '')}_${(o.width ?? 800) <= 400 ? 400 : 800}.jpg`,
  fontCss: [s.tokens.headingFont, s.tokens.bodyFont].map(face).join('\n'),
}));

const parse = () => { const [section, shop] = location.hash.slice(1).split('-in-'); return { section: blurb[`sw-${section}`] ? `sw-${section}` : 'sw-bundle-builder', shop: demoStores.find((s) => s.key === shop)?.host ?? 'motleyandstripe.test' }; };
function Page() {
  const [at, setAt] = useState(parse);
  const [files, setFiles] = useState<Record<string, Blob>>();
  useEffect(() => {
    const unpack = (all: Record<string, string>) => Object.fromEntries(Object.entries(all).map(([name, b64]) => [AT + name, new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/jpeg' })]));
    fetch('./pictures.json').then((r) => r.json()).then(unpack).catch(() => ({})).then(setFiles); // without pictures the studio still works
    const back = () => setAt(parse());
    addEventListener('hashchange', back);
    return () => removeEventListener('hashchange', back);
  }, []);
  const go = (next: typeof at) => { setAt(next); location.hash = `${next.section.slice(3)}-in-${demoStores.find((s) => s.host === next.shop)!.key}`; };
  return (
    <>
      <header className="top"><b>Section studio</b><p>Ten Shopify sections written for this project. The Liquid you see is the Liquid you get. The shops are invented.</p></header>
      <main id="main" className="wide">{files ? <Studio sections={sections} shops={shops} {...at} onSection={(section) => go({ ...at, section })} onShop={(shop) => go({ ...at, shop })} frame={{ srcDoc: FRAME_DOC, files }} canDownload={false} collector="https://your-storewright.example/collect" /> : <p>Fetching the pictures…</p>}</main>
    </>
  );
}
createRoot(document.getElementById('root')!).render(<StrictMode><Page /></StrictMode>);
