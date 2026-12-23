import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { Currency, Feature, PlansView, WalletView } from '../plans/types.ts';
import { api } from './api.ts';

/** The header, the plans and a report show the same credits, so they share one answer. Undefined means not known yet, null means this browser has no code. */
interface State { wallet?: WalletView | null; error?: string }
let state: State = {}, asking: Promise<void> | null = null;
const watchers = new Set<() => void>();
const put = (next: State) => { state = next; for (const w of watchers) w(); };
export const setWallet = (wallet: WalletView | null) => put({ wallet });
export const loadWallet = () => (asking ??= api<{ wallet: WalletView | null }>('/api/wallet', { stay: true }).then((r) => put({ wallet: r.wallet }), (e: Error) => put({ ...state, error: e.message })).finally(() => { asking = null; }));

export function useWallet(on = true) {
  const now = useSyncExternalStore(useCallback((f: () => void) => { watchers.add(f); return () => watchers.delete(f); }, []), () => state);
  useEffect(() => { if (on && state.wallet === undefined && !state.error) void loadWallet(); }, [on]);
  return now;
}
export const showCode = () => api<{ code: string }>('/api/wallet/show', { method: 'POST', stay: true });

export const credits = (n: number) => `${n} ${n === 1 ? 'credit' : 'credits'}`;
/** Prices come in hundredths. Whole amounts are written without them. */
export const money = (hundredths: number, currency: Currency) => new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: hundredths % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(hundredths / 100);
export const providerName: Record<NonNullable<PlansView['payments']>, string> = { stripe: 'Stripe', razorpay: 'Razorpay' };
export const featureName: Record<Feature, string> = { compare: 'Two shops side by side, and before and after', studio: 'Studio with ready-made sections', tests: 'A/B tests', reports: 'Client reports with your own logo', clients: 'A list of your clients' };

/** The report somebody came from to buy a credit, to lead them back after paying. */
const FROM = 'plans:from';
export const rememberShop = (id: string, name: string) => { try { sessionStorage.setItem(FROM, JSON.stringify({ id, name })); } catch { /* then there is only no way back */ } };
export const rememberedShop = (): { id: string; name: string } | null => { try { const v = JSON.parse(sessionStorage.getItem(FROM) ?? 'null'); return typeof v?.id === 'string' && typeof v.name === 'string' ? v : null; } catch { return null; } };
