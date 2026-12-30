import type { z } from "zod";

import { parseOpen } from "../conventions/open.ts";
import { ERROR_CODES, type ErrorCode } from "../errors.ts";
import { LIMITS, SUPPORT_EMAIL } from "../limits.ts";
import {
  errorEnvelope,
  type ERROR_DETAILS,
  type KnownErrorBody,
} from "../outputs/error-details.ts";
import type { OfferCoupon } from "../outputs/offer.ts";
import { type OfferChange, offerChange } from "../outputs/order.ts";
import type { OfferPoints } from "../outputs/points.ts";
import { cancelNextStep, type RenderSurface, type ToolName } from "../tools.ts";
import { inTimeZone, km, label, money, named, num, plural, raw, sum } from "./format.ts";
import {
  cancellationText,
  confirmationText,
  feesText,
  mealsText,
  offerLine,
  readableOffer,
} from "./offers.ts";
import { blockerText, cancelCall, cancelFigures, cancelLine, ESIM_STATE_WORDS, isCancelStatus, NOTHING_STANDS, ORDER_STATUS_WORDS, readableCancel, statusSaysWhy } from "./order.ts";
import { BEFORE_DISCOUNTS, couponWord } from "./points.ts";
import { isObject } from "./readable.ts";
import { localitiesLines } from "./search.ts";
import { code, joined, type Ours, ours, own, theirs, token } from "./third-party.ts";

const CREDENTIAL_INVALID_WORDS: Record<string, string> = {
  not_found: "was not found",
  currency: "is for another currency than USD",
  amount: "allows less than the order's total",
  expired: "expires before it can be charged",
  deactivated: "was revoked",
  used: "was already used, or is held for another order",
  other_seller: "was granted to another seller",
};

/** Why `pay_order` takes no token for the order, and what the user does
 *  instead. */
const PAYMENT_METHOD_UNAVAILABLE_WORDS: Record<string, string> = {
  token_not_offered: "The user pays by its payment link",
  charge_refused:
    "The charge was refused for a reason a new token wouldn't fix: the user pays by the order's payment link",
};

/** Why a merchant account's credit line takes no order, and what frees it. */
const CREDIT_UNAVAILABLE_WORDS: Record<string, string> = {
  limit_reached: `The order's total is more than the credit available; paying Fortrip what the account owes frees credit, or the user emails ${SUPPORT_EMAIL} to raise the line`,
  account_suspended: `The account's credit line is suspended; for help, the user emails ${SUPPORT_EMAIL}`,
};

/*
 * The error envelope as text, built from its `code` and `details`: the
 * server's `message` is written for HTTP readers and names JSON paths, so
 * for every code this build knows the text is Fortrip's own and complete
 * without it. The message is shown only where there are no words of ours to
 * show: a code this build does not know,
 * `client_outdated`, whose message is the whole answer, and the issues of an
 * `invalid_request`, which quote the caller's own arguments.
 *
 * An error that leads to a next call renders that call. Never throws: an
 * unknown code, or a body that does not parse, falls back to the HTTP
 * status, `retryable`, the message and the raw details. A known code whose
 * details do not parse still says what happened in Fortrip's words, from
 * the code, and shows those details as JSON. Every line begins
 * with Fortrip's words. What someone else wrote (the server's message, an
 * issue's message, a place's name, the caller's own text) is in quotes; a
 * pointer, the request id, ids and codes are bare.
 */

/** What each code says happened: the head of its text, after the code. */
const HAPPENED: Record<Exclude<ErrorCode, "client_outdated">, string> = {
  invalid_request: "the request can't be accepted as sent, and nothing was done. Fix what each line below says, then send it again.",
  cursor_invalid: "this cursor can't continue its list.",
  unauthenticated: "the user is not signed in to Fortrip, or the sign-in is no longer accepted.",
  not_found: "no such hotel, or no such order for this user.",
  offer_changed: "the price or terms changed since the offer, and nothing was ordered.",
  offer_already_ordered: "this offer is in another order; no new order was made.",
  cancellation_changed: "the status or cancellation terms changed since consent; nothing was cancelled.",
  order_not_cancellable: "the order can't be cancelled now, and nothing changed.",
  order_not_payable: "this order can't be paid now.",
  esim_not_active: "this can't be done with the eSIM as it stands, and nothing changed.",
  payment_in_progress: "a payment of this order is under way.",
  payment_total_mismatch: "the payment was not made.",
  payment_credential_invalid: "the token can't pay this order.",
  payment_declined: "the payment was declined.",
  payment_action_required: "the card asks for a verification that a payment by token can't give.",
  payment_method_unavailable: "this order takes no token now.",
  credit_unavailable: "the order can't be billed to the account's credit line, and nothing was booked or billed.",
  destination_ambiguous: "several places bear this name.",
  destination_not_found: "the destination can't be searched as it was given.",
  search_too_broad: "too many hotels match to sort or filter them by price.",
  stay_unsupported: "this stay can't be priced or ordered as asked.",
  stay_in_past: "the check-in date has passed.",
  offer_unavailable: "the offer can no longer be ordered, and nothing was ordered.",
  currency_unavailable: "prices in this currency aren't available.",
  rate_limited: "too many calls of this kind.",
  ordering_paused: "ordering is paused on Fortrip's side.",
  service_unavailable: "Fortrip couldn't answer this time.",
  internal: "something went wrong on Fortrip's side.",
};

