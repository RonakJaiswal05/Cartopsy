import type { Rule } from '../types.ts';
import { clamp, missing, page, pages, product, region, rule, snippet } from './helpers.ts';

const DELIVERY = /\b(deliver(y|ed|s)?|shipping|ships? (in|within|from|today)|dispatch(ed|es)?|arrives? (in|by|on|between|within|before|from|next|today|tomorrow|(mon|tue|wed|thu|fri|sat|sun)[a-z]*|\d)|get it (by|in|on|between|tomorrow)|lieferung|versand|env[ií]o|entrega)\b|\blivr(é|aison)|\bexp[ée]di/i;
const RETURNS = /\b(returns?|refunds?|money[- ]back|send it back|exchange|r[üu]ckgabe|retoure|retours?|remboursement|devoluci[oó]n)/i;
const REVIEWS = /\b\d+\s*(customer )?(reviews?|ratings?|bewertungen|avis|opiniones)\b|\brated\b|★|out of 5/i;
const SIZE_HELP = /size (guide|chart|help)|find my size|sizing (guide|chart)|fit guide|gr[öo][ßs]+entabelle|guide des tailles|gu[ií]a de tallas/i;
const SIZE_NAME = /^\s*(size|gr[öo](ß|ss)e|taille|talla)\s*$/i;
const FREE_SHIPPING = /free (uk |us |eu |standard |worldwide )?(shipping|delivery)|ships free|away from free|kostenlos\w* (versand|lieferung)|livraison (gratuite|offerte)|env[ií]o gratis/i;

