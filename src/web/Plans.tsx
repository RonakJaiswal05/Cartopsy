import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'wouter';
import type { Feature, Pack, PlansView, WalletView } from '../plans/types.ts';
import { api, useApi } from './api.ts';
import CodeCard from './CodeCard.tsx';
import type { StoreRow } from './Home.tsx';
import { Barcode, Dialog, fmtDate, Pill, Problem, Scroll, Shell, useTitle, Waiting } from './ui.tsx';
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
  const open = !!p?.payments && p.claude;
  /** What a pack has beyond the one before it, so nothing is read twice. */
  const extras = (k: Pack, before?: Pack) => {
    const all = !!before && before.features.every((f) => k.features.includes(f));
    return [...(all ? [`Everything in ${before.name}`] : []), ...k.features.filter((f) => !all || !before.features.includes(f)).map((f) => featureName[f]), ...(k.watches ? [watched(k.watches)] : [])];
  };

  const pick = p && p.packs.length > 1 ? p.packs[0].id : null;
  return (
    <Shell bare>
      <div className="frame">
        <header className="opener plans__opener">
          <span className="eyebrow">Plans</span>
          <h1>Start free. Open a shop when it matters.</h1>
          <p className="lead">The free checks score a shop and show its biggest problems. One credit opens one shop: every fix, and an audit by Claude.</p>
          {plans.error && <Problem retry={plans.reload}>{plans.error}</Problem>}
          {!p && !plans.error && <Waiting text="Loading the plans" />}
        </header>
        {p && <>
          <ul className="rail" role="list" style={{ '--tags': p.packs.length + 1 } as CSSProperties}>
            <Offer i={0} name="Free" price={0} currency={p.currency} per="No account needed" code="Free-0"
              gets={[`${p.freeADay} shops checked a day`, 'A score out of 100 for each', `The ${p.freeFixes} most useful fixes in full`]}>
              <Link className="btn btn--quiet btn--wide" href="/">Check a shop</Link>
            </Offer>
            {p.packs.map((k, i) => (
              <Offer key={k.id} i={i + 1} name={k.name} price={k.price} currency={p.currency} per={`One payment. ${money(Math.round(k.price / k.credits), p.currency)} a shop`} code={`${k.name}-${k.credits}`} flag={k.id === pick ? 'Most shops' : undefined} gets={[`${k.credits} shops opened`, ...extras(k, p.packs[i - 1])]}>
                {open && <button className="btn btn--wide" disabled={!!busy} onClick={() => void buy(k.id)}>{busy === k.id ? 'Opening the payment page…' : `Buy ${k.name}`}</button>}
              </Offer>
            ))}
          </ul>
          {error && <p className="field-error plans__error" role="alert">{error}</p>}
          {open ? <p className="note plans__note">You pay on {providerName[p.payments!]}'s page. Your card number never comes here. Credits do not run out.</p>
            : <p className="callout callout--sun plans__note">{!p.claude ? 'Claude is not connected here at the moment, so credits are not for sale. The free checks work.' : <><b>Buying is not open yet.</b> The free checks work today. So does an access code you already have.</>}</p>}
        </>}
      </div>

      <div className="section">
        <div className="frame grid">
          <div className="span-5"><Wallet wallet={wallet} error={walletError} /></div>
          <div className="span-7">{p && <Table p={p} />}</div>
        </div>
      </div>

      <section className="section shelf" aria-labelledby="how-h">
        <div className="frame grid">
          <div className="span-5"><span className="eyebrow">No subscription</span><h2 id="how-h">How a credit works</h2><p className="lead">A credit is one shop, opened for good. Check it again as often as you like.</p></div>
          <ol className="steps span-7">
            <li><div><h3 className="h4">Check a shop free</h3><p>You see the score and the {p?.freeFixes ?? 3} fixes that matter most.</p></div></li>
            <li><div><h3 className="h4">Open it with a credit</h3><p>Every fix appears, and Claude reads the shop again for its words, its offer and what shoppers still wonder about.</p></div></li>
            <li><div><h3 className="h4">Keep it</h3><p>The audit stays open for a year. If Claude cannot finish, the credit goes back on your code by itself.</p></div></li>
          </ol>
        </div>
      </section>

      <section className="section shelf" aria-labelledby="diff-h"><div className="frame"><Difference /></div></section>

      <section className="section shelf" aria-labelledby="rules-h">
        <div className="frame grid">
          <div className="span-4"><span className="eyebrow">The rules, in short</span><h2 id="rules-h">Before you buy</h2><p><Link href="/refunds">How refunds work</Link></p></div>
          <div className="faq span-8">
            <details open><summary>One payment</summary><p>There is no subscription, and nothing renews by itself.</p></details>
            <details><summary>Credits do not expire</summary><p>The tools that come with a pack stay open for {years(p?.termDays ?? 365)} after your last purchase.</p></details>
            <details><summary>A failed audit is not charged</summary><p>If Claude cannot finish, the credit goes back on your code.</p></details>
            <details><summary>Claude may pause for the day</summary><p>This site has a daily limit for Claude. When it is reached, audits start again the next day. You keep your credits.</p></details>
            <details><summary>Your code is the key</summary><p>There are no accounts and no emails. You get an access code after paying. Keep it safe, because we cannot send it again.</p></details>
            <details><summary>How long reports stay</summary><p>Shops you open stay for a year. Free checks stay for two weeks.</p></details>
          </div>
        </div>
      </section>
    </Shell>
  );
}