/** What happened, for the tools whose words differ from the code's. */
const HAPPENED_BY_TOOL: Partial<Record<ToolName, Partial<Record<ErrorCode, string>>>> = {
  create_order: {
    not_found: "no such offer.",
  },
  request_price_match: {
    not_found: "no such offer.",
    offer_changed: "the price or terms changed since the offer, and no price check was started.",
    offer_unavailable: "no price check was started.",
  },
  search_esims: {
    ordering_paused: "eSIMs aren't on sale right now.",
    not_found: "no such eSIM for this user.",
  },
  manage_esim: {
    not_found: "no such eSIM for this user.",
  },
  get_price_match: {
    internal: "Fortrip could not retrieve the result of this price match.",
    not_found: "no such price match for this user.",
  },
  watch_price: {
    not_found: "no such offer, or no such price watch.",
  },
};

/** The tools that take an offerId: what they don't find is an offer (or, for
 *  `watch_price`, the watch to stop). */
const OFFER_TOOLS: ReadonlySet<ToolName> = new Set(["create_order", "request_price_match", "watch_price"]);

const CURSOR_WORDS: Record<string, string> = {
  expired: "has expired",
  mismatch: "is not this user's, or was changed",
  malformed: "is not one Fortrip gave",
};

/** What each rate limit counts. */
const RATE_LIMIT_WORDS: Record<string, string> = {
  hotels_search: "hotel searches",
  esims_search: "eSIM searches",
  esims_manage: "changes to eSIMs",
  hotels_offers: "calls for offers",
  hotels_read: "reads of a hotel's details",
  orders_read: "reads of orders",
  orders_create: "orders created",
  orders_cancel: "cancellations",
  orders_pay: "payments",
  price_match: "price-match requests and reads",
  price_watch: "price-watch calls",
  account: "reads of the user's coupons and points, and codes redeemed",
};

type DetailSchemas = typeof ERROR_DETAILS;
type Details<C extends ErrorCode> = z.output<Exclude<DetailSchemas[C], null>>;

type ItemCancel = { itemId: string; cancel: z.output<NonNullable<(typeof ERROR_DETAILS)["order_not_cancellable"]>>["cancel"] };

/** Whether every item listed is blocked, and by `blockedBy`: then what
 *  blocks the cancel asked for is said once, of all of them, and no item
 *  repeats it. */
function blockedAlike(items: readonly ItemCancel[], blockedBy: string | null): boolean {
  return items.every((i) => i.cancel.blockedBy !== null && i.cancel.blockedBy === blockedBy);
}

/** "Item itm_… can't be cancelled now: …", for the blocked items, those
 *  blocked alike on one line. An item's status is not in the error, so
 *  `order_status` says only that it is why. */
function blockedItemLines(items: readonly ItemCancel[], status: string): Ours[] {
  const alike = new Map<string, ItemCancel[]>();
  for (const i of items) {
    if (i.cancel.blockedBy === null) continue;
    alike.set(i.cancel.blockedBy, [...(alike.get(i.cancel.blockedBy) ?? []), i]);
  }
  return [...alike.values()].map((blocked) => {
    const byStatus = blocked[0]!.cancel.blockedBy === "order_status";
    const ids = blocked.map((i) => token("id", i.itemId));
    return ids.length === 1
      ? ours`Item ${ids[0]!} can't be cancelled now: ${byStatus ? ours`its status does not allow it` : blockerText(blocked[0]!.cancel, status)}.`
      : ours`Items ${joined(ids.slice(0, -1), ", ")} and ${ids.at(-1)!} can't be cancelled now: ${byStatus ? ours`their statuses do not allow it` : blockerText(blocked[0]!.cancel, status)}.`;
  });
}

/** Whether a listed item's own line already says what blocks the cancel
 *  asked for. An item blocked by its status says only that it is: when the
 *  order's status says more (read again later, email support), that is
 *  still said. */
function saidByItem(items: readonly ItemCancel[], blockedBy: string | null, status: string): boolean {
  if (blockedBy === "order_status" && statusSaysWhy(status)) return false;
  return items.some((i) => i.cancel.blockedBy !== null && i.cancel.blockedBy === blockedBy);
}

/** What the order's status says of the cancel (read again later, email
 *  support), where an item's line says only that its status blocks it and
 *  the line the error leads with (`head`) is not that already. */
