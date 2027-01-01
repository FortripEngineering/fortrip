import { z } from "zod";

import { offerId } from "../conventions/ids.ts";
import { money as moneyValue } from "../conventions/money.ts";
import { instant } from "../conventions/time.ts";
import { type CancelOrderInput, cancelOrderInput } from "../inputs.ts";
import { SUPPORT_EMAIL } from "../limits.ts";
import {
  ITEM_STATUSES,
  moreThanOffered,
  type Order,
  type OrderCancel,
  orderCancelled,
  orderCoupon,
  orderFailure,
  orderHistory,
  type OrderList,
  paymentTokenRequest,
  priceDropReturned,
  tokenUsageLimits,
} from "../outputs/order.ts";
import { itemEarns, orderPoints, pointCount } from "../outputs/points.ts";
import type { RenderSurface } from "../tools.ts";
import { countryName, label, money, named, num, party, plural, raw, stayLine, sum, when } from "./format.ts";
import { BUDGET_CHARS, cancellationText, confirmationText, feesText, mealsWithLabel, roomTypeText } from "./offers.ts";
import { couponWord, dueText, earnedText, earnsText, heldText, holdsOne, pointsText } from "./points.ts";
import { isObject, readOrNull, withoutUnread } from "./readable.ts";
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
const UNPAYABLE = "it can't be paid any more: to book, search again and order a new offer";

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

/** An item's status in words. What to do about an order that is over is
 *  the order's to say, once, on its own line: an item says only where it
 *  stands. */
const ITEM_STATUS_WORDS: Record<string, string> = {
  ...ORDER_STATUS_WORDS,
  expired: "not paid: the time to pay ran out",
  closed: "closed unpaid",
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
  not_found: "no code like this exists",
  expired: "the code's last day to redeem has passed, or its coupon has expired",
  inactive: "the code is no longer offered",
  used_up: "the code has been redeemed as many times as it can be",
  already_used: "the user redeemed this code before, and has used its coupon",
  held: "another unpaid order of the user's holds its coupon; the user can remove it on that order's payment page",
  below_min_spend: "no single item the coupon covers reaches its minimum spend; the coupon is in the user's account for a later order",
  category_unsupported: "the coupon covers none of the order's items; it is in the user's account for a later order",
  not_first_order: "the coupon is for a first order, and the user has paid for one",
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
  service_started: "it has begun, and takes no cancellation from then on (for an eSIM, once it has been on a phone)",
  service_ended: `the service is over (for a hotel, from the day after check-out); ${SUPPORT}`,
  cancellation_not_allowed:
    "the supplier takes no cancellation, even one that keeps the whole total; the booking stands",
  cancellation_refused: "the supplier refused the cancellation; the booking stands",
  terms_unknown: `its cancellation terms are not on record; ${SUPPORT}`,
  support_only: `the booking stands, and it can't be cancelled here; to cancel it, the user emails ${SUPPORT_EMAIL} with the order's reference`,
};

const STILL_CONFIRMING = "is still being confirmed by its supplier; read the order again when the user next asks, not in a loop";

/** The same, of an order of several beside the items' own Cancel lines. */
const ITEM_STILL_CONFIRMING = `an item ${STILL_CONFIRMING}`;

/** Why an order's status keeps it from being cancelled, by the
 *  status: what the blocker `order_status` says. */
const STATUS_BLOCKER_WORDS: Record<string, string> = {
  expired: "its time to pay ran out, so there is nothing to cancel",
  closed: "it was closed unpaid, so there is nothing to cancel",
  failed: "nothing was booked, so there is nothing to cancel",
  confirming: `it ${STILL_CONFIRMING}`,
  cancelling: "a cancellation is already under way; read the order again when the user next asks",
  cancelled: "it is already cancelled",
  needs_attention: `Fortrip is looking into this order; ${SUPPORT}`,
  // An item still standing may be the one whose status blocks (Decision 13):
  // only where nothing stands is that said (NOTHING_STANDS).
  partial: "the statuses of its items do not allow it",
};

/** Whether an order's status says more of a blocked cancel than "its
 *  status does not allow it": what to do next, or that nothing is left. */
export const statusSaysWhy = (status: string): boolean => status !== "partial" && Object.hasOwn(STATUS_BLOCKER_WORDS, status);

/** The blocker `order_status` of a `partial` order none of whose items
 *  still stands: its own Cancel line says it, and `order_not_cancellable`
 *  when it lists no standing item. */
export const NOTHING_STANDS = "none of its items still stands, so there is nothing to cancel";

/** `payment_in_progress` on an order still with its suppliers: the held
 *  payment is charged once every item has its answer. */
const PAYMENT_WAITS_FOR_ITEMS =
  "a held payment is not charged yet while an item waits for its supplier, which can take up to a day; read the order again when the user next asks";

/** The same, once every item left waiting waits for Fortrip instead. */
const PAYMENT_WAITS_FOR_FORTRIP =
  "a held payment is not charged yet while Fortrip looks into an item; read the order again when the user next asks";

/** Why a failed order booked nothing, and what to do next. */
const FAILURE_WORDS: Record<string, string> = {
  offer_unavailable:
    "the offer could no longer be booked when the supplier was asked; search again and let the user choose again",
  // A cause is offered, never asserted, and a real name is never to be
  // altered to get past the supplier's system: that is for support.
  supplier_refused: `the supplier refused this order, and would refuse the same order again. For a hotel, some guest names are not accepted, which may be the cause; if the names are as on the passport, don't change them. Give the user ${SUPPORT_EMAIL} and this order's reference now, before any new order: for help, the user emails that address with the reference`,
  unknown: `no more specific reason is available. Nothing was booked, and the Money line says what became of the payment; to book it, search again and let the user choose again, or ${SUPPORT}`,
};

/** `unknown` of an item among several: the order may have no Money line
 *  (another item went through), and what was booked is said of the item. */
const UNKNOWN_AMONG_SEVERAL = `no more specific reason is available. It was not booked, and the user doesn't pay for it; to book it, search again and let the user choose again, or ${SUPPORT}`;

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

/** Where an eSIM stands, in words. */
export const ESIM_STATE_WORDS: Record<string, string> = {
  preparing: "being prepared",
  ready:
    "not installed yet: it does nothing until the user installs it, on Wi-Fi, before they leave, or once abroad on an iPhone sold in mainland China",
  installed: "installed, not connected yet: once there, the user picks it for mobile data and turns on data roaming for it",
  in_use: "in use",
  paused: "paused by the user, with no data; its days keep running",
  used_up: "its data is used up",
  expired: "expired",
  cancelled: "cancelled",
  added: "added",
};

/** The statuses of an item that no longer stands: nothing of it can be
 *  cancelled or kept. */
const OVER = new Set(["failed", "cancelled", "closed", "expired"]);

/** Where an eSIM stands while more can be added to it: on a phone. */
const TAKES_MORE = new Set(["installed", "in_use", "used_up"]);

const isObjectValue = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** An item's title in quotes: its display's, else its type's words. */
function titleOf(item: Item): Ours {
  const display = (item as { display?: unknown }).display;
  if (isObjectValue(display) && typeof display.title === "string") return theirs(display.title);
  return ours`Item of type ${code(String(item.type), ours`not recognized`)}`;
}

/** Where an item is, by its display: null when that is not on record. */
function placeOf(item: Item): Ours | null {
  const display = (item as { display?: unknown }).display;
  return isObjectValue(display) && typeof display.place === "string" ? theirs(display.place) : null;
}

