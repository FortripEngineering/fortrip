// The components a page keeps as JSX (see `Widget`), with the Markdown
// they stand for: what the Markdown text and the search records hold.
import { TOOLS, type ToolName } from "@fortrip/agent-contract";
import type { PhrasingContent } from "mdast";

import type { Lang } from "../i18n.ts";
import { EXAMPLE_LANGUAGES, exampleCode } from "../reference/examples.ts";
import { TOOL_INPUTS } from "../reference/input-docs.ts";
import { RESPONSE_DOCS } from "../reference/response-docs.ts";
import { type FieldRow, inputRows } from "../reference/schema-rows.ts";
import { translate } from "../reference/translate.ts";
import {
  type Block,
  code,
  codeBlock,
  inline,
  joined,
  list,
  paragraph,
  strong,
  text,
  type Widget,
  widget,
} from "./mdast.ts";

/**
 * The rows of a field list, by name: `response:<schemas id>` (a response
 * object) or `input:<tool>` (a tool's input).
 */
export function fieldRows(of: string): FieldRow[] {
  const [kind, name] = of.split(":");
  if (kind === "response") {
    const doc = RESPONSE_DOCS.find((d) => d.id === name);
    if (doc) return doc.rows;
  } else if (kind === "input" && name && TOOLS.some((t) => t.name === name)) {
    return inputRows(TOOL_INPUTS[name as ToolName]);
  }
  throw new Error(`Unknown field list: ${of}`);
}

/** The words of a field list around its rows. */
export const FIELD_WORDS = {
  en: { when: "when", required: "required", optional: "optional" },
  zh: { when: "当", required: "必填", optional: "可选" },
} as const satisfies Record<Lang, Record<string, string>>;

/** What a field accepts beyond its type, in a language. */
function metaIn(lang: Lang, meta: string): string {
  if (lang === "en") return meta;
  const each = meta.startsWith("each ") ? "每个" : "";
  return (
    each +
    translate(lang, meta.replace(/^each /, ""))
      .replace(/^matches /, "匹配 ")
      .replace(/^default /, "默认 ")
      .replace(/^([\d–≤≥ ]+) chars$/, "$1 个字符")
      .replace(/^([\d–≤≥ ]+) items$/, "$1 项")
  );
}

/** The rows of a field list with their words in a language. */
export function fieldRowsIn(lang: Lang, of: string): FieldRow[] {
  return fieldRows(of).map((row) => ({
    ...row,
    description: translate(lang, row.description),
    meta: row.meta.map((meta) => metaIn(lang, meta)),
  }));
}

/** A field's constraint, its pattern or default value as code: "matches `^[A-Z]{2}$`". */
function constraint(meta: string): PhrasingContent[] {
  const value = /^((?:each |每个)?(?:matches|default|匹配|默认) )(.+)$/.exec(meta);
  return value ? [text(value[1] as string), code(value[2] as string)] : [text(meta)];
}

/** A field list, shown as `<Fields of="…" lang="…" />`. */
export const fields = (of: string, lang: Lang): Widget => widget("Fields", { of, lang });

/** The language a component was given; a page that names none is English. */
export const langOf = (lang: string | undefined): Lang => (lang === "zh" ? "zh" : "en");

interface WidgetText {
  /** The widget as Markdown, in mdast. */
  blocks: (attributes: Record<string, string>) => Block[];
  /** Whether search indexes it (code is not). */
  searchable: boolean;
}

export const WIDGETS: Record<string, WidgetText> = {
  Fields: {
    searchable: true,
    blocks: ({ of = "", lang }) => [
      list(
        fieldRowsIn(langOf(lang), of).map((row) => [
          code(row.path),
          text(row.variant ? ` (${FIELD_WORDS[langOf(lang)].when} ` : " ("),
          code(row.type),
          text(row.badge ? `, ${FIELD_WORDS[langOf(lang)][row.badge]})` : ")"),
          ...(row.description ? [text(": "), ...inline(row.description)] : []),
          ...(row.meta.length > 0 ? [text(" "), ...joined(row.meta.map(constraint), " · ")] : []),
        ]),
      ),
    ],
  },
  Example: {
    searchable: false,
    blocks: ({ name = "" }) =>
      EXAMPLE_LANGUAGES.flatMap((language) => [
        paragraph([strong(text(language.label))]),
        codeBlock(language.lang, exampleCode(name, language)),
      ]),
  },
};

/** The attributes of a widget, each a string literal. */
export function attributesOf(node: Widget): Record<string, string> {
  return Object.fromEntries(node.attributes.map((a) => [a.name, a.value]));
}
