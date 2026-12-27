import type { Money } from "../conventions/money.ts";
import { type HotelPriceWatch, type PriceWatch, type PriceWatches, type SharedPriceWatch, sharedPriceWatch } from "../outputs/price-watch.ts";
import type { RenderSurface } from "../tools.ts";
import { label, money, named, num, party, plural, stayLine, when } from "./format.ts";
import { cancellationHead, confirmationText, feesText, mealsWithLabel } from "./offers.ts";
import { BEFORE_DISCOUNTS } from "./points.ts";
import { isObject, withoutUnread } from "./readable.ts";
import { code, joined, type Ours, ours, theirs, token } from "./third-party.ts";

/*
 * Price watches, as `watch_price` answers them: what the call did, then the
 * watches the user has. Every line begins with Fortrip's words. A watch is
 * told by its type's own facts; one of a type this build does not know, by
 * what every watch has.
 */

const isHotel = (w: PriceWatch): w is HotelPriceWatch => w.type === "hotel";

/** What every watch has; null when one of an unknown type lacks some of it. */
function sharedOf(w: PriceWatch): SharedPriceWatch | null {
  if (isHotel(w)) return w;
  const shared = sharedPriceWatch.safeParse(w);
  return shared.success ? shared.data : null;
}

/** The id to stop it by, shown even when the rest can't be read. */
const watchId = (w: PriceWatch): Ours => {
  if (isHotel(w)) return token("id", w.watchId);
  const id = sharedPriceWatch.shape.watchId.safeParse(w.watchId);
  return id.success ? token("id", id.data) : ours`with no id shown`;
};

/** Why no watch was started, and what the user can do about it. */
const REFUSAL_WORDS: Record<string, string> = {
  too_late: "it starts today or within hours, or has started already, so there is no time left to wait for a lower price. If it has not started, ask the user whether to book now.",
  already_booked: "the user already has a booking that covers it: the same hotel, say, for all or some of the same dates.",
  no_email:
    "the user's Fortrip account has no verified email address, and a drop is told by email. Ask them to sign in at https://fortrip.ai, open their account from the picture at the top of the page, add an email address and verify it; then make this call again.",
  unsupported: "this offer's price can't be watched.",
};

/** What is watched, on one line. */
function aboutLine(w: PriceWatch): Ours {
  if (!isHotel(w)) {
    const shared = sharedOf(w);
    const type = ours`of type ${code(w.type, ours`not recognized`)}`;
    return shared ? ours`${theirs(shared.title)}, ${type}` : ours`something ${type}`;
  }
  const h = w.hotel;
  return joined(
    [
      ours`${named(h.name, h.localName)} ${token("id", h.hotelId)}`,
      stayLine(h.stay.checkIn, h.stay.checkOut),
      party(h.stay.rooms),
      ours`room ${h.roomType.name ? theirs(h.roomType.name.text) : ours`with no name listed`} ${token("id", h.roomTypeId)}`,
    ],
    " · ",
  );
}

/** "USD 383.83 before any coupon or points (USD 180.45 with those the user can
 *  use now)": a price that is compared, and what an order at it would be
 *  charged. */
const comparedPrice = (total: Money, afterDiscounts?: Money | null): Ours =>
  afterDiscounts
    ? ours`${money(total)} ${BEFORE_DISCOUNTS} (${money(afterDiscounts)} with those the user can use now)`
    : ours`${money(total)} ${BEFORE_DISCOUNTS}`;

/** The offer a lower price is compared with: its price, and its terms where
 *  this build knows them. What cancelling would cost is left out: it is of
 *  this price, and an order with a coupon or points is charged less. */
function seenText(w: PriceWatch, shared: SharedPriceWatch): Ours {
  const seen = ours`${comparedPrice(shared.seenTotal, shared.droppedTotal ? null : shared.afterDiscounts)}, as offered ${when(shared.seenAt)}`;
  if (!isHotel(w)) return seen;
  const { meals, cancellation, confirmation, payAtProperty } = w.hotel;
  return ours`${seen} (${joined([mealsWithLabel(meals), cancellationHead(cancellation), confirmationText(confirmation), feesText(payAtProperty)], "; ")})`;
}

