import { z } from "zod";

import { hotelId, itemId, offerId, orderId, orderReference, priceMatchId } from "../conventions/ids.ts";
import { money } from "../conventions/money.ts";
import { openEnum, openObject, openUnion, protocolObject } from "../conventions/open.ts";
import { instant, localDate, localDateOrDateTime } from "../conventions/time.ts";
import { LIMITS } from "../limits.ts";
import { displayName, localName, stayEcho } from "./common.ts";
import { esimFields } from "./esim.ts";
import { heldByOrder, heldField } from "./held.ts";
import { roomType } from "./hotel.ts";
import { cancellation, confirmation, meals, offerCoupon, payAtProperty } from "./offer.ts";
import { itemEarns, offerPoints, orderPoints, pointCount, pointsAndComing } from "./points.ts";

/* Orders (spec §10.2, §10.3). */

/** An item's status. `expired`: unpaid, the time to pay ran out. `closed`:
 *  unpaid, closed before that, at the caller's request or by Fortrip.
 *  Neither was charged, and neither can be paid. While the order is not
 *  paid, every item reads the order's status. */
export const ITEM_STATUSES = [
  "awaiting_payment",
  "expired",
  "closed",
  "confirming",
  "confirmed",
  "failed",
  "cancelling",
  "cancelled",
  "needs_attention",
] as const;

export type ItemStatus = (typeof ITEM_STATUSES)[number];

/** An order's status: its items' shared status, or `partial` when its items
 *  ended differently. */
export const ORDER_STATUSES = [...ITEM_STATUSES, "partial"] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  "unpaid",
  "authorized",
  "paid",
  "released",
  "refund_pending",
  "refunded",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Who pays an order. `guest`: the payment is the guest's, by its link or a
 *  token. `merchant`: the order is billed to the merchant account's credit
 *  line, and the merchant collects from its guest. */
export const ORDER_BILLINGS = ["guest", "merchant"] as const;

export type OrderBilling = (typeof ORDER_BILLINGS)[number];

/** Why an order can't be billed to a merchant account's credit line.
 *  `limit_reached`: the credit available is less than the total.
 *  `account_suspended`: the credit line takes no new order. */
export const CREDIT_UNAVAILABLE_REASONS = ["limit_reached", "account_suspended"] as const;

export type CreditUnavailableReason = (typeof CREDIT_UNAVAILABLE_REASONS)[number];

/** Why the couponCode create_order was sent wasn't applied. */
export const COUPON_REFUSALS = [
  "not_found",
  "expired",
  "inactive",
  "used_up",
  "already_used",
  "held",
  "below_min_spend",
  "category_unsupported",
  "not_first_order",
  "price_matched",
  "merchant_order",
  "unavailable",
] as const;

export type CouponRefusal = (typeof COUPON_REFUSALS)[number];

/** Where a coupon is that an order gives back. */
export const COUPON_RETURNS = ["coming", "back"] as const;

export type CouponReturned = (typeof COUPON_RETURNS)[number];

/** The coupon on an order, what it took off the total, and whether the order
 *  gave it back. */
export const orderCoupon = openObject({
  name: z.string().describe("What the coupon is called, in the language asked for."),
  discount: money.describe("What the coupon takes off subtotal."),
  returned: openEnum(COUPON_RETURNS)
    .nullable()
    .optional()
    .describe(
      "Whether a paid order gives its coupon back, once every item it was on failed or was cancelled free of charge. coming: it goes back to the user's account once what was paid or held has gone back. back: it is there. null says nothing about the coupon, not that it is lost: an item it was on still stands, is still being cancelled or reads needs_attention, a cancellation of one kept a penalty, the user could not use the coupon again (it has expired, say), or this couldn't be checked just now. On an order that was never paid (closed or expired): back when the user can use the coupon again, null when an order that replaced it has it, say. Absent from a server before 9.0.",
    ),
});

export type OrderCoupon = z.infer<typeof orderCoupon>;

