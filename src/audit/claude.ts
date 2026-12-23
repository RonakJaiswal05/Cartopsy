/** The only file that talks to the Claude API. The rest of the app knows it as a `Brain`, so tests can bring their own. */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { AuditAnswer } from './schema.ts';
import type { Picture } from './brief.ts';

export interface Usage { input: number; output: number; cacheRead: number; cacheWrite: number }
export interface Turn { role: 'user' | 'assistant'; text: string }
export interface Brain {
  model: string;
  /** The most an audit or an answer of this size can cost, in dollars. It is set aside before the call. */
  most(kind: 'audit' | 'chat', text: string, pictures: { w: number; h: number }[]): number;
  /** One try. An answer with the wrong shape throws an error that says `again`. */
  audit(ask: { system: string; text: string; pictures: (Picture & { data: string })[]; signal?: AbortSignal }): Promise<{ answer: AuditAnswer; model: string; cost: number }>;
  chat(ask: { system: string; context: string; turns: Turn[]; signal?: AbortSignal; onText: (s: string) => void }): Promise<{ cost: number }>;
}
/** A problem the reader may be told about. `cost` is what it cost all the same, or null when nobody knows. */
export class BrainError extends Error {
  cost: number | null; again: boolean;
  constructor(message: string, cost: number | null = 0, again = false) { super(message); this.cost = cost; this.again = again; }
}

/** Dollars for a million tokens: read, written, read from cache, put in cache. From Anthropic's price list, December 2026. */
const PRICES: Record<string, [number, number, number, number]> = { 'claude-opus-5-6': [4, 20, 0.2, 5], 'claude-opus-5-5': [4, 20, 0.2, 5], 'claude-sonnet-5-6': [2, 10, 0.1, 2.5], 'claude-haiku-5-5': [0.5, 2.5, 0.05, 0.625] };
/** A model we have no price for is counted as a dear one, so the daily limit still holds. */
const priceOf = (model: string) => PRICES[model] ?? [10, 50, 1, 12.5];
export const costOf = (model: string, u: Usage) => { const [i, o, r, w] = priceOf(model); return (u.input * i + u.output * o + u.cacheRead * r + u.cacheWrite * w) / 1e6; };
/** Claude sees a picture as patches of 28 by 28 pixels. */
export const pictureTokens = (p: { w: number; h: number }) => Math.min(4784, Math.ceil(p.w / 28) * Math.ceil(p.h / 28));

/** More tokens than a text is likely to have: words are cheap, and figures, signs and other scripts can cost a token for every byte. */
export function tokensAtMost(text: string): number {
  const words = text.match(/[A-Za-z\s]/g)?.length ?? 0, figures = text.match(/\d/g)?.length ?? 0;
  return Math.ceil(words / 2.5 + figures / 2 + (Buffer.byteLength(text) - words - figures));
}

const ROOM = { audit: 32_000, chat: 6000 };
const MINUTES = 60_000;

