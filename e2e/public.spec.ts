/** The site as strangers meet it, with audits by a stand-in for Claude that speaks the real API's language. */
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { fakeClaude } from '../test/helpers/fake-claude.ts';
import { watch } from './helpers.ts';

const PORT = 5490, HOME = `http://localhost:${PORT}`, PASSWORD = 'a long test password', DATA = 'test-results/public-data';
const answer = (JSON.parse(readFileSync('src/demo/audits/kettlewick.json', 'utf8')) as { answer: { issues: { title: string; quote: string | null }[] } }).answer;
answer.issues[1] = { ...answer.issues[1], title: 'A claim that is not true', quote: 'Voted best kettle of the year' };
let server: ChildProcess, api: Awaited<ReturnType<typeof fakeClaude>>, output = '';
test.beforeAll(async () => {
  rmSync(DATA, { recursive: true, force: true });
  api = await fakeClaude((body) => ({ text: body.output_config.format ? JSON.stringify(answer) : 'Darken the text first. <b>Then</b> show the promise.' }));
  server = spawn(process.execPath, ['--import', 'tsx', 'src/server/index.ts'], { env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT), DATA_DIR: DATA, PUBLIC_ORIGIN: HOME, ADMIN_PASSWORD: PASSWORD, PUBLIC_AUDITS: '1', ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: api.url } });
  for (const s of [server.stdout!, server.stderr!]) s.on('data', (d) => (output += d));
  await expect.poll(() => fetch(`${HOME}/api/session`).then((r) => r.status, () => 0), { timeout: 20_000 }).toBe(200);
});
test.afterAll(() => { server.kill(); api.close(); });

test.use({ actionTimeout: 10_000 });
test('a visitor checks a shop for free without reaching Claude, and the audit of the owner leaves the untrue part out', async ({ page, playwright }) => {
  test.setTimeout(150_000);
  // The server reads the practice shops when it first starts.
  await expect.poll(async () => ((await (await fetch(`${HOME}/api/stores`)).json()) as { stores: { runs: { score: number | null }[] }[] }).stores.filter((s) => s.runs[0]?.score).length, { timeout: 60_000 }).toBe(3);
  // A repaired practice shop has no saved audit, so Claude is really asked.
  const owner = await playwright.request.newContext({ baseURL: HOME, extraHTTPHeaders: { origin: HOME } });
  expect((await owner.post('/login', { form: { password: PASSWORD } })).ok()).toBe(true);
  expect((await owner.post('/api/demo/kettlewick/repair', { data: { repairs: ['seo'] } })).status()).toBe(200);

  const problems = watch(page);
  await page.emulateMedia({ reducedMotion: 'reduce' }); // so the contrast check does not catch a sticker half faded in
  await page.goto(HOME);
  await expect(page.getByRole('link', { name: 'Studio' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Log in' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByLabel('Link to the shop').fill('kettlewick.test');
  await page.getByRole('button', { name: 'Check it free' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Reading kettlewick/);
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(/Reading/, { timeout: 120_000 });
  await expect(page.getByRole('heading', { name: /measured findings/ })).toBeVisible();
  // A visitor's check never reaches Claude.
  await page.waitForTimeout(1500);
  expect(api.asked).toHaveLength(0);
  await expect(page.getByText(/This audit cost/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Make a client report' })).toHaveCount(0);

  // The owner has it audited. A practice shop is the shop window, so the visitor sees the result too.
  const id = new URL(page.url()).pathname.split('/').pop()!;
  expect((await owner.post(`/api/inspections/${id}/audit`, { data: {} })).status()).toBe(200);
  await expect.poll(async () => ((await (await owner.get(`/api/inspections/${id}`)).json()) as { audit: { status: string } }).audit.status, { timeout: 30_000 }).toBe('done');
  await page.reload();
  await expect(page.locator('summary', { hasText: /Half the text is too pale/ })).toBeVisible();
  await expect(page.getByText('A claim that is not true')).toBeHidden();
  await page.getByText('See what was left out').click();
  await expect(page.getByText('A claim that is not true')).toBeVisible();
  // Own questions are for the owner and for buyers.
  expect((await page.request.post(`/api/inspections/${id}/ask`, { data: { turns: [{ role: 'user', text: 'What first?' }] }, headers: { origin: HOME } })).status()).toBe(403);
  expect(await (await owner.post(`/api/inspections/${id}/ask`, { data: { turns: [{ role: 'user', text: 'What first?' }] } })).text()).toContain('Darken the text first.');
  const asked = api.asked.map((a) => a.body);
  expect(asked[0].messages[0].content.filter((c: { type: string }) => c.type === 'image').length).toBeGreaterThan(5);
  expect(asked.at(-1).messages).toEqual([{ role: 'user', content: 'What first?' }]);
  expect(asked.at(-1).model).toBe('claude-haiku-5-5');
  expect(problems).toEqual([]);
  expect(output).not.toMatch(/\[uncaught\]|\[audit\]|test-key/);
});