function statusLines(items: readonly ItemCancel[], status: string, head: string | null): Ours[] {
  const byStatus = { blockedBy: "order_status", penalty: null, refund: null, returnsCoupon: null };
  return head !== "order_status" && statusSaysWhy(status) && items.some((i) => i.cancel.blockedBy === "order_status")
    ? [ours`What the order's status says: ${blockerText(byStatus, status)}.`]
    : [];
}

/** What cancelling `open` items in one call keeps, returns and does to the
 *  coupon, and the call; null when the order's status takes none, or when
 *  they don't add up. */
function togetherText(
  d: { orderId: string; status: string },
  open: readonly ItemCancel[],
  surface: RenderSurface,
): Ours | null {
  const penalty = sum(open.map((i) => i.cancel.penalty!));
  const refund = sum(open.map((i) => i.cancel.refund!));
  if (!penalty || !refund || !isCancelStatus(d.status)) return null;
  const call = cancelCall(d.orderId, d.status, penalty, surface, open.map((i) => i.itemId));
  // Each item's own answer is for cancelling it alone. The coupon comes back
  // with any that brings it back; two that don't may bring it back together.
  const coupon = open.map((i) => i.cancel.returnsCoupon).filter((c) => c !== null);
  // One item whose points aren't known leaves the sum unknown. When no item
  // says any, nothing here tells whether the order used some.
  const counts = open.map((i) => i.cancel.returnsPoints);
  const points = counts.filter((p) => p != null);
  const partly = counts.includes(undefined) && counts.some((p) => p !== undefined);
  const back = partly ? "unknown" : points.length ? points.reduce((total, p) => total + p, 0) : null;
  const returnsCoupon = coupon.includes(true) ? true : coupon.length === 1 ? false : null;
  // Free of charge for the item it is on, the coupon comes back once every
  // other item that uses it is cancelled too; a penalty uses it.
  const free = open.some((i) => i.cancel.returnsCoupon === false && Number(i.cancel.penalty!.amount) === 0);
  const notLost = free ? ours`cancelling ${open.length === 1 ? ours`this` : ours`these`} alone doesn't bring the coupon back` : null;
  const together = cancelFigures({ penalty, refund, returnsCoupon, notLost }, back, d.status);
  return coupon.length > 1 && !returnsCoupon
    ? ours`${together}; the coupon may not come back (only after the user's yes: ${call})`
    : ours`${together} (only after the user's yes: ${call})`;
}

/** The items that can be cancelled now, in one call: their penalties and
 *  refunds added up. Only of a paid order: an unpaid one is closed whole.
 *  Only when a listed item is blocked: every one of them is the set that
 *  was just refused. It is not what the user agreed to, so they are asked
 *  again. */
function openItemsLines(
  d: { orderId: string; status: string; items: readonly ItemCancel[] },
  surface: RenderSurface,
): Ours[] {
  const open = d.items.filter((i) => i.cancel.blockedBy === null && i.cancel.penalty && i.cancel.refund);
  const together = open.length < d.items.length ? togetherText(d, open, surface) : null;
  if (!together) return [];
  const one = open.length === 1;
  return [
    ours`${one ? ours`Item ${token("id", open[0]!.itemId)}` : ours`These items`} can be cancelled now: ${together}.`,
    ours`The user agreed to cancel another set: show them ${one ? ours`this item` : ours`these items`}, the penalty, the refund and any coupon or points, and ask again.`,
  ];
}

/** `cancellation_changed` for a cancel of some items: when each can still
 *  be cancelled, one line for them together and the cancel rule; otherwise
 *  what blocks which, and the rest offered as `order_not_cancellable` does. */
function itemsCancelLines(
  d: { orderId: string; status: string; items: readonly ItemCancel[] },
  surface: RenderSurface,
): Ours[] {
  const head = ours`Order ${token("id", d.orderId)} now reads ${code(d.status, ours`unknown`)}.`;
  if (d.items.some((i) => i.cancel.blockedBy !== null)) {
    return [head, ...statusLines(d.items, d.status, null), ...blockedItemLines(d.items, d.status), ...openItemsLines(d, surface)];
  }
  const together = togetherText(d, d.items, surface);
  if (!together) {
    return [head, ours`Read the order again before cancelling; its status does not support this command.`];
  }
  const these = d.items.length === 1 ? ours`this item` : ours`these items`;
  return [
    ours`${head} The Cancel line of ${these}:`,
    ours`Cancel ${these}: can cancel now: ${together}`,
    ours`The user's earlier yes no longer counts: ask again.`,
    own(cancelNextStep(surface)),
  ];
}

/** Stands for the changes of an offer when none of them can be read: the
 *  error always says at least one. */
const UNREAD_CHANGE = { field: "a change that can't be read" };

/** The details of an error as they came, without what they say of points that
 *  can't be read, as an answer's offers and orders go without theirs: it
 *  doesn't cost the error its text, which says what to ask the user next. */
