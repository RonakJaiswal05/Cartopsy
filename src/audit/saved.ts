/** Audits of the practice shops, written by Claude beforehand. They cost nothing to show and go through the same checks as a live one. */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AuditAnswer } from './schema.ts';

export interface Saved { at: string; answer: AuditAnswer; asks: { q: string; a: string }[] }
const cache = new Map<string, Saved | null>();
export function savedAudit(key: string): Saved | null {
  if (!/^[a-z]+$/.test(key)) return null;
  const known = cache.get(key);
  if (known !== undefined) return known;
  const path = resolve(`src/demo/audits/${key}.json`);
  let saved: Saved | null = null;
  if (existsSync(path)) { const raw = JSON.parse(readFileSync(path, 'utf8')) as Saved; saved = { ...raw, answer: AuditAnswer.parse(raw.answer) }; }
  cache.set(key, saved);
  return saved;
}
