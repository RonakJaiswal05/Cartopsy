/** Two simulated tests, clearly marked as made up, so the results page can be explored at once. */
import { simulateDays } from '../stats/index.ts';
import { saveSetting, setting, type Db } from './db.ts';

export function seed(db: Db) {
  if (setting(db, 'seeded', false)) return;
  const add = (e: { key: string; name: string; section: string; host: string; control: string; goal: string; base: number; lift: number }, sim: { rateA: number; rateB: number; perDay: number; days: number; seed: number; lossB?: number }) => {
    db.prepare('INSERT INTO experiments (key, name, section, host, control, share_b, goal, base_rate, lift, simulated, created) VALUES (?, ?, ?, ?, ?, 0.5, ?, ?, ?, 1, ?)').run(e.key, e.name, e.section, e.host, e.control, e.goal, e.base, e.lift, Date.now() - sim.days * 86_400_000);
    const put = db.prepare('INSERT INTO experiment_days VALUES (?, ?, ?, ?, ?, ?)');
    for (const d of simulateDays(sim)) put.run(e.key, d.day, d.a.n, d.a.x, d.b.n, d.b.x);
  };
  add({ key: 'demo-size-help', name: 'Size help against no size help', section: 'sw-size-help', host: 'motleyandstripe.test', control: 'nothing', goal: 'cart', base: 0.06, lift: 0.15 }, { rateA: 0.06, rateB: 0.0735, perDay: 1100, days: 18, seed: 5 });
  add({ key: 'demo-delivery-dates', name: 'Delivery dates against a plain range', section: 'sw-delivery-estimate', host: 'saltandflax.test', control: 'variant', goal: 'order', base: 0.024, lift: 0.1 }, { rateA: 0.024, rateB: 0.025, perDay: 900, days: 9, seed: 12 });
  saveSetting(db, 'seeded', true);
}
