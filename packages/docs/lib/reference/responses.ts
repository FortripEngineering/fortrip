import offerChanged from "./fixtures/error-offer-changed.json" with { type: "json" };
import authConfig from "./fixtures/auth-config.json" with { type: "json" };
import hotel from "./fixtures/get-hotel.json" with { type: "json" };
import accountRedeemed from "./fixtures/manage-account-redeemed.json" with { type: "json" };
import offers from "./fixtures/get-hotel-offers.json" with { type: "json" };
import me from "./fixtures/me.json" with { type: "json" };
import order from "./fixtures/order-awaiting-payment.json" with { type: "json" };
import cancelling from "./fixtures/order-cancelling.json" with { type: "json" };
import paidByToken from "./fixtures/order-paid-by-token.json" with { type: "json" };
import priceMatchChecking from "./fixtures/price-match-checking.json" with { type: "json" };
import priceMatchMatched from "./fixtures/price-match-matched.json" with { type: "json" };
import priceMatchNotLower from "./fixtures/price-match-declined-not-lower.json" with { type: "json" };
import priceMatchNotOffered from "./fixtures/price-match-declined-not-offered.json" with { type: "json" };
import priceMatchPartial from "./fixtures/price-match-partial.json" with { type: "json" };
import priceMatchUnreadable from "./fixtures/price-match-declined-unreadable.json" with { type: "json" };
import priceWatchStarted from "./fixtures/price-watch-started.json" with { type: "json" };
import esimPaused from "./fixtures/order-esim-paused.json" with { type: "json" };
import esimSearch from "./fixtures/esim-search.json" with { type: "json" };
import search from "./fixtures/search-hotels.json" with { type: "json" };

/*
 * Example answers: one per operation, the pay answer of its request, and
 * the errors the reference shows. They chain as the examples' requests do:
 * the search finds the hotel the offers are for, and the order is of the
 * first offer. `responses.test.ts` parses each with the contract's strict
 * output schema, so none can drift from it.
 */

/** The ids the examples' requests send and these answers carry. */
export const EXAMPLE_IDS = {
  hotelId: search.data[0]!.hotelId,
  offerId: offers.dates[0]!.hotels[0]!.offers[0]!.offerId,
  esimOfferId: esimSearch.offers[0]!.offerId,
  orderId: order.orderId,
  esimItemId: esimPaused.items[0]!.itemId,
  priceMatchId: priceMatchChecking.priceMatchId,
} as const;

/** The answer of each operation (by its OpenAPI id) to its example request. */
export const RESPONSES = {
  search_hotels: search,
  search_esims: esimSearch,
  manage_esim: esimPaused,
  get_hotel: hotel,
  get_hotel_offers: offers,
  request_price_match: priceMatchChecking,
  get_price_match: priceMatchMatched,
  watch_price: priceWatchStarted,
  create_order: order,
  get_order: order,
  list_orders: { data: [order], nextCursor: null },
  cancel_order: cancelling,
  pay_order: paidByToken,
  manage_account: accountRedeemed,
  me,
  auth_config: authConfig,
} as const;

export type OperationId = keyof typeof RESPONSES;

/** `pay_order`'s answer to each pay example: a token pays the order. */
export const PAY_RESPONSES = { "pay-token": paidByToken } as const;

/** `GET /v1/me` on a merchant account: active and suspended credit lines. */
export const MERCHANT_ME_RESPONSES = {
  active: {
    ...me,
    tier: "merchant",
    merchant: {
      status: "active",
      credit: {
        limit: { amount: "50000.00", currency: "USD" },
        used: { amount: "12345.60", currency: "USD" },
        available: { amount: "37654.40", currency: "USD" },
      },
    },
  },
  suspended: {
    ...me,
    tier: "merchant",
    merchant: {
      status: "suspended",
      credit: {
        limit: { amount: "50000.00", currency: "USD" },
        used: { amount: "50000.00", currency: "USD" },
        available: { amount: "0.00", currency: "USD" },
      },
    },
  },
} as const;

/** `GET /v1/me` by account tier: a standard account has `merchant: null`;
 *  a merchant account carries its credit line (`active` or `suspended`). */
export const ME_RESPONSES = {
  standard: me,
  "merchant-active": MERCHANT_ME_RESPONSES.active,
  "merchant-suspended": MERCHANT_ME_RESPONSES.suspended,
} as const;

