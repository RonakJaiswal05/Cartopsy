import { useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Pack, PlansView, SalesView } from '../plans/types.ts';
import { post, useApi } from './api.ts';
import CodeCard from './CodeCard.tsx';
import { Dialog, Field, fmtDate, fmtTime, Problem, Shell, useTitle, Waiting } from './ui.tsx';
import { credits, money } from './wallet.ts';

type WalletRow = SalesView['wallets'][number];
const usd = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);
const orderWord = { open: 'Not paid', paid: 'Paid', refunded: 'Refunded' } as const, orderPill = { open: 'pill--plain', paid: 'pill--good', refunded: 'pill--high' } as const;
const MOST = 200;
const whole = (s: string) => { const n = Number(s); return Number.isInteger(n) && n >= 1 && n <= MOST ? n : null; };

export default function Sales() {
  useTitle('Sales');
  const sales = useApi<SalesView>('/api/sales'), plans = useApi<PlansView>('/api/plans'), s = sales.data;
  const [adding, setAdding] = useState<WalletRow | null>(null), [busy, setBusy] = useState(''), [error, setError] = useState('');
  const packName = (id: string) => plans.data?.packs.find((p) => p.id === id)?.name ?? id;
  const change = async (w: WalletRow) => {
    if (busy) return;
    setBusy(w.id); setError('');
    try { await post(`/api/sales/${w.id}`, { off: !w.off }); await sales.reload(); } catch (e) { setError((e as Error).message); }
    setBusy('');
  };
  if (!s) return <Shell wide band={<><span className="eyebrow">Owner</span><h1>Sales</h1></>}>{sales.error ? <Problem retry={sales.reload}>{sales.error}</Problem> : <Waiting />}</Shell>;
  const { spent, limit } = s.today, share = limit > 0 ? Math.min(1, spent / limit) : 1, sold = s.orders.filter((o) => o.status === 'paid').length;
  return (
    <Shell wide band={<><span className="eyebrow">Owner</span><h1>Sales</h1></>}>
      <section className="sales__top" aria-label="Today">
        <div className="spent card">
          <p className="spent__line"><b>{usd(spent)}</b> spent on Claude today, of {usd(limit)}</p>
          <div className="progress" role="img" aria-label={`${Math.round(share * 100)}% of today's limit`} style={{ '--p': share } as CSSProperties} />
          <p className="note">{spent >= limit ? 'The limit is reached. Claude starts again tomorrow, and buyers keep their credits.' : 'At the limit Claude pauses for the day and buyers keep their credits.'} You set it with AUDIT_DAILY_USD.</p>
        </div>
        <dl className="measures">
          <div><dt>Codes</dt><dd>{s.wallets.length}</dd></div>
          <div><dt>Paid orders</dt><dd>{sold}</dd></div>
          <div><dt>Audits by Claude</dt><dd>{s.wallets.reduce((n, w) => n + w.audits, 0)}</dd></div>
        </dl>
      </section>
      <Make reload={sales.reload} packs={plans.data?.packs ?? []} />
      <section aria-labelledby="codes-h">
        <h2 id="codes-h">Codes</h2>
        {error && <p className="field-error" role="alert">{error}</p>}
        {s.wallets.length === 0 ? <p className="empty">No codes yet. One appears here when somebody buys, or when you make one above.</p> : (
          <table className="table table--stack" role="table" aria-labelledby="codes-h"><thead role="rowgroup"><tr role="row"><th role="columnheader">Code</th><th role="columnheader">Pack</th><th role="columnheader" className="num-col">Credits left</th><th role="columnheader" className="num-col">Audits</th><th role="columnheader" className="num-col">Claude cost</th><th role="columnheader">Made</th><th role="columnheader">Change</th></tr></thead>
            <tbody role="rowgroup">{s.wallets.map((w) => (
              <tr key={w.id} role="row" className={w.off ? 'is-off' : ''}>
                <td role="cell"><b>…{w.hint}</b>{w.off && <> <span className="stamp stamp--hot">Off</span></>}<small>{w.note || 'No note'}</small></td><td role="cell" data-label="Pack">{packName(w.pack)}</td>
                <td role="cell" className="num-col" data-label="Credits left">{w.credits} of {w.granted}</td><td role="cell" className="num-col" data-label="Audits">{w.audits}</td><td role="cell" className="num-col" data-label="Claude cost">{usd(w.cost)}</td><td role="cell" data-label="Made">{fmtDate(w.created)}</td>
                <td role="cell"><div className="row"><button className="btn btn--quiet btn--small" disabled={!!busy} onClick={() => void change(w)}>{busy === w.id ? 'Saving…' : w.off ? 'Switch on' : 'Switch off'}<span className="sr"> code {w.hint}</span></button><button className="btn btn--quiet btn--small" disabled={!!busy} onClick={() => setAdding(w)}>Add credits<span className="sr"> to code {w.hint}</span></button></div></td>
              </tr>))}</tbody></table>
        )}
      </section>
      <section aria-labelledby="orders-h">
        <h2 id="orders-h">Orders</h2>
        {s.orders.length === 0 ? <p className="empty">No orders yet.</p> : (
          <table className="table table--stack" role="table" aria-labelledby="orders-h"><thead role="rowgroup"><tr role="row"><th role="columnheader">Pack</th><th role="columnheader" className="num-col">Price</th><th role="columnheader">Status</th><th role="columnheader">When</th><th role="columnheader">Order number</th></tr></thead>
            <tbody role="rowgroup">{s.orders.map((o) => <tr key={o.id} role="row"><td role="cell"><b>{packName(o.pack)}</b></td><td role="cell" className="num-col" data-label="Price">{money(o.price, o.currency)}</td><td role="cell" data-label="Status"><span className={`pill ${orderPill[o.status]}`}>{orderWord[o.status]}</span></td><td role="cell" data-label="When">{fmtTime(o.created)}</td><td role="cell" data-label="Order number"><code>{o.id}</code></td></tr>)}</tbody></table>
        )}
      </section>
      {adding && createPortal(<Add w={adding} onClose={() => setAdding(null)} reload={sales.reload} />, document.body)}
    </Shell>
  );
}

