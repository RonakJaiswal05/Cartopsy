/**
 * Statistics for two-variant tests on yes/no outcomes. Pure functions.
 *
 * Three questions, three tools:
 *   Is the experiment itself healthy?      sample ratio check
 *   Is there a difference, may I stop now? always-valid confidence sequence
 *   How big is it likely to be?            Bayesian posterior
 */
export interface Arm { n: number; x: number }

/** Inverse of the standard normal CDF (Acklam's approximation, error below 1.2e-9). */
export function probit(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  if (p < 0.02425 || p > 0.97575) {
    const q = Math.sqrt(-2 * Math.log(p < 0.5 ? p : 1 - p));
    const x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
    return p < 0.5 ? x : -x;
  }
  const q = p - 0.5, r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
export function normalCdf(z: number): number {
  // Abramowitz and Stegun 7.1.26 on erf, error below 1.5e-7.
  const t = 1 / (1 + (0.3275911 * Math.abs(z)) / Math.SQRT2);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp((-z * z) / 2);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/** Visitors needed per variant to detect a relative lift, two-sided. */
export function sampleSize(baseRate: number, relativeLift: number, alpha = 0.05, power = 0.8): number {
  const p1 = baseRate, p2 = baseRate * (1 + relativeLift);
  if (!(p1 > 0 && p1 < 1 && p2 > 0 && p2 < 1) || p1 === p2) return Infinity;
  const mean = (p1 + p2) / 2;
  const n = (probit(1 - alpha / 2) * Math.sqrt(2 * mean * (1 - mean)) + probit(power) * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) ** 2 / (p1 - p2) ** 2;
  return Math.ceil(n);
}

/** Did the split come out as planned? A tiny p-value means visitors were lost or miscounted, so no result can be trusted. */
export function sampleRatio(a: number, b: number, shareB = 0.5): { p: number; ok: boolean } {
  const total = a + b;
  if (!total) return { p: 1, ok: true };
  const eA = total * (1 - shareB), eB = total * shareB;
  const chi2 = (a - eA) ** 2 / eA + (b - eB) ** 2 / eB;
  const p = 2 * (1 - normalCdf(Math.sqrt(chi2)));
  return { p, ok: p >= 0.001 };
}

/** The ordinary fixed-sample test. Only valid if you look once, at a sample size chosen in advance. */
export function fixedTest(a: Arm, b: Arm): { diff: number; p: number } {
  if (!a.n || !b.n) return { diff: 0, p: 1 };
  const pa = a.x / a.n, pb = b.x / b.n, pool = (a.x + b.x) / (a.n + b.n);
  const se = Math.sqrt(pool * (1 - pool) * (1 / a.n + 1 / b.n));
  return { diff: pb - pa, p: se ? 2 * (1 - normalCdf(Math.abs(pb - pa) / se)) : 1 };
}

/**
 * A confidence interval for (rate B - rate A) that stays valid however often
 * you look at it: an asymptotic confidence sequence built from a normal
 * mixture (Waudby-Smith, Arbour, Sinha, Kennedy, Ramdas). It is wider than a
 * textbook interval; that is the price of being allowed to peek.
 * `planned` tunes where it is tightest and never affects validity.
 */
export function sequential(a: Arm, b: Arm, opts: { alpha?: number; shareB?: number; planned?: number } = {}) {
  const { alpha = 0.05, shareB = 0.5, planned = 10_000 } = opts;
  const n = a.n + b.n;
  if (a.n < 2 || b.n < 2) return { diff: 0, low: -1, high: 1, decided: false };
  // Smoothed rates keep the variance above zero while there are no conversions.
  const pa = (a.x + 0.5) / (a.n + 1), pb = (b.x + 0.5) / (b.n + 1);
  const diff = b.x / b.n - a.x / a.n;
  const variance = (pa * (1 - pa)) / (1 - shareB) + (pb * (1 - pb)) / shareB;
  const l = -2 * Math.log(alpha);
  const rho2 = (l + Math.log(l + 1)) / Math.max(200, planned);
  const radius = Math.sqrt(variance * ((2 * (n * rho2 + 1)) / (n * n * rho2)) * Math.log(Math.sqrt(n * rho2 + 1) / alpha));
  return { diff, low: diff - radius, high: diff + radius, decided: n >= 200 && (diff - radius > 0 || diff + radius < 0) };
}

/** Small seeded generator, so the same numbers always give the same read-out. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const normal = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
/** Marsaglia and Tsang. Shape is always at least 1 here. */
function gamma(shape: number, r: () => number): number {
  const d = shape - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const x = normal(r), v = (1 + c * x) ** 3;
    if (v > 0 && Math.log(1 - r()) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
  }
}
/** Posterior for both rates under a flat Beta(1, 1) prior, by simulation. */
export function bayes(a: Arm, b: Arm, draws = 20_000) {
  const r = rng(a.n * 31 + a.x * 17 + b.n * 13 + b.x * 7 + 1);
  const beta = (arm: Arm) => { const g = gamma(1 + arm.x, r); return g / (g + gamma(1 + arm.n - arm.x, r)); };
  const lifts = new Float64Array(draws);
  let wins = 0, loss = 0;
  for (let i = 0; i < draws; i++) {
    const pa = beta(a), pb = beta(b);
    if (pb > pa) wins++;
    loss += Math.max(0, pa - pb);
    lifts[i] = pb / pa - 1;
  }
  lifts.sort();
  const at = (q: number) => lifts[Math.min(draws - 1, Math.floor(q * draws))];
  return { chanceB: wins / draws, low: at(0.025), median: at(0.5), high: at(0.975), expectedLoss: loss / draws, lifts };
}

export type Verdict = 'broken' | 'too-early' | 'b-better' | 'a-better' | 'no-difference';
export function readOut(a: Arm, b: Arm, opts: { shareB?: number; plannedPerArm: number; days: number }) {
  const ratio = sampleRatio(a.n, b.n, opts.shareB);
  const seq = sequential(a, b, { shareB: opts.shareB, planned: opts.plannedPerArm * 2 });
  const posterior = bayes(a, b);
  const progress = Math.min(1, Math.min(a.n, b.n) / opts.plannedPerArm);
  // Weekdays and weekends shop differently, so nothing is called before a full week.
  const fullWeek = opts.days >= 7;
  const verdict: Verdict = !ratio.ok ? 'broken' : seq.decided && fullWeek ? (seq.diff > 0 ? 'b-better' : 'a-better') : progress >= 1 && fullWeek ? 'no-difference' : 'too-early';
  return { ratio, seq, posterior, progress, fullWeek, verdict };
}

/** Binomial draw, exact for small n and normal for large. */
export function binomial(n: number, p: number, r: () => number): number {
  if (n < 200) { let x = 0; for (let i = 0; i < n; i++) if (r() < p) x++; return x; }
  return Math.max(0, Math.min(n, Math.round(n * p + Math.sqrt(n * p * (1 - p)) * normal(r))));
}
/** Made-up traffic for the simulator: one row per day. */
export function simulateDays(opts: { rateA: number; rateB: number; perDay: number; days: number; shareB?: number; seed?: number; lossB?: number }) {
  const r = rng(opts.seed ?? 1);
  return Array.from({ length: opts.days }, (_, day) => {
    const visitors = Math.round(opts.perDay * (0.85 + 0.3 * r()) * (day % 7 >= 5 ? 1.25 : 1));
    let nB = binomial(visitors, opts.shareB ?? 0.5, r);
    const nA = visitors - nB;
    nB = Math.round(nB * (1 - (opts.lossB ?? 0)));
    return { day: day + 1, a: { n: nA, x: binomial(nA, opts.rateA, r) }, b: { n: nB, x: binomial(nB, opts.rateB, r) } };
  });
}
/** How often two identical variants would be declared different by someone who checks every day. */
export function peekingRisk(opts: { rate: number; perDay: number; days: number; runs?: number; seed?: number }) {
  const { runs = 600 } = opts;
  let naive = 0, safe = 0;
  for (let i = 0; i < runs; i++) {
    const a = { n: 0, x: 0 }, b = { n: 0, x: 0 };
    let hitNaive = false, hitSafe = false;
    for (const d of simulateDays({ rateA: opts.rate, rateB: opts.rate, perDay: opts.perDay, days: opts.days, seed: (opts.seed ?? 7) + i * 101 })) {
      a.n += d.a.n; a.x += d.a.x; b.n += d.b.n; b.x += d.b.x;
      hitNaive ||= fixedTest(a, b).p < 0.05;
      hitSafe ||= sequential(a, b, { planned: opts.perDay * opts.days }).decided;
    }
    naive += +hitNaive; safe += +hitSafe;
  }
  return { naive: naive / runs, safe: safe / runs };
}