/** The call that prices the same thing again, as `surface` makes it. A drop
 *  was found with the price of that moment: only live offers are booked. */
function offersCall(w: HotelPriceWatch, surface: RenderSurface): Ours {
  const { hotelId, stay, roomTypeId } = w.hotel;
  if (surface === "cli") {
    const rooms = stay.rooms.map((r) => ours`--room ${r.adults}${r.childrenAges.length ? ours`:${joined(r.childrenAges.map((age) => ours`${age}`), ",")}` : ""}`);
    return ours`run \`fortrip hotels offers --hotel ${token("id", hotelId)} --check-in ${token("date", stay.checkIn)} --check-out ${token("date", stay.checkOut)} ${joined(rooms, " ")} --room-type ${token("id", roomTypeId)} --currency ${token("currency", w.seenTotal.currency)}\``;
  }
  const rooms = stay.rooms.map((r) => ours`{ adults: ${r.adults}, childrenAges: [${joined(r.childrenAges.map((age) => ours`${age}`), ", ")}] }`);
  return ours`call get_hotel_offers { hotelIds: [${theirs(hotelId)}], stay: { checkIn: ${theirs(stay.checkIn)}, checkOut: ${theirs(stay.checkOut)}, rooms: [${joined(rooms, ", ")}] }, roomTypeIds: [${theirs(roomTypeId)}], currency: ${theirs(w.seenTotal.currency)} }`;
}

/** One of the user's watches, in the list. */
function listLines(w: PriceWatch, surface: RenderSurface): Ours[] {
  const shared = sharedOf(w);
  if (!shared) return [ours`- Watch ${watchId(w)}: ${aboutLine(w)}`];
  const { status, checkedAt, droppedTotal } = shared;
  if (status === "watching") {
    return [
      ours`- Watched, watch ${watchId(w)}: ${aboutLine(w)} · compared with ${seenText(w, shared)} · ${checkedAt === null ? ours`not looked at yet` : ours`last looked at ${when(checkedAt)}`}`,
    ];
  }
  if (status === "dropped" && droppedTotal !== null) {
    const live = ours`To book it, get its live offers first, since the price can have changed again`;
    return [
      ours`- Price dropped, watch ${watchId(w)}: ${aboutLine(w)} · ${comparedPrice(droppedTotal, shared.afterDiscounts)}, ${checkedAt === null ? ours`when Fortrip looked` : ours`on ${when(checkedAt)}`}, on terms no worse than before; it was ${seenText(w, shared)}. The watch has ended, and Fortrip emails the user about the drop.`,
      isHotel(w) ? ours`  ${live}: ${offersCall(w, surface)}.` : ours`  ${live}.`,
    ];
  }
  return [ours`- Not watched now, watch ${watchId(w)}: ${aboutLine(w)} · status ${code(status, ours`not recognized`)}`];
}

const watched = (r: PriceWatches): PriceWatch[] => r.watches.filter((w) => sharedOf(w)?.status === "watching");

const countLine = (r: PriceWatches): Ours => ours`${plural(watched(r).length, "price")} watched now, of at most ${num(r.limit)} at a time.`;

/** What happens from here, after a watch started or moved to a new offer. */
function nextLines(r: PriceWatches, w: PriceWatch, shared: SharedPriceWatch | null): Ours[] {
  const to = r.emailTo === null ? ours`the email address of their Fortrip account` : theirs(r.emailTo);
  const lower = shared === null ? ours`the price is clearly lower` : ours`that price is at least ${shared.dropPercent}% lower${isHotel(w) ? ours`, with and without the fees paid at the hotel,` : ours``}`;
  const terms = isHotel(w) ? ours`terms no worse than these and confirmed as fast or faster` : ours`terms no worse than these`;
  return [
    ours`Fortrip looks at the price once a day. When ${lower} on ${terms}, Fortrip emails the user once, at ${to}, and the watch ends. Tell the user this, and that nothing is held meanwhile.`,
    countLine(r),
  ];
}

