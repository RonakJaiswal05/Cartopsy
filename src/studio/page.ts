/**
 * The page a section is shown on in the studio: a plain product or cart page
 * in the shop's own colours and fonts, rendered by the same Liquid runtime.
 */
export const PRODUCT_PAGE = `{%- assign v = product.selected_or_first_available_variant -%}
<header class="top"><span class="logo">{{ shop.name | escape }}</span><nav aria-label="Main"><a href="#">Shop all</a><a href="#">Our story</a></nav><a class="basket" href="#">Cart <span data-count>{{ cart.item_count }}</span></a></header>
<main>
<article class="pdp"><div class="pdp__media">
{%- if slots.gallery != blank -%}{{ slots.gallery }}{%- elsif product.featured_image -%}<img src="{{ product.featured_image | image_url: width: 1000 }}" width="{{ product.featured_image.width | default: 1000 }}" height="{{ product.featured_image.height | default: 1000 }}" alt="{{ product.featured_image.alt | escape }}">{%- endif -%}
</div><div class="pdp__info"><h1>{{ product.title | escape }}</h1><p class="price">{{ v.price | money }}{% if v.compare_at_price > v.price %} <s>{{ v.compare_at_price | money }}</s>{% endif %}</p>
{%- form 'product', product, class: 'buy' -%}
{%- unless product.has_only_default_variant -%}{%- for option in product.options_with_values -%}<fieldset><legend>{{ option.name | escape }}</legend>{%- for value in option.values limit: 8 -%}<label class="opt"><input type="radio" name="option-{{ option.position }}" value="{{ value | escape }}"{% if value.selected %} checked{% endif %}><span>{{ value | escape }}</span></label>{%- endfor -%}</fieldset>{%- endfor -%}{%- endunless -%}
<input type="hidden" name="id" value="{{ v.id }}"><button type="submit" name="add" class="btn btn--wide">Add to cart</button>{%- endform -%}
{{ slots.product_form }}
<div class="desc">{{ product.description | replace: '<', ' <' | strip_html | truncatewords: 60 | escape }}</div></div></article>
{{ slots.product }}
<section class="shelf"><h2>You may also like</h2><ul class="grid" role="list">{%- for card in products limit: 4 -%}<li class="card">{%- if card.featured_image -%}<img src="{{ card.featured_image | image_url: width: 400 }}" alt="" loading="lazy">{%- endif -%}<span class="card__title">{{ card.title | escape }}</span><span class="card__price">{{ card.price | money }}</span></li>{%- endfor -%}</ul></section>
</main>`;
export const CART_PAGE = `<header class="top"><span class="logo">{{ shop.name | escape }}</span><nav aria-label="Main"><a href="#">Shop all</a><a href="#">Our story</a></nav><a class="basket" href="#">Cart <span data-count>{{ cart.item_count }}</span></a></header>
<main><section class="shelf cartpage"><h1>Your cart</h1>{{ slots.cart }}
{%- if cart.item_count == 0 -%}<p>Nothing in here yet.</p>{%- else -%}<ul class="lines" role="list">{%- for item in cart.items -%}<li>{%- if item.image -%}<img src="{{ item.image | image_url: width: 400 }}" width="96" height="96" alt="">{%- else -%}<span></span>{%- endif -%}<div>{{ item.product.title | escape }}<p>Quantity {{ item.quantity }}</p></div><strong>{{ item.final_line_price | money }}</strong></li>{%- endfor -%}</ul><p class="sum"><span>Subtotal</span><strong>{{ cart.total_price | money }}</strong></p><button class="btn btn--wide" type="button">Check out</button>{%- endif -%}
</section></main>`;
