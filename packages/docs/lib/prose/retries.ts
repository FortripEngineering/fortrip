import { type ErrorCode, ORDER_HTTP, type ToolName } from "@fortrip/agent-contract";

/** What sending a call again does. */
export interface RetryDoc {
  /** The calls, by tool; a row of reads names them by title. */
  tools: readonly ToolName[];
  /** Read calls, named together in one row. */
  reads?: true;
  again: string;
}

/** What to do after a pay call timed out. The one statement of it: the retry
 *  table and the MCP page's timeouts both render it. */
export const PAY_AFTER_TIMEOUT =
  "read the order (`get_order`). If it is still `awaiting_payment`, pay again with the same token, never a new one.";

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
    again: `Safe. The same details answer the same order: HTTP ${ORDER_HTTP.replayedStatus} with \`${ORDER_HTTP.replayedHeader}: true\`, or \`_meta["ai.fortrip/replayed"]\` over MCP. The same details are the same offers and quantities, contact, guests in each room and special requests; spacing in a name, the email's letter case, and spaces and punctuation in the phone don't count (a leading \`+\` does). An unpaid order can be replaced with a new selection. A reused offer that cannot be ordered again answers \`offer_already_ordered\`. A call with the same details made while the first is still running answers the same order too.`,
  },
  {
    tools: ["pay_order"],
    again: `Safe with the same token: it answers what the first call answered, and the order is never charged twice. After a timeout, ${PAY_AFTER_TIMEOUT} While another payment of the order is under way, the answer is \`payment_in_progress\`: read the order after \`retryAfterSeconds\`.`,
  },
  {
    tools: ["request_price_match"],
    again: "Answers the same price match, with the same `priceMatchId`, while its check runs, while its matched total is valid, and after a decline that judged the site (`not_lower`, `not_offered`, `site_unreadable`, `site_not_covered`). With a new link, or after any other decline (`unfinished`, `code_lower`, a limit, `unavailable`), the same call can start a new check, and each check counts against the account's checks. After `code_lower` a new check ends the same way until that code is on another order or gone from the account. To follow a check, read it with `get_price_match` after `checkAgainAfterSeconds`; don't send the request again to ask how it is going.",
  },
  {
    tools: ["cancel_order"],
    again: "Keep the original `expectedStatus`, `maximumPenalty` and `items`. Fresh consent is required to change them. A repeated cancellation answers the order as it is now. Selected items can reach `cancelled` while other items stand. An unpaid order is `closed`. An order that can't be cancelled now answers `order_not_cancellable`. Whether waiting helps is in its details: an order whose `status` is `confirming` or `cancelling`, or whose `cancel.blockedBy` is `payment_in_progress`, will change, so read the order again later; nothing else that blocks it passes by waiting.",
  },
  {
    tools: ["search_hotels", "search_esims", "get_hotel", "get_hotel_offers", "get_price_match", "get_order", "list_orders"],
    reads: true,
    again: "Safe. They change nothing; each call counts against its [rate limit](/errors#rate-limits).",
  },
];
