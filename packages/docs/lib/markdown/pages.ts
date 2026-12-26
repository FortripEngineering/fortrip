// The Markdown of the generated pages: a command's (rendered by
// `CommandPage`) and an operation's (rendered by Fumadocs OpenAPI, then
// `OperationSurfaces`). Each is built from the data its page shows.
import { ORDER_HTTP, PUBLIC_ORIGINS, type ToolName } from "@fortrip/agent-contract";
import type { PhrasingContent } from "mdast";

import type { Lang } from "../i18n.ts";
import { answers, OPERATIONS } from "../openapi/build.ts";
import { contentSentence, SURFACE_HEADINGS, toolSentence } from "../prose/mcp-content.ts";
import { inputAnchor } from "../reference/api-docs.ts";
import { CLI_COMMANDS, type CliCommand, commandIn } from "../reference/cli-commands.ts";
import { MCP_TOOLS } from "../reference/mcp-tools.ts";
import { MERCHANT_NOTES } from "../reference/merchant-notes.ts";
import { responseDocForCommand, schemaHref, schemaTitle } from "../reference/response-docs.ts";
import { translate } from "../reference/translate.ts";
import {
  type Block,
  blockquote,
  code,
  codeBlock,
  codeList,
  heading,
  inline,
  joined,
  link,
  list,
  paragraph,
  strong,
  table,
  text,
} from "./mdast.ts";
import { toMarkdown } from "./stringify.ts";
import { fields } from "./widgets.ts";

/** The label of the block that quotes a tool's description verbatim. */
export const MODEL_READS = {
  en: "What the model reads (tool description)",
  zh: "模型读到的内容（工具说明原文）",
} as const satisfies Record<Lang, string>;

/** The words around a command and a tool. A sentence with a link is its text
 *  before the link, the link's own, and what follows; it follows another
 *  sentence, after a space in English. */
export const COMMAND_WORDS = {
  en: {
    usage: "Usage",
    how: "How it works",
    options: "Options",
    output: "Output",
    flags: ["Flag", "Field", "Description"],
    json: [" The JSON is the ", " object."],
    errors: [" Errors go to stderr with an ", "exit code", "."],
    mcpErrors: [" Errors are described in the ", "MCP overview", "."],
  },
  zh: {
    usage: "用法",
    how: "工作方式",
    options: "选项",
    output: "输出",
    flags: ["参数", "字段", "说明"],
    json: ["JSON 是", "对象。"],
    errors: ["错误输出到 stderr，并带有", "退出码", "。"],
    mcpErrors: ["错误的说明见 ", "MCP 概览", "。"],
  },
} as const satisfies Record<Lang, object>;

/** A tool's description, verbatim, under its label. */
export function modelReads(description: string, lang: Lang): Block[] {
  return [paragraph([strong(text(MODEL_READS[lang]))]), blockquote([paragraph(inline(description))])];
}

/** A command's usage, how it works, options and output, as `CommandBody`
 *  lays them out: each part under its heading on a command's own page, one
 *  after another in an operation's CLI section. */
function commandBlocks(english: CliCommand, headings: boolean, lang: Lang): Block[] {
  const command = commandIn(lang, english);
  const words = COMMAND_WORDS[lang];
  const title = (id: string, label: string): Block[] => (headings ? [heading(2, [text(label)], id)] : []);
  return [
    ...title("usage", words.usage),
    codeBlock(null, command.usage),
    ...(command.how ? [...title("how", words.how), ...command.how.map((p) => paragraph(inline(p)))] : []),
    ...(command.flags
      ? [
          ...title("options", words.options),
          table(
            [...words.flags],
            command.flags.map(([flag, field, description]) => ({
              cells: [[code(flag)], [field ? code(field) : text("—")], inline(description)],
            })),
          ),
        ]
      : []),
    ...title("output", words.output),
    paragraph([
      ...inline(command.output),
      ...(command.schema
        ? [
            // An operation's page shows the object above, under its responses.
            ...(headings
              ? [text(words.json[0]), link(command.schema.href, text(command.schema.title)), text(words.json[1])]
              : []),
            text(words.errors[0]),
            link("/errors#exit-codes", text(words.errors[1])),
            text(words.errors[2]),
          ]
        : []),
    ]),
  ];
}

/** The page body of a command that calls no operation, as `CommandPage` lays it out. */
export function commandMarkdown(slug: string, lang: Lang): string {
  const command = CLI_COMMANDS.find((c) => c.slug === slug);
  if (!command) throw new Error(`${slug} has no docs page`);
  return toMarkdown(commandBlocks(command, true, lang));
}

/** The sections that end an operation's page, as `OperationSurfaces` lays
 *  them out: the MCP tool and the CLI command that take the same input. */
function surfaceBlocks(name: ToolName, lang: Lang): Block[] {
  const tool = MCP_TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`${name} has no docs page`);
  const command = CLI_COMMANDS.find((c) => c.slug === tool.cliSlug);
  return [
    heading(2, [text(SURFACE_HEADINGS[lang].mcp)], "mcp"),
    paragraph(inline(toolSentence(tool.name, tool.access, lang))),
    paragraph([
      ...inline(contentSentence(tool.name, lang)),
      text(COMMAND_WORDS[lang].mcpErrors[0]),
      link("/mcp#errors", text(COMMAND_WORDS[lang].mcpErrors[1])),
      text(COMMAND_WORDS[lang].mcpErrors[2]),
    ]),
    ...(command ? [heading(2, [text(SURFACE_HEADINGS[lang].cli)], "cli"), ...commandBlocks(command, false, lang)] : []),
  ];
}

