/** A small picture of what each section looks like, so the list can be scanned by shape. */
import type { ReactNode } from 'react';
const art: Record<string, ReactNode> = {
  'before-after': <><rect x="8" y="11" width="26" height="20" rx="2" /><path d="M21 7v28" /><rect data-f="" data-d="" x="9" y="12" width="11" height="18" /></>,
  'bundle-builder': <><rect x="7" y="13" width="9" height="11" rx="1.5" /><rect x="26" y="13" width="9" height="11" rx="1.5" /><path d="M21 15v7M17.5 18.500h7M7 31h28" /></>,
  'comparison-table': <><rect x="8" y="9" width="26" height="24" rx="2" /><path d="M17 9v24M25.5 9v24M8 17h26" /><path data-d="" d="M8 25h26" /></>,
  'delivery-estimate': <><path d="M7 14h16v14H7zM23 19h7l5 5v4H23" /><circle data-f="" cx="14" cy="30" r="3" /><circle data-f="" cx="28" cy="30" r="3" /></>,
  faq: <><path d="M8 13h20M8 21h20M8 29h20" /><path data-d="" d="M32 11l2 2 2-2M32 19l2 2 2-2M32 27l2 2 2-2" /></>,
  'free-shipping-progress': <><rect x="7" y="18" width="28" height="8" rx="4" /><rect data-f="" x="8" y="19" width="18" height="6" rx="3" /></>,
  'product-gallery': <><rect x="8" y="8" width="26" height="17" rx="2" /><rect data-f="" x="8" y="29" width="7" height="6" rx="1" /><rect data-f="" data-d="" x="17.5" y="29" width="7" height="6" rx="1" /><rect data-f="" data-d="" x="27" y="29" width="7" height="6" rx="1" /></>,
  'reviews-summary': <><path data-f="" d="M13 9l2 4.2 4.6.6-3.4 3.2.9 4.6-4.1-2.3-4.1 2.3.9-4.600L6.4 13.800l4.6-.6z" /><path d="M23 14h12M7 27h28" /><path data-d="" d="M7 33h19" /></>,
  'size-help': <><path d="M7 16h28v11H7z" /><path d="M12 16v5M17 16v4M22 16v5M27 16v4M31.5 16v5" /></>,
  'sticky-buy-bar': <><rect x="12" y="6" width="18" height="30" rx="3" /><rect data-f="" x="14.5" y="28" width="13" height="5" rx="1.5" /><path data-d="" d="M16 12h10M16 17h7" /></>,
};
export const Glyph = ({ name }: { name: string }) => <svg className="glyph" viewBox="0 0 42 42" aria-hidden="true">{art[name.replace('sw-', '')]}</svg>;