/** "title · subtitle · place · 2027-03-14T15:00 → 2027-03-16T11:00 (Asia/Tokyo)":
 *  what an item's display says, for a type this text has no words for. */
function displayLine(item: Item): Ours {
  const d = (item as { display?: unknown }).display;
  if (!isObjectValue(d)) return titleOf(item);
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  const [subtitle, startsAt, endsAt, timeZone] = [d.subtitle, d.startsAt, d.endsAt, d.timeZone].map(str);
  // A local date and time, `2027-03-14T15:00`, shown as `2027-03-14 15:00`;
  // a date alone, when the time is not on record, as it is.
  const at = (v: string) =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)
      ? ours`${token("date", v.slice(0, 10))} ${token("time", v.slice(11))}`
      : /^\d{4}-\d{2}-\d{2}$/.test(v)
        ? token("date", v)
        : theirs(v);
  const dates = startsAt && endsAt ? ours`${at(startsAt)} → ${at(endsAt)}` : startsAt ? ours`from ${at(startsAt)}` : null;
  return joined(
    [
      titleOf(item),
      subtitle && theirs(subtitle),
      placeOf(item),
      dates && (timeZone ? ours`${dates} (${token("timeZone", timeZone)})` : dates),
    ],
    " · ",
  );
}

/** An unpaid order's offers can be used again to replace it. Only an
 *  item of an unknown type has an offer id we haven't checked. */
function offerOf(item: Item): Ours | null {
  if (isKnown(item)) return ours`offer ${token("id", item.offerId)}`;
  const id = offerId.safeParse(item.offerId);
  return id.success ? ours`offer ${token("id", id.data)}` : null;
}

function esimLines(item: EsimItem, offer = false): Ours[] {
  const e = item.esim;
  // Not paid, or over: nothing is being prepared, and nothing is there to
  // install. Its status, on another line, says where it stands.
  const stands = item.status !== "awaiting_payment" && !OVER.has(item.status);
  const lines = [
    joined(
      [
        e.addsTo ? ours`eSIM top-up: ${displayLine(item)} · for eSIM ${token("id", e.addsTo)}` : ours`eSIM: ${displayLine(item)}`,
        offer && offerOf(item),
        stands && label(ESIM_STATE_WORDS, e.state, ours`state not recognized`),
        stands && e.installBy && ours`install by ${when(e.installBy)}`,
      ],
      " · ",
    ),
  ];
  if (e.installUrl) lines.push(ours`Install link: ${token("url", e.installUrl)}`);
  if (e.usage) {
    lines.push(
      joined(
        [
          e.usage.dataLeftGb === null ? ours`Usage: what is left can't be shown (a day pass's data starts again each day)` : ours`Usage: ${num(e.usage.dataLeftGb)} GB left`,
          e.usage.expiresAt && ours`expires ${when(e.usage.expiresAt)}`,
          ours`measured ${when(e.usage.measuredAt)}`,
        ],
        ", ",
      ),
    );
  }
  return [...lines, ...earnsLines(item, Boolean(e.addsTo))];
}

/** The points an item earns: until they are in, with when they come. An item
 *  that is over earns none. `topUp`: it adds to an eSIM. */
function earnsLines({ earns, status }: KnownItem, topUp = false): Ours[] {
  if (!earns) return [];
  if (earns.state === "given") return [ours`Earned: ${earnedText(earns)}`];
  if (OVER.has(status)) return [];
  if (earns.state === "due") return [ours`Earns: ${dueText(earns)}`];
  return [earns.state === "ahead" ? ours`Earns: ${earnsText(earns, topUp)}` : ours`Earns: ${pointsText(earns.points)}, state not recognized`];
}

/** How many points these items would still bring: cancelling them loses
 *  those, and leaves what is in the user's account. */
function pointsToCome(items: readonly Item[]): number {
  const toCome = items.flatMap((i) =>
    isKnown(i) && !OVER.has(i.status) && (i.earns?.state === "ahead" || i.earns?.state === "due") ? i.earns.points : [],
  );
  return toCome.reduce((total, points) => total + points, 0);
}

/** How many points those of `items` still standing use. */
const pointsUsed = (items: readonly Item[]): number =>
  items.reduce((total, i) => total + ((isKnown(i) && !OVER.has(i.status) && i.points?.used) || 0), 0);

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

/** What an item is. `offer`: on an unpaid order of one item, its offer
 *  is on its first line. */
