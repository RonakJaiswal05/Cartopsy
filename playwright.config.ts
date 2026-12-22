import { defineConfig } from '@playwright/test';

const PORT = 5290;
export default defineConfig({
  testDir: 'e2e', outputDir: 'test-results/runs', timeout: 60_000, fullyParallel: true, workers: 3, reporter: [['list']], retries: 0,
  use: { baseURL: `http://localhost:${PORT}`, trace: 'off', viewport: { width: 1360, height: 860 } },
  projects: [{ name: 'first-run', testMatch: /setup\.ts/ }, { name: 'app', dependencies: ['first-run'] }],
  // The production build, with an empty database, exactly as a new visitor gets it.
  webServer: { command: 'npm run build && npm start', env: { PORT: String(PORT), DATA_DIR: 'test-results/e2e-data' }, url: `http://localhost:${PORT}`, reuseExistingServer: !!process.env.E2E_REUSE, timeout: 60_000 },
});
