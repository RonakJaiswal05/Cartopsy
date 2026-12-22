import { describe, expect, it } from 'vitest';
import { bayes, fixedTest, normalCdf, peekingRisk, probit, readOut, sampleRatio, sampleSize, sequential, simulateDays } from '../src/stats/index.ts';

describe('statistics', () => {
  it('inverts the normal curve', () => { for (const p of [0.001, 0.025, 0.2, 0.5, 0.8, 0.975, 0.999]) expect(normalCdf(probit(p))).toBeCloseTo(p, 5); expect(probit(0.975)).toBeCloseTo(1.95996, 4); });
  it('plans the sample size of the textbook example', () => {
    // 10% against 12%, 5% two-sided, 80% power: 3,841 per group (Fleiss, without continuity correction).
    expect(sampleSize(0.1, 0.2)).toBeGreaterThan(3800);
    expect(sampleSize(0.1, 0.2)).toBeLessThan(3880);
    expect(sampleSize(0.03, 0.05)).toBeGreaterThan(sampleSize(0.03, 0.1) * 3.5);
  });
  it('spots a broken split and accepts a fair one', () => {
    expect(sampleRatio(5000, 5080).ok).toBe(true);
    expect(sampleRatio(5000, 5600).ok).toBe(false);
    expect(sampleRatio(9000, 1010, 0.1).ok).toBe(true);
  });
  it('matches a two-proportion z test worked by hand', () => expect(fixedTest({ n: 1000, x: 100 }, { n: 1000, x: 130 }).p).toBeCloseTo(0.0355, 3));
  it('keeps false winners under 5% with a look every day, where the ordinary test does not', () => {
    const r = peekingRisk({ rate: 0.05, perDay: 1500, days: 28, runs: 600, seed: 3 });
    expect(r.safe).toBeLessThan(0.05);
    expect(r.naive).toBeGreaterThan(0.15);
  });
  it('finds a real effect', () => {
    let found = 0;
    for (let i = 0; i < 100; i++) {
      const t = simulateDays({ rateA: 0.05, rateB: 0.0625, perDay: 2000, days: 28, seed: 900 + i }).reduce((s, d) => ({ a: { n: s.a.n + d.a.n, x: s.a.x + d.a.x }, b: { n: s.b.n + d.b.n, x: s.b.x + d.b.x } }), { a: { n: 0, x: 0 }, b: { n: 0, x: 0 } });
      if (sequential(t.a, t.b, { planned: 40_000 }).low > 0) found++;
    }
    expect(found).toBeGreaterThan(90);
  });
  it('gives a sensible, repeatable posterior', () => {
    const p = bayes({ n: 1000, x: 50 }, { n: 1000, x: 80 });
    expect(p.chanceB).toBeGreaterThan(0.99);
    expect(p.low).toBeLessThan(0.6); expect(p.high).toBeGreaterThan(0.6);
    expect(bayes({ n: 1000, x: 50 }, { n: 1000, x: 80 }).chanceB).toBe(p.chanceB);
    expect(bayes({ n: 10, x: 0 }, { n: 10, x: 0 }).chanceB).toBeCloseTo(0.5, 1);
  });
  it('calls nothing before a full week, and nothing at all on a broken split', () => {
    const a = { n: 20_000, x: 1000 }, b = { n: 20_000, x: 1400 };
    expect(readOut(a, b, { plannedPerArm: 10_000, days: 5 }).verdict).toBe('too-early');
    expect(readOut(a, b, { plannedPerArm: 10_000, days: 8 }).verdict).toBe('b-better');
    expect(readOut(b, a, { plannedPerArm: 10_000, days: 8 }).verdict).toBe('a-better');
    expect(readOut(a, { n: 23_000, x: 1600 }, { plannedPerArm: 10_000, days: 8 }).verdict).toBe('broken');
    expect(readOut(a, { n: 20_000, x: 1005 }, { plannedPerArm: 10_000, days: 8 }).verdict).toBe('no-difference');
    expect(readOut({ n: 0, x: 0 }, { n: 0, x: 0 }, { plannedPerArm: 10, days: 0 }).verdict).toBe('too-early');
  });
});
