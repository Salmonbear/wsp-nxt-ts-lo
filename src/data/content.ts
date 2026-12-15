// Pages built from the old Plasmic CMS (see scripts/cms-to-content.py). No runtime calls: every page is
// prerendered from src/data/content.json at build time.
import data from "./content.json";

export interface QuoteCard { title: string; subtitle: string; text: string; source: string; advice: string; example: string }
export interface QuotePage { slug: string; old: string; h1: string; topic: string; intro: string; cards: QuoteCard[]; title: string; description: string }
export interface ArticleEntry { slug: string; old: string; h1: string; title: string; description: string; html: string }

export const quotePages = data.quotes as QuotePage[];
export const vowPages = data.vows as ArticleEntry[];
export const traditionPages = data.traditions as ArticleEntry[];
export const examplePages = data.examples as ArticleEntry[];

export const SECTIONS = {
  vows: { path: "/vows", kicker: "Wedding Vows", pages: vowPages },
  traditions: { path: "/traditions", kicker: "Wedding Traditions", pages: traditionPages },
  examples: { path: "/examples", kicker: "Speech Examples", pages: examplePages },
} as const;
