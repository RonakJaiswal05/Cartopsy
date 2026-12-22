import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AuditView } from '../server/audits.ts';

interface Turn { role: 'user' | 'assistant'; text: string }
/** Questions about one shop. The conversation stays in this browser tab; the server keeps none of it. */
export default function Ask({ id, name, view }: { id: string; name: string; view: AuditView }) {
  const key = `ask:${id}`;
  const [turns, setTurns] = useState<Turn[]>(() => { try { return JSON.parse(sessionStorage.getItem(key) ?? '[]') as Turn[]; } catch { return []; } });
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const end = useRef<HTMLDivElement>(null), stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const keep = (t: Turn[]) => { setTurns(t); try { sessionStorage.setItem(key, JSON.stringify(t.slice(-20))); } catch { /* a full or closed store only means it is not remembered */ } };
  const ask = async (q: string) => {
    if (busy || !q.trim()) return;
    const asked: Turn[] = [...turns, { role: 'user', text: q.trim() }];
    setTurns(asked); setText(''); setError(''); setBusy(true);
    stop.current = new AbortController();
    try {
      const r = await fetch(`/api/inspections/${id}/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ turns: asked.slice(-11) }), signal: stop.current.signal });
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'That did not work. Try again.');
      const read = r.body!.pipeThrough(new TextDecoderStream()).getReader();
      let answer = '';
      for (;;) { const { done, value } = await read.read(); if (done) break; answer += value; setTurns([...asked, { role: 'assistant', text: answer }]); }
      keep([...asked, { role: 'assistant', text: answer }]);
    } catch (e) {
      if (stop.current?.signal.aborted) return;
      setTurns(turns); setText(q); setError(e instanceof TypeError ? 'The server is not answering. Try again.' : (e as Error).message);
    }
    setBusy(false);
  };
  useEffect(() => { if (turns.length) end.current?.scrollIntoView({ block: 'nearest' }); }, [turns]);
  const left = view.asks.filter((q) => !turns.some((t) => t.text === q));
  return (
    <section className="chat" aria-labelledby="ask-h">
      <h2 id="ask-h">Ask about {name}</h2>
      <p className="under">Claude has read the shop and this audit. {view.open ? 'Ask it anything about them.' : 'These questions are answered already. Asking your own needs a Claude key on this server.'}</p>
      <ol className="chat__turns" role="list" aria-busy={busy}>{turns.map((t, i) => <li key={i} className={`chat__${t.role}`}><span className="sr">{t.role === 'user' ? 'You asked' : 'Claude answered'}</span><p className="lines">{t.text}</p></li>)}
        {busy && turns.at(-1)?.role === 'user' && <li className="chat__assistant"><p className="waiting">Thinking…</p></li>}</ol>
      <p className="sr" role="status">{busy ? 'Claude is answering' : turns.at(-1)?.role === 'assistant' ? 'The answer is ready' : ''}</p>
      <div ref={end} />
      {left.length > 0 && <div className="chat__ready">{left.map((q) => <button key={q} type="button" disabled={busy} onClick={() => void ask(q)}>{q}</button>)}</div>}
      {error && <p className="field-error" role="alert">{error}</p>}
      {view.open && <form className="ask__box" onSubmit={(e: FormEvent) => { e.preventDefault(); void ask(text); }}><input aria-label="Your question" value={text} onChange={(e) => setText(e.target.value)} maxLength={800} placeholder="Why is nobody buying the gift box?" /><button className="btn" disabled={busy || !text.trim()}>Ask</button></form>}
      {turns.length > 0 && !busy && <button type="button" className="link" onClick={() => { keep([]); setError(''); }}>Start over</button>}
    </section>
  );
}
