/**
 * Clients: an agency groups the shops it audits by client, keeps a short work log,
 * and gives each client one private link that shows that client's scores and reports.
 * Every row carries its holder and every query filters by it.
 */
import type { Hono } from 'hono';
import { createHash, randomBytes } from 'node:crypto';
import { HttpError, need, text } from './app.ts';
import type { Access, Holder, Mine } from './access.ts';
import { newId, type Db } from './db.ts';

export const STATUSES = ['lead', 'active', 'paused', 'done'] as const;
export type ClientStatus = (typeof STATUSES)[number];
export const LIMITS = { clients: 200, shops: 20, log: 300, name: 80, contact: 160, note: 2000, entry: 500, history: 60, reports: 50 } as const;

/** One reading, as the workspace shows it. `checks` is the built-in score out of 100. */
export interface ReadingView { id: string; at: number; checks: number; score: number | null }
export interface ReportLink { token: string; host: string; client: string; created: number }
export interface ShopView { host: string; name: string; readings: number; latest: ReadingView | null; first: ReadingView | null; /** Latest minus first built-in score. Null with fewer than two readings. */ change: number | null }
export interface LogEntry { id: string; at: number; text: string; reading: string | null }
/** GET /api/clients answers { clients: ClientView[], limits }. */
export interface ClientView { id: string; name: string; contact: string; note: string; status: ClientStatus; created: number; updated: number; /** When the portal link was made. The link itself is shown once and never kept. */ portal: { at: number } | null; shops: ShopView[]; log: LogEntry[]; reports: ReportLink[] }
export interface ClientsView { clients: ClientView[]; limits: { clients: number; shops: number; log: number } }
/** GET /api/portal/:token. This is everything a client's link gives away. */
export interface PortalView { agency: { name: string; accent: string; logo: string | null }; client: string; shops: { name: string; host: string; history: { at: number; score: number }[]; reports: { token: string; created: number }[] }[] }

export interface ClientsOptions {
  db: Db; access: Access;
  /** The studio's name, colour and logo for a holder. Only name, accent and logo ever reach a portal. */
  agencyOf: (holderId: string) => { name: string; email: string; accent: string; logo: string | null };
  now?: () => number;
}

