import type { Doc, Evidence, Facts, PageFacts, PageKind, Problem, Rule, Spot, View } from '../types.ts';

export const page = (f: Facts, kind: PageKind) => f.pages.find((p) => p.kind === kind && p.status === 200);
export const pages = (f: Facts) => f.pages.filter((p) => p.status === 200);
export const region = (view: View | undefined, spot: Spot | null | undefined, label: string): Evidence[] =>
  view && spot?.box && spot.box.w > 0 && spot.box.y < view.height ? [{ type: 'region', shot: view.shot, shotW: view.width, shotH: view.height, box: spot.box, label }] : [];
export const snippet = (code: string, selector?: string, label?: string): Evidence => ({ type: 'snippet', code, selector, label });
export const clamp = (n: number) => Math.max(0, Math.min(1, n));
export const kb = (bytes: number) => Math.round(bytes / 1024);
export const fileOf = (url: string) => { try { return decodeURIComponent(new URL(url).pathname.split('/').pop() || url); } catch { return url; } };
/** Find where a static element sits in the rendered page, when we have a browser view. */
export const sameShot = (p: PageFacts) => p.phone ?? p.desktop;
export const rule = (r: Rule) => r;
export const product = (f: Facts): (PageFacts & { doc: Doc }) | undefined => page(f, 'product');
export const missing = (p: PageFacts, summary: string, near: Spot | null | undefined, label: string, confidence?: number): Problem => ({
  page: p.kind, url: p.url, summary, extent: 1, confidence, evidence: region(p.phone, near, label),
});
