import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Where the site lives on its host: '/Cartopsy/' on GitHub Pages, '/' on a domain of its own. */
export const pagesBase = `/${(process.env.PAGES_BASE ?? '/Cartopsy/').replace(/^\/+|\/+$/g, '')}/`.replace('//', '/');

/** Pictures are written in the components as "/shots/…" and "/brand/…". Under a sub-path they need it in front. Links go through the router, which adds it itself. */
const underBase: Plugin = {
  name: 'under-base', enforce: 'pre',
  transform(code, id) {
    if (!/\/src\/web\/[^?]*\.tsx$/.test(id)) return;
    return { code: code.replace(/(["'`])\/(shots|brand)\//g, `$1${pagesBase}$2/`), map: null };
  },
};

/** The read-only demo for a host that only serves files. scripts/build-pages.ts runs this and adds the saved data. */
export default defineConfig({
  base: pagesBase, plugins: [underBase, react()], define: { 'import.meta.env.VITE_STATIC': '"1"' },
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 700 },
});
