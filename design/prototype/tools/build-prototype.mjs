// Writes the four prototype pages. They use only src/web/design (CSS and fx.js) and public/brand.
// Run from the repository root:  node design/prototype/tools/build-prototype.mjs
// Then serve the repository root (npx serve, python3 -m http.server) and open /design/prototype/.
// All shops, prices and numbers in them are invented.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../../..');
const src = readFileSync(resolve(root, 'src/brand.ts'), 'utf8');
const NAME = /name:\s*'([^']+)'/.exec(src)?.[1] ?? 'Shop audit';
const M = JSON.parse(readFileSync(resolve(here, '../assets/shop-marks.json'), 'utf8')).marks;
const logo = readFileSync(resolve(root, 'public/brand/logo.svg'), 'utf8').replace('role="img" aria-label="A price sticker with its corner peeled, marked 1"', 'aria-hidden="true"');
const pos = (k, extra = '') => `--x:${M[k].x};--y:${M[k].y};--w:${M[k].w};--h:${M[k].h};${extra}`;
const SHOT = '../../public/brand/shop-phone.jpg';

const page = (file, title, desc, current, body, script = '') => writeFileSync(resolve(here, '..', file), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | ${NAME}</title>
<meta name="description" content="${desc}">
<meta name="theme-color" content="#f2f1ea">
<link rel="icon" href="../../public/brand/favicon.svg" type="image/svg+xml">
<link rel="preload" href="../../src/web/design/fonts/big-shoulders-display-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="../../src/web/design/index.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="bar">
  <a class="brand" href="home.html">${logo}${NAME}</a>
  <nav aria-label="Main">
    ${[['home.html', 'Audit', 'audit'], ['#', 'Compare', 'compare'], ['#', 'Studio', 'studio'], ['#', 'A/B tests', 'tests'], ['#', 'Checks', 'checks'], ['plans.html', 'Plans', 'plans']].map(([h, t, k]) => `<a href="${h}"${k === current ? ' aria-current="page"' : ''}>${t}</a>`).join('\n    ')}
  </nav>
  <div class="bar__side"><a class="bar__credits" href="plans.html"><b>3</b> credits<span class="sr"> left</span></a></div>
</header>
<main id="main" tabindex="-1">
${body}
</main>
<footer class="foot ink-band">
  <div class="frame">
    <p class="foot__name" aria-hidden="true" style="--chars:${NAME.length}">${NAME}</p>
    <div class="foot__cols">
      <div><p class="lead">Paste a link to a shop. Get a score, the problems marked on its own screens, and the fixes.</p><a class="btn btn--hot" href="home.html#url">Check a shop free <span class="btn__arrow" aria-hidden="true"></span></a></div>
      <nav aria-label="Product"><h2>Product</h2><ul><li><a href="home.html">Audit a shop</a></li><li><a href="report.html">A finished audit</a></li><li><a href="plans.html">Plans</a></li><li><a href="#">The 38 checks</a></li></ul></nav>
      <nav aria-label="For agencies"><h2>For agencies</h2><ul><li><a href="#">Client workspaces</a></li><li><a href="#">Branded reports</a></li><li><a href="#">Section studio</a></li><li><a href="#">A/B tests</a></li></ul></nav>
      <nav aria-label="Small print"><h2>Small print</h2><ul><li><a href="text.html">How we read a shop</a></li><li><a href="#">Privacy</a></li><li><a href="#">Terms</a></li><li><a href="#">Questions</a></li></ul></nav>
    </div>
    <div class="foot__end"><p>*** Nothing was bought or changed ***<br>It reads public pages only. Thank you, come again.</p><span class="barcode" data-barcode="${NAME}-2026" role="img" aria-label="A barcode, for decoration"></span></div>
  </div>
</footer>
<script type="module">import { startFx } from '../../src/web/design/fx.js'; startFx();</script>
${script}
</body>
</html>
`);

/* ------------------------------------------------------------------ home */
page('home.html', 'Find out why people don’t buy', 'Paste a link to an online shop. It is read like a shopper on a phone would read it: you get a score, the problems marked on the shop’s own screens, and the fixes.', 'audit', `
<section class="hero" data-throw="How much is delivery?|Which size am I?|Can I send it back?|Is this real?|When does it come?|Who are you?|Why this one?" data-pointer aria-labelledby="hero-h">
  <div class="frame">
    <h1 class="hero__title" id="hero-h"><span>Find out </span><span>why </span><span>people </span><span>don’t buy.</span></h1>
    <span class="sticker sticker--hot sticker--big hero__stuck drift only-wide" style="right:2%;top:4%;--tilt:5deg;--depth:14px;max-width:min(21rem, 24vw)" aria-hidden="true" data-fx="slap"><small>Shopper, 0:04</small><b>How much is delivery?</b></span>
    <span class="sticker sticker--sun hero__stuck drift only-wide" style="right:9%;top:58%;--tilt:-5deg;--depth:-10px;--i:2" aria-hidden="true" data-fx="slap"><small>Shopper, 0:11</small><b>Which size am I?</b></span>
    <div class="hero__grid">
      <div class="stack">
        <p class="lead">Paste a link to an online shop. It is read the way a shopper reads it on a phone. You get a score, the problems marked on the shop’s own screens, and the fix for each.</p>
        <form class="ask" action="report.html" novalidate>
          <label class="label" for="url">Link to the shop</label>
          <div class="ask__box">
            <input id="url" name="url" type="url" placeholder="yourshop.com" autocomplete="url" autocapitalize="none" spellcheck="false" aria-describedby="url-note">
            <button class="btn btn--hot">Check it free <span class="btn__arrow" aria-hidden="true"></span></button>
          </div>
          <p class="note" id="url-note">3 shops a day are free. Made for Shopify, works with most shops. Nothing is bought or changed.</p>
        </form>
      </div>
      <div class="only-wide"><p class="micro hero__hint">Click anywhere up here. That is what your shoppers are thinking.</p></div>
      <div class="only-narrow"><p class="micro hero__hint">Tap the headline. That is what your shoppers are thinking.</p></div>
    </div>
  </div>
</section>

<section class="section" aria-labelledby="story-h">
  <div class="frame">
    <span class="eyebrow">How it reads a shop</span>
    <h2 id="story-h" class="h1" style="max-width:14ch">It shops like a stranger with a phone.</h2>
    <div class="story" data-story>
      <figure class="shot shot--phone story__stage">
        <div class="shot__view"><div class="shot__page">
          <img src="${SHOT}" width="585" height="2538" alt="The product page of Motley &amp; Stripe, an invented sock shop, on a phone. Three places are marked: the product picture, the size buttons and the Add to cart button.">
          <span class="mark" data-when="0" style="${pos(1)}" aria-hidden="true"><span class="n">1</span></span>
          <span class="mark" data-when="1" style="${pos(2)}" aria-hidden="true"><span class="n n--mid">2</span></span>
          <span class="mark" data-when="2" style="${pos(3)}" aria-hidden="true"><span class="n">3</span></span>
        </div></div>
        <figcaption class="shot__foot"><span>motleyandstripe.example</span><span>390 px wide</span></figcaption>
      </figure>
      <ol class="story__steps" role="list">
        <li class="story__step" data-step data-y="6"><span class="n" aria-hidden="true">1</span><h3>You never see the socks on a foot</h3><p class="lead">It looks at what a shopper sees first. Two socks on pink, and no person in sight.</p><p><span class="pill pill--high">Fix first</span></p><div class="todo"><p class="todo__h">What to do</p><p>Add one picture of them worn, with ordinary shoes.</p></div></li>
        <li class="story__step" data-step data-y="40"><span class="n n--mid" aria-hidden="true">2</span><h3>Prices in dollars, sizes in European</h3><p class="lead">It reads every button and every label, and notices when they speak to two different countries.</p><p><span class="pill pill--mid">Worth doing</span></p><div class="todo"><p class="todo__h">What to do</p><p>Write both sizes on the buttons: <b>M · US 7–9 · EU 39–42</b>.</p></div></li>
        <li class="story__step" data-step data-y="44"><span class="n" aria-hidden="true">3</span><h3>Nobody can tell what delivery costs</h3><p class="lead">It looks for the words a buyer looks for. Here it searched 10 pages for <span class="term">deliver</span><span class="term">shipping</span><span class="term">postage</span> and found none.</p><p><span class="pill pill--high">Fix first</span></p><div class="todo"><p class="todo__h">What to do</p><p>One line under the button: Delivery <span class="gap">[price]</span>, arrives in <span class="gap">[number]</span> days.</p></div></li>
        <li class="story__step" data-step data-y="44"><span class="n n--plain" aria-hidden="true">=</span><h3>Then it adds it up</h3>
          <div class="receipt" data-fx="print">
            <p class="receipt__title">Motley &amp; Stripe</p><p class="receipt__center">10 pages read · 38 checks · 41 s</p><hr>
            <dl class="lines"><div><dt>Fix first</dt><dd>3</dd></div><div><dt>Worth doing</dt><dd>4</dd></div><div><dt>Small things</dt><dd>2</dd></div><div><dt>Checks passed</dt><dd>29</dd></div></dl><hr>
            <p class="receipt__total"><span>Score</span><span>54<small class="micro"> /100</small></span></p><hr>
            <p class="receipt__center">Free: the score and the top 3 fixes.<br>One credit: all 9, with new words.</p>
            <span class="barcode" data-barcode="A7F3-0042" role="img" aria-label="Audit number A7F3-0042"></span>
          </div>
        </li>
      </ol>
    </div>
  </div>
</section>

<section class="section shelf" aria-labelledby="get-h">
  <div class="frame">
    <span class="eyebrow">Free, and with a credit</span>
    <h2 id="get-h" class="h1" style="max-width:15ch">Not a list of complaints. The fix, ready to paste.</h2>
    <div class="cols-3" style="margin-top:var(--s7)">
      <article class="stack"><span class="pill pill--paid">1 credit</span><h3>New words</h3>
        <div class="swap" style="border:0;padding:0"><p class="swap__old">If a pair ever lets you down, we want to hear about it.</p><p class="swap__new">Get a hole in the first year and we send you a new pair. Keep the old one.</p></div>
        <p>Headlines, product texts and buttons, rewritten from what is true about the shop. It never makes up a promise.</p></article>
      <article class="stack"><span class="pill pill--paid">1 credit</span><h3>Buyer doubts</h3>
        <ul class="doubts" role="list"><li class="doubt doubt--high"><p class="doubt__q">I wear a US 9. Which size is that?</p><div class="doubt__a"><p><span class="pill pill--high">Not answered</span></p></div></li><li class="doubt doubt--good"><p class="doubt__q">Do the colours fade?</p><div class="doubt__a"><p><span class="pill pill--good">Answered</span></p></div></li></ul>
        <p>What people ask themselves before they pay, whether the shop answers, and the line to add if it does not.</p></article>
      <article class="stack"><span class="pill pill--good">Always</span><h3>Proof for every claim</h3>
        <dl class="proof card card--flat"><div><dt>Looked for</dt><dd><span class="term">deliver</span><span class="term">shipping</span><span class="term">postage</span></dd></div><div><dt>Result</dt><dd>Not found on any of the 10 pages read</dd></div></dl>
        <p>AI can be wrong. So a program looks up every quote and searches for everything said to be missing. What does not hold is left out.</p></article>
    </div>
  </div>
</section>

<section class="section shelf" aria-labelledby="demo-h">
  <div class="frame">
    <span class="eyebrow">Three invented shops, each with something else wrong</span>
    <h2 id="demo-h" class="h1">Read a finished audit</h2>
    <ul class="rows" role="list" style="margin-top:var(--s6)">
      <li><a class="rows__item" href="report.html"><div><p class="rows__title">Motley &amp; Stripe</p><p class="rows__meta"><span>Socks with opinions</span><span class="pill pill--high">3 to fix first</span></p></div><span class="score score--mid score--small"><b>54</b></span></a></li>
      <li><a class="rows__item" href="report.html"><div><p class="rows__title">Tallow &amp; Wick</p><p class="rows__meta"><span>Candles, slow pages</span><span class="pill pill--high">5 to fix first</span></p></div><span class="score score--low score--small"><b>38</b></span></a></li>
      <li><a class="rows__item" href="report.html"><div><p class="rows__title">Fernhouse Supply</p><p class="rows__meta"><span>Plants by post</span><span class="pill pill--mid">2 worth doing</span></p></div><span class="score score--good score--small"><b>81</b></span></a></li>
    </ul>
  </div>
</section>

<section class="section ink-band" aria-labelledby="vs-h">
  <div class="frame">
    <div class="duel">
      <div class="side side--a"><p class="side__name">Your shop</p><p class="lead">Where you are ahead, mark by mark.</p></div>
      <p class="duel__vs" aria-hidden="true">vs</p>
      <div class="side side--b"><p class="side__name">Theirs</p><p class="lead">What they do that is worth copying.</p></div>
    </div>
    <div class="row row--between" style="margin-top:var(--s7)"><h2 id="vs-h" style="margin:0">Put it next to a competitor</h2><a class="btn btn--hot btn--big" href="#">Compare two shops <span class="btn__arrow" aria-hidden="true"></span></a></div>
  </div>
</section>

<section class="section" aria-labelledby="faq-h">
  <div class="frame grid">
    <div class="span-4"><span class="eyebrow">Before you paste a link</span><h2 id="faq-h">Fair questions</h2></div>
    <div class="faq span-8">
      <details open><summary>What does it cost?</summary><p>Checking a shop is free, three shops a day: you get the score and the three most useful fixes in full. One credit opens one shop completely. Credits do not run out.</p></details>
      <details><summary>Does it change anything in my shop?</summary><p>No. It reads public pages the way a visitor does. It never logs in, never buys, never writes.</p></details>
      <details><summary>Does it only work with Shopify?</summary><p>It is made for Shopify and knows its themes, but the checks work on most online shops.</p></details>
      <details><summary>Can the AI be wrong?</summary><p>Yes, which is why nothing it says is shown unchecked. Every quote is looked up on the page, and every “this is missing” is searched for on all the pages read.</p></details>
    </div>
  </div>
</section>`);

/* ---------------------------------------------------------------- report */
const fixes = [
  { n: 1, m: 3, lvl: 'high', level: 'Fix first', t: 'Nobody can tell what delivery costs or how long it takes', meta: 'Product page · about an hour', said: 'The product page does not mention delivery. Neither does any other page that was read, and there is no delivery page linked at the bottom of the shop.', why: 'On a $14 pair of socks, delivery can be a third of the bill. People who cannot see it assume the worst, or go to the checkout only to find out, and leave from there.', todo: 'Put one line under the Add to cart button with the price and the days: Delivery <span class="gap">[price]</span>, arrives in <span class="gap">[number]</span> days. Then write a short delivery page and link it at the bottom of every page.', proof: '<div><dt>Looked for</dt><dd><span class="term">deliver</span><span class="term">shipping</span><span class="term">postage</span><br>Not found on any of the 10 pages read</dd></div><div><dt>Order</dt><dd class="formula">impact 9 × reach 1.0 × confidence 0.9 × extent 1.0 = 8.1</dd></div>' },
  { n: 2, m: 1, lvl: 'high', level: 'Fix first', t: 'You never see the socks on a foot', meta: 'Product page · a photo shoot', said: 'All three product pictures show the socks lying flat on a coloured ground.', why: 'Socks are bought for how they look with shoes and trousers. Without a worn picture people cannot judge the length or how loud the stripes are.', todo: 'Add one picture of them worn, with ordinary shoes, as the second picture.', proof: '<div><dt>Seen</dt><dd>3 pictures, 0 with a person</dd></div>' },
  { n: 3, m: 4, lvl: 'high', level: 'Fix first', t: 'You cannot choose the three pairs in the gift box', meta: 'Product page · a day with the studio', said: 'The gift box says “picked by us”. A gift is the one time people want to choose.', why: 'A box at $36 is your highest price. People buying for someone else will not risk a pattern they have not seen.', todo: 'Let people pick three pairs. The bundle builder section in the studio does this.', proof: '<div><dt>Quote</dt><dd><blockquote class="quote">Three pairs, picked by us, in a box worth keeping.</blockquote></dd></div>' },
  { n: 4, m: 2, lvl: 'mid', level: 'Worth doing', t: 'Prices are in dollars, sizes are European', meta: 'Product page · minutes', said: 'The sizes are 36–38, 39–42 and 43–47. The price is in dollars.', why: 'A shopper in the US has to leave the page to convert a size. Some do not come back.', todo: 'Write both on the buttons: <b>M · US 7–9 · EU 39–42</b>.', proof: '<div><dt>Seen</dt><dd>3 size buttons, none with a US size</dd></div>' },
  { n: 5, m: 5, lvl: 'mid', level: 'Worth doing', t: '“Loved by thousands” has nothing behind it', meta: 'Product page · an afternoon', said: 'Five stars and “Loved by thousands” sit under the price. There are no reviews on the page and no count.', why: 'A rating without reviews reads as decoration. It costs trust instead of adding it.', todo: 'Show the number and three real reviews, or remove the stars until you can.', proof: '<div><dt>Looked for</dt><dd><span class="term">review</span><span class="term">rating</span><br>Not found on the product page</dd></div>' },
];
const tab = (id, text, count, on) => `<button role="tab" id="t-${id}" aria-controls="p-${id}" aria-selected="${on ? 'true' : 'false'}"${on ? '' : ' tabindex="-1"'}>${text}${count ? ` <span class="count">${count}</span>` : ''}</button>`;
page('report.html', 'Audit of Motley & Stripe', 'An example audit: the score, the problems marked on the shop’s own page, and the fix for each.', 'audit', `
<div class="frame">
  <header class="report-head">
    <div>
      <ol class="crumb" role="list"><li><a href="home.html">Audits</a></li><li>motleyandstripe.example</li></ol>
      <h1>Motley &amp; Stripe</h1>
      <p class="verdict">A likeable shop that hides the three things a buyer checks last: what delivery costs, which size to take, and what is in the gift box.</p>
      <ul class="report-head__meta" role="list"><li>Audit A7F3-0042</li><li>10 pages read</li><li>23 Dec 2026, 09:14</li><li><span class="pill pill--paid">Opened with 1 credit</span></li></ul>
    </div>
    <div class="report-head__score">
      <div class="score score--mid" role="img" aria-label="Score: 54 out of 100" data-fx="slap"><b data-count="54">54</b><small>out of 100</small></div>
      <div class="receipt" style="min-width:260px">
        <dl class="lines">
          ${[['First look', 7], ['Product page', 5], ['Trust', 4], ['Words', 6], ['Speed', 6], ['Checkout path', 3]].map(([k, v]) => `<div><dt>${k}</dt><dd><span class="blocks${v < 5 ? ' blocks--low' : ''}" style="--v:${v}" role="img" aria-label="${v} out of 10"></span></dd></div>`).join('')}
        </dl>
      </div>
    </div>
  </header>

  <div class="tabs" role="tablist" aria-label="Parts of the audit">
    ${tab('fix', 'What to fix', 9, true)}${tab('words', 'New words', 5)}${tab('doubts', 'Doubts', 8)}${tab('tests', 'Tests', 2)}${tab('measured', 'Measured', 11)}${tab('ask', 'Ask')}
  </div>

  <section class="report" id="p-fix" role="tabpanel" aria-labelledby="t-fix">
    <figure class="shot shot--phone">
      <div class="shot__tools">
        <div class="seg" role="group" aria-label="Page"><button aria-pressed="false">Home</button><button aria-pressed="true">Product</button><button aria-pressed="false">Cart</button></div>
        <div class="seg" role="group" aria-label="Screen"><button aria-pressed="true">Phone</button><button aria-pressed="false">Desktop</button></div>
      </div>
      <div class="shot__view" id="view"><div class="shot__page">
        <img src="${SHOT}" width="585" height="2538" alt="The product page of Motley &amp; Stripe on a phone.">
        ${fixes.map((f, i) => `<button class="mark" style="${pos(f.m, f.m === 5 ? '--w:62;' : '')}" aria-pressed="${i === 0}" data-n="${f.n}"><span class="sr">Problem ${f.n}: ${f.t}</span><span class="n n--peel${f.lvl === 'mid' ? ' n--mid' : ''}" aria-hidden="true">${f.n}</span><span class="mark__label" aria-hidden="true">${f.t}</span></button>`).join('\n        ')}
      </div></div>
      <figcaption class="shot__foot"><span>Product page · phone</span><span>5 marks here</span></figcaption>
    </figure>
    <div>
      <h2>9 things to fix, most costly first</h2>
      <ol class="fixes" role="list">
        ${fixes.map((f, i) => `<li><details class="fix${f.lvl === 'mid' ? ' fix--mid' : ''}" id="fix-${f.n}" name="fix"${i === 0 ? ' open' : ''}>
          <summary><span class="n${f.lvl === 'mid' ? ' n--mid' : ''}" aria-hidden="true">${f.n}</span><div><h3 class="fix__title">${f.t}</h3><p class="fix__meta"><span class="pill pill--${f.lvl}">${f.level}</span><span>${f.meta}</span></p></div></summary>
          <div class="fix__body"><p class="fix__said">${f.said}</p><p>${f.why}</p><div class="todo"><p class="todo__h">What to do</p><p>${f.todo}</p></div><dl class="proof">${f.proof}</dl><div class="row"><button class="btn btn--small">Build the fix in the studio</button><button class="btn btn--quiet btn--small">Copy for a colleague</button></div></div>
        </details></li>`).join('\n        ')}
      </ol>
      <p class="note" style="margin-top:var(--s4)">4 more are on the home page and the cart. Choose a page above the screenshot.</p>
    </div>
  </section>

  <section class="section--tight" id="p-words" role="tabpanel" aria-labelledby="t-words" hidden>
    <h2>5 texts, rewritten from what is true about the shop</h2>
    <div class="swap"><span class="swap__where">Product page · under the description</span><p class="swap__old">If a pair ever lets you down, we want to hear about it.</p><p class="swap__new">Get a hole in the first year and we send you a new pair. Keep the old one.</p><p class="swap__why">The promise is already on your About page. Here it is where the buying happens.</p><div class="row"><button class="btn btn--small">Copy</button></div></div>
    <div class="swap"><span class="swap__where">Product page · gift box</span><p class="swap__old">Three pairs, picked by us, in a box worth keeping.</p><p class="swap__new">Pick any three pairs. They arrive in a box worth keeping, for $36 instead of $42.</p><p class="warn">$42 is three pairs at $14. Check it before you paste it.</p><div class="row"><button class="btn btn--small">Copy</button></div></div>
    <div class="swap"><span class="swap__where">Product page · under the button</span><p class="swap__old">Made in small runs. When a colour is gone, it is gone.</p><p class="swap__new">Delivery <span class="gap">[price]</span>, with you in <span class="gap">[number]</span> days. Free returns for 30 days.</p><p class="warn">Two gaps only you can fill. Nothing was made up for them.</p><div class="row"><button class="btn btn--small">Copy</button></div></div>
  </section>

  <section class="section--tight" id="p-doubts" role="tabpanel" aria-labelledby="t-doubts" hidden>
    <h2>8 things a buyer asks before paying</h2>
    <ul class="doubts" role="list">
      <li class="doubt doubt--high"><p class="doubt__q">I wear a US 9. Which size is that?</p><div class="doubt__a"><p><span class="pill pill--high">Not answered</span></p><p>No page gives US sizes. Add them to the size buttons.</p></div></li>
      <li class="doubt doubt--mid"><p class="doubt__q">Will they wear out like cheap ones?</p><div class="doubt__a"><p><span class="pill pill--mid">Hard to find</span></p><p>Answered on the About page: <q>a new pair if you get a hole in the first year</q>. Move it under the button.</p></div></li>
      <li class="doubt doubt--good"><p class="doubt__q">Do the colours fade?</p><div class="doubt__a"><p><span class="pill pill--good">Answered</span></p><p>On the product page: <q>dyed before knitting, wash at 40</q>.</p></div></li>
    </ul>
  </section>

  <section class="section--tight" id="p-tests" role="tabpanel" aria-labelledby="t-tests" hidden>
    <h2>2 ideas worth testing instead of guessing</h2>
    <ul class="rows" role="list">
      <li><a class="rows__item" href="#"><div><p class="rows__title">Delivery line under the button</p><p class="rows__meta"><span>A: nothing · B: “Delivery $4, 3 days”</span><span class="pill pill--info">About 3 weeks</span></p></div><span class="btn btn--small">Plan it</span></a></li>
      <li><a class="rows__item" href="#"><div><p class="rows__title">Pick your own gift box</p><p class="rows__meta"><span>A: picked by us · B: bundle builder</span><span class="pill pill--info">About 5 weeks</span></p></div><span class="btn btn--small">Plan it</span></a></li>
    </ul>
  </section>

  <section class="section--tight" id="p-measured" role="tabpanel" aria-labelledby="t-measured" hidden>
    <h2>Measured on a mid-priced phone</h2>
    <dl class="measures">
      <div class="is-bad"><dt>Main picture shows after</dt><dd>4.1<small>s</small></dd></div>
      <div class="is-ok"><dt>Page jumps while loading</dt><dd>0.02</dd></div>
      <div class="is-mid"><dt>Page weight</dt><dd>2.4<small>MB</small></dd></div>
      <div class="is-ok"><dt>Checks passed</dt><dd>29<small>of 38</small></dd></div>
    </dl>
    <div class="cols-2">
      <figure class="card"><figcaption class="eyebrow">Score, checked again every week</figcaption>
        <ul class="legend" role="list"><li><i></i>Motley &amp; Stripe</li><li><i class="k2"></i>Shops like it</li></ul>
        <svg class="chart" viewBox="0 0 480 220" role="img" aria-label="Line chart. The score went from 41 in November to 54 now. Shops like it stay near 60."><g class="rule">${[40, 90, 140].map((y) => `<line x1="34" x2="470" y1="${y}" y2="${y}"/>`).join('')}</g><text x="4" y="44">80</text><text x="4" y="94">60</text><text x="4" y="144">40</text><line class="axis" x1="34" x2="470" y1="190" y2="190"/>${['Nov 4', 'Nov 18', 'Dec 2', 'Dec 16', 'Dec 23'].map((t, i) => `<text x="${40 + i * 104}" y="208">${t}</text>`).join('')}<polyline class="s2" points="40,92 144,90 248,88 352,89 456,88"/><polyline class="s1" points="40,138 144,135 248,122 352,112 456,105"/>${[[40, 138], [144, 135], [248, 122], [352, 112], [456, 105]].map(([x, y]) => `<circle class="f1 dot" cx="${x}" cy="${y}" r="5"/>`).join('')}</svg></figure>
      <div class="scroll"><table class="table table--stack"><caption>Slowest things on the product page</caption><thead><tr><th>What</th><th class="num-col">Size</th><th class="num-col">Could be</th></tr></thead><tbody>
        <tr><th>liquorice-hero.png</th><td class="num-col" data-label="Size">1.6 MB</td><td class="num-col" data-label="Could be">140 KB</td></tr>
        <tr><th>reviews-widget.js</th><td class="num-col" data-label="Size">310 KB</td><td class="num-col" data-label="Could be">Not loaded here</td></tr>
        <tr><th>fonts, 5 files</th><td class="num-col" data-label="Size">280 KB</td><td class="num-col" data-label="Could be">90 KB</td></tr>
      </tbody></table></div>
    </div>
  </section>

  <section class="section--tight" id="p-ask" role="tabpanel" aria-labelledby="t-ask" hidden>
    <h2>Ask about this shop</h2>
    <p class="left">17 of 20 questions left for this shop</p>
    <div class="chat" style="margin-block:var(--s4)">
      <div class="chat__msg chat__msg--me"><p>Which one fix would you do today?</p></div>
      <div class="chat__msg"><p>The delivery line under the button. It takes an hour, it is on every product page, and it removes the reason people go to the checkout just to look.</p></div>
    </div>
    <ul class="chips" role="list"><li><button class="chip">Write the delivery page for me</button></li><li><button class="chip">What would a size chart say?</button></li></ul>
    <form class="chat__form" onsubmit="return false"><label class="sr" for="q">Your question</label><input id="q" placeholder="Ask about this shop"><button class="btn">Ask</button></form>
  </section>
</div>`, `<script>
// Prototype only: in the app this is React state.
const tabs = [...document.querySelectorAll('[role=tab]')];
const pick = (t) => { tabs.forEach((x) => { const on = x === t; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; document.getElementById(x.getAttribute('aria-controls')).hidden = !on; }); };
tabs.forEach((t, i) => { t.addEventListener('click', () => pick(t)); t.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; n.focus(); pick(n); } }); });
const marks = [...document.querySelectorAll('.mark')], view = document.getElementById('view');
const show = (n, scrollShot) => { marks.forEach((m) => { const on = m.dataset.n === String(n); m.setAttribute('aria-pressed', on); if (on && scrollShot) view.scrollTo({ top: m.offsetTop - view.clientHeight / 3, behavior: 'smooth' }); }); };
marks.forEach((m) => m.addEventListener('click', () => { const d = document.getElementById('fix-' + m.dataset.n); d.open = true; show(m.dataset.n, false); if (matchMedia('(min-width: 1000px)').matches) d.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }));
document.querySelectorAll('.fix').forEach((d) => d.addEventListener('toggle', () => { if (d.open) show(d.id.slice(4), true); }));
show(1, true);
</script>`);

/* ----------------------------------------------------------------- plans */
const plan = (i, cls, name, price, per, gets, cta, flag = '') => `<li class="plan${cls}" style="--i:${i}"><div class="plan__card"><div class="plan__body">${flag}<h2 class="plan__name">${name}</h2><p class="plan__price"><sup>$</sup>${price}</p><p class="plan__per">${per}</p><ul class="plan__gets">${gets.map((g) => `<li>${g}</li>`).join('')}</ul>${cta}<span class="barcode" data-barcode="${name}-${price}" aria-hidden="true"></span></div></div></li>`;
page('plans.html', 'Plans', 'Checking a shop is free. One credit opens one shop: every fix and an AI audit. Credits do not run out.', 'plans', `
<div class="frame">
  <header class="opener" style="border:0">
    <span class="eyebrow">Plans · prices on this page are invented</span>
    <h1>Start free. Open a shop when it matters.</h1>
    <p class="lead">The free checks score a shop and show its biggest problems. One credit opens one shop: every fix, and an audit with new words.</p>
  </header>
  <ul class="rail" role="list" style="--tags:3">
    ${plan(0, '', 'Free', '0', 'No account needed', ['3 shops checked a day', 'A score out of 100 for each', 'The 3 most useful fixes in full'], '<a class="btn btn--quiet btn--wide" href="home.html#url">Check a shop</a>')}
    ${plan(1, ' plan--pick', 'Starter', '19', 'One payment · $3.80 a shop', ['5 shops opened', 'Every fix from the 38 checks', 'AI audit: new words and buyer doubts', '20 questions for each shop', 'Before and after, when you check again'], '<button class="btn btn--wide">Buy Starter</button>', '<span class="sticker sticker--hot plan__flag" style="--tilt:7deg"><b>Most shops</b></span>')}
    ${plan(2, '', 'Agency', '79', 'One payment · $3.16 a shop', ['Everything in Starter', '25 shops opened', 'Section studio and A/B tests', '10 shops checked again every week', 'Client workspaces and branded reports'], '<button class="btn btn--wide">Buy Agency</button>')}
  </ul>
  <p class="note" style="margin-top:var(--s5)">You pay on the payment company’s page. Your card number never comes here. Credits do not run out.</p>
