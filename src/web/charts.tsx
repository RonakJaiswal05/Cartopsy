import { useState, type PointerEvent, type ReactNode } from 'react';
import { pct } from './ui.tsx';

export interface Day { day: number; an: number; ax: number; bn: number; bx: number; low: number; high: number; diff: number }
const W = 720, H = 280, L = 62, R = 16, T = 14, B = 34;
const ticksFor = (lo: number, hi: number, n = 5) => { const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw)!; const out: number[] = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-12; v += step) out.push(Math.abs(v) < 1e-12 ? 0 : v); return out; };

/** The measured difference over time with the range it could plausibly be. One series, so no legend. */
export function DifferenceChart({ days, planned }: { days: Day[]; planned: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const seen = days.filter((d) => d.an > 1 && d.bn > 1 && d.high < 1);
  if (seen.length < 2) return <p className="empty">The chart appears after two days of visitors.</p>;
  // The first days are so uncertain that they would flatten the rest; the scale follows the last three quarters.
  const calm = seen.slice(Math.floor(seen.length / 4));
  const most = Math.max(...calm.flatMap((d) => [Math.abs(d.low), Math.abs(d.high)])) * 1.1;
  const x = (day: number) => L + ((day - seen[0].day) / Math.max(1, seen.at(-1)!.day - seen[0].day)) * (W - L - R);
  const y = (v: number) => T + ((most - v) / (2 * most)) * (H - T - B);
  const line = (k: 'diff' | 'low' | 'high') => seen.map((d) => `${x(d.day).toFixed(1)},${y(d[k]).toFixed(1)}`);
  const pts = (d: number) => `${d >= 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(1)}`;
  const move = (e: PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); const at = ((e.clientX - r.left) / r.width) * W; setHover(seen.reduce((best, d, i) => (Math.abs(x(d.day) - at) < Math.abs(x(seen[best].day) - at) ? i : best), 0)); };
  const h = hover == null ? null : seen[hover];
  void planned;
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Difference between B and A by day. On day ${seen.at(-1)!.day} it is ${pts(seen.at(-1)!.diff)} points, somewhere between ${pts(seen.at(-1)!.low)} and ${pts(seen.at(-1)!.high)}.`} onPointerMove={move} onPointerLeave={() => setHover(null)}>
        <clipPath id="plot"><rect x={L} y={T} width={W - L - R} height={H - T - B} /></clipPath>
        {ticksFor(-most, most).map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="grid" /><text x={L - 8} y={y(t) + 4} textAnchor="end">{t === 0 ? '0' : pts(t)}</text></g>)}
        <g clipPath="url(#plot)"><polygon className="band" points={[...line('high'), ...line('low').reverse()].join(' ')} /><polyline className="diff" points={line('diff').join(' ')} /></g>
        <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} className="zero" />
        {seen.filter((_, i) => i % Math.max(1, Math.ceil(seen.length / 8)) === 0).map((d) => <text key={d.day} x={x(d.day)} y={H - 12} textAnchor="middle">{d.day}</text>)}
        <text x={W - R} y={H - 12} textAnchor="end" className="axis">day</text>
        {h && <g><line x1={x(h.day)} x2={x(h.day)} y1={T} y2={H - B} className="cross" /><circle cx={x(h.day)} cy={y(h.diff)} r="4.5" className="dot" /></g>}
      </svg>
      {h && <div className="tip" style={{ left: `${(x(h.day) / W) * 100}%` }} data-flip={x(h.day) > W * 0.6}><b>Day {h.day}</b><span>Difference {pts(h.diff)} points</span><span>Could be {pts(h.low)} to {pts(h.high)}</span><span>{(h.an + h.bn).toLocaleString('en-GB')} visitors so far</span></div>}
    </div>
  );
}

/** How likely each size of lift is. Bars left of zero mean B is worse. */
export function LiftChart({ lo, hi, bins }: { lo: number; hi: number; bins: number[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(...bins), total = bins.reduce((a, b) => a + b, 0) || 1, w = (W - L - R) / bins.length, HH = 200;
  const x = (v: number) => L + ((v - lo) / (hi - lo)) * (W - L - R);
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${HH}`} role="img" aria-label={`Likely lift of B over A, from ${pct(lo, 0)} to ${pct(hi, 0)}.`} onPointerLeave={() => setHover(null)}>
        {bins.map((b, i) => { const h = (b / top) * (HH - T - B), mid = lo + ((i + 0.5) / bins.length) * (hi - lo); return <g key={i} onPointerEnter={() => setHover(i)}><rect x={L + i * w} y={T} width={w} height={HH - T - B} fill="transparent" /><rect x={L + i * w + 1} y={HH - B - h} width={Math.max(1, w - 2)} height={h} rx={h > 3 ? 2 : 0} className={mid > 0 ? 'bar-b' : 'bar-a'} opacity={hover == null || hover === i ? 1 : 0.55} /></g>; })}
        <line x1={L} x2={W - R} y1={HH - B} y2={HH - B} className="grid" />
        {lo < 0 && hi > 0 && <line x1={x(0)} x2={x(0)} y1={T} y2={HH - B} className="zero" />}
        {ticksFor(lo, hi, 6).filter((t) => x(t) > L + 6 && x(t) < W - R - 6).map((t) => <text key={t} x={x(t)} y={HH - 12} textAnchor="middle">{t > 0 ? '+' : t < 0 ? '−' : ''}{Math.abs(t * 100).toFixed(0)}%</text>)}
      </svg>
      {hover != null && <div className="tip" style={{ left: `${((L + (hover + 0.5) * w) / W) * 100}%` }} data-flip={hover > bins.length * 0.6}><b>{pct(lo + (hover / bins.length) * (hi - lo))} to {pct(lo + ((hover + 1) / bins.length) * (hi - lo))}</b><span>{pct(bins[hover] / total)} likely</span></div>}
    </div>
  );
}
export const Key = ({ items }: { items: [string, ReactNode][] }) => <ul className="key" role="list">{items.map(([c, t]) => <li key={c}><i className={c} />{t}</li>)}</ul>;
