# Storewright

A conversion lab for Shopify stores. Paste a store address. Storewright opens it like a shopper on a phone, marks what gets in the way of buying, and helps you build the fix as a real Online Store 2.0 section that you can put in the theme.

![An inspection report: numbered findings point at the exact spots on a phone screenshot](docs/images/report.jpg)

## Try it

You need Node 22.13 or newer. No accounts, no keys.

```sh
git clone https://github.com/RonakJaiswal05/StoreWright.git
cd StoreWright
npm ci
npm run dev
```

Open http://localhost:5180. The first start inspects three invented practice shops, which takes about half a minute. For screenshots and speed measurements it needs Chromium: if you have none, run `npx playwright-core install chromium`. Without it the inspector still works, runs the checks that need only the page source, and lists the ones it skipped.

A good first walk: open **Motley & Stripe**, press *Build the fix in the studio* on a finding, install the section, tick *Product layout*, inspect again and compare.

## What it does

**Inspects.** 38 checks on speed, images, search, accessibility, the product page, trust, the cart and mobile use. Every finding shows its evidence: the element, its place on the screenshot or the measured number, then why it matters, how long a fix takes and what to do. The order comes from one formula, printed under each finding: impact × reach × confidence × extent. The *Checks* page lists every rule and the reason for its weight.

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
  G --> F[Fetch four pages<br/>robots.txt, products.json]
  G --> P[Guard proxy] --> C[Chromium<br/>phone and desktop]
  F --> X[Facts]
  C --> X
  X --> R[38 rules] --> K[Ranking]
  K --> DB[(SQLite)]
  DB --> UI[Report, compare,<br/>client report, PDF]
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
| `src/liquid` | Shopify's Liquid objects, filters and section schema, for server and browser alike |
| `src/studio` | Preview, export and A/B file builder |
| `src/stats` | Sample size, sequential test, Bayesian estimate, split check, simulator |
| `src/demo`, `theme/demo` | The three practice shops and their planted faults |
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
- Previews run in a frame with no origin and no network. Store text is escaped by the sections and capped when it is read.
- The API checks host and origin, so another website cannot drive a copy running on your machine.

### Putting it online

By default the server listens only to your own computer and has no login. If `HOST` or `PUBLIC_ORIGIN` opens it to others, it refuses to start without a password:

```sh
npm run build
PUBLIC_ORIGIN=https://lab.example.com ADMIN_PASSWORD='at least 12 characters' TRUST_PROXY=1 npm start
```

Run it as a normal user behind a reverse proxy that handles https. Client reports, their pictures and PDFs, and the A/B collector stay open, because clients and shoppers have no password. Everything else needs the login. The practice shops can be inspected but not visited from outside.

## Measured

All from this repository, on a 4-core Linux container.

| What | Result |
| --- | --- |
| Unit and integration tests | 270 pass, about 45 s |
| Browser tests on the production build | 49 pass, about 80 s |
| Accessibility, axe with WCAG 2.2 AA rules | No violations on 7 pages at 4 widths and the login, nor in any of the 10 sections |
| Shopify theme-check | No offences in the 10 sections, their exports and their A/B versions |
| CSS and JavaScript per section, gzipped | 0.7 to 2.3 KB |
| Motley & Stripe, before and after installing four sections and one layout repair | 11 findings, then 3 |
| Main picture on the product page, simulated mid-range phone | Salt & Flax 5.3 to 5.6 s, Kettlewick and Motley & Stripe under 0.8 s |
| False winners when nothing differs and you look daily for 28 days, 3 × 1,000 simulated tests | Ordinary test 27 to 29%, this method 1.0 to 1.6% |

The inspector was also tried on three real public shops, with six requests of its own to each plus the page loads in Chromium. That found real mistakes in it, which the [case study](docs/CASE-STUDY.md) describes.

## Limits

- Lab numbers are one load on a simulated phone. They move between runs and are not what your shoppers get.
- Impact weights are judgement, written down so you can disagree. There is no forecast of sales. The *What if* calculator only multiplies the numbers you type.
- It reads four pages. Text rules know English best, some German, French and Spanish.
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
| `npm run build:artifact` | The studio as static files in `dist-artifact` |
| `npm run reset` | Deletes local data |

| Variable | Does |
| --- | --- |
| `PORT`, `HOST` | Where it listens. Default 5180 on 127.0.0.1 |
| `DATA_DIR` | Where the database and screenshots go. Default `data` |
| `PUBLIC_ORIGIN` | The address people use, when it is not localhost |
| `ADMIN_PASSWORD` | Turns the login on. Required when others can reach the server |
| `TRUST_PROXY=1` | Behind one reverse proxy: take the visitor's address from the last `X-Forwarded-For` entry. Leave it off without such a proxy, or visitors can fake it |
| `CHROME_PATH` | A Chrome or Chromium to use |

Storewright is an independent project and is not connected to Shopify. The practice shops, their products and their pictures were made for it.
