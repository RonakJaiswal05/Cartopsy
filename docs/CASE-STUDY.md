# Case study: Storewright

## The problem

A shop owner asks: "Why is my store not selling?" The usual answers are a speed score, which says nothing about selling, or an opinion, which cannot be checked. Neither ends in something you can install.

I wanted one tool that goes the whole way: look at the shop, show the problem on the shop's own screen, build the fix, and check whether it worked.

## What I built

An inspector with 38 rules, a studio with ten Shopify sections, A/B testing with statistics that survive impatience, and a before-and-after report for clients. It runs with `npm install` and `npm run dev`. Three invented shops with planted faults make it work without an account.

## Decisions worth talking about

### Evidence first, no revenue claims

It is tempting to print "this costs you 12% of sales". Nobody can know that from outside a shop. So a finding carries what was seen (the element, its place, the number) and the ranking formula is printed under it. If someone disagrees with a weight, they can see the weight. The only money figure in the app comes from numbers the user types.

### The preview runs real Liquid

A mock preview would drift from the exported file. Instead one Liquid runtime, with Shopify's objects, filters and section schema, is used in four places: the studio, the practice shops, the tests and the static version. The code you see is the code you export. The cost was writing the filters and drops that sections depend on, such as `image_tag`, `money` and `structured_data`.

### A test without flicker

Most theme A/B scripts show the page, then swap it. Here both variants are rendered by Liquid inside `<template>` elements, which the browser parses but does not show or load. A small inline script picks one while the page is still being built. A browser test records every heading that appears during two visits by twelve visitors: each saw exactly one, the same one both times.

### Statistics for people who peek

Everybody checks a running test. With an ordinary 95% test and a look every day for four weeks, 27 to 29% of simulated tests with no real difference produced a "winner". With the sequential method it was 1.0 to 1.6%. The price is patience: it needs more visitors. The result page also refuses to call anything before a full week or when the split between variants is broken.

### Fetching what strangers type

A server that opens any address is a way into the network behind it. The checked address is the one that gets connected, so a name cannot change its answer in between. Chromium is forced through a proxy with the same rules, because a page can request anything once it runs. Tests cover redirects to cloud metadata, mixed DNS answers, odd number formats for `127.0.0.1` and a compressed file that unpacks to 30 MB.

Then the finished build was attacked on purpose, and several attacks worked. One request to `/%` ended the server. A shop could freeze it with a `robots.txt` full of stars, hold a browser for ever with an endless script, or block every user with HTML that is slow to parse. The address checks had held; the weak spots were time and errors. The fixes follow one idea: assume something will be missed, and make sure it can only hurt the inspection it belongs to. Parsing moved to a separate thread with a limit, every page and inspection got a deadline, and each attack is now a test.

## What real shops taught me

Every rule had a passing and a failing fixture and the practice shops worked. Then I tried three real shops, and the inspector was wrong in ways I had not imagined:

- It judged one shop by its **digital gift card**, then complained that the page never mentions delivery. It now picks a normal product that is in stock.
- It said there were **no reviews** on a page showing 21. The review app keeps them in a shadow root, outside the normal page text.
- It counted **headings and controls that were hidden** on a phone.
- A **cookie notice** covered every screenshot, so the evidence could not be seen. It is now moved out of the picture without being accepted.
- It called scripts **render-blocking that the browser never runs**, because a consent tool holds them back.
- It read the time of the largest element before scrolling, and the element itself after. The two did not belong together.

Each became a test. One of those fixes was itself wrong: to recognise more delivery wording I let the word "arrives" count, and a throw that "arrives soft" passed as a delivery promise. The practice shop's own test caught it.

Each became a test before I moved on. The lesson: fixtures prove that a rule does what I meant. Only real pages show whether I meant the right thing.

Two other bugs came from measuring honestly. Layout shift was always zero on the phone, because Chromium marks early shifts under touch emulation as caused by input. And writing the two-sided fixtures showed two findings that had no evidence at all.

## Results

| | |
| --- | --- |
| Practice shop, before and after the tool's own fixes | 11 findings, then 3 |
| Tests | 270 unit and integration, 53 in the browser |
| Accessibility violations found by axe | 0 on 8 pages at 4 widths, 0 in 10 sections |
| Size of a section's CSS and JavaScript, gzipped | 0.7 to 2.3 KB |

These are results on invented shops. I have no data yet on what the sections do for a real store's sales, and the A/B part exists to find out.

## What I would do next

1. Install the sections in a development store and try them in several free themes.
2. Test with real shop owners whether the order of findings matches what they would do first.
3. Load each page three times and use the middle value, to calm the lab numbers.
4. Add accounts and move the queue out of the process before putting it online for others.