function readableDetails(errorCode: unknown, d: Record<string, unknown>): Record<string, unknown> {
  if (errorCode === "cancellation_changed" || errorCode === "order_not_cancellable") {
    const read = <T>(v: T) => (isObject(v) && isObject(v.cancel) ? { ...v, cancel: readableCancel(v.cancel) } : v);
    return Array.isArray(d.items) ? { ...read(d), items: d.items.map(read) } : read(d);
  }
  if (errorCode !== "offer_changed" || !Array.isArray(d.changes)) return d;
  const changes = d.changes.filter((c) => !isObject(c) || c.field !== "points" || offerChange.safeParse(c).success);
  const noneRead = changes.length === 0 && d.changes.length > 0;
  return { ...d, offer: readableOffer(d.offer), changes: noneRead ? [UNREAD_CHANGE] : changes };
}

function readableError(envelope: unknown): unknown {
  if (!isObject(envelope) || !isObject(envelope.error) || !isObject(envelope.error.details)) return envelope;
  const { error } = envelope;
  return { ...envelope, error: { ...error, details: readableDetails(error.code, envelope.error.details) } };
}

/** One change of an offer. `less` is what comes off its price, before or now.
 *  Only what is paid is called the total: the price a coupon or points come
 *  off is not, nor is the one after the coupon when points come off too. */
function changeLine(c: OfferChange, less: { coupon: boolean; points: boolean }): Ours {
  const pair = (show: (v: never) => Ours) => ours`${show(c.previous as never)} → ${show(c.current as never)}`;
  const line = (): Ours => {
    switch (c.field) {
      case "total":
        return ours`- ${less.coupon || less.points ? ours`price ${BEFORE_DISCOUNTS}` : ours`total`}: ${pair(money)}`;
      case "coupon": {
        const word = couponWord((c.current ?? c.previous) as OfferCoupon | null);
        return ours`- ${less.points ? ours`with the ${word}, before points` : ours`total with the ${word}`}: ${pair((v: OfferCoupon | null) => (v ? money(v.total) : ours`no ${word} applies`))}`;
      }
      case "points":
        return ours`- total with the points: ${pair((v: OfferPoints | null) => (v ? money(v.total) : ours`no points apply`))}`;
      case "meals":
        return ours`- meals: ${pair(mealsText)}`;
      case "cancellation":
        return ours`- cancellation: ${pair(cancellationText)}`;
      case "confirmation":
        return ours`- confirmation: ${pair(confirmationText)}`;
      case "payAtProperty":
        return ours`- fees not in the total: ${pair(feesText)}`;
      default:
        return ours`- Change to ${code(c.field, ours`a term not recognized`)}: ${raw(c.previous)} → ${raw(c.current)}`;
    }
  };
  return c.worse === true ? ours`${line()} (worse)` : c.worse === false ? ours`${line()} (not worse)` : line();
}

function tooBroad(d: Details<"search_too_broad">, surface: RenderSurface): Ours[] {
  const locality =
    surface === "cli" ? "--locality <id>" : 'destination { kind: "locality", placeId: "<id>" }';
  const lines = [
    ours`${plural(d.matched, "hotel")} match.`,
    ours`Next: show the user these localities and ask which they prefer, unless their request already names one of them; then search again with ${locality} and the same text, filters, stay and sort.`,
    ...localitiesLines(d.localities, null, surface, true),
  ];
  // A locality over the pool is priced from its nearest hotels only; when it
  // is the area's center, a radius around the center prices nearly the same.
  const top = d.localities.items[0];
  if (top && top.localityTotal > d.poolLimit && d.center?.place?.placeId === top.place.placeId) {
    lines.push(
      ours`Or, to compare prices around ${theirs(top.place.name)}, the area's center: the same destination with ${surface === "cli" ? "--radius-meters" : "radiusMeters"} (up to ${LIMITS.radiusMetersMax}) prices the hotels nearest to it, up to ${num(d.poolLimit)}.`,
    );
  }
  return lines;
}

function ambiguous(d: Details<"destination_ambiguous">, surface: RenderSurface): Ours[] {
  const shown =
    d.candidatesTotal > d.candidates.length
      ? ours`${d.candidates.length} of ${d.candidatesTotal} shown`
      : ours`${d.candidatesTotal}`;
  const lines = [
    ours`Places named ${theirs(d.name)} in ${token("country", d.countryCode)} (${shown}). If what the user said, or what travellers usually mean by the name, makes clear which one they mean, search it with ${surface === "cli" ? "--place <id>" : 'destination { kind: "place", placeId: "<id>" }'}; otherwise ask the user which one first:`,
  ];
  for (const c of d.candidates) {
    const hotels =
      c.hotels.radiusMeters === null
        ? ours`${plural(c.hotels.count, "hotel")} in the area`
        : ours`${plural(c.hotels.count, "hotel")} within ${km(c.hotels.radiusMeters)}`;
    lines.push(
      joined(
        [
          ours`- Place: ${named(c.name, c.localName)} ${token("id", c.placeId)}`,
          ours`${code(c.kind, ours`kind not recognized`)} in ${joined([c.region && ours`${theirs(c.region.name)} ${token("id", c.region.placeId)}`, token("country", c.countryCode)], ", ")}`,
          c.population === null ? ours`population not recorded` : ours`population ${num(c.population)}`,
          hotels,
        ],
        " · ",
      ),
    );
  }
  if (d.nameAsText !== null) {
    lines.push(
      ours`Also: ${plural(d.nameAsText, "hotel")} have ${theirs(d.name)} in their name or address: it can also be searched as text.`,
    );
  }
  return lines;
}

