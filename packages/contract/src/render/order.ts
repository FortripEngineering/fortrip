import { instant } from "../conventions/time.ts";
import { SUPPORT_EMAIL } from "../limits.ts";
import {
  type Order,
  type OrderCancel,
  orderCancelled,
  orderFailure,
  orderHistory,
  paymentTokenRequest,
  tokenUsageLimits,
} from "../outputs/order.ts";
import type { RenderSurface } from "../tools.ts";
import { label, money, named, party, raw, stayLine, when } from "./format.ts";
import { cancellationText, confirmationText, feesText, mealsWithLabel, roomTypeText } from "./offers.ts";
import { code, joined, type Ours, ours, theirs, token } from "./third-party.ts";

/*
 * An order, as `create_order`, `get_order`, `list_orders`, `cancel_order`
 * and `pay_order` answer it. Every line begins with Fortrip's words. What
 * someone else wrote (the names of the hotel, the room and the guests, the
 * contact, special requests, the hotel's confirmation number) is in quotes;
 * what Fortrip generates (ids, links, amounts, dates) is bare. The labels
 * that begin its lines ("Total", "Payment link", "Pay without the link",
 * "Cancel") are what the rules after it, the tool descriptions and the
 * guide name.
 */

type Item = Order["items"][number];
type HotelItem = Extract<Item, { type: "hotel" }>;
type EsimItem = Extract<Item, { type: "esim" }>;
type KnownItem = HotelItem | EsimItem;
const isKnown = (i: Item): i is KnownItem => i.type === "hotel" || i.type === "esim";
type Room = HotelItem["hotel"]["rooms"][number];

/** What an unpaid order that is over says after its status: the same call
 *  answers this order again, so the way to the stay is a new offer. */
const UNPAYABLE = "it can't be paid any more: to book the stay, get offers again and order a new offer";

export const ORDER_STATUS_WORDS: Record<string, string> = {
  awaiting_payment: "awaiting payment",
  expired: `not paid: the time to pay ran out (${UNPAYABLE})`,
  closed: `closed unpaid (${UNPAYABLE})`,
  confirming: "confirming",
  confirmed: "confirmed",
  failed: "failed",
  cancelling: "cancelling",
  cancelled: "cancelled",
  needs_attention: "needs attention from Fortrip",
  partial: "the items ended differently",
};

const PAYMENT_WORDS: Record<string, string> = {
  unpaid: "unpaid",
  authorized: "authorized (held, not yet charged)",
  paid: "paid",
  released: "released (the hold was let go)",
  refund_pending: "refund pending",
  refunded: "refunded",
};

/** The same values on a merchant order (billing merchant): its credit line's. */
const CREDIT_WORDS: Record<string, string> = {
  unpaid: "unpaid (not billed to the credit line)",
  authorized: "authorized (reserved on the credit line, not billed yet)",
  paid: "paid (billed to the credit line)",
  released: "released (the reservation on the credit line was let go, nothing billed)",
  refund_pending: "refund pending (to the credit line)",
  refunded: "refunded (to the credit line)",
};

/** Why a couponCode sent to create_order wasn't applied. */
const REFUSED_COUPON_WORDS: Record<string, string> = {
  not_found: "no coupon has this code",
  expired: "the coupon has expired",
  inactive: "the coupon is paused or no longer offered",
  not_owner: "the coupon belongs to another account",
  used_up: "the coupon has been used as many times as it can be",
  already_used: "the user has used it before, and it is once per account",
  held: "another unpaid order of the user's holds it; the user can remove it on that order's payment page",
  below_min_spend: "the order's total is under the coupon's minimum spend",
  currency_unsupported: "the coupon can't be used in the order's currency",
  not_first_order: "the coupon is for a first order, and the user has paid for one",
  price_matched: "an order at a matched price takes no coupon",
  merchant_order: "a merchant account's order takes no coupon",
  unavailable: "the coupon couldn't be applied now",
};

const SUPPORT = `for help, the user emails ${SUPPORT_EMAIL} with the order's reference`;

/** What keeps an order from being cancelled now, in words;
 *  `blockerText` says it, for an order and for `order_not_cancellable`. The
 *  blocker `order_status` is worded from the order's status
 *  (`STATUS_BLOCKER_WORDS`). */