/** The words of an operation's page. */
const OPERATION_WORDS = {
  en: {
    path: "path: ",
    query: "query: ",
    bodyEvery: "the JSON body holds every field",
    bodyRest: "the JSON body holds the rest",
    then: "; ",
    colon: ": ",
    errorBefore: ": the ",
    error: "error envelope",
    with: ", with ",
    on: " on ",
    token: ["Needs an access token: see ", "Authentication", "."],
    noToken: "Needs no sign-in.",
    input: "Input",
    responses: "Responses",
    schema: "The schema of every request and response: ",
    end: ".",
  },
  zh: {
    path: "路径：",
    query: "查询参数：",
    bodyEvery: "所有字段都在 JSON 请求体里",
    bodyRest: "其余字段在 JSON 请求体里",
    then: "；",
    colon: "：",
    errorBefore: "：",
    error: "错误信封",
    with: "，带响应头 ",
    on: "，地址 ",
    token: ["需要访问令牌，见", "认证", "。"],
    noToken: "不需要登录。",
    input: "输入",
    responses: "响应",
    schema: "每个请求和响应的完整结构：",
    end: "。",
  },
} as const satisfies Record<Lang, object>;

/** An operation page's body, as the page shows it: the operation's tool
 *  description, route, input and answers, then its MCP tool and its CLI
 *  command. Its short summary heads the page; `/openapi.json` has the whole
 *  schema. */
export function operationMarkdown(id: string, lang: Lang): string {
  const words = OPERATION_WORDS[lang];
  const op = OPERATIONS.find((o) => o.id === id);
  if (!op) throw new Error(`${id} has no API reference page`);
  const { route, endpoint } = op;
  const tool = MCP_TOOLS.find((t) => t.name === endpoint.tool);
  const response = responseDocForCommand(endpoint.cliSlug);
  // "Path: `orderId`; the JSON body holds the rest", each part capitalized only first.
  const where: PhrasingContent[][] = [];
  const part = (label: string, rest: PhrasingContent[] = []) =>
    where.push([text(where.length === 0 ? label[0]!.toUpperCase() + label.slice(1) : label), ...rest]);
  if (route.pathFields.length > 0) part(words.path, codeList(route.pathFields));
  if (route.queryFields.length > 0) part(words.query, codeList(route.queryFields));
  if (route.method === "POST") part(where.length === 0 ? words.bodyEvery : words.bodyRest);
  const answer = (status: string) =>
    status === "default"
      ? [code("default"), text(words.errorBefore), link("/errors", text(words.error))]
      : [
          code(status),
          text(words.colon),
          response
            ? link(schemaHref(response), text(translate(lang, schemaTitle(response))))
            : text(translate(lang, endpoint.title)),
          ...(op.id === "create_order" && status === String(ORDER_HTTP.replayedStatus)
            ? [text(words.with), code(`${ORDER_HTTP.replayedHeader}: true`)]
            : []),
        ];
  const merchantNote = MERCHANT_NOTES[op.id];
  const blocks: Block[] = [
    // As `SurfaceLinks` writes it.
    ...(tool
      ? [paragraph([text("MCP: "), link("#mcp", code(tool.name)), text(" · CLI: "), link("#cli", code(tool.cli))])]
      : []),
    ...(merchantNote
      ? [
          paragraph([
            // A closing `**` after "：" would not end the bold text.
            ...(lang === "zh"
              ? [strong(text(merchantNote.label.zh)), text("：")]
              : [strong(text(`${merchantNote.label.en}:`)), text(" ")]),
            ...inline(merchantNote.text[lang]),
            ...(lang === "zh" ? [] : [text(" ")]),
            link(merchantNote.href, text(merchantNote.linkText[lang])),
            text(lang === "zh" ? "。" : "."),
          ]),
        ]
      : []),
    ...(tool ? modelReads(tool.summary, lang) : []),
    paragraph([code(`${route.method} ${route.path}`), text(words.on), code(PUBLIC_ORIGINS.api)]),
    paragraph(
      endpoint.auth
        ? [text(words.token[0]), link("/api#authentication", text(words.token[1])), text(words.token[2])]
        : [text(words.noToken)],
    ),
  ];
  if (tool) {
    blocks.push(
      heading(2, [text(words.input)], inputAnchor(route)),
      ...(where.length > 0 ? [paragraph([...joined(where, words.then), text(words.end)])] : []),
      fields(`input:${tool.name}`, lang),
    );
  }
  blocks.push(
    heading(2, [text(words.responses)], "responses"),
    list(Object.keys(answers(op)).map(answer)),
    paragraph([text(words.schema), link("/openapi.json", code("/openapi.json")), text(words.end)]),
    ...(tool ? surfaceBlocks(tool.name, lang) : []),
  );
  return toMarkdown(blocks);
}
