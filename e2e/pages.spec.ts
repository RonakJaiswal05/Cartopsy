import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { latest, watch } from './helpers.ts';

const pages: Record<string, (id: string) => string> = {
  home: () => '/', 'audit fixes': (id) => `/i/${id}`, 'audit words': (id) => `/i/${id}#words`, 'audit doubts': (id) => `/i/${id}#doubts`, 'audit tests': (id) => `/i/${id}#tests`, measured: (id) => `/i/${id}#measured`, ask: (id) => `/i/${id}#ask`, 'two shops': () => '/versus', versus: (id) => `/versus/${id}/${id}`, comparison: (id) => `/compare/${id}/${id}`, studio: () => '/studio/sw-comparison-table?shop=kettlewick.test', tests: () => '/tests', 'test detail': () => '/tests/demo-size-help', checks: () => '/checks', missing: () => '/nowhere',
};
for (const [name, path] of Object.entries(pages)) for (const [size, viewport] of Object.entries({ desktop: { width: 1360, height: 860 }, tablet: { width: 768, height: 1024 }, phone: { width: 390, height: 844 }, small: { width: 320, height: 640 } })) {
  test(`${name} on ${size}: no errors, no sideways scroll, no accessibility violations`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const problems = watch(page);
    await page.goto(path(await latest(page, 'kettlewick.test')));
    await expect(page.getByRole('heading', { level: 1 })).toBeAttached();
    if (name === 'studio') await expect(page.frameLocator('iframe').locator('.sw-cmp, [class*="sw-"]').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    const wide = await page.evaluate(() => {
      const w = document.documentElement.clientWidth;
      return document.documentElement.scrollWidth > w ? [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > w + 1).slice(0, 5).map((e) => `${e.tagName}.${e.className}`) : [];
    });
    expect(wide).toEqual([]);
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).exclude('iframe').analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    // An address that leads nowhere now answers 404, which the browser notes in its console.
    expect(problems.filter((x) => !(name === 'missing' && /status of 404/.test(x)))).toEqual([]);
  });
}
