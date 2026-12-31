import { z } from "zod";

import { COMMANDS, commandInvocation } from "../commands.ts";
import { parseOpen } from "../conventions/open.ts";
import type { AccountSummary } from "../outputs/account-summary.ts";
import type { EsimSearchResult } from "../outputs/esim.ts";
import type { Hotel } from "../outputs/hotel.ts";
import type { HotelOffersResult } from "../outputs/offer.ts";
import { type Order, order as orderSchema, orderList } from "../outputs/order.ts";
import { readablePriceMatch } from "../outputs/price-match.ts";
import type { PriceWatches } from "../outputs/price-watch.ts";
import type { SearchResult } from "../outputs/search.ts";
import {
  cancelNextStep,
  ORDER_NEXT_STEP,
  payNextStep,
  presentationHint,
  type RenderSurface,
  TOOLS,
  type ToolName,
} from "../tools.ts";
import { readableAccountSummary, renderAccountSummary } from "./account-summary.ts";
import { readableEsimSearch, renderEsimSearch } from "./esim.ts";
import { inTimeZone, raw } from "./format.ts";
import { noteHint } from "./history.ts";
import { renderHotel } from "./hotel.ts";
import { readableOffers, renderOffers } from "./offers.ts";
import { hasOpenCancel, historyLines, orderRules, readableOrder, renderOrder, renderOrderList, UnreadableOrder } from "./order.ts";
import { readableMatch, renderPriceMatch } from "./price-match.ts";
import { readablePriceWatches, renderPriceWatches } from "./price-watch.ts";
import { readableSearch, renderSearch } from "./search.ts";
import { ours, own } from "./third-party.ts";

export { renderError } from "./errors.ts";

/*
 * The text of a tool result: the one text block an MCP result
 * holds, and what the CLI prints by default. Pure functions of the public
 * object and the surface: a next call is a tool's arguments over MCP, a
 * command and its flags on the CLI.
 */

export type RenderedTool = ToolName;

/** How to present the hotels `data`, the answer of `tool`, shows; null when
 *  it shows none. A search has them in its `data`, an offers answer in its
 *  dates' `hotels`, and every `get_hotel` answer is one. Read from the data as it
 *  came, as the other rules are, so a result that does not parse still gets
 *  what it holds. */
function howToPresent(tool: RenderedTool, data: unknown, onCard?: boolean): string | null {
  if (tool === "get_hotel") return presentationHint(tool, { onCard });
  if (tool === "get_hotel_offers") {
    const dates = (data as Record<string, unknown> | null)?.dates;
    if (!Array.isArray(dates) || !dates.some((d) => Array.isArray(d?.hotels) && d.hotels.length > 0)) return null;
    return presentationHint(tool, { onCard, severalDates: dates.length > 1 });
  }
  if (tool !== "search_hotels") return null;
  const hotels = (data as Record<string, unknown> | null)?.data;
  if (!Array.isArray(hotels) || hotels.length === 0) return null;
  const priced = hotels.some((h) => h.indicativePrice != null);
  return presentationHint(tool, { onCard, priced });
}

/**
 * The whole model-facing text of `data`, the answer of `tool`, on `surface`:
 * tools (`mcp`, the default) or commands (`cli`). Whoever sends it adds
 * nothing: the hosted server and the CLI's bridge send this as the result's
 * one text block.
 *
 * `data` is parsed with the tool's open output schema: unknown fields are
 * ignored, and an unknown value is shown as it came only when it reads as a
 * code. A result that does not parse is shown as JSON, never thrown. A list
 * of orders degrades per order: one that does not parse is JSON on its one
 * line, and the others are shown in full. An optional part that does not
 * parse costs neither: a note's details, and what an order says of a
 * cancellation, a failure or a token request, are then read as not there
 * (`readableSearch`, `readableOrder`).
 *
 * After the data come the rules it governs, each a paragraph, last:
 * - the cancel rule (`cancelNextStep`) when a result holds a paid order that
 *   can be cancelled now (one not paid carries none: cancelling it has no
 *   penalty), for every order tool but `create_order`, whose answer is an
 *   order just made or made before, not one read to cancel;
 * - then the consent rule (`ORDER_NEXT_STEP`) whenever the result holds a
 *   payment link, whichever tool answered, so that it ends the text; only
 *   the pay rule (`payNextStep`) follows it, when an order has a "Pay
 *   without the link" line, and that one repeats it;
 * - on MCP, how to present hotels (`presentationHint`) for `search_hotels`,
 *   `get_hotel` and `get_hotel_offers`, when the result shows at least one
 *   hotel (`howToPresent`): a search that matched none, and an offers answer
 *   with no hotel, have nothing to present. The CLI's text carries none:
 *   there the rule is the skill's, as before;
 * - on every answer of `search_hotels` and `get_hotel_offers`, to pass on what
 *   the user says when no other call would (`noteHint`).
 *
 * `options.tokenPay: false`, for a client not offered payment by token: no
 * order has a "Pay without the link" line, and no result ends with the pay
 * rule. The order is read as if it could not be paid by token.
 *
 * `options.onCard`, for a client whose user sees Fortrip's hotels and orders on
 * its own cards: the card lays a hotel out, so the hint says nothing of that
 * (offers for several dates have no card, and keep it),
 * and pressing an order's Pay button is the yes, so the consent rule is left
 * out. The cancel rule and the pay rule stay: no button stands for either.
 *
 * `options.keepsNotes: false`, for a caller whose notes Fortrip doesn't keep (one
 * signed out, or an API key): no result ends with the reminder to pass one on.
 *
 * `options.timeZone`, the user's, when the caller knows it (an IANA name): every
 * time is written in it, and names it. Without one, or with a name that is no
 * zone's, times are in UTC.
 */
