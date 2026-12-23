import type { ReactNode } from 'react';
import { CopyButton, Ticks } from './ui.tsx';

/** An access code on a paper label with a strip of tape. It breaks between its groups only. */
export default function CodeCard({ code, label = 'Your access code', children }: { code: string; label?: string; children?: ReactNode }) {
  return (
    <div className="codecard">
      <div className="codecard__tape" aria-hidden="true"><Ticks length={1200} height={26} /></div>
      <p className="codecard__label">{label}</p>
      <code>{code.split('-').map((g, i, all) => <span key={i}>{g}{i < all.length - 1 && '-'}</span>)}</code>
      <div className="codecard__foot"><CopyButton text={code} className="btn">Copy the code</CopyButton>{children}</div>
    </div>
  );
}
