# Design: Price Gun

The product's name is not final. Everything here takes it from `BRAND` in `src/brand.ts`; this document calls it "the product".

## The idea

**The shop is the goods, and we label it.** A shop owner knows three paper things by heart: the sticker from a price gun, the receipt, and the swing tag. The whole interface is made of those three and nothing else. What we say about a shop is a **sticker** stuck on the shop's own screenshot, a little crooked, with a number on it. What it adds up to is a **receipt**: narrow, monospaced, torn at both ends, with a barcode. What we sell hangs on a rail as **tags** on strings. Around them is plain paper and very large shop-window lettering. There are no glass cards, no gradients, no illustrations of people, no purple: only paper, ink, and three sticker colours that each mean one thing.

One test for every screen: *could this be printed, cut out and stuck on a shop window?* If not, it does not belong.

## Files

| File | What is in it |
| --- | --- |
| `src/web/design/index.css` | Imports everything below. Import this once. |
| `fonts.css`, `fonts/` | Two variable fonts, self-hosted, SIL OFL 1.1 (licences next to them). |
| `tokens.css` | Every colour, size, space and timing as a custom property. Light, and dark. |
| `base.css` | Reset, type, links, layout helpers. |
| `components.css` | Stickers, pills, buttons, fields, tabs, cards, receipts, tables, score, plan tags, dialog, toast, tooltip, skeletons, code, charts, the bar and the footer. |
| `screens.css` | The screenshot viewer and everything that belongs to one kind of screen. Print rules. |
| `motion.css`, `fx.js` | The three movements and the script that starts them. |
| `public/brand/` | Logo, icons, manifest, share picture, the drawn shop page. |
| `design/prototype/` | Four working pages and the tools that prove them. |

## Type

Two families, two files, 64 KB together.

- **Big Shoulders Display** (variable, 100–900): shop-window lettering. Always capitals, weight 800 or 900, line height 0.8–0.96. Used for headings, numbers, buttons, tabs, navigation. Never below 17 px, and never for a sentence someone has to read twice.
- **Instrument Sans** (variable, 400–700): everything that is read. 17 px body, line height 1.55, at most 66 characters a line.
- **System monospace** (no file): the machine's voice. Receipts, dates, audit numbers, labels above fields, table heads. Capitals with wide spacing at 12 px (`.micro`, `.eyebrow`), or ordinary case at 14 px inside a receipt.

| Token | Size | Use |
| --- | --- | --- |
| `--t-poster` | 64 → 240 px | One per page at most: the home headline, an error number |
| `--t-1` | 44 → 100 px | `h1`, section titles on the home page (`.h1`) |
| `--t-2` | 34 → 56 px | `h2` |
| `--t-3` | 24 → 32 px | `h3`, titles of fixes |
| `--t-4` | 19 px | `h4`, in the text face, not capitals |
| `--t-lead` | 18 → 21 px | The sentence under a title |
| `--t-body` | 17 px | Reading |
| `--t-small` | 15 px | Notes, table cells |
| `--t-micro` | 12 px | Monospace labels |

A heading that is a real sentence of data (a fix title, a shop name) may be long; it wraps with `text-wrap: balance`. If a heading would need more than four lines at 390 px, it is body text, not a heading.

## Colour

Paper and ink, plus three sticker colours with fixed meanings. Measured with `node design/prototype/tools/contrast.mjs` (WCAG 2.x contrast; AA needs 4.5 for text, 3 for large text and for the edges of controls).

