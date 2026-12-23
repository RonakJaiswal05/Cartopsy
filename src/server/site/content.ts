/**
 * The words of the public text pages: how it works, questions, privacy, terms, refunds and contact.
 * This is the one place they live. The server writes them into the page for readers without
 * JavaScript, into llms-full.txt and into the structured data, and hands the same blocks to the
 * React pages. Nothing here may be stated that the code does not do: numbers come in as `Facts`.
 *
 * A LAWYER SHOULD CHECK THE PRIVACY, TERMS AND REFUNDS PAGES BEFORE THIS GOES ONLINE.
 * They describe what the software stores and does. They are templates, not legal advice: what
 * the law of the owner's country requires on top (imprint, consumer rights, tax, the lawful
 * basis for processing) is not in them. Parts only the owner knows are marked [[like this]]
 * and show on the page as a visible gap until LEGAL_NAME, LEGAL_ADDRESS, CONTACT_EMAIL,
 * LEGAL_COUNTRY and REFUND_DAYS are set.
 *
 * This file must stay free of Node and React imports: the browser reads its types.
 *
 * Writing inside a text: [words](/address) is a link, **words** are strong, `words` are code,
 * [[words]] is a gap for the owner, and a backslash keeps the next sign as it is.
 */
import type { Currency, Feature } from '../../plans/types.ts';

export type Block =
  | { t: 'h2' | 'h3'; text: string; id?: string }
  | { t: 'p' | 'note'; text: string }
  | { t: 'ul' | 'ol'; items: string[] }
  /** Terms and what they mean. */
  | { t: 'dl'; items: [term: string, meaning: string][] }
  | { t: 'steps'; items: { name: string; text: string }[] }
  | { t: 'qa'; items: { id: string; q: string; a: string }[] }
  | { t: 'table'; caption: string; head: string[]; rows: string[][] };
export interface Page { slug: string; path: string; title: string; description: string; h1: string; lead: string; blocks: Block[]; /** The day the words last changed, as 2026-12-23. */ updated: string; /** Still has gaps only the owner can fill. */ gaps: boolean }

export interface PackFact { id: string; name: string; /** Written out, as $9. */ price: string; /** As 9.00, for machines. */ amount: string; credits: number; /** The price of one credit, written out. */ each: string; features: Feature[]; watches: number }
/** Everything the texts state as a number or a name. Built on the server from the code and the configuration. */
export interface Facts {
  brand: string; line: string; origin: string;
  /** How many built-in checks there are, and in which areas. */ checks: number; areas: { name: string; count: number }[]; needBrowser: number;
  /** Reach by kind of page, as the ranking uses it. */ reach: { product: number; cart: number; home: number; collection: number };
  /** What one finding with the highest score takes off a shop's score, in percent. */ bite: number;
  freeADay: number; freeFixes: number; questions: number; termDays: number;
  /** Null when this copy sells nothing. */ packs: PackFact[] | null; currency: Currency | null; /** The payment page buyers are sent to, or null while buying is closed. */ provider: string | null;
  /** Days a free visitor's reading is kept. */ keepDays: number; /** Days a reading is kept after a credit opened it. */ openDays: number; /** Days the owner's login lasts. */ sessionDays: number; /** Days the access code stays in the browser. */ codeDays: number;
  /** Most pages read of one shop. */ pages: number; sections: string[];
  /** Page views are counted on this server. */ analytics: boolean;
  legal: { name?: string; address?: string; email?: string; country?: string; refundDays?: string };
  updated: string;
}

