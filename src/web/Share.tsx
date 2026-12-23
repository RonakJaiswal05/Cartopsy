import { useEffect, useState } from 'react';
import type { Agency } from '../server/app.ts';
import { api } from './api.ts';
import { CopyButton, Dialog, Field, Waiting } from './ui.tsx';

export default function ShareDialog({ inspection, before, name, onClose }: { inspection: string; before?: string; name: string; onClose: () => void }) {
  const [agency, setAgency] = useState<Agency | null>(null);
  const [client, setClient] = useState(name);
  const [note, setNote] = useState('');
  const [compare, setCompare] = useState(!!before);
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<Agency>('/api/agency', { stay: true }).then(setAgency, (e) => setError(e.message)); }, []);
  if (!agency) return <Dialog title="Make a client report" onClose={onClose}>{error ? <p className="field-error">{error}</p> : <Waiting />}</Dialog>;
  const logo = (file?: File) => {
    if (!file) return;
    if (file.size > 400_000) return setError('Use a logo under 400 KB.');
    const r = new FileReader();
    r.onload = () => { setError(''); setAgency({ ...agency, logo: String(r.result) }); };
    r.readAsDataURL(file);
  };
  const make = async () => {
    setBusy(true); setError('');
    try { await api('/api/agency', { method: 'PUT', body: agency, stay: true }); setToken((await api<{ token: string }>('/api/reports', { method: 'POST', body: { inspection, before: compare ? before : undefined, client, note }, stay: true })).token); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };
  return (
    <Dialog title={token ? 'The report is ready' : 'Make a client report'} onClose={onClose}>
      {token ? (
        <>
          <p>Anyone who can reach this server and has this link can read the report. It has no editing tools and shows nothing else you have inspected.</p>
          <div className="code share__link"><header><span>Link for your client</span><CopyButton className="btn btn--small" text={`${location.origin}/r/${token}`}>Copy link</CopyButton></header><pre><code>{`${location.origin}/r/${token}`}</code></pre></div>
          <div className="row"><a className="btn btn--hot" href={`/r/${token}`} target="_blank" rel="noreferrer">Open the report</a><a className="btn btn--quiet" href={`/r/${token}/report.pdf`} download>Download as PDF</a></div>
        </>
      ) : (
        <form className="share" onSubmit={(e) => { e.preventDefault(); void make(); }}>
          <Field label="Prepared for"><input value={client} onChange={(e) => setClient(e.target.value)} maxLength={120} /></Field>
          <Field label="A few words to open with" hint="Optional. Shown at the top in your name."><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} /></Field>
          {before && <label className="check"><input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} /> Include what changed since the last inspection</label>}
          <fieldset><legend>Your studio</legend>
            <Field label="Name"><input value={agency.name} onChange={(e) => setAgency({ ...agency, name: e.target.value })} maxLength={80} /></Field>
            <Field label="Contact line" hint="An address, a phone number or a website."><input value={agency.email} onChange={(e) => setAgency({ ...agency, email: e.target.value })} maxLength={120} /></Field>
            <div className="share__two"><Field label="Colour"><input type="color" value={agency.accent} onChange={(e) => setAgency({ ...agency, accent: e.target.value })} /></Field>
              <Field label="Logo" hint="PNG, JPEG or WebP, under 400 KB."><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => logo(e.target.files?.[0])} /></Field></div>
            {agency.logo && <div className="share__logo"><img src={agency.logo} alt="Your logo" /><button type="button" className="btn btn--quiet btn--small" onClick={() => setAgency({ ...agency, logo: null })}>Remove</button></div>}
          </fieldset>
          {error && <p className="field-error" role="alert">{error}</p>}
          <button className="btn btn--hot" disabled={busy}>{busy ? 'Making it…' : 'Make the report'}</button>
        </form>
      )}
    </Dialog>
  );
}
