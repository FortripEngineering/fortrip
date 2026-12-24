// The data components MDX pages use, as the Markdown trees they expand into
// at compile time (`lib/remark-components.ts`). The page, its search records
// and its Markdown text are all made from these trees.
import {
  ACCOUNT_ROUTES,
  CANCEL_BLOCKERS,
  type Destination,
  destination,
  CURRENCIES,
  type ErrorCode,
  FAILURE_REASONS,
  FILTERABLE_AMENITIES,
  GLOBAL_FLAGS,
  HTTP_ROUTES,
  LIMITS,
  MCP_SERVER_URL,
  META_KEYS,
  ORDER_STATUSES,
  PAY_WAYS,
  PAYMENT_STATUSES,
  PUBLIC_ORIGINS,
  type RenderedTool,
  type ToolName,
  renderError,
  renderToolResult,
  TOOLS,
} from "@fortrip/agent-contract";
import type { PhrasingContent } from "mdast";

import sample from "../../examples/bodies/search.json" with { type: "json" };
import { fact } from "../../components/fact.tsx";
import { CLIENT_IDS, CLIENT_SETUP, CLIENT_SETUP_ZH, MCP_REGISTRY } from "../prose/clients.ts";
import { PRE_RELEASE_POLICY } from "../prose/compatibility.ts";
import { MCP_TEXT_RULES, META_KEY_DOCS, RULE_DOCS } from "../prose/mcp-content.ts";
import {
  CANCEL_BLOCKER_DOCS,
  FAILURE_REASON_DOCS,
  ORDER_STATUS_DOCS,
  PAYMENT_STATUS_DOCS,
} from "../prose/order-statuses.ts";
import { PAY_WAY_DOCS } from "../prose/pay-ways.ts";
import { PAY_AFTER_TIMEOUT, PAY_AFTER_TIMEOUT_ZH, RETRY_DOCS, RETRY_WAYS } from "../prose/retries.ts";
import { ENDPOINTS, inputAnchor, referenceHref } from "../reference/api-docs.ts";
import { CLI_COMMANDS, RAW_BODY_EXAMPLE } from "../reference/cli-commands.ts";
import { ENVIRONMENT_ROWS } from "../reference/environment.ts";
import { ERROR_ROWS } from "../reference/error-docs.ts";
import { EXIT_ROWS } from "../reference/exit-codes.ts";
import { limitRows, OPERATION_NAMES, rateLimitRows } from "../reference/limits.ts";
import { MCP_TOOLS } from "../reference/mcp-tools.ts";
import { regionGroups } from "../reference/regions.ts";
import { abridgedAnswer, ERRORS, type OperationId, RESPONSES } from "../reference/responses.ts";
import {
  RESPONSE_DOCS,
  type ResponseDoc,
  responseDoc,
  responseDocFor,
  responseDocForCommand,
  schemaHref,
  schemaTitle,
} from "../reference/response-docs.ts";
import {
  type Block,
  code,
  codeBlock,
  codeList,
  heading,
  inline,
  joined,
  lineBreak,
  link,
  list,
  paragraph,
  strong,
  table,
  text,
} from "./mdast.ts";
import { fields } from "./widgets.ts";

type Props = Record<string, string>;

/** A table of an enum's values in the contract's order, each with what it means. */
function statusTable<S extends string>(statuses: readonly S[], docs: Record<S, string>, head = "Status"): Block[] {
  return [table([head, "Meaning"], statuses.map((s) => ({ cells: [[code(s)], inline(docs[s])] })))];
}


/** A response's section body: its fields; for an answer that is another
 *  object, a line pointing there; for a list, its own fields, `data` linking
 *  to the object it lists. */
function responseBody(doc: ResponseDoc): Block[] {
  if (doc.sameAs) {
    const same = responseDoc(doc.sameAs);
    return [paragraph([text("The answer is the "), link(`#${same.id}`, text(same.title)), text(".")])];
  }
  if (doc.listOf) {
    const item = responseDoc(doc.listOf);
    return [
      list(
        doc.rows
          .filter((row) => row.depth === 0)
          .map((row) =>
            row.path === "data"
              ? [code(row.path), text(" ("), link(`#${item.id}`, text(item.title)), text("[]): newest first.")]
              : [code(row.path), text(" ("), code(row.type), text(")"), ...(row.description ? [text(": "), ...inline(row.description)] : [])],
          ),
      ),
    ];
  }
  return [fields(`response:${doc.id}`)];
}

