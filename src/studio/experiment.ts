/**
 * Builds one section file that holds two variants of the same section.
 *
 * Both variants are rendered by Liquid inside <template> elements, which the
 * browser parses but does not show, load or run. A short inline script picks
 * one and puts it in place while the page is still being parsed, so the
 * shopper never sees the other one and nothing flickers.
 */
import { splitSection, type SectionInstance, type SectionSchema, type Setting } from '../liquid/schema.ts';
import { customise, writeSchema } from './export.ts';

export interface ExperimentOptions { key: string; collector: string; shareB?: number; control: 'variant' | 'nothing' }

const isInput = (s: Setting) => !!s.id && s.type !== 'header' && s.type !== 'paragraph';
/** Variant settings get an a_ or b_ prefix, in the markup and in the schema alike. */
const prefixMarkup = (markup: string, v: 'a' | 'b') => markup.replace(/section\.settings\.(\w+)/g, `section.settings.${v}_$1`);
const prefixVisible = (expr: string | undefined, v: 'a' | 'b') => expr?.replace(/section\.settings\.(\w+)/g, `section.settings.${v}_$1`);

/** Runs before first paint. No dependencies, a little over 2 KB before compression. */
export const PICKER = `(function (el) {
  var key = el.dataset.key, share = Number(el.dataset.share), url = el.dataset.collector;
  function read(name) { var m = document.cookie.match('(?:^|; )' + name + '=([^;]*)'); return m ? decodeURIComponent(m[1]) : ''; }
  function write(name, value) { document.cookie = name + '=' + encodeURIComponent(value) + '; path=/; max-age=7776000; SameSite=Lax'; }
  var privacy = window.Shopify && window.Shopify.customerPrivacy;
  var allowed = !(privacy && privacy.analyticsProcessingAllowed && !privacy.analyticsProcessingAllowed()) && navigator.globalPrivacyControl !== true;
  var id = read('_sw_v');
  if (!id) { id = Array.from(crypto.getRandomValues(new Uint32Array(3)), function (n) { return n.toString(36); }).join(''); if (allowed) write('_sw_v', id); }
  var hash = 2166136261, text = id + ':' + key;
  for (var i = 0; i < text.length; i++) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 16777619); }
  hash ^= hash >>> 16; hash = Math.imul(hash, 2246822507); hash ^= hash >>> 13;
  var variant = (hash >>> 0) % 10000 < share * 10000 ? 'b' : 'a';
  var forced = new URLSearchParams(location.search).get('sw_variant');
  if (forced === 'a' || forced === 'b') variant = forced;
  var chosen = el.querySelector('template[data-variant="' + variant + '"]');
  if (chosen) el.append(chosen.content.cloneNode(true));
  el.dataset.variant = variant;
  if (!allowed || forced || !url) return;
  var tests = read('_sw_t').split('|').filter(function (t) { return t && t.split(':')[0] !== key; }).slice(-5);
  write('_sw_t', tests.concat(key + ':' + variant).join('|'));
  function send(event) { var body = JSON.stringify({ k: key, v: id, b: variant, e: event }); if (!(navigator.sendBeacon && navigator.sendBeacon(url, body))) fetch(url, { method: 'POST', body: body, keepalive: true, mode: 'no-cors' }); }
  send('view');
  var added = false;
  function add() { if (!added) { added = true; send('cart'); } }
  document.addEventListener('submit', function (e) { if (/\\/cart\\/add/.test(e.target.action || '')) add(); });
  try { new PerformanceObserver(function (l) { if (l.getEntries().some(function (e) { return /\\/cart\\/add/.test(e.name); })) add(); }).observe({ type: 'resource' }); } catch (e) {}
})(document.currentScript.parentElement);`;

export function buildExperiment(source: string, name: string, a: SectionInstance, b: SectionInstance, opts: ExperimentOptions): { name: string; source: string } {
  const own = `${name}-ab`;
  const { schema: aSchema } = splitSection(customise(source, a));
  const { schema: bSchema } = splitSection(customise(source, { ...b, blocks: a.blocks }));
  const parts = splitSection(source);
  const markup = parts.markup.replaceAll(`sections.${name}.`, `sections.${own}.`);
  const settings: Setting[] = [
    { type: 'header', content: 'Test' },
    { type: 'text', id: 'sw_key', label: 'Test key', default: opts.key, info: 'Must match the key in Storewright.' },
    { type: 'text', id: 'sw_collector', label: 'Collector address', default: opts.collector || undefined, info: 'Where results are sent. Empty means nothing is recorded.' },
    { type: 'range', id: 'sw_share', label: 'Visitors who see B', min: 0, max: 100, step: 5, unit: '%', default: Math.round((opts.shareB ?? 0.5) * 100), info: 'Choose this before you start. Changing it halfway spoils the result.' },
  ];
  const add = (v: 'a' | 'b', list: Setting[] = []) => {
    settings.push({ type: 'header', content: `Variant ${v.toUpperCase()}` });
    for (const s of list) settings.push(isInput(s) ? { ...s, id: `${v}_${s.id}`, visible_if: prefixVisible(s.visible_if, v) } : s.type === 'header' ? { ...s, content: `${v.toUpperCase()}: ${s.content}` } : s);
  };
  if (opts.control === 'variant') add('a', aSchema.settings);
  add('b', bSchema.settings);
  const schema: SectionSchema = { ...parts.schema, name: `${parts.schema.name.slice(0, 17)} test`, limit: 1, settings, presets: [{ name: `${parts.schema.name.slice(0, 17)} test`, ...(aSchema.presets?.[0].blocks ? { blocks: aSchema.presets[0].blocks } : {}) }] };

  const body = `{%- comment -%}
  Two variants of "${parts.schema.name}" for an A/B test, made with Storewright.
  Variant A: ${opts.control === 'nothing' ? 'the page as it is today, without this section' : 'the settings under Variant A'}.
  Preview either one by adding ?sw_variant=a or ?sw_variant=b to the address.
{%- endcomment -%}
<div class="sw-ab" data-key="{{ section.settings.sw_key | escape }}" data-collector="{{ section.settings.sw_collector | escape }}" data-share="{{ section.settings.sw_share | divided_by: 100.0 }}">
<template data-variant="a">
${opts.control === 'variant' ? prefixMarkup(markup, 'a') : ''}
</template>
<template data-variant="b">
${prefixMarkup(markup, 'b')}
</template>
<script>${PICKER}</script>
</div>`;
  const tags = `${parts.css ? `\n\n{% stylesheet %}\n${parts.css}\n{% endstylesheet %}` : ''}${parts.js ? `\n\n{% javascript %}\n${parts.js}\n{% endjavascript %}` : ''}`;
  return { name: own, source: writeSchema(`${body}${tags}\n\n{% schema %}\n{% endschema %}\n`, schema) };
}

/** For Settings > Customer events > Add custom pixel. Checkout cannot be reached from a theme, so purchases are counted here. */
export const pixelCode = (collector: string) => `// Storewright: counts finished orders for running tests. Sends no order or customer details.
analytics.subscribe('checkout_completed', async () => {
  const visitor = await browser.cookie.get('_sw_v');
  const tests = decodeURIComponent((await browser.cookie.get('_sw_t')) || '').split('|').filter(Boolean);
  if (!visitor) return;
  for (const test of tests) {
    const [key, variant] = test.split(':');
    fetch(${JSON.stringify(collector)}, {
      method: 'POST',
      keepalive: true,
      body: JSON.stringify({ k: key, v: visitor, b: variant, e: 'order' }),
    });
  }
});
`;