const CANCEL_BLOCKER_WORDS: Record<string, string> = {
  payment_in_progress: "a payment is under way; read the order again shortly",
  service_ended: `the service is over (for a hotel, from the day after check-out); ${SUPPORT}`,
  cancellation_not_allowed:
    "the hotel takes no cancellation for this order, even one that keeps the whole total; the booking stands",
  cancellation_refused: "the hotel refused the cancellation; the booking stands",
  terms_unknown: `its cancellation terms are not on record; ${SUPPORT}`,
  support_only: `the booking stands, and it can't be cancelled here; to cancel it, the user emails ${SUPPORT_EMAIL} with the order's reference`,
};

/** Why an order's status keeps it from being cancelled, by the
 *  status: what the blocker `order_status` says. */
const STATUS_BLOCKER_WORDS: Record<string, string> = {
  expired: "its time to pay ran out, so there is nothing to cancel",
  closed: "it was closed unpaid, so there is nothing to cancel",
  failed: "no stay was booked, so there is nothing to cancel",
  confirming:
    "the booking is still being confirmed with the hotel; read the order again when the user next asks, not in a loop",
  cancelling: "a cancellation is already under way; read the order again later",
  cancelled: "it is already cancelled",
  needs_attention: `Fortrip is looking into this order; ${SUPPORT}`,
};

/** Why a failed order booked nothing, and what to do next. */
const FAILURE_WORDS: Record<string, string> = {
  offer_unavailable:
    "the offer could no longer be booked when the supplier was asked; search again and let the user choose again",
  // A cause is offered, never asserted, and a real name is never to be
  // altered to get past the supplier's system: that is for support.
  supplier_refused: `the supplier refused this order, and would refuse the same order again. For a hotel, some guest names are not accepted, which may be the cause; if the names are as on the passport, don't change them. Give the user ${SUPPORT_EMAIL} and this order's reference now, before any new order: for help, the user emails that address with the reference`,
  unknown: `no more specific reason is available. No stay was booked, and the Money line says what became of the payment; to book the stay, get offers again and let the user choose again, or ${SUPPORT}`,
};

/** What became of a failed order's money, by its payment status. */
const FAILED_MONEY_WORDS: Record<string, string> = {
  unpaid: "nothing was paid",
  authorized: "the payment is held, not charged",
  paid: "the user was charged, and no refund is on record yet",
  released: "the payment was only held, never charged, and the hold was released",
  refund_pending: "the user was charged, and the refund is under way",
  refunded: "the user was charged, and the charge was refunded",
};

/** The same, on a merchant order (billing merchant): its credit line's. */
const FAILED_CREDIT_WORDS: Record<string, string> = {
  unpaid: "nothing was billed",
  authorized: "the total is reserved on the credit line, not billed",
  paid: "the total was billed to the credit line, and no refund to it is on record yet",
  released: "the reservation on the credit line was let go, and nothing was billed",
  refund_pending: "the total was billed to the credit line, and its refund is under way",
  refunded: "the total was billed to the credit line, and refunded to it",
};

/** Each guest's name in quotes ("Mary Smith", "Tom Smith"), or: none on record. */
function guestsText(room: Room): Ours {
  const names = (room.guests ?? []).map((g) => theirs(`${g.firstName} ${g.lastName}`));
  return names.length ? joined(names, ", ") : ours`none on record`;
}

/** The rooms' type, meals and guests. Rooms booked alike share one "Room"
 *  line, their guests on the next; rooms that differ get a line each. */
function roomLines(rooms: Room[]): Ours[] {
  const booked = rooms.map((r) => ours`${roomTypeText(r.roomType)} · ${mealsWithLabel(r.meals)}`);
  if (!booked.every((b) => b === booked[0])) {
    return rooms.map((r, i) => ours`Room ${i + 1}: ${booked[i]!} · guests: ${guestsText(r)}`);
  }
  const guests =
    rooms.length === 1 || rooms.every((r) => !r.guests?.length)
      ? guestsText(rooms[0]!)
      : joined(rooms.map((r, i) => ours`room ${i + 1} ${guestsText(r)}`), "; ");
  return [
    rooms.length === 1 ? ours`Room: ${booked[0]!}` : ours`Each room: ${booked[0]!}`,
    ours`Guests: ${guests}`,
  ];
}

