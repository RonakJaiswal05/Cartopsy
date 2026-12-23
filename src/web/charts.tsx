import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { pct } from './ui.tsx';
import './charts.css';

export interface Day { day: number; an: number; ax: number; bn: number; bx: number; low: number; high: number; diff: number }
const L = 46, R = 12, T = 14, B = 30;
const ticksFor = (lo: number, hi: number, n = 5): number[] => { const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw)!; const out: number[] = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-12; v += step) out.push(Math.abs(v) < 1e-12 ? 0 : v); return out.length < 3 && n < 20 ? ticksFor(lo, hi, n * 2) : out; };
/** A chart is drawn at the width it is shown at, so its lettering is the same size on a phone and on a desk. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null), [w, setW] = useState(720);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const look = () => setW((old) => { const s = getComputedStyle(el), now = Math.max(240, Math.round(el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight))); return Math.abs(now - old) > 1 ? now : old; });
    look();
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, w] as const;
}
const signed = (d: number) => `${d >= 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(1)}`;

/**
 * The measured difference over time with the range it could plausibly be. One series (series 1) and its band.
 * `madeUp` sticks a label on the chart itself when the visitors came from the simulator.
 */
export function DifferenceChart({ days, planned, madeUp }: { days: Day[]; planned: number; madeUp?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const [ref, W] = useWidth(), H = W < 480 ? 230 : 280;
  const seen = days.filter((d) => d.an > 1 && d.bn > 1 && d.high < 1);
  void planned;
  if (seen.length < 2) return <p className="empty">The chart appears after two days of visitors.</p>;
  // The first days are so uncertain that they would flatten the rest; the scale follows the last three quarters.
  const calm = seen.slice(Math.floor(seen.length / 4));
  const most = Math.max(...calm.flatMap((d) => [Math.abs(d.low), Math.abs(d.high)])) * 1.1;
  const x = (day: number) => L + ((day - seen[0].day) / Math.max(1, seen.at(-1)!.day - seen[0].day)) * (W - L - R);
  const y = (v: number) => T + ((most - v) / (2 * most)) * (H - T - B);
  const line = (k: 'diff' | 'low' | 'high') => seen.map((d) => `${x(d.day).toFixed(1)},${y(d[k]).toFixed(1)}`);
  const move = (e: PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); const at = ((e.clientX - r.left) / r.width) * W; setHover(seen.reduce((best, d, i) => (Math.abs(x(d.day) - at) < Math.abs(x(seen[best].day) - at) ? i : best), 0)); };
  const h = hover == null ? null : seen[hover], last = seen.at(-1)!;
  const every = Math.max(1, Math.ceil(seen.length / (W < 480 ? 5 : 8)));
  return (
    <div className="plot" ref={ref}>
      <ul className="legend" role="list"><li><i />Difference, B minus A</li><li><i className="plot__band" />Where the true difference plausibly is</li><li><i className="plot__zero" />No difference</li></ul>
      {madeUp && <span className="sticker sticker--hot plot__flag"><b>Made-up visitors</b></span>}
      <svg className="chart" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Difference between B and A by day. On day ${last.day} it is ${signed(last.diff)} points, somewhere between ${signed(last.low)} and ${signed(last.high)}.`} onPointerMove={move} onPointerLeave={() => setHover(null)}>
        <clipPath id="plot-clip"><rect x={L} y={T} width={W - L - R} height={H - T - B} /></clipPath>
        {ticksFor(-most, most, W < 480 ? 4 : 5).map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="rule" /><text x={L - 8} y={y(t) + 4} textAnchor="end">{t === 0 ? '0' : signed(t)}</text></g>)}
        <g clipPath="url(#plot-clip)"><polygon className="band" points={[...line('high'), ...line('low').reverse()].join(' ')} /><polyline className="s1" points={line('diff').join(' ')} /></g>
        <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} className="axis plot__zeroline" />
        {seen.filter((_, i) => i % every === 0).map((d) => <text key={d.day} x={x(d.day)} y={H - 10} textAnchor={d.day === seen[0].day ? 'start' : 'middle'}>{d.day === seen[0].day ? `Day ${d.day}` : d.day}</text>)}
        {h && <g><line x1={x(h.day)} x2={x(h.day)} y1={T} y2={H - B} className="plot__cross" /><circle cx={x(h.day)} cy={y(h.diff)} r="5" className="f1 dot" /></g>}
      </svg>
      {h && <div className="plot__tip" style={{ left: `${(x(h.day) / W) * 100}%` }} data-flip={x(h.day) > W * 0.55}><b>Day {h.day}</b><span>Difference {signed(h.diff)} points</span><span>Could be {signed(h.low)} to {signed(h.high)}</span><span>{(h.an + h.bn).toLocaleString('en-GB')} visitors so far</span></div>}
    </div>
  );
}

/** How likely each size of lift is. Bars left of zero mean B is worse. A is series 2, B is series 3. */
export function LiftChart({ lo, hi, bins }: { lo: number; hi: number; bins: number[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [ref, W] = useWidth(), HH = 200;
  const top = Math.max(...bins), total = bins.reduce((a, b) => a + b, 0) || 1, w = (W - L - R) / bins.length;
  const x = (v: number) => L + ((v - lo) / (hi - lo)) * (W - L - R);
  return (
    <div className="plot" ref={ref}>
      <svg className="chart" width={W} height={HH} viewBox={`0 0 ${W} ${HH}`} role="img" aria-label={`Likely lift of B over A, from ${pct(lo, 0)} to ${pct(hi, 0)}.`} onPointerLeave={() => setHover(null)}>
        {bins.map((b, i) => { const h = (b / top) * (HH - T - B), mid = lo + ((i + 0.5) / bins.length) * (hi - lo); return <g key={i} onPointerEnter={() => setHover(i)}><rect x={L + i * w} y={T} width={w} height={HH - T - B} fill="transparent" /><rect x={L + i * w + 1} y={HH - B - h} width={Math.max(1, w - 2)} height={h} className={mid > 0 ? 'f3' : 'f2'} opacity={hover == null || hover === i ? 1 : 0.5} /></g>; })}
        <line x1={L} x2={W - R} y1={HH - B} y2={HH - B} className="axis" />
        {lo < 0 && hi > 0 && <line x1={x(0)} x2={x(0)} y1={T} y2={HH - B} className="axis plot__zeroline" />}
        {ticksFor(lo, hi, W < 480 ? 4 : 6).filter((t) => x(t) > L + 6 && x(t) < W - R - 6).map((t) => <text key={t} x={x(t)} y={HH - 10} textAnchor="middle">{t > 0 ? '+' : t < 0 ? '−' : ''}{Math.abs(t * 100).toFixed(0)}%</text>)}
      </svg>
      {hover != null && <div className="plot__tip" style={{ left: `${((L + (hover + 0.5) * w) / W) * 100}%` }} data-flip={hover > bins.length * 0.55}><b>{pct(lo + (hover / bins.length) * (hi - lo))} to {pct(lo + ((hover + 1) / bins.length) * (hi - lo))}</b><span>{pct(bins[hover] / total)} likely</span></div>}
    </div>
  );
}
/** The legend of a chart. The first of each pair is the swatch: nothing for series 1, `k2` to `k5` for the others. */
export const Key = ({ items }: { items: [string, ReactNode][] }) => <ul className="legend" role="list">{items.map(([c, t]) => <li key={c}><i className={c} />{t}</li>)}</ul>;
