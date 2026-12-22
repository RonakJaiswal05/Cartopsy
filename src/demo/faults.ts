/** Which faults each demo shop has, and which "theme repair" removes them. */
export interface Faults {
  heavy_images?: boolean; no_dimensions?: boolean; lazy_hero?: boolean; blocking_apps?: boolean;
  broken_jsonld?: boolean; repeated_titles?: boolean; no_description?: boolean; wrong_canonical?: boolean; two_h1?: boolean;
  no_lang?: boolean; no_alt?: boolean; faint_text?: boolean; unnamed_controls?: boolean; no_zoom?: boolean;
  buy_below_fold?: boolean; tiny_targets?: boolean; no_policies?: boolean; no_returns?: boolean; hidden_sold_out?: boolean;
}
export type Repair = 'images' | 'scripts' | 'seo' | 'accessibility' | 'layout';
export const repairs: Record<Repair, { label: string; detail: string; clears: (keyof Faults)[] }> = {
  images: { label: 'Images', detail: 'Resized with image_url, width and height set, main photo loaded early', clears: ['heavy_images', 'no_dimensions', 'lazy_hero'] },
  scripts: { label: 'App scripts', detail: 'Unused apps removed, the rest deferred', clears: ['blocking_apps'] },
  seo: { label: 'Search data', detail: 'Titles, descriptions, canonical links and product data corrected', clears: ['broken_jsonld', 'repeated_titles', 'no_description', 'wrong_canonical', 'two_h1'] },
  accessibility: { label: 'Accessibility', detail: 'Language, alt text, contrast, control names and pinch zoom', clears: ['no_lang', 'no_alt', 'faint_text', 'unnamed_controls', 'no_zoom'] },
  layout: { label: 'Product layout and footer', detail: 'Buy button moved up, larger targets, policy links and returns line', clears: ['buy_below_fold', 'tiny_targets', 'no_policies', 'no_returns', 'hidden_sold_out'] },
};
export const storeFaults: Record<string, Faults> = {
  saltandflax: { heavy_images: true, no_dimensions: true, lazy_hero: true, blocking_apps: true, no_returns: true },
  kettlewick: { broken_jsonld: true, repeated_titles: true, no_description: true, wrong_canonical: true, two_h1: true, no_lang: true, no_alt: true, faint_text: true, unnamed_controls: true, no_zoom: true },
  motleyandstripe: { buy_below_fold: true, tiny_targets: true, no_policies: true, no_returns: true, hidden_sold_out: true },
};
export function activeFaults(key: string, done: Repair[]): Faults {
  const out = { ...storeFaults[key] };
  for (const r of done) for (const f of repairs[r]?.clears ?? []) delete out[f];
  return out;
}
/** Invented apps. Sizes and busy time are what makes the slow shop slow. */
export const demoApps = [
  { handle: 'wobble-popup', uuid: '0192f3aa-51c4-7d20-9a11-3f0c2b7d9e01', kb: 164, busyMs: 90 },
  { handle: 'countdown-carnival', uuid: '0192f3aa-7e02-7b61-8c5d-aa94e1b06f12', kb: 96, busyMs: 60 },
  { handle: 'spin-to-win-wheel', uuid: '0192f3ab-02d9-7f3e-b2a7-60e8d3c4715a', kb: 212, busyMs: 120 },
  { handle: 'heatmap-hoover', uuid: '0192f3ab-3b7f-7a95-9e40-17c5f9d2ab38', kb: 138, busyMs: 70 },
  { handle: 'sticky-stickers', uuid: '0192f3ab-6c18-7c02-a6fb-e2107b58c94d', kb: 58, busyMs: 30 },
];