/** One swing tag on the rail. The price is set big, with the sign of the currency small beside it. */
function Offer({ i, name, price, currency, per, gets, flag, code, children }: { i: number; name: string; price: number; currency: PlansView['currency']; per: string; gets: string[]; flag?: string; code: string; children: ReactNode }) {
  const parts = new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: price % 100 ? 2 : 0, maximumFractionDigits: 2 }).formatToParts(price / 100);
  return (
    <li className={`plan ${flag ? 'plan--pick' : ''}`.trim()} style={{ '--i': i } as CSSProperties}>
      <div className="plan__card"><div className="plan__body">
        {flag && <span className="sticker sticker--hot plan__flag" style={{ '--tilt': '7deg' } as CSSProperties}><b>{flag}</b></span>}
        <h2 className="plan__name">{name}</h2>
        <p className="plan__price">{parts.map((x, n) => (x.type === 'currency' ? <sup key={n}>{x.value}</sup> : x.value))}</p>
        <p className="plan__per">{per}</p>
        <ul className="plan__gets" role="list">{gets.map((g) => <li key={g}>{g}</li>)}</ul>
        {children}
        <Barcode text={code} />
      </div></div>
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
  const cell = (v: string | boolean) => (v === true ? <><span className="yes" aria-hidden="true" /><span className="sr">Yes</span></> : v === false ? <><span className="no" aria-hidden="true" /><span className="sr">No</span></> : v);
  return (
    <>
      <span className="eyebrow">What each one opens</span>
      <h2 id="table-h">Everything side by side</h2>
      <Scroll><table className="table table--compare" aria-labelledby="table-h">
        <thead><tr><td /><th scope="col">Free</th>{p.packs.map((k) => <th key={k.id} scope="col">{k.name}</th>)}</tr></thead>
        <tbody>{rows.map(([name, free, of]) => <tr key={name}><th scope="row">{name}</th><td>{cell(free)}</td>{p.packs.map((k) => <td key={k.id}>{cell(of(k))}</td>)}</tr>)}</tbody>
      </table></Scroll>
    </>
  );
}

