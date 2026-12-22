/**
 * Three invented shops. Names, products, prices and copy are made up for this
 * project. Each shop has its own set of realistic faults (see faults.ts).
 */
import type { RawProduct, Shop } from '../liquid/objects.ts';

export interface StoreTokens { background: string; text: string; button: string; buttonText: string; accent: string; headingFont: string; bodyFont: string; radius: number }
export interface DemoStore {
  key: string; host: string; tagline: string; shop: Shop; theme: { name: string; version: string; id: number };
  tokens: StoreTokens; hero: string; heroTitle: string; heroText: string; aspect: '4 / 5' | '1 / 1'; products: RawProduct[]; brief: string;
  /** Pages away from the buying path. Each shop hides its best argument on one of them, which is what reading the whole shop is for. */
  pages: Record<string, { title: string; content: string }>;
}

const IMAGE_SIZE: Record<string, [number, number]> = { flax: [1400, 1750], kettle: [1400, 1400], sock: [1400, 1750] };
let id = 7_400_000_000;
type Opt = { name: string; values: string[] };
interface P { title: string; type: string; price: number; was?: number; images: string[]; alt?: (string | null)[]; body: string; options?: Opt[]; soldOut?: string[]; rating?: [number, number]; tags?: string[] }

function build(host: string, vendor: string, items: P[]): RawProduct[] {
  return items.map((p) => {
    const pid = (id += 1311);
    const [width, height] = IMAGE_SIZE[p.images[0].split('-')[0]];
    const images = p.images.map((name, i) => ({ id: pid * 10 + i, src: `http://${host}/cdn/shop/files/${name}.jpg?v=17`, width, height, alt: p.alt?.[i] === undefined ? p.title : p.alt[i], position: i + 1, variant_ids: [] as number[] }));
    const combos = (p.options ?? []).reduce<string[][]>((acc, o) => acc.flatMap((a) => o.values.map((v) => [...a, v])), [[]]);
    const variants = combos.map((c, i) => ({
      id: pid * 100 + i, title: c.length ? c.join(' / ') : 'Default Title', option1: c[0] ?? 'Default Title', option2: c[1] ?? null, option3: c[2] ?? null,
      price: p.price.toFixed(2), compare_at_price: p.was ? p.was.toFixed(2) : null, available: !(p.soldOut ?? []).some((s) => c.join(' / ').includes(s)), sku: `${vendor.slice(0, 2).toUpperCase()}-${pid % 10000}-${i + 1}`, grams: 300,
    }));
    return {
      id: pid, title: p.title, handle: p.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), body_html: p.body, vendor, product_type: p.type, tags: p.tags ?? [],
      options: p.options ?? [{ name: 'Title', values: ['Default Title'] }], variants, images, rating: p.rating ? { value: p.rating[0], count: p.rating[1] } : null, published_at: '2026-03-02T09:00:00+00:00',
    };
  });
}

