/**
 * Watching: a shop is read again every week with the built-in checks, its score is kept, and the holder is told
 * in the app when it got worse or better. Claude is never asked here, so a watch costs no API money.
 *
 * Everything that must survive a restart is in the database: which reading is in flight for which watch, and
 * which readings were already counted. One reading is in flight at a time, for all holders together.
 */
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import type { Hono } from 'hono';
import { compare } from '../inspect/compare.ts';
import type { Inspection } from '../inspect/crawl.ts';
import { checksScore } from '../inspect/score.ts';
import { isBlockedAddress } from '../net/address.ts';
import { GuardError, isDemoHost, parsePublicUrl } from '../net/guard.ts';
import type { Access, Holder } from './access.ts';
import { HttpError, need, text } from './app.ts';
import type { Db } from './db.ts';
import { bucket } from './limits.ts';

export interface WatchRun { id: string; at: number; checks: number; findings: number }
export interface WatchChange { at: number; before: number; after: number; /** Titles of what is new or weighs more, at most 5. */ worse: string[]; fixed: string[]; seen: boolean }
export interface WatchView {
  id: string; host: string; name: string; since: number;
  /** When the next check is due. Null when the watch has stopped after three failures. */
  next: number | null;
  last: WatchRun | null; /** Oldest first, at most 60. */ history: WatchRun[];
  change: WatchChange | null; failing: string | null;
  /** A check is running or about to. */ checking: boolean;
  /** The holder now has room for fewer shops than it watches, and this one is over the line. It is kept but not checked. */ paused: boolean;
  /** When "check now" may be used again, or null when it may be used now. */ runAgain: number | null;
}
export interface WatchesView { limit: number; watches: WatchView[] }
export interface WatchOptions {
  db: Db; access: Access; now?: () => number;
  /** How many shops a holder id may have watched right now, 0 when its right is gone. Without it the number from the time of adding counts. */
  entitled?: (holderId: string) => number;
  /** For the jitter, between 0 and 1. */
  random?: () => number;
  /** False leaves the ten minute timer off. `tick` still works. */
  timer?: boolean;
}

export const WEEK = 7 * 86_400_000, DAY = 86_400_000;
/** Up to this much later than a week, so that not every watch falls due in the same minute. */
export const JITTER = 6 * 3_600_000;
/** A reading that has not finished after this long counts as failed. */
export const STUCK = 45 * 60_000;
export const HISTORY = 60, FAILURES = 3, TICK = 10 * 60_000;
/** Readings that may be started for one holder in 24 hours: adding and removing in a loop ends here. */
export const startsADay = (limit: number) => limit + 3;

interface Row { id: string; holder: string; host: string; url: string; name: string; since: number; next: number | null; lim: number; pending: string | null; pending_at: number | null; failures: number; failing: string | null; manual: number | null; change: string | null }
const STOPPED = 'This shop could not be read three times in a row, so the weekly check has stopped. Check that the address still works, then use "Check now".';
const ONCE = 'The last check did not work. It will be tried again tomorrow.';

