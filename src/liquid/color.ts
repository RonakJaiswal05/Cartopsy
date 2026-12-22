/** Colour settings behave like Shopify's color drop: they print as a hex and expose channels. */
export class ColorDrop {
  red; green; blue; alpha; rgb; rgba;
  constructor(r: number, g: number, b: number, a = 1) {
    this.red = r; this.green = g; this.blue = b; this.alpha = a;
    this.rgb = `${r} ${g} ${b}`;
    this.rgba = `${r} ${g} ${b} / ${a}`;
  }
  toString() {
    if (this.alpha < 1) return `rgba(${this.red}, ${this.green}, ${this.blue}, ${this.alpha})`;
    return '#' + [this.red, this.green, this.blue].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('');
  }
}

export function parseColor(input: unknown): ColorDrop | null {
  if (input instanceof ColorDrop) return input;
  const s = String(input ?? '').trim();
  let m = s.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return new ColorDrop(n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1);
  }
  m = s.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+)(%?))?\s*\)$/i);
  if (m) return new ColorDrop(+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4] / (m[5] ? 100 : 1));
  return null;
}

const channel = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
export const luminance = (c: ColorDrop) => 0.2126 * channel(c.red) + 0.7152 * channel(c.green) + 0.0722 * channel(c.blue);
/** WCAG 2 contrast ratio, 1 to 21. */
export function contrast(a: ColorDrop, b: ColorDrop): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** Blend a translucent colour over a solid one. */
export const over = (top: ColorDrop, base: ColorDrop) => {
  const mix = (t: number, b: number) => t * top.alpha + b * (1 - top.alpha);
  return new ColorDrop(mix(top.red, base.red), mix(top.green, base.green), mix(top.blue, base.blue));
};
export const mix = (a: ColorDrop, b: ColorDrop, percentA: number) => over(new ColorDrop(a.red, a.green, a.blue, percentA / 100), b);
/** Black or white, whichever reads better on this colour. */
export const readableOn = (bg: ColorDrop) => (contrast(bg, new ColorDrop(255, 255, 255)) >= contrast(bg, new ColorDrop(17, 17, 17)) ? '#ffffff' : '#111111');