function itemLines(item: Item, offer = false): Ours[] {
  if (item.type === "esim") return esimLines(item as EsimItem, offer);
  if (item.type !== "hotel") {
    const shown = displayLine(item);
    const titled = isObjectValue((item as { display?: unknown }).display) && typeof ((item as { display: Record<string, unknown> }).display.title) === "string";
    return [joined([titled ? ours`Item: ${shown}` : shown, offer && offerOf(item)], " · ")];
  }
  const h = (item as HotelItem).hotel;
  return [
    joined(
      [
        ours`Hotel: ${named(h.name, h.localName)}`,
        placeOf(item),
        offer && offerOf(item),
        h.hotelId === null ? ours`not in the hotel catalogue` : token("id", h.hotelId),
        stayLine(h.checkIn, h.checkOut),
        party(h.rooms),
        h.timeZone === null ? ours`time zone not listed` : ours`time zone ${token("timeZone", h.timeZone)}`,
      ],
      " · ",
    ),
    ...roomLines(h.rooms),
    h.specialRequests === null ? ours`Special requests: none` : ours`Special requests: ${theirs(h.specialRequests)}`,
    ours`Terms: ${cancellationText(h.cancellation, h.timeZone)} · ${confirmationText(h.confirmation)} · ${feesText(h.payAtProperty)}`,
    h.confirmationNumber === null
      ? ours`Hotel confirmation number: none yet`
      : ours`Hotel confirmation number: ${theirs(h.confirmationNumber)}`,
    ...earnsLines(item as HotelItem),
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

/** What an order still with its suppliers waits for, and what to tell the
 *  user meanwhile. */
function waitsLine(o: Order): Ours[] {
  if (o.status === "cancelling")
    return [
      ours`Next: the cancellation is confirmed, and what is refunded then goes back by itself to where it was paid from. Fortrip emails the ${o.billing === "merchant" ? ours`account` : ours`contact`} once it is cancelled, or if it can't be. Tell the user this, and read the order again when they next ask, not in a loop.`,
    ];
  if (o.status !== "confirming") return [];
  // An order of one hotel reads as it did before orders held several items;
  // an order with no hotel says nothing of one.
  const oneHotel = o.items.length === 1 && o.items[0]!.type === "hotel";
  const noHotel = !o.items.some((i) => i.type === "hotel");
  return [
    noHotel
      ? o.items.length === 1
        ? ours`Next: the item is confirmed by its supplier; a held payment is charged once it has its answer, and Fortrip emails the contact. Tell the user this, and read the order again when they next ask, not in a loop.`
        : ours`Next: each item is confirmed by its supplier; a held payment is charged once every item has its answer, and Fortrip emails the contact. Tell the user this, and read the order again when they next ask, not in a loop.`
      : oneHotel
      ? o.billing === "merchant"
        ? ours`Next: expect the hotel's answer within the confirmation time on the Terms line, when it gives one. The total is reserved on the credit line and billed only once the hotel confirms, and Fortrip emails the account when the hotel confirms or can't. Tell the user this, and read the order again when they next ask, not in a loop.`
        : ours`Next: expect the hotel's answer within the confirmation time on the Terms line, when it gives one. A held payment is charged only once the hotel confirms, and Fortrip emails the contact when the hotel confirms or can't. Tell the user this, and read the order again when they next ask, not in a loop.`
      : o.billing === "merchant"
        ? ours`Next: each item is confirmed by its supplier, a hotel within the confirmation time on its Terms line when it gives one; the total is reserved on the credit line and billed once every item has its answer, and Fortrip emails the account. Tell the user this, and read the order again when they next ask, not in a loop.`
        : ours`Next: each item is confirmed by its supplier, a hotel within the confirmation time on its Terms line when it gives one; a held payment is charged once every item has its answer, and Fortrip emails the contact. Tell the user this, and read the order again when they next ask, not in a loop.`,
  ];
}

/** What became of an order of one item that is over: why a failed one booked
 *  nothing (a failed item always says), and what a cancelled one kept and
 *  returned. An order of several items says these of each item, under it;
 *  when every item failed, it says here what became of the money. */
function outcomeLines(o: Order): Ours[] {
  const lines: Ours[] = [];
  const single = o.items.length === 1 && isKnown(o.items[0]!) ? (o.items[0] as KnownItem) : null;
  if (single) lines.push(...endLines(single, o));
  if ((single?.failure || (!single && o.status === "failed"))) {
    // A status not recognized says nothing here: the Total line shows it.
    const words = o.billing === "merchant" ? FAILED_CREDIT_WORDS : FAILED_MONEY_WORDS;
    if (Object.hasOwn(words, o.payment.status)) {
      lines.push(ours`Money: ${label(words, o.payment.status)}`);
    }
  }
  return lines;
}

/** Why a failed item booked nothing, and what a cancelled item kept and
 *  returned: a cancelled item's line alone, since on any other status
 *  figures of a cancellation are not its outcome. */
function endLines(item: KnownItem, o: Order, among?: { sameAs?: number }): Ours[] {
  const lines: Ours[] = [];
  if (item.failure) {
    const unknown = item.failure.reason === "unknown";
    lines.push(
      among?.sameAs !== undefined
        ? unknown
          ? ours`Why it failed: no more specific reason is available either; item ${num(among.sameAs)}'s line says what to do`
          : ours`Why it failed: for the same reason as item ${num(among.sameAs)}`
        : among && unknown
          ? ours`Why it failed: ${UNKNOWN_AMONG_SEVERAL}`
          : ours`Why it failed: ${label(FAILURE_WORDS, item.failure.reason, ours`the reason is not recognized`)}`,
    );
  }
  if (item.status === "cancelled") {
    const c = item.cancelled;
    const held = c && beforeCharge(o, c.at);
    const points = c && pointsBack(c.returnedPoints, item.points != null);
    lines.push(
      c === null
        ? ours`Cancelled: the penalty kept and the refund are not on record`
        : ours`Cancelled ${when(c.at)}: penalty kept ${penaltyText(c.penalty, points, item.points?.used)}, ${
            held === false
              ? // A coupon never comes back from a cancellation that kept a penalty.
                ours`refund ${refundText(c.refund, points || null)}${item.discount && Number(c.penalty.amount) > 0 ? ours`; the ${couponWord(o.coupon)} is used` : ours``}`
              : ours`and ${money(c.refund)} was never charged${held === null ? ours`, or is refunded` : ours``}${goesBack({ returnsCoupon: null }, points)}`
          }`,
    );
  }
  return lines;
}

/** Whether an item was cancelled, at `at`, while the payment was only held:
 *  its share was then never charged, so nothing was refunded. null when the
 *  money was taken since and no history says when: of an order of one item,
 *  money taken since is money it was charged. */
function beforeCharge(o: Order, at: string): boolean | null {
  const paid = o.history?.find((e) => e.type === "paid")?.at;
  if (typeof paid === "string") return Date.parse(at) < Date.parse(paid);
  if (o.payment.status === "authorized" || o.payment.status === "released") return true;
  return o.history || o.items.length === 1 ? false : null;
}

/** Statuses an order of several reads while one item of it waits, for its
 *  supplier or for a person at Fortrip, and others may be cancelled. */
const ITEM_WAITS: readonly string[] = ["confirming", "needs_attention"];

/** Whether an order is paid and holds two or more items still standing:
 *  then each standing item has its own Cancel line. While an item waits
 *  (`ITEM_WAITS`), only those that can be cancelled now have one: the
 *  order's own says what blocks the others. */
function cancelsByItem(o: Order): boolean {
  if (ITEM_WAITS.includes(o.status)) return o.items.length > 1;
  if (o.status !== "confirmed" && o.status !== "partial") return false;
  return o.items.filter((i) => isKnown(i) && !OVER.has(i.status)).length >= 2;
}

/** Whether an order's text has a Cancel line a paid order can be cancelled
 *  by now, the order's or an item's: the cancel rule follows it. */
export function hasOpenCancel(o: Order): boolean {
  if (o.status === "awaiting_payment") return false;
  if (o.cancel.blockedBy === null) return true;
  return cancelsByItem(o) && o.items.some((i) => isKnown(i) && !OVER.has(i.status) && i.cancel.blockedBy === null);
}

/** An item of an order of several: a line naming it, then what it is, why
 *  it failed or what its cancellation kept, and its own Cancel line when
 *  items are cancelled one by one. */
function itemBlock(item: Item, index: number, o: Order, surface: RenderSurface): Ours[] {
  const head = ours`Item ${index + 1} of ${o.items.length}`;
  if (!isKnown(item)) {
    const id = (item as { itemId?: unknown }).itemId;
    const status = (item as { status?: unknown }).status;
    return [
      joined(
        [
          head,
          typeof id === "string" && token("id", id),
          typeof status === "string" && label(ITEM_STATUS_WORDS, status, ours`status not recognized`),
          unknownTotal(item),
          o.status === "awaiting_payment" && offerOf(item),
        ],
        " · ",
      ),
      ...itemLines(item),
    ];
  }
  const reason = item.failure?.reason;
  const first = reason === undefined ? -1 : o.items.findIndex((i) => isKnown(i) && i.failure?.reason === reason);
  const lines = [
    joined(
      [
        ours`${head}: ${token("id", item.itemId)}`,
        label(ITEM_STATUS_WORDS, item.status, ours`status not recognized`),
        money(item.total),
        o.status === "awaiting_payment" && offerOf(item),
      ],
      " · ",
    ),
    ...itemLines(item),
    // Why several items failed alike is said under the first of them.
    ...endLines(item, o, { sameAs: first >= 0 && first < index ? first + 1 : undefined }),
  ];
  if (cancelsByItem(o) && !OVER.has(item.status) && (!ITEM_WAITS.includes(o.status) || item.cancel.blockedBy === null)) {
    // An item's status, not the order's, is why its own cancel is blocked.
    const why = item.cancel.blockedBy === "order_status" ? item.status : o.status;
    const points = { used: item.points != null, count: pointsUsed([item]), toCome: pointsToCome([item]) };
    lines.push(cancelLine(item.cancel, o.orderId, surface, why, { itemId: item.itemId, payment: o.payment.status, points, word: couponWord(o.coupon), notLost: staysOnOthers(item, o) }));
  }
  return lines;
}

/** The total of an item of a type this build doesn't know: shown when it
 *  reads as money. */
function unknownTotal(item: Item): Ours {
  const total = moneyValue.safeParse((item as { total?: unknown }).total);
  return total.success ? money(total.data) : ours`total not shown`;
}

/** "2027-03-14 → 2027-03-16": the dates of an item's display, for a page
 *  of orders; null when it has none. */
function displayDates(item: Item): Ours | null {
  const d = (item as { display?: unknown }).display;
  if (!isObjectValue(d)) return null;
  const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? token("date", v.slice(0, 10)) : null);
  const [from, to] = [date(d.startsAt), date(d.endsAt)];
  return from && to ? ours`${from} → ${to}` : from ? ours`from ${from}` : null;
}

/** An item as one line, for a page of orders: its title, place, dates, status
 *  and total, and where the link is that installs it. */
function itemSummary(item: Item, orderId: string, surface: RenderSurface): Ours {
  const status = (item as { status?: unknown }).status;
  const esim = item.type === "esim" && status === "confirmed" && (item as EsimItem).esim;
  return joined(
    [
      ours`  - ${titleOf(item)}`,
      // An eSIM's title has it already.
      item.type !== "esim" && placeOf(item),
      displayDates(item),
      typeof status === "string" && label(ITEM_STATUS_WORDS, status, ours`status not recognized`),
      esim && label(ESIM_STATE_WORDS, esim.state, ours`state not recognized`),
      esim && esim.state === "ready" && ours`install link: ${getOrder(orderId, surface)} shows it`,
      isKnown(item) ? money(item.total) : unknownTotal(item),
    ],
    " · ",
  );
}

/** Whether an order ended unpaid. It uses no coupon and no points any more, and
 *  that is all its status can say of them: the order that replaced it may use
 *  them, or the coupon has expired since. */
const neverPaid = (o: Order) => o.status === "closed" || o.status === "expired";

/** What the user can use again of an order that ended unpaid, as the answer
 *  says it (`returned`), in one line for both. */
function usableAgain(o: Order): Ours | null {
  if (!neverPaid(o)) return null;
  const back = [o.coupon?.returned === "back" && couponWord(o.coupon), o.points?.returned === "back" && ours`points`].filter((w): w is Ours => w !== false);
  return back.length ? ours`The ${joined(back.map((w, i) => (i ? ours`the ${w}` : w)), " and ")} can be used again.` : null;
}

/** What follows an order's coupon on its line: on an order of several, which
 *  items it is on, by number, and what becomes of it when they go. It goes
 *  back to the user's account once no item it is on stands, each failed or
 *  cancelled free of charge, and every item has its answer (the charge). The
 *  coupon's `returned` says so, and once it is back that too.
 *  One never paid says only that it doesn't use it,
 *  or, once it can be used again, that in one line with the points
 *  (`usableAgain`). */
function couponFate(o: Order): Ours {
  // Of an item of a type this build doesn't know too: it may have a discount.
  const items = o.items as Partial<KnownItem>[];
  const returned = o.coupon!.returned;
  const told =
    returned === "coming"
      ? ours`; it comes back to the user's account`
      : returned === "back"
        ? ours`; it is back in the user's account`
        : ours``;
  if (neverPaid(o)) return returned === "back" ? ours`` : ours`; nothing was booked, so this order doesn't use the ${couponWord(o.coupon)}`;
  if (items.length === 1) return told;
  const free = (i: Partial<KnownItem>) =>
    i.status === "failed" || (i.status === "cancelled" && Number(i.cancelled?.penalty?.amount) === 0);
  const on = items.flatMap((item, i) => {
    const discount = moneyValue.safeParse(item.discount);
    return discount.success ? [{ item, n: num(i + 1), discount: money(discount.data) }] : [];
  });
  if (!on.length) return told;
  const where =
    on.length === 1
      ? ours`, all on item ${on[0]!.n}`
      : ours`, ${joined(on.map((x) => ours`${x.discount} on item ${x.n}`), ", ")}`;
  if (told || on.every((x) => free(x.item))) return ours`${where}${told}`;
  // Before the charge, an item Fortrip looks into has no answer yet either.
  const answered = !items.some(
    (i) => i.status === "confirming" || (i.status === "needs_attention" && o.payment.charged === null),
  );
  const mayFail = o.status === "awaiting_payment" || !answered;
  // An item that can be cancelled says whether the coupon comes back; where it
  // says nothing of that, nothing is promised.
  const unsaid = on.some((x) => x.item.cancel?.blockedBy === null && x.item.cancel.returnsCoupon === null);
  if (!mayFail || unsaid || on.some((x) => OVER.has(String(x.item.status)) && !free(x.item))) return where;
  return ours`${where}; it goes back to the user's account if ${on.length === 1 ? ours`that item` : ours`each of them`} fails or is cancelled free of charge`;
}

/** "Points: USD 165.00 off after the coupon, with 16,500 points": what they
 *  took off, on an order of several from which items, and that they go back
 *  when nothing they were on was booked: never that they have, as a status
 *  says so first. One never paid says what it says of the coupon. While the order is unpaid it says that the user can turn
 *  them off, which no call can. */
function pointsLine(o: Order, points: NonNullable<Order["points"]>): Ours {
  const off = o.coupon ? ours`off after the ${couponWord(o.coupon)}` : ours`off ${money(o.subtotal)}`;
  // Of an item of a type this build doesn't know too: it may have used some.
  const items = o.items as Partial<KnownItem>[];
  const unbooked = (i: Partial<KnownItem>) => i.status === "failed" || i.status === "closed" || i.status === "expired";
  const nothingBooked = items.every(unbooked);
  const on = items.flatMap((item, i) => {
    const used = orderPoints.safeParse(item.points).data?.used;
    const back = unbooked(item) && !nothingBooked ? ours`, which ${used === 1 ? ours`goes` : ours`go`} back, as it failed` : ours``;
    return used ? [{ used: num(used), where: ours`on item ${i + 1}${back}` }] : [];
  });
  const where =
    items.length === 1 || on.length === 0
      ? ours``
      : on.length === 1
        ? ours`(all ${on[0]!.where})`
        : ours`(${joined(on.map((x) => ours`${x.used} ${x.where}`), "; ")})`;
  const line = joined([ours`Points: ${money(points.off)} ${off}, with ${pointsText(points.used)}`, where], " ");
  if (neverPaid(o)) return o.points?.returned === "back" ? line : ours`${line}; nothing was booked, so this order doesn't use the points`;
  if (nothingBooked) return ours`${line}; nothing was booked, so they go back to the user's account`;
  return o.status === "awaiting_payment"
    ? ours`${line}. The user can turn them off on the payment page.`
    : line;
}

/** "Charged: …": what the user pays, once it differs from the total and
 *  an item went through; when none did, the Money line says what became of
 *  the payment. */
function chargedLine(o: Order): Ours | null {
  const charged = o.payment.charged;
  if (!charged || Number(charged.amount) === Number(o.total.amount)) return null;
  // Charged nothing: no item went through, or each that did was cancelled before the charge, and its Cancelled line says so.
  if (Number(charged.amount) === 0) return null;
  // An item of a type this build doesn't know went through unless its status says it failed.
  if (!o.items.some((i) => (i as { status?: unknown }).status !== "failed")) return null;
  return o.billing === "merchant"
    ? ours`Billed: ${money(charged)} to the credit line, for the items that went through`
    : ours`Charged: ${money(charged)}, for the items that went through; the rest was never charged, or goes back to the user`;
}

/** "Total: USD 365.00 · payment paid". */
const totalLine = (o: Order): Ours =>
  joined(
    [
      ours`Total: ${money(o.total)}`,
      ours`payment ${label(o.billing === "merchant" ? CREDIT_WORDS : PAYMENT_WORDS, o.payment.status, ours`status not recognized`)}`,
    ],
    " · ",
  );

/** Why an order still to be paid shows no payment link. */
function noLinkLine(o: Order): Ours | null {
  if (o.payment.url !== null || o.status !== "awaiting_payment" || o.payment.status !== "unpaid") return null;
  return o.billing === "merchant"
    ? ours`Billing to the credit line was cut short, and may still go through: creating the order again with the same details and the account's API key finishes it, and its answer says where the order stands. Until then, don't book the stay elsewhere.`
    : ours`Payment link: none while a payment is being processed; read this order again shortly.`;
}

function paymentLines(o: Order, surface: RenderSurface): Ours[] {
  const p = o.payment;
  const lines = [totalLine(o)];
  if (o.moreThanOffered) {
    const { by, offered } = o.moreThanOffered;
    const held = o.moreThanOffered.held ?? [];
    lines.push(
      joined(
        [
          ours`That is ${money(by)} more than the ${money(offered)} this order would have come to with the coupon and points its offers showed.`,
          held.length > 0 && ours`${heldText(held)} Even then this total stays until the user adds ${holdsOne(held) ? ours`it` : ours`them`} on this order's payment page.`,
          ours`Tell the user.`,
        ],
        " ",
      ),
    );
  }
  const charged = chargedLine(o);
  if (charged) lines.push(charged);
  if (o.coupon) {
    const { name, discount } = o.coupon;
    const coupon = ours`${money(discount)} off ${money(o.subtotal)}, named ${theirs(name)}`;
    lines.push(ours`${o.coupon.onlyFor == null ? ours`Coupon` : ours`Discount`}: ${coupon}${couponFate(o)}`);
  }
  if (o.points) lines.push(pointsLine(o, o.points));
  const again = usableAgain(o);
  if (again) lines.push(again);
  if (o.couponRefused) {
    lines.push(
      ours`Coupon code ${theirs(o.couponRefused.code)} not applied: ${label(REFUSED_COUPON_WORDS, o.couponRefused.reason, ours`the reason is not recognized`)}. Tell the user.`,
    );
  }
  if (p.url !== null) {
    lines.push(
      p.expiresAt !== null
        ? ours`Payment link (expires ${when(p.expiresAt)}): ${token("url", p.url)}`
        : ours`Payment link: ${token("url", p.url)}`,
    );
  }
  const noLink = noLinkLine(o);
  if (noLink) lines.push(noLink);
  if (p.tokenRequest) lines.push(tokenLine(o, p.tokenRequest, surface));
  // An item of a type this build doesn't know stands unless its status says it is over.
  const mayStand = (i: Item) => {
    const status = (i as { status?: unknown }).status;
    return typeof status !== "string" || !OVER.has(status);
  };
  const nothingStands = o.status === "partial" && o.cancel.blockedBy === "order_status" && !o.items.some(mayStand);
  lines.push(
    nothingStands
      ? ours`Cancel: not available: ${NOTHING_STANDS}`
      : cancelLine(o.cancel, o.orderId, surface, o.status, {
          everyItem: cancelsByItem(o),
          itemOpen: hasOpenCancel(o),
          payment: p.status,
          points: { used: o.points != null, count: pointsUsed(o.items), toCome: pointsToCome(o.items) },
          word: couponWord(o.coupon),
        }),
  );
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

/** The points a cancellation returns. That none of those used come back is
 *  said too: the user loses them. */
const returnedText = (points: number): Ours => (points === 0 ? ours`no points` : pointsText(points));

/** How many points a cancellation returns: null when it has none to return. */
type PointsBack = number | "unknown" | null;

/** `count` as the answer gives it. One left off where points were used
 *  (`used`) is not none: how many come back isn't known. */
const pointsBack = (count: number | null | undefined, used: boolean): PointsBack => (count === undefined && used ? "unknown" : (count ?? null));

const POINTS_UNKNOWN = ours`; how many points come back isn't known now`;

/** "USD 430.00 and 11,000 points": what a refund gives back. */
function refundText(refund: NonNullable<OrderCancel["refund"]>, points: PointsBack): Ours {
  if (points === "unknown") return ours`${money(refund)}${POINTS_UNKNOWN}`;
  return points === null ? money(refund) : ours`${money(refund)} and ${returnedText(points)}`;
}

/** "USD 215.00 and 5,500 points": what a penalty keeps, with those of the
 *  points `used` that don't come back (`points`). How many were used isn't
 *  known in an error: it says then that some may not. */
function penaltyText(penalty: NonNullable<OrderCancel["penalty"]>, points: PointsBack, used: number | undefined): Ours {
  if (typeof points !== "number" || Number(penalty.amount) === 0) return money(penalty);
  if (used === undefined) return ours`${money(penalty)} and any points that don't come back`;
  return used > points ? ours`${money(penalty)} and ${pointsText(used - points)}` : money(penalty);
}

/** "penalty USD 120.00 and 5,000 points, refund USD 246.00 and 10,000
 *  points; the coupon does not come back": what cancelling now keeps and
 *  returns. Figures are only ever the order's own. `used` is how many points
 *  what it cancels used; an error doesn't know. On a payment only held, the
 *  amount is not charged rather than refunded, and points go back; an error
 *  carries no payment, so while an item still waits it says both. */
export function cancelFigures(
  c: Pick<OpenCancel, "penalty" | "refund" | "returnsCoupon"> & CouponSaid,
  points: PointsBack,
  status: string,
  payment?: string,
  used?: number,
): Ours {
  const penalty = ours`penalty ${penaltyText(c.penalty, points, used)}`;
  if (payment === "authorized") return ours`${penalty}, and ${money(c.refund)} will not be charged${goesBack(c, points)}`;
  if (payment === undefined && ITEM_WAITS.includes(status)) {
    return ours`${penalty}, and ${money(c.refund)} will not be charged, or is refunded if it was${goesBack(c, points)}`;
  }
  return ours`${penalty}, refund ${refundText(c.refund, points)}${couponAfter(c)}`;
}

/** What the order's coupon is called (`couponWord`), and what is said in
 *  place of it being lost, when a cancel doesn't bring it back and another
 *  item may still use it. An error doesn't know the coupon. */
type CouponSaid = { word?: Ours; notLost?: Ours | null };

/** What a cancel does to the coupon. Null says nothing of it, and so does the
 *  text: it is not that the coupon is lost. */
function couponAfter({ returnsCoupon, word = couponWord(null), notLost }: Pick<OrderCancel, "returnsCoupon"> & CouponSaid): Ours {
  if (returnsCoupon === null) return ours``;
  if (returnsCoupon) return ours`; the ${word} goes back to the user's account`;
  return ours`; ${notLost ?? ours`the ${word} does not come back`}`;
}

/** That the coupon stays on the items other than `item` that still use it, by
 *  number; null when none does. */
function staysOnOthers(item: KnownItem, o: Order): Ours | null {
  // Of an item of a type this build doesn't know too: it may have a discount.
  const uses = (i: Partial<KnownItem>) => i !== item && !OVER.has(String(i.status)) && moneyValue.safeParse(i.discount).success;
  const at = (o.items as Partial<KnownItem>[]).flatMap((i, n) => (uses(i) ? [num(n + 1)] : []));
  if (at.length === 0) return null;
  const word = couponWord(o.coupon);
  return at.length === 1 ? ours`the ${word} stays on item ${at[0]!}` : ours`the ${word} stays on items ${joined(at.slice(0, -1), ", ")} and ${at.at(-1)!}`;
}

/** The same with the points, where nothing was charged and so no refund says
 *  them. */
function goesBack(c: Pick<OrderCancel, "returnsCoupon"> & CouponSaid, points: PointsBack): Ours {
  if (points === null) return couponAfter(c);
  if (points === "unknown") return ours`${POINTS_UNKNOWN}${couponAfter(c)}`;
  const returned = returnedText(points);
  if (c.returnsCoupon && points > 0) return ours`; the ${c.word ?? couponWord(null)} and ${returned} go back to the user's account`;
  return ours`; ${returned} ${points === 1 ? ours`goes` : ours`go`} back to the user's account${couponAfter(c)}`;
}

/** The statuses a cancel call can expect (`cancelOrderInput`). */
type CancelStatus = CancelOrderInput["expectedStatus"];

const CANCEL_STATUSES: readonly string[] = cancelOrderInput.shape.expectedStatus.options;

export const isCancelStatus = (status: string): status is CancelStatus => CANCEL_STATUSES.includes(status);

/** The call that cancels an order for `penalty`, as `surface` makes it,
 *  whole: the order's own id and penalty are in it, so it can be made for no
 *  other. With `items`, it cancels those items only. */
export function cancelCall(
  orderId: string,
  status: CancelStatus,
  penalty: NonNullable<OrderCancel["penalty"]>,
  surface: RenderSurface,
  items: readonly string[] = [],
): Ours {
  if (surface === "cli") {
    const flags = joined(items.map((id) => ours`--item ${token("id", id)}`), " ");
    return items.length
      ? ours`run \`fortrip orders cancel ${token("id", orderId)} ${flags} --max-penalty ${token("amount", penalty.amount)} --expected-status ${token("id", status)}\``
      : ours`run \`fortrip orders cancel ${token("id", orderId)} --max-penalty ${token("amount", penalty.amount)} --expected-status ${token("id", status)}\``;
  }
  const list = items.length ? ours`, items: [${joined(items.map((id) => theirs(id)), ", ")}]` : ours``;
  return ours`call cancel_order { orderId: ${theirs(orderId)}, expectedStatus: ${theirs(status)}${list}, maximumPenalty: { amount: ${theirs(penalty.amount)}, currency: ${theirs(penalty.currency)} } }`;
}

/**
 * The "Cancel: …" line: whether `cancel_order` can cancel an order now, or,
 * with `itemId`, one item of it ("Cancel this item: …"). `everyItem` says
 * the order's items have lines of their own beside it, `itemOpen` that one of
 * those can be cancelled now, and `payment` is the order's payment status;
 * `points`, whether what it cancels `used` any, how many (`count`), and how
 * many it would still bring (`toCome`); `notLost`, that other items still
 * use the coupon, and `word` what that is called. An error carries none of these.
 * When it can: the penalty, the refund, the points it loses the user and the
 * call that passes that penalty, or, of an order not paid (`status` is `awaiting_payment`), that
 * cancelling costs nothing and closes it, with the same call, its penalty 0.
 * Otherwise what blocks it. It is an order's line, and the line
 * `cancellation_changed` shows of the order it is about (`orderId`): the
 * cancel rule (`cancelNextStep`) points at it for the figure and the call.
 * `status` is the order's: it says whether the order is paid, and words the
 * blocker `order_status`.
 */
export function cancelLine(
  c: OrderCancel,
  orderId: string,
  surface: RenderSurface,
  status?: string,
  { itemId, everyItem = false, itemOpen = false, payment, points = { used: false, toCome: 0 }, word, notLost }: { itemId?: string; everyItem?: boolean; itemOpen?: boolean; payment?: string; points?: { used: boolean; count?: number; toCome: number } } & CouponSaid = {},
): Ours {
  // Beside each item's own line, the order's says what it cancels.
  const name = itemId !== undefined ? ours`Cancel this item` : everyItem ? ours`Cancel the whole order` : ours`Cancel`;
  const now = everyItem ? ours`can cancel now, every item still standing` : ours`can cancel now`;
  if (c.blockedBy !== null) {
    // Beside an item that can be cancelled, "it" would read as that item.
    const why = everyItem && status === "confirming" && c.blockedBy === "order_status" ? ours`${ITEM_STILL_CONFIRMING}` : blockerText(c, status);
    const line = ours`${name}: not available: ${why}`;
    return everyItem && itemOpen ? ours`${line}; an item whose own line says it can be cancelled still can be.` : line;
  }
  if (status === undefined || !isCancelStatus(status))
    return ours`${name}: read the order again before cancelling; its status does not support this command.`;
  const open = { ...(c as OpenCancel), word, notLost };
  const call = cancelCall(orderId, status, open.penalty, surface, itemId === undefined ? [] : [itemId]);
  const back = pointsBack(open.returnsPoints, points.used);
  const loses = points.toCome
    ? ours`; the user loses the ${pointsText(points.toCome)} this ${itemId === undefined ? ours`order` : ours`item`} would still earn`
    : ours``;
  // An unpaid order's yes is the one its payment link waits for, so its
  // Cancel line asks for other words than a paid order's.
  return status === "awaiting_payment"
    ? ours`${name}: ${now}: nothing was paid, so cancelling costs nothing and closes the order${goesBack(open, back)} (only after the user says they no longer want it: ${call})`
    : ours`${name}: ${now}: ${cancelFigures(open, back, status, payment, points.count)}${loses} (only after the user's yes: ${call})`;
}

/** What blocks a cancellation, in words. `status` is the order's: the
 *  blocker `order_status` is worded from it, and a status with no sentence
 *  of its own says only that the status is why. */
export function blockerText(c: OrderCancel, status?: string): Ours {
  if (c.blockedBy === "payment_in_progress" && status === "confirming") return ours`${PAYMENT_WAITS_FOR_ITEMS}`;
  if (c.blockedBy === "payment_in_progress" && status === "needs_attention") return ours`${PAYMENT_WAITS_FOR_FORTRIP}`;
  if (c.blockedBy === "order_status") {
    return status !== undefined && Object.hasOwn(STATUS_BLOCKER_WORDS, status)
      ? label(STATUS_BLOCKER_WORDS, status)
      : ours`the order's status does not allow it`;
  }
  return label(CANCEL_BLOCKER_WORDS, c.blockedBy ?? "", ours`reason not recognized`);
}

/** A cancel without a count of points that does not parse, or that a blocker
 *  can't come with. */
export const readableCancel = (cancel: Record<string, unknown>) =>
  withoutUnread(cancel, { returnsPoints: cancel.blockedBy === null ? pointCount.nullable() : z.null() });

/** Terms without a penalty's count of points that does not parse. */
function readableTerms(terms: unknown): unknown {
  if (!isObject(terms) || !Array.isArray(terms.penalties)) return terms;
  return { ...terms, penalties: terms.penalties.map((p) => (isObject(p) ? withoutUnread(p, { points: pointCount.nullable() }) : p)) };
}

/**
 * An order as it came, each optional part of it that does not parse read as
 * not there, so that one such part does not cost the order its text: what a
 * cancellation kept is then not on record, why the order failed is unknown
 * (a failed order always says) and an item that did not fail has no reason
 * for it, the order takes no token, which leaves the payment link, what
 * happened to the order is not shown, and nothing is said of its points. Each
 * is what the text says of the part when it is absent, and none is a fact about
 * the stay, the money or what can be done now: an order that does not parse
 * there is still shown as JSON. A coupon's `returned` and `onlyFor` each read
 * as null if missing or unreadable.
 */
export function readableOrder(value: unknown): unknown {
  if (!isObject(value)) return value;
  const order: Record<string, unknown> = { ...withoutUnread(value, { points: orderPoints.nullable(), moreThanOffered: moreThanOffered.optional() }) };
  if (isObject(order.coupon)) {
    order.coupon = {
      ...order.coupon,
      returned: readOrNull(order.coupon.returned, orderCoupon.shape.returned),
      onlyFor: readOrNull(order.coupon.onlyFor, orderCoupon.shape.onlyFor),
    };
  }
  if (isObject(order.points)) order.points = withoutUnread(order.points, { returned: orderCoupon.shape.returned });
  if (isObject(order.cancel)) order.cancel = readableCancel(order.cancel);
  if (Array.isArray(order.items)) {
    order.items = order.items.map((item) => {
      if (!isObject(item)) return item;
      const read: Record<string, unknown> = { ...withoutUnread(item, { points: orderPoints.nullable(), earns: itemEarns.nullable() }) };
      if (isObject(read.cancel)) read.cancel = readableCancel(read.cancel);
      if (isObject(read.hotel)) read.hotel = { ...read.hotel, cancellation: readableTerms(read.hotel.cancellation) };
      if (isObject(read.cancelled)) read.cancelled = withoutUnread(read.cancelled, { returnedPoints: pointCount.nullable() });
      if (!orderCancelled.nullable().safeParse(read.cancelled).success) read.cancelled = null;
      if (!orderFailure.nullable().safeParse(read.failure).success) {
        read.failure = read.status === "failed" ? { reason: "unknown" } : null;
      }
      // Why an item failed belongs to a failed item: on one of a known
      // other status it is not there.
      if (read.failure !== null && typeof read.status === "string" && read.status !== "failed" && (ITEM_STATUSES as readonly string[]).includes(read.status)) {
        read.failure = null;
      }
      return read;
    });
  }
  if (isObject(order.payment) && !paymentTokenRequest.nullable().safeParse(order.payment.tokenRequest).success) {
    order.payment = { ...order.payment, tokenRequest: null };
  }
  if (Array.isArray(order.history)) {
    order.history = order.history.map((e) => {
      if (!isObject(e)) return e;
      if (e.type === "refund") return { ...e, points: readOrNull(e.points, pointCount) };
      if (e.type === "price_lowered") return { ...e, returned: readOrNull(e.returned, priceDropReturned) };
      return e;
    });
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
type MoneyBack = Pick<Extract<HistoryEvent, { type: "refund" }>, "amount" | "status" | "succeededAt">;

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

/** "USD 241.41, on its way; 16,500 points, back in the user's account": only
 *  the money is still to come. `points` is how they are said, null for none. */
function moneyBackText({ amount, status, succeededAt }: MoneyBack, points: Ours | null): Ours {
  const returned = succeededAt ? ours`returned ${when(succeededAt)}` : ours`returned`;
  const where =
    status === "succeeded" ? returned : status === "pending" ? ours`on its way` : ours`status ${code(status, ours`not recognized`)}`;
  return ours`${money(amount)}, ${where}${points ? ours`; ${points}, back in the user's account` : ours``}`;
}

/** What one event says, after its time. */
function eventText(e: HistoryEvent, o: Order): Ours {
  switch (e.type) {
    case "ordered":
      return ours`ordered by ${actorText(e.by)}`;
    case "payment_held":
      return ours`payment of ${money((e as Extract<HistoryEvent, { type: "payment_held" }>).amount)} held, not charged yet`;
    case "awaiting_confirmation":
      return ours`the supplier took the booking; its confirmation was pending`;
    case "confirmed":
      return ours`confirmed by the supplier`;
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
      return ours`the supplier refused the cancellation; the booking stood`;
    case "cancelled": {
      const c = e as Extract<HistoryEvent, { type: "cancelled" }>;
      return beforeCharge(o, c.at)
        ? ours`cancelled: penalty kept ${money(c.penalty)}, and ${money(c.refund)} was never charged`
        : ours`cancelled: penalty kept ${money(c.penalty)}, refund ${money(c.refund)}`;
    }
    case "refund": {
      const r = e as Extract<HistoryEvent, { type: "refund" }>;
      return ours`refund of ${moneyBackText(r, r.points ? pointsText(r.points) : null)}`;
    }
    case "price_lowered": {
      const { saved, returned, was } = e as Extract<HistoryEvent, { type: "price_lowered" }>;
      let line = ours`price lowered: the same stay rebooked for ${money(saved)} less`;
      if (returned) line = ours`${line}: ${moneyBackText(returned, returned.points && pointsText(returned.points.back))}`;
      // The price before the points, since `saved` counts what they took off too.
      const before = was && sum(was.points ? [was.total, was.points.off] : [was.total]);
      if (!before) return line;
      const coupon = o.items.some((i) => isKnown(i) && i.itemId === e.itemId && i.discount);
      line = coupon ? ours`${line}. It was ${money(before)} after the ${couponWord(o.coupon)}` : ours`${line}. It was ${money(before)}`;
      return was.points ? ours`${line}, with ${pointsText(was.points.used)} used` : line;
    }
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
  // On an order of several items, an event about one names it first.
  const named = new Map(
    o.items.length > 1 ? o.items.filter(isKnown).map((i) => [i.itemId, ours`${titleOf(i)} (${token("id", i.itemId)})`] as const) : [],
  );
  return [
    ours`What happened, oldest first:`,
    ...o.history.map((e) => {
      const at = instant.safeParse(e.at).success ? when(e.at as string) : ours`time not readable`;
      const item = typeof e.itemId === "string" ? named.get(e.itemId) : undefined;
      return item ? ours`- ${at}: ${item}: ${eventText(e, o)}` : ours`- ${at}: ${eventText(e, o)}`;
    }),
  ];
}

const orderLine = (o: Order): Ours =>
  ours`Order ${token("id", o.orderId)} · reference ${token("id", o.reference)} · ${label(ORDER_STATUS_WORDS, o.status, ours`status not recognized`)} · created ${when(o.createdAt)} · updated ${when(o.updatedAt)}`;

/** An order's text. */
export function orderLines(o: Order, surface: RenderSurface = "mcp"): Ours[] {
  return [
    orderLine(o),
    ...waitsLine(o),
    ...outcomeLines(o),
    ...(o.items.length === 1
      ? itemLines(o.items[0]!, o.status === "awaiting_payment")
      : o.items.flatMap((item, i) => itemBlock(item, i, o, surface))),
    contactLine(o.contact),
    ...paymentLines(o, surface),
  ];
}

/** An order on a page of them: how it and each item stand, and what is left
 *  to do. The rest is `get_order`'s, read before the order is paid or
 *  cancelled. On a page shortened to fit (`counted`), the items of an order
 *  of several are one line that counts them. */
function listedLines(o: Order, surface: RenderSurface, counted: boolean): Ours[] {
  const { url, expiresAt } = o.payment;
  return [
    orderLine(o),
    ...outcomeLines(o),
    ...(counted && o.items.length > 1 ? [ours`  - ${num(o.items.length)} items`] : o.items.map((item) => itemSummary(item, o.orderId, surface))),
    totalLine(o),
    chargedLine(o),
    url === null
      ? noLinkLine(o)
      : joined(
          [ours`Payment link: ${getOrder(o.orderId, surface)} shows it.`, expiresAt !== null && ours`It expires ${when(expiresAt)}.`],
          " ",
        ),
  ].filter((line) => line !== null);
}

/** How `surface` reads one order in full. */
export const getOrder = (orderId: string, surface: RenderSurface): Ours =>
  surface === "cli" ? ours`\`fortrip orders get ${token("id", orderId)}\`` : ours`get_order`;

/**
 * The rules that end an order's own text, each only when it applies: which
 * order this one replaced, one eSIM per traveller, how to add to one that is
 * on a phone, what still stands when the items ended differently, and what
 * the user can still add before paying. They name no output field.
 */
export function orderRules(o: Order, surface: RenderSurface = "mcp"): string[] {
  const rules: Ours[] = [];
  if (o.replaces) {
    rules.push(
      ours`This order replaces ${token("id", o.replaces.reference)}, whose payment link no longer works: give the user only this order's payment link.`,
    );
  }
  const known = o.items.filter(isKnown);
  if (known.some((i) => i.type === "esim" && (i as EsimItem).esim.installUrl !== null && !OVER.has(i.status))) {
    rules.push(ours`An install link opens a page that installs its eSIM on the phone it is opened on, with no code to scan. Each installs one: give each traveller their own.`);
  }
  // The one of an order has its id nowhere else in the text; several have
  // theirs on their own lines.
  const [onPhone, another] = known.filter((i) => i.type === "esim" && TAKES_MORE.has((i as EsimItem).esim.state) && !OVER.has(i.status));
  if (onPhone) {
    const search =
      surface === "cli"
        ? ours`\`fortrip esims search --add-to ${another ? ours`<itemId>` : token("id", onPhone.itemId)}\``
        : ours`search_esims { addTo: ${another ? ours`"<itemId>"` : theirs(onPhone.itemId)} }`;
    rules.push(ours`For more data or days on ${another ? ours`one of the eSIMs` : ours`the eSIM`}: ${search}.`);
  }
  const failed = known.filter((i) => i.status === "failed");
  const kept = known.filter(
    (i) => i.status === "confirmed" && i.cancel.blockedBy === null && Number(i.cancel.penalty?.amount) === 0,
  );
  // Only once every item has its answer: until then "ended" is early.
  if (failed.length && known.length > failed.length && !known.some((i) => i.status === "confirming")) {
    // Items that read alike (two eSIMs of one offer) are one sentence.
    const installBy = (i: Item) => (i.type === "esim" ? (i as EsimItem).esim.installBy : null);
    const alike = (items: Item[], keyOf: (i: Item) => string) => {
      const groups = new Map<string, Item[]>();
      for (const i of items) groups.set(keyOf(i), [...(groups.get(keyOf(i)) ?? []), i]);
      return [...groups.values()];
    };
    // A title names its items only when every item of that title is among
    // them: one hotel ordered twice, one stay failed and one standing, is
    // told by item number, as the items' own lines are.
    const named = (group: Item[]): Ours => {
      const title = titleOf(group[0]!);
      if (o.items.filter((i) => titleOf(i) === title).length === group.length) {
        return group.length > 1 ? ours`${num(group.length)} × ${title}` : title;
      }
      const at = group.map((i) => num(o.items.indexOf(i) + 1));
      return group.length > 1
        ? ours`Items ${joined(at.slice(0, -1), ", ")} and ${at.at(-1)!} (${title})`
        : ours`Item ${at[0]!} (${title})`;
    };
    const sentences = [
      ...alike(failed, titleOf).map((group) =>
        group.length > 1
          ? ours`${named(group)} could not be booked, and the user doesn't pay for them.`
          : ours`${named(group)} could not be booked, and the user doesn't pay for it.`,
      ),
      ...alike(kept, (i) => `${titleOf(i)}\u0000${installBy(i) ?? ""}`).map((group) => {
        const by = installBy(group[0]!);
        // A hold is let go, not refunded.
        const free = o.payment.status === "authorized" ? ours`free of charge` : ours`for a full refund`;
        return by
          ? ours`${named(group)} can be cancelled ${free} until installed, by ${when(by)}.`
          : ours`${named(group)} can be cancelled ${free}.`;
      }),
      ...(kept.length ? [ours`Ask the user whether to keep ${kept.length === 1 ? ours`it` : ours`them`}.`] : []),
    ];
    rules.push(ours`The items ended differently: ${joined(sentences, " ")}`);
  }
  if (o.status === "awaiting_payment") {
    for (const offered of o.canAdd ?? []) {
      if (offered.type !== "esim") continue;
      const add = offered as { countries: string[]; days: number };
      if (add.countries.length === 0) continue;
      const where = joined(add.countries.map(countryName), ", ");
      const stay = add.days > 0 ? ours`, for this ${num(add.days)}-day stay` : ours``;
      const currency = token("currency", o.total.currency);
      rules.push(
        surface === "cli"
          ? ours`Before paying, the user can add a travel eSIM for ${where}${stay}: \`fortrip esims search --currency ${currency}\`, then \`fortrip orders create\` with this order's offers and the eSIM's; it replaces this order.`
          : ours`Before paying, the user can add a travel eSIM for ${where}${stay}: search_esims with currency ${currency}, then create_order with this order's offers and the eSIM's; it replaces this order.`,
      );
    }
  }
  return rules;
}

export function renderOrder(o: Order, surface: RenderSurface = "mcp"): string {
  return orderLines(o, surface).join("\n");
}

/** `GET /v1/orders`, each order as this build can read it. */
type OrderPage = Omit<OrderList, "data"> & { data: (Order | UnreadableOrder)[] };

/**
 * A page of orders, and after them the user's points.
 * When the whole would not stay under `BUDGET_CHARS`, the page is shortened
 * where that makes it shorter: an order of several items counts them on one
 * line. Nothing else is left out, so a page whose length is elsewhere stays
 * as it is.
 */
export function renderOrderList(
  list: OrderPage,
  surface: RenderSurface = "mcp",
): string {
  const full = orderListText(list, surface, false);
  if (full.length < BUDGET_CHARS) return full;
  // Counting saves nothing where no order has several items, and can cost
  // more than it saves: the line that says so is longer than one item's.
  const counted = orderListText(list, surface, true);
  return counted.length < full.length ? counted : full;
}

function orderListText(
  list: OrderPage,
  surface: RenderSurface,
  counted: boolean,
): string {
  const lines = [
    list.data.length === 0
      ? ours`No orders on this page.`
      : counted
        ? ours`Orders, newest first: ${list.data.length} on this page. This page is shortened to fit: an order of several items shows how many, not each one.`
        : ours`Orders, newest first: ${list.data.length} on this page.`,
  ];
  for (const o of list.data) {
    lines.push(
      ours``,
      ...(o instanceof UnreadableOrder
        ? [ours`This order is not in the expected shape; as JSON: ${raw(o.value)}`]
        : listedLines(o, surface, counted)),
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
  if (list.data.length > 0) {
    lines.push(
      surface === "cli"
        ? ours`\`fortrip orders get <ord_…>\` shows an order in full: who it is for, its links, and what cancelling it costs.`
        : ours`get_order shows an order in full: who it is for, its links, and what cancelling it costs. Read it before you pay or cancel one.`,
    );
  }
  return lines.join("\n");
}
