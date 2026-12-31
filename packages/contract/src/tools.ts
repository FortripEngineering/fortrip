import { z } from "zod";

import {
  cancelOrderInput,
  createOrderInput,
  createOrderInputWithoutEsims,
  getHotelInput,
  getOrderInput,
  getPriceMatchInput,
  hotelOffersInput,
  listOrdersInput,
  manageAccountInput,
  manageEsimInput,
  payOrderInput,
  requestPriceMatchInput,
  searchEsimsInput,
  searchHotelsInput,
  watchPriceInput,
} from "./inputs.ts";
import { CHINA_IPHONES, LIMITS, SUPPORT_EMAIL } from "./limits.ts";
import { accountSummary } from "./outputs/account-summary.ts";
import { esimSearchResult } from "./outputs/esim.ts";
import { hotel } from "./outputs/hotel.ts";
import { hotelOffersResult } from "./outputs/offer.ts";
import { order, orderList } from "./outputs/order.ts";
import { priceMatch } from "./outputs/price-match.ts";
import { priceWatches } from "./outputs/price-watch.ts";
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
  | "search_esims"
  | "manage_esim"
  | "request_price_match"
  | "get_price_match"
  | "watch_price"
  | "create_order"
  | "get_order"
  | "list_orders"
  | "cancel_order"
  | "pay_order"
  | "manage_account";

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
    "Book hotel rooms worldwide, then check or cancel a booking, all from the chat.",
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
  "Before you give the user an order's payment link, show them its total and currency (with any coupon and points, and what each took off), each item (for a hotel: hotel, room, dates, and each room's party and guest names), the contact (name, email, phone), any special requests and every term (meals, cancellation, fees payable at the property), then end your reply by asking them to confirm, and wait for a clear yes. Only after they say yes, give them the payment link exactly as shown.";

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
    pay: "call pay_order",
    payWith:
      "make the pay_order call that line gives, exactly as shown, with the token in place of <spt_…>: its total is the order's Total, never a figure from anywhere else",
    paid: "pay_order",
  },
  cli: {
    cancel: "run `fortrip orders cancel` with --max-penalty",
    cancelWith:
      "run the command that Cancel line gives, exactly as shown: its --max-penalty is the amount of the penalty on that line, never a figure from anywhere else",
    pay: "run `fortrip orders pay`",
    payWith:
      "run the command that line gives, exactly as shown, with the token in place of <spt_…>: its --total is the order's total, never a figure from anywhere else",
    paid: "`fortrip orders pay`",
  },
} as const satisfies Record<RenderSurface, Record<string, string>>;

/**
 * The consent rule of a cancellation, as `surface` names the call. It
 * follows the text of every `get_order`, `cancel_order` and `pay_order`
 * result that holds a paid order whose Cancel line says it can
 * be cancelled: the last paragraph there, or the one before
 * `ORDER_NEXT_STEP` when the result also holds a payment link. It names no
 * penalty: the figure and the call that passes it are the order's own, on
 * that line. An order not paid has no penalty and no refund to show: its
 * own Cancel line says how it is cancelled, on the user's word.
 */
export function cancelNextStep(surface: RenderSurface): string {
  const c = CALLS[surface];
  return `Before you ${c.cancel}, show the user what is cancelled (for a hotel: hotel, dates) and the penalty, the refund and any coupon or points on its Cancel line (amount and currency), then end your reply by asking them to confirm the cancellation, and wait for a clear yes. Then ${c.cancelWith}. Never state a refund the order's text does not show. This is for a paid order, one whose Cancel line shows a penalty.`;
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
  return `To pay without the link: only if you have a tool that can request a Stripe shared payment token from the user's Link wallet (US and Canadian Link accounts), and the order's text has a "Pay without the link" line. Otherwise give the payment link, and never ask the user to create, type or paste a token. Before you ${c.pay}, show the user the order's total and currency (with any coupon and points, and what each took off), each item (for a hotel: hotel, room, dates, and each room's party and guest names), the contact (name, email, phone), any special requests and every term (meals, cancellation, fees payable at the property), then end your reply by asking them to confirm, and wait for a clear yes. Then request the token for this order from the user's Link wallet with the business_profile and the usage limits on that line (max_amount in cents, currency, expires_at), and ${c.payWith}. A payment by token with ${c.paid} is charged in USD: a card in another currency may add a foreign transaction fee. Pay one way only: either give the payment link or ${c.pay}. Once ${c.paid} succeeds, the payment link stops working; a failed payment leaves it open.`;
}