export function claude(o: { apiKey: string; model?: string; /** Answers the questions about an audit. A small model is enough there, and each paid audit comes with ten of them. */ askModel?: string; effort?: 'low' | 'medium' | 'high'; baseURL?: string }): Brain {
  const model = o.model || 'claude-opus-5-6', askModel = o.askModel || 'claude-haiku-5-5', effort = o.effort ?? 'medium';
  const client = new Anthropic({ apiKey: o.apiKey, baseURL: o.baseURL, timeout: 6 * MINUTES, maxRetries: 2 });
  // A shop that sells knives or medicine can trip a safety filter. The API then tries another model by itself.
  const fallback = { betas: ['server-side-fallback-2026-07-01' as const], fallbacks: 'default' as const };
  const common = { model, ...fallback };
  // The Haiku models have no fallback on the server, and the API refuses the field there.
  const asking = { model: askModel, ...(askModel.includes('haiku') ? {} : fallback) };
  const usage = (u: Anthropic.Beta.BetaUsage): Usage => ({ input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 });

  return {
    model,
    most: (kind, text, pictures) => { const [i, out, , w] = priceOf(kind === 'chat' ? askModel : model); return ((tokensAtMost(text) + pictures.reduce((n, p) => n + pictureTokens(p), 0) + 3000) * Math.max(i, w) + ROOM[kind] * out) / 1e6; },

    async audit({ system, text, pictures, signal }) {
      const r = await run({
        ...common, max_tokens: ROOM.audit, system,
        output_config: { effort, format: { type: 'json_schema', schema: betaZodOutputFormat(AuditAnswer).schema } },
        messages: [{ role: 'user', content: [
          { type: 'text', text },
          ...pictures.flatMap((p) => [{ type: 'text' as const, text: p.label }, { type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: p.data } }]),
          { type: 'text', text: 'Write the audit.' },
        ] }],
      }, signal);
      if (r.stop === 'refusal') throw new BrainError('Claude declined to audit this shop.', r.cost);
      if (r.stop !== 'end_turn') throw new BrainError('Claude did not finish the audit. Try again.', r.cost);
      try { return { answer: AuditAnswer.parse(JSON.parse(r.text)), model: r.model, cost: r.cost }; } catch { throw new BrainError('Claude did not finish the audit. Try again.', r.cost, true); }
    },

    async chat({ system, context, turns, signal, onText }) {
      const r = await run({
        ...asking, max_tokens: ROOM.chat, output_config: { effort: 'low' },
        // The shop is the same for every question, so it is read once and then taken from the cache.
        system: [{ type: 'text', text: system }, { type: 'text', text: context, cache_control: { type: 'ephemeral' } }],
        messages: turns.map((t) => ({ role: t.role, content: t.text })),
      }, signal, onText, askModel);
      if (r.stop === 'refusal') throw new BrainError('Claude declined to answer that.', r.cost);
      return { cost: r.cost };
    },
  };

  async function run(body: Parameters<typeof client.beta.messages.stream>[0], signal?: AbortSignal, onText?: (s: string) => void, asked = model) {
    let begun: Usage | null = null, said = 0;
    try {
      const stream = client.beta.messages.stream(body, { signal });
      stream.on('streamEvent', (e) => {
        if (e.type === 'message_start') begun = usage(e.message.usage);
        if (e.type === 'content_block_delta') said += JSON.stringify(e.delta).length;
      });
      if (onText) stream.on('text', onText);
      const r = await stream.finalMessage();
      return { text: r.content.filter((b) => b.type === 'text').at(-1)?.text ?? '', stop: r.stop_reason, model: r.model, cost: costOf(r.model, usage(r.usage)) };
    } catch (e) {
      // Broken off after it began: what was read is known. What was written is estimated from what arrived, with room for thinking we were not shown.
      const known = begun as Usage | null;
      throw explain(e, known && costOf(asked, { ...known, output: Math.max(known.output, said) + 1500 }));
    }
  }
}

/** `cost` is null when the answer never began. The API does not charge for an error it answers with, but a lost connection may have cost anything. */
function explain(e: unknown, cost: number | null): Error {
  if (e instanceof BrainError) return e;
  const none = cost ?? 0;
  if (e instanceof Anthropic.APIUserAbortError) return new BrainError('The audit was stopped.', cost);
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new BrainError('The Claude key was refused. Check ANTHROPIC_API_KEY.', none);
  if (e instanceof Anthropic.RateLimitError) return new BrainError('Claude is busy with other requests. Try again in a minute.', none);
  if (e instanceof Anthropic.APIConnectionError) return new BrainError('Claude could not be reached. Try again in a minute.', cost);
  if (e instanceof Anthropic.APIError) { console.error('[claude]', e.status, e.message); return new BrainError(/credit balance/i.test(e.message) ? 'The Claude account has no credit left.' : 'Claude could not do this one. Try again later.', none); }
  console.error('[claude]', e);
  return new BrainError('The audit stopped because of an unexpected error.', cost);
}
