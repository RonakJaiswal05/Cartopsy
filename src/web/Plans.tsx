import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'wouter';
import type { Feature, Pack, PlansView, WalletView } from '../plans/types.ts';
import { api, useApi } from './api.ts';
import CodeCard from './CodeCard.tsx';
import type { StoreRow } from './Home.tsx';
import { Dialog, fmtDate, Problem, Shell, useTitle, Waiting } from './ui.tsx';
import { credits, featureName, loadWallet, money, providerName, setWallet, showCode, useWallet } from './wallet.ts';

const years = (days: number) => (days === 365 ? 'a year' : `${days} days`);
const watched = (n: number) => `${n} ${n === 1 ? 'shop' : 'shops'} checked again every week`;

export default function Plans() {
  useTitle('Plans');
  const plans = useApi<PlansView>('/api/plans'), p = plans.data;
  const { wallet, error: walletError } = useWallet();
  const [busy, setBusy] = useState<Pack['id'] | null>(null), [error, setError] = useState('');
  const buying = useRef(false);
  // Coming back from the payment page with the back button shows this page as it was left, still busy.
  useEffect(() => { const f = (e: PageTransitionEvent) => { if (e.persisted) { buying.current = false; setBusy(null); } }; addEventListener('pageshow', f); return () => removeEventListener('pageshow', f); }, []);
  const buy = async (pack: Pack['id']) => {
    if (buying.current) return;
    buying.current = true; setBusy(pack); setError('');
    try { location.assign((await api<{ url: string }>('/api/orders', { method: 'POST', body: { pack }, stay: true })).url); } catch (e) { setError((e as Error).message); buying.current = false; setBusy(null); }
  };
  const longest = Math.max(1, ...(p?.packs.map((k) => k.credits) ?? []));
  const open = !!p?.payments && p.claude;
  /** What a pack has beyond the one before it, so nothing is read twice. */
  const extras = (k: Pack, before?: Pack) => {
    const all = !!before && before.features.every((f) => k.features.includes(f));
    return [...(all ? [`Everything in ${before.name}`] : []), ...k.features.filter((f) => !all || !before.features.includes(f)).map((f) => featureName[f]), ...(k.watches ? [watched(k.watches)] : [])];
  };

  return (
    <Shell band={<>
      <h1>Start free. Open a shop when it matters.</h1>
      <p className="lead">The free checks score a shop and show its biggest problems. One credit opens one shop: every fix, and an audit by Claude.</p>
      {plans.error && <Problem retry={plans.reload}>{plans.error}</Problem>}
      {!p && !plans.error && <Waiting text="Loading the plans" />}
      {p && <>
        <ul className="offers" role="list">
          <Offer name="Free" price={money(0, p.currency)} per="No account needed" credits={0} longest={longest} tape="No shops opened"
            gets={[`${p.freeADay} shops checked a day`, 'A score out of 100 for each', `The ${p.freeFixes} most useful fixes in full`]}>
            <Link className="btn quiet" href="/">Check a shop</Link>
          </Offer>
          {p.packs.map((k, i) => (
            <Offer key={k.id} name={k.name} price={money(k.price, p.currency)} per={`One payment. ${money(Math.round(k.price / k.credits), p.currency)} a shop`} credits={k.credits} longest={longest} tape={`${k.credits} shops opened`} gets={extras(k, p.packs[i - 1])}>
              {open && <button className="btn" disabled={!!busy} onClick={() => void buy(k.id)}>{busy === k.id ? 'Opening the payment page…' : `Buy ${k.name}`}</button>}
            </Offer>
          ))}
        </ul>
        {error && <p className="field-error" role="alert">{error}</p>}
        <p className="offers__note">{!p.claude ? 'Claude is not connected here at the moment, so credits are not for sale. The free checks work.' : open ? `You pay on ${providerName[p.payments!]}'s page. Your card number never comes here.` : <><b>Buying is not open yet.</b> The free checks work today. So does an access code you already have.</>}</p>
      </>}
    </>}>
      <Wallet wallet={wallet} error={walletError} />
      {p && <Table p={p} />}
      <Difference />
      <section aria-labelledby="rules-h">
        <h2 id="rules-h">Before you buy</h2>
        <dl className="terms">
          <div><dt>One payment</dt><dd>There is no subscription, and nothing renews by itself.</dd></div>
          <div><dt>Credits do not expire</dt><dd>The tools that come with a pack stay open for {years(p?.termDays ?? 365)} after your last purchase.</dd></div>
          <div><dt>A failed audit is not charged</dt><dd>If Claude cannot finish, the credit goes back on your code.</dd></div>
          <div><dt>Claude may pause for the day</dt><dd>This site has a daily limit for Claude. When it is reached, audits start again the next day. You keep your credits.</dd></div>
          <div><dt>Your code is the key</dt><dd>There are no accounts and no emails. You get an access code after paying. Keep it safe, because we cannot send it again.</dd></div>
          <div><dt>How long reports stay</dt><dd>Shops you open stay for a year. Free checks stay for two weeks.</dd></div>
        </dl>
      </section>
    </Shell>
  );
}

