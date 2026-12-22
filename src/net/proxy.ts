/**
 * A tiny forward proxy that Chromium is forced to use. The browser runs the
 * store's own scripts, so checking page URLs is not enough: any script could
 * fetch http://169.254.169.254. Here every connection the browser opens, for
 * any reason, goes through the same address check as our own fetches.
 */
import http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { openSocket, resolveTarget, type Target } from './guard.ts';

export interface GuardProxy {
  url: string;
  blocked: string[];
  close(): Promise<void>;
}

export async function startGuardProxy(maxBytes = 80_000_000, requestMs = 40_000): Promise<GuardProxy> {
  const blocked: string[] = [];
  const sockets = new Set<Socket>();
  let bytes = 0;
  const meter = (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes > maxBytes) for (const s of sockets) s.destroy();
  };

  const server = http.createServer(async (req, res) => {
    const giveUp = (status: number) => { try { res.headersSent ? res.destroy() : res.writeHead(status).end(); } catch { res.destroy(); } };
    let out: http.ClientRequest | undefined;
    const timer = setTimeout(() => { out?.destroy(); giveUp(504); }, requestMs);
    res.on('error', () => {});
    req.on('error', () => out?.destroy());
    res.on('close', () => { clearTimeout(timer); out?.destroy(); });
    let socket: Socket;
    let target: Target;
    try {
      target = await resolveTarget(req.url ?? '');
      socket = await openSocket(target);
    } catch {
      blocked.push(String(req.url).slice(0, 300));
      return giveUp(403);
    }
    // What follows runs on a stranger's answer. Anything it breaks ends this one request.
    try {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      if (res.destroyed || res.writableEnded) return void socket.destroy();
      const headers: http.OutgoingHttpHeaders = { ...req.headers, host: target.url.host, connection: 'close' };
      delete headers['proxy-connection'];
      delete headers.upgrade;
      out = http.request({ method: req.method, path: target.url.pathname + target.url.search, headers, createConnection: () => socket }, (upstream) => {
        try {
          const status = upstream.statusCode ?? 0;
          upstream.on('error', () => res.destroy());
          if (status < 200 || status > 599) { upstream.destroy(); return giveUp(502); }
          upstream.on('data', meter);
          res.writeHead(status, upstream.headers);
          upstream.pipe(res);
        } catch { upstream.destroy(); giveUp(502); }
      });
      out.on('error', () => giveUp(502));
      // An answer that switches protocol has no place in a plain request.
      out.on('upgrade', (_, s) => { s.destroy(); giveUp(502); });
      req.pipe(out);
    } catch {
      socket.destroy();
      giveUp(502);
    }
  });
  server.on('upgrade', (_, s: Socket) => s.destroy());
  server.on('clientError', (_, s) => s.destroy());

  server.on('connect', async (req, client: Socket, head: Buffer) => {
    client.on('error', () => client.destroy());
    try {
      const target = await resolveTarget(`https://${req.url}`);
      const socket = await openSocket(target);
      if (client.destroyed) return void socket.destroy();
      sockets.add(socket);
      socket.setTimeout(60_000, () => socket.destroy());
      socket.on('close', () => (sockets.delete(socket), client.destroy()));
      socket.on('error', () => client.destroy());
      client.on('close', () => socket.destroy());
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) socket.write(head);
      socket.on('data', meter);
      socket.pipe(client);
      client.pipe(socket);
    } catch {
      blocked.push(String(req.url).slice(0, 300));
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    }
  });

  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    blocked,
    close: () =>
      new Promise((r) => {
        for (const s of sockets) s.destroy();
        server.close(() => r());
      }),
  };
}