function notFound(d: Details<"destination_not_found">, surface: RenderSurface): Ours[] {
  switch (d.reason) {
    case "no_match": {
      const m = d as Extract<typeof d, { reason: "no_match" }>;
      const none = ours`No place named ${theirs(m.name)} in ${token("country", m.countryCode)}. Names match exactly, accents and periods included: check the spelling, or try another name for the place.`;
      // Agents asked for a landmark by name fell back to the whole city.
      const near = ours`If the place is a landmark, a station, an address or a district and you know where it is, search near its coordinates: ${surface === "cli" ? "--point <lat,lng>" : 'destination { kind: "point", location: { lat, lng } }'}.`;
      return [
        m.nameAsText === null
          ? ours`${none} ${near}`
          : ours`${none} ${plural(m.nameAsText, "hotel")} have ${theirs(m.name)} in their name or address: it can be searched as text. ${near}`,
      ];
    }
    case "unknown_id":
      return [ours`No place has the id ${token("id", (d as { placeId: string }).placeId)}: use an id an earlier answer showed, exactly as shown.`];
    case "not_a_locality": {
      const n = d as Extract<typeof d, { reason: "not_a_locality" }>;
      const town =
        surface === "cli" ? ours`--place ${token("id", n.placeId)}` : ours`{ kind: "place", placeId: ${theirs(n.placeId)} }`;
      if (n.locality === null) {
        return [ours`Place ${token("id", n.placeId)} belongs to no locality: search ${town} for an 8 km circle around it.`];
      }
      const belongs = ours`Its hotels belong to the locality ${theirs(n.locality.name)} ${token("id", n.locality.placeId)}`;
      return [
        n.localityTotal === null
          ? ours`Place ${token("id", n.placeId)} is not a locality. ${belongs}.`
          : ours`Place ${token("id", n.placeId)} is not a locality. ${belongs} (${plural(n.localityTotal, "matching hotel")}).`,
        ours`Search ${surface === "cli" ? ours`--locality ${token("id", n.locality.placeId)}` : ours`{ kind: "locality", placeId: ${theirs(n.locality.placeId)} }`} for those, or ${town} for an 8 km circle around the town itself.`,
      ];
    }
    default:
      return [ours`Details: ${raw(d)}`];
  }
}

