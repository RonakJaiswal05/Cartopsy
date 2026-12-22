/**
 * Reads pages and runs the rules in a separate thread. A stranger wrote the
 * HTML, and some HTML is built to take minutes to read. In here that costs one
 * inspection its page; the server keeps answering everybody else.
 */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { GuardError } from '../net/guard.ts';
import type { RawProduct } from '../liquid/objects.ts';
import type { runRules } from './rank.ts';
import type { Doc, Facts } from './types.ts';

export type Job = { op: 'parse'; html: string; url: string } | { op: 'products'; json: string } | { op: 'judge'; facts: Facts };
export type Answer = { ready: true } | { value: unknown } | { failed: string };

export function startAnalyst(limitMs = 10_000) {
  let worker: Worker | null = null, stopped = false;
  let line: Promise<unknown> = Promise.resolve();
  const boot = () => new Promise<Worker>((resolve, reject) => {
    const w = new Worker(new URL('./analyst.worker.ts', import.meta.url), {
      execArgv: ['--import', pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href], stdout: false,
      resourceLimits: { maxOldGenerationSizeMb: 384, maxYoungGenerationSizeMb: 64, stackSizeMb: 4 },
    });
    const timer = setTimeout(() => { void w.terminate(); reject(new Error('The analyst did not start')); }, 20_000);
    w.once('message', () => { clearTimeout(timer); w.off('error', reject); resolve(w); });
    w.once('error', reject);
    w.unref();
  });
  const one = async (job: Job): Promise<unknown> => {
    if (stopped) throw new Error('The inspection is over');
    const w = (worker ??= await boot());
    return new Promise((resolve, reject) => {
      const quit = () => {
        done();
        if (worker === w) worker = null;
        w.on('error', () => {});
        void w.terminate();
        reject(new GuardError('unreadable', 'This page is built in a way that takes too long to read.'));
      };
      const hear = (a: Answer) => { done(); 'value' in a ? resolve(a.value) : reject(new GuardError('unreadable', 'This page is built in a way we could not read.')); };
      const timer = setTimeout(quit, limitMs);
      const done = () => { clearTimeout(timer); w.off('message', hear); w.off('error', quit); w.off('exit', quit); };
      w.on('message', hear); w.on('error', quit); w.on('exit', quit);
      w.postMessage(job);
    });
  };
  const ask = <T>(job: Job): Promise<T> => { const next = line.then(() => one(job)); line = next.catch(() => {}); return next as Promise<T>; };
  return {
    parse: (html: string, url: string) => ask<Doc>({ op: 'parse', html, url }),
    products: (json: string) => ask<RawProduct[]>({ op: 'products', json }),
    judge: (facts: Facts) => ask<ReturnType<typeof runRules>>({ op: 'judge', facts }),
    stop: () => { stopped = true; const w = worker; worker = null; return w?.terminate(); },
  };
}