/** The couponCode create_order was sent, when it wasn't applied. */
export const couponRefused = openObject({
  code: z.string().describe("The code as sent."),
  reason: openEnum(COUPON_REFUSALS).describe(
    "not_found: no code like this exists. expired: the code's last day to redeem has passed, or its coupon has expired. inactive: the code is no longer offered. used_up: the code has been redeemed as many times as it can be. already_used: the user redeemed this code before, and has used its coupon. held: another unpaid order of the user's holds its coupon; the user can remove it on that order's payment page. below_min_spend: no single item the coupon covers reaches its minimum spend; the coupon is in the user's account for a later order. category_unsupported: the coupon covers none of the order's items; it is in the user's account for a later order. not_first_order: the coupon is for a first order, and the user has paid for one. price_matched: an order at a matched price takes no coupon. merchant_order: a merchant account's order takes no coupon. unavailable: the coupon couldn't be applied now.",
  ),
});

export type CouponRefused = z.infer<typeof couponRefused>;

/** What keeps an order or an item from being cancelled now.
 *  `payment_in_progress`: a payment is under way, or a held payment is not
 *  charged yet. `order_status`: the status is why (`expired`, `closed`,
 *  `failed`, `confirming`, `cancelling`, `cancelled`, `needs_attention`, or
 *  `partial` with no item still standing; an unpaid order's items):
 *  the status is beside its `cancel`, and `order_not_cancellable` carries
 *  it. The others are of a sound booking. `service_started`: the service
 *  has begun and takes no cancellation from then on, as an eSIM that has
 *  been on a phone. `service_ended`: the service is over.
 *  `cancellation_not_allowed`: the supplier takes no cancellation at
 *  all, even one that keeps the whole total. A non-refundable rate may read
 *  this, or no blocker and the whole total as the penalty: `cancel` says
 *  which. `cancellation_refused`: the supplier refused a cancellation, the
 *  booking standing as it was. `terms_unknown`: the cancellation terms are
 *  not on record. `support_only`: `cancel_order` can't cancel it; Fortrip's
 *  support can. */
export const CANCEL_BLOCKERS = [
  "payment_in_progress",
  "order_status",
  "service_started",
  "service_ended",
  "cancellation_not_allowed",
  "cancellation_refused",
  "terms_unknown",
  "support_only",
] as const;

export type CancelBlocker = (typeof CANCEL_BLOCKERS)[number];

/** Why a failed item booked nothing. `offer_unavailable`: the offer could no
 *  longer be booked when the supplier was asked. `supplier_refused`: the
 *  supplier refused this order, as it would the same order again. */
export const FAILURE_REASONS = ["offer_unavailable", "supplier_refused", "unknown"] as const;

export type FailureReason = (typeof FAILURE_REASONS)[number];

/** Why a shared payment token can't pay an order. */
export const CREDENTIAL_INVALID_REASONS = [
  "not_found",
  "currency",
  "amount",
  "expired",
  "deactivated",
  "used",
  "other_seller",
] as const;

export type CredentialInvalidReason = (typeof CREDENTIAL_INVALID_REASONS)[number];

/** Why `pay_order` takes no token for an order, whatever the token.
 *  `token_not_offered`: the order's `payment.tokenRequest` is null, or its
 *  time to pay ends within `LIMITS.payCutoffMinutes`.
 *  `charge_refused`: the charge was refused for a reason a new token
 *  wouldn't fix. */
export const PAYMENT_METHOD_UNAVAILABLE_REASONS = [
  "token_not_offered",
  "charge_refused",
] as const;

export type PaymentMethodUnavailableReason = (typeof PAYMENT_METHOD_UNAVAILABLE_REASONS)[number];

/** The handler a shared payment token is requested for: one of the
 *  Universal Commerce Protocol's payment handlers, its fields named as UCP
 *  and Stripe name them (snake case). `type` names it
 *  (`com.stripe.payments`, which takes a Stripe shared payment token);
 *  `version`, `spec` and `schema` the handler specification it follows;
 *  `available_instruments` the instruments it takes; `config` its settings,
 *  whose `business_profile` is the seller's id the token is granted for
 *  (Stripe's business profile). */
export const paymentHandler = openObject({
  id: z.string(),
  type: z.string(),
  version: z.string(),
  spec: z.string(),
  schema: z.string(),
  available_instruments: z.array(
    openObject({ type: z.string(), config: protocolObject().optional() }),
  ),
  config: openObject({
    environment: openEnum(["livemode", "testmode"]),
    business_profile: z.string(),
  }),
});

