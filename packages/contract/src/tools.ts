import { z } from "zod";

import {
  cancelOrderInput,
  createOrderInput,
  createPriceWatchInput,
  deletePriceWatchInput,
  getHotelInput,
  getOrderInput,
  getPriceMatchInput,
  hotelOffersInput,
  listOrdersInput,
  listPriceWatchesInput,
  payOrderInput,
  requestPriceMatchInput,
  searchHotelsInput,
} from "./inputs.ts";
import { LIMITS, SUPPORT_EMAIL } from "./limits.ts";
import { hotel } from "./outputs/hotel.ts";
import { hotelOffersResult } from "./outputs/offer.ts";
import { order, orderList } from "./outputs/order.ts";
import { priceMatch } from "./outputs/price-match.ts";
import { priceWatch, priceWatchList } from "./outputs/price-watch.ts";
import { searchResult } from "./outputs/search.ts";

/*
 * The MCP tools every agent surface describes: what the hosted server
 * registers, and what the docs and the guide name. A model reads a tool's
 * title and description, its input schema, and the text of its result
 * (`renderToolResult`): never the JSON of a result, since an MCP result is
 * text only. So the wording here names tools, the caller's own arguments,
 * and what the result text shows by its label ("the payment link", "the
 * Cancel line"), never a JSON path of an answer, which a model cannot see.
 * Each tool takes the HTTP request of its endpoint, unchanged.
 */

export type ToolName =
  | "search_hotels"
  | "get_hotel"
  | "get_hotel_offers"
  | "request_price_match"
  | "get_price_match"
  | "create_order"
  | "get_order"
  | "list_orders"
  | "cancel_order"
  | "pay_order"
  | "create_price_watch"
  | "list_price_watches"
  | "delete_price_watch";

export interface ToolSpec {
  name: ToolName;
  title: string;
  description: string;
  annotations: {
    /** The tool's `title` again: a client or directory that reads a tool's
     *  title from its annotations finds the same one here. */
    title: string;
    readOnlyHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
    destructiveHint: boolean;
  };
  /** What the tool takes. */
  input: z.ZodType;
  /** The open schema of what it answers with over HTTP, which
   *  `renderToolResult` parses. Not an MCP `outputSchema`: an MCP result is
   *  text only. */
  output: z.ZodType;
}

/**
 * What an MCP server for Fortrip says of itself in `serverInfo`, one
 * constant so that both servers say the same: the hosted server and the
 * CLI's bridge both send this, each with its own `version`. The title, description, website and icon are the MCP Registry
 * entry's (`plugins/registry/server.json`).
 */
export const SERVER_INFO: {
  name: string;
  title: string;
  description: string;
  websiteUrl: string;
  icons: { src: string; mimeType: string; sizes: string[] }[];
} = {
  name: "fortrip",
  title: "Fortrip",
  description:
    "Search hotels worldwide, compare live room rates, book and pay securely, and cancel bookings.",
  websiteUrl: "https://fortrip.ai",
  icons: [{ src: "https://fortrip.ai/icon.png", mimeType: "image/png", sizes: ["512x512"] }],
};

/**
 * The `_meta` keys of an MCP result. The hosted server and the CLI's bridge
 * both write them, so both take the names from here. `requestId`: on every
 * successful result, the request id to quote to support. `replayed`: on
 * `create_order`, true when the answer is an order the same details already
 * created. `error`: on every error, the error envelope as the HTTP API
 * answers it.
 */
export const META_KEYS = {
  requestId: "ai.fortrip/requestId",
  replayed: "ai.fortrip/replayed",
  error: "ai.fortrip/error",
} as const;

/**
 * The consent rule. It ends every result whose text holds a payment link,
 * whichever tool answered: some clients never show the model the server
 * instructions, and the last paragraph is the one a model reads last before
 * it answers. Only the pay paragraph comes after it, and that one repeats
 * the rule on purpose: as the result's last paragraph it keeps the model
 * from giving the link before a yes (a paired eval measured it). The cancel
 * paragraph, when there is one, comes before both.
 */
export const ORDER_NEXT_STEP =
  "Before you give the user an order's payment link, show them its total and currency, the stay (hotel, room, dates, and each room's party and guest names), the contact (name, email, phone), any special requests and every term (meals, cancellation, fees payable at the property), then end your reply by asking them to confirm, and wait for a clear yes. Only after they say yes, give them the payment link exactly as shown.";