function Make({ reload, packs }: { reload: () => Promise<void>; packs: Pack[] }) {
  const [typed, setTyped] = useState<string | null>(null), [note, setNote] = useState(''), [pack, setPack] = useState<Pack['id']>('starter');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [made, setMade] = useState<{ code: string; n: number } | null>(null);
  const making = useRef(false);
  const n = typed ?? String(packs.find((p) => p.id === pack)?.credits ?? 1); // As many as the pack has, until something else is typed.
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const amount = whole(n);
    if (making.current) return;
    if (!amount) return setError(`Give between 1 and ${MOST} credits.`);
    making.current = true; setBusy(true); setError('');
    try { const { code } = await post<{ code: string }>('/api/sales/codes', { credits: amount, pack, note: note.trim() }); setMade({ code, n: amount }); setNote(''); setTyped(null); void reload(); } catch (x) { setError((x as Error).message); }
    making.current = false; setBusy(false);
  };
  return (
    <section className="card make" aria-labelledby="make-h">
      <div><h2 id="make-h">Make a code by hand</h2><p>For someone who paid you directly, for example by bank transfer or UPI. You send them the code yourself.</p></div>
      {made ? (
        <div><p role="status"><b>{credits(made.n)}, ready to use.</b> This code is shown only once, so copy it now.</p><CodeCard code={made.code} label="New access code"><button className="btn btn--quiet" onClick={() => setMade(null)}>I have copied it</button></CodeCard></div>
      ) : (
        <form onSubmit={(e) => void submit(e)} noValidate>
          <fieldset className="set"><legend>Pack</legend><div className="seg">{(packs.length ? packs : [{ id: 'starter' as const, name: 'Starter' }, { id: 'agency' as const, name: 'Agency' }]).map((p) => <label key={p.id}><input type="radio" name="pack" checked={pack === p.id} onChange={() => { setPack(p.id); setTyped(null); }} />{p.name}</label>)}</div></fieldset>
          <div className="make__two"><Field label="Credits"><input type="number" inputMode="numeric" min={1} max={MOST} value={n} onChange={(e) => setTyped(e.target.value)} aria-invalid={!!error && !whole(n)} /></Field><Field label="Note" hint="Only you see it."><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Who paid, and how" /></Field></div>
          {error && <p className="field-error" role="alert">{error}</p>}
          <button className="btn btn--hot" disabled={busy}>{busy ? 'Making it…' : 'Make the code'}</button>
        </form>
      )}
    </section>
  );
}

function Add({ w, onClose, reload }: { w: WalletRow; onClose: () => void; reload: () => Promise<void> }) {
  const [n, setN] = useState('1'), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const adding = useRef(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const amount = whole(n);
    if (adding.current) return;
    if (!amount) return setError(`Add between 1 and ${MOST} credits.`);
    adding.current = true; setBusy(true); setError('');
    try { await post(`/api/sales/${w.id}`, { add: amount }); await reload(); onClose(); } catch (x) { setError((x as Error).message); adding.current = false; setBusy(false); }
  };
  return <Dialog title={`Add credits to …${w.hint}`} onClose={onClose}><form onSubmit={(e) => void submit(e)} noValidate><p>{w.note ? `${w.note}. ` : ''}It has {credits(w.credits)} now.</p><Field label="Credits to add"><input type="number" inputMode="numeric" min={1} max={MOST} value={n} onChange={(e) => setN(e.target.value)} /></Field>{error && <p className="field-error" role="alert">{error}</p>}<button className="btn" disabled={busy}>{busy ? 'Adding…' : 'Add them'}</button></form></Dialog>;
}