function itemLines(item: Item): Ours[] {
  if (item.type !== "hotel") {
    return [ours`Item of type ${code(item.type, ours`not recognized`)}: not shown in this text. ${raw(item)}`];
  }
  const h = (item as HotelItem).hotel;
  return [
    joined(
      [
        ours`Hotel: ${named(h.name, h.localName)}`,
        h.hotelId === null ? ours`not in the hotel catalogue` : token("id", h.hotelId),
        stayLine(h.checkIn, h.checkOut),
        party(h.rooms),
        h.timeZone === null ? ours`time zone not listed` : ours`time zone ${token("timeZone", h.timeZone)}`,
      ],
      " · ",
    ),
    ...roomLines(h.rooms),
    h.specialRequests === null ? ours`Special requests: none` : ours`Special requests: ${theirs(h.specialRequests)}`,
    ours`Terms: ${cancellationText(h.cancellation)} · ${confirmationText(h.confirmation)} · ${feesText(h.payAtProperty)}`,
    h.confirmationNumber === null
      ? ours`Hotel confirmation number: none yet`
      : ours`Hotel confirmation number: ${theirs(h.confirmationNumber)}`,
  ];
}

function contactLine(c: Order["contact"]): Ours {
  return joined(
    [
      ours`Contact: ${theirs(c.name)}`,
      c.email === null ? ours`no email on record` : theirs(c.email),
      c.phone === null ? ours`no phone on record` : theirs(c.phone),
    ],
    " · ",
  );
}

/** What an order still with the hotel waits for and what to tell the user
 *  meanwhile, and what became of an order that is over: why a failed one
 *  booked nothing (a failed order always says), and what a cancelled one
 *  kept and returned. The last is a cancelled order's line alone: on an
 *  order of any other status, figures of a cancellation are not its outcome. */
function outcomeLines(o: Order): Ours[] {
  const lines: Ours[] = [];
  if (o.status === "confirming") {
    lines.push(
      o.billing === "merchant"
        ? ours`Next: expect the hotel's answer within the confirmation time on the Terms line, when it gives one. The total is reserved on the credit line and billed only once the hotel confirms, and Fortrip emails the account when the hotel confirms or can't. Tell the user this, and read the order again when they next ask, not in a loop.`
        : ours`Next: expect the hotel's answer within the confirmation time on the Terms line, when it gives one. A held payment is charged only once the hotel confirms, and Fortrip emails the contact when the hotel confirms or can't. Tell the user this, and read the order again when they next ask, not in a loop.`,
    );
  }
  const first = o.items.find(isKnown);
  if (first?.failure) {
    lines.push(ours`Why it failed: ${label(FAILURE_WORDS, first.failure.reason, ours`the reason is not recognized`)}`);
    // A status not recognized says nothing here: the Total line shows it.
    const words = o.billing === "merchant" ? FAILED_CREDIT_WORDS : FAILED_MONEY_WORDS;
    if (Object.hasOwn(words, o.payment.status)) {
      lines.push(ours`Money: ${label(words, o.payment.status)}`);
    }
  }
  if (o.status === "cancelled") {
    lines.push(
      first?.cancelled
        ? ours`Cancelled ${when(first.cancelled.at)}: penalty kept ${money(first.cancelled.penalty)}, refund ${money(first.cancelled.refund)}`
        : ours`Cancelled: the penalty kept and the refund are not on record`,
    );
  }
  return lines;
}

function paymentLines(o: Order, surface: RenderSurface): Ours[] {
  const p = o.payment;
  const lines = [
    joined(
      [
        ours`Total: ${money(o.total)}`,
        ours`payment ${label(o.billing === "merchant" ? CREDIT_WORDS : PAYMENT_WORDS, p.status, ours`status not recognized`)}`,
      ],
      " · ",
    ),
  ];
  if (o.coupon) {
    const { name } = o.coupon;
    lines.push(
      joined(
        [
          o.subtotal
            ? ours`Coupon: ${money(o.coupon.discount)} off ${money(o.subtotal)}, code ${theirs(o.coupon.code)}`
            : ours`Coupon: ${money(o.coupon.discount)} off, code ${theirs(o.coupon.code)}`,
          name && ours`named ${theirs(name)}`,
        ],
        ", ",
      ),
    );
  }
  if (o.couponRefused) {
    lines.push(
      ours`Coupon ${theirs(o.couponRefused.code)} not applied: ${label(REFUSED_COUPON_WORDS, o.couponRefused.reason, ours`the reason is not recognized`)}. Tell the user.`,
    );
  }
  if (p.url !== null) {
    lines.push(
      p.expiresAt !== null
        ? ours`Payment link (expires ${when(p.expiresAt)}): ${token("url", p.url)}`
        : ours`Payment link: ${token("url", p.url)}`,
    );
  } else if (o.status === "awaiting_payment" && p.status === "unpaid") {
    lines.push(
      o.billing === "merchant"
        ? ours`Billing to the credit line was cut short, and may still go through: creating the order again with the same details and the account's API key finishes it, and its answer says where the order stands. Until then, don't book the stay elsewhere.`
        : ours`Payment link: none while a payment is being processed; read this order again shortly.`,
    );
  }
  if (p.tokenRequest) lines.push(tokenLine(o, p.tokenRequest, surface));
  lines.push(cancelLine(o.cancel, o.orderId, surface, o.status));
  if (o.manageUrl !== null) lines.push(ours`Manage: ${token("url", o.manageUrl)}`);
  return lines;
}

