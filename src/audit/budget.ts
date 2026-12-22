/** A limit on what Claude may cost in a day. The most a call can cost is set aside first and corrected afterwards, so the limit cannot be overrun. */
import type { Db } from '../server/db.ts';

export function budget(db: Db, limit: number, today = () => new Date().toISOString().slice(0, 10)) {
  let held = 0;
  const spent = () => (db.prepare('SELECT usd FROM spending WHERE day = ?').get(today()) as { usd: number } | undefined)?.usd ?? 0;
  const add = (usd: number) => { if (usd > 0) db.prepare('INSERT INTO spending (day, usd) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET usd = usd + excluded.usd').run(today(), usd); };
  return {
    limit, get spent() { return spent(); },
    /** Runs a call if there is room for it, or answers null. */
    async pay<T extends { cost: number }>(most: number, call: () => Promise<T>): Promise<T | null> {
      if (spent() + held + most > limit) return null;
      held += most;
      try {
        const r = await call();
        add(r.cost);
        return r;
      } catch (e) {
        // A call that broke off may have cost something nobody told us about. Counting it in full is the safe side.
        const cost = e && typeof e === 'object' && 'cost' in e ? e.cost : null;
        add(typeof cost === 'number' ? cost : most);
        throw e;
      } finally { held -= most; }
    },
  };
}
export type Budget = ReturnType<typeof budget>;