/** Components that stand on their own line, by name. */
export const BLOCKS: Record<string, (props: Props) => Block[]> = {
  /** The ways to pay an order, in the contract's order: named in one
   *  sentence (`sentence`), or a section each with when it applies, when it
   *  charges and how (`full`). */
  PayWays: ({ variant, lang }) => {
    if (variant === "sentence") {
      const names = PAY_WAYS.map((way) => PAY_WAY_DOCS[way].short);
      return [
        paragraph(
          inline(
            `The user pays in one of these ways: ${names.slice(0, -1).join(", ")}, or ${names.at(-1)}.`,
          ),
        ),
      ];
    }
    if (variant !== "full") throw new Error(`<PayWays> variant must be "sentence" or "full", not ${variant}`);
    return PAY_WAYS.flatMap((way) => {
      if (lang === "zh") {
        const link = way === "payment_link";
        return [
          heading(3, [text(link ? "支付链接" : "Link 令牌")], `pay-${way.replaceAll("_", "-")}`),
          paragraph(inline(link
            ? "仅在普通订单待付款、用户已确认且 `payment.url` 非空时，向本人提供当前链接。支付处理中稍后重查订单，不要复用旧链接。"
            : "仅限支持 Stripe Link 钱包的客户端和符合条件的美国、加拿大账户。订单的 `payment.tokenRequest` 必须非空。不要要求用户手动粘贴令牌。")),
          paragraph(inline(link
            ? "每笔订单都可以用银行卡、Apple Pay 或 Google Pay 支付：先预授权，所有项目有结果后按确认项合计扣款。人民币订单还可以用支付宝或微信支付：付款时即扣款，失败项目退回付款账户。入住结束得太晚、超过钱包的退款期限时，页面不显示这两种方式。"
            : "用户批准后，按 `payment.tokenRequest` 的参数请求令牌，通过 HTTP 或 CLI 支付，使用订单的 `total`。每个令牌只支付一单。先预授权，所有项目有结果后按确认项扣款，全部失败则释放预授权。")),
        ];
      }
      const doc = PAY_WAY_DOCS[way];
      return [
        heading(3, [text(doc.title)], `pay-${way.replaceAll("_", "-")}`),
        paragraph(inline(doc.when)),
        paragraph([strong(text("Charged:")), text(" "), ...inline(doc.charge)]),
        paragraph(inline(doc.body)),
      ];
    });
  },

  /** These three requests share one shell. No secrets or responses on disk. */
  ReadOnlyCall: ({ step }) => {
    const url = (route: typeof ACCOUNT_ROUTES.me) => `${PUBLIC_ORIGINS.api}${route.path}`;
    switch (step) {
      case "me":
        return [codeBlock("sh", `auth="Authorization: Bearer \${FORTRIP_TOKEN:?Set FORTRIP_TOKEN}"
curl -fsS "${url(ACCOUNT_ROUTES.me)}" -H "$auth" |
  jq -er '.tier | select(. == "standard" or . == "merchant")'`)];
      case "search":
        return [codeBlock("sh", `stay='${JSON.stringify(sample.stay)}'
place='${JSON.stringify(sample.destination)}'
hotel=$(curl -fsS "${url(HTTP_ROUTES.search_hotels)}" -H "$auth" \\
  --json "{\\"destination\\":$place,\\"stay\\":$stay,\\"limit\\":3}" | jq -er '.data[0].hotelId // empty')
echo "$hotel"`)];
      case "offers":
        return [codeBlock("sh", `curl -fsS "${url(HTTP_ROUTES.get_hotel_offers)}" -H "$auth" \\
  --json "{\\"hotelIds\\":[\\"\${hotel:?Run step 2 first}\\"],\\"stay\\":$stay}" |
  jq -e 'first(.hotels[].offers[]) // empty | {offerId, total, cancellation, payAtProperty}'`)];
      default:
        throw new Error(`Unknown read-only step: ${step}`);
    }
  },

  /** Renewing the access token with the refresh token the sign-in kept,
   *  in curl, after the sign-in's `token.json`, which a failed
   *  refresh leaves as it was. */
  RefreshTokenExample: () => [
    codeBlock(
      "sh",
      [
        "umask 077 # the new token.json is readable by you only",
        `config=$(curl -sS --fail-with-body "${PUBLIC_ORIGINS.api}${ACCOUNT_ROUTES.authConfig.path}")`,
        "refresh_token=$(jq -r .refresh_token token.json)",
        'curl -sS --fail-with-body "$(jq -r .tokenEndpoint <<<"$config")" \\',
        "  -d grant_type=refresh_token \\",
        '  -d refresh_token="$refresh_token" \\',
        '  -d client_id="$(jq -r .clientId <<<"$config")" > token.new.json && mv token.new.json token.json',
        "export FORTRIP_TOKEN=$(jq -r .access_token token.json)",
      ].join("\n"),
    ),
  ],

  /** What sending each call again does, for the HTTP API and the MCP tools. */
  RetryTable: ({ lang }) => [
    table(
      lang === "zh" ? ["调用", "重试方式"] : ["Call", "Sending it again"],
      RETRY_DOCS.map((doc) => ({
        cells: [
          doc.reads
            ? [text(lang === "zh" ? "读取 " : "Reads: "), ...codeList([...doc.tools])]
            : doc.tools.flatMap((tool) => {
                const route = HTTP_ROUTES[tool as keyof typeof HTTP_ROUTES];
                return [code(`${route.method} ${route.path}`), lineBreak(), code(tool)];
              }),
          inline(lang === "zh" ? doc.againZh : doc.again),
        ],
      })),
    ),
  ],

  /** What to do after each code a retry can help, from `RETRY_WAYS`: the
   *  one statement of it, on the API page. */
  RetryCodes: ({ lang }) => {
    const codes = (names: readonly string[]) => codeList(names);
    if (lang === "zh") {
      return [paragraph([
        text("遇到 "), ...codes(RETRY_WAYS.once), text(" 时，等待 "), code("retryAfterSeconds"),
        text(" 指定的秒数后原样重试一次。支付超时先查单。遇到 "), ...codes(RETRY_WAYS.readOrder),
        text(" 时，等待后重新读取订单。其他错误请先按"), link("/errors#codes", text("错误码说明")), text("处理。"),
      ])];
    }
    const after = [code("retryAfterSeconds")];
    return [
      paragraph([
        text("Retry "),
        ...codes(RETRY_WAYS.once),
        text(" once, with the same details, after "),
        ...after,
        text(". "),
        ...codes(RETRY_WAYS.readOrder),
        text(": read the order after "),
        ...after,
        text(". Other codes need a change first: the "),
        link("/errors#codes", text("error codes")),
        text(" say what to do."),
      ]),
    ];
  },

  LocalBridge: () => [
    codeBlock("json", json({ mcpServers: { fortrip: { command: "npx", args: ["-y", fact("CLI_PACKAGE"), "mcp"] } } })),
  ],

  /** Setup for each client, a section each, in `CLIENT_IDS` order. */
  ClientSetup: ({ lang }) =>
    CLIENT_IDS.flatMap((id) => {
      const client = (lang === "zh" ? CLIENT_SETUP_ZH : CLIENT_SETUP)[id];
      return [
        heading(3, [text(client.name)], id),
        ...(client.code ? [codeBlock(client.code.lang, client.code.text)] : []),
        list(client.steps.map(inline), true),
        ...(client.note ? [paragraph(inline(client.note))] : []),
      ];
    }),

  /** How the remote server is reached, and where it is listed. */
  RemoteMcpTable: ({ lang }) => [
    list([
      [strong(text(lang === "zh" ? "端点" : "Endpoint")), text(": "), code(MCP_SERVER_URL)],
      [strong(text(lang === "zh" ? "传输方式" : "Transport")), text(": Streamable HTTP")],
      [strong(text(lang === "zh" ? "认证方式" : "Authentication")), text(lang === "zh" ? "：使用 Fortrip 账号通过 OAuth 登录，无需 API key。" : ": OAuth sign-in with a Fortrip account. No API key.")],
      [
        strong(text(lang === "zh" ? "目录" : "Listed in")),
        text(lang === "zh" ? "：" : ": the "),
        link(MCP_REGISTRY.url, text("MCP Registry")),
        text(lang === "zh" ? " 中的 " : " as "),
        code(MCP_REGISTRY.name),
        text(lang === "zh" ? "，以及 " : ", and "),
        link(MCP_REGISTRY.glamaUrl, text("Glama")),
      ],
    ]),
  ],

  /** The pre-release compatibility policy, as the changelog states it. */
  PreReleasePolicy: () => [paragraph(inline(PRE_RELEASE_POLICY))],

  /** The order's `status`, each with what it means, in the contract's order. */
  OrderStatuses: () => statusTable(ORDER_STATUSES, ORDER_STATUS_DOCS),

  /** The order's `payment.status`, each with what it means. */
  PaymentStatuses: () => statusTable(PAYMENT_STATUSES, PAYMENT_STATUS_DOCS),

  /** The values of an order's `cancel.blockedBy`, each with what it means. */
  CancelBlockers: () => statusTable(CANCEL_BLOCKERS, CANCEL_BLOCKER_DOCS, "blockedBy"),

  /** The values of a failed item's `failure.reason`, each with what it means. */
  FailureReasons: () => statusTable(FAILURE_REASONS, FAILURE_REASON_DOCS, "reason"),

  /** The tools, each linking to its section of its operation's page. */
  ToolList: () => [
    table(
      ["Tool", "Title", "Access"],
      MCP_TOOLS.map((tool) => ({
        cells: [[link(tool.href, code(tool.name))], [text(tool.title)], [text(tool.access)]],
      })),
    ),
  ],

  /** The rules that end a result's text after its data, each with the tools
   *  that carry it and when, from `MCP_TEXT_RULES`. */
  ResultRules: () => {
    const rules = Object.keys(RULE_DOCS) as Array<keyof typeof RULE_DOCS>;
    return [
      list(
        rules.map((rule) => {
          const { name, when, says } = RULE_DOCS[rule];
          const tools = TOOLS.filter((tool) => MCP_TEXT_RULES[tool.name].includes(rule)).map((tool) => tool.name);
          return [
            ...codeList(tools),
            ...inline(` end with ${name}, when ${when}: ${says}.`),
          ];
        }),
      ),
    ];
  },

  /** The tools with their annotations, as an MCP client is told them. */
  ToolAnnotations: () => [
    table(
      ["Tool", "Reads only", "Destructive", "Idempotent", "Open world"],
      TOOLS.map((tool) => ({
        cells: [
          [code(tool.name)],
          ...[
            tool.annotations.readOnlyHint,
            tool.annotations.destructiveHint,
            tool.annotations.idempotentHint,
            tool.annotations.openWorldHint,
          ].map((hint) => [text(hint ? "Yes" : "No")]),
        ],
      })),
    ),
  ],

  /** The commands, each linking to where it is documented. */
  CommandList: () => [
    table(
      ["Command", "Description"],
      CLI_COMMANDS.map((command) => ({
        cells: [[link(command.href, code(command.invocation))], [text(command.title)]],
      })),
    ),
  ],

  /** The options of the CLI itself. */
  GlobalFlags: () => [
    table(
      ["Flag", "Description"],
      GLOBAL_FLAGS.map((option) => ({
        cells: [[code(`${option.short ? `-${option.short}, ` : ""}--${option.flag}`)], [text(option.description)]],
      })),
    ),
  ],

  /** The environment variables a reader sets, from the CLI's own list. */
  EnvironmentTable: () => [
    table(
      ["Variable", "Meaning"],
      ENVIRONMENT_ROWS.map((row) => ({ cells: [[code(row.name)], inline(row.meaning)] })),
    ),
  ],

  RawBodyExample: () => [codeBlock("sh", `fortrip hotels search --body '${JSON.stringify(RAW_BODY_EXAMPLE)}'`)],

  /** The v1 endpoints, with the input, the answer and the matching tool and command. */
  EndpointTable: () => [
    table(
      ["Endpoint", "Input", "Answer", "MCP / CLI"],
      ENDPOINTS.map((endpoint) => {
        const tool = MCP_TOOLS.find((t) => t.name === endpoint.tool);
        const command = CLI_COMMANDS.find((c) => c.slug === endpoint.cliSlug);
        const response = responseDocForCommand(endpoint.cliSlug);
        const input: PhrasingContent[] =
          endpoint.input === "none"
            ? [text("None")]
            : endpoint.tool
              ? [
                  link(
                    `${referenceHref(endpoint.tool)}#${inputAnchor(HTTP_ROUTES[endpoint.tool])}`,
                    text(endpoint.input === "body" ? "JSON body" : "Path and query"),
                  ),
                ]
              : [];
        return {
          cells: [
            [code(`${endpoint.method} ${endpoint.path}`), lineBreak(), text(endpoint.title)],
            input,
            [response ? link(schemaHref(response), text(schemaTitle(response))) : text("OAuth sign-in settings")],
            [
              ...(tool ? [link(tool.href, code(tool.name)), lineBreak()] : []),
              ...(command ? [link(command.href, code(command.invocation))] : []),
            ],
          ],
        };
      }),
    ),
  ],

  /** Every response object, a section each. */
  SchemaTables: () =>
    RESPONSE_DOCS.flatMap((doc) => {
      const tools = MCP_TOOLS.filter((tool) => doc.tools.includes(tool.name));
      const commands = CLI_COMMANDS.filter((c) => doc.cliSlugs.includes(c.slug));
      const where = [
        ...doc.http.map((endpoint) => [code(endpoint)]),
        ...tools.map((tool) => [link(tool.href, code(tool.name))]),
        ...commands.map((command) => [link(command.href, code(command.invocation))]),
      ];
      return [
        heading(2, [text(doc.title)], doc.id),
        paragraph(joined(where, " · ")),
        ...responseBody(doc),
      ];
    }),

  ErrorCodes: ({ lang }) => [
    table(
      lang === "zh" ? ["错误码", "状态码", "可重试", "说明与详情"] : ["Code", "Status", "Retry", "Meaning and details"],
      ERROR_ROWS.map((row) => ({
        id: `code-${row.code}`,
        cells: [
          [code(row.code)],
          [text(String(row.status))],
          [text(lang === "zh" ? (row.retryable ? "是" : "否") : (row.retryable ? "Yes" : "No"))],
          [
            ...inline(lang === "zh" ? row.meaningZh : row.meaning),
            ...(row.details ? [lineBreak(), code("details"), text(":"), ...row.details.flatMap((line) => [lineBreak(), ...inline(line)])] : []),
          ],
        ],
      })),
    ),
  ],

  /** The `_meta` keys of an MCP result, from the contract's `META_KEYS`. */
  MetaKeys: () => [
    table(
      ["Key", "On", "Value"],
      (Object.keys(META_KEYS) as (keyof typeof META_KEYS)[]).map((name) => ({
        cells: [[code(META_KEYS[name])], inline(META_KEY_DOCS[name].on), inline(META_KEY_DOCS[name].value)],
      })),
    ),
  ],

  /** The CLI's exit codes, from the CLI, each with what it means. */
  ExitCodes: ({ lang }) => [
    table(
      lang === "zh" ? ["退出码", "含义"] : ["Code", "Meaning"],
      EXIT_ROWS.map((row) => ({ cells: [[code(String(row.code))], inline(lang === "zh" ? row.meaningZh : row.meaning)] })),
    ),
  ],

  RateLimitsTable: () => [
    table(
      ["Rate limit", "Calls", "Per minute"],
      rateLimitRows().map((row) => ({
        cells: [
          [code(row.scope)],
          [
            text(
              row.operations
                .map((name) => OPERATION_NAMES[name])
                .join(", ")
                .replace(/^./, (c) => c.toUpperCase()),
            ),
          ],
          [text(String(row.perMinute))],
        ],
      })),
    ),
  ],

  LimitsTable: () => [
    table(
      ["Limit", "Value", "Applies to"],
      limitRows(LIMITS).map(([name, value, description]) => ({ cells: [[text(name)], inline(value), inline(description)] })),
    ),
  ],

  /** The enabled regions by country, with their count. */
  RegionList: () => {
    const groups = regionGroups();
    const total = groups.reduce((sum, group) => sum + group.regions.length, 0);
    return [
      paragraph([
        text(`${total} regions in ${groups.length} ${groups.length === 1 ? "country" : "countries"}. Search one by name with its `),
        code("countryCode"),
        text(", or as "),
        code('{ kind: "place", placeId }'),
        text("."),
      ]),
      ...groups.flatMap((group) => [
        heading(3, [text(`${group.country} `), code(group.countryCode)]),
        table(["Region", "placeId"], group.regions.map((region) => ({ cells: [[text(region.name)], [code(region.placeId)]] }))),
      ]),
    ];
  },

  /** The destination kinds of a search, each with what it is for, from the
   *  contract's input schema, and an example; the fields are on the
   *  operation's reference page. */
  DestinationKinds: () => [
    table(
      ["Kind", "Use it for", "Example"],
      destination.options.map((option) => {
        const kind = option.shape.kind.value;
        return { cells: [[code(kind)], inline(option.shape.kind.description ?? ""), [code(DESTINATION_EXAMPLES[kind])]] };
      }),
    ),
    paragraph([
      text("Every field: "),
      link(`${referenceHref("search_hotels")}#${inputAnchor(HTTP_ROUTES.search_hotels)}`, code("search_hotels"), text(" input")),
      text("."),
    ]),
  ],

  /** An example's answer as JSON, abridged to the fields the next step reads
   *  (`name` is the example's, as `<Example>` takes it). */
  ResponseExample: ({ name = "" }) => [codeBlock("json", json(abridgedAnswer(name)))],

  /** An error envelope the reference shows, as JSON: the whole envelope, or
   *  with `part="details"` its `details`. */
  ErrorExample: ({ code: errorCode = "", part }) => {
    const { envelope } = errorExample(errorCode);
    if (part !== undefined && part !== "details") throw new Error(`<ErrorExample> part must be "details", not ${part}`);
    return [codeBlock("json", json(part === "details" ? (envelope.error as { details?: unknown }).details : envelope))];
  },

  /** A tool's result for its example answer: the one text block the
   *  contract's `renderToolResult` writes, as the MCP server sends it. */
  ToolResultSample: ({ tool = "" }) => {
    if (!(tool in RESPONSES) || !TOOLS.some((t) => t.name === tool)) throw new Error(`<ToolResultSample> has no answer of ${tool}`);
    return [codeBlock("text", renderToolResult(tool as RenderedTool, RESPONSES[tool as OperationId], "mcp"))];
  },

  /** An error's result: the one text block the contract's `renderError`
   *  writes, with no HTTP status, as the MCP server sends it. */
  ToolErrorSample: ({ code: errorCode = "" }) => {
    const { envelope } = errorExample(errorCode);
    return [codeBlock("text", renderError(envelope, undefined, "mcp"))];
  },
};

