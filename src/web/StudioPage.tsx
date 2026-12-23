import { useMemo } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { demoStores } from '../demo/catalogue.ts';
import type { Inspection } from '../inspect/crawl.ts';
import type { SectionInstance } from '../liquid/schema.ts';
import { toShop, type StudioShop } from '../studio/preview.ts';
import { post, useApi } from './api.ts';
import type { StoreRow } from './Home.tsx';
import Studio, { type SectionFile, type TestSetup } from './Studio.tsx';
import { Problem, Shell, useAccess, useTitle, Waiting } from './ui.tsx';

const FONTS: Record<string, string> = { 'Gilda Display': 'gilda-display:400', Figtree: 'figtree:400,600', 'Rethink Sans': 'rethink-sans:400,700', 'Bagel Fat One': 'bagel-fat-one:400', 'DM Sans': 'dm-sans:400,600' };
/** Demo pictures and fonts come from this server, not from the .test addresses, which only exist inside it. */
export const demoShops = (base: string): StudioShop[] => demoStores.map((s) => ({
  host: s.host, key: s.key, name: s.shop.name, currency: s.shop.currency, moneyFormat: s.shop.moneyFormat, products: s.products, tokens: s.tokens,
  imageUrl: (src, o) => `${base}/demo-cdn/${s.key}/files/${src.split('/').pop()!.split('?')[0]}?width=${o.width ?? 1400}`,
  fontCss: [s.tokens.headingFont, s.tokens.bodyFont].flatMap((f) => { const [file, weights = ''] = (FONTS[f] ?? '').split(':'); return weights.split(',').filter(Boolean).map((w) => `@font-face{font-family:'${f}';font-weight:${w};font-display:swap;src:url(${base}/demo-cdn/fonts/${file}-${w}.woff2) format('woff2')}`); }).join('\n'),
}));

export default function StudioPage({ section }: { section?: string }) {
  useTitle('Section studio');
  const [, go] = useLocation(), { inside, can } = useAccess();
  const query = new URLSearchParams(useSearch());
  const files = useApi<{ sections: SectionFile[] }>('/api/sections');
  const stores = useApi<{ stores: StoreRow[] }>('/api/stores');
  const host = query.get('shop') ?? demoStores[0].host;
  const isDemo = demoStores.some((s) => s.host === host);
  const row = stores.data?.stores.find((s) => s.host === host);
  const chosen = useApi<{ result: Inspection }>(!isDemo && row ? `/api/inspections/${row.runs[0].id}` : null);
  const shops = useMemo(() => {
    const others = (stores.data?.stores ?? []).filter((s) => !s.demo).map((s): StudioShop => (s.host === host && chosen.data ? toShop(s.host, chosen.data.result.profile) : { host: s.host, name: s.name, currency: 'USD', moneyFormat: '${{amount}}', products: [], tokens: demoStores[0].tokens }));
    return [...demoShops(location.origin), ...others];
  }, [stores.data, chosen.data, host]);
  const error = files.error ?? stores.error ?? chosen.error;
  if (error) return <Shell><Problem>{error}</Problem></Shell>;
  if (!files.data || !stores.data || (!isDemo && row && !chosen.data)) return <Shell><Waiting /></Shell>;
  const name = files.data.sections.some((s) => s.name === section) ? section! : 'sw-delivery-estimate';
  const to = (s: string, h: string) => go(`/studio/${s}?shop=${encodeURIComponent(h)}`);
  return (
    <Shell bare>
      <Studio sections={files.data.sections} shops={shops} section={name} shop={host} onSection={(s) => to(s, host)} onShop={(h) => to(name, h)}
        frame={{ src: '/preview-frame' }} collector={`${location.origin}/collect`}
        install={!inside ? undefined : async (shop, s, instance: SectionInstance) => { await post(`/api/demo/${shop.key}/install`, { section: s, instance }); const last = stores.data!.stores.find((x) => x.host === shop.host)?.runs[0]; return <>Installed. {last ? <Link href={`/i/${last.id}`}>Go back to the inspection</Link> : <Link href="/">Go to the start</Link>} and inspect again.</>; }}
        createTest={!can('tests') ? undefined : async (o) => { const { key } = await post<{ key: string }>('/api/experiments', { ...o, baseRate: 0.03, lift: 0.1, shareB: 0.5, goal: 'cart' }); return { key, name: o.name, control: o.control, shareB: 0.5 } satisfies TestSetup; }} />
    </Shell>
  );
}
