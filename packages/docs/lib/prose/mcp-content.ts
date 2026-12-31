import { type META_KEYS, type ToolName, toolsFor } from "@fortrip/agent-contract";

import type { Lang } from "../i18n.ts";
import { translate } from "../reference/translate.ts";

/**
 * Which results carry each `_meta` key and what it holds, keyed by the
 * contract's `META_KEYS`, so a key the contract gains fails the typecheck
 * until it is described.
 */
export const META_KEY_DOCS: Record<keyof typeof META_KEYS, { on: string; value: string }> = {
  requestId: { on: "Every successful result", value: "The request id to quote to support." },
  replayed: {
    on: "`create_order`",
    value: "`true` when the answer is an order the same details already created.",
  },
  error: { on: "Every error", value: "The [error envelope](/errors#format), as the HTTP API answers it." },
};

/** A paragraph of rules that ends a tool's result text, after the data it
 *  governs (the contract's `renderToolResult` adds each). */
type Rule =
  /** The contract's `presentationHint`: how to show the answer's hotels to the user. */
  | "presentation"
  | "note"
  | "esimReadiness"
  /** The contract's `ORDER_NEXT_STEP`: consent before the payment link. */
  | "consent"
  /** The contract's `PAY_NEXT_STEP`: how to pay with a token. */
  | "pay"
  /** The contract's `CANCEL_NEXT_STEP`: consent before a cancellation. */
  | "cancel";

/**
 * The rules that can end each tool's result text, in the order they come,
 * keyed by the contract's tools so a new tool fails the typecheck until it
 * is described. A successful result is one text block on every tool: the
 * answer, then these paragraphs. The consent rule ends a text that holds a
 * payment link, with only the pay rule, which repeats it, after it; the
 * cancel rule comes before. Checked against `renderToolResult`.
 */
export const MCP_TEXT_RULES: Record<ToolName, readonly Rule[]> = {
  search_hotels: ["presentation", "note"],
  search_esims: ["esimReadiness"],
  manage_esim: ["cancel", "consent", "pay"],
  get_hotel: ["presentation"],
  get_hotel_offers: ["presentation", "note"],
  request_price_match: [],
  get_price_match: [],
  watch_price: [],
  create_order: ["consent", "pay"],
  get_order: ["cancel", "consent", "pay"],
  // A page of orders gives no payment link and no way to pay.
  list_orders: [],
  cancel_order: ["cancel", "consent", "pay"],
  pay_order: ["cancel", "consent", "pay"],
  manage_account: [],
};

/** What each rule is, and when the text carries it. */
export const RULE_DOCS: Record<Rule, { name: string; when: string; says: string }> = {
  presentation: {
    name: "the presentation hint",
    when: "the answer shows at least one hotel",
    says: "it asks the model to show only what Fortrip returned, as cards where the client can draw them, or to compare the dates first when there are several",
  },
  note: {
    name: "the note reminder",
    when: "the call succeeds, even if it finds nothing",
    says: "it asks the assistant to pass on what matters to the user, what they chose or ruled out and what they are waiting for, when it looks nothing up",
  },
  esimReadiness: {
    name: "the eSIM ordering rules",
    when: "the answer shows eSIM offers",
    says: "check device compatibility and carrier lock, and use quantity for multiple eSIMs",
  },
  consent: {
    name: "the consent rule",
    when: "the answer holds a payment link",
    says: "it tells the model what to show the user, and to wait for a clear yes, before it gives the link",
  },
  pay: {
    name: "the pay rule",
    when: 'an order has a "Pay without the link" line',
    says: "it says how to request a shared payment token for the order and pay with `pay_order`, after the same yes",
  },
  cancel: {
    name: "the cancel rule",
    when: "a paid order can be cancelled now",
    says: "it tells the model to show the penalty, the refund and any coupon or points, and to wait for a clear yes, before it cancels",
  },
};

/** "a", "a and b", "a, b and c". */
const series = (items: string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items.join("");

/** What `tool`'s result holds, in words: one text block, the answer and the
 *  rules that can end it. */
export function contentSentence(tool: ToolName, lang: Lang): string {
  if (lang === "zh") {
    const rules = MCP_TEXT_RULES[tool].map((rule) => `${translate(lang, RULE_DOCS[rule].when)}附上${translate(lang, RULE_DOCS[rule].name)}`.replace(/附上(?=\w)/, "附上 "));
    return `结果是一个文本块 \`content[0]\`：以简洁文本写成的回答${rules.length > 0 ? `；末尾在${rules.join("，在")}` : ""}。`;
  }
  const rules = MCP_TEXT_RULES[tool].map((rule) => {
    const { name, when } = RULE_DOCS[rule];
    return `${name} when ${when}`;
  });
  const ending = rules.length > 0 ? `, then ${series(rules)}` : "";
  return `The result is one text block, \`content[0]\`: the answer as compact text${ending}.`;
}

/** The headings of the sections that end an operation's page. */
export const SURFACE_HEADINGS = {
  en: { mcp: "MCP tool", cli: "CLI command" },
  zh: { mcp: "MCP 工具", cli: "CLI 命令" },
} as const satisfies Record<Lang, { mcp: string; cli: string }>;

/** The tools the hosted server offers a client other than the CLI's bridge. */
const HOSTED = new Set(toolsFor({ tokenPay: false }).map((tool) => tool.name));

/** What a tool is over MCP, in words: its name, what a call does and where
 *  it is offered. Its input is the operation's, shown above it on the page. */
export function toolSentence(name: ToolName, access: string, lang: Lang): string {
  if (lang === "zh") {
    return `\`${name}\` · ${translate(lang, access)}。它把上面的输入作为一个对象接收。${HOSTED.has(name) ? "" : "只通过 CLI 的 `fortrip mcp` 提供。"}`;
  }
  const where = HOSTED.has(name) ? "" : " It is offered through the CLI's `fortrip mcp` alone.";
  return `\`${name}\` · ${access}. It takes the input above as one object.${where}`;
}
