import type { ReactNode } from 'react';
import { Link } from 'wouter';
import type { Feature, PlansView } from '../plans/types.ts';
import { useApi } from './api.ts';
import type { StoreRow } from './Home.tsx';
import { Arrow, Shell, useAccess, useTitle, Waiting } from './ui.tsx';

const what: Record<Feature, [title: string, text: string]> = {
  compare: ['Which shop would you buy from?', 'Put your shop next to one you compete with, or next to itself from last month.'],
  studio: ['Fixes you can put in your theme', 'The studio has ready-made sections for a Shopify theme. Set them up with your own colours and products, then download them.'],
  tests: ['Find out whether a change works', 'Show half your visitors a change, and see which half buys more.'],
  reports: ['Reports your clients can read', 'Turn an audit into a report with your own name and logo.'],
  clients: ['Your clients in one list', 'Keep the shops you work for together.'],
};
const and = (names: string[]) => names.join(', ').replace(/, ([^,]*)$/, ' and $1');

/** What a tool does and which pack has it, for somebody who does not have it. */
export function Gate({ feature, children }: { feature: Feature; children?: ReactNode }) {
  const packs = useApi<PlansView>('/api/plans').data?.packs.filter((p) => p.features.includes(feature)).map((p) => p.name) ?? [];
  const { wallet } = useAccess();
  useTitle(what[feature][0]);
  return (
    <Shell band={<>
      <span className="eyebrow">Comes with a pack</span>
      <h1>{what[feature][0]}</h1>
      <p className="lead">{what[feature][1]} {packs.length > 0 && `This comes with ${and(packs)}.`}</p>
      <p className="row gate__go"><Link className="btn btn--hot" href="/plans">See the plans <Arrow /></Link>{!wallet && <Link className="btn btn--quiet" href="/plans#have-h">I have a code</Link>}</p>
    </>}>{children}</Shell>
  );
}
/** Shows a page only to those who may use it, and says what it is to the others. */
export function Need({ feature, children }: { feature: Feature; children: ReactNode }) {
  const { ready, sells, can } = useAccess();
  if (!ready) return <Shell><Waiting /></Shell>;
  return sells && !can(feature) ? <Gate feature={feature} /> : children;
}

/** The practice shops next to each other, open to everybody. */
export function PracticePairs() {
  const stores = useApi<{ stores: StoreRow[] }>('/api/stores');
  const ready = stores.data?.stores.filter((s) => s.demo).flatMap((s) => { const r = s.runs.find((x) => x.score != null); return r ? [{ name: s.name, id: r.id, shot: s.shot }] : []; }) ?? [];
  const pairs = ready.flatMap((a, i) => ready.slice(i + 1).map((b) => [a, b] as const));
  if (!pairs.length) return stores.data || stores.error ? null : <Waiting />;
  return (
    <section aria-labelledby="try-h">
      <span className="eyebrow">Invented shops with full audits. Free to look at.</span>
      <h2 id="try-h">Try it with our practice shops</h2>
      <ul className="rows" role="list">{pairs.map(([a, b]) => <li key={a.id + b.id}><Link className="rows__item" href={`/versus/${a.id}/${b.id}`}><span className="rows__title">{a.name} next to {b.name}</span><Arrow /></Link></li>)}</ul>
    </section>
  );
}