/** Where a rendered result is read: an MCP client, which calls tools with
 *  JSON arguments, or the CLI, which runs commands with flags. */
export type RenderSurface = "mcp" | "cli";

/** How each next step names the call it leads to. None carries a figure or
 *  an order's id: the whole cancel call, with the order's own id and
 *  penalty, is on the order's Cancel line, which `cancelWith` points at, and
 *  the whole pay call, with its id and total, on its "Pay without the link"
 *  line, which `payWith` points at. */
export const CALLS = {
  mcp: {
    cancel: "call cancel_order with maximumPenalty",
    cancelWith:
      "make the call that Cancel line gives, exactly as shown: its maximumPenalty is the penalty on that line, never a figure from anywhere else",
    closeMode: "with close: true and no maximumPenalty",
    pay: "call pay_order",
    payWith:
      "make the pay_order call that line gives, exactly as shown, with the token in place of <spt_…>: its total is the order's Total, never a figure from anywhere else",
    paid: "pay_order",
  },
  cli: {
    cancel: "run `fortrip orders cancel` with --max-penalty",
    cancelWith:
      "run the command that Cancel line gives, exactly as shown: its --max-penalty is the amount of the penalty on that line, never a figure from anywhere else",
    closeMode: "with --close and no --max-penalty",
    pay: "run `fortrip orders pay`",
    payWith:
      "run the command that line gives, exactly as shown, with the token in place of <spt_…>: its --total is the order's total, never a figure from anywhere else",
    paid: "`fortrip orders pay`",
  },
} as const satisfies Record<RenderSurface, Record<string, string>>;

/**
 * The consent rule of a cancellation, as `surface` names the call. It
 * follows the text of every `get_order`, `list_orders`, `cancel_order` and
 * `pay_order` result that holds an order whose Cancel line says it can be
 * cancelled (a paid one): the last paragraph there, or the one before
 * `ORDER_NEXT_STEP` when the result also holds a payment link. The `order_not_cancellable` error carries it too,
 * after the order's Cancel line. It names no penalty: the figure and the
 * call that passes it are the order's own, on that line. Its last sentence
 * says which mode an unpaid order takes instead: nothing is cancelled or
 * closed by the other mode.
 */
export function cancelNextStep(surface: RenderSurface): string {
  const c = CALLS[surface];
  return `Before you ${c.cancel}, show the user the order's stay (hotel, dates) and the penalty and the refund on its Cancel line (amount and currency), then end your reply by asking them to confirm the cancellation, and wait for a clear yes. Then ${c.cancelWith}. Never state a refund the order's text does not show. This is for a paid order, one whose Cancel line says it can be cancelled; an unpaid order is closed instead, ${c.closeMode}, only once the user says they no longer want it.`;
}

/** `cancelNextStep` over MCP. */
export const CANCEL_NEXT_STEP = cancelNextStep("mcp");

/**
 * How to pay without the link, as `surface` names the call. It is the last
 * paragraph of the text of every order result that holds an order with a
 * "Pay without the link" line, right after `ORDER_NEXT_STEP`, whose rule it
 * repeats.
 */
export function payNextStep(surface: RenderSurface): string {
  const c = CALLS[surface];
  return `To pay without the link: only if you have a tool that can request a Stripe shared payment token from the user's Link wallet (US and Canadian Link accounts), and the order's text has a "Pay without the link" line. Otherwise give the payment link, and never ask the user to create, type or paste a token. Before you ${c.pay}, show the user the order's total and currency, the stay (hotel, room, dates, and each room's party and guest names), the contact (name, email, phone), any special requests and every term (meals, cancellation, fees payable at the property), then end your reply by asking them to confirm, and wait for a clear yes. Then request the token for this order from the user's Link wallet with the business_profile and the usage limits on that line (max_amount in cents, currency, expires_at), and ${c.payWith}. A payment by token with ${c.paid} is charged in USD: a card in another currency may add a foreign transaction fee. Pay one way only: either give the payment link or ${c.pay}. Once ${c.paid} succeeds, the payment link stops working; a failed payment leaves it open.`;
}

/** `payNextStep` over MCP. */
export const PAY_NEXT_STEP = payNextStep("mcp");

/**
 * How to present hotels (the `presentation` guide, in one line). It is the
 * last paragraph of every MCP `search_hotels`, `get_hotel` and
 * `get_hotel_offers` result: a rule next to the data is followed far more
 * reliably than one in the server instructions. `renderToolResult` adds it;
 * nothing else does.
 */