/** What happened in detail and what to do next, by code. */
function detailLines(e: KnownErrorBody, surface: RenderSurface, tokenPay: boolean, tool?: ToolName): Ours[] {
  // `id` is an order's id, or the placeholder for one.
  const getOrder = (id: Ours) => (surface === "cli" ? ours`\`fortrip orders get ${id}\`` : ours`get_order`);
  // The order to read and the call that reads it, the order named on both
  // surfaces: after "read" or "Read".
  const orderWith = (id: string) =>
    surface === "cli"
      ? ours`the order with \`fortrip orders get ${token("id", id)}\``
      : ours`order ${token("id", id)} with get_order`;
  switch (e.code) {
    case "invalid_request": {
      const issues = e.details.issues.map((i) => ours`- Field ${token("pointer", i.pointer)}: ${theirs(i.message)}`);
      // With no issue to show, the message is all there is to fix it by.
      return issues.length > 0 ? issues : [ours`- What was refused: ${theirs(e.message)}`];
    }
    case "cursor_invalid":
      return [
        ours`The cursor ${label(CURSOR_WORDS, e.details.reason, ours`can't be used`)}: start again from the first page, without a cursor.`,
      ];
    case "unauthenticated":
      return [
        surface === "cli"
          ? ours`The user signs in again through the browser. Never ask them to paste a token.`
          : ours`Ask the user to connect Fortrip again and sign in. Sign-in happens in the browser: never ask them to paste a token.`,
      ];
    case "not_found":
      if (tool === "watch_price" && e.pointer === "/stop") {
        const list = surface === "cli" ? ours`Run \`fortrip prices watch\`` : ours`Call watch_price with no arguments`;
        return [ours`${list} to see the user's price watches, and use the id of one of them.`];
      }
      return [
        tool !== undefined && OFFER_TOOLS.has(tool)
          ? ours`Use an offerId an earlier answer showed, exactly as shown. An offer made days ago may no longer be kept: get offers again.`
          : ours`Use an id an earlier answer showed, exactly as shown.`,
      ];
    case "offer_changed": {
      const create = surface === "cli" ? ours`\`fortrip orders create\`` : ours`create_order`;
      const has = (part: "coupon" | "points") => Boolean(e.details.offer?.[part]) || e.details.changes.some((c) => c.field === part);
      const less = { coupon: has("coupon"), points: has("points") };
      return [
        ours`Offer ${token("id", e.details.offerId)} changed:`,
        ...e.details.changes.filter((c) => c.field !== UNREAD_CHANGE.field).map((c) => changeLine(c, less)),
        ...(e.details.offer ? [ours`New offer:`, offerLine(e.details.offer)] : []),
        // A price-match request asks again on the new offer; nothing is ordered.
        tool === "request_price_match"
          ? surface === "cli"
            ? ours`Show the user these changes, then request the price match on the new offer: run \`fortrip hotels price-match\` with its offer id and the same flags.`
            : ours`Show the user these changes, then request the price match on the new offer: call request_price_match with its offerId and the same site, link and total seen.`
          : e.details.offer
            ? ours`Show the user these changes, then end your reply by asking them whether to order the new offer, and wait for their answer before ordering it.`
            : ours`Show the user these changes. This offer can't be ordered as it was: search again, let the user choose, then send ${create} again with every item, the new offer in this one's place.`,
        // Nothing was ordered, the call's other items included: the order
        // that follows a yes carries them all.
        ...(tool !== "request_price_match" && e.details.offer
          ? [ours`On their yes, send ${create} again with every item, the new offer in this one's place.`]
          : []),
      ];
    }
    case "offer_already_ordered":
      return [
        e.details.orderId === null
          ? ours`Another account's order has this offer. Search again and order a new offer.`
          : e.details.reference
            ? ours`Order ${token("id", e.details.orderId)} (reference ${token("id", e.details.reference)}) has this offer and is paid or being paid: read it with ${getOrder(token("id", e.details.orderId))}. For another booking, search again and order a new offer.`
            : ours`Order ${token("id", e.details.orderId)} has this offer and is paid or being paid: read it with ${getOrder(token("id", e.details.orderId))}. For another booking, search again and order a new offer.`,
      ];
    case "cancellation_changed":
      // A cancel of some items is answered for those items alone: never
      // with the order's own line, whose call would cancel every item.
      if (e.details.items.length) return itemsCancelLines(e.details, surface);
      // The figures are the order's own, as the error carries them, and the
      // cancel rule follows them as it follows an order's text. The line
      // between them says what the rule doesn't: the yes the user already
      // gave no longer counts. A blocked order has no figures: what blocks it
      // is said instead.
      return e.details.cancel.blockedBy === null
        ? [
            ours`Order ${token("id", e.details.orderId)} now reads ${code(e.details.status, ours`unknown`)}. Its Cancel line:`,
            cancelLine(e.details.cancel, e.details.orderId, surface, e.details.status),
            ours`The user's earlier yes no longer counts: ask again.`,
            own(cancelNextStep(surface)),
          ]
        : [
            ours`Order ${token("id", e.details.orderId)} can't be cancelled now: ${blockerText(e.details.cancel, e.details.status)}.`,
          ];
    case "order_not_cancellable":
      // What blocks the cancel asked for is said once: of all of it when
      // every item listed is blocked alike (or none is listed); otherwise
      // first, unless a listed item's own line says the same, then what
      // the order's status says where an item's line only names its
      // status, then item by item.
      if (!blockedAlike(e.details.items, e.details.cancel.blockedBy)) {
        return [
          ...(saidByItem(e.details.items, e.details.cancel.blockedBy, e.details.status)
            ? []
            : [ours`What blocks it: ${blockerText(e.details.cancel, e.details.status)}.`]),
          ...statusLines(e.details.items, e.details.status, e.details.cancel.blockedBy),
          ...blockedItemLines(e.details.items, e.details.status),
          ...openItemsLines(e.details, surface),
        ];
      }
      return [
        // Without items it lists every standing item: none means none stands.
        e.details.status === "partial" && e.details.cancel.blockedBy === "order_status" && !e.details.items.length
          ? ours`What blocks it: ${NOTHING_STANDS}.`
          : ours`What blocks it: ${blockerText(e.details.cancel, e.details.status)}.`,
      ];
    case "order_not_payable":
      return [
        ours`Order ${token("id", e.details.orderId)}, ${label(ORDER_STATUS_WORDS, e.details.status, ours`status not recognized`)}: read it with ${getOrder(token("id", e.details.orderId))}; this call charged nothing.`,
      ];
    case "esim_not_active":
      return [
        ours`eSIM ${token("id", e.details.itemId)}: ${label(ESIM_STATE_WORDS, e.details.state, ours`state not recognized`)}.`,
      ];
    case "payment_in_progress":
      return [ours`Order ${token("id", e.details.orderId)}: read it with ${getOrder(token("id", e.details.orderId))} in a few seconds.`];
    case "payment_total_mismatch": {
      const again =
        surface === "cli"
          ? ours`run the same \`fortrip orders pay ${token("id", e.details.orderId)}\` command again with \`--total ${token("amount", e.details.total.amount)}\``
          : ours`call pay_order again with it and the same token`;
      return [
        ours`The total sent is not the order's: order ${token("id", e.details.orderId)} totals ${money(e.details.total)}, and that has not changed. Confirm this total with the user, then ${again}.`,
      ];
    }
    case "payment_credential_invalid":
      return [
        ours`The token ${label(CREDENTIAL_INVALID_WORDS, e.details.reason, ours`was refused for a reason not recognized`)}: request a new one with the usage limits on the order's "Pay without the link" line. Nothing was charged.`,
      ];
    case "payment_method_unavailable": {
      const why = Object.hasOwn(PAYMENT_METHOD_UNAVAILABLE_WORDS, e.details.reason)
        ? label(PAYMENT_METHOD_UNAVAILABLE_WORDS, e.details.reason)
        : ours`This order takes no token now (reason ${code(e.details.reason, ours`not recognized`)}): the user pays by its payment link`;
      return [ours`${why}. Read ${orderWith(e.details.orderId)}. This call charged nothing.`];
    }
    case "payment_declined": {
      const read = ours`read ${orderWith(e.details.orderId)} and give its payment link.`;
      return [
        e.details.declineCode
          ? ours`Declined (${token("id", e.details.declineCode)}): the user pays by link instead: ${read}`
          : ours`The user pays by link instead: ${read}`,
      ];
    }
    case "payment_action_required":
      return [
        ours`The user pays by link instead: read ${orderWith(e.details.orderId)} and give its payment link.`,
      ];
    case "credit_unavailable": {
      const lines = [
        ours`${label(CREDIT_UNAVAILABLE_WORDS, e.details.reason, ours`The credit line refused it, for a reason not recognized`)}. Credit available: ${money(e.details.available)}.`,
      ];
      if (e.details.orderId !== null) {
        lines.push(
          ours`Order ${token("id", e.details.orderId)} was made and closed unbilled; it can't be paid or booked: to book the stay, get offers again and order a new offer.`,
        );
      }
      lines.push(
        ours`Tell the user. Never ask them for a card or a payment link: a merchant account's orders are billed only to its credit line.`,
      );
      return lines;
    }
    case "destination_ambiguous":
      return ambiguous(e.details, surface);
    case "destination_not_found":
      return notFound(e.details, surface);
    case "search_too_broad":
      return tooBroad(e.details, surface);
    case "stay_unsupported":
      return e.details.reason === "mixed_occupancy"
        ? [ours`Every room must have the same party: ask once per party, with each child's own age, then order the offers together.`]
        : e.details.reason === "max_nights"
          ? [
              ours`At most ${plural((e.details as { max: number }).max, "night")} per stay: ask the user whether to split it into consecutive stays. Get offers for each: one order can hold them all, paid once.`,
            ]
          : e.details.reason === "too_far_ahead"
            ? [
                ours`No hotel takes a check-in after ${token("date", (e.details as { latestCheckIn: string }).latestCheckIn)} yet, and many open their dates later than that. One more day opens each day: tell the user, and ask for other dates.`,
              ]
            : [ours`Details: ${raw(e.details)}`];
    case "stay_in_past":
      return [
        e.details.timeZone
          ? ours`Check-in ${token("date", e.details.checkIn)} is already past in ${token("timeZone", e.details.timeZone)}: ask the user for new dates.`
          : ours`Ask the user for new dates.`,
      ];
    case "offer_unavailable":
      return [
        ours`Offer ${token("id", e.details.offerId)}: ${label({ sold_out: "sold out", refused: "can no longer be booked" }, e.details.reason, ours`unavailable, for a reason not recognized`)}. Offers like it may be gone too: get offers again, or search again.`,
      ];
    case "currency_unavailable":
      return [
        ours`Tell the user, and ask whether to see USD prices.`,
      ];
    case "rate_limited": {
      const counts = label(RATE_LIMIT_WORDS, e.details.rateLimit, ours`calls of a kind not recognized`);
      // A limit per minute (`RATE_LIMITS`) is soon over; a daily one can take hours.
      return [
        (e.retryAfterSeconds ?? 0) > 120
          ? ours`The limit reached counts ${counts}: tell the user, and don't try again before then.`
          : ours`The limit reached counts ${counts}: wait, then retry once.`,
      ];
    }
    case "ordering_paused":
      // The wait is on the retry line, when there is one.
      return [
        ...(e.pointer ? [ours`Only that item can't be ordered now: others can be ordered without it.`] : []),
        waitLine(e.retryable, e.retryAfterSeconds) !== null
          ? ours`Tell the user, and try again later: no sooner than the retry line above says.`
          : ours`Tell the user, and try again later.`,
      ];
    case "service_unavailable":
      return [
        tokenPay && (tool === undefined || tool === "pay_order")
          ? ours`Retry once with the same details (a payment with the same token, never a new one); if it fails again, tell the user. When it was a payment, first read the order with ${getOrder(ours`<orderId>`)}, and say nothing about the money before that: the order shows whether the payment went through.`
          : ours`Retry once with the same details; if it fails again, tell the user.`,
      ];
    case "internal":
      return [ours`Tell the user; for help they email ${SUPPORT_EMAIL} with the request id below.`];
    case "client_outdated":
      return [];
    default:
      return [ours`Details: ${raw((e as { details?: unknown }).details)}`];
  }
}