| Token | Light | Dark | Meaning |
| --- | --- | --- | --- |
| `--paper` | `#f2f1ea` | `#121210` | The page |
| `--sheet` | `#ffffff` | `#1d1d1a` | Paper lying on the page: cards, receipts, fields |
| `--wash` | `#e6e4da` | `#2a2a26` | A quiet fill |
| `--ink` | `#121210` | `#f2f1ea` | Text, rules, edges |
| `--ink-2` | `#4b4a43` | `#b9b8ad` | Second-rank text |
| `--hair` | `#8a887c` | `#85847a` | Dashed rules, dots |
| `--faint` | `#d5d3c8` | `#3b3b36` | Rules that only divide (never the edge of a control) |
| `--hot` | `#f5450f` | same | Sticker: costs sales, fix first. Also the one call to action |
| `--sun` | `#ffe227` | same | Sticker: worth doing; "what to do"; the chosen thing |
| `--mint` | `#4fe0a0` | same | Sticker: fine, answered, fixed |
| `--sky` | `#9fd6ff` | same | Sticker: neutral information |
| `--on-tag` | `#121210` | same | Text on any sticker, in both themes |
| `--hot-ink` / `--sun-ink` / `--mint-ink` | `#ad2405` / `#6b5200` / `#0a6638` | `#ff9273` / `#ffe227` / `#4fe0a0` | The same meanings as text on paper |
| `--stamp` | `#1a34d1` | `#a9b8ff` | Links, focus, the rubber stamp |

Measured pairs (light / dark):

| Pair | Light | Dark |
| --- | --- | --- |
| ink on paper / sheet / wash | 16.6 / 18.8 / 14.7 | 16.6 / 14.9 / 12.7 |
| ink-2 on paper / sheet / wash | 7.9 / 8.9 / 7.0 | 9.4 / 8.5 / 7.2 |
| stamp (links) on paper / sheet / wash | 7.6 / 8.6 / 6.7 | 9.8 / 8.8 / 7.5 |
| hot-ink on paper / sheet / wash | 6.1 / 6.9 / 5.4 | 8.6 / 7.7 / 6.6 |
| sun-ink on paper / sheet | 6.6 / 7.4 | 14.4 / 13.0 |
| mint-ink on paper / sheet | 6.2 / 7.1 | 11.2 / 10.1 |
| on-tag on hot / sun / mint / sky | 5.1 / 14.4 / 11.2 / 12.1 | same |
| hair (rules) on paper / sheet | 3.2 / 3.6 | 5.0 / 4.5 |
| hot as a shape on paper / sheet | 3.2 / 3.7 | 5.1 / 4.6 |

Rules that follow from the numbers:

- Text on a sticker is always `--on-tag`. **Never white on hot** (2.9:1).
- Hot, sun and mint are fills. As text on paper use the `-ink` versions.
- Colour never carries meaning alone: every level has its word ("Fix first", "Worth doing", "Answered") and its own small shape in the pill (triangle, dot, tick).
- Inside a sticker, `--ink`, `--ink-2`, `--stamp` and `--focus` are reset to dark automatically (`.sticker`, `.pill`, `.n`, `.todo`, `.plan--pick`, or add `.on-tag`). Do not set text colours by hand there.

### Charts

At most five series, in this order, on `--sheet`. Checked for contrast against the ground (3:1) and for separation under protanopia, deuteranopia and tritanopia (smallest difference between any two, in OKLab × 100; 10 is our floor).

| | Light | Dark |
| --- | --- | --- |
| `--c1` … `--c5` | `#121210` `#1a34d1` `#f5450f` `#8a0f4f` `#6c7cf5` | `#f2f1ea` `#5f78ff` `#ff5a2a` `#2fc7a0` `#e0c400` |
| Contrast on the ground | 18.8, 8.6, 3.7, 9.3, 3.6 | 14.9, 4.5, 5.4, 7.9, 9.7 |
| Closest pair: normal / protan / deutan / tritan | 20.6 / 15.7 / 16.4 / 16.0 | 19.6 / 12.9 / 13.1 / 14.0 |

Series 4 and 5 are also dashed and dotted (`.s4`, `.s5`), so a chart survives a grey printer. Your shop is always series 1 (ink); the thing it is compared with is series 2. In a two-shop comparison A is `--c2` and B is `--c3`. More than five series is a table.

### Dark

Light is the product. Dark ("after hours") is opt-in with `data-theme="dark"` on `<html>`; the system does not follow the device setting by itself, because screenshots of shops are mostly light and the owner should choose. A dark **band** inside a light page is `.ink-band` (the footer, the compare teaser). Stickers, screenshots and code blocks look the same in both. The client report is always light paper.

## Space, grid, shape