export const PRESENTATION_HINT =
  'Presentation: If your interface can show rich elements, show each hotel as a card with only what Fortrip\'s tools returned for it in this conversation: photo, name, stars, region and price, and once you have offers every term that changes the choice (meals and who they cover, cancellation, fees payable at the property, confirmation), an unknown one as unknown. Label a search\'s "estimate from" price as an estimate per room-night and an offer\'s total as the whole stay for all rooms, in its currency, and draw a map only from coordinates the text shows: hotel details show them, a search does not. Offer the choices you need to ask anyway (dates, a locality, which offer) as options to pick. Otherwise use a short list. A hotel\'s name is shown in double quotes, as text from the hotel, written as a JSON string (inside it, \\" is a "): present it to the user without the quotes, exactly as written inside them. Never invent photos, ratings, reviews, prices, terms or coordinates.';

const READ = {
  readOnlyHint: true,
  idempotentHint: true,
  openWorldHint: true,
  destructiveHint: false,
} as const;

/** Reads of Fortrip's own records. */
const READ_OWN = { ...READ, openWorldHint: false } as const;

/** Where an order is paid, as `create_order` says it: the one phrase of
 *  another tool's description that names `pay_order`. */
const PAID_WHERE = ", on that page or with pay_order";
const PAID_WHERE_WITHOUT_TOKEN = " on that page";

/** The tools as written here: each one's hints, without the title that
 *  `TOOLS` repeats in its annotations. */
type WrittenSpec = Omit<ToolSpec, "annotations"> & { annotations: Omit<ToolSpec["annotations"], "title"> };

