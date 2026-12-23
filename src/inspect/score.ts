/** One number for the built-in checks, without Claude. Every finding takes a bite in proportion to its own score, and later bites are smaller, so it never reaches zero. */
export const checksScore = (findings: { score: number }[]) => Math.round(100 * findings.reduce((left, f) => left * (1 - 0.12 * (f.score / 100)), 1));