- **Space** is a 4 px step: `--s1` 4, `--s2` 8, `--s3` 12, `--s4` 16, `--s5` 24, `--s6` 32, `--s7` 48, `--s8` 72, `--s9` 72→144 (between sections).
- **Frame**: `.frame` is the page width (max 1320 px) with a gutter of 16→56 px. `.frame--text` is 760, `.frame--wide` 1680 (studio, sales).
- **Grid**: `.grid` has 12 columns from 720 px (`.span-4` … `.span-8`), one column below. `.cols-2/3/4` for equal parts.
- **Shelf edges**: sections are divided by a 4 px ink rule (`.shelf`), things inside a section by a 2 px dashed rule. Never by a box around everything.
- **Radius**: paper is cut square. `--r-1` 3 px (stickers, buttons, fields), `--r-2` 7 px (the label printer, dialogs, the screenshot frame). The only round things are radio buttons, switches, chips, and speech bubbles for a shopper's question.
- **Height**: three levels and no more. *Flat* (on the paper: 2 px ink edge, no shadow). *Stuck* (`--stuck`: stickers; 1 px contact shadow). *Peeled* (`--peeled`: a sticker under the pointer). Receipts and tags, being loose paper, have one soft drop shadow. A coloured offset (`6px 6px 0`) marks the one thing in focus: the address field, a dialog, an open card under the pointer.
- **Tilt**: only stickers are crooked, between −8° and 8° (`--tilt`). Paper, text and controls are straight.

## Motion

Three verbs. Nothing else moves.

| Verb | What | How |
| --- | --- | --- |
| **Slap** | A sticker lands: score, marks, flags, toasts | 220 ms, from 2× and turned, with overshoot (`--slap`) |
| **Print** | Paper comes out: receipts, an opened fix | Top to bottom in steps (`steps()`), 0.4–0.9 s. No easing: printers do not ease |
| **Swing** | A tag settles on its string; tags lean away from the pointer | 1.5 s damped, once |

Plus two honest indicators: the **scan line** that goes down a screenshot while a shop is being read, and the **reading barcode** across the top of a text page.

- Things are placed in their final state in the HTML. `fx.js` adds `.fx` to `<html>` and only then hides what it will bring in, so with scripts off everything is simply there.
- `prefers-reduced-motion: reduce`: no slap, print, swing, scan or count-up; tags hang straight; scroll stories show every mark at once; smooth scrolling is off. Nothing is lost, because no information is only in a movement.
- Nothing loops except the scan line and the slow turn of the score burst (60 s a turn), and both stop with reduced motion.
- Only `transform`-like properties (`translate`, `rotate`, `scale`), `opacity` and `clip-path` are animated.

Interaction that belongs to the idea:

- **Throwing stickers** (`data-throw="A|B|C"`): a click or tap on the home hero sticks the next shopper's doubt where it landed. Decoration: `aria-hidden`, not focusable, at most 12, never over a control.
- **Scroll story** (`data-story`): the phone stays, the findings scroll by, each one slaps its number on the screenshot and the page inside the phone moves to the place.
- **Peel**: a sticker you can press lifts a corner under the pointer (`.sticker--peel`, `.n--peel`).
- **Mark ↔ fix**: pressing a mark opens its fix; opening a fix scrolls the screenshot to its mark.

## Icons, pictures, voice

- **Icons**: none from a library. The few shapes needed (tick, dash, triangle, plus, arrow, padlock) are cut with `clip-path` in CSS and inherit the text colour. If a new icon is needed, cut it the same way: one solid shape, no outline style, no more than 12 points.
- **Logo**: a price sticker with a peeled corner and a **1** on it: the first thing to fix. `public/brand/logo.svg` (colour), `logo-mono.svg` (follows `currentColor`). The name next to it is live text from `BRAND.name` in the display face. Clear space: half the mark's width. Never on hot.
- **Pictures**: the only pictures are screenshots of shops, shown whole and straight in a dark frame, with our stickers on top. No stock photos, no 3D, no drawn people. Decoration is made of the system itself: barcodes, torn edges, dotted leaders, the burst.
- **Share picture**: `public/brand/og.jpg`, 1200 × 630, made by `design/prototype/tools/make-assets.mjs` from `BRAND`. Run it again after a rename.
- **Voice**: a good shop assistant. Short sentences, the shopper's words, no jargon ("delivery", not "fulfilment"; "leave", not "bounce"). Say what is wrong, why it costs sales, what to do. Numbers before adjectives. Never blame the owner. A machine line (monospace) may be dry and funny: `*** NOTHING WAS BOUGHT OR CHANGED ***`.