const json = (value: unknown) => JSON.stringify(value, null, 2);

/** A destination of each kind, as a search sends it. */
const DESTINATION_EXAMPLES: Record<Destination["kind"], string> = {
  place_name: '{ kind: "place_name", name: "Kyoto", countryCode: "JP" }',
  place: '{ kind: "place", placeId: "plc_…" }',
  point: '{ kind: "point", location: { lat: 35.0116, lng: 135.7681 } }',
  country: '{ kind: "country", countryCode: "JP" }',
  locality: '{ kind: "locality", placeId: "plc_…" }',
};

function errorExample(errorCode: string) {
  if (!Object.hasOwn(ERRORS, errorCode)) throw new Error(`no example of the error ${errorCode}`);
  return ERRORS[errorCode as keyof typeof ERRORS];
}

/** Components that stand inside a sentence, by name. */
export const INLINE: Record<string, (props: Props) => PhrasingContent[]> = {
  /** The amenity codes a search can filter by. */
  FilterableAmenities: () => joined(FILTERABLE_AMENITIES.map((c) => [code(c)]), ", "),
  /** The currencies a request can ask for, besides USD. */
  OtherCurrencies: ({ lang }) => {
    const others = CURRENCIES.filter((c) => c !== "USD");
    const [comma, or] = lang === "zh" ? ["、", " 或 "] : [", ", " or "];
    return [text(`${others.slice(0, -1).join(comma)}${or}${others.at(-1)}`)];
  },
  /** What to do after a pay call timed out, as the retry table says it. */
  PayAfterTimeout: ({ lang }) => inline(lang === "zh" ? PAY_AFTER_TIMEOUT_ZH : PAY_AFTER_TIMEOUT),
};