</div>

<section class="section" aria-labelledby="wallet-h">
  <div class="frame grid">
    <div class="span-5">
      <span class="eyebrow">Your credits</span><h2 id="wallet-h">What you have</h2>
      <div class="receipt" data-fx="print">
        <p class="receipt__title">Wallet</p><p class="receipt__center">Code ends in ··7QK2</p><hr>
        <dl class="lines"><div><dt>Starter, 4 Dec 2026</dt><dd>+5</dd></div><div><dt>Motley &amp; Stripe</dt><dd>−1</dd></div><div><dt>Tallow &amp; Wick</dt><dd>−1</dd></div></dl><hr>
        <p class="receipt__total"><span>Left</span><span>3</span></p><hr>
        <p class="receipt__center">Studio and tests until 4 Dec 2027</p>
        <span class="barcode" data-barcode="WALLET-7QK2" role="img" aria-label="A barcode, for decoration"></span>
      </div>
      <p style="margin-top:var(--s5)"><span class="stamp" data-fx="stamp">Paid</span></p>
    </div>
    <div class="span-7">
      <span class="eyebrow">Side by side</span><h2>What each one opens</h2>
      <div class="scroll"><table class="table table--compare">
        <thead><tr><th>You get</th><th>Free</th><th>Starter</th><th>Agency</th></tr></thead>
        <tbody>
          ${[['Score out of 100', 1, 1, 1], ['Top 3 fixes', 1, 1, 1], ['Every fix, with proof', 0, 1, 1], ['New words and buyer doubts', 0, 1, 1], ['Questions about a shop', 0, 1, 1], ['Section studio', 0, 0, 1], ['A/B tests', 0, 0, 1], ['Weekly re-checks, score history', 0, 0, 1], ['Client workspaces and reports', 0, 0, 1]].map(([t, ...v]) => `<tr><th>${t}</th>${v.map((x) => `<td><span class="${x ? 'yes' : 'no'}" role="img" aria-label="${x ? 'Yes' : 'No'}"></span></td>`).join('')}</tr>`).join('\n          ')}
          <tr><th>Shops opened</th><td>0</td><td>5</td><td>25</td></tr>
        </tbody>
      </table></div>
    </div>
  </div>