export function renderToolResult(
  tool: RenderedTool,
  data: unknown,
  surface: RenderSurface = "mcp",
  options: RenderOptions = {},
): string {
  const present = surface === "mcp" ? howToPresent(tool, data, options.onCard) : null;
  let hint = present ? `\n\n${present}` : "";
  if (options.keepsNotes !== false && (tool === "search_hotels" || tool === "get_hotel_offers")) hint += `\n\n${noteHint(surface)}`;
  const read = options.tokenPay === false ? withoutTokenRequest(data) : data;
  return inTimeZone(options.timeZone, () => resultText(tool, read, surface, hint.length, !options.onCard)) + hint;
}

export type RenderOptions = { tokenPay?: boolean; onCard?: boolean; keepsNotes?: boolean; timeZone?: string | null };

/** `value` with every `payment.tokenRequest` inside it null: what a client
 *  not offered payment by token is shown. Anything else is left as it came. */
function withoutTokenRequest(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutTokenRequest);
  if (typeof value !== "object" || value === null) return value;
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    out[key] =
      key === "payment" && typeof inner === "object" && inner !== null && "tokenRequest" in inner
        ? { ...inner, tokenRequest: null }
        : withoutTokenRequest(inner);
  }
  return out;
}

/** A page of orders, whatever its orders are: each is read on its own. */
const orderPage = orderList.extend({ data: z.array(z.unknown()) });

/** `after` is the length of what the caller adds after this text, for the
 *  budget; `asksYes`, whether a payment link brings the consent rule. */
function resultText(tool: RenderedTool, data: unknown, surface: RenderSurface, after: number, asksYes: boolean): string {
  const schema = tool === "list_orders" ? orderPage : TOOLS.find((t) => t.name === tool)?.output;
  let parsed: unknown;
  try {
    if (!schema) throw new Error(`no output schema for ${tool}`);
    const readable = READABLE[tool];
    if (tool === "request_price_match" || tool === "get_price_match")
      return renderPriceMatch(readablePriceMatch.parse(readableMatch(data)), surface);
    parsed = parseOpen(schema, readable ? readable(data) : data);
  } catch {
    const spec = COMMANDS.find((command) => command.tool === tool);
    const name = surface === "cli" && spec ? commandInvocation(spec) : tool;
    // One line, after our words: the JSON's strings are the data's, in JSON's quotes.
    const text = ours`This ${own(name)} result is not in the expected shape; as JSON: ${raw(data)}`;
    return withRules(text, surface, {
      cancel: CANCEL_TOOLS.has(tool) && holdsCancellable(data),
      consent: asksYes && ORDER_TOOLS.has(tool) && holdsPaymentUrl(data),
      pay: ORDER_TOOLS.has(tool) && holdsTokenRequest(data),
    });
  }
  switch (tool) {
    case "search_hotels":
      return renderSearch(parsed as SearchResult, surface);
    case "get_hotel":
      return renderHotel(parsed as Hotel);
    case "get_hotel_offers":
      return renderOffers(parsed as HotelOffersResult, surface, after);
    case "search_esims":
      return renderEsimSearch(parsed as EsimSearchResult, surface);
    case "watch_price":
      return renderPriceWatches(parsed as PriceWatches, surface);
    case "manage_account":
      return renderAccountSummary(parsed as AccountSummary, surface);
    case "get_order": {
      // Only get_order shows what happened to the order, after its facts.
      const order = parsed as Order;
      const history = historyLines(order).join("\n");
      const text = [renderOrder(order, surface), history, ...orderRules(order, surface)].filter(Boolean).join("\n\n");
      return withConsent(tool, surface, text, [order], asksYes);
    }
    case "create_order":
    case "manage_esim":
    case "cancel_order":
    case "pay_order": {
      const order = parsed as Order;
      const text = [renderOrder(order, surface), ...orderRules(order, surface)].join("\n\n");
      return withConsent(tool, surface, text, [order], asksYes);
    }
    case "list_orders": {
      const page = parsed as z.output<typeof orderPage>;
      const orders = page.data.map((value) => {
        const read = orderSchema.safeParse(readableOrder(value));
        return read.success ? read.data : new UnreadableOrder(value);
      });
      return withConsent(tool, surface, renderOrderList({ ...page, data: orders }, surface), orders, asksYes);
    }
  }
}