function watchedLines(w: PriceWatch, shared: SharedPriceWatch | null): Ours[] {
  return [
    ours`Watched: ${aboutLine(w)}`,
    ...(shared ? [ours`Compared with: ${seenText(w, shared)}. The price can have changed since.`] : []),
  ];
}

/** The call that stops a watch, as `surface` makes it. */
const stopCall = (surface: RenderSurface): Ours =>
  surface === "cli" ? ours`run \`fortrip prices watch --stop\` with its id` : ours`call watch_price with its id as stop`;

function refusedLines(r: PriceWatches, surface: RenderSurface): Ours[] {
  if (r.reason === "limit") {
    return [
      // The two differ after the limit was lowered: watches there are go on.
      ours`No price watch started: the user has ${plural(watched(r).length, "price")} watched already, and there can be at most ${num(r.limit)} at a time. Ask the user which one to stop, ${stopCall(surface)}, then make this call again.`,
      ...watched(r).flatMap((w) => listLines(w, surface)),
    ];
  }
  const why = r.reason === null ? ours`the reason is not stated.` : label(REFUSAL_WORDS, r.reason, ours`the reason is not recognized.`);
  return [ours`No price watch started: ${why}`];
}

const stoppedLine = (w: PriceWatch): Ours =>
  sharedOf(w)?.status === "dropped"
    ? ours`Price watch ${watchId(w)} had ended already: the price dropped, and Fortrip emails the user about it.`
    : ours`Price watch ${watchId(w)} is stopped: Fortrip no longer looks at this price and sends no email about it.`;

function listedLines(r: PriceWatches, surface: RenderSurface): Ours[] {
  if (r.watches.length === 0) return [ours`No price watches: the user has none now, and no watched price dropped lately.`];
  return [ours`Price watches. ${countLine(r)}`, ...r.watches.flatMap((w) => listLines(w, surface))];
}

/** Price watches without the `afterDiscounts` that can't be read. */
export function readablePriceWatches(value: unknown): unknown {
  if (!isObject(value)) return value;
  const read = (watch: unknown) => (isObject(watch) ? withoutUnread(watch, { afterDiscounts: sharedPriceWatch.shape.afterDiscounts }) : watch);
  return { ...value, watch: read(value.watch), ...(Array.isArray(value.watches) && { watches: value.watches.map(read) }) };
}

export function renderPriceWatches(r: PriceWatches, surface: RenderSurface = "mcp"): string {
  const { watch } = r;
  let lines: Ours[];
  if (r.outcome === "listed") lines = listedLines(r, surface);
  else if (r.outcome === "refused") lines = refusedLines(r, surface);
  else if (watch !== null && r.outcome === "started") {
    const shared = sharedOf(watch);
    lines = [ours`Price watch ${watchId(watch)} started.`, ...watchedLines(watch, shared), ...nextLines(r, watch, shared)];
  } else if (watch !== null && r.outcome === "updated") {
    const shared = sharedOf(watch);
    lines = [
      ours`Price watch ${watchId(watch)} was already watching this: it now compares with this offer's price and terms.`,
      ...watchedLines(watch, shared),
      ...nextLines(r, watch, shared),
    ];
  } else if (watch !== null && r.outcome === "stopped") {
    lines = [stoppedLine(watch), ours`It watched: ${aboutLine(watch)}`, countLine(r)];
  } else {
    // An outcome this build does not know: the watches say how things stand.
    lines = [ours`What this call did is not recognized. The user's price watches as they are now:`, ...listedLines(r, surface)];
  }
  return lines.join("\n");
}