/** `payNextStep` over MCP. */
export const PAY_NEXT_STEP = payNextStep("mcp");

/** The tools whose answers show hotels. */
export type HotelTool = "search_hotels" | "get_hotel" | "get_hotel_offers";

/**
 * How to present the hotels an answer of `tool` shows. It is the last
 * paragraph of its MCP result: a rule next to the data is followed far more
 * reliably than one in the server instructions. It says only what that answer
 * needs, and `renderToolResult` adds it; nothing else does. With `onCard`,
 * only what holds however a hotel is shown: the layout is the card's.
 * `priced`: whether a search shows any price.
 * With `severalDates`, `get_hotel_offers` compares more than one date. No
 * card shows those: the layout is said with `onCard` too.
 */
export function presentationHint(
  tool: HotelTool,
  { onCard = false, priced = true, severalDates = false }: { onCard?: boolean; priced?: boolean; severalDates?: boolean } = {},
): string {
  const words =
    'A hotel\'s name is in double quotes, as the hotel\'s own text, written as a JSON string (inside it, \\" is a "): give it to the user without the quotes, exactly as written inside them. Never invent photos, ratings, reviews, prices, terms or coordinates.';
  const layout = {
    search_hotels:
      "show the hotels as cards if your interface can draw them, else as a short list: photo, name, stars, region and price, only as Fortrip's tools returned them in this conversation.",
    get_hotel:
      "show the hotel as a card if your interface can draw one, with only what Fortrip's tools returned in this conversation, and a map only from the coordinates above.",
    get_hotel_offers: severalDates
      ? "compare the dates in words or a small table first: what each hotel costs on each, which is the cheapest and which has no room. Say where the terms or the number of nights behind two prices differ. Give a date that couldn't be fetched as unknown, not as full."
      : "show the offers as cards if your interface can draw them, else as a short list, with only what Fortrip's tools returned in this conversation and every term that changes the choice (meals and who they cover, cancellation, fees payable at the property, confirmation), an unknown one as unknown.",
  }[tool];
  const price = tool === "search_hotels" && priced && `Call each "estimate from" price an estimate, for a room or for beds as its line says. Only get_hotel_offers says which hotels have a room and what it costs, for up to ${LIMITS.offersStays} stays in one call, hotels times dates: some will be full, so price more than you mean to show.`;
  // A search near a point shows that point's coordinates.
  const choices =
    tool === "search_hotels" &&
    "This answer has no coordinates of the hotels, so draw no map from it. Offer what you need to ask anyway (dates, which locality) as options to pick.";
  const terms =
    tool === "get_hotel_offers" &&
    "No room can be held for later: it is the user's once it is ordered and paid for, and an order not paid for lapses within hours. Someone who wants time to decide can pay for one with free cancellation and still cancel it. Say a deadline with its hour and time zone: the day alone reads as all of that day.";
  return (onCard && !severalDates ? [price, terms, words] : [`Presentation: ${layout}`, price, terms, choices, words]).filter(Boolean).join(" ");
}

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

/** Where `create_order`'s offers come from besides hotels: left out while
 *  eSIMs are not sold. */
const ESIM_SOURCE = " or search_esims";

/** The tools as written here: each one's hints, without the title that
 *  `TOOLS` repeats in its annotations. */
type WrittenSpec = Omit<ToolSpec, "annotations"> & { annotations: Omit<ToolSpec["annotations"], "title"> };