export type PaymentHandler = z.infer<typeof paymentHandler>;

/** The Unix seconds an instant of ours can be: ten digits, 2001 to 2286. The
 *  same instant in milliseconds is past the range. */
const UNIX_SECONDS = { min: 1_000_000_000, max: 9_999_999_999 } as const;

/** What a shared payment token for an order must allow: Stripe's usage
 *  limits, named and valued as Stripe takes them (snake case), like
 *  `paymentHandler`. */
export const tokenUsageLimits = openObject({
  max_amount: z
    .number()
    .int()
    .describe(
      "The order's total in the currency's minor unit (cents for usd); a token that allows less can't pay.",
    ),
  currency: z.string().describe("The token's currency, lowercase as Stripe takes it: usd."),
  expires_at: z
    .number()
    .int()
    .min(UNIX_SECONDS.min)
    .max(UNIX_SECONDS.max)
    .describe("When the order's time to pay ends, in Unix seconds; the order can't be paid after it."),
});

export type TokenUsageLimits = z.infer<typeof tokenUsageLimits>;

/** `order.cancel`, and what `order_not_cancellable` carries: whether
 *  `cancel_order` can cancel the order now, and for what. It can exactly
 *  when `blockedBy` is null, and then `penalty` and `refund` are both set;
 *  with a blocker both are null, and `returnsCoupon` and `returnsPoints`
 *  too. An order not paid that can be cancelled
 *  reads 0 for both: nothing was paid, so nothing is kept or returned, and
 *  cancelling it closes it. */
export const orderCancel = openObject({
  blockedBy: openEnum(CANCEL_BLOCKERS)
    .nullable()
    .describe(
      "Why it can't be cancelled now; null when it can, and then penalty and refund are set. payment_in_progress: a payment is under way, or a held payment is not charged yet while an item waits for its supplier, which can take up to a day. order_status: the status is why. service_started: the service has begun and takes no cancellation from then on, as an eSIM that has been on a phone. service_ended: the service is over. cancellation_not_allowed: the supplier takes no cancellation at all, even one that keeps the whole total; a non-refundable rate may read this, or no blocker and the whole total as the penalty. cancellation_refused: the supplier refused a cancellation and the booking stands. terms_unknown: the cancellation terms are not on record. support_only: the booking stands and cancel_order can't cancel it; Fortrip's support can.",
    ),
  penalty: money
    .nullable()
    .describe(
      "What a cancellation now keeps, under the accepted terms, in the total's currency; past the free deadline it can be the whole total. cancel_order takes it as maximumPenalty.",
    ),
  refund: money
    .nullable()
    .describe(
      "What a cancellation now returns: what was paid less the penalty, in the total's currency; 0 when the penalty is the whole total. While the payment is only held (payment.status authorized), this amount is not charged, rather than returned.",
    ),
  returnsCoupon: z
    .boolean()
    .nullable()
    .describe(
      "Whether a cancellation now brings the order's coupon back to the user's account: it comes back once no item with a discount stands, each failed or cancelled free of charge. null says nothing about the coupon, not that it is lost: there is a blocker, nothing it cancels has a discount, another item with a discount reads needs_attention, the user could not use the coupon again (it has expired, say), or this couldn't be checked just now.",
    ),
  returnsPoints: pointCount
    .nullable()
    .optional()
    .describe(
      "How many points a cancellation now puts back in the user's account: all that were used when it is free, else the same part of them as refund is of what was paid, rounded down; 0 when none come back. null with a blocker, and when nothing it cancels used points. Absent when it isn't known: a person at Fortrip may have to settle it, or it couldn't be read. Then tell the user that how many come back isn't known now. Absent too from a server before 9.0.",
    ),
})
  .refine(
    (c) =>
      c.blockedBy === null
        ? c.penalty !== null && c.refund !== null
        : c.penalty === null && c.refund === null && c.returnsCoupon === null && c.returnsPoints == null,
    { error: "a null blockedBy comes with penalty and refund; a blocker comes with neither, nor with returnsCoupon or returnsPoints" },
  )
  .describe(
    "Whether cancel_order can cancel the order now, and for which penalty and refund; an order not paid is cancelled for nothing, which closes it.",
  );