/** A merchant order's events: made with the account's key, its total
 *  reserved on the credit line in the same call, then billed when the hotel
 *  confirms, and cancelled with its refund back on the line. */
const MERCHANT_CONFIRMED_AT = "2027-08-28T08:04:15Z";
const MERCHANT_CANCELLED_AT = "2027-09-01T03:16:02Z";
const merchantHotel = order.items[0]!;
const merchantTotal = merchantHotel.total;
const merchantOrder = { ...order, subtotal: merchantTotal, total: merchantTotal };
const blockedCancel = { blockedBy: "order_status", penalty: null, refund: null, returnsCoupon: null } as const;
const merchantReserved = [...order.history, { type: "payment_held", at: order.createdAt, amount: merchantTotal }];
const merchantConfirmed = [
  ...merchantReserved,
  { type: "confirmed", at: MERCHANT_CONFIRMED_AT, itemId: merchantHotel.itemId },
  { type: "paid", at: MERCHANT_CONFIRMED_AT, amount: merchantTotal },
];
const merchantFreeCancel = {
  blockedBy: null,
  penalty: { amount: "0.00", currency: "USD" },
  refund: merchantTotal,
  returnsCoupon: null,
} as const;
const merchantCancelling = [...merchantConfirmed, { type: "cancellation_requested", at: cancelling.updatedAt, by: "assistant", itemId: merchantHotel.itemId }];

/** Merchant order responses across the credit-line lifecycle: `billing` is
 *  always `"merchant"`, and `payment.url`, `expiresAt`, and `tokenRequest`
 *  are always `null`. */
export const MERCHANT_ORDER_RESPONSES = {
  confirming: {
    ...merchantOrder,
    status: "confirming",
    items: [{ ...merchantHotel, status: "confirming", cancel: blockedCancel }],
    billing: "merchant",
    payment: { status: "authorized", charged: null, url: null, expiresAt: null, tokenRequest: null },
    cancel: { blockedBy: "order_status", penalty: null, refund: null, returnsCoupon: null },
    history: merchantReserved,
  },
  confirmed: {
    ...cancelling,
    ...merchantOrder,
    status: "confirmed",
    items: [{ ...cancelling.items[0]!, status: "confirmed", cancel: merchantFreeCancel }],
    updatedAt: MERCHANT_CONFIRMED_AT,
    billing: "merchant",
    payment: { status: "paid", charged: merchantTotal, url: null, expiresAt: null, tokenRequest: null },
    cancel: merchantFreeCancel,
    history: merchantConfirmed,
  },
  failed: {
    ...merchantOrder,
    status: "failed",
    items: [{ ...merchantHotel, status: "failed", cancel: blockedCancel, failure: { reason: "offer_unavailable" } }],
    updatedAt: "2027-08-28T08:04:15Z",
    billing: "merchant",
    payment: { status: "released", charged: { ...merchantTotal, amount: "0.00" }, url: null, expiresAt: null, tokenRequest: null },
    cancel: { blockedBy: "order_status", penalty: null, refund: null, returnsCoupon: null },
    history: [
      ...merchantReserved,
      { type: "failed", at: "2027-08-28T08:04:14Z", reason: "offer_unavailable", itemId: merchantHotel.itemId },
      { type: "hold_released", at: "2027-08-28T08:04:15Z", amount: merchantTotal },
    ],
  },
  closed: {
    ...merchantOrder,
    status: "closed",
    items: [{ ...merchantHotel, status: "closed", cancel: blockedCancel }],
    billing: "merchant",
    payment: { status: "unpaid", charged: null, url: null, expiresAt: null, tokenRequest: null },
    cancel: { blockedBy: "order_status", penalty: null, refund: null, returnsCoupon: null },
    history: [...order.history, { type: "closed", at: order.createdAt }],
  },
  cancelling: {
    ...merchantOrder,
    updatedAt: cancelling.updatedAt,
    status: "cancelling",
    items: [{ ...cancelling.items[0]!, status: "cancelling", cancel: blockedCancel }],
    payment: cancelling.payment,
    cancel: blockedCancel,
    billing: "merchant",
    history: merchantCancelling,
  },
  cancelled: {
    ...merchantOrder,
    status: "cancelled",
    items: [{
      ...cancelling.items[0]!,
      status: "cancelled",
      cancel: blockedCancel,
      cancelled: { at: MERCHANT_CANCELLED_AT, penalty: merchantFreeCancel.penalty, refund: merchantTotal },
    }],
    updatedAt: MERCHANT_CANCELLED_AT,
    billing: "merchant",
    payment: { status: "refunded", charged: merchantTotal, url: null, expiresAt: null, tokenRequest: null },
    cancel: { blockedBy: "order_status", penalty: null, refund: null, returnsCoupon: null },
    history: [
      ...merchantCancelling,
      {
        type: "cancelled",
        itemId: merchantHotel.itemId,
        at: MERCHANT_CANCELLED_AT,
        penalty: { amount: "0.00", currency: "USD" },
        refund: { amount: "132.40", currency: "USD" },
      },
      { type: "refund", at: MERCHANT_CANCELLED_AT, amount: merchantTotal, status: "succeeded", succeededAt: MERCHANT_CANCELLED_AT, points: null },
    ],
  },
} as const;

