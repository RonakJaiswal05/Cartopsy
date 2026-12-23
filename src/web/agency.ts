import type { CSSProperties } from 'react';
import { contrast, parseColor } from '../liquid/color.ts';

const INK = '#121210', WHITE = '#ffffff';
/**
 * An agency's colour can be anything, so everything that depends on it is worked out here, once, for the portal and the client report.
 * --agency is the colour itself (the ink of the paper when it is missing or not a colour).
 * --on-agency is the text on it: white where that reaches 4.5 to 1, else ink, else black. Black always does where the
 *   other two do not, because white and black cross at 4.58.
 * --agency-text is the colour as text or a line on white paper: itself where that reaches 4.5 to 1, else ink.
 */
export function colours(accent: string | null | undefined): CSSProperties {
  const parsed = parseColor(accent), own = parsed && parsed.alpha === 1 ? parsed : null;
  const on = (c: string) => (own ? contrast(own, parseColor(c)!) : 1);
  return {
    '--agency': own ? own.toString() : INK,
    '--on-agency': !own || on(WHITE) >= 4.5 ? '#fff' : on(INK) >= 4.5 ? INK : '#000',
    '--agency-text': own && on(WHITE) >= 4.5 ? own.toString() : INK,
  } as CSSProperties;
}
