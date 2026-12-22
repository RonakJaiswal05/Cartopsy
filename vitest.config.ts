import { defineConfig } from 'vitest/config';
export default defineConfig({ test: {
    // Starting Chrome for the first time on a busy build machine can take longer than the usual 10 seconds.
    hookTimeout: 90_000, include: ['test/**/*.test.ts'], testTimeout: 20_000 } });
