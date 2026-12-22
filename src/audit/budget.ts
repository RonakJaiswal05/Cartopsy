/**
 * A limit on what Claude may cost in a day. The most a call can cost is written
 * down before it starts and corrected when it ends. So calls at the same time
 * cannot pass the limit together, and a server that stops halfway has already
 * counted what was running.
 *
 * Strangers get a part of the day, and each of them a part of that, so nobody
 * can use up everything for the owner or for everybody else. A stranger may start
 * as long as what they really spent is below their part: the most a call can cost is
 * about twice what it does cost, and comparing two shops should not fail on that.
 */
import type { Db } from '../server/db.ts';

const VISITORS = 0.8, EACH = 0.5;
/** The part of the day that strangers share. */
export const forStrangers = (limit: number) => limit * VISITORS;
export type NoRoom = 'busy' | 'spent';

export function budget(db: Db, limit: number, today = () => new Date().toISOString().slice(0, 10)) {
  const held = new Map<string, number>();
  const spent = (key: string) => (db.prepare('SELECT usd FROM spending WHERE day = ?').get(key) as { usd: number } | undefined)?.usd ?? 0;
  const add = (key: string, usd: number) => db.prepare('INSERT INTO spending (day, usd) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET usd = MAX(0, usd + excluded.usd)').run(key, usd);
  const hold = (key: string, usd: number) => { held.set(key, (held.get(key) ?? 0) + usd); if (held.get(key)! < 1e-9) held.delete(key); };
  return {
    limit, get spent() { return spent(today()); },
    /** Runs a call if there is room for it, or says why not. `who` is a visitor; the owner has none. */
    async pay<T extends { cost: number }>(most: number, call: () => Promise<T>, who?: string): Promise<T | NoRoom> {
      const day = today(), one = `${day} ${who}`, limits: [string, number][] = [[day, limit], ...(who ? [[`${day} visitors`, limit * VISITORS]] as [string, number][] : [])], keys = [...limits.map(([key]) => key), ...(who ? [one] : [])];
      if (who && spent(one) - (held.get(one) ?? 0) >= limit * EACH) return 'spent';
      // What only a running call holds comes back when it ends. What is spent does not.
      if (limits.some(([key, max]) => spent(key) - (held.get(key) ?? 0) + most > max)) return 'spent';
      if (limits.some(([key, max]) => spent(key) + most > max)) return 'busy';
      db.prepare("DELETE FROM spending WHERE day < ? AND instr(day, ' ') > 0").run(day);
      for (const key of keys) { add(key, most); hold(key, most); }
      let cost = most;
      try {
        const r = await call();
        cost = r.cost;
        return r;
      } catch (e) {
        // A call that broke off may have cost something nobody told us about. Counting it in full is the safe side.
        if (e && typeof e === 'object' && 'cost' in e && typeof e.cost === 'number') cost = e.cost;
        throw e;
      } finally { for (const key of keys) { add(key, cost - most); hold(key, -most); } }
    },
  };
}
