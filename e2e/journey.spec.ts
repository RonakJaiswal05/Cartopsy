import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { latest, watch } from './helpers.ts';

test('find a fault, build the fix, install it, and prove it', async ({ page, context }) => {
  test.setTimeout(110_000);
  const problems = watch(page);
  await page.goto('/');
  await page.getByRole('listitem').filter({ hasText: 'Motley' }).first().getByRole('link', { name: 'Read the audit' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Motley & Stripe' })).toBeVisible();
  const first = page.url().split('/').pop()!;
  await page.getByRole('tab', { name: /Measured/ }).click();
  await page.locator('summary', { hasText: 'Sizes are offered with no help choosing' }).click();
  await page.getByRole('link', { name: 'Build the fix in the studio' }).click();
  await expect(page).toHaveURL(/studio\/sw-size-help\?shop=motleyandstripe\.test/);

  const frame = page.frameLocator('iframe');
  await expect(frame.locator('.shopify-section').first()).toBeVisible();
  const label = page.getByLabel('Button text').or(page.getByLabel('Link text')).or(page.getByLabel('Label')).first();
  await label.fill('Which size am I?');
  await expect(frame.getByText('Which size am I?').first()).toBeVisible();
  await page.getByRole('button', { name: /^Install in Motley/ }).click();
  await expect(page.getByRole('status').filter({ hasText: /installed/i })).toBeVisible();

  await page.goto(`/i/${first}#measured`);
  await page.getByRole('checkbox', { name: /Product layout/ }).check();
  await page.getByRole('button', { name: 'Inspect again' }).last().click();
  await expect(page).not.toHaveURL(new RegExp(first));
  await expect(page.getByRole('heading', { level: 1, name: 'Motley & Stripe' })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('summary', { hasText: 'Sizes are offered with no help choosing' })).toHaveCount(0);
  await page.getByRole('link', { name: /Compare with \d/ }).click();
  await expect(page.getByRole('heading', { name: /\d+ fixed/ })).toBeVisible();
  await expect(page.getByText('Sizes are offered with no help choosing')).toBeVisible();

  await page.goto(`/i/${await latest(page, 'motleyandstripe.test')}`);
  await page.getByRole('button', { name: 'Make a client report' }).click();
  await page.getByLabel('Prepared for').fill('Motley <b>& Stripe');
  await page.getByLabel('Name', { exact: true }).fill('Harbour Lane Studio');
  await page.getByLabel(/^Logo/).setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
  await page.getByRole('button', { name: 'Make the report' }).click();
  const link = page.getByRole('link', { name: 'Open the report' });
  const href = (await link.getAttribute('href'))!;
  const pdf = await context.request.get(`${href}/report.pdf`);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
  await page.goto(href);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Shop inspection for Motley <b>& Stripe');
  await expect(page.getByText('Harbour Lane Studio').first()).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('read an audit: the proof, new words, doubts, a test plan and a question', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const problems = watch(page);
  await page.goto(`/i/${await latest(page, 'saltandflax.test')}`);
  await expect(page.getByText('out of 100')).toBeVisible();
  const fix = page.locator('details', { hasText: 'Sixty days to return it' });
  await fix.locator('summary').click();
  await expect(page.getByText('Not found on this page')).toBeVisible();
  // Opening a fix shows its mark, and pressing a mark opens its fix.
  const marks = page.getByRole('button', { name: /^Problem \d+: / }), pressed = page.locator('.mark[aria-pressed="true"]');
  await expect(pressed).toBeInViewport();
  const other = marks.and(page.locator('[aria-pressed="false"]')).first(), n = /\d+/.exec((await other.textContent())!)![0];
  await other.locator('.n').click();
  await expect(pressed).toContainText(`Problem ${n}:`);
  await expect(page.locator('details.fix[open]')).toHaveCount(1);
  await expect(page.locator('details.fix[open] summary')).toContainText(new RegExp(`^${n}`));
  await page.getByRole('tab', { name: /What to fix/ }).press('ArrowRight');
  await expect(page.getByRole('heading', { name: /texts, rewritten from what is true about the shop/ })).toBeVisible();
  await page.getByRole('button', { name: 'Copy the new text' }).first().click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('we mend it for nothing');
  await page.getByRole('tab', { name: 'Ask', exact: true }).click();
  await page.getByRole('button', { name: 'What should I fix first?' }).click();
  await expect(page.getByText('Three lines under the Add to cart button')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Three lines under the Add to cart button')).toBeVisible();
  await page.getByRole('tab', { name: /Tests/ }).click();
  await page.getByRole('link', { name: 'Plan this test' }).last().click();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('How far from free delivery');
  expect(problems).toEqual([]);
});

test('two shops next to each other', async ({ page }) => {
  await page.goto('/versus');
  await page.getByRole('link', { name: / next to / }).click();
  await expect(page.getByRole('heading', { name: 'What Claude thought of each' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Fine at/ })).toHaveCount(2);
});

test('the checks can be narrowed by area and by word, and every one stays in the page', async ({ page }) => {
  await page.goto('/checks');
  const rules = page.locator('.rule');
  await expect(rules.first()).toBeVisible();
  const all = await rules.count();
  expect(all).toBeGreaterThan(30);
  await page.getByRole('group', { name: 'Show one area' }).getByRole('button', { name: /^Cart/ }).click();
  await expect(page.getByRole('heading', { level: 2, name: /^Cart/ })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: /^Speed/ })).toBeHidden();
  await page.getByLabel('Search the checks').fill('no such word');
  await page.getByRole('button', { name: 'Show all checks' }).click();
  await expect(page.getByRole('status')).toHaveText(`All ${all} checks`);
  await page.getByRole('heading', { level: 3, name: 'No word on returns' }).click();
  await expect(page.locator('.rule[open]').getByRole('heading', { name: 'What to do' })).toBeVisible();
  expect(await rules.count()).toBe(all);
});

test('the exported zip holds a complete section with the chosen settings', async ({ page }) => {
  await page.goto('/studio/sw-faq?shop=kettlewick.test');
  await expect(page.frameLocator('iframe').locator('.shopify-section')).toBeVisible();
  await page.getByLabel('Heading', { exact: true }).fill('Asked at the counter');
  await expect(page.frameLocator('iframe').getByText('Asked at the counter')).toBeVisible();
  await page.getByRole('button', { name: 'Get the section' }).click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download zip' }).click()]);
  const files = unzipSync(readFileSync((await file.path())!));
  expect(Object.keys(files).sort()).toEqual(['README.md', 'sections/sw-faq.liquid']);
  const liquid = strFromU8(files['sections/sw-faq.liquid']);
  expect(liquid).toContain('"default": "Asked at the counter"');
  expect(liquid).toContain('{% schema %}');
});

test('edits survive a reload, and the preview can be driven from the keyboard', async ({ page }) => {
  await page.goto('/studio/sw-faq?shop=kettlewick.test');
  const heading = page.getByLabel('Heading', { exact: true });
  await heading.fill('Kept');
  const slider = page.getByRole('slider', { name: 'Preview width in pixels' });
  const before = Number(await slider.getAttribute('aria-valuenow'));
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => Number(await slider.getAttribute('aria-valuenow'))).not.toBe(before);
  await page.waitForTimeout(500);
  await page.reload();
  await expect(heading).toHaveValue('Kept');
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(heading).not.toHaveValue('Kept');
});

test('broken Liquid is explained and does not break the studio', async ({ page }) => {
  await page.goto('/studio/sw-faq?shop=kettlewick.test');
  await page.getByRole('button', { name: 'Code' }).click();
  const code = page.locator('#code');
  await code.fill((await code.inputValue()).replace('{%- if', '{%- iff'));
  await expect(page.getByRole('alert').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get the section' })).toBeDisabled();
});

test('private addresses are refused in plain words', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('textbox').first().fill('http://169.254.169.254/latest');
  await page.getByRole('button', { name: 'Audit it' }).first().click();
  await expect(page.getByRole('alert')).toContainText(/private/);
});

test('a test needs its numbers before it needs visitors', async ({ page }) => {
  await page.goto('/tests/demo-size-help');
  await expect(page.getByText('These visitors are made up.').first()).toBeVisible();
  await page.getByRole('button', { name: /Same truth, d/ }).click();
  await expect(page.getByRole('heading', { name: 'The counts' })).toBeVisible();
});
