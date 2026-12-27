import type { InferPageType } from "fumadocs-core/source";
import { loader } from "fumadocs-core/source";
import { defineDocs } from "fumadocs-mdx/macro";

import { i18n, type Lang } from "./i18n.ts";
import { openapi } from "./openapi.ts";
import { OPERATIONS } from "./openapi/build.ts";
import { contentSentence, SURFACE_HEADINGS, toolSentence } from "./prose/mcp-content.ts";
import type { EndpointGroup } from "./reference/api-docs.ts";
import { CLI_COMMANDS, commandIn } from "./reference/cli-commands.ts";
import { MCP_TOOLS } from "./reference/mcp-tools.ts";
import { referenceSource } from "./reference/pages.tsx";
import { translate } from "./reference/translate.ts";

const ENDPOINT_GROUP_LABELS: Record<Lang, Record<EndpointGroup, string>> = {
  en: { hotels: "Hotels", esims: "eSIMs", orders: "Orders", price_match: "Price match and watch", price_watch: "Price match and watch", account: "Account" },
  zh: { hotels: "酒店", esims: "eSIM", orders: "订单", price_match: "比价和降价提醒", price_watch: "比价和降价提醒", account: "账户与认证" },
};

/** The operations grouped under section labels, which the API reference's
 *  sidebar lists after its written pages (`(api)/meta.json`). */
function operationPages(lang: Lang): string[] {
  const pages: string[] = [];
  let current: string | undefined;
  for (const op of OPERATIONS) {
    const label = ENDPOINT_GROUP_LABELS[lang][op.endpoint.group];
    if (label !== current) {
      current = label;
      pages.push(`---${label}---`);
    }
    pages.push(op.id);
  }
  return pages;
}

const docs = defineDocs({
  dir: "content/docs",
  // Each page's Markdown, for `/<page>.md` and the llms files.
  docs: { postprocess: { includeProcessedMarkdown: true } },
});

const REFERENCE_DIR = "reference";
const openapiPages = await Promise.all(
  i18n.languages.map(async (lang) => ({ lang, files: (await openapi(lang).staticSource({ baseDir: REFERENCE_DIR })).files })),
);
type OpenapiFile = (typeof openapiPages)[number]["files"][number];

const plain = (text: string) => text.replaceAll("`", "");

/** The search headings and records of the sections that end an operation's
 *  page: its MCP tool and its CLI command, as `OperationSurfaces` shows them. */
function surfaceRecords(toolName: string | null, lang: Lang) {
  const tool = MCP_TOOLS.find((t) => t.name === toolName);
  if (!tool) return { headings: [], contents: [] };
  const english = CLI_COMMANDS.find((c) => c.slug === tool.cliSlug);
  const command = english && commandIn(lang, english);
  const cli = command
    ? [
        command.invocation,
        command.usage,
        ...(command.how ?? []),
        ...(command.flags ?? []).map(([flag, , description]) => `${flag}: ${description}`),
        command.output,
      ]
    : [];
  return {
    headings: [
      { id: "mcp", content: SURFACE_HEADINGS[lang].mcp },
      ...(command ? [{ id: "cli", content: SURFACE_HEADINGS[lang].cli }] : []),
    ],
    contents: [
      ...[toolSentence(tool.name, tool.access, lang), contentSentence(tool.name, lang)].map((content) => ({ heading: "mcp", content: plain(content) })),
      ...cli.map((content) => ({ heading: "cli", content: plain(content) })),
    ],
  };
}

/** An operation's page with the operation's short summary as its description
 *  (meta, header, cards, llms.txt). Its search records keep the full
 *  description, which the page shows under its "what the model reads" label.
 *  Its MCP tool and CLI command, which the OpenAPI document doesn't hold, get
 *  their search records here. */
const describedPage = (lang: Lang, file: OpenapiFile): OpenapiFile => {
  if (file.type !== "page") return file;
  const id = file.path.split("/").at(-1)?.replace(/\.\w+$/, "");
  const op = OPERATIONS.find((o) => o.id === id);
  if (!op) throw new Error(`${file.path}: no operation`);
  const { structuredData } = file.data;
  const surfaces = surfaceRecords(op.endpoint.tool, lang);
  return {
    ...file,
    locale: lang,
    data: {
      ...file.data,
      description: translate(lang, op.summary),
      structuredData: {
        ...structuredData,
        headings: [...structuredData.headings, ...surfaces.headings],
        contents: [...structuredData.contents, ...surfaces.contents],
      },
    },
  };
};

export const source = loader(
  {
    docs: docs.toFumadocsSource(),
    // A page per contract tool and command, generated rather than written.
    reference: referenceSource,
    // A page per HTTP operation, from the OpenAPI document the contract builds,
    // listed in the endpoint table's order.
    openapi: {
      files: [
        ...openapiPages.flatMap(({ lang, files }) => files.map((file) => describedPage(lang, file))),
        {
          type: "meta",
          path: `${REFERENCE_DIR}/meta.json`,
          data: { pages: operationPages("en") },
        },
        {
          type: "meta",
          path: `${REFERENCE_DIR}/meta.zh.json`,
          data: { pages: operationPages("zh") },
        },
      ],
    },
  },
  { baseUrl: "/", i18n, plugins: [openapi(i18n.defaultLanguage).loaderPlugin()] },
);

type Page = InferPageType<typeof source>;

/** Whether a page is written in its language (`quickstart.zh.mdx`, a generated page),
 *  rather than being the default language's page under its URL. */
export function isTranslated(page: Page): boolean {
  if (page.locale === undefined || page.locale === i18n.defaultLanguage) return true;
  return source.getPage(page.slugs, i18n.defaultLanguage)?.data !== page.data;
}
