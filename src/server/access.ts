/** Who is asking, for the parts that are sold. Every module asks this and nothing else, so a new one cannot forget half of the rules. */
import type { Context } from 'hono';
import type { Feature } from '../plans/types.ts';

/** The owner of this copy, or a wallet. `id` is 'owner' or the wallet's id, never its code. */
export interface Holder { id: string; owner: boolean; features: Feature[]; /** Shops it may have checked every week. */ watches: number }
/** One reading of a shop that a holder may see in full. */
export interface Mine { id: string; host: string; name: string; started: number; findings: number; /** Out of 100, from the built-in checks. */ checks: number; /** Claude's mark, when it audited this one. */ score: number | null }
export interface Access {
  holder(c: Context): Holder | null;
  /** The holder, or an error the visitor can read: 401 without one, 403 without the feature. */
  must(c: Context, feature?: Feature): Holder;
  /** A visitor's network, for limits. */
  ip(c: Context): string;
  /** Lets a holder see a reading in full without spending a credit, such as a weekly check it is entitled to. */
  grant(inspection: string, holder: string): void;
  /** What a holder may see in full, newest first, at most 500. With a host, only that shop. */
  mine(holder: Holder, host?: string): Mine[];
  /** Reads a shop in the background with the built-in checks only. It never asks Claude. Returns the id; poll `status`. */
  read(url: URL, holder: Holder): string;
  status(inspection: string): 'queued' | 'running' | 'done' | 'failed' | 'gone';
}
