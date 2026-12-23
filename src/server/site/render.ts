/** The same blocks three ways: as HTML for the page, as Markdown for llms-full.txt, and as schema.org data. No Node imports, so the tests can run it anywhere. */
import { contents, pieces, plain, type Block, type Facts, type Page, type Piece } from './content.ts';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** Only our own pages, places on this page, and letters. Anything else is shown as words. */
export const safeHref = (href: string) => /^(\/(?!\/)|#|mailto:)[^\s"'<>\\]*$/.test(href);

const piece = (p: Piece): string => {
  if (typeof p === 'string') return esc(p);
  if ('a' in p) return safeHref(p.a) ? `<a href="${esc(p.a)}">${esc(p.text)}</a>` : esc(p.text);
  if ('b' in p) return `<strong>${esc(p.b)}</strong>`;
  if ('code' in p) return `<code>${esc(p.code)}</code>`;
  return `<mark class="gap">[${esc(p.gap)}]</mark>`;
};
export const inline = (text: string) => pieces(text).map(piece).join('');

export function blockHtml(b: Block): string {
  switch (b.t) {
    case 'h2': case 'h3': return `<${b.t}${b.id ? ` id="${esc(b.id)}"` : ''}>${inline(b.text)}</${b.t}>`;
    case 'p': return `<p>${inline(b.text)}</p>`;
    case 'note': return `<p class="note callout callout--sun" role="note">${inline(b.text)}</p>`;
    case 'ul': case 'ol': return `<${b.t}>${b.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${b.t}>`;
    case 'dl': return `<dl>${b.items.map(([term, meaning]) => `<div><dt>${inline(term)}</dt><dd>${inline(meaning)}</dd></div>`).join('')}</dl>`;
    case 'steps': return `<ol class="steps">${b.items.map((s) => `<li><div><h3>${inline(s.name)}</h3><p>${inline(s.text)}</p></div></li>`).join('')}</ol>`;
    case 'qa': return `<div class="qa faq">${b.items.map((x) => `<details id="${esc(x.id)}"><summary><h3>${inline(x.q)}</h3></summary><p>${inline(x.a)}</p></details>`).join('')}</div>`;
    case 'table': return `<div class="scroll"><table class="table table--stack"><caption>${inline(b.caption)}</caption><thead><tr>${b.head.map((h) => (h ? `<th scope="col">${inline(h)}</th>` : '<td></td>')).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td data-label="${esc(plain(b.head[i] ?? ''))}">${inline(c)}</td>` : `<th scope="row">${inline(c)}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
}
/** A text page as the article both the server and the React page show (Article in src/web/Text.tsx draws exactly this). The classes are the design system's. */
export function articleHtml(p: Pick<Page, 'h1' | 'lead' | 'blocks'>): string {
  const parts = contents(p.blocks), text = p.blocks.map(blockHtml).join('');
  const body = parts.length > 1
    ? `<div class="grid text__body"><aside class="span-4"><nav class="toc receipt" aria-label="On this page"><p class="receipt__title">Contents</p><hr><ol>${parts.map((x) => `<li><a href="#${esc(x.id)}">${esc(x.text)}</a></li>`).join('')}</ol></nav></aside><div class="prose span-8">${text}</div></div>`
    : `<div class="prose text__body">${text}</div>`;
  return `<article class="text"><header class="opener"><h1>${inline(p.h1)}</h1>${p.lead ? `<p class="lead">${inline(p.lead)}</p>` : ''}</header>${body}</article>`;
}

/* ---------- Markdown, for llms.txt ---------- */
const mdPiece = (origin: string) => (p: Piece): string => (typeof p === 'string' ? p : 'a' in p ? `[${p.text}](${p.a.startsWith('/') ? origin + p.a : p.a})` : 'b' in p ? `**${p.b}**` : 'code' in p ? `\`${p.code}\`` : `[${p.gap}]`);
export function markdown(p: Pick<Page, 'h1' | 'lead' | 'blocks'>, origin: string, level = 2): string {
  const md = (text: string) => pieces(text).map(mdPiece(origin)).join(''), h = (n: number) => '#'.repeat(Math.min(6, level + n));
  const block = (b: Block): string => {
    switch (b.t) {
      case 'h2': return `${h(1)} ${plain(b.text)}`;
      case 'h3': return `${h(2)} ${plain(b.text)}`;
      case 'p': case 'note': return md(b.text);
      case 'ul': return b.items.map((i) => `- ${md(i)}`).join('\n');
      case 'ol': return b.items.map((i, n) => `${n + 1}. ${md(i)}`).join('\n');
      case 'dl': return b.items.map(([term, meaning]) => `- **${plain(term)}**: ${md(meaning)}`).join('\n');
      case 'steps': return b.items.map((s, n) => `${n + 1}. **${plain(s.name)}.** ${md(s.text)}`).join('\n');
      case 'qa': return b.items.map((x) => `${h(2)} ${plain(x.q)}\n\n${md(x.a)}`).join('\n\n');
      case 'table': return [`${plain(b.caption)}:`, '', `| ${b.head.map((c) => plain(c) || ' ').join(' | ')} |`, `| ${b.head.map(() => '---').join(' | ')} |`, ...b.rows.map((r) => `| ${r.map((c) => md(c).replace(/\|/g, '\\|')).join(' | ')} |`)].join('\n');
    }
  };
  return [`${h(0)} ${plain(p.h1)}`, ...(p.lead ? [md(p.lead)] : []), ...p.blocks.map(block)].join('\n\n');
}

/* ---------- schema.org ---------- */
/** JSON that is safe inside a script element: nothing in it can end the element or start a comment. */
export const scriptJson = (value: unknown) => JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
export const ldScript = (value: unknown) => `<script type="application/ld+json">${scriptJson(value)}</script>`;

type Thing = Record<string, unknown>;
const ORG = '#organization', SITE = '#website', APP = '#app';
export function organization(f: Facts, logo: string | null): Thing {
  return { '@type': 'Organization', '@id': f.origin + '/' + ORG, name: f.brand, url: f.origin + '/', ...(f.legal.name ? { legalName: f.legal.name } : {}), ...(f.legal.email ? { email: f.legal.email } : {}), ...(logo ? { logo: f.origin + logo } : {}) };
}
export const website = (f: Facts, description: string): Thing => ({ '@type': 'WebSite', '@id': f.origin + '/' + SITE, name: f.brand, url: f.origin + '/', description, inLanguage: 'en', publisher: { '@id': f.origin + '/' + ORG } });
/** The product and what it costs. Prices are the configured ones, and paid offers are only listed while somebody can really buy. */
export function software(f: Facts, description: string, image: string | null): Thing {
  const offer = (name: string, price: string, currency: string, text: string): Thing => ({ '@type': 'Offer', name, price, priceCurrency: currency, description: text, url: f.origin + '/plans', availability: 'https://schema.org/InStock', category: price === '0' ? 'free' : 'one-time purchase' });
  const paid = f.provider && f.packs && f.currency ? f.packs.map((p) => offer(p.name, p.amount, f.currency!, `${p.credits} ${p.credits === 1 ? 'credit' : 'credits'}, paid once. One credit opens one shop: every fix, an audit by Claude and ${f.questions} questions.`)) : [];
  return {
    '@type': 'SoftwareApplication', '@id': f.origin + '/' + APP, name: f.brand, url: f.origin + '/', description, applicationCategory: 'BusinessApplication', operatingSystem: 'Web', inLanguage: 'en', ...(image ? { image: f.origin + image } : {}),
    publisher: { '@id': f.origin + '/' + ORG },
    featureList: [`Score out of 100 from ${f.checks} built-in checks`, 'Problems marked on screenshots of the shop', 'Fixes in order of weight', 'Audit by Claude with rewritten copy and buyer doubts', 'Sections for Shopify themes', 'A/B tests', 'Weekly re-checks', 'Client reports'],
    offers: [offer('Free', '0', f.currency ?? 'USD', `The score, the first ${f.freeFixes} fixes in full, ${f.freeADay} shops a day.`), ...paid],
  };
}
export function breadcrumbs(f: Facts, trail: { name: string; path: string }[]): Thing {
  return { '@type': 'BreadcrumbList', itemListElement: trail.map((t, i) => ({ '@type': 'ListItem', position: i + 1, name: t.name, item: f.origin + t.path })) };
}
const webPage = (f: Facts, p: Page, type = 'WebPage'): Thing => ({ '@type': type, '@id': `${f.origin}${p.path}#page`, url: f.origin + p.path, name: plain(p.h1), description: p.description, inLanguage: 'en', dateModified: p.updated, isPartOf: { '@id': f.origin + '/' + SITE } });
export function faqPage(f: Facts, p: Page): Thing {
  const all = p.blocks.flatMap((b) => (b.t === 'qa' ? b.items : []));
  return { ...webPage(f, p, 'FAQPage'), mainEntity: all.map((x) => ({ '@type': 'Question', name: plain(x.q), url: `${f.origin}${p.path}#${x.id}`, acceptedAnswer: { '@type': 'Answer', text: plain(x.a) } })) };
}
export function howTo(f: Facts, p: Page): Thing {
  const steps = p.blocks.flatMap((b) => (b.t === 'steps' ? b.items : []));
  return { '@type': 'HowTo', '@id': `${f.origin}${p.path}#howto`, name: `How to check an online shop with ${f.brand}`, description: p.description, inLanguage: 'en', mainEntityOfPage: { '@id': `${f.origin}${p.path}#page` }, step: steps.map((s, i) => ({ '@type': 'HowToStep', position: i + 1, name: plain(s.name), text: plain(s.text), url: `${f.origin}${p.path}#steps` })) };
}
/** Everything one page says about itself, as one graph. */
export function graph(f: Facts, o: { page?: Page; path: string; name: string; description: string; logo: string | null; image: string | null }): Thing {
  const home = o.path === '/', things: Thing[] = [];
  if (home) things.push(organization(f, o.logo), website(f, o.description));
  if (home || o.path === '/plans') things.push(software(f, o.description, o.image));
  if (o.page?.slug === 'faq') things.push(faqPage(f, o.page));
  else if (o.page) things.push(webPage(f, o.page, o.page.slug === 'contact' ? 'ContactPage' : 'WebPage'));
  if (o.page?.slug === 'how-it-works') things.push(howTo(f, o.page));
  if (!home) things.push(breadcrumbs(f, [{ name: f.brand, path: '/' }, { name: o.name, path: o.path }]));
  return { '@context': 'https://schema.org', '@graph': things };
}