/** "Pay without the link: …": the whole call that pays this order, with its
 *  id and its total in it and a placeholder for the token alone; the handler
 *  by type with the business profile the token is granted for; and Stripe's
 *  usage limits for the token under Stripe's own names, as they go into the
 *  token request.
 *  `max_amount` says its unit (cents, of usd), and `expires_at` is read as
 *  an instant only when it is the Unix seconds the schema takes: any other
 *  number is shown alone. */
function tokenLine(
  o: Order,
  request: NonNullable<Order["payment"]["tokenRequest"]>,
  surface: RenderSurface,
): Ours {
  const { handler: h, usageLimits: u } = request;
  const pay =
    surface === "cli"
      ? ours`\`fortrip orders pay ${token("id", o.orderId)} --token <spt_…> --total ${token("amount", o.total.amount)}\``
      : ours`call pay_order { orderId: ${theirs(o.orderId)}, sharedPaymentToken: "<spt_…>", total: { amount: ${theirs(o.total.amount)}, currency: ${theirs(o.total.currency)} } }`;
  const unit = u.currency === "usd" ? "cents" : "the currency's minor unit";
  const limits = ours`max_amount ${u.max_amount} (${unit}), currency ${token("currency", u.currency)}, expires_at ${u.expires_at}`;
  const until = tokenUsageLimits.shape.expires_at.safeParse(u.expires_at).success
    ? ours`${limits} (${when(new Date(u.expires_at * 1000).toISOString())})`
    : limits;
  return ours`Pay without the link: ${pay} with a shared payment token via ${token("handlerType", h.type)} (handler ${token("id", h.id)}, business_profile ${token("id", h.config.business_profile)}); usage limits for the token request: ${until}.`;
}

/** A cancel that nothing blocks: it has both figures (`orderCancel` refuses
 *  one without them, and only parsed orders are rendered). */
type OpenCancel = OrderCancel & {
  penalty: NonNullable<OrderCancel["penalty"]>;
  refund: NonNullable<OrderCancel["refund"]>;
};

/** "penalty USD 120.00, refund USD 246.00": what cancelling now keeps and
 *  returns. Figures are only ever the order's own. */
function cancelFigures(c: OpenCancel): Ours {
  return ours`penalty ${money(c.penalty)}, refund ${money(c.refund)}`;
}

/** The call that cancels an order for `penalty`, as `surface` makes it,
 *  whole: the order's own id and penalty are in it, so on a page of orders
 *  it can be made for no other. */
function cancelCall(orderId: string, status: "awaiting_payment" | "confirmed", penalty: NonNullable<OrderCancel["penalty"]>, surface: RenderSurface): Ours {
  return surface === "cli"
    ? ours`run \`fortrip orders cancel ${token("id", orderId)} --max-penalty ${token("amount", penalty.amount)} --expected-status ${token("id", status)}\``
    : ours`call cancel_order { orderId: ${theirs(orderId)}, expectedStatus: ${theirs(status)}, maximumPenalty: { amount: ${theirs(penalty.amount)}, currency: ${theirs(penalty.currency)} } }`;
}

/**
 * The "Cancel: …" line: whether `cancel_order` can cancel an order now.
 * When it can: the penalty, the refund and the call that passes that
 * penalty, or, of an order not paid (`status` is `awaiting_payment`), that
 * cancelling costs nothing and closes it, with the same call, its penalty 0.
 * Otherwise what blocks it. It is an order's line, and the line
 * `cancellation_changed` shows of the order it is about (`orderId`): the
 * cancel rule (`cancelNextStep`) points at it for the figure and the call.
 * `status` is the order's: it says whether the order is paid, and words the
 * blocker `order_status`.
 */