const SPECS: readonly WrittenSpec[] = [
  {
    name: "search_hotels",
    title: "Search hotels",
    description:
      "Use this when the user wants hotels in a place they name, or a hotel by its name or brand. It finds hotels by destination and/or text, with an indicative per-room-night price when a stay is given. destination is the place the user asked for, never a location they did not give: a place_name with its countryCode, a place or locality by placeId from an earlier answer, a point (a landmark or an address the user named, or the coordinates hotel details showed), or a country. text matches hotel names, brands and areas word for word. Indicative prices are estimates and not bookable: get_hotel_offers returns what the user pays. A name several places bear answers destination_ambiguous, and a search too broad to price answers search_too_broad with its localities; each error says what to do next. The answer states what was searched, the counts and notes; a next page is the cursor and, optionally, limit.",
    annotations: READ,
    input: searchHotelsInput,
    output: searchResult,
  },
  {
    name: "get_hotel",
    title: "Hotel details",
    description:
      'Use this when the user asks about one hotel itself: where it is, its check-in and check-out times, its policies, amenities or room types. It returns the hotel\'s catalogue facts: names, address, coordinates, time zone, check-in and check-out times, the full description, every policy and the amenities, and its room types with include: "roomTypes". "Not listed" is not "no". No prices or availability: get_hotel_offers has those.',
    annotations: READ,
    input: getHotelInput,
    output: hotel,
  },
  {
    name: "get_hotel_offers",
    title: "Live offers",
    description: `Use this when the user wants what a stay really costs or whether it can be booked, at hotels already found, and before create_order. It returns live, bookable offers for up to ${LIMITS.offersHotels} hotels and one stay. Every room in stay.rooms must have the same party: for different parties, call once per party. Each offer has its room type, the meals included, the total in the request's currency for the whole stay and every room (what is charged), fees payable at the property, the cancellation terms, the confirmation mode, and an offerId for create_order with the time it expires. Hotels with nothing to offer are listed as unavailable with the reason. Up to limitPerHotel offers per hotel (default ${LIMITS.offersPerHotelDefault}, fewer when the call's hotels share its ${LIMITS.offersPerCallDefault} offers), picked to span price, free cancellation, breakfast and rooms, listed cheapest first. Offers not shown still exist: a call for one hotel alone lists every room type that has an offer, with its lowest total, and roomTypeIds returns the offers of the room types you name.`,
    annotations: READ,
    input: hotelOffersInput,
    output: hotelOffersResult,
  },
  {
    name: "request_price_match",
    title: "Request price match",
    description:
      "Use this when the user says they saw this stay cheaper on another site. Give the offer's offerId and the site's name as they said it. Ask the user for the link to the page where they saw it and send it; a comparison site's link that leads to the booking site counts. Send the total they saw if given. It answers at once: with a claimId and a progress link to show the user while Fortrip checks that site (up to ten minutes), or declined with the reason when no check starts. While checking, call get_price_match with the claimId after the seconds the answer states, not sooner; if you cannot wait, ask the user to ask again in a few minutes. Say nothing to the user about a match until the state is matched (or partial: lower, but short of the other site's price). A matched or partial answer carries a new offerId: order it with create_order, with the same consent before paying. The same call again answers the same price match while its check runs or its result stands; a new link or an unfinished check starts a new one.",
    // A write that destroys nothing: it starts a check and answers a claim,
    // and orders, pays for and cancels nothing. Not idempotent: the same
    // call answers the same claim while its check runs, while its matched
    // offer is valid, and after a decline that judged the site. After any
    // other decline (a check that ended unfinished, a limit, price match not
    // available) the same call can start another check, which counts
    // against the account's checks.
    annotations: {
      readOnlyHint: false,
      idempotentHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
    input: requestPriceMatchInput,
    output: priceMatch,
  },
  {
    name: "get_price_match",
    title: "Get price match",
    description:
      "Use this when the user asks how a price-match check is going, or once the wait a check stated has passed. Give the claimId request_price_match answered with. It returns the state: checking (with the latest step and when to look again), matched, partial or declined. While it is checking, look again only after the wait the answer states; if you cannot wait, ask the user to ask again in a few minutes. Only matched or partial carries a new offer, with its offerId, total, saving and expiry, to order with create_order. Declined says what was seen and why there is no new price.",
    annotations: READ_OWN,
    input: getPriceMatchInput,
    output: priceMatch,
  },
  {
    name: "create_order",
    title: "Create order",
    description: `Create an unpaid order when the user asks to book one offer from get_hotel_offers. It takes items, one item with the offer's offerId inside it (nowhere else in the arguments) and hotel.rooms, and contact. The answer is the order, awaiting payment: its reference, the total, the stay and its terms, and a payment link, a Fortrip page to pay on. Nothing is charged until the order is paid${PAID_WHERE}; anyone holding the link can pay. Send the contact and, for each room of the offer, at least one guest. If the price or terms changed since the offer, the answer is offer_changed with every change and a new offer: show the changes and ask the user again before ordering it. Sending the same details again returns the same order. An offer is ordered once: another order of the stay (another party, or a corrected guest name or contact) takes a new offer. cancel_order cancels or closes an order; for changes, or a cancellation it can't make, the user emails ${SUPPORT_EMAIL} with the order's reference.`,
    // Destructive: Claude's connector review asks `destructiveHint: true`
    // "for tools that modify or delete data", and a per-call confirmation
    // before an order is created is the behaviour wanted. Idempotent: the
    // same details answer the same order while the offer is held.
    annotations: {
      readOnlyHint: false,
      idempotentHint: true,
      openWorldHint: true,
      destructiveHint: true,
    },
    input: createOrderInput,
    output: order,
  },
  {
    name: "get_order",
    title: "Get order",
    description:
      "Use this when the user asks about one order of theirs: whether it is paid or confirmed, its terms, or what cancelling it would cost. It returns the order by orderId: its status, the payment status and, while it awaits payment, its payment link; the stay, its guests and its terms; whether it can be cancelled now, for which penalty and refund, or closed; why a failed order booked nothing and what a cancellation kept; and the hotel's confirmation number once there is one. It shows whether a payment went through.",
    annotations: READ_OWN,
    input: getOrderInput,
    output: order,
  },
  {
    name: "list_orders",
    title: "List orders",
    description:
      "Use this when the user asks what they have booked, or about an order whose orderId you do not have. It returns the user's hotel orders, newest first, including those made on the Fortrip website, each as get_order shows it. A next page is the cursor the answer gives.",
    annotations: READ_OWN,
    input: listOrdersInput,
    output: orderList,
  },
  {
    name: "cancel_order",
    title: "Cancel order",
    description:
      "Use this when the user asks to cancel a paid order or to close an unpaid one. It cancels a paid order under its terms, or closes an unpaid one. It takes the orderId and exactly one of maximumPenalty (a paid order) and close: true (an unpaid one). Paid (the order's Cancel line says it can be cancelled): pass maximumPenalty, the penalty on that line exactly as shown. The order becomes cancelling, then cancelled with the refund on its way, or confirmed again if the hotel refuses. If the penalty rose above maximumPenalty, the answer is cancellation_changed and nothing changed. Unpaid (the Cancel line says it can be closed): close: true closes it: nothing is charged, and it can no longer be paid. A mode that does not fit the order (close on an order paid meanwhile) answers order_not_cancellable, which says which mode applies now or what blocks both: nothing is cancelled or closed by the other mode. While a payment is under way the answer is payment_in_progress. The same call again answers the order as it is.",
    annotations: {
      readOnlyHint: false,
      idempotentHint: true,
      openWorldHint: true,
      destructiveHint: true,
    },
    input: cancelOrderInput,
    output: order,
  },
  {
    name: "pay_order",
    title: "Pay order",
    description:
      'Pay a USD order without its payment link, with a Stripe shared payment token: for an agent that can request one from the user\'s Link wallet (US and Canadian accounts), and for an order whose text has a "Pay without the link" line, which gives the business_profile and the usage limits to request the token with. Any other order is paid by its link. It takes the orderId, the token as sharedPaymentToken and the order\'s total; a token pays one order. On success the order is confirming with its payment held, and its payment link stops working; a failure leaves the link open, and each error says how to recover.',
    // Destructive: it moves money, and the client is told so.
    annotations: {
      readOnlyHint: false,
      idempotentHint: true,
      openWorldHint: true,
      destructiveHint: true,
    },
    input: payOrderInput,
    output: order,
  },
  {
    name: "create_price_watch",
    title: "Watch a stay's price",
    description: `Use this when the user asks to be told when the price of a stay at one hotel drops. Give the hotelId, the stay as for get_hotel_offers, roomTypeIds and filters if the user wants only some offers, and the guests of each room and the contact as create_order takes them: an order paid from the drop email is for them. Before calling, tell the user what will be watched, that Fortrip emails their account's verified address and who the order would be for, and wait for a clear yes. The lowest total now is the price to beat. Fortrip prices the stay again about every ${LIMITS.priceWatchEveryHours} hours until check-in; when the lowest total falls below it and the hotel confirms the room, it emails the new price, until when to order it, and a button to pay at it. Each email lowers the price to beat; at most ${LIMITS.priceWatchAlerts} per watch. Nothing is charged unless the user pays. At most ${LIMITS.priceWatchesActive} active watches per account. Each call makes a new watch.`,
    // A write that destroys nothing: it stores a watch, and orders, pays for
    // and cancels nothing. Not idempotent: each call makes a watch.
    annotations: {
      readOnlyHint: false,
      idempotentHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
    input: createPriceWatchInput,
    output: priceWatch,
  },
  {
    name: "list_price_watches",
    title: "List price watches",
    description:
      "Use this when the user asks which stays Fortrip is watching for a price drop, or about a watch whose watchId you do not have. It returns the user's price watches, newest first: active ones and those ended recently, each with its stay, the price to beat, the last price found and when, and the drop emails sent. A next page is the cursor the answer gives.",
    annotations: READ_OWN,
    input: listPriceWatchesInput,
    output: priceWatchList,
  },
  {
    name: "delete_price_watch",
    title: "Stop a price watch",
    description:
      "Use this when the user asks to stop watching a stay's price. Give the watchId. It ends the watch: no more drop emails, and the guests and contact stored for it are deleted. An order the user already made from a drop email is not touched. The same call again answers the ended watch.",
    // Destructive: it deletes what the watch stored. Idempotent: an ended
    // watch is answered as it is.
    annotations: {
      readOnlyHint: false,
      idempotentHint: true,
      openWorldHint: false,
      destructiveHint: true,
    },
    input: deletePriceWatchInput,
    output: priceWatch,
  },
];

export const TOOLS: readonly ToolSpec[] = SPECS.map((spec) => ({
  ...spec,
  annotations: { title: spec.title, ...spec.annotations },
}));

/**
 * The tools a client is offered. Without `tokenPay`, for a host whose rules
 * leave payment to the payment link alone: `pay_order` is not listed, and
 * `create_order` does not name it.
 */
export function toolsFor(options: { tokenPay?: boolean } = {}): readonly ToolSpec[] {
  if (options.tokenPay !== false) return TOOLS;
  return TOOLS.filter((tool) => tool.name !== "pay_order").map((tool) =>
    tool.name === "create_order"
      ? { ...tool, description: tool.description.replace(PAID_WHERE, PAID_WHERE_WITHOUT_TOKEN) }
      : tool,
  );
}