</section>

<section class="section shelf" aria-labelledby="how-h">
  <div class="frame grid">
    <div class="span-5"><span class="eyebrow">No subscription</span><h2 id="how-h">How a credit works</h2><p class="lead">A credit is one shop, opened for good. Check it again as often as you like.</p></div>
    <ol class="steps span-7">
      <li><div><h3 class="h4">Check a shop free</h3><p>You see the score and the three fixes that matter most.</p></div></li>
      <li><div><h3 class="h4">Open it with a credit</h3><p>Every fix appears, and the shop is read again for words and doubts. That takes about a minute.</p></div></li>
      <li><div><h3 class="h4">Keep it</h3><p>The audit stays open. If the audit fails on our side, the credit comes back by itself.</p></div></li>
    </ol>
  </div>
</section>

<section class="section shelf" aria-labelledby="pfaq-h">
  <div class="frame grid">
    <div class="span-4"><h2 id="pfaq-h">About paying</h2></div>
    <div class="faq span-8">
      <details open><summary>Do credits run out?</summary><p>No. The studio, tests and weekly checks that come with a pack last a year from your last purchase.</p></details>
      <details><summary>Can I get my money back?</summary><p>Yes, for credits you have not used, within 14 days.</p></details>
      <details><summary>I have an access code</summary><p>Enter it here and its credits are yours on this browser.</p><form class="row" onsubmit="return false"><label class="sr" for="code">Access code</label><input id="code" style="max-width:260px" placeholder="XXXX-XXXX-XXXX" autocomplete="off"><button class="btn">Use the code</button></form></details>
    </div>
  </div>
