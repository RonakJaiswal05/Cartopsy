import type { Rule } from '../types.ts';
import { clamp, fileOf, kb, page, pages, region, rule, snippet } from './helpers.ts';

export const speedRules: Rule[] = [
  rule({
    id: 'speed.lcp', area: 'Speed', title: 'The main picture or heading appears late', needsBrowser: true,
    why: 'Until the largest thing on screen has painted, a shopper is looking at an unfinished page. Largest Contentful Paint measures that moment. Up to 2.5 seconds counts as good; past 4 seconds counts as poor.',
    impact: 5, impactReason: 'Every visitor on every visit waits for this before they can start shopping.', confidence: 0.9, effort: 'an hour',
    fix: 'Serve the main image at the size it is shown, do not lazy-load it, and give it high priority. Then remove scripts that run before it.',
    code: "{{ section.settings.image | image_url: width: 1600 | image_tag:\n  loading: 'eager',\n  fetchpriority: 'high',\n  widths: '400, 800, 1200, 1600',\n  sizes: '100vw' }}",
    check(f) {
      const worst = pages(f).filter((p) => p.phone?.lcpMs).sort((a, b) => b.phone!.lcpMs! - a.phone!.lcpMs!)[0];
      if (!worst || worst.phone!.lcpMs! <= 2500) return null;
      const v = worst.phone!, s = v.lcpMs! / 1000;
      return { page: worst.kind, url: worst.url, summary: `On a phone, the largest element of the ${worst.kind} page appeared after ${s.toFixed(1)} seconds.${/cookie|consent|onetrust/i.test(`${v.lcp?.selector} ${v.lcp?.html}`) ? ' That element is the cookie notice, so the shop itself may have been readable sooner.' : ''}`, extent: clamp((s - 2.5) / 4 + 0.3), evidence: [{ type: 'measure', label: 'Largest Contentful Paint', value: Math.round(s * 10) / 10, unit: 's', good: 2.5, poor: 4 }, ...region(v, v.lcp, 'The element that arrived last'), ...(v.lcp ? [snippet(v.lcp.html, v.lcp.selector)] : [])] };
    },
  }),
  rule({
    id: 'speed.cls', area: 'Speed', title: 'The page jumps while it loads', needsBrowser: true,
    why: 'When content moves after it appears, people lose their place and tap the wrong thing. Cumulative Layout Shift up to 0.1 counts as good, above 0.25 as poor.',
    impact: 4, impactReason: 'A jump under a thumb that is about to tap "Add to cart" is a lost tap.', confidence: 0.9, effort: 'minutes',
    fix: 'Give every image a width and height so the browser can reserve its space. image_tag does this for you.', code: '{{ image | image_url: width: 1200 | image_tag }}',
    check(f) {
      const worst = pages(f).filter((p) => p.phone).sort((a, b) => b.phone!.cls - a.phone!.cls)[0];
      if (!worst || worst.phone!.cls <= 0.1) return null;
      const v = worst.phone!;
      return { page: worst.kind, url: worst.url, summary: `Content on the ${worst.kind} page moved by ${v.cls.toFixed(2)} after it was first shown.`, extent: clamp(v.cls / 0.4), evidence: [{ type: 'measure', label: 'Cumulative Layout Shift', value: v.cls, unit: '', good: 0.1, poor: 0.25 }, ...region(v, v.shifted[0], 'This moved'), ...(v.shifted[0] ? [snippet(v.shifted[0].html, v.shifted[0].selector)] : [])] };
    },
  }),
  rule({
    id: 'speed.blocking', area: 'Speed', title: 'Scripts hold up the first paint',
    why: 'A script in the head without async or defer stops the browser from drawing anything until it has downloaded and run.',
    impact: 4, impactReason: 'The delay lands before the shopper sees a single pixel.', confidence: 0.95, effort: 'minutes',
    fix: 'Add defer to each script tag, or load it in the section that needs it.', code: '<script src="{{ \'theme.js\' | asset_url }}" defer></script>',
    check(f) {
      const p = pages(f).map((x) => ({ x, list: x.doc.scripts.filter((s) => s.blocking) })).sort((a, b) => b.list.length - a.list.length)[0];
      if (!p?.list.length) return null;
      const sizes = new Map(p.x.phone?.resources.map((r) => [r.url, r.bytes]));
      const total = p.list.reduce((n, s) => n + (sizes.get(s.src) ?? 0), 0);
      return { page: p.x.kind, url: p.x.url, summary: `${p.list.length} ${p.list.length === 1 ? 'script has' : 'scripts have'} to download and run before the ${p.x.kind} page can be drawn${total ? `, ${kb(total)} KB in all` : ''}.`, extent: clamp(p.list.length / 5 + total / 1_500_000), evidence: [{ type: 'table', label: 'Blocking scripts', columns: ['File', 'Size'], rows: p.list.slice(0, 8).map((s) => [s.src.includes('/extensions/') ? s.src.split('/').slice(-3).join('/') : fileOf(s.src), sizes.has(s.src) ? `${kb(sizes.get(s.src)!)} KB` : 'not measured']) }, snippet(p.list[0].html)] };
    },
  }),
  rule({
    id: 'speed.apps', area: 'Speed', title: 'Apps add a lot of script to every page', needsBrowser: true,
    why: 'Each app loads its code on every page whether or not the page uses it. Uninstalled apps sometimes leave theirs behind.',
    impact: 4, impactReason: 'App code competes with the page itself for the phone\'s only processor.', confidence: 0.85, effort: 'an hour',
    fix: 'In Online Store > Themes > Customize > App embeds, switch off embeds you do not use. Remove apps that a theme section can replace.',
    check(f) {
      const p = page(f, 'product') ?? pages(f)[0];
      const scripts = p?.phone?.resources.filter((r) => r.type === 'script' && (r.app || r.thirdParty)) ?? [];
      const groups = new Map<string, { bytes: number; files: number }>();
      for (const s of scripts) { const key = s.app ?? new URL(s.url).hostname; const g = groups.get(key) ?? { bytes: 0, files: 0 }; g.bytes += s.bytes; g.files++; groups.set(key, g); }
      const total = scripts.reduce((n, s) => n + s.bytes, 0);
      if (!p || total < 150_000) return null;
      const rows = [...groups].sort((a, b) => b[1].bytes - a[1].bytes);
      return { page: p.kind, url: p.url, summary: `${rows.length} ${rows.length === 1 ? 'source adds' : 'apps and outside services add'} ${kb(total)} KB of script to the ${p.kind} page.`, extent: clamp(total / 800_000), evidence: [{ type: 'table', label: 'Where the script comes from', columns: ['Source', 'Files', 'Size'], rows: rows.slice(0, 10).map(([k, g]) => [k, g.files, `${kb(g.bytes)} KB`]) }] };
    },
  }),
  rule({
    id: 'speed.busy', area: 'Speed', title: 'Scripts keep the phone too busy to respond', needsBrowser: true,
    why: 'While a long task runs, taps and scrolling are ignored. We add up all tasks over 50 ms during load, on a processor slowed four times to stand in for a mid-range phone.',
    impact: 3, impactReason: 'The page looks ready but does not answer, which reads as broken.', confidence: 0.75, effort: 'a day',
    fix: 'Remove or defer the heaviest scripts first. Start with the ones listed under "Apps add a lot of script".',
    check(f) {
      const worst = pages(f).filter((p) => p.phone).sort((a, b) => b.phone!.longTaskMs - a.phone!.longTaskMs)[0];
      if (!worst || worst.phone!.longTaskMs <= 600) return null;
      const ms = worst.phone!.longTaskMs;
      return { page: worst.kind, url: worst.url, summary: `The ${worst.kind} page kept the processor busy for ${(ms / 1000).toFixed(1)} seconds while loading.`, extent: clamp(ms / 3000), evidence: [{ type: 'measure', label: 'Time spent in long tasks', value: Math.round(ms / 100) / 10, unit: 's', good: 0.6, poor: 2 }] };
    },
  }),
  rule({
    id: 'speed.weight', area: 'Speed', title: 'The page is heavy', needsBrowser: true,
    why: 'Everything on the page is paid for out of someone\'s data plan and patience.',
    impact: 3, impactReason: 'Weight slows everything else down, most of all on mobile data.', confidence: 0.9, effort: 'an hour',
    fix: 'Work down this list from the top. Images are usually the quickest win.',
    check(f) {
      const worst = pages(f).filter((p) => p.phone).sort((a, b) => b.phone!.transferBytes - a.phone!.transferBytes)[0];
      if (!worst || worst.phone!.transferBytes < 2_500_000) return null;
      const v = worst.phone!, by = new Map<string, number>();
      for (const r of v.resources) by.set(r.type, (by.get(r.type) ?? 0) + r.bytes);
      return { page: worst.kind, url: worst.url, summary: `The ${worst.kind} page downloads ${(v.transferBytes / 1e6).toFixed(1)} MB on a phone.`, extent: clamp(v.transferBytes / 8_000_000), evidence: [{ type: 'table', label: 'Download by type', columns: ['Type', 'Size'], rows: [...by].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t, b]) => [t, b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${kb(b)} KB`]) }] };
    },
  }),
];

export const imageRules: Rule[] = [
  rule({
    id: 'images.oversized', area: 'Images', title: 'Pictures are far larger than they are shown', needsBrowser: true,
    why: 'Sending a 2,000 pixel photo to fill a 180 pixel tile wastes most of the download. Shopify\'s CDN resizes for free when the theme asks for a width.',
    impact: 4, impactReason: 'Image weight is the most common cause of a slow first view, and the easiest to remove.', confidence: 0.95, effort: 'minutes',
    fix: 'Ask for the size you need with image_url and let image_tag write the srcset.', code: "{{ product.featured_image | image_url: width: 800 | image_tag:\n  widths: '200, 400, 800',\n  sizes: '(min-width: 900px) 25vw, 50vw' }}",
    check(f) {
      const all = pages(f).filter((p) => p.phone).map((p) => ({ p, big: p.phone!.images.filter((i) => i.naturalW > i.cssW * p.phone!.dpr * 1.6 && i.bytes > 60_000 && !i.src.startsWith('data:')) }))
        .map((x) => ({ ...x, waste: x.big.reduce((n, i) => n + i.bytes * (1 - Math.min(1, ((i.cssW * x.p.phone!.dpr) / i.naturalW) ** 2)), 0) })).sort((a, b) => b.waste - a.waste)[0];
      if (!all || all.waste < 150_000) return null;
      const v = all.p.phone!, first = [...all.big].sort((a, b) => b.bytes - a.bytes)[0];
      return { page: all.p.kind, url: all.p.url, summary: `${all.big.length} ${all.big.length === 1 ? 'picture' : 'pictures'} on the ${all.p.kind} page could be about ${(all.waste / 1e6).toFixed(1)} MB lighter at the size they are shown.`, extent: clamp(all.waste / 3_000_000 + 0.2), evidence: [...region(v, first, `Shown ${first.cssW} px wide, sent ${first.naturalW} px wide`), { type: 'table', label: 'Largest first', columns: ['Picture', 'Sent', 'Needed', 'Weight'], rows: [...all.big].sort((a, b) => b.bytes - a.bytes).slice(0, 6).map((i) => [fileOf(i.src), `${i.naturalW} px`, `${Math.round(i.cssW * v.dpr)} px`, `${kb(i.bytes)} KB`]) }] };
    },
  }),
  rule({
    id: 'images.dimensions', area: 'Images', title: 'Pictures have no width and height',
    why: 'Without both attributes the browser cannot reserve space, so the text below jumps when each picture arrives.',
    impact: 3, impactReason: 'It is the usual cause of a page that jumps, and the fix is mechanical.', confidence: 0.9, effort: 'minutes',
    fix: 'Use image_tag, or add width and height by hand. CSS can still make the picture responsive.', code: '<img src="…" width="{{ image.width }}" height="{{ image.height }}" alt="{{ image.alt | escape }}">',
    check(f) {
      const all = pages(f).map((p) => ({ p, bad: p.doc.images.filter((i) => !i.hidden && i.src && !i.src.startsWith('data:') && !(i.width && i.height)) })).sort((a, b) => b.bad.length - a.bad.length)[0];
      if (!all || all.bad.length < 2) return null;
      return { page: all.p.kind, url: all.p.url, summary: `${all.bad.length} of ${all.p.doc.images.length} pictures on the ${all.p.kind} page do not say how big they are.`, extent: clamp(all.bad.length / Math.max(4, all.p.doc.images.length)), evidence: [snippet(all.bad[0].html, all.bad[0].selector)] };
    },
  }),
  rule({
    id: 'images.lazy-main', area: 'Images', title: 'The main picture is told to wait', needsBrowser: true,
    why: 'loading="lazy" is meant for pictures further down. On the first picture it delays the one thing the shopper is waiting to see.',
    impact: 4, impactReason: 'It directly postpones the most important moment of the page load.', confidence: 0.95, effort: 'minutes',
    fix: 'Load the first picture eagerly and keep lazy loading for the rest.', code: "{%- if forloop.first -%}\n  {{ image | image_url: width: 1600 | image_tag: loading: 'eager', fetchpriority: 'high' }}\n{%- else -%}\n  {{ image | image_url: width: 1600 | image_tag: loading: 'lazy' }}\n{%- endif -%}",
    check(f) {
      for (const p of pages(f)) {
        const v = p.phone;
        if (v?.lcp?.lazy && v.lcp.box && v.lcp.box.y < v.screen) return { page: p.kind, url: p.url, summary: `The main picture on the ${p.kind} page is lazy-loaded.`, extent: 0.8, evidence: [...region(v, v.lcp, 'Marked loading="lazy"'), snippet(v.lcp.html, v.lcp.selector)] };
      }
      return null;
    },
  }),
  rule({
    id: 'images.alt', area: 'Images', title: 'Product pictures have no description',
    why: 'Alt text is how a picture reaches someone using a screen reader, and one of the ways image search understands it.',
    impact: 3, impactReason: 'Without it, a blind shopper cannot tell what is for sale.', confidence: 0.9, effort: 'an hour',
    fix: 'Write alt text for each photo in Shopify admin (Products > product > click the photo), and print it in the theme.', code: 'alt="{{ image.alt | escape }}"',
    check(f) {
      const all = pages(f).map((p) => {
        const inLinks = p.doc.images.filter((i) => !i.hidden && i.src && /\/cdn\/shop\/|cdn\.shopify\.com/.test(i.src));
        return { p, total: inLinks.length, bad: inLinks.filter((i) => i.alt === null || (i.alt.trim() === '' && i.gallery && p.kind === 'product')) };
      }).sort((a, b) => b.bad.length - a.bad.length)[0];
      if (!all?.bad.length) return null;
      const v = all.p.phone, shown = v?.images.find((i) => i.src.split('?')[0] === all.bad[0].src.split('?')[0]);
      return { page: all.p.kind, url: all.p.url, summary: `${all.bad.length} of ${all.total} shop pictures on the ${all.p.kind} page have no alt text.`, extent: clamp(all.bad.length / all.total), evidence: [...region(v, shown, 'No description'), snippet(all.bad[0].html, all.bad[0].selector)] };
    },
  }),
];
