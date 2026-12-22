/** Token buckets, in memory. One process owns them; several would need a shared store. */
export function bucket(capacity: number, perMinute: number) {
  const state = new Map<string, { tokens: number; at: number }>();
  return (key: string, now = Date.now()): boolean => {
    if (state.size > 10_000) for (const [k, v] of state) if (now - v.at > 600_000) state.delete(k);
    const s = state.get(key) ?? { tokens: capacity, at: now };
    s.tokens = Math.min(capacity, s.tokens + ((now - s.at) / 60_000) * perMinute);
    s.at = now;
    const ok = s.tokens >= 1;
    if (ok) s.tokens--;
    state.set(key, s);
    return ok;
  };
}
/** Runs jobs a few at a time, in order. */
export function queue(width: number, maxWaiting: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return {
    get full() { return waiting.length >= maxWaiting; },
    async run<T>(job: () => Promise<T>): Promise<T> {
      if (running >= width) await new Promise<void>((r) => waiting.push(r));
      running++;
      try {
        return await job();
      } finally {
        running--;
        waiting.shift()?.();
      }
    },
  };
}
