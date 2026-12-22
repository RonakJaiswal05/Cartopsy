/**
 * Draws every product picture used by the bundled demo stores, then rasterises
 * them with Chromium. Original artwork, made from code; nothing is downloaded.
 * Run: npm run build:images (only needed when the drawings change).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

type Art = { id: string; w: number; h: number; svg: string; original?: boolean };
const arts: Art[] = [];
let uid = 0;
const shade = (hex: string, amt: number) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt)));
  return `#${[n >> 16, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, '0')).join('')}`;
};
const grad = (id: string, stops: [number, string, number?][], dir = 'x1="0" y1="0" x2="1" y2="0"') =>
  `<linearGradient id="${id}" ${dir}>${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient>`;
const weave = (id: string, strength = 0.16) =>
  `<filter id="${id}" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".9 .35" numOctaves="3" seed="4" result="n"/><feColorMatrix in="n" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -${strength * 6} ${strength * 3.4}" result="g"/><feComposite in="g" in2="SourceGraphic" operator="in" result="t"/><feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="t"/></feMerge></filter>`;
const soft = (id: string, d: number) => `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${d}"/></filter>`;

function scene(w: number, h: number, wall: string, table: string, horizon: number, body: string, defs = '') {
  const k = `s${++uid}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs>
  ${grad(`${k}w`, [[0, shade(wall, 0.12)], [1, shade(wall, -0.1)]], 'x1="0" y1="0" x2="1" y2=".6"')}
  ${grad(`${k}t`, [[0, shade(table, 0.06)], [1, shade(table, -0.14)]], 'x1="0" y1="0" x2="0" y2="1"')}
  ${soft('blurS', 10)}${soft('blurL', 34)}${weave('weave')}${weave('weaveSoft', 0.09)}
  <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="9"/><feColorMatrix values="0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .10 0"/></filter>${defs}</defs>
  <rect width="${w}" height="${h}" fill="url(#${k}w)"/>
  <path d="M${w * 0.55} 0L${w} 0L${w} ${horizon}L${w * 0.2} ${horizon}Z" fill="#fff" opacity=".13" filter="url(#blurL)"/>
  <rect y="${horizon}" width="${w}" height="${h - horizon}" fill="url(#${k}t)"/>
  <rect y="${horizon - 2}" width="${w}" height="26" fill="#000" opacity=".07" filter="url(#blurS)"/>
  ${body}<rect width="${w}" height="${h}" filter="url(#grain)" style="mix-blend-mode:overlay"/></svg>`;
}
const shadow = (cx: number, cy: number, rx: number, ry: number, o = 0.3) => `<ellipse cx="${cx + 26}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#1a120a" opacity="${o}" filter="url(#blurS)"/>`;

/* ---------- linen ---------- */
function folded(x: number, y: number, w: number, colours: string[], stripe?: string) {
  const t = 74;
  return shadow(x + w / 2, y + 4, w * 0.54, 26) + colours.map((c, i) => {
    const top = y - t * (i + 1);
    const inset = (i % 2) * 14;
    const X = x + inset, W = w - inset * 1.6;
    const id = `f${++uid}`;
    const band = stripe ? [0.12, 0.17, 0.83, 0.88].map((p) => `<rect x="${X + W * p}" y="${top}" width="9" height="${t}" fill="${stripe}" opacity=".7"/>`).join('') : '';
    return `<defs>${grad(id, [[0, shade(c, 0.16)], [0.35, c], [1, shade(c, -0.22)]], 'x1="0" y1="0" x2="0" y2="1"')}<clipPath id="${id}c"><path d="M${X + 30} ${top}H${X + W - 18}Q${X + W + 14} ${top + t / 2} ${X + W - 18} ${top + t}H${X + 30}Q${X - 20} ${top + t / 2} ${X + 30} ${top}Z"/></clipPath></defs>
    <g filter="url(#weave)"><g clip-path="url(#${id}c)"><rect x="${X - 30}" y="${top}" width="${W + 60}" height="${t}" fill="url(#${id})"/>${band}
    <path d="M${X} ${top + t * 0.36}Q${X + W / 2} ${top + t * 0.3} ${X + W} ${top + t * 0.4}M${X} ${top + t * 0.68}Q${X + W / 2} ${top + t * 0.74} ${X + W} ${top + t * 0.66}" stroke="${shade(c, -0.35)}" stroke-width="3" fill="none" opacity=".55"/></g></g>`;
  }).join('');
}
function cushion(cx: number, cy: number, s: number, c: string, pattern = '') {
  const id = `c${++uid}`; const r = s / 2;
  const d = `M${cx - r} ${cy - r}Q${cx} ${cy - r * 0.8} ${cx + r} ${cy - r}Q${cx + r * 0.84} ${cy} ${cx + r * 0.98} ${cy + r}Q${cx} ${cy + r * 0.86} ${cx - r * 0.98} ${cy + r}Q${cx - r * 0.84} ${cy} ${cx - r} ${cy - r}Z`;
  return `<defs><radialGradient id="${id}" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="${shade(c, 0.22)}"/><stop offset=".6" stop-color="${c}"/><stop offset="1" stop-color="${shade(c, -0.3)}"/></radialGradient><clipPath id="${id}c"><path d="${d}"/></clipPath></defs>
  ${shadow(cx, cy + r * 0.96, r * 0.95, 30, 0.35)}<g filter="url(#weave)"><path d="${d}" fill="url(#${id})"/><g clip-path="url(#${id}c)" opacity=".75">${pattern}</g></g>
  <path d="M${cx - r * 0.9} ${cy - r * 0.9}q${r * 0.3} ${r * 0.3} ${r * 0.34} ${r * 0.6}M${cx + r * 0.88} ${cy + r * 0.88}q-${r * 0.3} -${r * 0.25} -${r * 0.4} -${r * 0.5}" stroke="${shade(c, -0.4)}" stroke-width="5" opacity=".28" fill="none" stroke-linecap="round"/>`;
}
function hanging(x: number, y: number, w: number, h: number, c: string, stripe: string, fringe = false) {
  const id = `h${++uid}`;
  const d = `M${x} ${y}H${x + w}Q${x + w + 8} ${y + h * 0.5} ${x + w - 6} ${y + h}Q${x + w * 0.75} ${y + h - 14} ${x + w * 0.5} ${y + h}Q${x + w * 0.25} ${y + h + 10} ${x + 6} ${y + h - 6}Q${x - 6} ${y + h * 0.5} ${x} ${y}Z`;
  const fr = fringe ? Array.from({ length: Math.floor(w / 9) }, (_, i) => `<path d="M${x + 8 + i * 9} ${y + h - 8}v${26 + (i % 3) * 4}" stroke="${shade(c, -0.1)}" stroke-width="3"/>`).join('') : '';
  return `<defs>${grad(id, [[0, shade(c, -0.1)], [0.14, shade(c, 0.14)], [0.3, shade(c, -0.12)], [0.5, shade(c, 0.12)], [0.66, shade(c, -0.14)], [0.84, shade(c, 0.1)], [1, shade(c, -0.2)]])}<clipPath id="${id}c"><path d="${d}"/></clipPath></defs>
  <path d="${d}" fill="#1a120a" opacity=".25" transform="translate(24 18)" filter="url(#blurS)"/>${fr}<g filter="url(#weave)"><path d="${d}" fill="url(#${id})"/><g clip-path="url(#${id}c)"><rect x="${x - 10}" y="${y + h * 0.72}" width="${w + 20}" height="14" fill="${stripe}" opacity=".85"/><rect x="${x - 10}" y="${y + h * 0.76}" width="${w + 20}" height="30" fill="${stripe}" opacity=".85"/><rect x="${x - 10}" y="${y + h * 0.83}" width="${w + 20}" height="14" fill="${stripe}" opacity=".85"/></g></g>`;
}
const rail = (y: number, w: number) => `<rect x="60" y="${y - 12}" width="${w - 120}" height="20" rx="10" fill="#9c7449"/><rect x="60" y="${y - 12}" width="${w - 120}" height="6" rx="3" fill="#fff" opacity=".3"/>`;
function apron(cx: number, y: number, c: string) {
  const id = `a${++uid}`;
  const d = `M${cx - 105} ${y + 150}H${cx + 105}Q${cx + 130} ${y + 290} ${cx + 240} ${y + 350}L${cx + 262} ${y + 860}Q${cx} ${y + 890} ${cx - 262} ${y + 860}L${cx - 240} ${y + 350}Q${cx - 130} ${y + 290} ${cx - 105} ${y + 150}Z`;
  return `<defs>${grad(id, [[0, shade(c, -0.22)], [0.25, shade(c, 0.1)], [0.5, c], [0.75, shade(c, 0.08)], [1, shade(c, -0.26)]])}</defs>
  <path d="M${cx - 96} ${y + 156}Q${cx - 60} ${y - 20} ${cx} ${y - 30}Q${cx + 60} ${y - 20} ${cx + 96} ${y + 156}" fill="none" stroke="${shade(c, -0.18)}" stroke-width="20"/>
  <path d="${d}" fill="#1a120a" opacity=".28" transform="translate(26 20)" filter="url(#blurS)"/><g filter="url(#weave)"><path d="${d}" fill="url(#${id})"/></g>
  <path d="M${cx - 140} ${y + 480}h280v170q-140 26 -280 0z" fill="${shade(c, 0.05)}" stroke="${shade(c, -0.32)}" stroke-width="5"/><path d="M${cx} ${y + 482}v178" stroke="${shade(c, -0.32)}" stroke-width="4" stroke-dasharray="10 7"/>
  <path d="M${cx - 238} ${y + 370}q-90 40 -120 190M${cx + 238} ${y + 370}q90 40 120 190" stroke="${shade(c, -0.18)}" stroke-width="16" fill="none" stroke-linecap="round"/><circle cx="${cx}" cy="${y - 34}" r="13" fill="#6b4a2b"/>`;
}
function sack(cx: number, base: number, c: string, stripe: string) {
  const id = `k${++uid}`;
  const d = `M${cx - 95} ${base - 470}Q${cx - 60} ${base - 420} ${cx - 160} ${base - 340}Q${cx - 250} ${base - 160} ${cx - 215} ${base}H${cx + 215}Q${cx + 250} ${base - 160} ${cx + 160} ${base - 340}Q${cx + 60} ${base - 420} ${cx + 95} ${base - 470}Q${cx + 40} ${base - 500} ${cx} ${base - 480}Q${cx - 50} ${base - 505} ${cx - 95} ${base - 470}Z`;
  return `<defs>${grad(id, [[0, shade(c, -0.24)], [0.35, shade(c, 0.14)], [0.7, c], [1, shade(c, -0.3)]])}<clipPath id="${id}c"><path d="${d}"/></clipPath></defs>${shadow(cx, base, 240, 28)}
  <g filter="url(#weave)"><path d="${d}" fill="url(#${id})"/><g clip-path="url(#${id}c)"><path d="M${cx - 300} ${base - 90}q300 40 600 0M${cx - 300} ${base - 118}q300 40 600 0" stroke="${stripe}" stroke-width="13" fill="none"/></g></g>
  <path d="M${cx - 66} ${base - 408}q66 26 132 0" stroke="#7a5b38" stroke-width="13" fill="none" stroke-linecap="round"/><path d="M${cx + 30} ${base - 398}q60 60 30 130M${cx + 24} ${base - 398}q-10 70 16 118" stroke="#7a5b38" stroke-width="8" fill="none" stroke-linecap="round"/>
  <path d="M${cx - 60} ${base - 380}q-60 90 -70 190M${cx + 54} ${base - 380}q50 80 60 160" stroke="${shade(c, -0.38)}" stroke-width="5" fill="none" opacity=".4"/>`;
}
const W = 1000, H = 1250;
const linen = (id: string, svg: string) => arts.push({ id: `flax-${id}`, w: W, h: H, svg, original: true });
linen('throw', scene(W, H, '#d9d3c6', '#b99b78', 930, folded(210, 1010, 580, ['#b4694a', '#c98263', '#b4694a', '#d59a7d'])));
linen('throw-2', scene(W, H, '#cfc8b8', '#a98b68', 990, hanging(250, 210, 500, 640, '#b4694a', '#8f4c32', true) + rail(214, W)));
linen('cushion', scene(W, H, '#cdd3cb', '#a88d6d', 940, cushion(470, 740, 560, '#6f7f68') + cushion(660, 850, 360, '#e4dcc8', Array.from({ length: 9 }, (_, i) => `<rect x="${470 + i * 44}" y="640" width="12" height="420" fill="#6f7f68"/>`).join(''))));
linen('towel', scene(W, H, '#e3ddd0', '#c1a883', 1090, hanging(180, 260, 270, 560, '#efe7d6', '#35506b') + hanging(540, 260, 270, 640, '#efe7d6', '#b0492f') + rail(264, W)));
linen('napkins', scene(W, H, '#d6cdbf', '#8f7355', 860, folded(230, 960, 540, ['#d7b34a', '#6f7f68', '#b4694a', '#35506b', '#efe7d6'])));
linen('apron', scene(W, H, '#cbbfae', '#9b7f60', 1170, apron(500, 170, '#35506b')));
linen('bath', scene(W, H, '#dfe2dd', '#cdbfa8', 930, folded(180, 1010, 640, ['#efe9dc', '#c9d2ce', '#efe9dc'], '#7d8f8a')));
linen('bag', scene(W, H, '#d9cdb9', '#a78560', 960, sack(500, 1040, '#eadfc8', '#b0492f')));
linen('cloth', scene(W, H, '#c9cfca', '#e9e0cd', 640,
  `<path d="M0 640Q500 610 1000 640V1250H0Z" fill="#e9e0cd" filter="url(#weave)"/>${[120, 330, 560, 780, 930].map((x, i) => `<path d="M${x} 640Q${x + 30 * (i % 2 ? 1 : -1)} 940 ${x + 12} 1250" stroke="#b9ab8e" stroke-width="${12 + (i % 3) * 7}" opacity=".4" fill="none" filter="url(#blurS)"/>`).join('')}<path d="M0 1080q500 -26 1000 0M0 1120q500 -26 1000 0" stroke="#35506b" stroke-width="13" fill="none" opacity=".85"/>
  ${shadow(500, 640, 190, 20)}<ellipse cx="500" cy="628" rx="210" ry="36" fill="#f6f3ea"/><ellipse cx="500" cy="622" rx="150" ry="22" fill="#dcd6c6"/><path d="M700 640V380q0-34 30-34t30 34v260z" fill="#6f8a7a" opacity=".85"/><path d="M730 346q-20-90-70-130M730 346q14-120 70-170M730 346q0-90 6-190" stroke="#55683f" stroke-width="7" fill="none"/>${[[655, 210], [806, 170], [738, 146], [690, 262], [778, 236]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="28" ry="15" fill="#6f8250" transform="rotate(${(x * 7) % 90} ${x} ${y})"/>`).join('')}`));
arts.push({ id: 'flax-hero', w: 1600, h: 900, original: true, svg: scene(1600, 900, '#cfc6b4', '#a98b68', 660, hanging(1040, 90, 250, 420, '#efe7d6', '#35506b') + hanging(1330, 90, 200, 360, '#b4694a', '#8f4c32') + rail(94, 3200) + folded(180, 760, 470, ['#6f7f68', '#efe7d6', '#d7b34a', '#b4694a']) + cushion(850, 620, 330, '#35506b')) });

/* ---------- coffee ---------- */
const S = 1000;
const metal = (id: string, c: string) => grad(id, [[0, shade(c, -0.45)], [0.14, shade(c, 0.1)], [0.28, shade(c, 0.6)], [0.42, c], [0.75, shade(c, -0.25)], [0.92, shade(c, 0.12)], [1, shade(c, -0.4)]]);
function kettle(cx: number, base: number, k: number, c: string) {
  const id = `m${++uid}`;
  return `<g transform="translate(${cx} ${base}) scale(${k})"><defs>${metal(id, c)}</defs>${shadow(0, 0, 230, 24, 0.4)}
  <path d="M-150-90C-300-110-330-260-380-330Q-392-356-368-356Q-350-352-340-330C-300-250-270-190-150-190Z" fill="url(#${id})"/>
  <path d="M-170 0Q-190-150-120-290H120Q190-150 170 0Z" fill="url(#${id})"/><path d="M-170 0h340l-4 -22H-166z" fill="#000" opacity=".3"/>
  <ellipse cx="0" cy="-290" rx="122" ry="20" fill="${shade(c, 0.15)}"/><path d="M-96-298Q0-352 96-298Q0-280-96-298Z" fill="url(#${id})"/><circle cy="-340" r="19" fill="#2a1c12"/>
  <path d="M118-262Q300-300 292-150Q288-70 196-44" fill="none" stroke="#2a1c12" stroke-width="30" stroke-linecap="round"/><path d="M126-268Q286-300 280-160" fill="none" stroke="#fff" stroke-width="5" opacity=".2" stroke-linecap="round"/></g>`;
}
function mug(cx: number, base: number, k: number, c: string, speck = '#2a2a2a', coffee = false) {
  const id = `g${++uid}`;
  const dots = Array.from({ length: 46 }, (_, i) => `<circle cx="${-108 + ((i * 61) % 216)}" cy="${-20 - ((i * 97) % 200)}" r="${1.4 + (i % 4) * 0.8}" fill="${speck}" opacity=".5"/>`).join('');
  return `<g transform="translate(${cx} ${base}) scale(${k})"><defs>${grad(id, [[0, shade(c, -0.3)], [0.3, shade(c, 0.22)], [0.65, c], [1, shade(c, -0.36)]])}</defs>${shadow(0, 0, 130, 18, 0.35)}
  <path d="M108-190Q220-206 206-112Q196-46 96-50" fill="none" stroke="${shade(c, -0.12)}" stroke-width="27"/><path d="M-116-236L-100-14Q-98 0-80 0H80Q98 0 100-14L116-236Z" fill="url(#${id})"/>${dots}
  <path d="M-102-50L-100-14Q-98 0-80 0H80Q98 0 100-14L102-50Q0-30-102-50Z" fill="#b98d63" opacity=".9"/><ellipse cy="-236" rx="116" ry="24" fill="${shade(c, 0.3)}"/><ellipse cy="-234" rx="102" ry="18" fill="${coffee ? '#3a2114' : shade(c, -0.35)}"/>${coffee ? '<path d="M-60-238q60-10 110 2" stroke="#8a5a38" stroke-width="4" fill="none"/>' : ''}</g>`;
}
function dripper(cx: number, base: number, k: number, c: string) {
  const id = `d${++uid}`;
  return `<g transform="translate(${cx} ${base}) scale(${k})"><defs>${grad(id, [[0, shade(c, -0.32)], [0.3, shade(c, 0.28)], [0.6, c], [1, shade(c, -0.36)]])}</defs>${shadow(0, 0, 190, 20, 0.35)}
  <ellipse cy="-14" rx="180" ry="24" fill="${shade(c, -0.18)}"/><ellipse cy="-22" rx="180" ry="24" fill="${shade(c, 0.08)}"/><path d="M-190-300Q-120-120-66-30H66Q120-120 190-300Z" fill="url(#${id})"/>
  ${[-120, -70, -20, 30, 80].map((x) => `<path d="M${x}-286Q${x * 0.5 + 10}-150 ${x * 0.35}-40" stroke="${shade(c, -0.28)}" stroke-width="5" fill="none" opacity=".45"/>`).join('')}
  <path d="M182-270Q290-260 236-160Q200-110 128-150" fill="none" stroke="${shade(c, -0.12)}" stroke-width="24"/><ellipse cy="-300" rx="192" ry="38" fill="${shade(c, 0.24)}"/><ellipse cy="-298" rx="174" ry="30" fill="#f4eee0"/><path d="M-150-300Q0-250 150-300Q0-190-150-300Z" fill="#d8ccb4"/></g>`;
}
function tin(cx: number, base: number, k: number, c: string, label: string, name: string) {
  const id = `t${++uid}`;
  return `<g transform="translate(${cx} ${base}) scale(${k})"><defs>${metal(id, c)}</defs>${shadow(0, 0, 150, 18, 0.38)}<path d="M-136-330V-14Q0 24 136-14V-330Z" fill="url(#${id})"/><ellipse cy="-330" rx="136" ry="28" fill="${shade(c, 0.25)}"/><path d="M-142-372V-330Q0-286 142-330V-372Z" fill="url(#${id})"/><ellipse cy="-372" rx="142" ry="28" fill="${shade(c, 0.32)}"/>
  <path d="M-96-262Q0-238 96-262V-86Q0-62-96-86Z" fill="${label}"/><circle cy="-186" r="30" fill="none" stroke="${c}" stroke-width="7"/><path d="M-16-186q16-26 32 0q-16 26-32 0" fill="${c}"/><text y="-108" font-family="Rethink Sans,Arial" font-weight="800" font-size="27" text-anchor="middle" fill="${shade(c, -0.4)}">${name}</text></g>`;
}
function carafe(cx: number, base: number, k: number) {
  return `<g transform="translate(${cx} ${base}) scale(${k})">${shadow(0, 0, 170, 20, 0.3)}<path d="M-70-360Q-60-250-150-150Q-196-60-150 0H150Q196-60 150-150Q60-250 70-360Z" fill="#dfeaea" opacity=".45"/><path d="M-164-120Q-190-50-146-6H146Q190-50 164-120Q0-92-164-120Z" fill="#40210f" opacity=".92"/><ellipse cy="-120" rx="164" ry="22" fill="#6b3d20"/>
  <path d="M-70-360Q-60-250-150-150Q-196-60-150 0H150Q196-60 150-150Q60-250 70-360" fill="none" stroke="#fff" stroke-width="6" opacity=".75"/><path d="M-118-140Q-150-70-124-24" stroke="#fff" stroke-width="13" opacity=".5" fill="none" stroke-linecap="round"/><rect x="-78" y="-330" width="156" height="66" rx="10" fill="#8f623a"/><rect x="-78" y="-330" width="50" height="66" rx="10" fill="#fff" opacity=".14"/><path d="M-92-366q-20-4-30-18" stroke="#fff" stroke-width="7" opacity=".8" fill="none"/><ellipse cy="-360" rx="72" ry="13" fill="none" stroke="#fff" stroke-width="6" opacity=".8"/></g>`;
}
function grinder(cx: number, base: number, k: number, c: string) {
  const id = `r${++uid}`, wd = `w${uid}`;
  return `<g transform="translate(${cx} ${base}) scale(${k})"><defs>${metal(id, c)}${grad(wd, [[0, '#6d4526'], [0.4, '#a87343'], [1, '#54331a']])}</defs>${shadow(0, 0, 130, 18, 0.4)}<path d="M-96-210H96V-14Q0 14-96-14Z" fill="url(#${wd})"/><path d="M-96-420H96V-210Q0-190-96-210Z" fill="url(#${id})"/><ellipse cy="-420" rx="96" ry="20" fill="${shade(c, 0.3)}"/>${[-380, -350, -320, -290, -260].map((y) => `<path d="M-96 ${y}q96 22 192 0" stroke="#000" stroke-width="3" opacity=".25" fill="none"/>`).join('')}
  <rect x="-12" y="-478" width="24" height="52" fill="${shade(c, -0.2)}"/><path d="M0-474L230-506" stroke="${shade(c, 0.1)}" stroke-width="16" stroke-linecap="round"/><path d="M0-478L230-510" stroke="#fff" stroke-width="4" opacity=".5"/><path d="M212-520h36q10-76 -4-100q-14-10-28 0q-14 24-4 100z" fill="url(#${wd})"/></g>`;
}
function scale(cx: number, base: number, k: number) {
  return `<g transform="translate(${cx} ${base}) scale(${k})">${shadow(0, 0, 250, 18, 0.4)}<path d="M-230-70H230L250-20Q250 0 230 0H-230Q-250 0-250-20Z" fill="#23262a"/><path d="M-214-96H214L230-70H-230Z" fill="#3a3f45"/><rect x="-84" y="-54" width="168" height="40" rx="5" fill="#0d1512"/><text x="0" y="-22" text-anchor="middle" font-family="monospace" font-size="33" font-weight="700" fill="#e8f3d0">18.0 g</text><circle cx="-160" cy="-34" r="11" fill="#59616a"/><circle cx="160" cy="-34" r="11" fill="#59616a"/></g>`;
}
function papers(cx: number, base: number, k: number) {
  return `<g transform="translate(${cx} ${base}) scale(${k})">${shadow(0, 0, 200, 18, 0.3)}${Array.from({ length: 7 }, (_, i) => `<path d="M${-190 + i * 5} ${-250 - i * 4}Q0 ${-300 - i * 4} ${190 + i * 5} ${-250 - i * 4}L${46 + i * 5} ${-i * 3}H${-46 + i * 5}Z" fill="${i % 2 ? '#f3ecdc' : '#e4d9c1'}" stroke="#c9b992" stroke-width="2"/>`).join('')}<path d="M-60-150h150v70h-120z" fill="#c4512d"/><text x="14" y="-104" text-anchor="middle" font-family="Rethink Sans,Arial" font-weight="800" font-size="26" fill="#fff">100</text></g>`;
}
const coffee = (id: string, svg: string) => arts.push({ id: `kettle-${id}`, w: S, h: S, svg });
const C = { wall: '#c96f43', wall2: '#e3b45c', wall3: '#6f8f8a', dark: '#4a2f22' };
coffee('kettle', scene(S, S, C.wall, '#5a3826', 730, kettle(530, 800, 1.32, '#b9bcc0')));
coffee('kettle-2', scene(S, S, C.wall2, '#7a4b2d', 760, kettle(640, 800, 0.95, '#2f3337') + dripper(270, 640, 0.6, '#efe9dc') + carafe(270, 836, 0.55)));
coffee('dripper', scene(S, S, C.wall3, '#8d6240', 740, dripper(500, 810, 1.45, '#f0ebe0')));
coffee('mug', scene(S, S, C.wall2, '#6b4229', 700, mug(470, 800, 1.7, '#e9e3d6', '#33302c', true)));
coffee('mug-2', scene(S, S, '#d9c7a8', '#6b4229', 700, mug(330, 780, 1.05, '#6f8f8a') + mug(660, 820, 1.2, '#c4512d', '#2b1a10', true)));
coffee('tin', scene(S, S, '#dbc39b', '#8d6240', 740, tin(500, 820, 1.35, '#3d5a56', '#f1e7d2', 'KETTLEWICK')));
coffee('carafe', scene(S, S, '#8aa39b', '#5a3826', 740, carafe(500, 820, 1.4)));
coffee('grinder', scene(S, S, '#e0a94e', '#5a3826', 760, grinder(450, 840, 1.15, '#8e9499')));
coffee('scale', scene(S, S, '#b8c2bb', '#8d6240', 640, scale(500, 780, 1.45) + dripper(500, 654, 0.62, '#f0ebe0')));
coffee('papers', scene(S, S, C.wall, '#7a4b2d', 720, papers(490, 800, 1.5)));
arts.push({ id: 'kettle-hero', w: 1600, h: 800, svg: scene(1600, 800, '#c96f43', '#4a2f22', 590, kettle(1180, 680, 1.15, '#b9bcc0') + dripper(760, 470, 0.7, '#f0ebe0') + carafe(760, 700, 0.66) + mug(420, 690, 0.85, '#e9e3d6', '#33302c', true) + tin(1460, 670, 0.6, '#3d5a56', '#f1e7d2', 'KETTLEWICK')) });

/* ---------- socks ---------- */
const patterns: Record<string, (a: string, b: string, c: string) => string> = {
  stripe: (a, b, c) => Array.from({ length: 26 }, (_, i) => `<rect x="0" y="${i * 48}" width="1000" height="${i % 3 ? 16 : 26}" fill="${[a, b, c][i % 3]}"/>`).join(''),
  dot: (a, b) => Array.from({ length: 260 }, (_, i) => `<circle cx="${(i % 13) * 78 + (Math.floor(i / 13) % 2) * 39}" cy="${Math.floor(i / 13) * 62}" r="15" fill="${i % 4 ? a : b}"/>`).join(''),
  argyle: (a, b, c) => Array.from({ length: 70 }, (_, i) => { const x = (i % 7) * 150 + (Math.floor(i / 7) % 2) * 75, y = Math.floor(i / 7) * 124; return `<path d="M${x} ${y - 124}l75 124l-75 124l-75-124z" fill="${i % 2 ? a : b}"/>`; }).join('') + Array.from({ length: 12 }, (_, i) => `<path d="M${i * 150 - 500} 0l760 1256M${i * 150 + 200} 0l-760 1256" stroke="${c}" stroke-width="4" stroke-dasharray="12 9"/>`).join(''),
  zig: (a, b) => Array.from({ length: 22 }, (_, i) => `<path d="M0 ${i * 58}${'l40 34l40-34'.repeat(14)}" fill="none" stroke="${i % 2 ? a : b}" stroke-width="17"/>`).join(''),
  check: (a, b) => Array.from({ length: 16 }, (_, i) => `<rect x="${i * 74}" width="34" height="1300" fill="${a}" opacity=".6"/><rect y="${i * 80}" width="1000" height="36" fill="${b}" opacity=".55"/>`).join(''),
};
function sock(x: number, y: number, k: number, base: string, cuff: string, pat: string, rot = 0) {
  const id = `s${++uid}`;
  const d = 'M330 60H590Q600 60 600 76V560Q604 640 690 700L850 812Q920 868 880 950Q836 1010 740 990L470 922Q330 880 326 740L318 76Q318 60 330 60Z';
  return `<g transform="translate(${x} ${y}) rotate(${rot} 500 500) scale(${k})"><defs><clipPath id="${id}"><path d="${d}"/></clipPath>${grad(`${id}g`, [[0, '#000', 0.26], [0.3, '#fff', 0.2], [0.55, '#fff', 0], [1, '#000', 0.24]])}</defs>
  <path d="${d}" fill="#120c18" opacity=".3" transform="translate(30 26)" filter="url(#blurS)"/><g filter="url(#weaveSoft)"><path d="${d}" fill="${base}"/><g clip-path="url(#${id})">${pat}<rect x="300" y="40" width="320" height="118" fill="${cuff}"/>${Array.from({ length: 20 }, (_, i) => `<path d="M${322 + i * 15} 60v96" stroke="#000" stroke-width="3" opacity=".14"/>`).join('')}
  <path d="M720 1010Q700 880 800 770L960 860L900 1040Z" fill="${cuff}"/><path d="M310 720Q400 730 470 930L300 940Z" fill="${cuff}"/><rect x="300" y="40" width="320" height="700" fill="url(#${id}g)"/><path d="M330 860Q560 960 860 990L700 1040L320 1000Z" fill="#000" opacity=".16" filter="url(#blurS)"/></g></g></g>`;
}
function socks(id: string, wall: string, base: string, cuff: string, p: keyof typeof patterns, a: string, b: string, c = '#fff') {
  const pat = patterns[p](a, b, c);
  arts.push({ id: `sock-${id}`, w: W, h: H, svg: scene(W, H, wall, wall, H + 40, sock(-190, 130, 0.9, base, cuff, pat, 4) + sock(50, 230, 0.9, base, cuff, pat, -7)) });
}
socks('liquorice', '#f3b7c4', '#2b2440', '#e8503a', 'stripe', '#f4d35e', '#f3b7c4', '#4fa3a5');
socks('dotty', '#f4d35e', '#1f6f78', '#f3efe2', 'dot', '#f3efe2', '#e8503a');
socks('argyle', '#a9d3cf', '#e8503a', '#2b2440', 'argyle', '#2b2440', '#f4d35e', '#f3efe2');
socks('zigzag', '#e9e2d0', '#f4d35e', '#2b2440', 'zig', '#2b2440', '#e8503a');
socks('checkers', '#e88f6b', '#f3efe2', '#1f6f78', 'check', '#1f6f78', '#e8503a');
socks('mint', '#2b2440', '#a9d3cf', '#e8503a', 'stripe', '#f3efe2', '#e8503a', '#2b2440');
socks('plum', '#c9d59b', '#6d3557', '#f4d35e', 'dot', '#f4d35e', '#f3b7c4');
arts.push({ id: 'sock-hero', w: 1600, h: 900, svg: scene(1600, 900, '#f4d35e', '#f4d35e', 960, [['#2b2440', '#e8503a', 'stripe', '#f4d35e', '#f3b7c4', '#4fa3a5'], ['#1f6f78', '#f3efe2', 'dot', '#f3efe2', '#e8503a', ''], ['#e8503a', '#2b2440', 'argyle', '#2b2440', '#f4d35e', '#f3efe2'], ['#a9d3cf', '#e8503a', 'zig', '#2b2440', '#e8503a', ''], ['#6d3557', '#f4d35e', 'dot', '#f4d35e', '#f3b7c4', '']].map(([base, cuff, p, a, b, c], i) => sock(-60 + i * 280, 90 + (i % 2) * 60, 0.72, base, cuff, patterns[p](a, b, c), -6 + (i % 3) * 7)).join('')) });
arts.push({ id: 'sock-gift', w: W, h: H, svg: scene(W, H, '#e8503a', '#c43c2a', 1000, `${shadow(500, 1050, 330, 30)}<path d="M200 560H800V1050H200Z" fill="#f3efe2"/><path d="M600 560H800V1050H600Z" fill="#000" opacity=".08"/><path d="M170 470H830V580H170Z" fill="#fffaf0"/><path d="M170 560H830V584H170Z" fill="#000" opacity=".12"/><rect x="455" y="470" width="90" height="580" fill="#1f6f78"/><path d="M500 470Q330 330 300 420Q290 480 500 470Q670 330 700 420Q710 480 500 470Z" fill="none" stroke="#1f6f78" stroke-width="34" stroke-linejoin="round"/><circle cx="500" cy="470" r="30" fill="#17555c"/>`) });

mkdirSync('theme/demo/images', { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/opt/pw-browsers/chromium' });
const only = process.argv[2];
let total = 0;
for (const a of arts) {
  if (only && !a.id.includes(only)) continue;
  const sizes: [string, number, number][] = [['', 1400, 78], ['_800', 800, 76], ['_400', 400, 74]];
  if (a.original) sizes.push(['_original', 2000, 96]);
  for (const [suffix, width, quality] of sizes) {
    const page = await browser.newPage({ viewport: { width: a.w, height: a.h }, deviceScaleFactor: width / a.w });
    await page.setContent(`<style>*{margin:0}</style>${a.svg}`);
    const buf = await page.screenshot({ type: 'jpeg', quality });
    writeFileSync(`theme/demo/images/${a.id}${suffix}.jpg`, buf);
    total += buf.length;
    await page.close();
  }
}
await browser.close();
writeFileSync('theme/demo/images/index.json', JSON.stringify(Object.fromEntries(arts.map((a) => [a.id, [a.w * (1400 / a.w), Math.round(a.h * (1400 / a.w))]])), null, 1));
console.log(`${arts.length} drawings, ${(total / 1e6).toFixed(1)} MB`);