function Difference() {
  const stores = useApi<{ stores: StoreRow[] }>('/api/stores');
  const shop = stores.data?.stores.find((s) => s.demo && s.runs.some((r) => r.score != null)), run = shop?.runs.find((r) => r.score != null);
  return (
    <>
      <span className="eyebrow">Two ways of looking</span>
      <h2 id="diff-h">What the checks see, and what Claude sees</h2>
      <div className="cols-2 differ">
        <div className="card">
          <Pill level="good">Free</Pill>
          <h3>The built-in checks measure</h3>
          <ul className="haves" role="list"><li>How fast pages load, and what slows them down</li><li>Pale text, small buttons and pages that slide sideways</li><li>Whether delivery, returns, sizes and reviews are mentioned</li><li>What search engines can read</li></ul>
          <h3>They cannot tell</h3>
          <ul className="nots" role="list"><li>Whether your words make anyone want the product</li><li>Whether the offer is good, or your photos show enough</li></ul>
          {run && <p><Link href={`/i/${run.id}#measured`}>See the checks of {shop!.name}</Link></p>}
        </div>
        <div className="card">
          <Pill level="paid">1 credit</Pill>
          <h3>Claude adds</h3>
          <ul className="haves" role="list"><li>A score for first impression, offer, trust and words</li><li>What stops people, with a quote from the page or a search that proves it</li><li>New headlines and product texts to paste in</li><li>The questions shoppers have, and what to answer</li><li>Ideas for tests</li></ul>
          <h3>It cannot tell</h3>
          <ul className="nots" role="list"><li>How much more you will sell. Nobody can know that beforehand.</li></ul>
          {run && <p><Link href={`/i/${run.id}#fix`}>Read Claude's audit of {shop!.name}</Link></p>}
        </div>
      </div>
    </>
  );
}

const auditWord = { waiting: 'Waiting for Claude', running: 'Claude is reading it', done: 'Ready', failed: 'Claude did not finish' } as const;
function Wallet({ wallet, error }: { wallet?: WalletView | null; error?: string }) {
  const [code, setCode] = useState(''), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false), [forget, setForget] = useState(false), [other, setOther] = useState(false);
  const moving = wallet?.audits?.some((a) => a.status === 'waiting' || a.status === 'running');
  useEffect(() => { if (!moving) return; const t = setInterval(() => void loadWallet(), 5000); return () => clearInterval(t); }, [moving]);
  if (wallet === undefined) return <section className="wallet" aria-label="Your credits">{error ? <Problem retry={() => void loadWallet()}>{error}</Problem> : <Waiting text="Looking for your credits" />}</section>;
  const reveal = async () => {
    if (busy) return;
    setBusy(true); setProblem('');
    try { setCode((await showCode()).code); } catch (e) { setProblem((e as Error).message); }
    setBusy(false);
  };
  if (!wallet) return (
    <section className="receipt receipt--wide wallet" aria-labelledby="have-h">
      <h2 id="have-h">Have an access code?</h2>
      <p className="receipt__center">Enter it to use your credits in this browser.</p><hr />
      <EnterCode />
      <Barcode text="NO-CODE-YET" />
    </section>
  );
  return (
    <section className="wallet" aria-label="Your credits and audits">
      <div className="receipt receipt--wide">
        <h2>Your credits</h2>
        <p className="receipt__center">{!wallet.granted ? 'This browser has a code without credits. They appear here when a payment has gone through.' : wallet.credits ? 'Check a shop first. Then open it from its report.' : 'All used. The shops you opened stay readable.'}</p><hr />
        {wallet.granted > 0 && <><p className="receipt__total"><span>Credits</span><span className="wallet__left"><b>{wallet.credits}</b> of {wallet.granted} left</span></p><hr /></>}
        <h3 className="wallet__h">Your audits</h3>
        {wallet.audits?.length ? <dl className="lines myaudits">{wallet.audits.map((a) => <div key={a.id}><dt><span><Link href={`/i/${a.id}`}>{a.name || a.host}</Link><small>{a.host}, {fmtDate(a.at)}</small></span></dt><dd className={a.status === 'failed' ? 'is-bad' : ''}>{auditWord[a.status]}</dd></div>)}</dl>
          : <><p>None yet. Shops you open are listed here for a year.</p><p><Link className="btn btn--small" href="/">Check a shop</Link></p></>}
        {wallet.features?.length > 0 && wallet.until && <><hr /><h3 className="wallet__h">Open until {fmtDate(wallet.until)}</h3><ul className="haves" role="list">{wallet.features.map((f) => <li key={f}>{featureName[f]}</li>)}{wallet.watches > 0 && <li>{watched(wallet.watches)}</li>}</ul></>}
        <hr />
        {code && <CodeCard code={code} />}
        <div className="row wallet__do">
          {code ? <button className="btn btn--quiet btn--small" onClick={() => setCode('')}>Hide my code</button> : <button className="btn btn--quiet btn--small" disabled={busy} onClick={() => void reveal()}>{busy ? 'Getting it…' : 'Show my code'}</button>}
          <button className="btn btn--quiet btn--small" onClick={() => setOther(!other)} aria-expanded={other}>Use another code</button>
          <button className="btn btn--quiet btn--small" onClick={() => setForget(true)}>Forget on this browser</button>
        </div>
        {problem && <p className="field-error" role="alert">{problem}</p>}
        {other && <div className="wallet__other"><p>This replaces the code in this browser. Save the one you have first.</p><EnterCode done={() => { setOther(false); setCode(''); }} /></div>}
        <Barcode text={`WALLET-${wallet.granted}-${wallet.credits}`} />
      </div>
      {wallet.granted > 0 && <p className="wallet__stamp"><span className="stamp" data-fx="stamp">Paid</span></p>}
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
      <label className="label" htmlFor="code">Access code</label>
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
      <button className="btn btn--quiet" disabled={busy || !code} onClick={() => void go()}>{busy ? 'Forgetting…' : 'I have saved it, forget it here'}</button>
    </Dialog>
  );
}
