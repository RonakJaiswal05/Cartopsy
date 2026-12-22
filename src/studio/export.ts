/**
 * Turns what is on screen in the studio into files for a theme. The chosen
 * values become the section's own defaults and preset, so adding it in the
 * theme editor gives exactly what was previewed.
 */
import { splitSection, type SectionInstance, type SectionSchema, type Setting } from '../liquid/schema.ts';

/** Shopify does not accept defaults for these; the merchant picks them after adding the section. */
const PICKED_LATER = new Set(['product', 'product_list', 'collection', 'collection_list', 'image_picker', 'page', 'blog', 'article', 'link_list', 'video', 'url', 'metaobject', 'metaobject_list']);

const schemaTag = /\{%-?\s*schema\s*-?%\}[\s\S]*?\{%-?\s*endschema\s*-?%\}/;
export const writeSchema = (source: string, schema: SectionSchema) => source.replace(schemaTag, () => `{% schema %}\n${JSON.stringify(schema, null, 2)}\n{% endschema %}`);

function withDefaults(settings: Setting[] = [], values: Record<string, unknown>): Setting[] {
  return settings.map((s) => {
    if (!s.id || PICKED_LATER.has(s.type) || !(s.id in values)) return s;
    const { default: _, ...rest } = s;
    const v = values[s.id];
    return v == null || v === '' ? rest : { ...rest, default: v };
  });
}
const presetValues = (settings: Setting[] = [], values: Record<string, unknown>) =>
  Object.fromEntries(settings.filter((s) => s.id && !PICKED_LATER.has(s.type) && values[s.id] != null && values[s.id] !== '').map((s) => [s.id!, values[s.id!]]));

export function customise(source: string, instance: SectionInstance): string {
  const { schema } = splitSection(source);
  const next: SectionSchema = { ...schema, settings: withDefaults(schema.settings, instance.settings) };
  const preset = { ...(schema.presets?.[0] ?? { name: schema.name }) };
  delete preset.settings;
  delete preset.blocks;
  if (instance.blocks.length) {
    preset.blocks = instance.blocks.map((b) => {
      const settings = presetValues(schema.blocks?.find((x) => x.type === b.type)?.settings, b.settings);
      return Object.keys(settings).length ? { type: b.type, settings } : { type: b.type };
    });
  }
  next.presets = [preset];
  return writeSchema(source, next);
}

/** Things the merchant still has to choose, in the words the theme editor uses. */
export function pickedLater(schema: SectionSchema): string[] {
  const names = (settings: Setting[] = [], prefix = '') => settings.filter((s) => s.id && PICKED_LATER.has(s.type) && s.type !== 'url').map((s) => prefix + s.label);
  return [...names(schema.settings), ...(schema.blocks ?? []).flatMap((b) => names(b.settings, `${b.name}: `))];
}

const where: Record<string, string> = {
  'sw-sticky-buy-bar': 'Add it anywhere on the product template. It pins itself to the bottom of the screen.',
  'sw-delivery-estimate': 'Place it directly under the product information section.',
  'sw-size-help': 'Place it directly under the product information section.',
  'sw-product-gallery': 'Place it above the product information, and hide the theme\'s own media block so pictures do not appear twice.',
  'sw-free-shipping-progress': 'Add it to the cart template, or to the header group to show it on every page.',
};
export function installSteps(name: string, schema: SectionSchema, experiment = false): string[] {
  const picks = pickedLater(schema);
  return [
    'In Shopify admin, open Online Store > Themes. On your theme, choose the three dots, then Duplicate. Work on the copy.',
    'On the copy, choose the three dots, then Edit code.',
    `Under Sections, choose Add a new section, name it ${name}, and replace everything in the new file with the contents of ${name}.liquid.`,
    `Save, then open Customize and go to the ${schema.enabled_on?.templates?.[0] ?? (name.includes('shipping') ? 'cart' : 'product')} template. Choose Add section, then "${schema.name}".`,
    where[name.replace(/-ab$/, '')] ?? 'Drag it to where it should appear.',
    ...(picks.length ? [`Choose what only you can choose: ${picks.join(', ')}.`] : []),
    ...(experiment ? ['Add the customer events pixel from pixel.js under Settings > Customer events, so purchases are counted.'] : []),
    'Read every word once. Example text has to become true for your products before shoppers see it.',
    'Check it on a phone, then publish the copy when you are happy.',
  ];
}
export const readme = (name: string, schema: SectionSchema, experiment = false) =>
  `# ${schema.name}\n\nA Shopify Online Store 2.0 section. No app, no libraries, no tracking${experiment ? ' beyond the test you set up' : ''}.\n\n## Install\n\n${installSteps(name, schema, experiment).map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\n## Remove\n\nRemove the section in Customize, then delete sections/${name}.liquid. Nothing else was changed.\n`;