/** One mark on the tape is one shop, on the same scale in every row, so the tapes can be compared by eye. */
function Offer({ name, price, per, credits: n, longest, tape, gets, children }: { name: string; price: string; per: string; credits: number; longest: number; tape: string; gets: string[]; children: ReactNode }) {
  return (
    <li className="offer">
      <div className="offer__price"><h2>{name}</h2><p><b>{price}</b>{per}</p></div>
      <div className="offer__what">
        <p className="offer__count">{tape}</p>
        <div className="offer__tape" aria-hidden="true">{n > 0 && <div style={{ width: `${(n / longest) * 100}%` }}>{Array.from({ length: n }, (_, i) => <i key={i} className={(i + 1) % 5 ? '' : 'five'}>{(i + 1) % 5 === 0 && <span>{i + 1}</span>}</i>)}</div>}</div>
        <ul role="list">{gets.map((g) => <li key={g}>{g}</li>)}</ul>
      </div>
      <div className="offer__go">{children}</div>
    </li>
  );
}

function Table({ p }: { p: PlansView }) {
  const has = (f: Feature) => (k: Pack) => k.features.includes(f);
  const rows: [string, string | false, (k: Pack) => string | boolean][] = [
    ['Shops checked free', `${p.freeADay} a day`, () => `${p.freeADay} a day`],
    ['Fixes you can read', `The top ${p.freeFixes}`, () => 'All, in shops you open'],
    ['Shops you can open', false, (k) => String(k.credits)],
    ['Claude audit of each opened shop', false, () => true],
    ['Questions to Claude about it', false, () => `Up to ${p.questions}`],
    ...(['compare', 'studio', 'tests', 'reports', 'clients'] as const).map((f): [string, false, (k: Pack) => boolean] => [featureName[f], false, has(f)]),
    ['Shops checked again every week', false, (k) => (k.watches ? String(k.watches) : false)],
  ];
  const cell = (v: string | boolean) => (v === true ? <><i className="yes" aria-hidden="true" /><span className="sr">Yes</span></> : v === false ? <><i className="no" aria-hidden="true" /><span className="sr">No</span></> : v);
  return (
    <section aria-labelledby="table-h">
      <h2 id="table-h">Everything side by side</h2>
      <table className="list sidebyside" role="table" aria-labelledby="table-h">
        <thead role="rowgroup"><tr role="row"><td role="cell" /><th role="columnheader" scope="col">Free</th>{p.packs.map((k) => <th key={k.id} role="columnheader" scope="col">{k.name}</th>)}</tr></thead>
        <tbody role="rowgroup">{rows.map(([name, free, of]) => <tr key={name} role="row"><th role="rowheader" scope="row">{name}</th><td role="cell">{cell(free)}</td>{p.packs.map((k) => <td key={k.id} role="cell">{cell(of(k))}</td>)}</tr>)}</tbody>
      </table>
    </section>
  );
}

