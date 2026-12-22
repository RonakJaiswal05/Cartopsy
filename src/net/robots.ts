/** robots.txt, following RFC 9309: longest match wins, allow beats disallow on a tie. */
export interface RobotsRules {
  allows(path: string): boolean;
  sitemaps: string[];
  crawlDelayMs: number;
}

/** A real robots.txt is far below these. They bound the work a hostile one can cause. */
const MAX_RULES = 1000, MAX_PATTERN = 500, MAX_PATH = 2000;

/**
 * Wildcard match in one pass: each piece between stars is searched for after the
 * previous one. A regular expression would backtrack, and a pattern with a few
 * stars could then hold the whole server for minutes.
 */
export function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$');
  const [first, ...rest] = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(first)) return false;
  if (!rest.length) return !anchored || path.length === first.length;
  const last = anchored ? rest.pop()! : '';
  let at = first.length;
  for (const piece of rest) {
    const found = path.indexOf(piece, at);
    if (found < 0) return false;
    at = found + piece.length;
  }
  return !anchored || (path.length - last.length >= at && path.endsWith(last));
}

export function parseRobots(text: string, agent = 'storewrightinspector'): RobotsRules {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[]; delay: number }[] = [];
  const sitemaps: string[] = [];
  let open = false;
  for (const line of text.slice(0, 500_000).split(/\r?\n/)) {
    const plain = line.split('#', 1)[0], colon = plain.indexOf(':');
    if (colon < 1) continue;
    const key = plain.slice(0, colon).trim().toLowerCase(), value = plain.slice(colon + 1).trim();
    if (key === 'sitemap') sitemaps.push(value);
    else if (key === 'user-agent') {
      if (!open) groups.push({ agents: [], rules: [], delay: 0 });
      groups.at(-1)!.agents.push(value.toLowerCase());
      open = true;
    } else if (groups.length) {
      open = false;
      if (key === 'allow' || key === 'disallow') {
        // Too long to keep: a cut-off Disallow forbids more than asked, a cut-off Allow would permit more, so that one is dropped.
        if (value && (key === 'disallow' || value.length <= MAX_PATTERN)) groups.at(-1)!.rules.push({ allow: key === 'allow', path: value.slice(0, MAX_PATTERN) });
      } else if (key === 'crawl-delay') groups.at(-1)!.delay = Number(value) || 0;
    }
  }
  const named = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.includes(a)));
  const chosen = named.length ? named : groups.filter((g) => g.agents.includes('*'));
  const rules = chosen.flatMap((g) => g.rules).slice(0, MAX_RULES);
  return {
    sitemaps,
    crawlDelayMs: Math.min(5000, chosen.reduce((n, g) => Math.max(n, g.delay), 0) * 1000),
    allows(path) {
      if (path === '/robots.txt') return true;
      if (path.length > MAX_PATH) return false; // no shop page is that long
      let best: { allow: boolean; length: number } | null = null;
      for (const r of rules) {
        if (!matches(r.path, path)) continue;
        const length = r.path.length;
        if (!best || length > best.length || (length === best.length && r.allow)) best = { allow: r.allow, length };
      }
      return best?.allow ?? true;
    },
  };
}