/** The retry line of an error whose text says what to do next: only the
 *  wait, when the server gives one. Whether to retry is in the text itself. */
function waitLine(retryable: unknown, after: unknown): Ours | null {
  return retryable === true && typeof after === "number" ? ours`Retryable: retry after ${after} s.` : null;
}

/** The retry line of an error this build has no words for: all there is to
 *  say whether a retry can help. */
function retryLine(retryable: unknown, after: unknown): Ours {
  if (retryable === true) return waitLine(retryable, after) ?? ours`Retryable.`;
  return retryable === false ? ours`Not retryable.` : ours`Retryable: unknown.`;
}

/** The error envelope as text; `status` is the HTTP status, when known.
 *  `surface` names the next calls: tools (`mcp`, the default) or commands
 *  (`cli`). `options.tokenPay: false`, for a client not offered payment by
 *  token: no line names one. `options.tool`, the tool that answered the
 *  error, when known: a code some tools answer for another reason is then
 *  worded for that tool. */
export function renderError(
  envelope: unknown,
  status?: number,
  surface: RenderSurface = "mcp",
  options: { tokenPay?: boolean; tool?: ToolName; timeZone?: string | null } = {},
): string {
  return inTimeZone(options.timeZone, () => errorText(envelope, status, surface, options));
}

