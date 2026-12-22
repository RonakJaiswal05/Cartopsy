/**
 * A tiny forward proxy that Chromium is forced to use. The browser runs the
 * store's own scripts, so checking page URLs is not enough: any script could
 * fetch http://169.254.169.254. Here every connection the browser opens, for
 * any reason, goes through the same address check as our own fetches.
 */
import http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { openSocket, resolveTarget } from './guard.ts';

export interface GuardProxy {
  url: string;
  blocked: string[];
  close(): Promise<void>;
}

export async function startGuardProxy(maxBytes = 80_000_000): Promise<GuardProxy> {
  const blocked: string[] = [];
  const sockets = new Set<Socket>();
  let bytes = 0;
  const meter = (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes > maxBytes) for (const s of sockets) s.destroy();
  };

  const server = http.createServer(async (req, res) => {
    try {
      const target = await resolveTarget(req.url ?? '');
      const socket = await openSocket(target);
      const headers: http.OutgoingHttpHeaders = { ...req.headers, host: target.url.host, connection: 'close' };
      delete headers['proxy-connection'];
      const out = http.request({ method: req.method, path: target.url.pathname + target.url.search, headers, createConnection: () => socket }, (upstream) => {
        upstream.on('data', meter);
        res.writeHead(upstream.statusCode ?? 502, upstream.headers);
        upstream.pipe(res);
      });
      out.on('error', () => res.destroy());
      req.pipe(out);
    } catch {
      blocked.push(String(req.url));
      res.writeHead(403).end();
    }
  });

  server.on('connect', async (req, client: Socket, head: Buffer) => {
    client.on('error', () => client.destroy());
    try {
      const target = await resolveTarget(`https://${req.url}`);
      const socket = await openSocket(target);
      sockets.add(socket);
      socket.on('close', () => (sockets.delete(socket), client.destroy()));
      socket.on('error', () => client.destroy());
      client.on('close', () => socket.destroy());
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) socket.write(head);
      socket.on('data', meter);
      socket.pipe(client);
      client.pipe(socket);
    } catch {
      blocked.push(String(req.url));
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
