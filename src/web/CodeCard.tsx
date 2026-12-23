import type { ReactNode } from 'react';
import { CopyButton } from './ui.tsx';

/** An access code in a code block with its copy button. It breaks between its groups only. */
export default function CodeCard({ code, label = 'Your access code', children }: { code: string; label?: string; children?: ReactNode }) {
  return (
    <div className="code codecard">
      <header><span>{label}</span><CopyButton text={code} className="btn btn--small">Copy the code</CopyButton></header>
      <pre><code>{code.split('-').map((g, i, all) => <span key={i}>{g}{i < all.length - 1 && '-'}</span>)}</code></pre>
      {children && <div className="codecard__foot">{children}</div>}
    </div>
  );
}