export type OrderCancel = z.infer<typeof orderCancel>;

/** A room of the order: its party, the guests named for it, and the room
 *  type and meals booked for it. */
const orderRoom = stayEcho.shape.rooms.element.extend({
  guests: z
    .array(openObject({ firstName: z.string(), lastName: z.string() }))
    .nullable()
    .describe(
      "The guests the order names for this room, as given when ordering; null when none are on record.",
    ),
  roomType: roomType.describe(
    "The room type booked for this room, as its offer gave it; a fact not on record is null.",
  ),
  meals,
});

/** What a cancellation kept and returned. */
export const orderCancelled = openObject({
  at: instant,
  penalty: money.describe("What the cancellation kept, in the total's currency."),
  refund: money.describe(
    "What the cancellation returned; payment.status says whether it has been. When the item was cancelled while the payment was only held, this amount was never charged.",
  ),
  returnedPoints: pointCount
    .nullable()
    .optional()
    .describe("How many points the cancellation puts back in the user's account; null when the item used none. Absent when it isn't known: a person at Fortrip may have to settle it, or it couldn't be read. Absent too from a server before 9.0."),
});

/** An item's terms: its offer's, and what each penalty keeps of its points. */
const itemCancellation = cancellation.extend({
  penalties: z
    .array(
      cancellation.shape.penalties.element.extend({
        points: pointCount.nullable().optional().describe("How many of the points the item uses the cancellation keeps too; null when it uses none. Absent when they couldn't be read this time and from a server before 9.0."),
      }),
    )
    .describe(cancellation.shape.penalties.description!),
});

/** Why an order came to more than its offers let expect. */
export const moreThanOffered = openObject({
  by: money.describe("How much more."),
  offered: money.describe("What the order would have come to with the coupon and the points its offers counted: for one offer, that offer's total."),
  held: z.array(heldByOrder).nullable().describe("The orders that hold them now, and until when. What they hold doesn't come off this order by itself once it is free: the user adds it on its payment page. Empty when none does any more, null when that couldn't be read."),
});

/** Why a failed item booked nothing. */
export const orderFailure = openObject({
  reason: openEnum(FAILURE_REASONS).describe(
    "offer_unavailable: the offer could no longer be booked when the supplier was asked; search again. supplier_refused: the supplier refused this order; ordering the same again will be refused too. unknown: no more specific reason is available.",
  ),
});

/** What a hotel item was price-matched against, when it was. */
export const orderPriceMatch = openObject({
  priceMatchId: priceMatchId.describe("The price match the order was made from; get_price_match shows it."),
  site: z.string().describe("The name of the site the price was matched against."),
  saved: money.describe("How much less the order is than Fortrip's price before the match, in the total's currency."),
});

/** What an item is, for any type: a client that doesn't know the type still
 *  shows it from this. Times are local, in `timeZone`. */
export const orderItemDisplay = openObject({
  title: z.string().min(1),
  subtitle: z.string().nullable(),
  startsAt: localDateOrDateTime.nullable(),
  endsAt: localDateOrDateTime.nullable(),
  timeZone: z.string().nullable(),
  place: z.string().nullable(),
}).describe("What the item is, for any type: its title, and when known a subtitle, local start and end in timeZone (a date alone when the time is not on record), and place.");

export type OrderItemDisplay = z.infer<typeof orderItemDisplay>;

/** The fields every item has, whatever its type. */
const itemIdField = itemId.describe("This item's id; get_order takes it, and cancel_order lists it in items.");