</section>`);

/* ------------------------------------------------------------------ text */
page('text.html', 'How we read a shop', 'What is read, what is kept and what is never done when a shop is checked.', '', `
<div class="readbar" aria-hidden="true"></div>
<div class="frame">
  <header class="opener">
    <ol class="crumb" role="list"><li><a href="home.html">Start</a></li><li>Small print</li></ol>
    <h1>How we read a shop</h1>
    <p class="lead">What is read, what is kept, and what is never done. Short enough to read in three minutes.</p>
    <p class="micro soft" style="margin-top:var(--s4)">Last changed 23 December 2026 · an invented text for the prototype</p>
  </header>
  <div class="grid" style="padding-block:var(--s7) var(--s9)">
    <aside class="span-4">
      <nav class="toc receipt" aria-label="On this page" style="position:sticky;top:96px">
        <p class="receipt__title">Contents</p><hr>
        <ol><li><a href="#what">What is read</a></li><li><a href="#never">What is never done</a></li><li><a href="#kept">What is kept</a></li><li><a href="#ai">Where AI comes in</a></li><li><a href="#you">What you can ask for</a></li></ol><hr>
        <p class="receipt__center">5 parts · 3 minutes</p>
      </nav>
    </aside>
    <article class="prose span-8">
      <h2 id="what"><span class="micro">Part 01</span>What is read</h2>
      <p>When you paste a link, up to 21 public pages of that shop are opened: the home page, collections, products, the cart, and the delivery, returns and contact pages a buyer looks for. Each one is opened in a browser set to the size of a phone, and again at desktop size.</p>
      <p>The shop’s <code>robots.txt</code> is read first and obeyed. Pages it closes to robots are not opened.</p>
      <blockquote><p>It sees what a stranger with a phone sees. Nothing more.</p></blockquote>
      <h2 id="never"><span class="micro">Part 02</span>What is never done</h2>
      <ul><li>Nothing is bought, and no form is sent.</li><li>Nobody logs in, even if you offer a password.</li><li>Nothing in the shop is changed. The fixes are for you to make.</li></ul>
      <h2 id="kept"><span class="micro">Part 03</span>What is kept</h2>
      <p>The texts and screenshots of the pages read, the measurements and the audit. They are kept so that you can open the audit again and compare it with the next one.</p>
      <div class="scroll"><table class="table table--stack"><thead><tr><th>What</th><th>How long</th><th>Why</th></tr></thead><tbody>
        <tr><th>Screenshots</th><td data-label="How long">90 days</td><td data-label="Why">To show the marks</td></tr>
        <tr><th>The audit</th><td data-label="How long">Until you delete it</td><td data-label="Why">Before and after</td></tr>
        <tr><th>Your link, without a name</th><td data-label="How long">24 hours</td><td data-label="Why">To count the free checks</td></tr>
      </tbody></table></div>
      <h2 id="ai"><span class="micro">Part 04</span>Where AI comes in</h2>
      <p>The built-in checks are ordinary programs. The audit with new words is written by an AI model that gets the page texts and screenshots, and nothing about you.</p>
      <h3>It is checked before you see it</h3>
      <p>A quote has to be on the page. If something is said to be missing, it is searched for on every page read. What does not hold is left out, and listed as left out.</p>
      <div class="code"><header><span>What a check looks like</span></header><pre><code><span class="c">// “The shop never mentions delivery”</span>
<span class="k">search</span>(<span class="s">'deliver'</span>, <span class="s">'shipping'</span>, <span class="s">'postage'</span>)
  <span class="v">pages</span>: 10   <span class="v">found</span>: 0   <span class="c">// the claim holds</span></code></pre></div>
      <h2 id="you"><span class="micro">Part 05</span>What you can ask for</h2>
      <p>Delete an audit and its screenshots go with it. If the shop is yours and you do not want it read, write to us and it will not be opened again.</p>
      <p><a class="btn" href="home.html">Check a shop <span class="btn__arrow" aria-hidden="true"></span></a></p>
    </article>
  </div>
</div>`);

writeFileSync(resolve(here, '../index.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Prototypes | ${NAME}</title><link rel="stylesheet" href="../../src/web/design/index.css"><main class="frame section"><h1>Prototypes</h1><ul class="rows" role="list" style="margin-top:var(--s6)">${[['home.html', 'Home'], ['report.html', 'Audit report, unlocked'], ['plans.html', 'Plans'], ['text.html', 'A text page']].map(([h, t]) => `<li><a class="rows__item" href="${h}"><p class="rows__title">${t}</p></a></li>`).join('')}</ul></main></html>\n`);
console.log('built for', NAME);
