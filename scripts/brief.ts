/**
 * An audit without a key: writes everything Claude needs into one folder, so you
 * can ask the Claude you already have, and puts the answer back in the report.
 *
 *   npm run brief -- yourshop.com          writes data/briefs/yourshop.com
 *   npm run brief -- yourshop.com --save   reads data/briefs/yourshop.com/answer.json
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { describeShop, INSTRUCTIONS, pictures } from '../src/audit/brief.ts';
import { AuditAnswer } from '../src/audit/schema.ts';
import { verify } from '../src/audit/verify.ts';
import { openDb } from '../src/server/db.ts';

const stop = (message: string): never => { console.error(message); process.exit(1); };
const [who, flag] = process.argv.slice(2), dataDir = resolve(process.env.DATA_DIR || 'data');
if (!who) stop('Which shop? For example: npm run brief -- yourshop.com');
const file = join(dataDir, 'storewright.db');
if (!existsSync(file)) stop('Start Storewright and inspect the shop first.');
const db = openDb(file, true);
const row = db.prepare("SELECT id, host, result, reading FROM inspections WHERE (id = ? OR host = ? OR host = ?) AND status = 'done' AND reading IS NOT NULL ORDER BY started DESC").get(who, who, `www.${who}`) as { id: string; host: string; result: string; reading: string } | undefined;
if (!row) stop(`${who} has not been inspected yet. Do that first, then run this again.`);
const x = JSON.parse(row!.result), reading = JSON.parse(row!.reading), dir = join(dataDir, 'briefs', row!.host);

if (flag === '--save') {
  if (!existsSync(join(dir, 'answer.json'))) stop(`There is no answer.json in ${dir}.`);
  const answer = AuditAnswer.safeParse(JSON.parse(readFileSync(join(dir, 'answer.json'), 'utf8').replace(/^\s*```(?:json)?|```\s*$/g, '')));
  if (!answer.success) stop(`The answer does not have the right shape:\n${z.prettifyError(answer.error)}`);
  const audit = verify(answer.data!, reading, x, { model: 'Claude', at: Date.now(), saved: false });
  db.prepare("INSERT INTO audits (inspection_id, status, result, started, finished) VALUES (?, 'done', ?, ?, ?) ON CONFLICT (inspection_id) DO UPDATE SET status = 'done', error = NULL, result = excluded.result, finished = excluded.finished").run(row!.id, JSON.stringify(audit), Date.now(), Date.now());
  console.log(`Saved. ${audit.issues.length} issues, ${audit.checked.held} of ${audit.checked.claims} claims held.`);
  for (const d of audit.checked.dropped) console.log(`  Left out: ${d.what}. ${d.reason}`);
  console.log(`Open /i/${row!.id}`);
} else {
  mkdirSync(dir, { recursive: true });
  const shown = pictures(reading);
  for (const p of shown) copyFileSync(join(dataDir, 'shots', p.file), join(dir, p.file.slice(row!.id.length + 1)));
  writeFileSync(join(dir, 'brief.md'), `${INSTRUCTIONS}\n\nLook at the screenshots in this folder:\n${shown.map((p) => `- ${p.file.slice(row!.id.length + 1)}: ${p.label}`).join('\n')}\n\nWrite answer.json in this folder. It must fit this JSON Schema:\n${JSON.stringify(z.toJSONSchema(AuditAnswer))}\n\n${describeShop(reading, x)}\n`);
  console.log(`Written to ${dir}\n\nAsk your own Claude: "Read brief.md and the screenshots in this folder, then write answer.json."\nThen: npm run brief -- ${row!.host} --save`);
}
db.close();