/** `GET /v1/orders` for a merchant account. */
export const MERCHANT_LIST_ORDERS_RESPONSE = {
  data: [MERCHANT_ORDER_RESPONSES.confirmed],
  nextCursor: null,
} as const;

/** `create_order` by account tier: a standard order awaits guest payment;
 *  a merchant order bills the credit line and books in the same call. */
export const CREATE_ORDER_RESPONSES = {
  standard: order,
  "merchant-confirming": MERCHANT_ORDER_RESPONSES.confirming,
  "merchant-confirmed": MERCHANT_ORDER_RESPONSES.confirmed,
} as const;

/** `get_order` by account tier and merchant lifecycle state. */
export const GET_ORDER_RESPONSES = {
  standard: order,
  "merchant-confirming": MERCHANT_ORDER_RESPONSES.confirming,
  "merchant-confirmed": MERCHANT_ORDER_RESPONSES.confirmed,
  "merchant-failed": MERCHANT_ORDER_RESPONSES.failed,
  "merchant-closed": MERCHANT_ORDER_RESPONSES.closed,
} as const;

/** `list_orders` by account tier. */
export const LIST_ORDERS_RESPONSES = {
  standard: RESPONSES.list_orders,
  merchant: MERCHANT_LIST_ORDERS_RESPONSE,
} as const;

/** `cancel_order` by account tier: on a merchant order, a refund returns to
 *  the credit line (`payment.status: "refunded"`). */
export const CANCEL_ORDER_RESPONSES = {
  standard: cancelling,
  "merchant-cancelling": MERCHANT_ORDER_RESPONSES.cancelling,
  "merchant-cancelled": MERCHANT_ORDER_RESPONSES.cancelled,
} as const;

/** The price match answers by status, as both of its operations give them: the
 *  first is what a request answers, and each of the rest is a status a read
 *  answers once the check is over. */
export const PRICE_MATCH_RESPONSES = {
  checking: priceMatchChecking,
  matched: priceMatchMatched,
  partial: priceMatchPartial,
  "declined-not-lower": priceMatchNotLower,
  "declined-not-offered": priceMatchNotOffered,
  "declined-site-unreadable": priceMatchUnreadable,
} as const;

/** Error envelopes, with the HTTP status each is answered with. */
export const ERRORS = {
  /** The 409 `POST /v1/orders` answers when the price or terms changed. */
  offer_changed: { status: 409, envelope: offerChanged },
  unauthenticated: {
    status: 401,
    envelope: {
      error: {
        code: "unauthenticated",
        message: "Send a valid OAuth access token as `Authorization: Bearer <token>`.",
        retryable: false,
        requestId: "req_Jd2wF8kQ5nX1vT7mR4pB",
      },
    },
  },
  service_unavailable: {
    status: 503,
    envelope: {
      error: {
        code: "service_unavailable",
        message: "A service this request needs is unavailable right now; try again shortly.",
        retryable: true,
        retryAfterSeconds: 5,
        requestId: "req_Bq6tY3cL0wZ9hN5sK8xD",
      },
    },
  },
} as const;

