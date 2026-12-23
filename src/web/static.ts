/**
 * The read-only demo: the same app built with VITE_STATIC=1 (vite.pages.config.ts) for a host that only serves files, such as GitHub Pages.
 * There is no server behind it. What a visitor can read was saved while building (scripts/build-pages.ts), and everything else is answered
 * here with an error the pages already know how to show. In the normal build STATIC is false and none of this is used.
 */
export const STATIC = import.meta.env.VITE_STATIC === '1';
/** Where the app lives, with a slash at the end. '/' in the normal build. */
const BASE = import.meta.env.BASE_URL ?? '/';
/** The same for the router, which wants no slash at the end and nothing at all for the root. */
export const ROUTER_BASE = BASE.replace(/\/$/, '');
/** The full address of a page. A file host keeps each page in a folder, so there it ends in a slash. */
export const pageUrl = (path: string) => (STATIC ? `${location.origin}${BASE}${path === '/' ? '' : `${path.slice(1)}/`}` : location.origin + path);

const DEMO = 'This is the read-only demo on GitHub.';
export const DEMO_PAGE = `${DEMO} This page needs the full version.`;
/** What was saved for visitors. The build writes exactly these. */
const SAVED = /^\/(api\/(session|plans|rules|stores|demo|wallet|inspections\/[\w-]+|compare\/[\w-]+\/[\w-]+)|site\/[a-z-]+\.json)$/;
const refuse = (status: number, error: string) => new Response(JSON.stringify({ error }), { status, headers: { 'Content-Type': 'application/json' } });
const why = (path: string) =>
  path === '/api/inspections' ? `${DEMO} Checking your own shop needs the full version.`
  : /\/ask$/.test(path) ? `${DEMO} Asking Claude a question needs the full version.`
  : /^\/api\/(wallet|orders)/.test(path) ? `${DEMO} Codes and buying need the full version.`
  : `${DEMO} Changing anything needs the full version.`;

/** Puts the saved files in the server's place. Some pages call fetch themselves, so it is done once, here, for all of them. */
export function answerFromFiles() {
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.origin), path = url.pathname;
    if (url.origin !== location.origin || !/^\/(api|site)\//.test(path)) return real(input, init);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (method !== 'GET') return refuse(403, why(path));
    if (!SAVED.test(path)) return refuse(403, DEMO_PAGE);
    const r = await real(`${BASE}${path.slice(1)}${path.startsWith('/api/') ? '.json' : ''}`, { signal: init?.signal });
    return r.ok ? r : refuse(404, `That is not in the demo. ${DEMO} It holds three practice shops.`);
  };
}