export const productRules: Rule[] = [
  rule({
    id: 'product.buy-position', area: 'Product page', title: 'The buy button is a long way down on a phone', needsBrowser: true,
    why: 'A shopper who has decided should not have to hunt. We measured how many phone screens they scroll before the button appears.',
    impact: 5, impactReason: 'It sits between a decision and the action.', confidence: 0.85, effort: 'minutes',
    fix: 'Move long text below the form, and add a sticky buy bar so the button is never out of reach.', section: 'sw-sticky-buy-bar',
    check(f) {
      const p = product(f), v = p?.phone;
      if (!p || !v?.buy?.box) return null;
      const screens = (v.buy.box.y + v.buy.box.h) / v.screen;
      if (screens <= 1.5 || p.doc.sticky) return null;
      return { page: 'product', url: p.url, summary: `On a phone the buy button is ${screens.toFixed(1)} screens down.`, extent: clamp((screens - 1.2) / 1.6), evidence: [{ type: 'measure', label: 'Screens to scroll before buying', value: Math.round(screens * 10) / 10, unit: '', good: 1, poor: 2 }, ...region(v, v.buy, 'The buy button'), snippet(v.buy.html, v.buy.selector)] };
    },
  }),
  rule({
    id: 'product.delivery', area: 'Product page', title: 'No word on delivery near the price',
    why: '"When will it arrive and what will it cost?" comes before "Add to cart". If the page does not say, the shopper has to leave it to find out.',
    impact: 5, impactReason: 'It is an open question at the exact moment of deciding.', confidence: 0.8, effort: 'minutes',
    fix: 'Put a delivery estimate directly under the buy button. The section works out real dates from your cut-off time and working days.', section: 'sw-delivery-estimate',
    check(f) {
      const p = product(f);
      return p && !DELIVERY.test(p.doc.mainText) ? missing(p, 'The product page never mentions delivery.', p.phone?.buy ?? p.phone?.addForm, 'Nothing here about delivery') : null;
    },
  }),
  rule({
    id: 'product.returns', area: 'Product page', title: 'No word on returns',
    why: 'Someone who cannot touch the product wants to know what happens if it is wrong.',
    impact: 4, impactReason: 'It lowers the risk of a first order, but fewer people look for it than for delivery.', confidence: 0.8, effort: 'minutes',
    fix: 'Add one line with the number of days, linked to the full policy. The delivery section has a returns line built in.', section: 'sw-delivery-estimate',
    check(f) {
      const p = product(f);
      return p && !RETURNS.test(p.doc.mainText) ? missing(p, 'The product page never mentions returns.', p.phone?.buy ?? p.phone?.addForm, 'Nothing here about returns') : null;
    },
  }),
  rule({
    id: 'product.reviews', area: 'Product page', title: 'No reviews on the product page',
    why: 'Other buyers answer questions the shop cannot answer about itself.',
    impact: 4, impactReason: 'It is the main independent evidence on the page.', confidence: 0.7, effort: 'an hour',
    fix: 'If you collect reviews, show the score from your review app near the title. If you do not, start: never invent them.', section: 'sw-reviews-summary',
    check(f) {
      const p = product(f);
      if (!p || REVIEWS.test(p.doc.mainText) || p.doc.jsonld.some((j) => /aggregateRating/.test(j.raw))) return null;
      const known = f.reviewsKnown;
      return missing(p, known ? 'This product has reviews, but the page does not show them.' : 'The product page shows no reviews or rating.', p.phone?.h1, 'No rating near the title', known ? 0.9 : undefined);
    },
  }),
  rule({
    id: 'product.size-help', area: 'Product page', title: 'Sizes are offered with no help choosing',
    why: 'When a product comes in sizes and the page does not say how they measure, people guess, order two, or leave.',
    impact: 4, impactReason: 'It blocks the choice that has to be made before buying, and causes returns.', confidence: 0.85, effort: 'minutes',
    fix: 'Add a size chart with a finder: the shopper types one measurement and gets a size.', section: 'sw-size-help',
    check(f) {
      const p = product(f);
      if (!p) return null;
      const sized = p.doc.optionValues.length > 1 && (new RegExp(SIZE_NAME.source.replace(/^\^|\$$/g, ''), 'i').test(p.doc.addForm?.text ?? '') || p.doc.optionValues.some((o) => /^(XXS|XS|S|M|L|XL|XXL|EU ?\d{2}|UK ?\d{1,2})\b/.test(o)));
      if (!sized || SIZE_HELP.test(p.doc.text)) return null;
      return { ...missing(p, `The product comes in ${p.doc.optionValues.length} sizes, with no size guide on the page.`, p.phone?.addForm, 'A choice without help'), evidence: [...region(p.phone, p.phone?.addForm, 'A choice without help'), { type: 'table', label: 'Options offered', columns: ['Option'], rows: p.doc.optionValues.slice(0, 8).map((o) => [o]) }] };
    },
  }),
  rule({
    id: 'product.price', area: 'Product page', title: 'The price is hard to find',
    why: 'If the price is not in view near the title, the shopper has to search for the first thing they want to know.',
    impact: 5, impactReason: 'Nobody buys without knowing the price.', confidence: 0.7, effort: 'minutes', fix: 'Print the price straight after the title.', code: '<p class="price">{{ product.selected_or_first_available_variant.price | money }}</p>',
    check(f) {
      const p = product(f);
      if (!p) return null;
      if (!p.doc.price && !/[€$£¥]\s?\d|\d\s?(€|kr|zł)/.test(p.doc.mainText)) return missing(p, 'No price was found on the product page.', p.phone?.h1, 'No price near the title');
      const v = p.phone;
      if (v?.price?.box && v.h1?.box && v.price.box.y - v.h1.box.y > v.screen) return { page: 'product', url: p.url, summary: 'On a phone the price is more than a screen away from the title.', extent: 0.7, evidence: region(v, v.price, 'The price') };
      return null;
    },
  }),
  rule({
    id: 'product.gallery', area: 'Product page', title: 'Too few pictures',
    why: 'Pictures stand in for picking the product up. One angle leaves questions about the back, the scale and the material.',
    impact: 3, impactReason: 'It matters most for things people wear or put in their home.', confidence: 0.75, effort: 'a day',
    fix: 'Aim for the front, the back, a close-up and one in use. The gallery section swipes, zooms and follows the chosen variant.', section: 'sw-product-gallery',
    check(f) {
      const p = product(f);
      if (!p || p.doc.productImages >= 3 || p.doc.productImages === 0) return null;
      return { page: 'product', url: p.url, summary: p.doc.productImages === 1 ? 'The product has a single picture.' : 'The product has only two pictures.', extent: p.doc.productImages === 1 ? 0.9 : 0.5, evidence: [{ type: 'table', label: 'Product pictures', columns: ['Found', 'Aim for'], rows: [[p.doc.productImages, '3 or more']] }, ...region(p.phone, p.phone?.images.filter((i) => i.inFirstScreen).sort((a, b) => b.cssW * b.cssH - a.cssW * a.cssH)[0], p.doc.productImages === 1 ? 'The only view' : 'One of two')] };
    },
  }),
  rule({
    id: 'product.sold-out', area: 'Product page', title: 'Sold-out options look available',
    why: 'Finding out after choosing feels like a trick. Shoppers should see it before they tap.',
    impact: 3, impactReason: 'It wastes a decision that has already been made.', confidence: 0.7, effort: 'minutes', fix: 'Mark unavailable values in the picker.', code: "{{ value }}{% unless value.available %} ({{ 'products.product.sold_out' | t }}){% endunless %}",
    check(f) {
      const p = product(f);
      const soldOut = p?.soldOut;
      return p && soldOut && !p.doc.soldOutShown ? { page: 'product', url: p.url, summary: `${soldOut} sold-out ${soldOut === 1 ? 'option is' : 'options are'} shown as if they could be bought.`, extent: 0.7, evidence: region(p.phone, p.phone?.addForm, 'No sign of what is sold out') } : null;
    },
  }),
  rule({
    id: 'product.questions', area: 'Product page', title: 'Common questions are not answered on the page',
    why: 'Care, materials, compatibility: each unanswered question is a reason to open another tab.',
    impact: 2, impactReason: 'Helpful for considered purchases, less so for simple ones.', confidence: 0.6, effort: 'an hour',
    fix: 'Take the five questions your inbox gets most and answer them under the product.', section: 'sw-faq',
    check(f) {
      const p = product(f);
      if (!p) return null;
      const has = /\bfaq\b|questions|h[äa]ufige fragen|preguntas/i.test(p.doc.mainText) || p.doc.jsonld.some((j) => /FAQPage/.test(j.raw)) || p.doc.mainText.split(' ').length > 450;
      return has ? null : { page: 'product', url: p.url, summary: `The product page has about ${Math.round(p.doc.mainText.split(' ').length / 10) * 10} words and no questions and answers.`, extent: 0.6, evidence: [{ type: 'table', label: 'What we looked for', columns: ['Sign of answers', 'Found'], rows: [['A questions or FAQ heading', 'No'], ['FAQ structured data', 'No'], ['More than 450 words of text', 'No']] }] };
    },
  }),
];

