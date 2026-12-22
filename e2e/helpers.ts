import type { Page } from '@playwright/test';
export const latest = async (page: Page, host: string): Promise<string> => {
  const { stores } = await (await page.request.get('/api/stores')).json();
  return stores.find((s: { host: string }) => s.host === host).runs[0].id;
};
/** Fails a test on any script error or blocked resource, not only on what it looks at. */
export function watch(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  return problems;
}
