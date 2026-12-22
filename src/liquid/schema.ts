/**
 * Section schema: read it out of a .liquid file, check it, and turn it into
 * the settings and blocks a merchant would start with.
 */
export interface SettingOption { value: string; label: string; group?: string }
export interface Setting {
  type: string; id?: string; label?: string; default?: unknown; info?: string; content?: string; placeholder?: string;
  options?: SettingOption[]; min?: number; max?: number; step?: number; unit?: string; limit?: number; visible_if?: string; accept?: string[];
}
export interface BlockSchema { type: string; name?: string; limit?: number; settings?: Setting[] }
export interface PresetBlock { type: string; settings?: Record<string, unknown> }
export interface SectionSchema {
  name: string; tag?: string; class?: string; limit?: number; settings?: Setting[]; blocks?: BlockSchema[]; max_blocks?: number;
  presets?: { name: string; settings?: Record<string, unknown>; blocks?: PresetBlock[] }[];
  enabled_on?: { templates?: string[]; groups?: string[] }; disabled_on?: { templates?: string[]; groups?: string[] };
  locales?: Record<string, Record<string, unknown>>;
}
export interface SectionParts { markup: string; css: string; js: string; schema: SectionSchema; schemaText: string }
export interface BlockInstance { id: string; type: string; settings: Record<string, unknown> }
export interface SectionInstance { settings: Record<string, unknown>; blocks: BlockInstance[] }

const blockTag = (name: string) => new RegExp(`\\{%-?\\s*${name}\\s*-?%\\}([\\s\\S]*?)\\{%-?\\s*end${name}\\s*-?%\\}`, 'g');

export function splitSection(source: string): SectionParts {
  const take = (name: string) => {
    const found: string[] = [];
    source = source.replace(blockTag(name), (_, body: string) => (found.push(body.trim()), ''));
    return found;
  };
  const schemas = take('schema');
  if (schemas.length !== 1) throw new Error(schemas.length ? 'A section may contain only one {% schema %} tag.' : 'The section has no {% schema %} tag.');
  let schema: SectionSchema;
  try {
    schema = JSON.parse(schemas[0]);
  } catch (e) {
    throw new Error(`The schema is not valid JSON: ${(e as Error).message}`);
  }
  const css = take('stylesheet').join('\n');
  const js = take('javascript').join('\n');
  source = source.replace(blockTag('doc'), '');
  return { markup: source.trim(), css, js, schema, schemaText: schemas[0] };
}

const DISPLAY_ONLY = new Set(['header', 'paragraph']);
export const INPUT_TYPES = new Set([
  'checkbox', 'number', 'radio', 'range', 'select', 'text', 'textarea', 'article', 'blog', 'collection', 'collection_list', 'color', 'color_background', 'color_scheme',
  'font_picker', 'html', 'image_picker', 'inline_richtext', 'link_list', 'liquid', 'metaobject', 'metaobject_list', 'page', 'product', 'product_list', 'richtext', 'text_alignment', 'url', 'video', 'video_url',
]);