/** Error envelopes specific to merchant accounts, with their status code. */
export const MERCHANT_ERRORS = {
  credit_unavailable_limit: {
    status: 402,
    envelope: {
      error: {
        code: "credit_unavailable",
        message: "The order's total is more than the credit available; nothing was booked or billed.",
        retryable: false,
        details: {
          orderId: null,
          reason: "limit_reached",
          available: { amount: "120.00", currency: "USD" },
        },
        requestId: "req_Mk4pR9tW2xL7nV5cH8qJ",
      },
    },
  },
  credit_unavailable_closed: {
    status: 402,
    envelope: {
      error: {
        code: "credit_unavailable",
        message: "The order's total is more than the credit available; nothing was booked or billed.",
        retryable: false,
        details: {
          orderId: EXAMPLE_IDS.orderId,
          reason: "limit_reached",
          available: { amount: "80.00", currency: "USD" },
        },
        requestId: "req_Np7wS2vK4yM9bT6fG1rC",
      },
    },
  },
  credit_unavailable_suspended: {
    status: 402,
    envelope: {
      error: {
        code: "credit_unavailable",
        message: "This account's credit line is suspended; nothing was booked or billed.",
        retryable: false,
        details: {
          orderId: null,
          reason: "account_suspended",
          available: { amount: "0.00", currency: "USD" },
        },
        requestId: "req_Qr8xT3cN6zP1dV9hJ4mW",
      },
    },
  },
  currency_unavailable: {
    status: 422,
    envelope: {
      error: {
        code: "currency_unavailable",
        message: "Merchant accounts use USD only.",
        retryable: false,
        pointer: "/currency",
        details: { currency: "CNY" },
        requestId: "req_Tv5yW8dR2bK6nL3pX9sF",
      },
    },
  },
  order_not_payable: {
    status: 409,
    envelope: {
      error: {
        code: "order_not_payable",
        message: "This order is billed to the account's credit line and takes no payment; read it for its status. This call charged nothing.",
        retryable: false,
        details: { orderId: EXAMPLE_IDS.orderId, status: "confirming" },
        requestId: "req_Vw3zX7fS9cM4pN1qY6tH",
      },
    },
  },
} as const;

/** The error an operation's reference page shows: the one its callers meet
 *  first that the endpoint answers. */
export function errorExampleFor(id: OperationId): keyof typeof ERRORS {
  if (id === "create_order") return "offer_changed";
  return id === "auth_config" ? "service_unavailable" : "unauthenticated";
}

/** Named error examples an operation's reference page shows under `default`,
 *  including merchant-specific errors (`402 credit_unavailable`,
 *  `409 order_not_payable`, `422 currency_unavailable`). */
export function errorExamplesFor(
  id: OperationId,
): Record<string, { summary: string; value: unknown }> {
  const first = ERRORS[errorExampleFor(id)];
  const base: Record<string, { summary: string; value: unknown }> = {
    [first.envelope.error.code]: {
      summary: `${first.status} ${first.envelope.error.code}`,
      value: first.envelope,
    },
  };
  if (id === "create_order") {
    return {
      ...base,
      credit_unavailable_limit: {
        summary: "402 credit_unavailable (merchant: limit_reached)",
        value: MERCHANT_ERRORS.credit_unavailable_limit.envelope,
      },
      credit_unavailable_closed: {
        summary: "402 credit_unavailable (merchant: order closed)",
        value: MERCHANT_ERRORS.credit_unavailable_closed.envelope,
      },
      credit_unavailable_suspended: {
        summary: "402 credit_unavailable (merchant: account_suspended)",
        value: MERCHANT_ERRORS.credit_unavailable_suspended.envelope,
      },
    };
  }
  if (id === "pay_order") {
    return {
      ...base,
      order_not_payable: {
        summary: "409 order_not_payable (merchant order)",
        value: MERCHANT_ERRORS.order_not_payable.envelope,
      },
    };
  }
  if (id === "search_hotels" || id === "get_hotel_offers") {
    return {
      ...base,
      currency_unavailable: {
        summary: "422 currency_unavailable (merchant: non-USD)",
        value: MERCHANT_ERRORS.currency_unavailable.envelope,
      },
    };
  }
  return base;
}

/** A path's steps: `data[0].name` is `data`, `[0]`, `name`; `[]` is every item. */
const steps = (path: string): string[] =>
  path.split(".").flatMap((part) => part.match(/[^[\]]+|\[\d*\]/g) ?? []);