export const trustRules: Rule[] = [
  rule({
    id: 'trust.policies', area: 'Trust', title: 'Delivery and returns policies are not linked',
    why: 'Careful shoppers scroll to the footer to check the shop is real and what the rules are.',
    impact: 3, impactReason: 'It matters most to first-time buyers, who are the hardest to win.', confidence: 0.85, effort: 'minutes',
    fix: 'Write them in Settings > Policies, then link them in the footer.', code: '{%- for policy in shop.policies -%}\n  <li><a href="{{ policy.url }}">{{ policy.title }}</a></li>\n{%- endfor -%}',
    check(f) {
      const p = page(f, 'home') ?? pages(f)[0];
      if (!p) return null;
      const has = (re: RegExp) => p.doc.links.some((l) => re.test(l.text) || re.test(l.href));
      const gone = [!has(/shipping|delivery|versand|livraison|env[ií]o/i) && 'Delivery', !has(/return|refund|r[üu]ckgabe|retour|devoluc/i) && 'Returns and refunds', !has(/privacy|datenschutz|confidentialit|privacidad/i) && 'Privacy'].filter(Boolean) as string[];
      return gone.length ? { page: p.kind, url: p.url, summary: `${gone.length === 3 ? 'None of the usual policies are' : `${gone.join(' and ')} ${gone.length === 1 ? 'is' : 'are'} not`} linked from the ${p.kind} page.`, extent: gone.length / 3, evidence: [...region(p.phone, p.phone?.footer, 'The footer'), { type: 'table', columns: ['Not linked'], rows: gone.map((g) => [g]) }] } : null;
    },
  }),
  rule({
    id: 'trust.contact', area: 'Trust', title: 'No visible way to ask a question',
    why: 'A contact link shows that someone is there, even to people who never use it.',
    impact: 3, impactReason: 'It is a cheap sign that the shop is run by people.', confidence: 0.8, effort: 'minutes', fix: 'Link a contact page in the footer and say how quickly you answer.',
    check(f) {
      const p = page(f, 'home') ?? pages(f)[0];
      if (!p || p.doc.links.some((l) => /contact|help|support|kontakt|hilfe|aide|ayuda|contacto/i.test(l.text) || /contact|mailto:|tel:|help|support/i.test(l.href))) return null;
      return { page: p.kind, url: p.url, summary: `The ${p.kind} page has no contact or help link.`, extent: 0.9, evidence: region(p.phone, p.phone?.footer, 'The footer') };
    },
  }),
  rule({
    id: 'cart.free-shipping', area: 'Cart', title: 'The cart does not say when shipping is free',
    why: 'If you offer free shipping over an amount, the cart is where that fact changes what someone does. If you do not, say what shipping costs.',
    impact: 3, impactReason: 'It speaks to people who are already buying.', confidence: 0.6, effort: 'minutes',
    fix: 'Show how far the cart is from the threshold. Set the same amount in Settings > Shipping and delivery.', section: 'sw-free-shipping-progress',
    check(f) {
      const c = page(f, 'cart');
      return c && !FREE_SHIPPING.test(c.doc.text) ? missing(c, 'Neither the cart nor its header mentions free shipping or what shipping costs.', c.phone?.cartMain, 'The cart page') : null;
    },
  }),
  rule({
    id: 'cart.empty', area: 'Cart', title: 'The empty cart is a dead end',
    why: 'Someone who opens an empty cart is still shopping. Give them a way back.',
    impact: 2, impactReason: 'Few people see it, but the fix is a single link.', confidence: 0.85, effort: 'minutes', fix: 'Add a button to your main collection.', code: '<a class="button" href="{{ routes.all_products_collection_url }}">{{ \'general.continue_shopping\' | t }}</a>',
    check(f) {
      const c = page(f, 'cart');
      if (!c || !/empty|nothing in|leer|vide|vac[ií]/i.test(c.doc.mainText)) return null;
      return /continue|shop|browse|weiter|continuer|seguir/i.test(c.doc.mainText.replace(/shopping cart/gi, '')) ? null : missing(c, 'The empty cart offers no link back to the products.', c.phone?.cartMain, 'Nothing to tap');
    },
  }),
];

