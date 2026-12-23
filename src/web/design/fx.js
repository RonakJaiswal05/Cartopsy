/**
 * The moving parts of the design system, without a framework. Call startFx() once; it watches the page,
 * so React can add and remove nodes freely. Everything here is decoration: with scripts off, or with
 * reduced motion, the page is complete and still.
 *
 *   data-fx="slap|print|stamp"  bring the element in when it is first seen (style="--i:2" to stagger)
 *   .plan                       swings once when seen, and sways after the pointer inside a .rail
 *   data-count="74"             counts up to the number when seen
 *   data-throw="A|B|C"          a click or tap inside sticks the next of these words where it landed
 *   data-pointer                gets --px and --py (-1 to 1) from the pointer; .drift children follow
 *   data-story                  the last [data-step] above the middle of the window sets data-at="n" and
 *                               --y (from that step's data-y) on it; [data-when="n"] descendants get
 *                               .is-on once n is reached and .is-now while it is the current one
 *   data-barcode="A7F3-0042"    draws bars for that text
 *   .readbar                    gets --read, how far down the page you are
 */
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const SEEN = '[data-fx], .plan, [data-count]';
let started = false;

function count(el) {
  const to = Number(el.dataset.count), t0 = performance.now(), ms = 900;
  if (!Number.isFinite(to) || still()) return;
  const step = (t) => { const p = Math.min(1, (t - t0) / ms); el.textContent = String(Math.round(to * (1 - (1 - p) ** 3))); if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
function barcode(el) {
  const text = el.dataset.barcode || '', stops = [];
  let x = 0;
  for (const ch of `*${text}*`) {
    const bits = (ch.charCodeAt(0) * 37 + 11) % 512;
    for (let i = 0; i < 5; i++) { const bar = ((bits >> (i * 2)) & 3) + 1, gap = ((bits >> (i + 1)) & 1) + 1; stops.push(`currentColor ${x}px ${x + bar}px`, `#0000 ${x + bar}px ${x + bar + gap}px`); x += bar + gap; }
    x += 2;
  }
  el.style.background = `linear-gradient(90deg, ${stops.join(',')}) 0 0 / ${x}px 100% repeat-x`;
}
function story(box) {
  const steps = [...box.querySelectorAll('[data-step]')];
  if (!steps.length) return;
  const mid = innerHeight * 0.55;
  let at = -1;
  steps.forEach((s, i) => { if (s.getBoundingClientRect().top < mid) at = i; });
  if (box.dataset.at === String(at)) return;
  box.dataset.at = String(at);
  box.style.setProperty('--at', String(Math.max(0, at)));
  box.style.setProperty('--y', steps[Math.max(0, at)].dataset.y || '0');
  steps.forEach((s, i) => s.classList.toggle('is-on', i === at));
  box.querySelectorAll('[data-when]').forEach((el) => { const n = Number(el.dataset.when); el.classList.toggle('is-on', n <= at); el.classList.toggle('is-now', n === at); });
}

export function startFx(root = document) {
  if (started || typeof window === 'undefined') return;
  started = true;
  const html = document.documentElement;
  html.classList.add('fx');

  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); if (e.target.dataset.count) count(e.target); seen.unobserve(e.target); }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.15 });
  const adopt = (node) => {
    if (!(node instanceof Element)) return;
    const all = [...(node.matches(SEEN) ? [node] : []), ...node.querySelectorAll(SEEN)];
    all.forEach((el) => { if (!el.classList.contains('is-in')) seen.observe(el); });
    [...(node.matches('[data-barcode]') ? [node] : []), ...node.querySelectorAll('[data-barcode]')].forEach(barcode);
  };
  adopt(root === document ? document.body : root);
  new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach(adopt))).observe(document.body, { childList: true, subtree: true });

  // Scroll: reading progress and scroll stories, at most once a frame.
  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const bar = document.querySelector('.readbar');
      if (bar) bar.style.setProperty('--read', String(Math.min(1, scrollY / Math.max(1, html.scrollHeight - innerHeight))));
      document.querySelectorAll('[data-story]').forEach(story);
    });
  };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll, { passive: true });
  onScroll();

  // Pointer: tags sway after it, drifting stickers lean towards it.
  let lastX = 0, rest;
  addEventListener('pointermove', (e) => {
    if (still() || e.pointerType === 'touch') return;
    const t = e.target instanceof Element ? e.target : null;
    const rail = t?.closest('.rail');
    if (rail) {
      const push = Math.max(-1, Math.min(1, (e.clientX - lastX) / 24));
      rail.querySelectorAll('.plan').forEach((p) => { const r = p.getBoundingClientRect(), near = Math.max(0, 1 - Math.abs(e.clientX - (r.left + r.width / 2)) / (r.width * 1.2)); p.style.setProperty('--sway', `${(-push * 3.2 * near).toFixed(2)}deg`); });
      clearTimeout(rest);
      rest = setTimeout(() => rail.querySelectorAll('.plan').forEach((p) => p.style.setProperty('--sway', '0deg')), 140);
    }
    lastX = e.clientX;
    const box = t?.closest('[data-pointer]');
    if (box) { const r = box.getBoundingClientRect(); box.style.setProperty('--px', ((e.clientX - r.left) / r.width * 2 - 1).toFixed(3)); box.style.setProperty('--py', ((e.clientY - r.top) / r.height * 2 - 1).toFixed(3)); }
  }, { passive: true });

  // Throwing stickers. Clicks on anything you can use are left alone.
  const fills = ['hot', 'sun', 'mint', 'sky', 'white'];
  addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null, box = t?.closest('[data-throw]');
    if (!box || t.closest('a, button, input, select, textarea, label, summary, [role="button"]')) return;
    const words = (box.dataset.throw || '').split('|').filter(Boolean), n = Number(box.dataset.thrown || 0);
    if (!words.length) return;
    const r = box.getBoundingClientRect(), s = document.createElement('span');
    s.className = `sticker sticker--${fills[n % fills.length]} thrown`;
    s.setAttribute('aria-hidden', 'true');
    s.style.cssText = `left:${(((e.clientX - r.left) / r.width) * 100).toFixed(2)}%;top:${(((e.clientY - r.top) / r.height) * 100).toFixed(2)}%;--tilt:${((n * 47) % 17) - 8}deg`;
    s.innerHTML = '<b></b>';
    s.firstChild.textContent = words[n % words.length];
    box.append(s);
    box.dataset.thrown = String(n + 1);
    const old = box.querySelectorAll('.thrown');
    if (old.length > 12) old[0].remove();
  });
}
export default startFx;