/** Whether `steps` lead to a value in `node` (through every item, for `[]`). */
function resolves(node: unknown, [step, ...rest]: string[]): boolean {
  if (step === undefined) return true;
  if (step.startsWith("[")) {
    if (!Array.isArray(node)) return false;
    const items = step === "[]" ? node : [node[Number(step.slice(1, -1))]];
    return items.length > 0 && items.every((item) => item !== undefined && resolves(item, rest));
  }
  return typeof node === "object" && node !== null && Object.hasOwn(node, step) && resolves((node as Record<string, unknown>)[step], rest);
}

/** `value` with only the listed paths kept (`data[0].hotelId`,
 *  `dates[0].hotels[].name`), in its own key order: an abridged answer that
 *  is still the real one. A path that leads nowhere throws. */
export function abridge(value: unknown, paths: readonly string[]): unknown {
  for (const path of paths) if (!resolves(value, steps(path))) throw new Error(`abridge: no ${path}`);
  const pick = (node: unknown, rest: string[][]): unknown => {
    if (rest.some((p) => p.length === 0)) return node;
    if (Array.isArray(node)) {
      return node.flatMap((item, i) => {
        const next = rest.filter(([s]) => s === "[]" || s === `[${i}]`).map((p) => p.slice(1));
        return next.length > 0 ? [pick(item, next)] : [];
      });
    }
    return Object.fromEntries(
      Object.entries(node as Record<string, unknown>).flatMap(([key, child]) => {
        const next = rest.filter(([s]) => s === key).map((p) => p.slice(1));
        return next.length > 0 ? [[key, pick(child, next)]] : [];
      }),
    );
  };
  return pick(value, paths.map(steps));
}

/** Each example's answer, by the example's name under `examples/`, abridged
 *  to the fields the next step reads: the real answer, cut down. */
export const ABRIDGED: Record<string, { answer: unknown; paths: readonly string[] }> = {
  "device-login": { answer: authConfig, paths: ["clientId", "scopes", "deviceAuthorizationEndpoint", "tokenEndpoint"] },
  search: {
    answer: search,
    paths: ["destination.place.placeId", "destination.place.name", "data[0].hotelId", "data[0].name", "data[0].indicativePrice.fromPerRoomStay", "nextCursor"],
  },
  offers: {
    answer: offers,
    paths: [
      "dates[0].hotels[0].hotelId",
      "dates[0].hotels[0].offers[0].offerId",
      "dates[0].hotels[0].offers[0].total",
      "dates[0].hotels[0].offers[0].cancellation.status",
      "dates[0].hotels[0].offers[0].cancellation.freeCancellationEndsAt",
      "dates[0].hotels[0].offers[0].confirmation.mode",
    ],
  },
  order: { answer: order, paths: ["orderId", "reference", "status", "total", "payment.url", "payment.expiresAt"] },
  "get-order": { answer: order, paths: ["orderId", "status", "payment.status", "payment.url"] },
  "price-match": { answer: priceMatchChecking, paths: ["status", "priceMatchId", "progressUrl", "checkAgainAfterSeconds", "emailTo", "listed"] },
  "get-price-match": {
    answer: priceMatchMatched,
    paths: ["status", "offerId", "priceMatchId", "site", "compared", "given", "seen[].price", "seen[].taxes", "seen[].total", "coupon", "points"],
  },
  "watch-price": { answer: priceWatchStarted, paths: ["outcome", "watch.watchId", "watch.status", "watch.seenTotal", "watch.dropPercent", "limit", "emailTo"] },
  "pay-token": { answer: paidByToken, paths: ["orderId", "status", "payment.status", "payment.url"] },
  "list-orders": { answer: RESPONSES.list_orders, paths: ["data[].orderId", "data[].reference", "data[].status", "nextCursor"] },
  "manage-account": { answer: accountRedeemed, paths: ["redeemed.code", "redeemed.outcome", "redeemed.reason", "coupons[].name", "coupons[].off", "coupons[].onlyFor", "points.balance", "invite.link"] },
  cancel: { answer: cancelling, paths: ["orderId", "status", "cancel"] },
};

/** An example's answer, abridged (`ABRIDGED`). */
export function abridgedAnswer(name: string): unknown {
  const entry = ABRIDGED[name];
  if (!entry) throw new Error(`no answer for the example ${name}`);
  return abridge(entry.answer, entry.paths);
}
