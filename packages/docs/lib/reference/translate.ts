import type { Lang } from "../i18n.ts";
import zh from "./zh.json" with { type: "json" };

const ZH: ReadonlyMap<string, string> = new Map(Object.entries(zh));

/** A sentence of the contract or of the docs' own data in a language: its
 *  Chinese is in `zh.json`, by the English. A sentence that isn't there stays
 *  English, and `i18n.test.ts` fails on the page that shows it. */
export function translate(lang: Lang, text: string): string {
  return lang === "zh" ? (ZH.get(text) ?? text) : text;
}