/** How a result is read before it is parsed: without the optional parts
 *  that do not parse. A list's orders are read one by one, after. */
const READABLE: Partial<Record<RenderedTool, (data: unknown) => unknown>> = {
  search_hotels: readableSearch,
  get_hotel_offers: readableOffers,
  search_esims: readableEsimSearch,
  manage_esim: readableOrder,
  create_order: readableOrder,
  get_order: readableOrder,
  watch_price: readablePriceWatches,
  cancel_order: readableOrder,
  pay_order: readableOrder,
  manage_account: readableAccountSummary,
};

/** The tools that answer orders: their texts carry the consent rule and the
 *  pay rule by what they hold. */
const ORDER_TOOLS = new Set<RenderedTool>(["manage_esim", "create_order", "get_order", "list_orders", "cancel_order", "pay_order"]);

/** Those that carry the cancel rule too: every one but `create_order`. */
const CANCEL_TOOLS = new Set<RenderedTool>(["manage_esim", "get_order", "list_orders", "cancel_order", "pay_order"]);

/** Whether a raw value holds a `payment.url` string anywhere inside it. */
function holdsPaymentUrl(value: unknown, seen = new Set<unknown>()): boolean {
  if (typeof value !== "object" || value === null || seen.has(value)) return false;
  seen.add(value);
  const payment = (value as { payment?: unknown }).payment;
  if (
    typeof payment === "object" &&
    payment !== null &&
    typeof (payment as { url?: unknown }).url === "string" &&
    (payment as { url: string }).url !== ""
  ) {
    return true;
  }
  return Object.values(value).some((v) => holdsPaymentUrl(v, seen));
}

/** Whether a raw value holds a `payment.tokenRequest` object anywhere inside it. */
function holdsTokenRequest(value: unknown, seen = new Set<unknown>()): boolean {
  if (typeof value !== "object" || value === null || seen.has(value)) return false;
  seen.add(value);
  const payment = (value as { payment?: unknown }).payment;
  const request =
    typeof payment === "object" && payment !== null
      ? (payment as { tokenRequest?: unknown }).tokenRequest
      : undefined;
  if (typeof request === "object" && request !== null) return true;
  return Object.values(value).some((v) => holdsTokenRequest(v, seen));
}

/** Whether a raw value holds a paid order that can be cancelled now: one
 *  not awaiting payment whose `cancel.blockedBy` is null. */
function holdsCancellable(value: unknown, seen = new Set<unknown>()): boolean {
  if (typeof value !== "object" || value === null || seen.has(value)) return false;
  seen.add(value);
  const { cancel, status } = value as { cancel?: unknown; status?: unknown };
  if (
    typeof cancel === "object" &&
    cancel !== null &&
    (cancel as { blockedBy?: unknown }).blockedBy === null &&
    status !== "awaiting_payment"
  ) {
    return true;
  }
  return Object.values(value).some((v) => holdsCancellable(v, seen));
}

/** The rules an order's text is followed by. An order of a list that did
 *  not parse is looked through as it came, as a whole result that did not. */
function withConsent(
  tool: RenderedTool,
  surface: RenderSurface,
  text: string,
  orders: (Order | UnreadableOrder)[],
  asksYes: boolean,
): string {
  const some = (read: (o: Order) => boolean, held: (value: unknown) => boolean) =>
    orders.some((o) => (o instanceof UnreadableOrder ? held(o.value) : read(o)));
  // A page of orders shows no payment link and no way to pay or cancel,
  // get_order showing an order in full first; one shown as JSON still may.
  const full = tool !== "list_orders";
  return withRules(text, surface, {
    cancel: CANCEL_TOOLS.has(tool) && some((o) => full && hasOpenCancel(o), holdsCancellable),
    consent: asksYes && some((o) => full && o.payment.url !== null, holdsPaymentUrl),
    pay: some((o) => full && o.payment.tokenRequest !== null, holdsTokenRequest),
  });
}

/**
 * `text` and the rules that apply to it, in the one order they come in: the
 * cancel rule first, then the consent rule, then the pay rule that repeats
 * it. So a result that holds a payment link ends with the rule about giving
 * that link, whatever else it holds.
 */
function withRules(
  text: string,
  surface: RenderSurface,
  applies: { cancel: boolean; consent: boolean; pay: boolean },
): string {
  return [
    text,
    applies.cancel ? cancelNextStep(surface) : "",
    applies.consent ? ORDER_NEXT_STEP : "",
    applies.pay ? payNextStep(surface) : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