interface Row { id: string; holder: string; name: string; contact: string; note: string; status: ClientStatus; shops: string; created: number; updated: number; portal_hash: string | null; portal_at: number | null }
const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
/** A shop is kept as its host name, the way inspections keep it. An address may be pasted instead. */
export function hostOf(value: unknown): string | null {
  const raw = text(value, 300).toLowerCase();
  if (!raw || /\s/.test(raw)) return null;
  let host: string;
  try { host = new URL(/^https?:\/\//.test(raw) ? raw : `https://${raw}`).hostname.replace(/\.$/, ''); } catch { return null; }
  return host.length <= 253 && host.includes('.') && host.split('.').every((l) => LABEL.test(l)) ? host : null;
}
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const MISSING = 'That client was not found.', NO_PORTAL = 'This link does not work. Ask whoever sent it for a new one.';

export function addClients(app: Hono, o: ClientsOptions) {
  const { db, access } = o, now = o.now ?? Date.now;
  db.exec(`
    CREATE TABLE IF NOT EXISTS clients (
      id TEXT PRIMARY KEY, holder TEXT NOT NULL, name TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('lead','active','paused','done')), shops TEXT NOT NULL DEFAULT '[]',
      created INTEGER NOT NULL, updated INTEGER NOT NULL, portal_hash TEXT UNIQUE, portal_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS clients_holder ON clients (holder, created);
    CREATE TABLE IF NOT EXISTS client_log (
      id TEXT PRIMARY KEY, client TEXT NOT NULL REFERENCES clients ON DELETE CASCADE, holder TEXT NOT NULL, at INTEGER NOT NULL, text TEXT NOT NULL, reading TEXT
    );
    CREATE INDEX IF NOT EXISTS client_log_client ON client_log (client, at DESC);
  `);
  const one = db.prepare('SELECT * FROM clients WHERE id = ? AND holder = ?');
  const all = db.prepare('SELECT * FROM clients WHERE holder = ? ORDER BY created DESC LIMIT ?');
  const count = db.prepare('SELECT COUNT(*) AS n FROM clients WHERE holder = ?');
  const logOf = db.prepare('SELECT id, at, text, reading FROM client_log WHERE client = ? AND holder = ? ORDER BY at DESC, rowid DESC LIMIT ?');
  const reportsOf = db.prepare('SELECT r.token, r.client, r.created, i.host FROM reports r JOIN inspections i ON i.id = r.inspection_id WHERE r.holder = ? ORDER BY r.created DESC LIMIT 2000');
  const hostOfReading = db.prepare('SELECT host FROM inspections WHERE id = ?');

  const find = (id: string, holder: Holder) => { const r = one.get(id, holder.id) as Row | undefined; need(r, MISSING, 404); return r; };
  const shopsOf = (r: Row) => JSON.parse(r.shops) as string[];
  /** Asks once for everything the holder may see, and shop by shop only when that list was cut short. */
  const readings = (holder: Holder) => {
    const everything = access.mine(holder), whole = everything.length < 500, by = new Map<string, Mine[]>();
    if (whole) for (const m of everything) by.set(m.host, [...(by.get(m.host) ?? []), m]);
    return (host: string) => { let v = by.get(host); if (!v) by.set(host, (v = whole ? [] : access.mine(holder, host).filter((m) => m.host === host))); return v; };
  };
  const links = (holder: string) => {
    const by = new Map<string, ReportLink[]>();
    for (const r of reportsOf.all(holder) as { token: string; client: string | null; created: number; host: string }[]) by.set(r.host, [...(by.get(r.host) ?? []), { token: r.token, host: r.host, client: r.client ?? '', created: r.created }]);
    return (hosts: string[]) => hosts.flatMap((h) => by.get(h) ?? []).sort((a, b) => b.created - a.created).slice(0, LIMITS.reports);
  };
  const reading = (m: Mine): ReadingView => ({ id: m.id, at: m.started, checks: m.checks, score: m.score });
  const view = (r: Row, holder: Holder, mine = readings(holder), reports = links(holder.id)): ClientView => {
    const hosts = shopsOf(r);
    return {
      id: r.id, name: r.name, contact: r.contact, note: r.note, status: r.status, created: r.created, updated: r.updated, portal: r.portal_hash && r.portal_at ? { at: r.portal_at } : null,
      shops: hosts.map((host) => { const m = mine(host), latest = m[0], first = m.at(-1); return { host, name: latest?.name || host, readings: m.length, latest: latest ? reading(latest) : null, first: first ? reading(first) : null, change: m.length > 1 ? latest.checks - first!.checks : null }; }),
      log: (logOf.all(r.id, holder.id, LIMITS.log) as unknown as LogEntry[]).map((e) => ({ id: e.id, at: e.at, text: e.text, reading: e.reading })),
      reports: reports(hosts),
    };
  };
  const body = async (c: { req: { json: () => Promise<unknown> } }) => { const b = await c.req.json(); need(b && typeof b === 'object' && !Array.isArray(b), 'Send an object.'); return b as Record<string, unknown>; };
  /** What a write may set. Only the keys that were sent are returned, so an edit can change one thing. */
  const fields = (b: Record<string, unknown>) => {
    const out: Partial<Pick<Row, 'name' | 'contact' | 'note' | 'status' | 'shops'>> = {};
    if ('name' in b) { need(typeof b.name === 'string' && b.name.trim().length <= LIMITS.name, `Keep the name under ${LIMITS.name} characters.`); out.name = text(b.name, LIMITS.name); need(out.name, 'Give the client a name.'); }
    if ('contact' in b) { need(typeof b.contact === 'string' && b.contact.trim().length <= LIMITS.contact, `Keep the contact line under ${LIMITS.contact} characters.`); out.contact = text(b.contact, LIMITS.contact); }
    if ('note' in b) { need(typeof b.note === 'string' && b.note.trim().length <= LIMITS.note, `Keep the note under ${LIMITS.note} characters.`); out.note = text(b.note, LIMITS.note); }
    if ('status' in b) { need(STATUSES.includes(b.status as ClientStatus), 'That status is not one of lead, active, paused or done.'); out.status = b.status as ClientStatus; }
    if ('shops' in b) {
      need(Array.isArray(b.shops), 'Send the shops as a list.');
      need(b.shops.length <= LIMITS.shops, `A client can have ${LIMITS.shops} shops at most.`);
      const hosts = b.shops.map((s) => { const h = hostOf(s); need(h, `"${text(s, 60)}" is not a shop address. Use something like example.com.`); return h; });
      out.shops = JSON.stringify([...new Set(hosts)]);
    }
    return out;
  };

  app.get('/api/clients', (c) => {
    const holder = access.must(c, 'clients'), mine = readings(holder), reports = links(holder.id);
    return c.json({ clients: (all.all(holder.id, LIMITS.clients) as unknown as Row[]).map((r) => view(r, holder, mine, reports)), limits: { clients: LIMITS.clients, shops: LIMITS.shops, log: LIMITS.log } } satisfies ClientsView);
  });
  app.post('/api/clients', async (c) => {
    const holder = access.must(c, 'clients'), f = fields(await body(c));
    need(f.name, 'Give the client a name.');
    need((count.get(holder.id) as { n: number }).n < LIMITS.clients, `You can keep ${LIMITS.clients} clients. Remove one you no longer work for first.`, 409);
    const id = newId(12), at = now();
    db.prepare('INSERT INTO clients (id, holder, name, contact, note, status, shops, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, holder.id, f.name, f.contact ?? '', f.note ?? '', f.status ?? 'lead', f.shops ?? '[]', at, at);
    return c.json({ client: view(find(id, holder), holder) });
  });
  app.get('/api/clients/:id', (c) => { const holder = access.must(c, 'clients'); return c.json({ client: view(find(c.req.param('id'), holder), holder) }); });
  app.put('/api/clients/:id', async (c) => {
    const holder = access.must(c, 'clients'), r = find(c.req.param('id'), holder), f = fields(await body(c));
    db.prepare('UPDATE clients SET name = ?, contact = ?, note = ?, status = ?, shops = ?, updated = ? WHERE id = ? AND holder = ?').run(f.name ?? r.name, f.contact ?? r.contact, f.note ?? r.note, f.status ?? r.status, f.shops ?? r.shops, now(), r.id, holder.id);
    return c.json({ client: view(find(r.id, holder), holder) });
  });
  app.delete('/api/clients/:id', (c) => {
    const holder = access.must(c, 'clients'), r = find(c.req.param('id'), holder);
    db.prepare('DELETE FROM client_log WHERE client = ? AND holder = ?').run(r.id, holder.id);
    db.prepare('DELETE FROM clients WHERE id = ? AND holder = ?').run(r.id, holder.id);
    return c.json({ ok: true });
  });

  app.post('/api/clients/:id/log', async (c) => {
    const holder = access.must(c, 'clients'), r = find(c.req.param('id'), holder), b = await body(c);
    need(typeof b.text === 'string' && b.text.trim().length <= LIMITS.entry, `Keep an entry under ${LIMITS.entry} characters.`);
    const words = text(b.text, LIMITS.entry), at = b.at == null ? now() : b.at;
    need(words, 'Write what was done.');
    need(typeof at === 'number' && Number.isFinite(at) && at >= Date.UTC(2000, 0, 1) && at <= now() + 2 * 86_400_000, 'That date is not one we can keep.');
    let linked: string | null = null;
    if (b.reading != null && b.reading !== '') {
      linked = text(b.reading, 40);
      // A reading may only be linked when this holder can open it. Anything else looks the same as one that does not exist.
      const host = (hostOfReading.get(linked) as { host: string } | undefined)?.host;
      need(host && access.mine(holder, host).some((m) => m.id === linked), 'That reading was not found.', 404);
    }
    need((db.prepare('SELECT COUNT(*) AS n FROM client_log WHERE client = ? AND holder = ?').get(r.id, holder.id) as { n: number }).n < LIMITS.log, `A log holds ${LIMITS.log} entries. Remove old ones first.`, 409);
    db.prepare('INSERT INTO client_log (id, client, holder, at, text, reading) VALUES (?, ?, ?, ?, ?, ?)').run(newId(9), r.id, holder.id, Math.round(at), words, linked);
    db.prepare('UPDATE clients SET updated = ? WHERE id = ? AND holder = ?').run(now(), r.id, holder.id);
    return c.json({ client: view(find(r.id, holder), holder) });
  });
  app.delete('/api/clients/:id/log/:entry', (c) => {
    const holder = access.must(c, 'clients'), r = find(c.req.param('id'), holder);
    const gone = db.prepare('DELETE FROM client_log WHERE id = ? AND client = ? AND holder = ?').run(c.req.param('entry'), r.id, holder.id);
    need(Number(gone.changes) > 0, 'That entry was not found.', 404);
    return c.json({ client: view(find(r.id, holder), holder) });
  });

  /* ---------- the client's own link ---------- */
  app.post('/api/clients/:id/portal', (c) => {
    const holder = access.must(c, 'clients'), r = find(c.req.param('id'), holder);
    // 192 random bits. Only the hash is kept, so a copy of the database opens no portal.
    const token = randomBytes(24).toString('base64url'), at = now();
    db.prepare('UPDATE clients SET portal_hash = ?, portal_at = ?, updated = ? WHERE id = ? AND holder = ?').run(digest(token), at, at, r.id, holder.id);
    return c.json({ token, at });
  });
  app.delete('/api/clients/:id/portal', (c) => {
    const holder = access.must(c, 'clients'), r = find(c.req.param('id'), holder);
    db.prepare('UPDATE clients SET portal_hash = NULL, portal_at = NULL, updated = ? WHERE id = ? AND holder = ?').run(now(), r.id, holder.id);
    return c.json({ ok: true });
  });
  const byPortal = db.prepare('SELECT * FROM clients WHERE portal_hash = ?');
  // Public. A wrong, old or malformed token is hashed and looked up like a good one, and gets one and the same answer.
  app.get('/api/portal/:token', (c) => {
    const r = byPortal.get(digest(c.req.param('token').slice(0, 200))) as Row | undefined;
    if (!r) throw new HttpError(404, NO_PORTAL);
    // Whoever made the link decides what it shows: only readings that holder could see.
    const holder: Holder = { id: r.holder, owner: r.holder === 'owner', features: ['clients'], watches: 0 }, agency = o.agencyOf(r.holder), reports = links(r.holder);
    const out: PortalView = {
      agency: { name: agency.name, accent: agency.accent, logo: agency.logo },
      client: r.name,
      shops: shopsOf(r).map((host) => {
        const m = access.mine(holder, host).filter((x) => x.host === host);
        return { name: m[0]?.name || host, host, history: m.slice(0, LIMITS.history).reverse().map((x) => ({ at: x.started, score: x.checks })), reports: reports([host]).map((x) => ({ token: x.token, created: x.created })) };
      }),
    };
    return c.json(out);
  });
}
