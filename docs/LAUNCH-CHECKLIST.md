# Launch checklist

What has to be true before this goes online. `[x]` is done and checked, `[~]` is built but not checked against the real thing, `[ ]` is open. The last section is what only the owner can do.

## Money safety
- [ ] Free visitors never reach Claude; only the owner or a paid credit does
- [ ] A credit is taken before Claude starts and given back when the audit fails
- [ ] Daily spending limit, per-wallet share, per-audit size limit, questions per audit
- [ ] Payments: order, hosted checkout, signed webhook, paid amount checked at the provider, refunds take credits back
- [ ] Attack tests on credits, codes, webhooks and limits

## Product
- [ ] Free: built-in score, top fixes, daily limit per visitor
- [ ] Paid: full fixes, Claude audit, questions, studio, A/B tests, client reports
- [ ] Weekly re-checks with score history and change notes
- [ ] Client workspaces with a portal link
- [ ] Owner's sales page: codes, orders, spending
- [x] Final product name in one place (Cartopsy, in src/brand.ts)

## Design
- [ ] New visual identity and design system
- [ ] Every page redesigned: home, plans, audit, compare, studio, tests, checks, watching, clients, portal, client report, sales, login, legal, errors
- [ ] Logo, favicon set, social preview images, illustrations (original)
- [ ] States everywhere: loading, empty, error, busy, offline
- [ ] Motion that respects reduced-motion; dark and light if the design has both

## Quality
- [ ] Accessibility: WCAG 2.2 AA with axe on every page at 320, 390, 768 and 1360 px, keyboard paths
- [ ] Speed: budgets for script, CSS, fonts and images; lazy routes; measured
- [ ] Unit tests, browser tests, type check, theme check, dependency audit, CI green
- [ ] Security headers, content security policy, rate limits, private-address guard unchanged and tested

## Found by search engines and by AI
- [ ] SEO: title and description per page, canonical, sitemap.xml, robots.txt, real 404 status, clean addresses, structured data
- [ ] AEO: questions answered in plain text on the page, FAQ with structured data, a "how it works" a machine can quote
- [ ] GEO: llms.txt, content readable without JavaScript, facts and numbers stated once and consistently, crawler rules for AI agents
- [ ] Social previews: Open Graph and X cards with an image per main page

## What a website needs
- [ ] Privacy, terms, refunds and contact pages (templates with gaps for the business details)
- [ ] Cookie note that matches what is really stored
- [ ] 404, 500, offline and "payments not open" pages
- [ ] Analytics without a third party, off by default
- [ ] Web app manifest, theme colour, icons
- [ ] Health check address, logs without secrets, backup note for the database
- [ ] Deployment guide: one server, reverse proxy with https, environment variables, webhook set-up

## Only the owner can do
- [ ] Choose the name and buy the domain
- [ ] Rent a server and put https on it
- [ ] Open a payment provider account and add its keys
- [ ] Buy prepaid Claude credit with auto-reload off
- [ ] Fill the gaps in the legal pages and have them checked
- [ ] Submit the sitemap to search consoles
