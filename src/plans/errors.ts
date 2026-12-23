/** What both payment providers share: an error a visitor may read, and one careful way to talk to an API. */
import { createHmac, timingSafeEqual } from 'node:crypto';

/** The message is for the visitor. `detail` is for the owner's log and never holds a key. */
export class PayError extends Error {
  status: number | null; detail: string;
  constructor(message: string, status: number | null = null, detail = '') { super(message); this.name = 'PayError'; this.status = status; this.detail = detail; }
}

const WAIT = 15_000, MOST = 512 * 1024;
const HOLDS_KEY = /\b(sk|rk|pk|whsec|rzp)_/i;

/** `twice` is only for calls that may safely arrive two times. */
export async function talk(o: { who: string; url: string; headers: Record<string, string>; body?: string; secrets: string[]; twice?: boolean }): Promise<any> {
  let r: Response, text = '';
  const signal = AbortSignal.timeout(WAIT);
  const send = () => fetch(o.url, { method: o.body === undefined ? 'GET' : 'POST', headers: o.headers, body: o.body, signal, redirect: 'error' });
  try {
    try { r = await send(); } catch (e) { if (!o.twice || signal.aborted) throw e; r = await send(); }
    const parts: Uint8Array[] = []; let size = 0;
    for await (const part of r.body ?? []) { if ((size += part.length) > MOST) throw 0; parts.push(part); }
    text = Buffer.concat(parts).toString('utf8');
  } catch {
    // What fetch throws can quote a header, and with it the key. So nothing of it is passed on.
    throw new PayError(`${o.who} did not answer. Try again in a minute.`, null, signal.aborted ? 'timeout' : 'no usable answer');
  }
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* handled below */ }
  if (r.ok && json && typeof json === 'object') return json;
  const said = String(json?.error?.message ?? json?.error?.description ?? json?.error?.code ?? '').slice(0, 300);
  const detail = `${r.status} ${HOLDS_KEY.test(said) || o.secrets.some((s) => s && said.includes(s)) ? '' : said}`.trim();
  if (r.status === 401 || r.status === 403) throw new PayError('Paying does not work here right now. The owner has to check the payment settings.', r.status, detail);
  if (r.ok || r.status === 429 || r.status >= 500) throw new PayError(`${o.who} has trouble right now. Try again in a minute.`, r.status, detail);
  throw new PayError(`${o.who} did not accept this payment request.`, r.status, detail);
}

/** Compares in the same time whatever the difference is. Without a secret nothing is ever right: anyone can sign with an empty key. */
export function signed(secret: string, message: string, signatures: string[]): boolean {
  if (!secret) return false;
  const right = createHmac('sha256', secret).update(message).digest();
  return signatures.some((s) => /^[0-9a-f]{64}$/i.test(s) && timingSafeEqual(Buffer.from(s, 'hex'), right));
}

/** We send buyers to this address, so it has to be the provider's own. `base` is only there in tests. */
export function payPage(who: string, url: unknown, domains: string[], base?: string): string {
  let u: URL | null = null;
  try { u = new URL(String(url)); } catch { /* handled below */ }
  const own = u && u.protocol === 'https:' && !u.port && domains.some((d) => u.hostname === d || u.hostname.endsWith(`.${d}`));
  if (u && !u.username && !u.password && (own || (base && u.origin === new URL(base).origin))) return u.href;
  throw new PayError(`${who} has trouble right now. Try again in a minute.`, null, 'unexpected address of the payment page');
}

/** Our own mistakes, found before anything is sent. 40 signs is the most Razorpay takes. */
export function checkAsk(o: { order: string; amount: number }): void {
  if (!/^[\w-]{1,40}$/.test(o.order)) throw new Error('An order id has 1 to 40 letters, digits, - or _.');
  if (!Number.isSafeInteger(o.amount) || o.amount <= 0) throw new Error('An amount is a whole number of hundredths above 0.');
}
/** An id as the provider writes them, or null. */
export const idOf = (v: unknown, shape: RegExp): string | null => (typeof v === 'string' && shape.test(v) ? v : null);
