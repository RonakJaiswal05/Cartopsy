/** Answers like the Claude API does, word by word, and remembers what it was asked. No key and no internet needed. */
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export type Script = (body: any, n: number) => { text?: string; stop?: string; status?: number; error?: string; usage?: Record<string, number>; model?: string; hang?: boolean };
export async function fakeClaude(script: Script) {
  const asked: { headers: http.IncomingHttpHeaders; body: any }[] = [];
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const body = JSON.parse(raw || '{}'); asked.push({ headers: req.headers, body });
    const r = script(body, asked.length);
    if (r.status) return void res.writeHead(r.status, { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type: 'x', message: r.error ?? 'no' } }));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    const usage = { input_tokens: 10_000, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, ...r.usage };
    send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: r.model ?? body.model, content: [], stop_reason: null, stop_sequence: null, usage } });
    send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
    const text = r.text ?? '';
    for (let i = 0; i < text.length; i += 400) send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: text.slice(i, i + 400) } });
    if (r.hang) return;
    send('content_block_stop', { index: 0 });
    send('message_delta', { delta: { stop_reason: r.stop ?? 'end_turn', stop_sequence: null }, usage: { output_tokens: r.usage?.output_tokens ?? 5000 } });
    send('message_stop', {});
    res.end();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked, close: () => { server.closeAllConnections(); server.close(); } };
}
