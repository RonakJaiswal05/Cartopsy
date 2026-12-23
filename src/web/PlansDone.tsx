import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import type { OrderView } from '../plans/types.ts';
import { api, ApiError } from './api.ts';
import CodeCard from './CodeCard.tsx';
import { Problem, Shell, Ticks, useTitle, Waiting } from './ui.tsx';
import { credits, loadWallet, rememberedShop, showCode } from './wallet.ts';

const EVERY = 2000, PATIENCE = 120_000, OFFLINE = 20_000;
type State = { is: 'open' } | { is: 'slow' } | { is: 'unknown' } | { is: 'paid'; order: OrderView } | { is: 'refunded' } | { is: 'error'; message: string };

export default function PlansDone() {
  const id = new URLSearchParams(location.search).get('order') ?? '';
  const [state, setState] = useState<State>(id ? { is: 'open' } : { is: 'unknown' }), [round, setRound] = useState(0);
  useTitle({ open: 'Waiting for your payment', slow: 'The payment takes longer', unknown: 'Order not found', paid: 'Your code', refunded: 'Refunded', error: 'Your order' }[state.is]);
  useEffect(() => {
    if (!id) return;
    let gone = false, timer: ReturnType<typeof setTimeout>;
    const since = Date.now();
    const look = async () => {
      try {
        const order = await api<OrderView>(`/api/orders/${encodeURIComponent(id)}`, { stay: true });
        if (gone) return;
        if (order.status !== 'open') { void loadWallet(); return setState(order.status === 'paid' ? { is: 'paid', order } : { is: 'refunded' }); }
        if (Date.now() - since > PATIENCE) return setState({ is: 'slow' });
      } catch (e) {
        if (gone) return;
        if (e instanceof ApiError && [400, 401, 403, 404].includes(e.status)) return setState({ is: 'unknown' });
        // A short break in the connection is no reason to frighten someone who has just paid.
        if (Date.now() - since > OFFLINE) return setState({ is: 'error', message: (e as Error).message });
      }
      timer = setTimeout(() => void look(), EVERY);
    };
    void look();
    return () => { gone = true; clearTimeout(timer); };
  }, [id, round]);
  const again = () => { setState({ is: 'open' }); setRound(round + 1); };
  const number = id ? <p className="note orderid">Order number: <code>{id.slice(0, 80)}</code></p> : null, toPlans = <p><Link className="btn" href="/plans">Go to the plans</Link></p>;

  if (state.is === 'open') return <Shell band={<div role="status"><h1>Waiting for your payment</h1><p className="lead">The payment company is confirming it. This usually takes a few seconds. Then your code appears here.</p><div className="pending"><div className="pending__tape" aria-hidden="true"><Ticks length={2400} height={28} /></div></div></div>} />;
  if (state.is === 'error') return <Shell band={<h1>We could not look up your order</h1>}><Problem retry={again}>{state.message} If you have paid, your payment is not lost.</Problem>{number}</Shell>;
  if (state.is === 'unknown') return <Shell band={<><h1>We do not know this order</h1><p className="lead">The link may be cut off, or the order was started in another browser. If you have paid, open the link in the browser you paid with.</p>{toPlans}</>}>{number}</Shell>;
  if (state.is === 'refunded') return <Shell band={<><div role="status"><h1>This order was refunded</h1><p className="lead">The money goes back the way you paid. Credits from this order that were not used yet are gone.</p></div>{toPlans}</>}>{number}</Shell>;
  if (state.is === 'slow') return (
    <Shell band={<><div role="status"><h1>Your payment is taking longer</h1><p className="lead">Some banks need more time. You do not have to wait here. Save this code now. It starts working as soon as the payment is through.</p></div><Code /><p><button className="btn quiet" onClick={again}>Look again</button></p></>}>{number}</Shell>
  );
  const from = rememberedShop();
  return (
    <Shell band={<>
      <div role="status"><h1>Paid. Now save your code.</h1><p className="lead">This order added {credits(state.order.credits)}. The code is the only key to them. There is no account and no email, so nobody can send it to you again.</p></div>
      <Code />
    </>}>
      <h2>What now?</h2>
      <p>This browser already knows the code. On another device, enter it on the plans page. To use a credit, open the report of a shop.</p>
      <div className="row">{from && <Link className="btn" href={`/i/${from.id}`}>Back to {from.name}</Link>}<Link className={from ? 'btn quiet' : 'btn'} href="/">Check a shop</Link><Link className="btn quiet" href="/plans">See my credits</Link></div>
      {number}
    </Shell>
  );
}

function Code() {
  const [code, setCode] = useState(''), [error, setError] = useState('');
  const get = () => { setError(''); showCode().then((r) => setCode(r.code), (e: Error) => setError(e.message)); };
  useEffect(get, []);
  if (error) return <Problem retry={get}>We could not show your code. {error}</Problem>;
  return code ? <CodeCard code={code} /> : <Waiting text="Getting your code" />;
}