export const featureName: Record<Feature, string> = { compare: 'two shops side by side, and one shop before and after', studio: 'the studio with ready-made Shopify sections', tests: 'A/B tests', reports: 'client reports with your own name and logo', clients: 'client workspaces' };
export const money = (hundredths: number, currency: Currency) => new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: hundredths % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(hundredths / 100);
/** Keeps a text from outside from being read as a link, a gap or code. */
export const literal = (s: string) => s.replace(/[\\[\]*`]/g, '\\$&');

export type Piece = string | { a: string; text: string } | { b: string } | { code: string } | { gap: string };
/** A text in pieces, for whoever draws it. */
export function pieces(text: string): Piece[] {
  const out: Piece[] = [], put = (s: string) => { if (!s) return; if (typeof out.at(-1) === 'string') out[out.length - 1] += s; else out.push(s); };
  let at = 0;
  for (const m of text.matchAll(/\\([\\[\]*`])|\[\[([^\]]+)\]\]|\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`/g)) {
    put(text.slice(at, m.index)); at = m.index + m[0].length;
    if (m[1] !== undefined) put(m[1]);
    else if (m[2] !== undefined) out.push({ gap: m[2] });
    else if (m[3] !== undefined) out.push({ a: m[4]!, text: m[3] });
    else if (m[5] !== undefined) out.push({ b: m[5] });
    else out.push({ code: m[6]! });
  }
  put(text.slice(at));
  return out;
}
/** A text as plain words, for descriptions and structured data. A gap stays visible. */
export const plain = (text: string) => pieces(text).map((p) => (typeof p === 'string' ? p : 'a' in p ? p.text : 'b' in p ? p.b : 'code' in p ? p.code : `[${p.gap}]`)).join('');
/** The parts of a page that a list of contents can point to: its second-level headings that have an id. */
export const contents = (blocks: Block[]) => blocks.flatMap((b) => (b.t === 'h2' && b.id ? [{ id: b.id, text: plain(b.text) }] : []));
const and = (names: string[]) => names.join(', ').replace(/, ([^,]*)$/, ' and $1');
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Every text of a block, whatever its shape. */
const texts = (v: unknown): string[] => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(texts) : []);
const hasGap = (blocks: Block[]) => texts(blocks).some((t) => pieces(t).some((p) => typeof p !== 'string' && 'gap' in p));

export function pages(f: Facts): Page[] {
  const B = f.brand, packs = f.packs ?? [], sells = packs.length > 0;
  const gap = (value: string | undefined, what: string) => (value ? literal(value) : `[[${what}]]`);
  const who = gap(f.legal.name, 'name of the business that runs this site'), where = gap(f.legal.address, 'postal address'), mail = f.legal.email ? `[${literal(f.legal.email)}](mailto:${f.legal.email})` : '[[contact email address]]';
  const year = f.termDays === 365 ? 'one year' : `${f.termDays} days`;
  const packLine = (p: PackFact) => `${p.name} costs ${p.price} once and holds ${count(p.credits, 'credit')}, which is ${p.each} a shop.`;
  const packGets = (p: PackFact) => and([...p.features.map((x) => featureName[x]), ...(p.watches ? [`a weekly re-check of ${count(p.watches, 'shop')}`] : [])]);
  const paying = f.provider ? `You pay on ${f.provider}'s own payment page.` : 'Buying is not open on this site yet.';
  const areas = and(f.areas.map((a) => `${a.name.toLowerCase()} (${a.count})`));
  const make = (p: Omit<Page, 'updated' | 'gaps'>): Page => ({ ...p, updated: f.updated, gaps: hasGap(p.blocks) });
  const template: Block = { t: 'note', text: 'This page is a template. The parts in [square brackets] still have to be filled in by the business that runs this site, and the page has not been checked by a lawyer yet.' };
  const legal = (blocks: Block[]): Block[] => (hasGap(blocks) ? [template, ...blocks] : blocks);

  const scoring: Block[] = [
    { t: 'h2', text: 'How the score is computed', id: 'score' },
    { t: 'p', text: `The score is one number from 0 to 100 for one shop. It comes only from the ${f.checks} built-in checks. Claude has no part in it.` },
    { t: 'ol', items: [
      'A shop with no findings has a score of 100.',
      'Every finding has its own score from 0 to 100. That score is 100 × impact ÷ 5 × reach × confidence × (0.6 + 0.4 × extent), rounded.',
      `Every finding then takes a share of what is left of the shop's score. The share is ${f.bite}% for a finding that scores 100, and in proportion less for a lower one.`,
      'Later findings take from a smaller rest, so the score never reaches 0.',
    ] },
    { t: 'dl', items: [
      ['Impact', 'A fixed number from 1 to 5 for each check. It is our judgement of how much the problem stands between a shopper and a purchase. The reason is printed next to every check on the [checks page](/checks).'],
      ['Reach', `How much of a buying journey passes through the page: product page ${f.reach.product}, cart ${f.reach.cart}, home page ${f.reach.home}, collection page ${f.reach.collection}. These are our estimates, not figures from your shop.`],
      ['Confidence', 'How sure the check is, from 0 to 1. Missing evidence lowers it.'],
      ['Extent', 'How bad the problem is on this shop, from 0 to 1, taken from what was measured.'],
    ] },
    { t: 'p', text: 'The same formula puts the fixes in order: the finding with the highest score comes first. The score is not a forecast of sales, and no finding is turned into money.' },
  ];

  const plansTable: Block[] = sells ? [{ t: 'table', caption: 'Free and paid, side by side', head: ['', 'Free', ...packs.map((p) => p.name)],
    rows: [
      ['Price', 'Nothing', ...packs.map((p) => `${p.price}, paid once`)],
      ['Shops', `${f.freeADay} a day`, ...packs.map((p) => `${count(p.credits, 'credit')}, one for each shop`)],
      [`Score from ${f.checks} checks`, 'Yes', ...packs.map(() => 'Yes')],
      ['Fixes shown in full', `The first ${f.freeFixes}`, ...packs.map(() => 'All of them')],
      ['Audit by Claude with rewritten copy and buyer doubts', 'No', ...packs.map(() => 'Yes, for every opened shop')],
      ['Questions to Claude', 'None', ...packs.map(() => `${f.questions} for each opened shop`)],
      ['Also opens', 'Nothing more', ...packs.map((p) => packGets(p) || 'Nothing more')],
    ] }] : [];

  const how = make({
    slug: 'how-it-works', path: '/how-it-works', title: 'How it works', h1: `How ${B} works`,
    description: `How ${B} reads an online shop, what its ${f.checks} checks measure, how the score out of 100 is computed, and what is free and what is paid.`,
    lead: `${B} is a web tool that checks an online shop. You paste the shop's address. ${B} reads the shop like a shopper on a phone, gives it a score out of 100, marks each problem on a screenshot of the shop and says how to fix it.`,
    blocks: [
      { t: 'h2', text: 'The words used here', id: 'words' },
      { t: 'dl', items: [
        ['Check', `One rule that looks at one thing, such as how soon the main picture appears. There are ${f.checks} checks.`],
        ['Finding', 'A check that found a problem on this shop. A finding shows its evidence: the element, its place on the screenshot or the measured number.'],
        ['Fix', 'What to do about a finding, with how long it takes.'],
        ['Score', `One number from 0 to 100 for the whole shop, computed from the findings of the ${f.checks} checks.`],
        ['Audit', 'A written review of the shop by Claude, an AI model made by Anthropic. It is part of the paid side.'],
        ['Credit', 'What you buy. One credit opens one shop: every fix, the audit by Claude and questions about it.'],
        ['Pack', 'A number of credits bought with one payment. There is no subscription.'],
        ['Access code', 'A code of 20 letters and digits that holds your credits. It takes the place of an account.'],
      ] },
      { t: 'h2', text: 'What happens when you paste a link', id: 'steps' },
      { t: 'steps', items: [
        { name: 'Paste the address of a shop', text: 'You need no account and no password of the shop. Only pages that anyone can open are read.' },
        { name: 'The shop is read', text: `${B} fetches up to ${f.pages} pages: the home page, collections, products, the cart, and the delivery, returns and contact pages that buyers look for. It follows the shop's \`robots.txt\`.` },
        { name: 'The main pages are opened on a simulated phone', text: 'A real browser loads the home page, a collection, a product and the cart. The phone screen is 390 by 844 pixels, with a processor slowed four times and a fast 4G connection. The same pages are also opened on a desktop screen.' },
        { name: `The ${f.checks} checks run`, text: `They cover ${areas}. ${f.needBrowser} of them need the browser, and the others read the page source.` },
        { name: 'The findings are put in order and the score is computed', text: 'The most costly problem comes first. The formula is printed under every finding.' },
        { name: 'You read the result', text: `Free visitors see the score and the first ${f.freeFixes} fixes in full. Of the other findings they see the title and the weight.` },
        { name: 'A credit opens the whole shop', text: `Every fix is shown. Claude writes an audit: what stops buyers, in order, new texts to paste in, and the doubts a buyer has and whether the shop answers them. You can ask Claude ${f.questions} questions about that shop.` },
        { name: `Claude's claims are looked up`, text: `A program checks every claim before you see it. A quote has to be on the page. If Claude says something is missing, the words are searched for on every page that was read. What does not hold is left out and listed.` },
      ] },
      ...scoring,
      { t: 'h2', text: 'What is free and what is paid', id: 'plans' },
      { t: 'p', text: `Free: a score from the ${f.checks} checks, the first ${f.freeFixes} fixes in full, and ${f.freeADay} shops a day. Free checks never use Claude.` },
      { t: 'p', text: sells ? `Paid: packs of credits, bought once. ${packs.map(packLine).join(' ')} Credits do not run out. What a pack opens besides its credits lasts ${year} from the last purchase.` : 'This copy of the software sells nothing at the moment, so only the free checks are open to visitors.' },
      ...plansTable,
      { t: 'h2', text: 'The tools a pack can open', id: 'tools' },
      { t: 'dl', items: [
        ['Compare', 'Two shops side by side, or one shop before and after a change.'],
        ['Section studio', `${f.sections.length} sections for a Shopify theme: ${and(f.sections)}. The studio shows each one with the checked shop's own products, colours and fonts, and exports a \`.liquid\` file.`],
        ['A/B tests', 'Any section can be exported as a test in one file. A visitor stays in one variant. The result uses a sequential method, so looking every day does not create false winners.'],
        ['Weekly re-checks', 'A shop is read again every week with the built-in checks. The score is kept, and the app says when it got better or worse. A re-check never uses Claude.'],
        ['Client workspaces', 'A freelancer or an agency groups shops by client, keeps a short work log and gives each client one private link.'],
        ['Client reports', 'An audit as a report with your own name and logo, as a page or a PDF.'],
      ] },
      { t: 'h2', text: 'What it cannot do', id: 'limits' },
      { t: 'ul', items: [
        'It does not forecast sales. Nobody can know from outside a shop what a problem costs.',
        'The look-up proves that a quote is on the page or that a word is not. It cannot prove that an opinion of Claude is right.',
        'Speed numbers are one load on a simulated phone. They move between runs and are not what your shoppers get.',
        `It reads up to ${f.pages} pages, not every product.`,
        'The text checks know English best, and some German, French and Spanish.',
        'A check can be wrong. Each one states its confidence.',
        'The sections pass Shopify\'s theme check, but they have not been run in a live Shopify store.',
      ] },
      { t: 'p', text: `${B} is an independent project. It is not connected to Shopify or to Anthropic.` },
    ],
  });

  const q = (id: string, question: string, a: string) => ({ id, q: question, a });
  const faq = make({
    slug: 'faq', path: '/faq', title: 'Questions and answers', h1: 'Questions and answers',
    description: `Plain answers about ${B}: what the free shop check covers, what a credit buys, how the score is computed, what is stored, and what it cannot do.`,
    lead: `Short answers to what shop owners and freelancers ask about ${B}.`,
    blocks: [
      { t: 'h2', text: 'The basics', id: 'the-basics' },
      { t: 'qa', items: [
        q('what-is-it', `What is ${B}?`, `${B} is a web tool that checks an online shop. You paste the shop's address, and it reads the shop like a shopper on a phone. It gives a score out of 100, marks each problem on a screenshot and says how to fix it.`),
        q('how-to-check', 'How do I check my shop?', `Paste the address of your shop on the [start page](/). You need no account, and the shop needs no app. The result opens in your browser.`),
        q('why-not-selling', 'Can it tell me why my shop is not selling?', `It shows what gets in a shopper's way, most costly first, with the evidence for each problem. It does not forecast sales, because nobody can know from outside a shop what a problem costs.`),
        q('access', 'Do I have to install something or share a password?', 'No. Only pages that anyone can open are read, the way a visitor would see them. Nothing is installed in your shop and nothing in it is changed.'),
        q('which-shops', 'Does it work for shops that are not on Shopify?', 'Any online shop with public pages can be pasted. The fixes you can download are different: the studio makes sections for Shopify themes only.'),
        q('pages', 'How much of my shop does it read?', `Up to ${f.pages} pages: the home page, collections, products, the cart, and the delivery, returns and contact pages. It follows your \`robots.txt\` and does not read every product.`),
      ] },
      { t: 'h2', text: 'The score and the checks', id: 'the-score' },
      { t: 'qa', items: [
        q('checks', 'What does it check?', `There are ${f.checks} checks: ${areas}. The [checks page](/checks) lists every one with the reason for its weight.`),
        q('score', 'How is the score computed?', `A shop starts at 100. Every finding takes a share of what is left, up to ${f.bite}% for the heaviest kind of finding. A finding's own weight is impact × reach × confidence × extent, and [how it works](/how-it-works#score) gives the full formula.`),
        q('order', 'Why is one fix listed before another?', 'The fixes are sorted by the same weight that makes the score. The formula is printed under every finding, so you can see why it stands where it does and disagree with it.'),
      ] },
      { t: 'h2', text: 'Free and paid', id: 'free-and-paid' },
      { t: 'qa', items: [
        q('free', 'What is free?', `The score from the ${f.checks} checks and the first ${f.freeFixes} fixes in full, for ${f.freeADay} shops a day. Of the other findings you see the title and the weight. Free checks never use Claude.`),
        ...(sells ? [
          q('paid', 'What do I get when I pay?', `One credit opens one shop: every fix, an audit by Claude with rewritten copy and buyer doubts, and ${f.questions} questions about that shop. A pack also opens tools, such as the section studio. [How it works](/how-it-works#plans) shows what each pack opens.`),
          q('price', 'What does it cost?', `${packs.map(packLine).join(' ')} The [plans page](/plans) has the details.`),
          q('subscription', 'Is it a subscription?', `No. A pack is paid once and nothing renews. Credits do not run out, and what a pack opens besides its credits lasts ${year} from your last purchase.`),
          q('account', 'Do I need an account?', `No. A buyer gets an access code of 20 letters and digits, which holds the credits. Your browser keeps it in a cookie, and you can type it into another browser to use the same credits there.`),
          q('paying', 'How do I pay?', `${paying} Your card number never reaches this site. Prices are in ${f.currency}.`),
          q('refund', 'What if an audit fails or I want my money back?', 'If the audit of a shop does not come about, the credit goes back to your code by itself. For money back, see the [refunds page](/refunds).'),
        ] : []),
      ] },
      { t: 'h2', text: 'The audit by Claude', id: 'the-audit' },
      { t: 'qa', items: [
        q('ai', 'Which AI writes the audit?', `Claude, a model made by Anthropic. ${B} is an independent project and is not connected to Anthropic or to Shopify.`),
        q('made-up', 'How do I know the AI did not make things up?', 'A program looks up every claim before you see it. A quote has to be on the page, and when Claude says something is missing, the words are searched for on every page that was read. What does not hold is left out, and the report says how many claims held.'),
        q('doubts', 'What are buyer doubts?', 'They are the questions a buyer has before paying, such as when the parcel arrives or how returns work. The audit lists them and says whether your shop answers each one.'),
      ] },
      { t: 'h2', text: 'For freelancers and agencies', id: 'for-agencies' },
      { t: 'qa', items: [
        q('clients', 'Can I use it for my clients\' shops?', 'Yes. Client workspaces group the shops you work on by client, with a short work log and one private link for each client. A client report shows an audit under your own name and logo, as a page or a PDF.'),
        q('weekly', 'What is a weekly re-check?', 'A shop is read again every week with the built-in checks, and its score is kept. The app tells you when the score got better or worse. After three failed readings in a row the weekly check stops until you start it again.'),
        q('studio', 'What is the section studio?', `It has ${f.sections.length} ready-made sections for a Shopify theme, shown with the checked shop's own products, colours and fonts. You set one up and download a \`.liquid\` file with install steps. The sections pass Shopify's theme check but have not been run in a live store.`),
        q('ab', 'How do the A/B tests work?', 'A section is exported as a test in one file for your theme. A visitor stays in one variant, and the result uses a sequential method, so looking every day does not create false winners. It needs more visitors than a fixed test to call the same effect.'),
      ] },
      { t: 'h2', text: 'Your data', id: 'your-data' },
      { t: 'qa', items: [
        q('stored', 'What do you store about me?', `There are no accounts, so no name and no email address is asked for. The shop you paste, its public pages and the screenshots are stored, and a free check is deleted after ${f.keepDays} days. The [privacy page](/privacy) lists everything.`),
        q('cookies', 'Does it use cookies or trackers?', `It sets at most two cookies: one for the owner's login and one that holds an access code. There are no advertising cookies and no scripts from other companies, so there is no cookie banner.`),
      ] },
    ],
  });

  const stored: Block[] = [
    { t: 'h2', text: 'Who is responsible', id: 'who' },
    { t: 'p', text: `This site is run by ${who}, ${where}. For anything about your data, write to ${mail}.` },
    { t: 'h2', text: 'What is stored when you check a shop', id: 'check' },
    { t: 'ul', items: [
      `The address of the shop you paste, the public pages that were fetched from it (up to ${f.pages}), screenshots of its main pages, and the findings.`,
      `A check started by a visitor is deleted after ${f.keepDays} days, with its screenshots. It is kept longer while a client report uses it, and for ${f.openDays} days after it was opened with a credit.`,
      'A shop is a business, not a person. If its public pages show personal data, such as a name in a review, that text is stored with the pages.',
    ] },
    { t: 'h2', text: 'Your network address', id: 'ip' },
    { t: 'ul', items: [
      'Your network address (IP address) is used to enforce the limits, such as how many shops you may check in a day. For this it is held in the memory of the server and is not written to the database.',
      'When Claude answers for you, a shortened keyed hash of your network address is stored next to what that cost on that day. It is deleted the next day.',
      `Whether the web server or a proxy in front of it keeps a log with network addresses, and for how long: [[say whether access logs are kept, and for how many days]].`,
    ] },
    { t: 'h2', text: 'Cookies and storage in your browser', id: 'cookies' },
    { t: 'ul', items: [
      `\`sw_wallet\` holds your access code after you bought a pack or typed a code in. It lasts ${f.codeDays} days and scripts cannot read it.`,
      `\`sw_session\` is set only when the owner of this site logs in. It lasts ${f.sessionDays} days.`,
      'Your browser also keeps a few things that never leave it by themselves: the questions you asked about a report and the shop you came from before paying, until you close the tab, and drafts in the section studio.',
      'There are no advertising or analytics cookies, and no scripts, fonts or pictures are loaded from other companies. Both cookies are needed for what you asked for, so this site shows no cookie banner.',
    ] },
    { t: 'h2', text: 'Paying', id: 'paying' },
    { t: 'ul', items: [
      f.provider ? `You pay on ${f.provider}'s own page. Your card number and your name never reach this site. ${f.provider} handles them under its own privacy policy.` : 'Buying is not open on this site at the moment. When it is, you pay on the payment provider\'s own page, and your card number never reaches this site.',
      'Stored here for each order: its number, the pack, the price and currency, whether it is open, paid or refunded, and the provider\'s reference for the payment.',
      'An access code is stored only as a hash, with its last four signs. A lost code cannot be read from the database.',
    ] },
    { t: 'h2', text: 'What is sent to Anthropic', id: 'claude' },
    { t: 'p', text: 'When a shop is opened with a credit, the text of its pages, screenshots of its main pages and the measurements are sent to Anthropic, the maker of Claude, to write the audit. Questions you type about that shop are sent as well. Free checks send nothing to Anthropic.' },
    { t: 'h2', text: 'Tools for agencies', id: 'tools' },
    { t: 'ul', items: [
      'Client workspaces store what you type: the client\'s name, a contact, notes and a work log.',
      'Client reports store the client name and note you give them, and your studio name, colour and logo. Anyone who has the link of a report can open it.',
      'An A/B test runs in your own shop. Its script sets two cookies there (`_sw_v` and `_sw_t`, for 90 days) and sends this server the test, the variant and whether the visitor saw the page, added to the cart or ordered. The visitor is stored only as a keyed hash that differs for each test. The script sets no cookie and sends nothing for a visitor who has declined analytics in the shop or whose browser sends the Global Privacy Control signal. You are responsible for telling your own shoppers.',
    ] },
    { t: 'h2', text: 'Counting visits', id: 'visits' },
    { t: 'p', text: f.analytics ? 'This server counts how often each page is opened. It stores only the day, the kind of page and the website a visitor came from, as a number. It stores no network address, sets no cookie and cannot tell one visitor from another. Visits from browsers that send Do Not Track or Global Privacy Control are not counted.' : 'This site does not count visits and uses no analytics service.' },
    { t: 'h2', text: 'Your rights', id: 'rights' },
    { t: 'p', text: `You can ask what is stored about you, and have it corrected or deleted, by writing to ${mail}. Which further rights you have, and which authority you can complain to, depends on where you live: [[name the law that applies, the lawful basis for each kind of processing, and the supervisory authority]].` },
  ];
  const privacy = make({ slug: 'privacy', path: '/privacy', title: 'Privacy', h1: 'Privacy', description: `What ${B} stores when you check a shop or buy a pack: no accounts, at most two cookies, no trackers, and free checks deleted after ${f.keepDays} days.`, lead: `${B} has no accounts and no trackers. This page says what is stored, why, and for how long.`, blocks: legal(stored) });

  const termsBlocks: Block[] = [
    { t: 'h2', text: 'Who you deal with', id: 'who' },
    { t: 'p', text: `${B} is run by ${who}, ${where}. These terms apply when you use this site.` },
    { t: 'h2', text: 'What the service is', id: 'service' },
    { t: 'ul', items: [
      `${B} reads the public pages of an online shop, runs ${f.checks} built-in checks and shows a score and fixes. With a credit, Claude writes an audit of that shop.`,
      'The findings are measurements and judgements. They are not a promise that your sales will rise, and nothing here is legal, tax or business advice.',
      'A check can be wrong, and an AI can be wrong. Look at the evidence before you change your shop.',
    ] },
    { t: 'h2', text: 'Fair use', id: 'use' },
    { t: 'ul', items: [
      `Free visitors may check ${f.freeADay} shops a day. Do not try to get around the limits.`,
      'Paste only addresses of shops on the public internet. Do not use the service to load, attack or probe a site.',
      'Do not resell the audits as your own tool. Showing them to your own clients is what the client reports are for.',
    ] },
    ...(sells ? [
      { t: 'h2', text: 'Credits and access codes', id: 'credits' } as Block,
      { t: 'ul', items: [
        `${packs.map(packLine).join(' ')} A pack is paid once. There is no subscription.`,
        `One credit opens one shop. Credits do not run out. What a pack opens besides its credits lasts ${year} from your last purchase.`,
        'If the audit of a shop does not come about, the credit goes back to your code.',
        'Your credits belong to your access code, not to a person. Whoever has the code can use them, so keep it to yourself. A lost code cannot be read from our database.',
        'Refunds are described on the [refunds page](/refunds).',
      ] } as Block,
    ] : []),
    { t: 'h2', text: 'Your content and ours', id: 'content' },
    { t: 'ul', items: [
      'The texts and fixes of an audit you paid for are yours to use in your shop.',
      'The sections you export from the studio may be used in the shops you work on.',
      'The pages of a shop stay the property of that shop.',
    ] },
    { t: 'h2', text: 'Availability and liability', id: 'liability' },
    { t: 'p', text: `The service is offered as it is. It can be changed, paused or closed. [[Say how liability is limited, as far as the law of your country allows, and what happens to unused credits if the service closes.]]` },
    { t: 'h2', text: 'Law and changes', id: 'law' },
    { t: 'p', text: `These terms follow the law of ${gap(f.legal.country, 'country whose law applies, and the place of jurisdiction')}. When they change, the new version is published on this page with its date.` },
  ];
  const terms = make({ slug: 'terms', path: '/terms', title: 'Terms of use', h1: 'Terms of use', description: `The terms for using ${B}: what the shop check is and is not, fair use, credits and access codes, and who runs the site.`, lead: `The rules for using ${B}, in plain words.`, blocks: legal(termsBlocks) });

  const refundBlocks: Block[] = [
    { t: 'h2', text: 'What happens by itself', id: 'automatic' },
    { t: 'ul', items: [
      'If the audit of a shop does not come about, the credit you spent on it goes back to your access code. You do not have to ask.',
      'A credit is only taken when Claude is connected. If it is not, opening a shop is refused and nothing is taken.',
    ] },
    { t: 'h2', text: 'Money back', id: 'money' },
    { t: 'ul', items: [
      `You can ask for a refund of a pack within ${gap(f.legal.refundDays, 'number of days')} days of paying, by writing to ${mail} with the last four signs of your access code.`,
      `[[Say what happens to a pack that is partly used: for example, a refund of the unused credits only.]]`,
      'The money goes back the way it came, through the payment provider.',
      'When an order is refunded in full, the unused credits of that order are taken off the code, and so is what only that order opened.',
    ] },
    { t: 'h2', text: 'Your rights as a consumer', id: 'rights' },
    { t: 'p', text: `[[Say which withdrawal or cooling-off rights apply where you sell, and how they apply to a digital service that starts at once.]] Nothing on this page limits rights the law gives you.` },
  ];
  const refunds = make({ slug: 'refunds', path: '/refunds', title: 'Refunds', h1: 'Refunds', description: `How refunds work at ${B}: a credit comes back by itself when an audit fails, and how to ask for money back for a pack.`, lead: 'When a credit comes back by itself, and how to ask for your money back.', blocks: legal(refundBlocks) });

  const contactBlocks: Block[] = [
    { t: 'h2', text: 'Write to us', id: 'write' },
    { t: 'p', text: `Questions, a problem with a payment or an access code, or a request about your data: ${mail}. For anything about a purchase, add the last four signs of your access code. Never send the whole code.` },
    { t: 'h2', text: 'Who runs this site', id: 'who' },
    { t: 'p', text: `${who}, ${where}.` },
    { t: 'h2', text: 'Reporting a security problem', id: 'security' },
    { t: 'p', text: `If you found a weakness, please tell us before you tell others: ${mail}. The address for security reports is also in [security.txt](/.well-known/security.txt) once the owner has set it.` },
    { t: 'h2', text: 'Before you write', id: 'first' },
    { t: 'p', text: 'Many answers are on the [questions page](/faq), and [how it works](/how-it-works) explains the score.' },
  ];
  const contact = make({ slug: 'contact', path: '/contact', title: 'Contact', h1: 'Contact', description: `How to reach the people who run ${B}, for questions, payments, your data and security reports.`, lead: 'How to reach the people behind this site.', blocks: legal(contactBlocks) });

  return [how, faq, privacy, terms, refunds, contact];
}