/** The rules Shopify enforces on upload that are easy to break by hand. */
export function lintSchema(schema: SectionSchema): string[] {
  const errors: string[] = [];
  if (!schema.name) errors.push('The section has no name.');
  else if (schema.name.length > 25) errors.push(`The section name is ${schema.name.length} characters; Shopify allows 25.`);
  const check = (settings: Setting[] = [], where: string) => {
    const seen = new Set<string>();
    for (const s of settings) {
      if (DISPLAY_ONLY.has(s.type)) {
        if (!s.content) errors.push(`${where}: a ${s.type} has no content.`);
        continue;
      }
      if (!INPUT_TYPES.has(s.type)) errors.push(`${where}: "${s.type}" is not a setting type.`);
      if (!s.id) { errors.push(`${where}: a ${s.type} setting has no id.`); continue; }
      if (seen.has(s.id)) errors.push(`${where}: "${s.id}" is used twice.`);
      seen.add(s.id);
      if (!s.label) errors.push(`${where}: "${s.id}" has no label.`);
      if (s.default === '') errors.push(`${where}: "${s.id}" has an empty default, which Shopify rejects.`);
      if (s.type === 'range') {
        const { min, max, step = 1 } = s;
        if (min == null || max == null || s.default == null) errors.push(`${where}: range "${s.id}" needs min, max and default.`);
        else {
          const steps = (max - min) / step;
          if (steps > 100) errors.push(`${where}: range "${s.id}" has more than 101 steps.`);
          const at = (Number(s.default) - min) / step;
          if (at < 0 || at > steps || Math.abs(at - Math.round(at)) > 1e-9) errors.push(`${where}: the default of range "${s.id}" is not on a step.`);
        }
        if (s.unit && s.unit.length > 3) errors.push(`${where}: the unit of "${s.id}" is longer than 3 characters.`);
      }
      if ((s.type === 'select' || s.type === 'radio') && !s.options?.some((o) => o.value === s.default)) errors.push(`${where}: the default of "${s.id}" is not one of its options.`);
      if ((s.type === 'richtext' && s.default != null && !/^\s*<(p|ul|ol|h[1-6])[\s>]/.test(String(s.default)))) errors.push(`${where}: the default of richtext "${s.id}" must start with a block element.`);
      if (s.type === 'url' && s.default != null && !['/collections', '/collections/all'].includes(String(s.default))) errors.push(`${where}: the default of url "${s.id}" must be /collections or /collections/all.`);
    }
  };
  check(schema.settings, 'Section');
  const types = new Set<string>();
  for (const b of schema.blocks ?? []) {
    if (types.has(b.type)) errors.push(`Block type "${b.type}" is declared twice.`);
    types.add(b.type);
    check(b.settings, `Block "${b.type}"`);
  }
  for (const p of schema.presets ?? []) {
    for (const b of p.blocks ?? []) if (!types.has(b.type) && !b.type.startsWith('@')) errors.push(`Preset "${p.name}" uses an unknown block "${b.type}".`);
    const ids = new Set((schema.settings ?? []).map((s) => s.id));
    for (const id of Object.keys(p.settings ?? {})) if (!ids.has(id)) errors.push(`Preset "${p.name}" sets an unknown setting "${id}".`);
  }
  return errors;
}

export const settingDefaults = (settings: Setting[] = []) =>
  Object.fromEntries(settings.filter((s) => s.id && !DISPLAY_ONLY.has(s.type)).map((s) => [s.id!, s.default ?? (s.type === 'checkbox' ? false : s.type === 'text' || s.type === 'textarea' ? '' : null)]));

let blockCounter = 0;
export const newBlock = (schema: SectionSchema, type: string, settings: Record<string, unknown> = {}): BlockInstance => ({
  id: `b${(++blockCounter).toString(36)}`, type, settings: { ...settingDefaults(schema.blocks?.find((b) => b.type === type)?.settings), ...settings },
});

/** What "Add section" gives a merchant: defaults, then the first preset on top. */
export function presetInstance(schema: SectionSchema): SectionInstance {
  const preset = schema.presets?.[0];
  return {
    settings: { ...settingDefaults(schema.settings), ...preset?.settings },
    blocks: (preset?.blocks ?? []).filter((b) => !b.type.startsWith('@')).map((b) => newBlock(schema, b.type, b.settings)),
  };
}

/** visible_if supports the comparisons theme settings actually use: `{{ section.settings.x == 'y' and section.settings.z }}`. */
export function isVisible(setting: Setting, section: Record<string, unknown>, block: Record<string, unknown> = {}): boolean {
  if (!setting.visible_if) return true;
  const expr = setting.visible_if.replace(/^\s*\{\{-?|-?\}\}\s*$/g, '').trim();
  const value = (token: string): unknown => {
    token = token.trim();
    const quoted = token.match(/^(['"])(.*)\1$/);
    if (quoted) return quoted[2];
    if (token === 'true' || token === 'false') return token === 'true';
    if (/^-?[\d.]+$/.test(token)) return Number(token);
    if (token === 'blank' || token === 'nil') return null;
    const path = token.match(/^(section|block)\.settings\.([\w-]+)$/);
    return path ? (path[1] === 'section' ? section : block)[path[2]] : undefined;
  };
  const empty = (v: unknown) => v == null || v === '';
  const test = (clause: string) => {
    const m = clause.match(/^(.+?)\s*(==|!=|>=|<=|>|<)\s*(.+)$/);
    if (!m) { const v = value(clause); return v !== false && !empty(v); }
    const [a, b] = [value(m[1]), value(m[3])];
    const same = b === null ? empty(a) : a === b;
    switch (m[2]) {
      case '==': return same;
      case '!=': return !same;
      case '>': return Number(a) > Number(b);
      case '<': return Number(a) < Number(b);
      case '>=': return Number(a) >= Number(b);
      default: return Number(a) <= Number(b);
    }
  };
  return expr.split(/\s+or\s+/).some((part) => part.split(/\s+and\s+/).every(test));
}