export const mobileRules: Rule[] = [
  rule({
    id: 'mobile.viewport', area: 'Mobile', title: 'The page is not set up for phones',
    why: 'Without a viewport tag, phones draw the desktop page and shrink it.', impact: 5, impactReason: 'It makes the whole shop hard to use on a phone.', confidence: 1, effort: 'minutes', fix: 'Add the tag to the head of theme.liquid.', code: '<meta name="viewport" content="width=device-width,initial-scale=1">',
    check(f) {
      const p = pages(f).find((x) => !/width\s*=\s*device-width/i.test(x.doc.viewport ?? ''));
      return p ? { page: p.kind, url: p.url, summary: `The ${p.kind} page has no usable viewport tag.`, extent: 1, evidence: [snippet(p.doc.viewport ? `<meta name="viewport" content="${p.doc.viewport}">` : '<!-- no viewport tag -->')] } : null;
    },
  }),
  rule({
    id: 'mobile.targets', area: 'Mobile', title: 'Links and buttons are too small to tap', needsBrowser: true,
    why: 'Anything smaller than 24 by 24 pixels is easy to miss and easy to hit by mistake (WCAG 2.2, 2.5.8).', impact: 3, impactReason: 'Mis-taps are common on phones, where most of the misses happen in menus and footers.', confidence: 0.75, effort: 'minutes', fix: 'Add padding until each target is at least 24 pixels high, and 44 for the ones that matter.', code: '.footer a { display: inline-block; padding-block: 10px; }',
    check(f) {
      const worst = pages(f).filter((p) => p.phone).sort((a, b) => b.phone!.smallTargets.length - a.phone!.smallTargets.length)[0];
      if (!worst || worst.phone!.smallTargets.length < 3) return null;
      const v = worst.phone!;
      return { page: worst.kind, url: worst.url, summary: `${v.smallTargets.length}${v.smallTargets.length === 12 ? ' or more' : ''} links or buttons on the ${worst.kind} page are under 24 pixels.`, extent: clamp(v.smallTargets.length / 12), evidence: [...region(v, v.smallTargets[0], `${v.smallTargets[0].box!.w} by ${v.smallTargets[0].box!.h} px`), { type: 'table', columns: ['Text', 'Size'], rows: v.smallTargets.slice(0, 6).map((t) => [t.text || t.selector, `${t.box!.w} x ${t.box!.h} px`]) }] };
    },
  }),
  rule({
    id: 'mobile.overflow', area: 'Mobile', title: 'The page slides sideways', needsBrowser: true,
    why: 'Something is wider than the screen, so the whole page wobbles left and right as people scroll.', impact: 3, impactReason: 'It makes a shop feel broken from the first swipe.', confidence: 0.85, effort: 'minutes', fix: 'Find the element below and stop it growing past its container.', code: '.wide-thing { max-width: 100%; overflow-x: auto; }',
    check(f) {
      const p = pages(f).find((x) => (x.phone?.overflow ?? 0) > 4);
      return p ? { page: p.kind, url: p.url, summary: `The ${p.kind} page is ${p.phone!.overflow} pixels wider than a phone screen.`, extent: clamp(p.phone!.overflow / 120 + 0.3), evidence: [...region(p.phone, p.phone!.overflowBy, 'Sticks out'), ...(p.phone!.overflowBy ? [snippet(p.phone!.overflowBy.html, p.phone!.overflowBy.selector)] : [])] } : null;
    },
  }),
  rule({
    id: 'mobile.small-text', area: 'Mobile', title: 'Text is very small on a phone', needsBrowser: true,
    why: 'Below 12 pixels, many people have to stop and zoom.', impact: 2, impactReason: 'It slows reading, often in the small print that builds trust.', confidence: 0.75, effort: 'minutes', fix: 'Raise small text to at least 14 pixels in Theme settings > Typography.',
    check(f) {
      const worst = pages(f).filter((p) => (p.phone?.smallText.length ?? 0) > 2).sort((a, b) => b.phone!.smallText.length - a.phone!.smallText.length)[0];
      if (!worst) return null;
      const v = worst.phone!;
      return { page: worst.kind, url: worst.url, summary: `${v.smallText.length}${v.smallText.length === 8 ? ' or more' : ''} pieces of text on the ${worst.kind} page are smaller than 12 pixels.`, extent: clamp(v.smallText.length / 8), evidence: [...region(v, v.smallText[0], 'Under 12 px'), snippet(v.smallText[0].html, v.smallText[0].selector)] };
    },
  }),
];
