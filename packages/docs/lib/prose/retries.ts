import { type ErrorCode, ORDER_HTTP, type ToolName } from "@fortrip/agent-contract";

/** What sending a call again does. */
export interface RetryDoc {
  /** The calls, by tool; a row of reads names them by title. */
  tools: readonly ToolName[];
  /** Read calls, named together in one row. */
  reads?: true;
  again: string;
  againZh: string;
}

/** What to do after a pay call timed out. The one statement of it: the retry
 *  table and the MCP page's timeouts both render it. */
export const PAY_AFTER_TIMEOUT =
  "read the order (`get_order`). If it is still `awaiting_payment` and no payment is processing, retry with the same token, never a new one.";

export const PAY_AFTER_TIMEOUT_ZH =
  "先用 `get_order` 查单。只有订单仍为 `awaiting_payment` 且没有支付在处理时，才能用原令牌重试一次。不要更换令牌或同时发送支付链接。";

/**
 * How to retry each code a retry can help: once with the same details, or by
 * reading the order (another payment is under way). error-docs.test.ts checks
 * these are exactly the codes `ERROR_CODES` marks retryable.
 */
export const RETRY_WAYS = {
  once: ["rate_limited", "ordering_paused", "service_unavailable"],
  readOrder: ["payment_in_progress"],
} as const satisfies Record<string, readonly ErrorCode[]>;

/**
 * What a repeated call answers, for the HTTP API and the MCP tools alike.
 * Checked against the server's behaviour: an order's request is matched by
 * its items and the canonical contact, guests per room and special requests
 * (names with spacing and apostrophes normalized, the email lowercased, the
 * phone as its digits and a leading `+`). A token pays once and its replay answers
 * the first call's outcome; a cancel repeated on an order it already
 * cancelled or closed answers that order.
 */
export const RETRY_DOCS: readonly RetryDoc[] = [
  {
    tools: ["create_order"],
    againZh: `原样重发会返回同一订单。核对报价、数量、联系人、各房间住客和特殊要求。重复请求在 HTTP 中返回 ${ORDER_HTTP.replayedStatus} 和 \`${ORDER_HTTP.replayedHeader}: true\`，在 MCP 中查看 \`_meta["ai.fortrip/replayed"]\`。`,
    again: `Safe. The same details answer the same order: HTTP ${ORDER_HTTP.replayedStatus} with \`${ORDER_HTTP.replayedHeader}: true\`, or \`_meta["ai.fortrip/replayed"]\` over MCP. The same details are the same offers and quantities, contact, guests in each room and special requests; spacing in a name, the email's letter case, and spaces and punctuation in the phone don't count (a leading \`+\` does). An unpaid order can be replaced with a new selection. A reused offer that cannot be ordered again answers \`offer_already_ordered\`. A call with the same details made while the first is still running answers the same order too.`,
  },
  {
    tools: ["pay_order"],
    againZh: `超时后，${PAY_AFTER_TIMEOUT_ZH} 遇到 \`payment_in_progress\` 时，等待 \`retryAfterSeconds\` 指定的秒数再查单。`,
    again: `Safe with the same token: it answers what the first call answered, and the order is never charged twice. After a timeout, ${PAY_AFTER_TIMEOUT} While another payment of the order is under way, the answer is \`payment_in_progress\`: read the order after \`retryAfterSeconds\`.`,
  },
  {
    tools: ["request_price_match"],
    againZh: `用 \`priceMatchId\` 在 \`checkAgainAfterSeconds\` 指定的时间后调用 \`get_price_match\`。重复提交有可能发起新核查并占用次数。`,
    again: "Answers the same price match, with the same `priceMatchId`, while its check runs, while the coupon of a match can be used, and after a decline that judged the site (`not_lower`, `not_offered`, `site_unreadable`, `site_not_covered`). With a new link, or after any other decline (`unfinished`, `code_lower`, a limit, `unavailable`), the same call can start a new check, and each check counts against the account's checks. After `code_lower` a new check ends the same way until that coupon is on another order or gone from the account. To follow a check, read it with `get_price_match` after `checkAgainAfterSeconds`; don't send the request again to ask how it is going.",
  },
  {
    tools: ["watch_price"],
    againZh: "可以重试。重复发送同一 `offerId` 不会改变提醒，返回 `outcome: \"started\"`；重复停止返回同一结果；都不传时只读取。已降价的提醒已经结束，再发送同一房型的 `offerId` 会开始一条新提醒。",
    again: "Safe. The same `offerId` again changes nothing and answers `outcome: \"started\"`; stopping a watch twice answers the same; with neither, it only reads. A watch whose price dropped has ended, and the same room's `offerId` starts a new one.",
  },
  {
    tools: ["cancel_order"],
    againZh: `保留原来的 \`expectedStatus\`、\`maximumPenalty\` 和 \`items\`。重复调用会返回当前订单。状态或费用变化时，重新展示罚金和退款并取得用户同意。`,
    again: "Keep the original `expectedStatus`, `maximumPenalty` and `items`. Fresh consent is required to change them. A repeated cancellation answers the order as it is now. Selected items can reach `cancelled` while other items stand. An unpaid order is `closed`. An order that can't be cancelled now answers `order_not_cancellable`. Whether waiting helps is in its details: an order whose `status` is `confirming` or `cancelling`, or whose `cancel.blockedBy` is `payment_in_progress`, will change, so read the order again later; nothing else that blocks it passes by waiting.",
  },
  {
    tools: ["manage_esim"],
    againZh: "可以重试。已暂停的再暂停、在用的再恢复，都不会有变化，返回当前订单。",
    again: "Safe. Pausing a paused eSIM, or resuming one that is on, changes nothing and answers the order as it is now.",
  },
  {
    tools: ["manage_account"],
    againZh: "可以重试。同一个 `redeem` 再发一次不会有变化，返回 `already_redeemed`；换来的券已经用掉时返回 `refused` 和 `reason: \"already_used\"`。同一条 `note` 再发一次也只显示一条。两个都不传时只读取。",
    again: "Safe. The same `redeem` again changes nothing and answers `already_redeemed`, or `refused` with `reason: \"already_used\"` once its coupon has been used. The same `note` again is shown once. With neither, it only reads.",
  },
  {
    tools: ["search_hotels", "search_esims", "get_hotel", "get_hotel_offers", "get_price_match", "get_order", "list_orders"],
    reads: true,
    againZh: "可以重试。每次读取都计入[速率限制](/errors#rate-limits)。",
    again: "Safe. They change nothing; each call counts against its [rate limit](/errors#rate-limits).",
  },
];