function errorText(
  envelope: unknown,
  status: number | undefined,
  surface: RenderSurface,
  options: { tokenPay?: boolean; tool?: ToolName },
): string {
  let known: KnownErrorBody | null = null;
  let body: Record<string, unknown> | null = null;
  try {
    const parsed = parseOpen(errorEnvelope, readableError(envelope)).error;
    body = parsed as Record<string, unknown>;
    if (Object.hasOwn(ERROR_CODES, parsed.code)) known = parsed as KnownErrorBody;
  } catch {
    if (isObject(envelope) && isObject(envelope.error)) body = envelope.error;
  }
  if (body === null) {
    const lines = [
      status === undefined
        ? ours`Error: the answer carried no readable error.`
        : ours`Error (HTTP ${status}): the answer carried no readable error.`,
      ours`Retryable: unknown.`,
    ];
    return lines.join("\n");
  }

  // The code as it came only when it reads as one. What happened is ours
  // for a code this build knows; otherwise it is the server's message, which
  // may quote the caller: one line, after our words.
  const name = typeof body.code === "string" ? code(body.code, ours`unknown`) : ours`unknown`;
  const head = status === undefined ? ours`Error ${name}` : ours`Error ${name} (HTTP ${status})`;
  const forTool = options.tool === undefined ? undefined : HAPPENED_BY_TOOL[options.tool]?.[body.code as ErrorCode];
  const happened =
    typeof body.code === "string" && Object.hasOwn(HAPPENED, body.code)
      ? own(forTool ?? HAPPENED[body.code as keyof typeof HAPPENED])
      : typeof body.message === "string"
        ? theirs(body.message)
        : null;
  const retry = known ? waitLine(body.retryable, body.retryAfterSeconds) : retryLine(body.retryable, body.retryAfterSeconds);
  const lines = [happened === null ? head : ours`${head}: ${happened}`];
  if (retry !== null) lines.push(retry);
  // An issue that names the error's own pointer says the field already.
  const listed = known?.code === "invalid_request" && known.details.issues.some((i) => i.pointer === body.pointer);
  if (typeof body.pointer === "string" && !listed) lines.push(ours`Field: ${token("pointer", body.pointer)}`);
  if (known) lines.push(...detailLines(known, surface, options.tokenPay !== false, options.tool));
  else if (body.details !== undefined) lines.push(ours`Details: ${raw(body.details)}`);
  // The CLI ends every error with its request id. Over MCP only the error
  // whose words ask for it does (an internal one): a tool's text holds what
  // the user's request needs, and `_meta` carries the envelope with its id.
  if (typeof body.requestId === "string" && (surface === "cli" || body.code === "internal")) {
    lines.push(ours`Request id: ${token("id", body.requestId)}`);
  }
  return lines.join("\n");
}
