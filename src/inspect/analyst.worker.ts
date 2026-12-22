import { parentPort } from 'node:worker_threads';
import type { Answer, Job } from './analyst.ts';
import { parsePage } from './parse.ts';
import { cleanProducts } from './products.ts';
import { runRules } from './rank.ts';

const answer = (a: Answer) => parentPort!.postMessage(a);
parentPort!.on('message', (job: Job) => {
  try {
    answer({ value: job.op === 'parse' ? parsePage(job.html, job.url) : job.op === 'products' ? cleanProducts((JSON.parse(job.json) as { products?: unknown })?.products) : runRules(job.facts) });
  } catch (e) {
    answer({ failed: String(e).slice(0, 300) });
  }
});
answer({ ready: true });