const SPECS: readonly WrittenSpec[] = [
  {
    name: "search_hotels",
    title: "Search hotels",
    description:
      "Use this when the user wants hotels in a place they name, or a hotel by its name or brand. destination is the place the user asked for, never a location they did not give.",
    annotations: READ,
    input: searchHotelsInput,
    output: searchResult,
  },
  {
    name: "get_hotel",
    title: "Hotel details",
    description:
      'Use this when the user asks about one hotel itself, booked or not. It returns its names, address, phone, coordinates, time zone, check-in and check-out times, full description, every policy and the amenities, and its room types with include: "roomTypes". No prices: get_hotel_offers has those.',
    annotations: READ,
    input: getHotelInput,
    output: hotel,
  },
  {
    name: "get_hotel_offers",
    title: "Live offers",
    description: `Use this when the user wants what a stay really costs or whether it can be booked, at hotels already found, and before create_order. It returns live, bookable offers for up to ${LIMITS.offersStays} stays: hotels times dates. When the user is choosing between dates, send them all in one call. Each offer has its room type, the meals included, the total, fees payable at the property, the cancellation terms, the confirmation mode, and an offerId for create_order. Up to limitPerHotel offers per hotel, picked to span price, free cancellation, breakfast and rooms, listed cheapest first for each date.`,
    annotations: READ,
    input: hotelOffersInput,
    output: hotelOffersResult,
  },
  {
    name: "search_esims",
    title: "Search eSIMs",
    description:
      `Use this when the user wants mobile data for a trip abroad, or more data or days on an eSIM they have (addTo). It returns eSIM offers that cover every country given, or that add to that eSIM, each with an offerId for create_order. A phone that takes eSIMs shows an EID on dialling *#06#. ${CHINA_IPHONES}`,
    annotations: READ,
    input: searchEsimsInput,
    output: esimSearchResult,
  },
  {
    name: "manage_esim",
    title: "Manage eSIM",
    description:
      "Use this when the user wants to stop the data of an eSIM that is on a phone, such as a lost one, or to start it again. If the user is online through that eSIM, a pause takes them offline. A pause can be undone, but the eSIM's days keep running. It returns the eSIM's order.",
    // A pause cuts off a phone that may be in use: the client confirms the
    // call, as it does an order's. The same call again changes nothing.
    annotations: {
      readOnlyHint: false,
      idempotentHint: true,
      openWorldHint: true,
      destructiveHint: true,
    },
    input: manageEsimInput,
    output: order,
  },
  {
    name: "request_price_match",
    title: "Request price match",
    description:
      "Use this when the user says they saw this stay cheaper on another site. It answers at once: with a priceMatchId and a progress link to show the user while Fortrip checks that site, or declined with the reason when no check starts. The same call again answers the same price match while its check runs or its result stands; a new link or an unfinished check starts a new one.",
    // A write that destroys nothing: it starts a check and answers a price match,
    // and orders, pays for and cancels nothing. Not idempotent: the same
    // call answers the same price match while its check runs, while its coupon
    // is valid, and after a decline that judged the site. After any
    // other decline (a check that ended unfinished, a code in the account
    // taking off as much, a limit, price match not available) the same call
    // can start another check, which counts against the account's checks.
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
      "Use this when the user asks how a price-match check is going, or once the wait a check stated has passed. It returns the status: checking (with the latest step and when to look again), matched, partial or declined.",
    annotations: READ_OWN,
    input: getPriceMatchInput,
    output: priceMatch,
  },
  {
    name: "watch_price",
    title: "Watch a price",
    description:
      "Use this when the user wants to be told if the price of a room they have seen drops, or asks to book one Fortrip emailed them about. offerId, from get_hotel_offers, starts a watch: Fortrip looks at the price once a day and emails the user once, when it is clearly lower on terms no worse. A newer offerId of the same room and stay updates the price and terms it compares with. stop ends a watch. With neither, lists the watches and the recent drops, each drop with the call for its live offers.",
    // Destructive: a newer offer takes the place of the price and terms the
    // watch compared with, and a watch stopped can't be resumed. OpenAI's
    // review holds a tool back that overwrites or cancels in any of its modes
    // and doesn't say so. The same call again changes nothing.
    annotations: {
      readOnlyHint: false,
      idempotentHint: true,
      openWorldHint: false,
      destructiveHint: true,
    },
    input: watchPriceInput,
    output: priceWatches,
  },
  {
    name: "create_order",
    title: "Create order",
    description: `Create an unpaid order when the user asks to book offers from get_hotel_offers${ESIM_SOURCE}. Every offer goes in one call, each in its own item with its offerId, a hotel's with hotel.rooms, and contact; they make one order, paid once. The best coupon and the points in the user's account come off by themselves. The answer is the order, awaiting payment, with a payment link: a Fortrip page to pay on. Nothing is charged until the order is paid${PAID_WHERE}; anyone holding the link can pay. The call can take about two minutes. If it times out, repeat the same call: it returns the same order. An offer in the user's unpaid order, sent again, makes a new order that replaces that one; an offer in a paid order is not ordered again. To change a paid order, make a new one; cancel the old one once that is confirmed. For a cancellation cancel_order can't make, the user emails ${SUPPORT_EMAIL} with the order's reference.`,
    // Destructive: Claude's connector review asks `destructiveHint: true`
    // "for tools that modify or delete data", and a per-call confirmation
    // before an order is created is the behaviour wanted. Idempotent: the
    // same details answer the same order.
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
      "Use this when the user asks about one order of theirs: whether it is paid or confirmed, its terms, or what cancelling it would cost. It takes the order's id, an item's id or the reference. It returns the order: its status, the payment status and, while it awaits payment, its payment link; each item with its status and terms, whether it can be cancelled now, and for which penalty and refund; why a failed item booked nothing and what a cancellation kept; the hotel's confirmation number once there is one; and what happened to the order, dated: payments, confirmation, cancellation, refunds, a lower price found after booking, and notes from Fortrip's support.",
    annotations: READ_OWN,
    input: getOrderInput,
    output: order,
  },
  {
    name: "list_orders",
    title: "List orders",
    description:
      "Use this when the user asks what they have booked, or about an order whose orderId you do not have. It returns the user's orders, newest first, including those made on the Fortrip website, each with one line per item; get_order shows an order in full. Expired and closed orders older than 7 days are left out; get_order still returns them.",
    annotations: READ_OWN,
    input: listOrdersInput,
    output: orderList,
  },
  {
    name: "cancel_order",
    title: "Cancel order",
    description:
      "Use this when the user asks to cancel an order or some of its items, or says they no longer want one that is not paid yet. Send the orderId, expectedStatus and maximumPenalty from the Cancel line the user approved, and items to cancel only some. Keep those values on a retry. A paid item is cancelled under its terms: it becomes cancelling, then cancelled with the refund on its way (if charged), or confirmed again if the supplier refuses. The same call again answers the order as it is.",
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
      'Pay a USD order without its payment link, with a Stripe shared payment token: for an agent that can request one from the user\'s Link wallet (US and Canadian accounts), and for an order whose text has a "Pay without the link" line. Any other order is paid by its link. It takes the orderId, the token as sharedPaymentToken and the order\'s total; a token pays one order. It answers once the suppliers have answered, usually with the order confirmed, otherwise confirming, or failed if refused, its payment released: tell the user the status it answers. The call can take about two minutes. If it times out, read the order first. Retry once with the same token only if still awaiting payment with no payment in progress. Never send a new token or a link while the outcome is unknown.',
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
    name: "manage_account",
    title: "Coupons, points and notes",
    description:
      "Use this when the user tells you what matters to them, what they decided or how a stay was and you look nothing up (note), goes back to something you don't know of, asks about coupons, points or inviting a friend, or has a code to redeem. It answers with what all assistants they have connected (ChatGPT, Claude, Fortrip's own) did and understood so far, the coupons and points they can use now, and their invite link. redeem puts what a code gives in their account first. Only the user can delete what is kept there, at https://fortrip.ai/memory: when they want something forgotten, send them there.",
    // A write that destroys nothing: a code redeemed gives a coupon and takes
    // nothing, and a note is added to those before it. The same call again
    // changes nothing: the same note twice is shown once.
    annotations: {
      readOnlyHint: false,
      idempotentHint: true,
      openWorldHint: false,
      destructiveHint: false,
    },
    input: manageAccountInput,
    output: accountSummary,
  },
];

