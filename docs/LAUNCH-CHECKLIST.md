# Launch checklist

What has to be true before this goes online. `[x]` is done and checked, `[~]` is built but not checked against the real thing, `[ ]` is open. The last section is what only the owner can do.

## Money safety
- [x] Free visitors never reach Claude; only the owner or a paid credit does
- [x] A credit is taken before Claude starts and given back when the audit fails
- [x] Daily spending limit, per-wallet share, per-audit size limit, questions per audit
- [~] Payments: order, hosted checkout, signed webhook, paid amount checked at the provider, refunds take credits back (only against a stand-in that follows the providers' documentation, never a real account)
- [x] Attack tests on credits, codes, webhooks and limits

## Product
- [x] Free: built-in score, top fixes, daily limit per visitor
- [~] Paid: full fixes, Claude audit, questions, studio, A/B tests, client reports (no live Claude audit was run: there is no key here)
- [x] Weekly re-checks with score history and change notes
- [x] Client workspaces with a portal link
- [x] Owner's sales page: codes, orders, spending
- [x] Final product name in one place (Cartopsy, in src/brand.ts)

## Design
- [x] New visual identity and design system
- [x] Every page redesigned: home, plans, audit, compare, studio, tests, checks, watching, clients, portal, client report, sales, login, legal, errors
- [x] Logo, favicon set, social preview images, illustrations (original)
- [x] States everywhere: loading, empty, error, busy, offline
- [~] Motion that respects reduced-motion; dark and light if the design has both (dark exists but is opt-in, with no switch)

## Quality
- [x] Accessibility: WCAG 2.2 AA with axe on every page at 320, 390, 768 and 1360 px, keyboard paths
- [~] Speed: budgets for script, CSS, fonts and images; lazy routes; measured (CSS and fonts measured; no page-speed run on a real host yet)
- [x] Unit tests, browser tests, type check, theme check, dependency audit, CI green
- [x] Security headers, content security policy, rate limits, private-address guard unchanged and tested

## Found by search engines and by AI
- [x] SEO: title and description per page, canonical, sitemap.xml, robots.txt, real 404 status, clean addresses, structured data
- [x] AEO: questions answered in plain text on the page, FAQ with structured data, a "how it works" a machine can quote
- [x] GEO: llms.txt, content readable without JavaScript, facts and numbers stated once and consistently, crawler rules for AI agents
- [x] Social previews: Open Graph and X cards with an image per main page

## What a website needs
- [~] Privacy, terms, refunds and contact pages (templates with gaps for the business details) (templates; a lawyer has to check them)
- [x] Cookie note that matches what is really stored
- [x] 404, 500, offline and "payments not open" pages
- [x] Analytics without a third party, off by default
- [x] Web app manifest, theme colour, icons
- [x] Health check address, logs without secrets, backup note for the database
- [~] Deployment guide: one server, reverse proxy with https, environment variables, webhook set-up (written; the container has not been built on a host)

## Only the owner can do
- [~] Choose the name and buy the domain (name chosen: Cartopsy; domain not bought, no trademark search)
- [ ] Rent a server and put https on it
- [ ] Open a payment provider account and add its keys
- [ ] Buy prepaid Claude credit with auto-reload off
- [ ] Fill the gaps in the legal pages and have them checked
- [ ] Submit the sitemap to search consoles
