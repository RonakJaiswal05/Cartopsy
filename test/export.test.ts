import { describe, expect, it } from 'vitest';
import { lintSchema, presetInstance, splitSection } from '../src/liquid/schema.ts';
import { customise } from '../src/studio/export.ts';
import { buildExperiment } from '../src/studio/experiment.ts';
import { sectionNames, sectionSource } from '../src/demo/server.ts';
import { checkSections } from '../scripts/theme-check.ts';

const all = sectionNames().map((name) => ({ name, source: sectionSource(name) }));

describe('exported files', () => {
  it('ships ten sections', () => expect(all).toHaveLength(10));

  it('keeps every shipped, customised and experiment file clean under Shopify theme-check', async () => {
    const files: Record<string, string> = {};
    for (const { name, source } of all) {
      const { schema } = splitSection(source);
      const inst = presetInstance(schema);
      for (const s of schema.settings ?? []) if (s.type === 'color') inst.settings[s.id!] = '#123456';
      files[`${name}-custom.liquid`] = customise(source, inst).replaceAll(`sections.${name}.`, `sections.${name}-custom.`);
      for (const control of ['variant', 'nothing'] as const) {
        const out = buildExperiment(source, name, inst, { ...inst, settings: { ...inst.settings } }, { key: 'demo', collector: 'https://example.test/collect', control });
        const file = control === 'variant' ? out.name : `${out.name}-n`;
        files[`${file}.liquid`] = control === 'variant' ? out.source : out.source.replaceAll(`sections.${out.name}.`, `sections.${file}.`);
        expect(lintSchema(splitSection(out.source).schema), out.name).toEqual([]);
      }
    }
    const offenses = await checkSections('theme/sections', files);
    expect(offenses).toEqual([]);
  }, 60_000);

  it('would notice a broken file (negative control)', async () => {
    const bad = await checkSections('theme/sections', { 'bad.liquid': '{% assign x = 1 %}{{ y | nope }}<img src="a.png">{% schema %}{ "name": 5 }{% endschema %}' });
    expect(new Set(bad.map((o) => o.file))).toEqual(new Set(['bad.liquid']));
    expect(bad.length).toBeGreaterThan(3);
  });

  it('turns the chosen values into defaults and presets, and drops empty ones', () => {
    const source = sectionSource('sw-faq');
    const inst = presetInstance(splitSection(source).schema);
    inst.settings.heading = 'Asked often';
    inst.settings.intro = '';
    inst.blocks = [{ id: 'x', type: 'question', settings: { question: 'Is it {{ safe }}?', answer: '<p>Yes</p>' } }];
    const { schema } = splitSection(customise(source, inst));
    expect(schema.settings!.find((s) => s.id === 'heading')!.default).toBe('Asked often');
    expect(schema.settings!.find((s) => s.id === 'intro')).not.toHaveProperty('default');
    expect(schema.presets![0].blocks).toEqual([{ type: 'question', settings: { question: 'Is it {{ safe }}?', answer: '<p>Yes</p>' } }]);
    expect(lintSchema(schema)).toEqual([]);
  });
});
