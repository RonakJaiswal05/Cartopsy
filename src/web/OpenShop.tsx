import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'wouter';
import type { PlansView } from '../plans/types.ts';
import { api, useApi } from './api.ts';
import { Dialog, Problem, useAccess, Waiting } from './ui.tsx';
import { credits, loadWallet, rememberShop, useWallet } from './wallet.ts';

const Padlock = () => <svg className="padlock" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M6 9V6.5a4 4 0 0 1 8 0V9" fill="none" stroke="currentColor" strokeWidth="2.2" /><rect x="3.5" y="9" width="13" height="8.5" rx="2" fill="currentColor" /></svg>;
export { Padlock };

/** One credit opens one shop: the fixes that are held back, Claude's audit, and questions about it. */
export default function OpenShop({ id, name, host, locked, failed, reload }: { id: string; name: string; host: string; locked: number; failed: boolean; reload: () => Promise<void> }) {
  const { session } = useAccess(), { wallet, error: walletError } = useWallet();
  const plans = useApi<PlansView>('/api/plans').data;
  const [, go] = useLocation();
  const [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const spending = useRef(false);
  const open = async () => {
    if (spending.current) return; // One click, one credit, however fast somebody clicks.
    spending.current = true; setBusy(true); setError('');
    try {
      const to = (await api<{ id: string }>(`/api/inspections/${id}/unlock`, { method: 'POST', stay: true })).id;
      void loadWallet();
      if (to !== id) return go(`/i/${to}`);
      await reload(); setSure(false);
    } catch (e) { setError((e as Error).message); void loadWallet(); }
    spending.current = false; setBusy(false);
  };
  return (
    <div className="gate" id="offer" tabIndex={-1}>
      <h2>{failed ? 'Try Claude again' : 'Open this shop'}</h2>
      <ul className="haves" role="list">
        {locked > 0 && <li>{locked === 1 ? 'The other fix, step by step' : `The other ${locked} fixes, step by step`}</li>}
        <li>An audit by Claude of the words, the offer and the pictures</li>
        <li>New texts to paste in, and what shoppers still wonder about</li>
        {plans && <li>Up to {plans.questions} questions to Claude about this shop</li>}
      </ul>
      {session && !session.claude ? <p className="note">Claude is not connected here at the moment, so this is closed for now.</p>
        : wallet === undefined ? (walletError ? <Problem retry={() => void loadWallet()}>{walletError}</Problem> : <Waiting text="Looking for your credits" />)
        : wallet && wallet.credits > 0 ? <button className="btn btn--hot" onClick={() => { setError(''); setSure(true); }}>Use 1 credit ({wallet.credits} left)</button>
        : <><Link className="btn btn--hot" href="/plans" onClick={() => rememberShop(id, name)}>{wallet ? 'Get more credits' : 'See the plans'}</Link><p className="note">{wallet ? 'Your code has no credits left.' : 'It costs one credit. No subscription.'}</p></>}
      {sure && createPortal(
        <Dialog title="Use 1 credit for this shop?" onClose={() => { if (!spending.current) setSure(false); }}>
          <p className="confirmshop"><b>{name}</b>{host}</p>
          <p>{wallet && `You have ${credits(wallet.credits)}. `}If Claude cannot finish, the credit comes back.</p>
          {error && <p className="field-error" role="alert">{error}</p>}
          <div className="row"><button className="btn btn--hot" disabled={busy} onClick={() => void open()}>{busy ? 'Opening the shop…' : 'Yes, use 1 credit'}</button><button className="btn btn--quiet" disabled={busy} onClick={() => setSure(false)}>Not now</button></div>
        </Dialog>, document.body)}
    </div>
  );
}