export const TOOLS: readonly ToolSpec[] = SPECS.map((spec) => ({
  ...spec,
  annotations: { title: spec.title, ...spec.annotations },
}));

/**
 * The tools a client is offered. Without `tokenPay`, for a host whose rules
 * leave payment to the payment link alone: `pay_order` is not listed, and
 * `create_order` does not name it. Without `esim`, for a host that sells no
 * eSIMs: `search_esims` and `manage_esim` are not listed, and `create_order`
 * and its input name no eSIM.
 */
export function toolsFor(options: { tokenPay?: boolean; esim?: boolean } = {}): readonly ToolSpec[] {
  const tokenPay = options.tokenPay !== false;
  const esim = options.esim !== false;
  if (tokenPay && esim) return TOOLS;
  return TOOLS.filter(
    (tool) => (tokenPay || tool.name !== "pay_order") && (esim || (tool.name !== "search_esims" && tool.name !== "manage_esim")),
  ).map((tool) => {
    if (tool.name !== "create_order") return tool;
    let description = tool.description;
    if (!tokenPay) description = description.replace(PAID_WHERE, PAID_WHERE_WITHOUT_TOKEN);
    if (!esim) description = description.replace(ESIM_SOURCE, "");
    return esim ? { ...tool, description } : { ...tool, description, input: createOrderInputWithoutEsims };
  });
}
