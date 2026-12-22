import { expect, test } from '@playwright/test';

test('a first visit inspects the three practice shops by itself', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Measure a shop before you change it.');
  await expect.poll(async () => ((await (await page.request.get('/api/demo')).json()).stores.length), { timeout: 5000 }).toBe(3);
  await expect.poll(async () => {
    const { stores } = await (await page.request.get('/api/stores')).json();
    return stores.length;
  }, { timeout: 110_000, intervals: [1500] }).toBe(3);
});