## Do, don't

| Do | Don't |
| --- | --- |
| One poster-size line per page | Two display sizes fighting on one screen |
| Put what we say on a sticker, what the shop says on paper | Put body text on hot |
| Number a problem once, and show the same number on the screenshot and in the list | Use colour without the word |
| Tilt stickers | Tilt text, cards, buttons or photos |
| Divide with rules | Box every section in a card |
| Use `--hot` for the single main action of a page | Two hot buttons in view |
| Show the screenshot whole | Crop it into a device mock-up with reflections |
| Print bars where text is locked | Blur real text behind a paywall |
| Receipts for sums and lists of small facts | Receipts for paragraphs |

## Page by page

Every page: `.bar` on top, `<main id="main">`, `.foot.ink-band` at the bottom, one `h1`.

**Home `/`.** `.hero[data-throw][data-pointer]`: the line from `BRAND.line` as `.hero__title` in four spans (two lines wide, three on a phone), two slapped stickers with shopper doubts beside it (wide screens only; they must not cover a word), the lead, and `.ask` (the label printer) with a hot button. Then the scroll story (`.story[data-story]`) with the demo shop's three findings and the receipt that adds them up. Then "what a credit adds" as three real specimens (`.swap`, `.doubts`, `.proof`), each with a `.pill--paid` or "Always" pill. Then finished audits as `.rows` with a small `.score` each. Then the compare teaser in `.ink-band` with `.duel`. Then `.faq` (also good for answer engines: real questions as `summary`, the answer in the first sentence). Past audits of the visitor: `.table.table--stack`.

