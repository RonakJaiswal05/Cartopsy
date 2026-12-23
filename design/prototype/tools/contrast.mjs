// Measures the colour pairs the design system relies on (WCAG 2.x contrast) and how far apart the
// chart colours stay for people with the three common kinds of colour blindness. Run: node contrast.mjs
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (h) => { const [r, g, b] = hex(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const L = { paper: '#f2f1ea', sheet: '#ffffff', wash: '#e6e4da', ink: '#121210', ink2: '#4b4a43', hair: '#8a887c', hot: '#f5450f', sun: '#ffe227', mint: '#4fe0a0', sky: '#9fd6ff', stamp: '#1a34d1', hotInk: '#ad2405', sunInk: '#6b5200', mintInk: '#0a6638', onTag: '#121210' };
const D = { paper: '#121210', sheet: '#1d1d1a', wash: '#2a2a26', ink: '#f2f1ea', ink2: '#b9b8ad', hair: '#85847a', hot: '#f5450f', sun: '#ffe227', mint: '#4fe0a0', sky: '#9fd6ff', stamp: '#a9b8ff', hotInk: '#ff9273', sunInk: '#ffe227', mintInk: '#4fe0a0', onTag: '#121210' };
const pairs = [
  ['ink', 'paper', 4.5], ['ink', 'sheet', 4.5], ['ink', 'wash', 4.5], ['ink2', 'paper', 4.5], ['ink2', 'sheet', 4.5], ['ink2', 'wash', 4.5],
  ['stamp', 'paper', 4.5], ['stamp', 'sheet', 4.5], ['stamp', 'wash', 4.5], ['hotInk', 'paper', 4.5], ['hotInk', 'sheet', 4.5], ['hotInk', 'wash', 4.5], ['sunInk', 'paper', 4.5], ['sunInk', 'sheet', 4.5], ['mintInk', 'paper', 4.5], ['mintInk', 'sheet', 4.5],
  ['onTag', 'hot', 4.5], ['onTag', 'sun', 4.5], ['onTag', 'mint', 4.5], ['onTag', 'sky', 4.5],
  ['hair', 'paper', 3], ['hair', 'sheet', 3], ['hot', 'paper', 3], ['hot', 'sheet', 3],
];
for (const [name, t] of [['light', L], ['dark', D]]) {
  console.log(`\n${name}`);
  for (const [a, b, need] of pairs) {
    if (name === 'dark' && a === 'hot' && b !== 'paper' && b !== 'sheet') continue;
    const r = ratio(t[a], t[b]);
    console.log(`${r >= need ? 'ok  ' : 'FAIL'} ${a.padEnd(8)} on ${b.padEnd(6)} ${t[a]} / ${t[b]}  ${r.toFixed(2)}:1 (needs ${need})`);
  }
}

// Chart colours: simulate (Machado 2009, severity 1.0) and measure the smallest difference in OKLab.
const sim = { protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]], deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]], tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]] };
const oklab = ([r, g, b]) => { const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b); return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; };
const see = (h, m) => { const c = hex(h).map(lin); return oklab(m ? m.map((row) => Math.min(1, Math.max(0, row[0] * c[0] + row[1] * c[1] + row[2] * c[2]))) : c); };
const dE = (a, b) => 100 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const charts = { light: { ground: '#ffffff', c: ['#121210', '#1a34d1', '#f5450f', '#8a0f4f', '#6c7cf5'] }, dark: { ground: '#1d1d1a', c: ['#f2f1ea', '#5f78ff', '#ff5a2a', '#2fc7a0', '#e0c400'] } };
for (const [name, { ground, c }] of Object.entries(charts)) {
  console.log(`\nchart colours, ${name}`);
  c.forEach((x, i) => console.log(`${ratio(x, ground) >= 3 ? 'ok  ' : 'FAIL'} series ${i + 1} ${x} on ${ground} ${ratio(x, ground).toFixed(2)}:1 (needs 3)`));
  for (const [kind, m] of [['normal', null], ...Object.entries(sim)]) {
    let worst = [999, 0, 0];
    for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) { const d = dE(see(c[i], m), see(c[j], m)); if (d < worst[0]) worst = [d, i + 1, j + 1]; }
    console.log(`${worst[0] >= 10 ? 'ok  ' : 'FAIL'} ${kind.padEnd(7)} closest pair ${worst[1]}-${worst[2]}: ${worst[0].toFixed(1)} (needs 10)`);
  }
}
