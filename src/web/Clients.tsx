import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Link } from 'wouter';
import { BRAND } from '../brand.ts';
import type { ClientStatus, ClientsView, ClientView } from '../server/clients.ts';
import { api, ApiError, post } from './api.ts';
import { CopyButton, Dialog, Field, fmtDate, Pill, Problem, scoreLevel, Shell, useTitle, Waiting } from './ui.tsx';
import './clients.css';

const STATUS: { id: ClientStatus; name: string; none: string; fill: string }[] = [
  { id: 'lead', name: 'Leads', none: 'Nobody you are still talking to.', fill: 'plain' },
  { id: 'active', name: 'Active', none: 'Nobody you are working for right now.', fill: 'good' },
  { id: 'paused', name: 'Paused', none: 'Nobody on hold.', fill: 'mid' },
  { id: 'done', name: 'Done', none: 'No finished work yet.', fill: 'plain' },
];
/** A score as a small sticker in the colour of its level. The number is the meaning; the colour repeats it. */
const Mark = ({ n, of }: { n: number; of?: string }) => <span className={`n clients-mark n--${{ low: 'low', mid: 'mid', good: 'good', none: 'plain' }[scoreLevel(n)]}`}>{n}<span className="sr"> out of 100{of && `, ${of}`}</span></span>;
const statusWord: Record<ClientStatus, string> = { lead: 'Lead', active: 'Active', paused: 'Paused', done: 'Done' };
/** A change in score in words, so it never depends on colour or on a sign alone. */
export const changeWord = (n: number | null) => (n == null ? 'Not enough readings' : n === 0 ? 'No change' : `${n > 0 ? 'Up' : 'Down'} ${Math.abs(n)}`);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const selected = () => decodeURIComponent(location.hash.match(/^#c-(.+)$/)?.[1] ?? '');

type State = { data?: ClientsView; error?: string; denied?: string };
export default function Clients() {
  useTitle('Clients');
  const [state, set] = useState<State>({});
  const [open, setOpen] = useState(selected);
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => {
    set((s) => ({ data: s.data }));
    // Without the right, the answer is an explanation here and not a trip to the owner's login.
    api<ClientsView>('/api/clients', { stay: true }).then((data) => set({ data }), (e: ApiError) => set(e.status === 401 || e.status === 403 ? { denied: e.message } : { error: e.message }));
  }, []);
  useEffect(load, [load]);
  useEffect(() => { const f = () => setOpen(selected()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const put = (c: ClientView) => set((s) => (s.data ? { data: { ...s.data, clients: s.data.clients.some((x) => x.id === c.id) ? s.data.clients.map((x) => (x.id === c.id ? c : x)) : [c, ...s.data.clients] } } : s));
  const drop = (id: string) => { set((s) => (s.data ? { data: { ...s.data, clients: s.data.clients.filter((x) => x.id !== id) } } : s)); location.hash = ''; };

  const { data } = state, client = data?.clients.find((c) => c.id === open);
  const band = <><span className="eyebrow">For agencies and freelancers</span><h1>Clients</h1>{!open && <p className="lead">Group the shops you audit by client, keep a short log of the work, and give each client one private page with their reports.</p>}</>;
  if (state.denied) return (
    <Shell band={band}>
      <section className="clients-denied" aria-labelledby="clients-denied-title">
        <span className="sticker sticker--sun" style={{ '--tilt': '-3deg' } as CSSProperties}><b>Agency pack</b></span>
        <h2 id="clients-denied-title">Clients is not part of what you have</h2>
        <p className="lead">{state.denied}</p>
        <p>It comes with the pack for agencies and freelancers. With it you keep every client's shops, scores and reports in one place in {BRAND.name}.</p>
        <p><Link className="btn btn--hot" href="/plans">See the plans</Link></p>
      </section>
    </Shell>
  );
  return (
    <Shell band={band} bandClass={open ? 'opener--slim' : ''}>
      {state.error && <Problem retry={load}>{state.error}</Problem>}
      {!data && !state.error && <div className="clients-loading"><Waiting text="Loading your clients" /><div className="board" aria-hidden="true">{STATUS.map((s) => <div key={s.id} className="board__col"><span className="skel skel--title" /><span className="skel skel--line" /><span className="skel skel--line" /></div>)}</div></div>}
      {data && open && !client && <section className="empty clients-missing"><h2>That client is not here</h2><p>It may have been deleted.</p><p><a className="btn btn--quiet" href="#all">All clients</a></p></section>}
      {data && client && <Detail key={client.id} client={client} limits={data.limits} put={put} drop={drop} />}
      {data && !open && (
        <section className="clients-board" aria-labelledby="clients-board-title">
          <header className="clients-board__head">
            <h2 id="clients-board-title">Your clients</h2>
            <p className="micro">{data.clients.length} of {data.limits.clients}</p>
            <button className="btn" onClick={() => setAdding(true)} disabled={data.clients.length >= data.limits.clients}>New client</button>
          </header>
          {data.clients.length === 0 ? (
            <div className="empty clients-empty"><p className="h3">No clients yet.</p><p>Add the first one with its shops. Readings you already have of those shops show up on their own.</p></div>
          ) : (
            <div className="board">
              {STATUS.map((s) => { const list = data.clients.filter((c) => c.status === s.id); return (
                <section key={s.id} className="board__col" data-status={s.id} aria-labelledby={`clients-${s.id}`}>
                  <h3 id={`clients-${s.id}`}>{s.name} <span className={`n n--${s.fill} board__count`}>{list.length}</span></h3>
                  {list.length === 0 ? <p className="board__none">{s.none}</p> : <ul className="board__cards" role="list">{list.map((c) => <Card key={c.id} c={c} />)}</ul>}
                </section>
              ); })}
            </div>
          )}
        </section>
      )}
      {adding && <ClientForm title="New client" save="Add client" withShops onClose={() => setAdding(false)} onSave={async (body) => { const { client: c } = await post<{ client: ClientView }>('/api/clients', body); put(c); setAdding(false); location.hash = `c-${c.id}`; }} />}
    </Shell>
  );
}

function Card({ c }: { c: ClientView }) {
  const moved = c.shops.filter((s) => s.change != null), sum = moved.reduce((n, s) => n + s.change!, 0), read = c.shops.filter((s) => s.latest);
  return (
    <li className="board__card">
      <a className="board__name" href={`#c-${encodeURIComponent(c.id)}`}>{c.name}</a>
      <p className="board__facts">{c.shops.length === 0 ? 'No shops yet' : `${c.shops.length} ${c.shops.length === 1 ? 'shop' : 'shops'}`}{moved.length > 0 && <>. Score: <span className={`delta ${sum > 0 ? 'delta--up' : sum < 0 ? 'delta--down' : ''}`}>{changeWord(sum).toLowerCase()}</span></>}</p>
      {read.length > 0 && <p className="board__marks">{read.slice(0, 6).map((s) => <Mark key={s.host} n={s.latest!.checks} of={s.name} />)}</p>}
      {c.log[0] && <p className="micro board__last">Last entry {fmtDate(c.log[0].at)}</p>}
    </li>
  );
}

/** Name, contact, note and status. A new client may also bring its shops, one on each line. */
function ClientForm({ title, save, client, withShops, onSave, onClose }: { title: string; save: string; client?: ClientView; withShops?: boolean; onSave: (body: Record<string, unknown>) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(client?.name ?? ''), [contact, setContact] = useState(client?.contact ?? ''), [note, setNote] = useState(client?.note ?? ''), [status, setStatus] = useState<ClientStatus>(client?.status ?? 'lead'), [shops, setShops] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await onSave({ name, contact, note, status, ...(withShops ? { shops: shops.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean) } : {}) }); } catch (x) { setError((x as Error).message); setBusy(false); }
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <form className="clients-form" onSubmit={(e) => void submit(e)}>
        <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoComplete="off" /></Field>
        <Field label="Contact line" hint="A person, an address or a phone number. Only you see it."><input value={contact} onChange={(e) => setContact(e.target.value)} maxLength={160} autoComplete="off" /></Field>
        <Field label="Note" hint="Only you see it."><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} /></Field>
        <Field label="Status"><select value={status} onChange={(e) => setStatus(e.target.value as ClientStatus)}>{STATUS.map((s) => <option key={s.id} value={s.id}>{statusWord[s.id]}</option>)}</select></Field>
        {withShops && <Field label="Shops" hint="Optional. One address on each line, such as example.com. Up to 20."><textarea rows={3} value={shops} onChange={(e) => setShops(e.target.value)} /></Field>}
        {error && <p className="field-error" role="alert">{error}</p>}
        <footer className="clients-form__foot"><button className="btn" disabled={busy}>{busy ? 'Saving…' : save}</button><button type="button" className="btn btn--quiet" onClick={onClose}>Cancel</button></footer>
      </form>
    </Dialog>
  );
}

function Confirm({ title, children, yes, busy, onYes, onClose }: { title: string; children: ReactNode; yes: string; busy: boolean; onYes: () => void; onClose: () => void }) {
  return <Dialog title={title} onClose={onClose}>{children}<footer><button className="btn" disabled={busy} onClick={onYes}>{busy ? 'Working…' : yes}</button><button className="btn btn--quiet" onClick={onClose}>Cancel</button></footer></Dialog>;
}

function Detail({ client: c, limits, put, drop }: { client: ClientView; limits: ClientsView['limits']; put: (c: ClientView) => void; drop: (id: string) => void }) {
  const [busy, setBusy] = useState(''), [error, setError] = useState('');
  const [ask, setAsk] = useState<'' | 'edit' | 'delete' | 'replace' | 'revoke'>('');
  /** The link as it was made a moment ago. It is not kept anywhere, so it is gone after a reload. */
  const [token, setToken] = useState('');
  const [shop, setShop] = useState(''), [entry, setEntry] = useState(''), [day, setDay] = useState(today), [reading, setReading] = useState('');
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { head.current?.focus(); }, []);
  const base = `/api/clients/${encodeURIComponent(c.id)}`;
  /** One write at a time. Returns whether it worked, so a form knows when to clear itself. */
  const run = async (what: string, f: () => Promise<void>) => {
    setBusy(what); setError('');
    try { await f(); return true; } catch (e) { setError((e as Error).message); return false; } finally { setBusy(''); }
  };
  const save = (body: Record<string, unknown>) => api<{ client: ClientView }>(base, { method: 'PUT', body }).then((r) => put(r.client));
  const hosts = c.shops.map((s) => s.host);
  const makeLink = () => run('portal', async () => { const r = await post<{ token: string; at: number }>(`${base}/portal`); setToken(r.token); put({ ...c, portal: { at: r.at } }); setAsk(''); });
  const link = token ? `${location.origin}/c/${token}` : '';
  const readings = c.shops.flatMap((s) => [s.latest, s.first].filter((r, i, all): r is NonNullable<typeof r> => !!r && all.findIndex((x) => x?.id === r.id) === i).map((r) => ({ id: r.id, label: `${s.name}, ${fmtDate(r.at)}, score ${r.checks}` })));
  const names = new Map(readings.map((r) => [r.id, r.label]));

  return (
    <article className="client-detail" aria-labelledby="client-name">
      <header className="client-head">
        <p className="client-head__back"><a href="#all">All clients</a></p>
        <h2 id="client-name" ref={head} tabIndex={-1}>{c.name}</h2>
        <dl className="client-head__facts">
          <div><dt>Contact</dt><dd>{c.contact || 'None yet'}</dd></div>
          <div><dt>Note</dt><dd className="client-detail__note">{c.note || 'None yet'}</dd></div>
        </dl>
        <div className="client-head__tools">
          <label className="field client-detail__status"><span>Status</span>
            <select value={c.status} disabled={!!busy} onChange={(e) => void run('status', () => save({ status: e.target.value }))}>{STATUS.map((s) => <option key={s.id} value={s.id}>{statusWord[s.id]}</option>)}</select>
          </label>
          <button className="btn btn--quiet btn--small" onClick={() => setAsk('edit')}>Edit details</button><button className="btn btn--quiet btn--small" onClick={() => setAsk('delete')}>Delete client</button>
        </div>
      </header>
      <p className="sr" role="status">{busy ? 'Saving' : ''}</p>
      {error && <Problem>{error}</Problem>}

      <div className="client-body">
        <div className="client-body__main">
          <section className="client-shops" aria-labelledby="client-shops-title">
            <h3 id="client-shops-title">Shops</h3>
            {c.shops.length === 0 ? <p className="empty">No shops yet. Add the address of a shop this client runs.</p> : (
              <table className="table table--stack client-shops__table">
                <thead><tr><th scope="col">Shop</th><th scope="col" className="num-col">Score now</th><th scope="col">Since the first reading</th><th scope="col" className="num-col">Readings</th><th scope="col"><span className="sr">Remove</span></th></tr></thead>
                <tbody>{c.shops.map((s) => (
                  <tr key={s.host}>
                    <th scope="row"><span className="client-shops__name">{s.latest ? <Link href={`/i/${s.latest.id}`}>{s.name}</Link> : s.name}{s.name !== s.host && <small>{s.host}</small>}</span></th>
                    <td className="num-col" data-label="Score now">{s.latest ? <Mark n={s.latest.checks} /> : <span className="note">No reading yet</span>}</td>
                    <td data-label="Since the first reading"><span className="client-shops__since">{s.latest ? <span className={`delta ${s.change == null || s.change === 0 ? '' : s.change > 0 ? 'delta--up' : 'delta--down'}`}>{changeWord(s.change)}</span> : <Link href="/">Audit it from the start page</Link>}{s.first && s.change != null && <small>From {s.first.checks} on {fmtDate(s.first.at)}</small>}</span></td>
                    <td className="num-col" data-label="Readings">{s.readings}</td>
                    <td className="client-shops__act"><button className="btn btn--quiet btn--small" disabled={!!busy} aria-label={`Remove ${s.host}`} onClick={() => void run('shops', () => save({ shops: hosts.filter((h) => h !== s.host) }))}>Remove</button></td>
                  </tr>
                ))}</tbody>
              </table>
            )}
            {c.shops.length >= limits.shops ? <p className="note">A client can have {limits.shops} shops at most.</p> : (
              <form className="client-add" onSubmit={(e) => { e.preventDefault(); void run('shops', () => save({ shops: [...hosts, shop] })).then((ok) => ok && setShop('')); }}>
                <Field label="Shop address" hint="Such as example.com"><input value={shop} onChange={(e) => setShop(e.target.value)} required maxLength={300} autoComplete="off" inputMode="url" /></Field>
                <button className="btn" disabled={!!busy}>{busy === 'shops' ? 'Saving…' : 'Add shop'}</button>
              </form>
            )}
          </section>

          <section className="client-log" aria-labelledby="client-log-title">
            <h3 id="client-log-title">Work log</h3>
            {c.log.length >= limits.log ? <p className="note">The log is full at {limits.log} entries. Remove old ones to add more.</p> : (
              <form className="client-add client-log__form" onSubmit={(e) => { e.preventDefault(); void run('log', async () => { put((await post<{ client: ClientView }>(`${base}/log`, { text: entry, at: new Date(`${day}T12:00:00`).getTime(), reading: reading || undefined })).client); }).then((ok) => { if (ok) { setEntry(''); setReading(''); } }); }}>
                <Field label="Date"><input type="date" value={day} max={today()} onChange={(e) => setDay(e.target.value)} required /></Field>
                <Field label="What was done"><input value={entry} onChange={(e) => setEntry(e.target.value)} required maxLength={500} autoComplete="off" /></Field>
                {readings.length > 0 && <Field label="Reading it belongs to"><select value={reading} onChange={(e) => setReading(e.target.value)}><option value="">None</option>{readings.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></Field>}
                <button className="btn" disabled={!!busy}>{busy === 'log' ? 'Saving…' : 'Add entry'}</button>
              </form>
            )}
            {c.log.length === 0 ? <p className="empty">Nothing logged yet. Only you see the log.</p> : (
              <ul className="client-log__list" role="list">{c.log.map((e) => (
                <li key={e.id}>
                  <time dateTime={new Date(e.at).toISOString().slice(0, 10)}>{fmtDate(e.at)}</time>
                  <p>{e.text}</p>
                  <span className="client-log__acts">
                    {e.reading && <Link href={`/i/${e.reading}`} aria-label={`Open the reading: ${names.get(e.reading) ?? e.text}`}>Open the reading</Link>}
                    <button className="btn btn--quiet btn--small" disabled={!!busy} aria-label={`Remove entry: ${e.text.slice(0, 60)}`} onClick={() => void run('log', async () => { put((await api<{ client: ClientView }>(`${base}/log/${encodeURIComponent(e.id)}`, { method: 'DELETE' })).client); })}>Remove</button>
                  </span>
                </li>
              ))}</ul>
            )}
          </section>
        </div>

        <div className="client-body__side">
          <section className="panel client-portal" aria-labelledby="client-portal-title">
            <header className="client-portal__head"><h3 id="client-portal-title">The client's own page</h3><Pill level={c.portal ? 'good' : 'plain'}>{c.portal ? 'Link is on' : 'No link'}</Pill></header>
            <p className="callout callout--sun client-portal__who">Anyone who has the link can open the page, without logging in. It shows the client's name, your studio's name and logo, the score of each shop over time and links to its reports. It never shows your note, the contact line, the work log or other clients.</p>
            {!c.portal && <><p>There is no link yet.</p><button className="btn" disabled={!!busy} onClick={() => void makeLink()}>{busy === 'portal' ? 'Making it…' : 'Make a link'}</button></>}
            {c.portal && token && <>
              <p><b>Copy the link now.</b> We keep no copy of it, so it cannot be shown again after you leave this page.</p>
              <div className="code client-portal__link"><header><span>Shown once</span><CopyButton text={link} className="btn btn--small">Copy link</CopyButton></header><pre><code>{link}</code></pre></div>
              <p><a href={`/c/${token}`} target="_blank" rel="noreferrer">Open the page in a new tab</a></p>
            </>}
            {c.portal && !token && <p>A link was made on {fmtDate(c.portal.at)} and it works. We keep no copy of it, so it cannot be shown again. If you lost it, replace it.</p>}
            {c.portal && <div className="row"><button className="btn btn--quiet btn--small" disabled={!!busy} onClick={() => setAsk('replace')}>Replace the link</button><button className="btn btn--quiet btn--small" disabled={!!busy} onClick={() => setAsk('revoke')}>Turn the link off</button></div>}
          </section>

          <section className="client-reports" aria-labelledby="client-reports-title">
            <h3 id="client-reports-title">Reports</h3>
            {c.reports.length === 0 ? <p className="empty">No reports of these shops yet. Open an audit of one of them and choose "Make a client report". It then appears here and on the client's page.</p> : (
              <ul className="client-reports__list" role="list">{c.reports.map((r) => <li key={r.token}><a href={`/r/${r.token}`} target="_blank" rel="noreferrer">Report of {fmtDate(r.created)}{r.client && ` for ${r.client}`}</a> <span className="micro">{r.host}</span></li>)}</ul>
            )}
          </section>
        </div>
      </div>

      {ask === 'edit' && <ClientForm title={`Edit ${c.name}`} save="Save" client={c} onClose={() => setAsk('')} onSave={async (body) => { await save(body); setAsk(''); }} />}
      {ask === 'delete' && <Confirm title={`Delete ${c.name}?`} yes="Delete client" busy={busy === 'delete'} onClose={() => setAsk('')} onYes={() => void run('delete', async () => { await api(base, { method: 'DELETE' }); drop(c.id); }).then((ok) => !ok && setAsk(''))}>
        <p>This removes the client, its work log and its link. The client's page stops working. Readings and reports of the shops stay where they are.</p><p>It cannot be undone.</p></Confirm>}
      {ask === 'replace' && <Confirm title="Replace the link?" yes="Replace the link" busy={busy === 'portal'} onClose={() => setAsk('')} onYes={() => void makeLink().then((ok) => !ok && setAsk(''))}>
        <p>The old link stops working at once. You get a new one to send to {c.name}.</p></Confirm>}
      {ask === 'revoke' && <Confirm title="Turn the link off?" yes="Turn the link off" busy={busy === 'portal'} onClose={() => setAsk('')} onYes={() => void run('portal', async () => { await api(`${base}/portal`, { method: 'DELETE' }); setToken(''); put({ ...c, portal: null }); }).then(() => setAsk(''))}>
        <p>Whoever has the link sees a page that says it does not work. You can make a new link later.</p></Confirm>}
    </article>
  );
}
