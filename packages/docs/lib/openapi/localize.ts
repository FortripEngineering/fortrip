import type { Lang } from "../i18n.ts";
import { translate } from "../reference/translate.ts";

/** The OpenAPI document with its summaries and descriptions in a language,
 *  for the reference pages; `/openapi.json` is the English one. Example
 *  values stay as they are. */
export function localizeDocument<T>(lang: Lang, node: T, key?: string): T {
  if (typeof node === "string") return (key === "summary" || key === "description" ? translate(lang, node) : node) as T;
  if (Array.isArray(node)) return node.map((item) => localizeDocument(lang, item)) as T;
  if (typeof node !== "object" || node === null) return node;
  return Object.fromEntries(
    Object.entries(node).map(([name, value]) => [name, name === "value" || name === "example" ? value : localizeDocument(lang, value, name)]),
  ) as T;
}
