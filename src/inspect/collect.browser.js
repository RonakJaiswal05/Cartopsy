/* Runs inside the inspected page, in Chromium's isolated evaluation context. Returns plain data only. */
(() => {
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
  const selectorOf = (el) => {
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && parts.length < 4; n = n.parentElement) {
      const id = n.getAttribute('id'); // a form field named "id" hides form.id
      if (id && !/\d{5,}/.test(id)) { parts.unshift('#' + CSS.escape(id)); break; }
      let part = n.localName;
      const cls = [...n.classList].filter((c) => !/\d{4,}|^is-|^has-|^js-/.test(c)).slice(0, 2);
      if (cls.length) part += '.' + cls.map((c) => CSS.escape(c)).join('.');
      else if (n.parentElement) { const same = [...n.parentElement.children].filter((c) => c.localName === n.localName); if (same.length > 1) part += ':nth-of-type(' + (same.indexOf(n) + 1) + ')'; }
      parts.unshift(part);
    }
    return parts.join(' > ');
  };
  const htmlOf = (el) => { const shell = el.cloneNode(false); const inner = clip(el.textContent, 70); let s = shell.outerHTML; if (inner && s.includes('></')) s = s.replace('></', '>' + inner.replace(/</g, '&lt;') + '</'); return clip(s, 320); };
  const boxOf = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) }; };
  const spot = (el) => el && ({ selector: selectorOf(el), html: htmlOf(el), text: clip(el.textContent || el.value, 80), box: boxOf(el) });
  const visible = (el) => { if (!el.checkVisibility || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false; const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.right > 0 && r.left < innerWidth; };
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
  const ink = canvas.getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { const m = c.match(/^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/); if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]]; ink.clearRect(0, 0, 1, 1); ink.fillStyle = c; ink.fillRect(0, 0, 1, 1); const d = ink.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const blend = (t, b) => [0, 1, 2].map((i) => t[i] * t[3] + b[i] * (1 - t[3])).concat(1);
  const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  /* The solid colour behind an element, or null when an image or gradient makes it unknowable. */
  const backdrop = (el) => {
    const layers = [];
    for (let n = el; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.backgroundImage !== 'none') return null;
      if (Number(s.opacity) < 1) return null;
      const c = rgba(s.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) break;
      if ((s.position === 'absolute' || s.position === 'fixed') && c[3] === 0) return null;
    }
    return layers.reverse().reduce((base, top) => blend(top, base), [255, 255, 255, 1]);
  };
  const lowContrast = [], smallText = [], seen = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node, count = 0; (node = walker.nextNode()) && count < 3000; count++) {
    const el = node.parentElement;
    if (!el || seen.has(el) || node.data.trim().length < 2 || !visible(el)) continue;
    seen.add(el);
    const s = getComputedStyle(el), size = parseFloat(s.fontSize);
    if (size < 12 && innerWidth < 600) smallText.push(el);
    const bg = backdrop(el);
    if (!bg || el.closest('[disabled],[aria-disabled="true"]')) continue;
    const fg = blend(rgba(s.color), bg), [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a), ratio = (hi + 0.05) / (lo + 0.05);
    const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700), needs = large ? 3 : 4.5;
    if (ratio < needs - 0.05) lowContrast.push({ el, ratio: Math.round(ratio * 100) / 100, needs, color: hex(fg), background: hex(bg) });
  }
  const buySelector = 'form[action*="/cart/add"] button[name="add"], form[action*="/cart/add"] [type="submit"], form[action*="/cart/add"] button:not([type="button"]), button[name="add"]';
  const buy = [...document.querySelectorAll(buySelector)].find(visible) || null;
  const priceEl = [...document.querySelectorAll('main [class*="price"], [itemprop="price"], [class*="price"]')].find((e) => visible(e) && /\d/.test(e.textContent) && !e.closest('[class*="recommend"],[class*="card"],header,footer')) || null;
  const targets = innerWidth < 600 ? [...document.querySelectorAll('a[href],button,input:not([type="hidden"]),select,summary')].filter((el) => {
    if (!visible(el)) return false;
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    if (el.localName === 'a' && s.display === 'inline' && el.closest('p,li p,blockquote,.rte')) return false;
    if (Number(s.opacity) === 0) return false;
    return Math.min(r.width, r.height) < 24;
  }) : [];
  const images = [...document.images].filter((i) => visible(i)).slice(0, 80).map((i) => ({ ...spot(i), src: i.currentSrc || i.src, naturalW: i.naturalWidth, naturalH: i.naturalHeight, cssW: Math.round(i.getBoundingClientRect().width), cssH: Math.round(i.getBoundingClientRect().height), loading: i.loading, inFirstScreen: i.getBoundingClientRect().top + scrollY < innerHeight, bytes: 0 }));
  const wide = document.documentElement.scrollWidth - innerWidth;
  const overflowEl = wide > 4 ? [...document.querySelectorAll('body *')].find((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 4 && getComputedStyle(e).position !== 'fixed'; }) : null;

  /* Look and feel, for the studio. */
  const style = (el) => (el ? getComputedStyle(el) : null), body = style(document.body), h = style(document.querySelector('main h1, h1, h2')), b = style(buy || [...document.querySelectorAll('main button, main a[class*="btn"], main a[class*="button"], a[class*="btn"], a[class*="button"], button')].find((e) => visible(e) && rgba(getComputedStyle(e).backgroundColor)[3] > 0.9));
  const family = (s) => (s ? s.fontFamily.split(',')[0].replace(/["']/g, '').trim() : 'sans-serif');
  const bodyBg = rgba(body.backgroundColor)[3] > 0 ? body.backgroundColor : getComputedStyle(document.documentElement).backgroundColor;
  const pageBg = blend(rgba(bodyBg), [255, 255, 255, 1]);
  const link = style([...document.querySelectorAll('main p a, main a')].find(visible));
  const faces = [];
  for (const sheet of document.styleSheets) { let rules; try { rules = sheet.cssRules; } catch { continue; } for (const r of rules || []) if (r instanceof CSSFontFaceRule) { const src = r.style.getPropertyValue('src').match(/url\("?([^")]+)"?\)/); if (src) { try { faces.push({ family: r.style.getPropertyValue('font-family').replace(/["']/g, ''), weight: r.style.getPropertyValue('font-weight') || '400', style: r.style.getPropertyValue('font-style') || 'normal', url: new URL(src[1], sheet.href || location.href).href }); } catch {} } } }
  const used = [family(h), family(body)];
  const tokens = {
    background: hex(pageBg), text: hex(blend(rgba(body.color), pageBg)), button: b && rgba(b.backgroundColor)[3] > 0.5 ? hex(blend(rgba(b.backgroundColor), pageBg)) : hex(blend(rgba(body.color), pageBg)),
    buttonText: b && rgba(b.backgroundColor)[3] > 0.5 ? hex(blend(rgba(b.color), rgba(b.backgroundColor))) : hex(pageBg), accent: link ? hex(blend(rgba(link.color), pageBg)) : hex(blend(rgba(body.color), pageBg)),
    headingFont: used[0], bodyFont: used[1], radius: b ? Math.min(40, Math.round(parseFloat(b.borderTopLeftRadius) || 0)) : 4, fontFaces: faces.filter((f) => used.includes(f.family)).slice(0, 6),
  };
  const lab = window.__storewright || {};
  return {
    lcpMs: lab.lcp ? Math.round(lab.lcp.time) : null, lcp: lab.lcp && lab.lcp.el && lab.lcp.el.isConnected ? { ...spot(lab.lcp.el), url: lab.lcp.url || '', lazy: lab.lcp.el.loading === 'lazy' } : null,
    cls: Math.round((lab.cls || 0) * 1000) / 1000, shifted: [...new Set(lab.shifted || [])].filter((e) => e.isConnected && e.nodeType === 1).slice(0, 4).map(spot), longTaskMs: Math.round(lab.long || 0),
    fcpMs: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0) || null, loadMs: Math.round(performance.getEntriesByType('navigation')[0]?.loadEventEnd || 0) || null,
    images, lowContrast: lowContrast.slice(0, 12).map(({ el, ...rest }) => ({ ...spot(el), ...rest })), smallTargets: targets.slice(0, 12).map(spot), smallText: smallText.slice(0, 8).map(spot), overflow: Math.max(0, wide), overflowBy: spot(overflowEl),
    buy: spot(buy), price: spot(priceEl), h1: spot([...document.querySelectorAll('main h1')].find(visible) || [...document.querySelectorAll('h1')].find(visible)), footer: spot(document.querySelector('footer, [class*="footer"]')), addForm: spot(document.querySelector('form[action*="/cart/add"]')), cartMain: spot(document.querySelector('main')),
    height: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight), tokens,
  };
})();
