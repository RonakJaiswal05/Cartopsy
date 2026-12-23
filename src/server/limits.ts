/** Token buckets, in memory. One process owns them; several would need a shared store. */
export function bucket(capacity: number, perMinute: number) {
  const state = new Map<string, { tokens: number; at: number }>();
  return (key: string, now = Date.now()): boolean => {
    if (state.size > 10_000) for (const [k, v] of state) if (v.tokens + ((now - v.at) / 60_000) * perMinute >= capacity) state.delete(k); // only what would be full again anyway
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

/** Who a visitor is, as far as limits go. A home connection owns a whole block of IPv6 addresses, so those count as one. */
export function network(ip: string): string {
  ip = ip.trim().replace(/^\[(.*)\](:\d+)?$/, '$1').replace(/^((?:\d+\.){3}\d+):\d+$/, '$1'); // some proxies add a port
  const v4 = ip.match(/(\d+\.){3}\d+$/);
  if (v4 || !ip.includes(':')) return v4 ? v4[0] : ip;
  const [head, tail] = ip.toLowerCase().split('%')[0].split('::'), a = head ? head.split(':') : [], b = tail ? tail.split(':') : [];
  const all = tail === undefined ? a : [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return `${all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}