**Plans `/plans`.** `.opener` with the promise, then `.rail` with one `.plan` per pack hanging from it (`--tags` = their number; `.plan--pick` for the recommended one, with a hot `.plan__flag` sticker). Price as `.plan__price` with the currency in `<sup>`. The wallet is a `.receipt` (purchases and spent credits as `.lines`, what is left as `.receipt__total`, barcode of the code's last signs). Comparison: `.table.table--compare` with `.yes` / `.no` shapes that have an `aria-label`. "How a credit works": `.steps`. Rules and refunds: `.faq`. If buying is closed, the buttons are missing and a `.callout--sun` says why; never a disabled button without a reason.

**Payment done `/plans/done`.** One screen, centred, `.frame--text`. A `.receipt` printing (`data-fx="print"`): pack, credits, date, order number as barcode; a `.stamp.stamp--good.stamp--big` "Paid" that lands after it (`data-fx="stamp"`). Below: the access code in a `.code` block with a copy button, and one hot button "Open a shop". Waiting for the payment: the receipt shows `.skel--line` rows and `.waiting`. Failed or refunded: `.stamp--hot` "Not paid" and what to do.

**Audit report `/i/:id`, unlocked.** `.report-head`: breadcrumb, the shop's name as a poster `h1`, the one-sentence `.verdict`, a monospace meta row; on the right the `.score` burst (slapped, counting up) and a small receipt with the six marks as `.blocks`. Then `.tabs` (aisle signs with `.count` stickers). Under them `.report`: the `.shot` viewer, sticky on wide screens, and the tab's content.
- *What to fix*: `ol.fixes` of `details.fix` (or `.fix.is-open`), each with `.n`, `.fix__title`, `.pill` level, place and effort. Open: `.fix__said` (what was seen), why it costs, `.todo` (yellow, what to do, gaps as `.gap`), `dl.proof` (searched `.term`s, quotes, the ranking `.formula`), then "Build the fix in the studio" and "Copy for a colleague". `.fix--mid` / `.fix--good` change the edge colour.
- *New words*: `.swap` per text: where, the old line struck out, the new line on a sheet with a mint edge, why, a `.warn` when a number needs checking, copy button.
- *Doubts*: `ul.doubts`; the shopper's question is a speech bubble (`.doubt__q`), our answer hangs under it with the level pill.
- *Tests*: `.rows` of ideas with A and B in one line, duration as `.pill--info`, "Plan it".
- *Measured*: `dl.measures` (four big numbers with a coloured foot), then charts in `.card` and tables.
- *Ask*: `.chat`; your question is ink, the answer is a sheet; `.chips` for suggested questions; `.left` says how many are left; `.chat__form` sticks to the bottom.

**Audit report, locked (free).** Same head, score and viewer. The three free fixes are full `.fix` items. Fixes 4 and up are visible as titles with their level, with `.locked` instead of a body: printed bars, not blurred text, and a `.gate` in the middle ("6 more fixes and the audit with new words. One credit.", hot button, link to plans). The paid tabs stay in the tab row with a `.lock` shape and a tooltip; opening one shows one specimen from a demo shop marked "Example" and the same `.gate`. Marks of locked fixes are on the screenshot as `.n--plain` numbers without labels.

**Reading in progress.** The report page before there is a report. `.report-head` with the address as `h1` and a `.score--none` burst with "…". The viewer is `.shot--reading`: the screenshot appears as soon as there is one, with the scan line. Beside it a receipt that prints one line per finished step (`data-fx="print"`, pages opened, checks run), `.progress` with `--p`, and `.waiting` text. No spinner anywhere in the product. If it takes longer than a minute, say so in a sentence and offer to leave: "It keeps going if you close this page."

**Compare two shops `/versus`.** Entry: two label printers side by side (`.ask` twice in `.duel`, the `.duel__vs` block between them). Result: `.duel` with `.side--a` (blue) and `.side--b` (orange), each with name, `.score`, and viewer; below, one row per mark with a `.tug` bar (`--a` = A's share), then "worth copying from them" as `.fixes`. The winner of a row gets `.winner`, the loser gets nothing: no red for the owner's own shop.

**Before / after `/compare/:a/:b`.** `.duel` again, but the sides are dates. Top: two `.score`s with a `.delta` between them. Then three lists: fixed (struck through with `.fixed-line` and a `.stamp--good` "Fixed" slapped on the first one), new, still there. Changed measurements as `.was-now`. History of the score: `.chart` with `.s1`.

**Studio `/studio`.** `.studio`: `.stock` (the ten sections, the current one a yellow sticker), `.stage` (dark frame, the live preview, `.seg` for width), `.panel` (settings from the schema: `.field`, `.switch`, `.seg`, range). Export opens a dialog with `.code` and `.steps`. On a phone the three stack, stage first.

**A/B tests, list `/tests`.** `.opener`, then `.rows`: test name, what A and B are, state as a pill (`Running` info, `Winner found` good, `Split is broken` high), on the right the lift as `.rows__n` with a `.delta`. Empty: `.empty` with one sentence and a button to the studio.

**A/B test, detail `/tests/:key`.** Head with the question as `h1` and a `.stamp` when it is decided. `dl.measures` (visitors, conversion A, conversion B, days left). The chart: `.s2` for A, `.s3` for B, the certainty band as `.band`. The planner is a `.panel` beside it. A simulated run carries a hot sticker "Made-up visitors" on the chart itself, not in a footnote.

**Checks `/checks`.** A reference page: `.frame--text`, `.toc` as a receipt, each group an `h2`, each rule a row with its weight as `.blocks` and the reason in body text. Search field on top.

**Watching (weekly re-checks).** `.rows`: shop, last score as small `.score`, change as `.delta`, a `.spark` line (series 1), next check as monospace. A `.switch` per shop. Slots left as a receipt total. A drop of five points or more gets a hot `.pill--high` "Dropped".

**Clients.** `.rows` of clients: name, number of shops, worst open problem as a pill, last report date. "New client" is a quiet button on top; the form is a dialog.

**Client detail.** `.report-head` with the client's name; their shops as `.rows` with scores; branding (`.panel`: name, logo upload, one accent colour with a live contrast check that refuses a colour under 4.5:1); the reports made for them as a table with "Copy link" and "PDF".

**Client portal.** What the client sees when they log in: their shops and reports only, no bar navigation except the agency's name and logo (`.agency`), no plans, no credits. The agency's accent replaces `--hot` on buttons only; stickers keep their meaning colours.

**Client report `/r/:token`.** `.paper-doc`: always white paper, light theme, the agency's name and logo, the product's name only in the last line. A `.cover` page (shop name poster-size, date, score), then per finding: number, title, level, the screenshot with its mark, what to do. `@media print` is in `screens.css`: A4, 16 mm margins, bars and buttons hidden, stickers keep their colours (`print-color-adjust: exact`), nothing splits across pages, links print their address. Test it with the browser's print preview, not only on screen.

**Sales (owner) `/sales`.** `.frame--wide`. `dl.measures` for today (paid, credits out, cost, margin), a chart of orders (series 1) and cost (series 2), then tables of orders and wallets (`.table`, numbers in `.num-col`). Refunded orders get `.stamp--hot` small in the row. Dense and plain: this page is for one person.

**Login `/login`.** `.login`: one `.receipt` in the middle of the paper with the product's mark, one field, one button, and the error under the field. Nothing else on the page.

**Legal and text pages.** `.readbar` on top, `.opener`, then `.grid` with `.toc.receipt` (sticky, `.span-4`) and `article.prose.span-8`. `h2` with a "Part 01" `.micro` line above, pull quotes as yellow stickers (`blockquote`), tables as `.table--stack`.

**FAQ.** `.faq` of `details`. The question is the `summary` in the display face, the answer starts with the answer. Group by `h2` when there are more than eight. Add `FAQPage` structured data from the same source as the visible text.

**404, 500, offline.** `.oops`: the number poster-size (`.oops__code`), with a hot sticker slapped on it that says it in human words ("Nothing on this shelf", "We dropped something", "No connection"), one sentence, one button. 500 adds the error text in a `.code` block and "Load it again". Offline keeps whatever was on the page and adds a `.toast--bad` that stays until the connection is back.

## Using it in a page

```tsx
// src/web/main.tsx
import './design/index.css';          // instead of @fontsource-variable/archivo and app.css
import { startFx } from './design/fx.js';
startFx();
```

`fx.js` watches the document, so React components only write the attributes (`data-fx`, `data-count`, `data-throw`, `data-story` with `data-step` / `data-when`, `data-barcode`). See the top of `fx.js`.

Things to know before you start:

- `.only-wide` and `.only-narrow` force `display`, so put them on a wrapper `div`, not on an element that needs `flex` or `grid`.
- Lists without bullets need `role="list"`; that also resets their padding.
- A `.mark` is placed with `style={{ '--x': …, '--y': …, '--w': …, '--h': … }}` in percent of the picture. Its accessible name is a `.sr` span inside; the number and the label are `aria-hidden`.
- The footer's giant name needs `style={{ '--chars': BRAND.name.length }}` to fit any name.
- A selected tab is `aria-selected="true"` (or `aria-current="page"` on a link); a pressed segment or mark is `aria-pressed="true"`. There are no `.active` classes.

## Measured

Run `node design/prototype/tools/proof.mjs <folder>` from the repository root. On 23 December 2026:

| | |
| --- | --- |
| CSS, all six files | 68.1 KB, **16.2 KB gzipped** (budget 30) |
| `fx.js` | 6.6 KB, 2.7 KB gzipped |
| Fonts | 2 families, 2 files, 34.7 + 29.4 = 64.1 KB |
| Drawn shop page | 106 KB (585 × 2538 JPEG) |
| Share picture | 89 KB |
| Icons | SVG 0.4 KB; PNG 1.3 – 15.5 KB |
| axe (WCAG 2.0–2.2 A and AA, best practice) | 0 violations on 4 pages × 2 widths, all in dark, all report tabs |
| Sideways scroll at 320 px | none on any page |
