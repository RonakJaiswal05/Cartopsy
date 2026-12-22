/** robots.txt, following RFC 9309: longest match wins, allow beats disallow on a tie. */
export interface RobotsRules {
  allows(path: string): boolean;
  sitemaps: string[];
  crawlDelayMs: number;
}

const toRegex = (pattern: string) =>
  new RegExp('^' + pattern.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\\?\$$/, '$').replace(/\$(?!$)/g, '\\$'));

export function parseRobots(text: string, agent = 'storewrightinspector'): RobotsRules {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[]; delay: number }[] = [];
  const sitemaps: string[] = [];
  let open = false;
  for (const line of text.slice(0, 500_000).split(/\r?\n/)) {
    const m = line.replace(/#.*/, '').match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (key === 'sitemap') sitemaps.push(m[2]);
    else if (key === 'user-agent') {
      if (!open) groups.push({ agents: [], rules: [], delay: 0 });
      groups.at(-1)!.agents.push(m[2].toLowerCase());
      open = true;
    } else if (groups.length) {
      open = false;
      if (key === 'allow' || key === 'disallow') {
        if (m[2]) groups.at(-1)!.rules.push({ allow: key === 'allow', path: m[2] });
      } else if (key === 'crawl-delay') groups.at(-1)!.delay = Number(m[2]) || 0;
    }
  }
  const named = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.includes(a)));
  const chosen = named.length ? named : groups.filter((g) => g.agents.includes('*'));
  const rules = chosen.flatMap((g) => g.rules).map((r) => ({ ...r, re: toRegex(r.path) }));
  return {
    sitemaps,
    crawlDelayMs: Math.min(5000, Math.max(0, ...chosen.map((g) => g.delay)) * 1000),
    allows(path) {
      if (path === '/robots.txt') return true;
      let best: { allow: boolean; length: number } | null = null;
      for (const r of rules) {
        if (!r.re.test(path)) continue;
        const length = r.path.length;
        if (!best || length > best.length || (length === best.length && r.allow)) best = { allow: r.allow, length };
      }
      return best?.allow ?? true;
    },
  };
}