const itemShape = {
  offerId: offerId
    .nullable()
    .describe("The offer this item was ordered from; null on an order made before offers had ids."),
  status: openEnum(ITEM_STATUSES).describe(
    "The item's own status. While the order is unpaid, every item reads the order's status. confirmed: its supplier confirmed; payment.status says whether the money was taken.",
  ),
  display: orderItemDisplay,
  total: money.describe("The item's share of the order's total, after its discount and its points."),
  discount: money
    .nullable()
    .describe(
      "What the order's coupon takes off this item; null for none. An amount comes off one item, a percentage off every item the coupon covers.",
    ),
  points: orderPoints.nullable().optional().describe("The item's share of the order's points; null for none, absent as the order's are."),
  earns: itemEarns
    .nullable()
    .optional()
    .describe("The points this item earns, less any lost to a refund; null when it earns none, as one that failed or was cancelled does. Cancelling loses those not given yet. Absent while the item is being cancelled or a person at Fortrip looks into it, since what it will earn isn't settled, and as points is."),
  cancel: orderCancel.describe(
    "Whether cancel_order can cancel this item alone now (listed in items), and for which penalty and refund. An unpaid order is closed whole: its items read order_status.",
  ),
  cancelled: orderCancelled
    .nullable()
    .describe("null unless status is cancelled, and on a cancelled item whose figures are not on record."),
  failure: orderFailure
    .nullable()
    .describe("Why nothing was booked: always set on a failed item. null unless status is failed."),
};

/** A failed item says why, and only a failed one: a status this build
 *  doesn't know may come with either. */
const failureFitsStatus = (i: { status: string; failure: unknown }) =>
  i.status === "failed"
    ? i.failure !== null
    : i.failure === null || !(ITEM_STATUSES as readonly string[]).includes(i.status);

const failedSaysWhy = {
  error: "a failed item says why, and only a failed one: failure is set exactly when status is failed, with the reason unknown when no more specific one is available",
};

/** Cancelling an item the coupon took nothing off leaves the coupon as it is. */
const couponFitsDiscount = (i: { discount: unknown; cancel?: { returnsCoupon?: unknown } }) =>
  i.discount !== null || i.cancel?.returnsCoupon == null;

const noDiscountNoCoupon = { error: "an item without a discount has a null cancel.returnsCoupon" };

const hotelItem = openObject({
  itemId: itemIdField,
  type: z.literal("hotel"),
  ...itemShape,
  hotel: openObject({
    hotelId: hotelId.nullable(),
    name: displayName,
    localName,
    checkIn: localDate,
    checkOut: localDate,
    timeZone: z.string().nullable(),
    rooms: z.array(orderRoom).min(1),
    specialRequests: z
      .string()
      .nullable()
      .describe("The requests for the hotel, as given when ordering; null when none were given. Not guaranteed."),
    cancellation: itemCancellation.describe(
      "The cancellation terms the item was ordered on, read at readAt; cancel says what can be done now.",
    ),
    confirmation: confirmation.describe(
      "How the hotel confirms the booking, as the offer gave it; its mode is unknown when that is not on record.",
    ),
    payAtProperty,
    confirmationNumber: z.string().nullable(),
    priceMatch: orderPriceMatch
      .nullable()
      .describe("The price match this hotel was ordered at; null when it was ordered at Fortrip's own price."),
  }),
})
  .refine(failureFitsStatus, failedSaysWhy)
  .refine(couponFitsDiscount, noDiscountNoCoupon);

const esimItem = openObject({
  itemId: itemIdField,
  type: z.literal("esim"),
  ...itemShape,
  esim: esimFields,
})
  .refine(failureFitsStatus, failedSaysWhy)
  .refine(couponFitsDiscount, noDiscountNoCoupon);

/** An item of a type this build knows. An item of another type is checked
 *  only for its `type`: its fields are a later version's. */
const isKnownItem = (i: { type: string }): i is z.infer<typeof hotelItem> | z.infer<typeof esimItem> =>
  i.type === "hotel" || i.type === "esim";

/** What a shared payment token is requested with, for `pay_order`: not a
 *  token itself. */
export const paymentTokenRequest = openObject({
  handler: paymentHandler.describe("The com.stripe.payments handler, which takes the token."),
  usageLimits: tokenUsageLimits.describe(
    "Stripe's usage limits for the token: copy these values as they are into the token request.",
  ),
});



/** Who acted. `user`: on the Fortrip website. `assistant`: through the API,
 *  the MCP server or the CLI, on the user's account. `fortrip`: Fortrip's
 *  support. */
export const HISTORY_ACTORS = ["user", "assistant", "fortrip"] as const;

export type HistoryActor = (typeof HISTORY_ACTORS)[number];

/** A refund's progress: `pending`, on its way; `succeeded`, returned. */
export const REFUND_STATUSES = ["pending", "succeeded"] as const;

