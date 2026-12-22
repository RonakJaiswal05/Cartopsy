/**
 * What Claude is asked to return: a Zod schema that the API enforces. What reaches
 * a reader is made from it by verify.ts, so nothing gets there without being looked up.
 */
import { z } from 'zod';
import { LENSES, SECTIONS, type Lens, type Section } from './types.ts';

const lens = z.enum(Object.keys(LENSES) as [Lens, ...Lens[]]);
const section = z.enum(Object.keys(SECTIONS) as [Section, ...Section[]]).nullable();
const page = z.number().int().describe('The number of the page this is about');
const level = z.enum(['high', 'medium', 'low']);

export const AuditAnswer = z.object({
  shop: z.object({
    sells: z.string().describe('What the shop sells, in one plain sentence'),
    buyer: z.string().describe('Who it is for, as far as the pages show'),
    promise: z.string().describe('The strongest honest reason to buy here, found anywhere in the shop'),
  }),
  verdict: z.string().describe('Two or three sentences for the owner: what is working, what holds sales back most, what to do first'),
  lenses: z.array(z.object({ lens, score: z.number().int().describe('1 to 10'), reason: z.string().describe('One sentence') })),
  issues: z.array(z.object({
    title: z.string().describe('The problem in under ten words, as a shopper would feel it'),
    lens, page,
    what: z.string().describe('What is on the page, or not, in one or two sentences'),
    why: z.string().describe('What it does to somebody deciding whether to buy'),
    fix: z.string().describe('What to do, concretely enough to start today'),
    impact: level, certainty: level, effort: z.enum(['minutes', 'an hour', 'a day']),
    quote: z.string().nullable().describe('One unbroken piece of text copied exactly from that page that shows the problem. Every issue needs at least one of quote, missing, seen or check'),
    missing: z.array(z.string()).describe('When the problem is that something is not said: the words you looked for and did not find. Otherwise empty'),
    missing_from: z.enum(['page', 'shop']).describe('Whether those words are missing from this page or from every page you were given. Without missing words: page'),
    seen: z.string().nullable().describe('When only a screenshot shows it: what you see there'),
    near: z.string().nullable().describe('Words copied exactly from the page, next to where the problem is or where the fix belongs'),
    check: z.string().nullable().describe('The id of a measured finding that this is about'),
    section,
  })),
  rewrites: z.array(z.object({
    page, place: z.string().describe('For example: headline on the home page'), before: z.string().describe('The words on the page now, copied exactly'),
    after: z.string().describe('Your version, ready to paste'), why: z.string().describe('One sentence'),
  })),
  doubts: z.array(z.object({
    question: z.string().describe('In the words of a shopper'), answer: z.enum(['answered', 'hard to find', 'not answered']),
    page: page.nullable().describe('Where the answer is. Null when it is not answered'), quote: z.string().nullable().describe('The answer, copied exactly from that page'),
    say: z.string().describe('The line to put where the question comes up. Empty when it is already answered there'),
  })),
  tests: z.array(z.object({
    name: z.string(), page, because: z.string().describe('What you saw that makes this worth testing'), change: z.string(), expect: z.string().describe('What shoppers should do differently'),
    measure: z.enum(['cart', 'order']), section,
  })),
  strengths: z.array(z.object({ title: z.string(), page, detail: z.string().describe('Why it works on a shopper'), quote: z.string().nullable() })),
});
export type AuditAnswer = z.infer<typeof AuditAnswer>;