const sock = { name: 'Size', values: ['S (36-38)', 'M (39-42)', 'L (43-47)'] };
export const demoStores: DemoStore[] = [
  {
    key: 'saltandflax', host: 'saltandflax.test', tagline: 'Washed linen for the house', brief: 'Beautiful and slow. Full-size photos everywhere, five apps loading in the head, and no word on delivery or returns.',
    shop: { name: 'Salt & Flax', domain: 'saltandflax.test', url: 'http://saltandflax.test', currency: 'GBP', moneyFormat: '£{{amount}}', locale: 'en' },
    theme: { name: 'Hearthside', version: '4.2.0', id: 151884201 },
    tokens: { background: '#f7f4ee', text: '#2c2a26', button: '#35506b', buttonText: '#ffffff', accent: '#a34a2e', headingFont: 'Gilda Display', bodyFont: 'Figtree', radius: 0 },
    hero: 'flax-hero', heroTitle: 'Linen that gets better every wash', heroText: 'Woven in small runs, washed twice before it reaches you.', aspect: '4 / 5',
    pages: {
      '/pages/about': { title: 'Our story', content: '<p>Salt & Flax is two sisters and a workshop in an old net loft by the harbour. We weave in small runs on four looms and wash everything twice, so it reaches you soft instead of stiff.</p><p>The flax grows in Normandy and is spun forty miles from the field. We know the farmer by name.</p><p>Linen should last. If a seam goes in the first five years, send it back and we will mend it for nothing.</p>' },
      '/pages/contact': { title: 'Contact', content: '<p>Write to hello@saltandflax.test and one of us will answer within one working day.</p>' },
      '/policies/shipping-policy': { title: 'Delivery', content: '<p>Delivery in the UK is £4.50, and free on orders over £75. Orders leave the workshop within two working days and arrive two to three days later.</p><p>We send to the EU for £12. Duties are paid by us, so nothing is asked of you at the door.</p>' },
      '/policies/refund-policy': { title: 'Returns and refunds', content: '<p>Live with it for 60 days. If it is not right, send it back washed or unwashed for a full refund. The return label is in the box and we pay for it.</p>' },
      '/policies/privacy-policy': { title: 'Privacy', content: '<p>We keep what we need to send your order and nothing else.</p>' },
    },
    products: build('saltandflax.test', 'Salt & Flax', [
      { title: 'Brick Linen Throw', type: 'Throws', price: 86, images: ['flax-throw', 'flax-throw-2'], body: '<p>A heavy, loose-woven throw with a hand-knotted fringe. It arrives soft and keeps softening for years.</p><ul><li>100% European flax linen</li><li>130 x 190 cm</li><li>Wash at 40, dry on the line</li></ul>', options: [{ name: 'Colour', values: ['Brick', 'Oat', 'Sea'] }], rating: [4.7, 128] },
      { title: 'Sage Linen Cushion', type: 'Cushions', price: 38, images: ['flax-cushion'], body: '<p>A plump square cushion with a feather pad and a hidden zip.</p>', options: [{ name: 'Size', values: ['45 cm', '55 cm'] }], rating: [4.6, 54] },
      { title: 'Striped Tea Towels', type: 'Kitchen', price: 24, images: ['flax-towel'], body: '<p>Two thirsty tea towels with woven stripes and hanging loops.</p>' },
      { title: 'Everyday Napkins, Set of Five', type: 'Kitchen', price: 42, was: 50, images: ['flax-napkins'], body: '<p>Five napkins in five colours, hemmed with mitred corners.</p>' },
      { title: 'Workroom Apron', type: 'Kitchen', price: 58, images: ['flax-apron'], body: '<p>A cross-back apron with one deep pocket, cut long enough to be useful.</p>', options: [{ name: 'Colour', values: ['Indigo', 'Oat'] }] },
      { title: 'Waffle Bath Sheet', type: 'Bath', price: 64, images: ['flax-bath'], body: '<p>A big, light bath sheet that dries before you need it again.</p>' },
      { title: 'Linen Bread Bag', type: 'Kitchen', price: 22, images: ['flax-bag'], body: '<p>Keeps a loaf from going stale or soggy. Drawstring top, two woven stripes.</p>' },
      { title: 'Farmhouse Tablecloth', type: 'Kitchen', price: 110, images: ['flax-cloth'], body: '<p>A plain weave tablecloth with a double indigo border.</p>', options: [{ name: 'Size', values: ['140 x 180 cm', '140 x 240 cm', '160 x 300 cm'] }] },
    ]),
  },
  {
    key: 'kettlewick', host: 'kettlewick.test', tagline: 'Slow coffee gear', brief: 'Loads quickly but search engines and screen readers get a raw deal: broken product data, repeated titles, missing alt text and faint grey type.',
    shop: { name: 'Kettlewick', domain: 'kettlewick.test', url: 'http://kettlewick.test', currency: 'EUR', moneyFormat: '€{{amount_with_comma_separator}}', locale: 'en' },
    theme: { name: 'Copperline', version: '2.8.1', id: 148220917 },
    tokens: { background: '#fffaf2', text: '#33211a', button: '#b5451f', buttonText: '#ffffff', accent: '#3d5a56', headingFont: 'Rethink Sans', bodyFont: 'Rethink Sans', radius: 10 },
    hero: 'kettle-hero', heroTitle: 'Better coffee, one slow pour at a time', heroText: 'Tools for people who like the making as much as the drinking.', aspect: '1 / 1',
    pages: {
      '/pages/about': { title: 'Our story', content: '<p>Kettlewick started in a repair shop. For eleven years we fixed other people\'s kettles, grinders and scales, and wrote down what broke.</p><p>Then we made a kettle that does not break there. Every part can be unscrewed and replaced, and we keep the parts for ten years.</p>' },
      '/pages/brew-guide': { title: 'Brew guide', content: '<p>Start with 15 g of coffee and 250 g of water just off the boil. Pour 40 g, wait half a minute, then pour the rest slowly in circles. It should take about three minutes.</p><p>Too sour? Grind finer. Too bitter? Grind coarser. Change one thing at a time.</p>' },
      '/pages/contact': { title: 'Contact', content: '<p>Write to workshop@kettlewick.test and a person who has used the thing will answer within one working day.</p>' },
      '/policies/shipping-policy': { title: 'Delivery', content: '<p>We send from Ghent. Belgium, the Netherlands and Germany take two days and cost €4.90. The rest of the EU takes three to five days and costs €8.90.</p>' },
      '/policies/refund-policy': { title: 'Returns and refunds', content: '<p>Brew with it for 30 days. If you do not get on, send it back used and we refund the price.</p>' },
      '/policies/privacy-policy': { title: 'Privacy', content: '<p>We keep what we need to send your order and nothing else.</p>' },
    },
    products: build('kettlewick.test', 'Kettlewick', [
      { title: 'Gooseneck Kettle', type: 'Kettles', price: 79, images: ['kettle-kettle', 'kettle-kettle-2'], alt: ['', null], body: '<p>A balanced stovetop kettle with a narrow spout, so the water lands where you aim it. Holds 900 ml, works on every hob including induction.</p>', options: [{ name: 'Finish', values: ['Brushed steel', 'Matt black'] }], rating: [4.8, 211] },
      { title: 'Ribbed Dripper', type: 'Drippers', price: 28, images: ['kettle-dripper'], alt: [''], body: '<p>A one-cup porcelain dripper with deep ribs that keep the paper off the wall.</p>', rating: [4.5, 89] },
      { title: 'Speckled Mug', type: 'Mugs', price: 19, images: ['kettle-mug', 'kettle-mug-2'], alt: ['', ''], body: '<p>A stoneware mug with a thumb-friendly handle. Holds 320 ml.</p>', options: [{ name: 'Glaze', values: ['Oatmeal', 'Lichen', 'Ember'] }], soldOut: ['Lichen'] },
      { title: 'Airtight Coffee Tin', type: 'Storage', price: 24, images: ['kettle-tin'], alt: [null], body: '<p>Holds 250 g of beans and keeps the air out.</p>' },
      { title: 'Wood Collar Server', type: 'Servers', price: 42, images: ['kettle-carafe'], alt: [''], body: '<p>A 600 ml glass server with a beech collar you can hold when it is hot.</p>' },
      { title: 'Hand Grinder', type: 'Grinders', price: 95, images: ['kettle-grinder'], alt: [''], body: '<p>Steel burrs, thirty clicks from espresso to press, and a walnut grip.</p>' },
      { title: 'Pocket Scale', type: 'Scales', price: 36, images: ['kettle-scale'], alt: [''], body: '<p>Weighs to a tenth of a gram and times the pour.</p>' },
      { title: 'Paper Filters, 100', type: 'Filters', price: 7, images: ['kettle-papers'], alt: [''], body: '<p>One hundred unbleached cone papers.</p>' },
    ]),
  },
  {
    key: 'motleyandstripe', host: 'motleyandstripe.test', tagline: 'Loud socks, quietly well made', brief: 'Clean code, poor selling: three sizes with no size help, the buy button far down the phone screen, no reviews in sight and an empty-handed cart.',
    shop: { name: 'Motley & Stripe', domain: 'motleyandstripe.test', url: 'http://motleyandstripe.test', currency: 'USD', moneyFormat: '${{amount}}', locale: 'en' },
    theme: { name: 'Bandstand', version: '1.6.3', id: 150071346 },
    tokens: { background: '#ffffff', text: '#2b2440', button: '#d23c27', buttonText: '#ffffff', accent: '#1f6f78', headingFont: 'Bagel Fat One', bodyFont: 'DM Sans', radius: 24 },
    hero: 'sock-hero', heroTitle: 'Life is short. Wear the loud ones.', heroText: 'Combed cotton, flat toe seams, and far too many colours.', aspect: '4 / 5',
    pages: {
      '/pages/about': { title: 'Our story', content: '<p>Motley & Stripe began with one drawer, forty odd socks and a refusal to buy any more black ones.</p><p>We knit in Porto on machines from the seventies, because they make a denser sock. Most of our pairs outlive the shoes.</p><p>Get a hole in the first year and we send you a new pair. You do not have to post the old one back.</p><p>Buying three? The Gift Box takes any three pairs for $38, ribbon included.</p>' },
      '/pages/contact': { title: 'Contact', content: '<p>Write to feet@motleyandstripe.test and a person will answer within one working day.</p>' },
      '/policies/shipping-policy': { title: 'Delivery', content: '<p>Orders leave within two working days and arrive three to five days later. Delivery is $4, or free from three pairs.</p>' },
      '/policies/refund-policy': { title: 'Returns and refunds', content: '<p>Send anything back unworn within 30 days for a full refund.</p>' },
      '/policies/privacy-policy': { title: 'Privacy', content: '<p>We keep what we need to send your order and nothing else.</p>' },
    },
    products: build('motleyandstripe.test', 'Motley & Stripe', [
      { title: 'Liquorice Stripe', type: 'Crew socks', price: 14, images: ['sock-liquorice'], body: '<p>Five colours, no two stripes the same width. Combed cotton with a flat toe seam.</p>', options: [sock], soldOut: ['L (43-47)'] },
      { title: 'Dotty Teal', type: 'Crew socks', price: 14, images: ['sock-dotty'], body: '<p>Cream and red dots on deep teal.</p>', options: [sock] },
      { title: 'Library Argyle', type: 'Crew socks', price: 16, images: ['sock-argyle'], body: '<p>The one your grandfather would have worn, if he had been braver.</p>', options: [sock] },
      { title: 'Zigzag Butter', type: 'Crew socks', price: 14, images: ['sock-zigzag'], body: '<p>Navy and red zigzags on butter yellow.</p>', options: [sock] },
      { title: 'Picnic Check', type: 'Crew socks', price: 16, was: 19, images: ['sock-checkers'], body: '<p>A tablecloth for your ankles.</p>', options: [sock] },
      { title: 'Mint Humbug', type: 'Crew socks', price: 14, images: ['sock-mint'], body: '<p>Cool mint with cream and red stripes.</p>', options: [sock], soldOut: ['L (43-47)'] },
      { title: 'Plum Polka', type: 'Crew socks', price: 14, images: ['sock-plum'], body: '<p>Plum with mustard dots.</p>', options: [sock] },
      { title: 'Gift Box of Three', type: 'Gifts', price: 38, images: ['sock-gift'], body: '<p>Pick any three pairs. We box them and tie the ribbon.</p>', options: [sock] },
    ]),
  },
];
export const demoStore = (key: string) => demoStores.find((s) => s.key === key || s.host === key);