/** An event of `type`, when it happened, the item it is about when it is
 *  about one, and the fields of its type. */
function event<T extends string, S extends z.ZodRawShape>(type: T, shape: S) {
  return openObject({
    type: z.literal(type),
    at: instant,
    itemId: itemId.optional().describe("The item the event is about; absent when it is about the order or its money."),
    ...shape,
  });
}

const actor = openEnum(HISTORY_ACTORS).describe(
  "Who acted. user: on the Fortrip website. assistant: through the API, the MCP server or the CLI, on the user's account. fortrip: Fortrip's support.",
);


/** Money on its way back, or returned. */
const moneyBack = {
  amount: money,
  status: openEnum(REFUND_STATUSES).describe("pending: on its way. succeeded: returned."),
  succeededAt: instant.nullable().describe("When it was returned; null while it is pending."),
};

/** How what a price drop saved comes back: a part in money and a part in
 *  points, as the order was paid. */
export const priceDropReturned = openObject({
  ...moneyBack,
  points: openObject({
    back: pointCount.describe("How many points: they are in the user's account already."),
    off: money.describe("What they had taken off. With amount, it adds up to saved."),
  })
    .nullable()
    .describe("The points that came back; null when the stay used none."),
});

/** What an item came to before a price drop. */
export const priceDropWas = openObject({
  total: money.describe("The item's total then, after its discount and its points, less any refund of it by then (an earlier price drop isn't one: the total has it already). With points.off, it is the price that saved came off."),
  points: orderPoints.nullable().describe("The points it used then; null for none."),
});

/** One thing that happened to an order. Money is in the total's currency. */
export const orderEvent = openUnion("type", [
  event("ordered", { by: actor }),
  event("payment_held", { amount: money.describe("What the payment holds, not charged yet.") }),
  event("awaiting_confirmation", {}),
  event("confirmed", {}),
  event("paid", { amount: money.describe("What was charged.") }),
  event("hold_released", { amount: money.describe("What the released hold held; it was never charged.") }),
  event("expired", {}),
  event("closed", {}),
  event("failed", { reason: orderFailure.shape.reason }),
  event("cancellation_requested", { by: actor }),
  event("cancellation_refused", {}),
  event("cancelled", {
    penalty: money.describe("What the cancellation's terms kept."),
    refund: money.describe("What the cancellation's terms return. Whether it went out is a refund event's to say, when there is one."),
  }),
  event("refund", {
    ...moneyBack,
    points: pointCount
      .nullable()
      .optional()
      .describe("How many points came back with it, beside the money: they are in the user's account already, whatever status says of the money. null when none are on record for it. Absent from a server before 9.0."),
  }),
  event("price_lowered", {
    saved: money.describe("How much less the same stay was rebooked for."),
    returned: priceDropReturned
      .nullable()
      .optional()
      .describe("How it comes back. No refund event repeats it. null or absent when that isn't said here: a refund event does, when there is one."),
    was: priceDropWas
      .nullable()
      .optional()
      .describe("What the item came to just before this drop, whatever has changed since. null when it isn't known, absent from an older server."),
  }),
  event("needs_attention", {}),
  event("note", { text: z.string().describe("A note to the user from Fortrip's support, as written.") }),
]);

export type OrderEvent = z.infer<typeof orderEvent>;

/** An order's events, oldest first: null or absent when they can't be read
 *  (a server before 8.1 sends none). */
export const orderHistory = z.array(orderEvent).nullable().optional();

