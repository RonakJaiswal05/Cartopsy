/**
 * LEGACY. The tape measure of the old look. Only Report.tsx (Ticks, DownTicks) and Studio.tsx (Tape) still draw it.
 * The new design has no tape: replace these with .progress, .blocks or .seg and delete this file with legacy.css.
 */
import { useRef, type ReactNode } from 'react';

/** Ticks every 10 px, a taller one every 50, a number every 100: real CSS pixels at the given scale. */
export function Ticks({ length, scale = 1, height = 28 }: { length: number; scale?: number; height?: number }) {
  const marks: ReactNode[] = [];
  const step = scale < 0.55 ? 20 : 10;
  for (let px = step; px < length; px += step) {
    const x = px * scale, major = px % 100 === 0;
    marks.push(<line key={px} x1={x} x2={x} y1={height} y2={height - (major ? 13 : px % 50 === 0 ? 10 : 6)} />);
    if (major && x < length * scale - 22) marks.push(<text key={`t${px}`} x={x + 3} y={height - 12}>{px}</text>);
  }
  return <svg className="ticks" width={length * scale} height={height} aria-hidden="true">{marks}</svg>;
}
/** The same tape hung down the side of a page. One unit is one CSS pixel of the page that was measured. */
export function DownTicks({ length, unit = 1, width = 40, height }: { length: number; unit?: number; width?: number; height?: number }) {
  const marks: ReactNode[] = [], step = 10 * unit, w = width * unit;
  for (let i = 1; i * step < length; i++) {
    const y = i * step, major = i % 10 === 0;
    marks.push(<line key={i} x1={0} x2={(major ? 16 : i % 5 === 0 ? 11 : 6) * unit} y1={y} y2={y} strokeWidth={unit} />);
    if (major && y < length - 20 * unit) marks.push(<text key={`t${i}`} x={w - 3 * unit} y={y + 13 * unit} textAnchor="end" style={{ fontSize: 11 * unit }}>{y}</text>);
  }
  return <svg className="ticks" viewBox={`0 0 ${w} ${length}`} height={height} aria-hidden="true">{marks}</svg>;
}
/** A tape measure pulled out to a width. Drag its end, or use the arrow keys. */
export function Tape({ width, scale, min, max, onChange }: { width: number; scale: number; min: number; max: number; onChange: (w: number) => void }) {
  const start = useRef<{ x: number; w: number; s: number } | null>(null);
  const clamp = (w: number) => Math.round(Math.min(max, Math.max(min, w)));
  return (
    <div className="tape" style={{ width: width * scale }}>
      <Ticks length={width} scale={scale} />
      <button type="button" className="tape__hook" role="slider" aria-label="Preview width in pixels" aria-valuemin={min} aria-valuemax={max} aria-valuenow={width}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = { x: e.clientX, w: width, s: scale }; }}
        onPointerMove={(e) => { const s = start.current; if (s) onChange(clamp(s.w + ((e.clientX - s.x) * 2) / s.s)); }}
        onPointerUp={() => (start.current = null)} onPointerCancel={() => (start.current = null)}
        onKeyDown={(e) => { const d = { ArrowLeft: -10, ArrowDown: -10, ArrowRight: 10, ArrowUp: 10, PageDown: -100, PageUp: 100 }[e.key]; if (d) { e.preventDefault(); onChange(clamp(width + d)); } if (e.key === 'Home') onChange(min); if (e.key === 'End') onChange(max); }}>
        <span>{width}</span>
      </button>
    </div>
  );
}

