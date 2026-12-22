/** Runs Shopify's official theme-check, with every check switched on, over the section library. */
import { mkdtempSync, cpSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { themeCheckRun } from '@shopify/theme-check-node';

export async function checkSections(dir: string, extra: Record<string, string> = {}) {
  // A copy in an otherwise empty theme, so only our files are judged.
  const root = mkdtempSync(join(tmpdir(), 'storewright-theme-'));
  try {
    cpSync(resolve(dir), join(root, 'sections'), { recursive: true });
    for (const [name, source] of Object.entries(extra)) writeFileSync(join(root, 'sections', name), source);
    mkdirSync(join(root, 'locales'));
    writeFileSync(join(root, 'locales', 'en.default.json'), '{}');
    writeFileSync(join(root, '.theme-check.yml'), 'extends: theme-check:all\n');
    const { offenses } = await themeCheckRun(root);
    return offenses.map((o) => ({ file: o.uri.split('/').pop()!, check: o.check, severity: o.severity, message: o.message, line: o.start.line + 1 }));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (process.argv[1]?.endsWith('theme-check.ts')) {
  const offenses = await checkSections('theme/sections');
  for (const o of offenses) console.log(`${['error', 'warning', 'info'][o.severity]}  ${o.file}:${o.line}  ${o.check}  ${o.message}`);
  console.log(offenses.length ? `${offenses.length} offenses` : 'theme-check: no offenses');
  process.exit(offenses.length ? 1 : 0);
}