export const order = openObject({
  orderId,
  reference: orderReference,
  status: openEnum(ORDER_STATUSES).describe(
    "awaiting_payment: not paid yet (a payment just made may still be settling); payable until payment.expiresAt. expired: not paid, and nothing charged; the time to pay ran out. closed: not paid, and nothing charged; closed before its time to pay ran out, at the caller's request or by Fortrip. confirming: paid or held, and an item is still with its supplier. cancelling: an item is being cancelled. confirmed, failed, cancelled: every item has that status; an item's failure says why and payment.status what became of the money. needs_attention: a person at Fortrip has to resolve it. partial: the items ended differently; read each item's status.",
  ),
  createdAt: instant,
  updatedAt: instant,
  contact: openObject({
    name: z.string().describe("The contact's full name, as given when ordering."),
    email: z
      .string()
      .nullable()
      .describe(
        "Where the confirmation is sent, except on a merchant order (billing merchant), whose emails go to the account; null when none is on record.",
      ),
    phone: z.string().nullable().describe("null when none is on record."),
  }).describe("Who the suppliers reach, and on a guest order the confirmation too, as given when ordering."),
  items: z
    .array(openUnion("type", [hotelItem, esimItem]))
    .min(1)
    .describe("What the order holds, each item with its own status, total and cancellation; paid once."),
  total: money.describe(
    "What paying charges for every item, after the coupon and the points: the sum of the items' totals. In the currency of the offers the order was made from, or the one the user then picked on its payment page; an order made on the Fortrip website may be in a currency offers here are not priced in. Fees payable at the property are not in it.",
  ),
  subtotal: money
    .optional()
    .describe(
      "The total before a coupon and points: total plus coupon.discount and points.off, each when there is one. Absent from a server before 8.2.",
    ),
  coupon: orderCoupon
    .nullable()
    .optional()
    .describe(
      "The coupon the total is priced with, and what it takes off (each item's discount says from which): until the order is paid the one applied now, after it the one it was paid with. Ordering applies the best coupon in the user's account by itself, or the coupon that a couponCode sent with it gave; a merchant order (billing merchant) takes none. null when none is applied. Absent from a server before 8.2.",
    ),
  points: orderPoints
    .extend({
      returned: openEnum(COUPON_RETURNS)
        .nullable()
        .optional()
        .describe(
          "Only on an order that was never paid (closed or expired): back when the user can use as many points again. null says nothing of them, not that they are lost: an order that replaced it has them, say, or this couldn't be checked just now. Absent from a server before 9.0.",
        ),
    })
    .nullable()
    .optional()
    .describe(
      "The points the total is priced with, and what they take off, in the total's currency (each item's points say from which). Ordering uses the points in the user's account by itself, after the coupon, for at most half of what each item still costs; until the order is paid the user can turn them off on its payment page. An unpaid order holds them, and closing it puts them back at once. null when none are used. Absent when they couldn't be read this time, on a merchant order and from a server before 9.0.",
    ),
  couponRefused: couponRefused
    .optional()
    .describe(
      "Only in create_order's answer that made the order, when its couponCode wasn't applied: the code and why. The same request sent again answers without it. The order was made without that coupon, with the best coupon in the user's account when one applies (coupon). Tell the user.",
    ),
  moreThanOffered: moreThanOffered
    .optional()
    .describe(
      "Only in create_order's answer that made the order, when total is more than its offers said because another order took the coupon or points they counted. Tell the user.",
    ),
  billing: openEnum(ORDER_BILLINGS)
    .optional()
    .describe(
      "guest: the guest pays the order, by its payment link or a token. merchant: the order is billed to the merchant account's credit line, and the merchant collects from its guest; it never has a payment link. Absent from a server before 8.2.",
    ),
  payment: openObject({
    status: openEnum(PAYMENT_STATUSES).describe(
      "unpaid: nothing is held or charged. authorized: the payment is held, not charged yet. paid: charged. released: the payment was only held, and the hold was released. refund_pending: charged, and a refund is under way. refunded: charged, and refunded. On a merchant order (billing merchant) the same values are the credit line's: authorized, the total is reserved; paid, billed; released, the reservation was let go, never billed; refunded, a refund went back to the credit line.",
    ),
    charged: money
      .nullable()
      .describe(
        "What the user pays once every item has its outcome: the totals of the items that went through; less than total when an item failed, whose share was released or refunded, or was cancelled before the charge, and 0 when none went through. On a merchant order, what the credit line was billed. null until then. A later cancellation's refund doesn't change it.",
      ),
    url: z
      .string()
      .nullable()
      .describe(
        "The payment page, on fortrip.ai. Give it to this user only, exactly as returned. null while a payment is held (authorized) or when the order isn't awaiting payment, or, while it is and its payment is unpaid, while a payment is being processed: read the order again shortly, and don't give an earlier link.",
      ),
    expiresAt: instant
      .nullable()
      .describe(
        "When the time to pay ends: an order unpaid by then expires, with nothing charged. null unless status is awaiting_payment.",
      ),
    tokenRequest: paymentTokenRequest
      .nullable()
      .describe(
        `What to request a Stripe shared payment token with, for pay_order. null when no token can pay this order: an order not in USD, some orders started on the Fortrip website, a total over $${LIMITS.tokenPaymentMaxUsd}, an account that is new or had a card declined recently, or when none can be taken now (too little time left to pay, or the order's limit of tokens reached); then the user pays by url.`,
      ),
  }),
  cancel: orderCancel.describe(
    "Cancelling every item still standing: when each can be cancelled now, their penalties and refunds added up and whether the coupon comes back, otherwise the first blocker; an order not paid is cancelled for nothing, which closes it.",
  ),
  canAdd: z
    .array(openUnion("type", [openObject({ type: z.literal("esim"), countries: z.array(z.string()), days: z.number().int() })]))
    .optional()
    .describe(
      "Only on an unpaid order: what the user can still add before paying. Search for it, then call create_order with this order's offers and the new ones; the new order replaces this one.",
    ),
  replaces: openObject({ orderId, reference: orderReference })
    .optional()
    .describe(
      "Only in create_order's answer that replaced the user's unpaid order: that order. Its payment link no longer works.",
    ),
  manageUrl: z.string().nullable().describe("The order's page on fortrip.ai, for its signed-in owner; null when the account has no such page."),
  history: orderHistory.describe(
      "What happened to the order, oldest first: each event's type, when it happened and its amounts, and the notes Fortrip's support wrote to the user. Only what happened is listed: a refund that is not on its way is not. null or absent when it can't be read.",
    ),
})
  .refine(
    (o) => {
      // Refinements run on a malformed order too: nothing here is assumed.
      const ids = o.items.filter(isKnownItem).map((i) => (i as { itemId?: unknown }).itemId);
      return new Set(ids).size === ids.length;
    },
    { error: "each item has its own itemId" },
  )
  .refine((o) => o.status !== "partial" || o.items.length > 1, {
    error: "an order of one item never reads partial",
  })
  .refine(
    (o) =>
      o.status !== "awaiting_payment" ||
      // Any blocker: the enum is open, and figures null follow from it.
      o.items.filter(isKnownItem).every((i) => (i as { cancel?: { blockedBy?: unknown } }).cancel?.blockedBy != null),
    { error: "an unpaid order is closed whole: each item's cancel has a blocker (order_status)" },
  );

