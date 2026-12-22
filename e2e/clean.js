import { rmSync } from 'node:fs';
import { build } from 'vite';

rmSync('test-results/e2e-data', { recursive: true, force: true });
await build({ logLevel: 'warn', publicDir: false, build: { ssr: 'src/studio/preview.ts', outDir: 'test-results/built' } });
