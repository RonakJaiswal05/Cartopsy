import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const IMAGES = 'theme/demo/images';
/** All demo pictures in one file, so the page is four files instead of sixty-four. */
const pictures = (): string => JSON.stringify(Object.fromEntries(readdirSync(IMAGES).filter((f) => /_(400|800)\.jpg$/.test(f)).map((f) => [f, readFileSync(`${IMAGES}/${f}`, 'base64')])), null, 0);
const pack: Plugin = { name: 'pictures', generateBundle() { this.emitFile({ type: 'asset', fileName: 'pictures.json', source: pictures() }); } };

/** The studio as a page of static files that works without a server. */
export default defineConfig({
  root: 'artifact', base: './', publicDir: false, plugins: [react(), pack],
  build: { outDir: '../dist-artifact', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 1500, modulePreload: false, assetsInlineLimit: 1e6, rollupOptions: { output: { entryFileNames: 'studio.js', chunkFileNames: '[name].js', assetFileNames: 'studio[extname]', codeSplitting: false } } },
});