export type Order = z.infer<typeof order>;

/** A hotel item and an eSIM item of an order. The schemas stay inside the
 *  order's open union: alone, their `type` would be a closed literal. */
export type HotelItem = z.infer<typeof hotelItem>;
export type EsimItem = z.infer<typeof esimItem>;

/** `GET /v1/orders`: newest first. */
export const orderList = openObject({
  data: z.array(order),
  nextCursor: z
    .string()
    .nullable()
    .describe("Pass it back as cursor for the next page; null on the last page."),
  points: pointsAndComing
    .nullable()
    .optional()
    .describe(
      "On the first page: the points in the user's account and those to come. null when there are neither. Absent on a later page, when they couldn't be read this time, for a merchant account and from a server before 9.0.",
    ),
  held: heldField,
});

export type OrderList = z.infer<typeof orderList>;

function change<F extends string, V extends z.ZodType>(field: F, value: V) {
  return openObject({
    field: z.literal(field),
    previous: value,
    current: value,
    worse: z.boolean(),
  });
}

/** One difference between an offer and the supplier's verify (§10.3);
 *  `field` is the offer's key that changed. */
export const offerChange = openUnion("field", [
  change("total", money),
  change(
    "coupon",
    offerCoupon.nullable().describe("The coupon an order of that offer alone would take now; null when none applies."),
  ),
  change(
    "points",
    offerPoints.nullable().describe("The points an order of that offer alone would use now, and what is then charged; null when it would use none."),
  ),
  change("meals", meals),
  change("cancellation", cancellation),
  change("confirmation", confirmation),
  change("payAtProperty", payAtProperty),
]);

export type OfferChange = z.infer<typeof offerChange>;
