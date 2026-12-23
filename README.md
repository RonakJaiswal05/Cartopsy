# Cartopsy

**Paste a link to a shop. Find out why people don't buy.** Cartopsy reads the whole site like a shopper on a phone. Claude says what stops people, in order, and writes the fix. A program then checks every claim Claude makes against the pages, before you see it.

![An audit: the problem marked on the shop's own screen, the fix, and the proof](docs/images/report.jpg)

## Try it

You need Node 22.13 or newer. No accounts, no keys.

```sh
git clone https://github.com/RonakJaiswal05/Cartopsy.git
cd Cartopsy
npm ci
npm run dev
```

Open http://localhost:5180. The first start inspects three invented practice shops, which takes about half a minute. For screenshots and speed measurements it needs Chromium: if you have none, run `npx playwright-core install chromium`. Without it the inspector still works, runs the checks that need only the page source, and lists the ones it skipped.

Each practice shop comes with a finished audit, so everything can be tried without a Claude key. A good first walk: read the audit of **Motley & Stripe**, look at *New words* and *Ask Claude*, press *Build the fix in the studio*, install the section, audit again and compare.

### Audit any shop

With a key from the [Claude Console](https://platform.claude.com/):

```sh
ANTHROPIC_API_KEY=... npm run dev
```

Without a key, a new shop gets the measurements, and the Claude you already have can write the audit:

```sh
npm run brief -- yourshop.com
```

This writes a folder with the page texts, the screenshots and the instructions. Ask your Claude to read it and write `answer.json` there, then run the same command with `--save`. The answer goes through the same checks and appears in the report.

## What it does

**Audits.** Up to 21 pages: home, collections, products, cart, and the delivery, returns and contact pages that buyers look for. The audit has six marks out of ten, what to fix with the most costly first, new texts to paste in, the questions a buyer has and whether the shop answers them, and ideas worth testing. You can ask Claude about any of it.

![New words next to the old ones](docs/images/words.jpg)

**Checks itself.** Claude can be wrong, so its answer is never shown as it comes. A quote has to be on the page. If Claude says something is missing, the words are searched for on every page it read. What does not hold is left out, and listed. A rewrite with a number that is nowhere in the shop gets a warning, and a fact only the owner knows is left as a [gap].

**Compares.** Two shops side by side: who is ahead on what, and what is worth learning from the other one.

![Two shops next to each other](docs/images/versus.jpg)

**Measures.** 38 checks on speed, images, search, accessibility, the product page, trust, the cart and mobile use. Every finding shows its evidence: the element, its place on the screenshot or the measured number, then why it matters, how long a fix takes and what to do. The order comes from one formula, printed under each finding: impact × reach × confidence × extent. The *Checks* page lists every rule and the reason for its weight.

**Builds.** The studio has ten original sections: sticky buy bar, delivery estimate, size help, bundle builder, comparison table, reviews summary, questions and answers, before and after, free shipping progress and product gallery. It renders the real Liquid in the browser with the inspected shop's own products, colours and fonts. The settings panel is generated from the section's schema. Export gives you the `.liquid` file with your choices as defaults, and install steps.

![The section studio with a comparison table](docs/images/studio.jpg)

**Tests.** Any section can be exported as an A/B test in one file. A visitor stays in one variant and never sees the other one flash. Results use a sequential method, so looking every day does not create false winners. A planner says how long a test takes, and a broken split is reported instead of a result. A simulator lets you try all this with made-up visitors, and says so.

![A test result](docs/images/test.jpg)

**Proves.** Inspect again and see what was fixed, what is new and what moved. Make a report for a client with your own name and logo, as a page or a PDF.

![Before and after](docs/images/compare.jpg)

## How it works

```mermaid
flowchart LR
  A[Store address] --> G[Guard<br/>private addresses, size,<br/>time, redirects]
  G --> F[Fetch up to 21 pages<br/>robots.txt, products.json]
  G --> P[Guard proxy] --> C[Chromium<br/>phone and desktop]
  F --> X[Facts]
  C --> X
  X --> R[38 rules] --> K[Ranking]
  K --> DB[(SQLite)]
  X -->|texts and screenshots| B[Brief] --> CL[Claude<br/>answer in a fixed shape]
  M[Daily limit] --> CL
  CL --> VE[Look up every quote<br/>and every 'missing'] --> DB
  DB --> UI[Audit, compare,<br/>client report, PDF]
  X -->|products, colours, fonts| S[Section studio]
  L[theme/sections/*.liquid] --> S
  S --> V[Liquid runtime] --> I[Preview frame<br/>without an origin]
  S --> E[Section or A/B test file]
  E --> T[Shopify theme] -->|anonymous counts| Q[Collector] --> DB
  DB --> Z[Statistics] --> UI
```

| Folder | What is in it |
| --- | --- |
| `src/net` | The guarded fetcher, the proxy Chromium is locked behind, robots.txt |
| `src/inspect` | Facts from HTML and from the browser, the rules, ranking, comparison |
| `src/audit` | What Claude is told, the shape of its answer, the look-up of its claims, the daily limit |
| `src/liquid` | Shopify's Liquid objects, filters and section schema, for server and browser alike |
| `src/studio` | Preview, export and A/B file builder |
| `src/stats` | Sample size, sequential test, Bayesian estimate, split check, simulator |
| `src/demo`, `theme/demo` | The three practice shops, their planted faults and their finished audits |
| `theme/sections` | The ten sections |
| `src/server`, `src/web` | The API and the React app |
| `artifact` | The studio as a static page without a server |

### Security

The server fetches addresses that strangers type, so this got the most care.

- Every address is checked after DNS, and the connection goes to exactly the address that was checked. Redirects are followed by hand and checked the same way. Private, local and reserved ranges are refused in IPv4, IPv6 and the mixed forms.
- Chromium reaches the network only through a local proxy that applies the same rules.
- Size, time, redirects and concurrency are limited, also for compressed answers.
- Strangers' HTML is parsed, and the rules run, in a separate thread with a time and memory limit. A page built to be slow costs its own result and nothing else.
- Every page has a hard limit of 45 seconds and every inspection one of three minutes. A page whose script never ends has its browser killed.
- Chromium's own sandbox stays on. It cannot start as root, as in many containers; then the server says so and runs without it.
- `robots.txt` patterns are matched without regular expressions, so none can be written to hang the server.
- A shop's text can try to give Claude orders. It is fenced off and marked as material, Claude has no tools to misuse, its answer has a fixed shape and is shown as plain text, and its claims are looked up.
- The most a call is likely to cost is written down before it starts and corrected afterwards, so calls at the same time cannot pass the daily limit together, and a restart forgets nothing. A call with an unknown cost counts in full.
- An address that leads to another site starts again at that site's front door, under that site's `robots.txt`.
- Previews run in a frame with no origin and no network. Store text is escaped by the sections and capped when it is read.
- The API checks host and origin, so another website cannot drive a copy running on your machine.

### Putting it online

By default the server listens only to your own computer and has no login. If `HOST` or `PUBLIC_ORIGIN` opens it to others, it refuses to start without a password:

```sh
npm run build
PUBLIC_ORIGIN=https://lab.example.com ADMIN_PASSWORD='at least 12 characters' TRUST_PROXY=1 npm start
```

To let anyone paste a shop, add `PUBLIC_AUDITS=1`. A visitor never reaches Claude, so a stranger cannot spend your money:

| | Free | With a credit |
|---|---|---|
| Built-in checks and score | Yes | Yes |
| Fixes | The top three in full, the others by name | All |
| Claude's audit, rewritten copy, buyer doubts | No | Yes |
| Questions about the audit | No | Ten per audit |
| Shops a day | Three | Thirty |

Nobody needs an account. A buyer gets an access code, which holds credits. One credit opens one shop. The credit is taken before Claude starts and comes back when the audit fails. Credits do not expire. What a pack opens besides that (Starter: before and after, studio, one watched shop. Agency: also A/B tests, client reports, client workspaces, ten watched shops) lasts a year from the last purchase.

Three limits stand behind this, whoever pays: `AUDIT_DAILY_USD` for a day, half of it for one code, and `AUDIT_MAX_USD` for one shop. Keep prepaid credit with auto-reload off in the Claude Console as the last one.

**Taking money.** Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, or `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`, and `PUBLIC_ORIGIN` with https. Point the provider's webhook at `https://your-address/hooks/stripe` or `/hooks/razorpay`. Stripe events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.funds_withdrawn`. Razorpay events: `payment_link.paid`, `refund.created`, `refund.processed`, `payment.dispute.created`, `payment.dispute.lost`. The webhook is only a hint: the server asks the provider what was paid before it gives credits, and a refund takes the unused ones back. Without a provider you can still sell: make codes by hand on the Sales page for people who paid another way. Neither provider has been tried with a real account yet, only with a stand-in that follows their documentation.

Run it as a normal user behind a reverse proxy that handles https. Client reports, their pictures and PDFs, and the A/B collector stay open, because clients and shoppers have no password. Everything else needs the login. The practice shops can be inspected but not visited from outside.

## Measured

All from this repository, on a 4-core Linux container.

| What | Result |
| --- | --- |
| Unit and integration tests | 330 pass, about 45 s |
| Browser tests on the production build | 84 pass, about 2 to 3 min |
| Claims in an audit of a real shop, written by Claude from the brief alone | 32 of 32 found on the pages |
| Cost of an audit with 17 pages and 14 pictures, worked out from its size | About $0.37 to $0.53 with the default model, $0.05 to $0.07 with Claude Haiku 5.5 |
| Accessibility, axe with WCAG 2.2 AA rules | No violations on 15 views at 4 widths and the login, nor in any of the 10 sections |
| Shopify theme-check | No offences in the 10 sections, their exports and their A/B versions |
| CSS and JavaScript per section, gzipped | 0.7 to 2.3 KB |
| Motley & Stripe, before and after installing four sections and one layout repair | 11 findings, then 3 |
| Main picture on the product page, simulated mid-range phone | Salt & Flax 5.3 to 5.6 s, Kettlewick and Motley & Stripe under 0.8 s |
| False winners when nothing differs and you look daily for 28 days, 3 × 1,000 simulated tests | Ordinary test 27 to 29%, this method 1.0 to 1.6% |

The reader was also tried on real public shops, with at most 23 requests of its own to each plus the page loads in Chromium. That found real mistakes in it, which the [case study](docs/CASE-STUDY.md) describes.

## Limits

- **The connection to the Claude API has only been tested against a stand-in** that answers in the same format. No key was used while building this. The audits of the practice shops were written by Claude beforehand and saved.
- The look-up proves that a quote is there or a word is not. It cannot prove that Claude's opinion is right.
- Lab numbers are one load on a simulated phone. They move between runs and are not what your shoppers get.
- Impact weights are judgement, written down so you can disagree. There is no forecast of sales. The *What if* calculator only multiplies the numbers you type.
- It reads up to 21 pages, not every product. Claude sees pictures of the main four. Text rules know English best, some German, French and Spanish.
- A rule can be wrong. Each one states its confidence, and missing evidence lowers it.
- The Liquid runtime covers what these sections and the demo themes use, not all of Shopify. The sections pass theme-check but **have not been run in a live Shopify store**, because that needs an account.
- The sequential test is cautious: in return for safe peeking it needs more visitors than a fixed test to call the same effect.
- A live shop can only send test results to a collector on a public https address. Purchases are counted by a customer events pixel, which has not been tried in a real checkout.
- There is one password and no user accounts. A report link works for anyone who has it. Restarting the server logs you out.
- When `HTTPS_PROXY` is set, that proxy looks names up again, so the address check here is no longer binding and the proxy's own rules are the last check. Do not set it on a public server unless that proxy refuses private addresses.

## Commands

| Command | Does |
| --- | --- |
| `npm run dev` | Runs everything on port 5180 (practice shops on 5181 to 5183) |
| `npm run build`, `npm start` | Production build, then serve it |
| `npm test` | Unit and integration tests |
| `npm run e2e` | Browser tests |
| `npm run check:theme` | Shopify theme-check on the sections |
| `npm run build:pages` | A read-only demo as static files in `dist-pages`: the three practice shops, without a server. `.github/workflows/pages.yml` publishes it at https://ronakjaiswal05.github.io/Cartopsy/ |
| `npm run build:artifact` | The studio as static files in `dist-artifact` |
| `npm run brief -- shop.com` | An audit with your own Claude, without a key |
| `npm run reset` | Deletes local data |

| Variable | Does |
| --- | --- |
| `PORT`, `HOST` | Where it listens. Default 5180 on 127.0.0.1 |
| `DATA_DIR` | Where the database and screenshots go. Default `data` |
| `PUBLIC_ORIGIN` | The address people use, when it is not localhost |
| `ADMIN_PASSWORD` | Turns the login on. Required when others can reach the server |
| `TRUST_PROXY=1` | Behind one reverse proxy: take the visitor's address from the last `X-Forwarded-For` entry. Leave it off without such a proxy, or visitors can fake it |
| `ANTHROPIC_API_KEY` | Turns on Claude for every shop |
| `AUDIT_MODEL`, `AUDIT_EFFORT` | Which Claude, and how hard it thinks. Default `claude-opus-5-6` |
| `AUDIT_DAILY_USD` | The most Claude may cost a day. Default 3 |
| `PUBLIC_AUDITS=1` | Anyone may check a shop for free. Needs `ADMIN_PASSWORD` |
| `AUDIT_MAX_USD` | The most one audit may set aside. Default 2 |
| `ASK_MODEL` | The model that answers questions. Default `claude-haiku-5-5` |
| `PLAN_CURRENCY` | USD, EUR, GBP, INR, CAD or AUD. Default USD |
| `PLAN_STARTER`, `PLAN_AGENCY` | Price and audits of a pack, such as `9:5`. Defaults `9:5` and `29:20` |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Take payments with Stripe |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Take payments with Razorpay |
| `PUBLIC_DAILY_SHOPS` | How many shops all visitors together may have read a day. Default 60 |
| `CHROME_PATH` | A Chrome or Chromium to use |

Cartopsy is an independent project and is not connected to Shopify or Anthropic. The practice shops, their products and their pictures were made for it.

## Putting it online

Cartopsy is one server that stays on. It keeps a database file, opens a browser to read each shop and runs the weekly re-checks, so it needs a host that runs a container with a disk (Render, Railway, Fly.io or any small server with Docker). Hosts that only run short functions, such as Vercel, cannot run it.

The `Dockerfile` builds everything, and `render.yaml` describes the service for Render: connect the repository there, choose the branch, and fill in `ADMIN_PASSWORD`, `PUBLIC_ORIGIN` (the https address you get) and, when you want paid audits, `ANTHROPIC_API_KEY` and the payment keys from the table above. `/data` must be on the disk, or codes and credits are lost on every restart. Point the host's health check at `/healthz`. The container image has not been built or run on a host yet.