function Difference() {
  const stores = useApi<{ stores: StoreRow[] }>('/api/stores');
  const shop = stores.data?.stores.find((s) => s.demo && s.runs.some((r) => r.score != null)), run = shop?.runs.find((r) => r.score != null);
  return (
    <section aria-labelledby="diff-h">
      <h2 id="diff-h">What the checks see, and what Claude sees</h2>
      <div className="twocol differ">
        <div className="sheet-card">
          <h3>The built-in checks measure</h3>
          <ul className="passed one"><li>How fast pages load, and what slows them down</li><li>Pale text, small buttons and pages that slide sideways</li><li>Whether delivery, returns, sizes and reviews are mentioned</li><li>What search engines can read</li></ul>
          <h3>They cannot tell</h3>
          <ul className="nots"><li>Whether your words make anyone want the product</li><li>Whether the offer is good, or your photos show enough</li></ul>
          {run && <p><Link href={`/i/${run.id}#measured`}>See the checks of {shop!.name}</Link></p>}
        </div>
        <div className="sheet-card">
          <h3>Claude adds</h3>
          <ul className="passed one"><li>A score for first impression, offer, trust and words</li><li>What stops people, with a quote from the page or a search that proves it</li><li>New headlines and product texts to paste in</li><li>The questions shoppers have, and what to answer</li><li>Ideas for tests</li></ul>
          <h3>It cannot tell</h3>
          <ul className="nots"><li>How much more you will sell. Nobody can know that beforehand.</li></ul>
          {run && <p><Link href={`/i/${run.id}#fix`}>Read Claude's audit of {shop!.name}</Link></p>}
        </div>
      </div>
    </section>
  );
}

const auditWord = { waiting: 'Waiting for Claude', running: 'Claude is reading it', done: 'Ready', failed: 'Claude did not finish' } as const;
function Wallet({ wallet, error }: { wallet?: WalletView | null; error?: string }) {
  const [code, setCode] = useState(''), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false), [forget, setForget] = useState(false), [other, setOther] = useState(false);
  const moving = wallet?.audits?.some((a) => a.status === 'waiting' || a.status === 'running');
  useEffect(() => { if (!moving) return; const t = setInterval(() => void loadWallet(), 5000); return () => clearInterval(t); }, [moving]);
  if (wallet === undefined) return <section aria-label="Your credits">{error ? <Problem retry={() => void loadWallet()}>{error}</Problem> : <Waiting text="Looking for your credits" />}</section>;
  const reveal = async () => {
    if (busy) return;
    setBusy(true); setProblem('');
    try { setCode((await showCode()).code); } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  };
  if (!wallet) return <section className="sheet-card enter" aria-labelledby="have-h"><div><h2 id="have-h">Have an access code?</h2><p>Enter it to use your credits in this browser.</p></div><EnterCode /></section>;
  return (
    <section className="wallet" aria-label="Your credits and audits">
      <div className="sheet-card">
        <h2>Your credits</h2>
        {wallet.granted > 0 && <p className="wallet__left"><b>{wallet.credits}</b> of {wallet.granted} left</p>}
        <p>{!wallet.granted ? 'This browser has a code without credits. They appear here when a payment has gone through.' : wallet.credits ? 'Check a shop first. Then open it from its report.' : 'All used. The shops you opened stay readable.'}</p>
        {wallet.features?.length > 0 && wallet.until && <div className="wallet__tools"><h3>Open until {fmtDate(wallet.until)}</h3><ul className="passed one">{wallet.features.map((f) => <li key={f}>{featureName[f]}</li>)}{wallet.watches > 0 && <li>{watched(wallet.watches)}</li>}</ul></div>}
        {code && <CodeCard code={code} />}
        <div className="row">
          {code ? <button className="btn quiet" onClick={() => setCode('')}>Hide my code</button> : <button className="btn quiet" disabled={busy} onClick={() => void reveal()}>{busy ? 'Getting it…' : 'Show my code'}</button>}
          <button className="btn quiet" onClick={() => setOther(!other)} aria-expanded={other}>Use another code</button>
          <button className="btn quiet" onClick={() => setForget(true)}>Forget on this browser</button>
        </div>
        {problem && <p className="field-error" role="alert">{problem}</p>}
        {other && <div className="wallet__other"><p>This replaces the code in this browser. Save the one you have first.</p><EnterCode done={() => { setOther(false); setCode(''); }} /></div>}
      </div>
      <div className="sheet-card">
        <h2>Your audits</h2>
        {wallet.audits?.length ? <ul className="myaudits" role="list">{wallet.audits.map((a) => <li key={a.id}><div><Link href={`/i/${a.id}`}>{a.name || a.host}</Link><small>{a.host}, {fmtDate(a.at)}</small></div><span className={`pill ${a.status === 'done' ? 'pill--good' : a.status === 'failed' ? 'pill--high' : 'pill--mid'}`}>{auditWord[a.status]}</span></li>)}</ul>
          : <><p className="empty">None yet. Shops you open are listed here for a year.</p><Link className="btn" href="/">Check a shop</Link></>}
      </div>
      {forget && createPortal(<Forget code={code} onClose={() => setForget(false)} />, document.body)}
    </section>
  );
}

function EnterCode({ done }: { done?: () => void }) {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!text.trim()) return setError('Type your access code first.');
    setBusy(true); setError('');
    try { setWallet((await api<{ wallet: WalletView }>('/api/wallet', { method: 'POST', body: { code: text.trim().toUpperCase() }, stay: true })).wallet); done?.(); } catch (x) { setError((x as Error).message); }
    setBusy(false);
  };
  return (
    <form className="codeform" onSubmit={(e) => void submit(e)} noValidate>
      <label htmlFor="code">Access code</label>
      <div><input id="code" value={text} onChange={(e) => setText(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={60} aria-invalid={!!error} aria-describedby={error ? 'code-error' : undefined} /><button className="btn" disabled={busy}>{busy ? 'Looking…' : 'Use this code'}</button></div>
      {error && <p id="code-error" className="field-error" role="alert">{error}</p>}
    </form>
  );
}

function Forget({ code: known, onClose }: { code: string; onClose: () => void }) {
  const [code, setCode] = useState(known), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { if (!known) showCode().then((r) => setCode(r.code), (e: Error) => setError(e.message)); }, [known]);
  const go = async () => {
    if (busy) return;
    setBusy(true); setError('');
    try { await api('/api/wallet', { method: 'DELETE', stay: true }); onClose(); setWallet(null); } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <Dialog title="Save your code first" onClose={onClose}>
      <p>This browser will forget the code. Without it nobody can use the credits again, and we cannot send it to you.</p>
      {code ? <CodeCard code={code} /> : !error && <Waiting text="Getting your code" />}
      {error && <p className="field-error" role="alert">{error}</p>}
      <button className="btn quiet" disabled={busy || !code} onClick={() => void go()}>{busy ? 'Forgetting…' : 'I have saved it, forget it here'}</button>
    </Dialog>
  );
}
