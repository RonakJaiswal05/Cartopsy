export type PageKind = 'home' | 'collection' | 'product' | 'cart';
export interface Box { x: number; y: number; w: number; h: number }
export interface Spot { selector: string; html: string; text?: string; box?: Box }

/** Read from the HTML alone. Available with or without a browser. */
export interface Doc {
  title: string; description: string | null; canonical: string | null; lang: string | null; viewport: string | null; robots: string | null;
  h1: Spot[]; headings: { level: number; text: string; selector: string }[];
  jsonld: { raw: string; data: unknown; error: string | null }[];
  images: { src: string; html: string; selector: string; alt: string | null; hidden: boolean; width: boolean; height: boolean; loading: string | null; srcset: boolean; gallery: boolean }[];
  scripts: { src: string; html: string; blocking: boolean }[];
  styles: { href: string; html: string; blocking: boolean }[];
  unnamed: Spot[]; links: { href: string; text: string }[]; mainText: string; text: string; htmlBytes: number;
  buy: Spot | null; price: Spot | null; addForm: Spot | null; productImages: number; optionValues: string[];
  soldOutShown: boolean; sticky: boolean; themeName: string | null; themeVersion: string | null; currency: string | null; signals: string[];
}
export interface ViewImage extends Spot { src: string; naturalW: number; naturalH: number; cssW: number; cssH: number; loading: string; inFirstScreen: boolean; bytes: number }
/** Measured in a real browser. */
export interface View {
  device: 'phone' | 'desktop'; shot: string; width: number; height: number; screen: number; dpr: number;
  lcpMs: number | null; lcp: (Spot & { url: string; lazy: boolean }) | null; cls: number; shifted: Spot[]; fcpMs: number | null; loadMs: number | null; longTaskMs: number;
  resources: Resource[]; transferBytes: number; images: ViewImage[]; lowContrast: (Spot & { ratio: number; needs: number; color: string; background: string })[];
  smallTargets: Spot[]; smallText: Spot[]; overflow: number; overflowBy: Spot | null; buy: Spot | null; price: Spot | null; h1: Spot | null; footer: Spot | null; addForm: Spot | null; cartMain: Spot | null; blocked: number; timedOut: boolean;
  /** Readable pieces of the page and where they are. */
  texts: { t: string; box: Box }[]; views: { file: string; device: 'phone' | 'desktop'; from: number; w: number; h: number }[];
}
export interface Resource { url: string; type: string; bytes: number; ms: number; blocking: boolean; thirdParty: boolean; app: string | null }
export interface PageFacts { kind: PageKind; url: string; status: number; ttfbMs: number; doc: Doc; /** Unavailable variants according to products.json. */ soldOut?: number; phone?: View; desktop?: View }
export interface Tokens { background: string; text: string; button: string; buttonText: string; accent: string; headingFont: string; bodyFont: string; radius: number; fontFaces?: { family: string; weight: string; style: string; url: string }[] }
export interface Facts { host: string; url: string; isShopify: boolean; signals: string[]; theme: { name: string; version: string | null } | null; pages: PageFacts[]; productsJson: boolean; robotsBlocked: string[]; browser: boolean; reviewsKnown: boolean }

export type Area = 'Speed' | 'Images' | 'Search' | 'Accessibility' | 'Product page' | 'Trust' | 'Cart' | 'Mobile';
export type Effort = 'minutes' | 'an hour' | 'a day';
export type Evidence =
  | { type: 'region'; shot: string; shotW: number; shotH: number; box: Box; label: string }
  | { type: 'snippet'; code: string; selector?: string; label?: string }
  | { type: 'table'; columns: string[]; rows: (string | number)[][]; label?: string }
  | { type: 'measure'; label: string; value: number; unit: string; good: number; poor: number };
/** What a rule reports. */
export interface Problem {
  page: PageKind; url: string; summary: string; evidence: Evidence[];
  /** How bad this instance is, 0 to 1. A rule that only knows "missing" uses 1. */
  extent: number; confidence?: number;
}
export interface Rule {
  id: string; area: Area; title: string; why: string;
  /** Judgement, 1 to 5: how directly this stands between a shopper and a purchase. The reason is shown to the reader. */
  impact: 1 | 2 | 3 | 4 | 5; impactReason: string;
  confidence: number; effort: Effort; fix: string; code?: string; section?: string; needsBrowser?: boolean;
  check(facts: Facts): Problem | null;
}
export interface Finding extends Omit<Rule, 'check' | 'confidence' | 'needsBrowser'>, Problem { confidence: number; reach: number; score: number }