export function cancelLine(c: OrderCancel, orderId: string, surface: RenderSurface, status?: string): Ours {
  if (c.blockedBy !== null) return ours`Cancel: not available: ${blockerText(c, status)}`;
  if (status !== "awaiting_payment" && status !== "confirmed")
    return ours`Cancel: read the order again before cancelling; its status does not support this command.`;
  const open = c as OpenCancel;
  // An unpaid order's yes is the one its payment link waits for, so its
  // Cancel line asks for other words than a paid order's.
  return status === "awaiting_payment"
    ? ours`Cancel: can cancel now: nothing was paid, so cancelling costs nothing and closes the order (only after the user says they no longer want it: ${cancelCall(orderId, status, open.penalty, surface)})`
    : ours`Cancel: can cancel now: ${cancelFigures(open)} (only after the user's yes: ${cancelCall(orderId, status, open.penalty, surface)})`;
}

/** What blocks a cancellation, in words. `status` is the order's: the
 *  blocker `order_status` is worded from it, and a status with no sentence
 *  of its own says only that the status is why. */
export function blockerText(c: OrderCancel, status?: string): Ours {
  if (c.blockedBy === "order_status") {
    return status !== undefined && Object.hasOwn(STATUS_BLOCKER_WORDS, status)
      ? label(STATUS_BLOCKER_WORDS, status)
      : ours`the order's status does not allow it`;
  }
  return label(CANCEL_BLOCKER_WORDS, c.blockedBy ?? "", ours`reason not recognized`);
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * An order as it came, each optional part of it that does not parse read as
 * not there, so that one such part does not cost the order its text: what a
 * cancellation kept is then not on record, why the order failed is unknown
 * (a failed order always says), and the order takes no token, which leaves
 * the payment link, and what happened to the order is not shown. Each is
 * what the text says of the part when it is absent, and none is a fact about
 * the stay, the money or what can be done now: an order that does not parse
 * there is still shown as JSON.
 */
export function readableOrder(value: unknown): unknown {
  if (!isObject(value)) return value;
  const order = { ...value };
  if (Array.isArray(order.items)) {
    order.items = order.items.map((item) => {
      if (!isObject(item)) return item;
      const read = { ...item };
      if (!orderCancelled.nullable().safeParse(read.cancelled).success) read.cancelled = null;
      if (!orderFailure.nullable().safeParse(read.failure).success) {
        read.failure = read.status === "failed" ? { reason: "unknown" } : null;
      }
      return read;
    });
  }
  if (isObject(order.payment) && !paymentTokenRequest.nullable().safeParse(order.payment.tokenRequest).success) {
    order.payment = { ...order.payment, tokenRequest: null };
  }
  // Whole or not at all: a history short of one event could say a refund
  // or a payment that is on record is not.
  if (!orderHistory.safeParse(order.history).success) order.history = null;
  return order;
}

/** An order of a list that this build can't read: kept as it came, and
 *  shown as JSON on one line, so the orders around it still show in full. */
export class UnreadableOrder {
  constructor(readonly value: unknown) {}
}

type HistoryEvent = NonNullable<Order["history"]>[number];

/** Who acted, as an event says it. */
const ACTOR_WORDS: Record<string, string> = {
  user: "the user",
  assistant: "the assistant",
  fortrip: "Fortrip support",
};

/** Why an order failed, as its event says it. */
const FAILED_EVENT_WORDS: Record<string, string> = {
  offer_unavailable: "the offer could no longer be booked",
  supplier_refused: "the supplier refused it",
  unknown: "no more specific reason is available",
};

function actorText(by: unknown): Ours {
  return label(ACTOR_WORDS, typeof by === "string" ? by : "", ours`someone not recognized`);
}

/** What one event says, after its time. `o` is its order: the price match
 *  an order was made at is on its hotel item. */
function eventText(e: HistoryEvent, o: Order): Ours {
  switch (e.type) {
    case "ordered": {
      const ordered = ours`ordered by ${actorText(e.by)}`;
      const hotel = o.items.find((i): i is HotelItem => i.type === "hotel");
      const pm = hotel?.hotel.priceMatch;
      return pm
        ? ours`${ordered}, at a price matched against ${theirs(pm.site)}, ${money(pm.saved)} less (price match ${token("id", pm.priceMatchId)})`
        : ordered;
    }
    case "payment_held":
      return ours`payment of ${money((e as Extract<HistoryEvent, { type: "payment_held" }>).amount)} held, not charged yet`;
    case "awaiting_confirmation":
      return ours`the hotel took the booking; its confirmation was pending`;
    case "confirmed":
      return ours`confirmed by the hotel`;
    case "paid":
      return ours`paid ${money((e as Extract<HistoryEvent, { type: "paid" }>).amount)}`;
    case "hold_released":
      return ours`the hold of ${money((e as Extract<HistoryEvent, { type: "hold_released" }>).amount)} released, never charged`;
    case "expired":
      return ours`the time to pay ran out`;
    case "closed":
      return ours`closed unpaid`;
    case "failed":
      return ours`failed: ${label(FAILED_EVENT_WORDS, (e as Extract<HistoryEvent, { type: "failed" }>).reason, ours`the reason is not recognized`)}`;
    case "cancellation_requested":
      return ours`cancellation requested by ${actorText(e.by)}`;
    case "cancellation_refused":
      return ours`the hotel refused the cancellation; the booking stood`;
    case "cancelled": {
      const c = e as Extract<HistoryEvent, { type: "cancelled" }>;
      return ours`cancelled by the hotel: penalty kept ${money(c.penalty)}, refund ${money(c.refund)}`;
    }
    case "refund": {
      const r = e as Extract<HistoryEvent, { type: "refund" }>;
      if (r.status === "succeeded") {
        return r.succeededAt
          ? ours`refund of ${money(r.amount)}, returned ${when(r.succeededAt)}`
          : ours`refund of ${money(r.amount)}, returned`;
      }
      return r.status === "pending"
        ? ours`refund of ${money(r.amount)}, on its way`
        : ours`refund of ${money(r.amount)}, status ${code(r.status, ours`not recognized`)}`;
    }
    case "price_lowered":
      return ours`price lowered: the same stay rebooked for ${money((e as Extract<HistoryEvent, { type: "price_lowered" }>).saved)} less`;
    case "needs_attention":
      return ours`a person at Fortrip is looking into the order`;
    case "note":
      return ours`note from Fortrip support: ${theirs((e as Extract<HistoryEvent, { type: "note" }>).text)}`;
    default:
      return ours`event of type ${code(e.type, ours`not recognized`)}, not shown in this text`;
  }
}

/** "What happened, oldest first:" and a line per event; nothing when the
 *  order has no history. A known event's time is an instant; an event of a
 *  type not recognized may have any, and one that is not an instant is not
 *  shown. */
export function historyLines(o: Order): Ours[] {
  if (!o.history?.length) return [];
  return [
    ours`What happened, oldest first:`,
    ...o.history.map((e) => {
      const at = instant.safeParse(e.at).success ? when(e.at as string) : ours`time not readable`;
      return ours`- ${at}: ${eventText(e, o)}`;
    }),
  ];
}

export function orderLines(o: Order, surface: RenderSurface = "mcp"): Ours[] {
  return [
    ours`Order ${token("id", o.orderId)} · reference ${token("id", o.reference)} · ${label(ORDER_STATUS_WORDS, o.status, ours`status not recognized`)} · created ${when(o.createdAt)} · updated ${when(o.updatedAt)}`,
    ...outcomeLines(o),
    ...o.items.flatMap(itemLines),
    contactLine(o.contact),
    ...paymentLines(o, surface),
  ];
}

export function renderOrder(o: Order, surface: RenderSurface = "mcp"): string {
  return orderLines(o, surface).join("\n");
}

export function renderOrderList(
  list: { data: (Order | UnreadableOrder)[]; nextCursor: string | null },
  surface: RenderSurface = "mcp",
): string {
  const lines = [
    list.data.length === 0
      ? ours`No orders on this page.`
      : ours`Orders, newest first: ${list.data.length} on this page.`,
  ];
  for (const o of list.data) {
    lines.push(
      ours``,
      ...(o instanceof UnreadableOrder
        ? [ours`This order is not in the expected shape; as JSON: ${raw(o.value)}`]
        : orderLines(o, surface)),
    );
  }
  lines.push(
    ours``,
    list.nextCursor === null
      ? ours`Last page.`
      : surface === "cli"
        ? ours`Next page: run again with --cursor ${token("cursor", list.nextCursor)}.`
        : ours`Next page: call again with { cursor: ${theirs(list.nextCursor)} }.`,
  );
  return lines.join("\n");
}
