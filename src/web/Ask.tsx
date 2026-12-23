import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { View } from './Report.tsx';
import { useAccess } from './ui.tsx';

interface Turn { role: 'user' | 'assistant'; text: string }
/** Questions about one shop. The conversation stays in this browser tab; the server keeps none of it. */
export default function Ask({ id, name, view, reload }: { id: string; name: string; view: View; reload: () => Promise<void> }) {
  const key = `ask:${id}`, { sells } = useAccess();
  const more = view.questionsLeft ?? null, saved = !!view.result?.saved, open = view.open && more !== 0;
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
    if (more !== null) void reload(); // counts the questions again
  };
  useEffect(() => { if (turns.length) end.current?.scrollIntoView({ block: 'nearest' }); }, [turns]);
  // The prepared questions of a practice shop are always free. Any other suggestion would use one up.
  const left = (open || saved ? view.asks : []).filter((q) => !turns.some((t) => t.text === q));
  return (
    <section className="rp-part rp-ask" aria-labelledby="ask-h">
      <h2 id="ask-h">Ask about {name}</h2>
      <p className="lead">Claude has read the shop and this audit. {open ? 'Ask it anything about them.' : saved ? `These questions are answered already. ${sells ? 'To ask your own, open a shop with a credit.' : 'Asking your own needs a Claude key on this server.'}` : ''}</p>
      {more !== null && !saved && (more > 0
        ? <p className="left" role="status"><b>{more}</b> {more === 1 ? 'question' : 'questions'} left for this shop</p>
        : <p className="callout callout--sun" role="status">{view.mine ? 'You have used all the questions that came with this audit. The answers stay on this page until you close the tab.' : 'Only the browser that paid for this audit can ask questions about it.'}</p>)}
      {(turns.length > 0 || busy) && <ol className="chat" role="list" aria-busy={busy}>
        {turns.map((t, i) => <li key={i} className={`chat__msg ${t.role === 'user' ? 'chat__msg--me' : ''}`.trim()}><span className="sr">{t.role === 'user' ? 'You asked: ' : 'Claude answered: '}</span><p className="pre">{t.text}</p></li>)}
        {busy && turns.at(-1)?.role === 'user' && <li className="chat__msg"><p className="waiting">Thinking</p></li>}
      </ol>}
      <p className="sr" role="status">{busy ? 'Claude is answering' : turns.at(-1)?.role === 'assistant' ? 'The answer is ready' : ''}</p>
      <div ref={end} />
      {left.length > 0 && <ul className="chips" role="list" aria-label="Questions you can ask">{left.map((q) => <li key={q}><button type="button" className="chip" disabled={busy} onClick={() => void ask(q)}>{q}</button></li>)}</ul>}
      {error && <p className="field-error" role="alert">{error}</p>}
      {open && <form className="chat__form" onSubmit={(e: FormEvent) => { e.preventDefault(); void ask(text); }}><input aria-label="Your question" value={text} onChange={(e) => setText(e.target.value)} maxLength={800} placeholder="Why is nobody buying the gift box?" /><button className="btn" disabled={busy || !text.trim()}>Ask</button></form>}
      {turns.length > 0 && !busy && <button type="button" className="link" onClick={() => { keep([]); setError(''); }}>Start over</button>}
    </section>
  );
}