export function addWatches(app: Hono, o: WatchOptions): { tick(): Promise<void>; stop(): void } {
  const { db, access } = o, now = o.now ?? Date.now, random = o.random ?? Math.random;
  db.exec(`
    CREATE TABLE IF NOT EXISTS watches (
      id TEXT PRIMARY KEY, holder TEXT NOT NULL, host TEXT NOT NULL, url TEXT NOT NULL, name TEXT NOT NULL, since INTEGER NOT NULL, next INTEGER, lim INTEGER NOT NULL,
      pending TEXT, pending_at INTEGER, failures INTEGER NOT NULL DEFAULT 0, failing TEXT, manual INTEGER, change TEXT, UNIQUE (holder, host)
    );
    CREATE INDEX IF NOT EXISTS watches_next ON watches (next);
    CREATE TABLE IF NOT EXISTS watch_runs (watch TEXT NOT NULL, holder TEXT NOT NULL, inspection TEXT NOT NULL, at INTEGER NOT NULL, checks INTEGER NOT NULL, findings INTEGER NOT NULL, PRIMARY KEY (watch, inspection)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS watch_runs_at ON watch_runs (watch, at);
    CREATE TABLE IF NOT EXISTS watch_starts (holder TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS watch_starts_holder ON watch_starts (holder, at);
  `);
  const writeLimit = bucket(20, 4);
  const limitOf = (holder: string, stored: number) => (o.entitled ? Math.max(0, Math.floor(o.entitled(holder)) || 0) : stored);
  const startsToday = (holder: string) => (db.prepare('SELECT COUNT(*) AS n FROM watch_starts WHERE holder = ? AND at > ?').get(holder, now() - DAY) as { n: number }).n;
  const nextWeek = () => now() + WEEK + Math.floor(Math.min(1, Math.max(0, random())) * JITTER);
  /** The watches of a holder that fit its limit: the oldest ones. The others wait until there is room again. */
  const within = (holder: string, limit: number) => new Set((db.prepare('SELECT id FROM watches WHERE holder = ? ORDER BY since, rowid LIMIT ?').all(holder, Math.max(0, limit)) as { id: string }[]).map((r) => r.id));
  const runsOf = (watch: string, holder: string) => (db.prepare('SELECT inspection AS id, at, checks, findings FROM watch_runs WHERE watch = ? AND holder = ? ORDER BY at DESC, inspection DESC LIMIT ?').all(watch, holder, HISTORY) as unknown as WatchRun[]).reverse();
  const resultOf = (id: string) => {
    const r = db.prepare("SELECT started, result FROM inspections WHERE id = ? AND status = 'done'").get(id) as { started: number; result: string | null } | undefined;
    if (!r?.result) return null;
    try { const x = JSON.parse(r.result) as Inspection; return Array.isArray(x.findings) ? { ...x, passed: x.passed ?? [], metrics: x.metrics ?? [], id, started: r.started } : null; } catch { return null; }
  };

  function fail(w: Row) {
    const failures = w.failures + 1, stopped = failures >= FAILURES;
    db.prepare('UPDATE watches SET pending = NULL, pending_at = NULL, failures = ?, failing = ?, next = ? WHERE id = ?').run(failures, stopped ? STOPPED : ONCE, stopped ? null : now() + DAY, w.id);
  }
  /** Counts a finished reading once, however often it is looked at. */
  function finish(w: Row, inspection: string) {
    const after = resultOf(inspection);
    if (!after) return fail(w);
    const before = db.prepare('SELECT inspection AS id, checks FROM watch_runs WHERE watch = ? ORDER BY at DESC, inspection DESC LIMIT 1').get(w.id) as { id: string; checks: number } | undefined;
    const checks = checksScore(after.findings), old = w.change ? (JSON.parse(w.change) as WatchChange) : null;
    let change: WatchChange | null = old && !old.seen ? old : null; // Something the holder has not seen yet is not wiped by a quiet week.
    if (before && before.id !== inspection) {
      const was = resultOf(before.id), d = was ? compare(was, after) : null;
      const worse = d ? [...d.appeared, ...d.worse.map((x) => x.finding)].map((f) => String(f.title).slice(0, 160)).slice(0, 5) : [], fixed = d ? d.fixed.map((f) => String(f.title).slice(0, 160)).slice(0, 5) : [];
      if (checks !== before.checks || worse.length || fixed.length) change = { at: now(), before: before.checks, after: checks, worse, fixed, seen: false };
    }
    db.exec('BEGIN');
    try {
      db.prepare('INSERT OR IGNORE INTO watch_runs (watch, holder, inspection, at, checks, findings) VALUES (?, ?, ?, ?, ?, ?)').run(w.id, w.holder, inspection, now(), checks, after.findings.length);
      db.prepare('UPDATE watches SET pending = NULL, pending_at = NULL, failures = 0, failing = NULL, next = ?, name = ?, change = ? WHERE id = ?').run(nextWeek(), text(after.profile?.name, 120) || w.name, change ? JSON.stringify(change) : null, w.id);
      db.prepare('DELETE FROM watch_runs WHERE watch = ? AND at < (SELECT MIN(at) FROM (SELECT at FROM watch_runs WHERE watch = ? ORDER BY at DESC LIMIT ?))').run(w.id, w.id, HISTORY * 2);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  let ticking = false;
  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      // What was started earlier, also by a process that has since been restarted.
      for (const w of db.prepare('SELECT * FROM watches WHERE pending IS NOT NULL').all() as unknown as Row[]) {
        const s = access.status(w.pending!);
        if (s === 'done') finish(w, w.pending!);
        else if (s === 'failed' || s === 'gone' || now() - (w.pending_at ?? 0) > STUCK) fail(w);
      }
      if ((db.prepare('SELECT COUNT(*) AS n FROM watches WHERE pending IS NOT NULL').get() as { n: number }).n) return;
      const room = new Map<string, Set<string>>();
      for (const w of db.prepare('SELECT * FROM watches WHERE next IS NOT NULL AND next <= ? ORDER BY next, rowid LIMIT 500').all(now()) as unknown as Row[]) {
        const limit = limitOf(w.holder, w.lim);
        if (limit <= 0) continue; // The right ended. The watch stays, in case it comes back.
        if (!room.has(w.holder)) room.set(w.holder, within(w.holder, limit));
        if (!room.get(w.holder)!.has(w.id) || startsToday(w.holder) >= startsADay(limit)) continue;
        let id: string;
        try {
          id = access.read(new URL(w.url), { id: w.holder, owner: w.holder === 'owner', features: [], watches: limit });
        } catch (e) {
          if (e instanceof GuardError) fail(w); else db.prepare('UPDATE watches SET next = ? WHERE id = ?').run(now() + 3_600_000, w.id); // Busy: later, and the next one may go.
          continue;
        }
        db.prepare('UPDATE watches SET pending = ?, pending_at = ? WHERE id = ?').run(id, now(), w.id);
        db.prepare('INSERT INTO watch_starts (holder, at) VALUES (?, ?)').run(w.holder, now());
        db.prepare('DELETE FROM watch_starts WHERE at < ?').run(now() - 2 * DAY);
        try { access.grant(id, w.holder); } catch { /* the reading still counts */ }
        return;
      }
    } finally { ticking = false; }
  }
  const soon = () => void tick().catch((e) => console.error('[watch]', e));
  const timer = o.timer === false ? null : setInterval(soon, TICK);
  timer?.unref();

  /** Only a holder with room for at least one shop comes past here. */
  const holderOf = (c: Parameters<Access['must']>[0]): Holder => {
    const h = access.must(c);
    need(h.watches > 0, 'Watching a shop every week comes with a paid pack. Yours does not include it, or it has ended.', 403);
    return h;
  };
  const view = (w: Row, inside: Set<string>): WatchView => {
    const history = runsOf(w.id, w.holder);
    return {
      id: w.id, host: w.host, name: w.name, since: w.since, next: w.next, last: history.at(-1) ?? null, history, change: w.change ? (JSON.parse(w.change) as WatchChange) : null, failing: w.failing,
      checking: inside.has(w.id) && (w.pending != null || (w.next != null && w.next <= now())), paused: !inside.has(w.id), runAgain: w.manual != null && w.manual + DAY > now() ? w.manual + DAY : null,
    };
  };
  const one = (h: Holder, id: string) => {
    const w = db.prepare('SELECT * FROM watches WHERE id = ? AND holder = ?').get(id.slice(0, 40), h.id) as unknown as Row | undefined;
    if (!w) throw new HttpError(404, 'That watch does not exist.');
    return w;
  };
  const write = (h: Holder) => need(writeLimit(h.id, now()), 'That is a lot of changes in a short time. Wait a minute and try again.', 429);

  app.get('/api/watches', (c) => {
    const h = holderOf(c), inside = within(h.id, h.watches);
    const rows = db.prepare('SELECT * FROM watches WHERE holder = ? ORDER BY since, rowid LIMIT 200').all(h.id) as unknown as Row[];
    return c.json({ limit: h.watches, watches: rows.map((w) => view(w, inside)) } satisfies WatchesView);
  });

  app.post('/api/watches', async (c) => {
    const h = holderOf(c);
    write(h);
    const raw = text(((await c.req.json()) as Record<string, unknown> | null)?.url, 300);
    need(raw, 'Type the address of a shop first.');
    const url = parsePublicUrl(/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[^/]+:\d+/.test(raw) ? raw : `${/\.test(\/|$)/.test(raw) ? 'http' : 'https'}://${raw}`);
    const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
    if (!isDemoHost(host)) {
      const closed = net.isIP(host) ? isBlockedAddress(host) : !host.includes('.') || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid|onion)$/.test(host);
      if (closed) throw new GuardError('blocked_address', 'Only shops on the public web can be watched.');
    }
    need(!db.prepare('SELECT 1 FROM watches WHERE holder = ? AND host = ?').get(h.id, host), 'You are already watching that shop.', 409);
    const have = (db.prepare('SELECT COUNT(*) AS n FROM watches WHERE holder = ?').get(h.id) as { n: number }).n;
    need(have < h.watches, `You can watch ${h.watches} ${h.watches === 1 ? 'shop' : 'shops'}. Remove one to make room.`, 409);
    // A reading from today is the first point, so adding a shop twice does not read it twice.
    const recent = access.mine(h, host).find((m) => m.host === host && m.started > now() - DAY);
    const id = randomBytes(9).toString('base64url');
    db.prepare('INSERT INTO watches (id, holder, host, url, name, since, next, lim) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, h.id, host, `${url.protocol}//${url.host}/`, text(recent?.name, 120) || host, now(), recent ? nextWeek() : now(), h.watches);
    if (recent) db.prepare('INSERT OR IGNORE INTO watch_runs (watch, holder, inspection, at, checks, findings) VALUES (?, ?, ?, ?, ?, ?)').run(id, h.id, recent.id, recent.started, Math.round(recent.checks), recent.findings);
    else soon();
    return c.json(view(one(h, id), within(h.id, h.watches)));
  });

  app.delete('/api/watches/:id', (c) => {
    const h = holderOf(c);
    write(h);
    const w = one(h, c.req.param('id'));
    db.prepare('DELETE FROM watch_runs WHERE watch = ? AND holder = ?').run(w.id, h.id);
    db.prepare('DELETE FROM watches WHERE id = ? AND holder = ?').run(w.id, h.id);
    return c.json({ ok: true });
  });

  app.post('/api/watches/:id/seen', (c) => {
    const h = holderOf(c), w = one(h, c.req.param('id'));
    if (w.change) db.prepare('UPDATE watches SET change = ? WHERE id = ? AND holder = ?').run(JSON.stringify({ ...(JSON.parse(w.change) as WatchChange), seen: true }), w.id, h.id);
    return c.json(view(one(h, w.id), within(h.id, h.watches)));
  });

  app.post('/api/watches/:id/run', (c) => {
    const h = holderOf(c);
    write(h);
    const w = one(h, c.req.param('id')), inside = within(h.id, h.watches);
    need(inside.has(w.id), `You can watch ${h.watches} ${h.watches === 1 ? 'shop' : 'shops'} now, and this one is over that. Remove another to check it again.`, 409);
    need(w.pending == null && !(w.next != null && w.next <= now()), 'This shop is already being checked.', 409);
    need(w.manual == null || w.manual + DAY <= now(), 'This shop was already checked by hand today. Try again tomorrow.', 429);
    need(startsToday(h.id) < startsADay(h.watches), 'That is all the checks for today. Try again tomorrow.', 429);
    db.prepare('UPDATE watches SET next = ?, manual = ?, failures = 0, failing = NULL WHERE id = ? AND holder = ?').run(now(), now(), w.id, h.id);
    soon();
    return c.json(view(one(h, w.id), inside));
  });

  return { tick, stop: () => { if (timer) clearInterval(timer); } };
}
