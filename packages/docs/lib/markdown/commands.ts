// A CLI command as Markdown: on the CLI page, or in the CLI section of the
// page of the operation it calls.
import type { Lang } from "../i18n.ts";
import { type CliCommand, commandIn } from "../reference/cli-commands.ts";
import { type Block, code, codeBlock, inline, link, paragraph, table, text } from "./mdast.ts";

/** The words around a command and a tool. A sentence with a link is its text
 *  before the link, the link's own, and what follows; it follows another
 *  sentence, after a space in English. */
export const COMMAND_WORDS = {
  en: {
    flags: ["Flag", "Field", "Description"],
    json: [" The JSON is the ", " object."],
    errors: [" Errors go to stderr with an ", "exit code", "."],
    mcpErrors: [" Errors are described in the ", "MCP results", "."],
  },
  zh: {
    flags: ["参数", "字段", "说明"],
    json: ["JSON 是", "对象。"],
    errors: ["错误输出到 stderr，并带有", "退出码", "。"],
    mcpErrors: ["错误的说明见 ", "MCP 返回结果", "。"],
  },
} as const satisfies Record<Lang, object>;

/** A command's usage, how it works, options and output, one after another, as
 *  `CommandBody` lays them out. */
export function commandBlocks(english: CliCommand, lang: Lang): Block[] {
  const command = commandIn(lang, english);
  const words = COMMAND_WORDS[lang];
  return [
    codeBlock(null, command.usage),
    ...(command.how ?? []).map((p) => paragraph(inline(p))),
    ...(command.flags
      ? [
          // Only a command that calls an operation has flags for input fields.
          table(
            words.flags.filter((_, i) => command.tool || i !== 1),
            command.flags.map(([flag, field, description]) => ({
              cells: [[code(flag)], ...(command.tool ? [[field ? code(field) : text("—")]] : []), inline(description)],
            })),
          ),
        ]
      : []),
    paragraph([
      ...inline(command.output),
      ...(command.schema
        ? [
            // An operation's page shows the object above, under its responses.
            ...(command.tool
              ? []
              : [text(words.json[0]), link(command.schema.href, text(command.schema.title)), text(words.json[1])]),
            text(words.errors[0]),
            link("/errors#exit-codes", text(words.errors[1])),
            text(words.errors[2]),
          ]
        : []),
    ]),
  ];
}
