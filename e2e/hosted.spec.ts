/** The production server as someone would put it online: password, client links, and requests meant to stop it. */
import { spawn, type ChildProcess } from 'node:child_process';
import http from 'node:http';
import { rmSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { BRAND } from '../src/brand.ts';

const PORT = 5390, HOME = `http://localhost:${PORT}`, PASSWORD = 'a long test password', DATA = 'test-results/hosted-data';
let server: ChildProcess, output = '';
test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  rmSync(DATA, { recursive: true, force: true });
  server = spawn(process.execPath, ['--import', 'tsx', 'src/server/index.ts'], { env: { ...process.env, NODE_ENV: 'production', PORT: String(PORT), DATA_DIR: DATA, PUBLIC_ORIGIN: HOME, ADMIN_PASSWORD: PASSWORD, TRUST_PROXY: '1' } });
  for (const s of [server.stdout!, server.stderr!]) s.on('data', (d) => (output += d));
  await expect.poll(() => fetch(`${HOME}/login`).then((r) => r.status, () => 0), { timeout: 20_000 }).toBe(200);
});
test.afterAll(() => { server.kill(); });
const raw = (path: string) => new Promise<number>((resolve, reject) => http.get({ host: '127.0.0.1', port: PORT, path, headers: { host: `localhost:${PORT}` }, agent: false }, (r) => { r.resume(); resolve(r.statusCode!); }).on('error', reject));

test('bad addresses do not stop it', async () => {
  for (const p of ['/%', '/%E0%A4%A', '//', '/r/%', '/shots/%', '/api/%', '/demo-cdn/%/files/%']) expect(await raw(p), p).toBeLessThan(500);
  expect(await raw('/')).toBe(200);
  expect(server.exitCode).toBeNull();
});

test('asks for the password, then works, and a client report needs none', async ({ page, browser }) => {
  test.setTimeout(150_000);
  await page.goto(HOME);
  await expect(page.getByRole('heading', { name: `Log in to ${BRAND.name}` })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toHaveText('That is not the password.');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Find out why');
  await expect(page.getByRole('link', { name: 'Visit the shop' })).toHaveCount(0);

  type Stores = { stores: { runs: { id: string }[] }[] };
  await expect.poll(async () => ((await (await page.request.get(`${HOME}/api/stores`)).json()) as Stores).stores.length, { timeout: 100_000 }).toBeGreaterThan(0);
  const { stores } = (await (await page.request.get(`${HOME}/api/stores`)).json()) as Stores;
  const made = await page.request.post(`${HOME}/api/reports`, { headers: { origin: HOME }, data: { inspection: stores[0].runs[0].id, client: 'A client' } });
  const { token } = (await made.json()) as { token: string };

  const client = await (await browser.newContext()).newPage();
  const refused: string[] = [];
  client.on('response', (r) => { if (r.status() >= 400) refused.push(r.url()); });
  await client.goto(`${HOME}/r/${token}`);
  await expect(client.getByRole('heading', { level: 1 })).toContainText('Shop audit');
  await client.waitForLoadState('networkidle');
  expect(refused).toEqual([]);
  const pdf = await client.request.get(`${HOME}/r/${token}/report.pdf`);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
  expect((await client.request.get(`${HOME}/api/stores`)).status()).toBe(401);

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByLabel('Password')).toBeVisible();
  expect(output).not.toContain('[uncaught]');
});
