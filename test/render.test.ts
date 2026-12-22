/** What only a real browser can tell, on pages built to be awkward. */
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parsePage, withRendered } from '../src/inspect/parse.ts';
import { startRenderer, type Renderer } from '../src/inspect/render.ts';
import { registerDemoHost } from '../src/net/guard.ts';

const wrap = (body: string, head = '') => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font:16px sans-serif}</style>${head}</head><body>${body}</body></html>`;
const pages: Record<string, string> = {
  '/cookies': wrap('<main><h1>Shop</h1><p>Hello</p></main><div style="position:fixed;inset:0;pointer-events:none"><div style="position:absolute;inset:40px 20px;background:#fff;pointer-events:auto" id="notice"><b>This website uses cookies</b></div></div>'),
  '/widget': wrap('<main><h1 style="display:none">Mug</h1><h1>Mug</h1><div id="r"></div><button>Add to cart</button><button style="font-size:16px;overflow:hidden;width:24px;height:24px;text-indent:100px;white-space:nowrap;background:#283455;color:#293c70">Toggle menu</button></main><script>document.getElementById("r").attachShadow({mode:"open"}).innerHTML="<p>4.4 | 21 Reviews</p>"</script>'),
  '/shift': wrap('<main><p>One</p><p id="t" style="height:300px">Two</p></main><script>setTimeout(()=>{const d=document.createElement("div");d.style.height="300px";document.querySelector("main").prepend(d)},300)</script>'),
  '/sticky': wrap('<main style="height:3000px"><h1>Mug</h1></main><div style="position:fixed;bottom:0;left:0;right:0;height:60px;background:#eee"><button>Add to cart</button></div>'),
  '/below': wrap('<main><h1 style="font-size:20px">First</h1><div style="height:3000px"></div><p style="font-size:80px">Bigger, but far below</p></main>'),
};
const dir = mkdtempSync(join(tmpdir(), 'sw-r-'));
let server: http.Server, renderer: Renderer;
beforeAll(async () => {
  server = http.createServer((q, r) => r.writeHead(pages[q.url!] ? 200 : 404, { 'content-type': 'text/html' }).end(pages[q.url!] ?? ''));
  await new Promise<void>((d) => server.listen(0, '127.0.0.1', d));
  registerDemoHost('render.test', (server.address() as AddressInfo).port);
  renderer = (await startRenderer(dir))!;
});
afterAll(async () => { await renderer.close(); server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }); });
const open = async (path: string) => { const url = `http://render.test${path}`, r = await renderer.render(url, 'phone', 'x.jpg'); return { ...r, doc: withRendered(parsePage(pages[path], url), parsePage(r.html, url), r.widgetText) }; };

describe('the browser', () => {
  it('moves a cookie wall out of the picture without touching the page', async () => { const r = await open('/cookies'); expect(r.html).toMatch(/id="notice"|display: none/); expect(r.html).toMatch(/display: none !important/); expect(r.doc.h1).toHaveLength(1); });
  it('reads widgets, skips hidden copies and icon labels, and finds the button without a form', async () => {
    const r = await open('/widget');
    expect(r.doc.mainText).toContain('21 Reviews');
    expect(r.doc.h1).toHaveLength(1);
    expect(r.view.lowContrast).toEqual([]);
    expect(r.view.buy?.text).toBe('Add to cart');
  });
  it('counts layout shifts under phone emulation', async () => expect((await open('/shift')).view.cls).toBeGreaterThan(0.1));
  it('notices a buy button that stays in reach', async () => expect((await open('/sticky')).doc.sticky).toBe(true));
  it('takes the largest element from before it scrolls', async () => expect((await open('/below')).view.lcp?.text).toBe('First'));
});
