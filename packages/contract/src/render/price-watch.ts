import type { HotelPriceWatch, PriceWatch, PriceWatches } from "../outputs/price-watch.ts";
import type { RenderSurface } from "../tools.ts";
import { label, money, named, num, party, plural, stayLine, when } from "./format.ts";
import { cancellationText, mealsWithLabel } from "./offers.ts";
import { code, joined, type Ours, ours, theirs, token } from "./third-party.ts";

/*
 * Price watches, as `watch_price` answers them: what the call did, then the
 * watches the user has. Every line begins with Fortrip's words. A watch is
 * told by its type's own facts; one of a type this build does not know, by
 * its title.
 */

const isHotel = (w: PriceWatch): w is HotelPriceWatch => w.type === "hotel";

/** Why no watch was started, and what the user can do about it. */
const REFUSAL_WORDS: Record<string, string> = {
  too_late: "it starts today or has started already, so there is no time left to wait for a lower price. Ask the user whether to book now.",
  already_booked: "the user has already booked this hotel for these dates.",
  no_email:
    "the user's Fortrip account has no verified email address, and a drop is told by email. Ask them to sign in at https://fortrip.ai, open their account from the picture at the top of the page, add an email address and verify it; then make this call again.",
  unsupported: "this offer's price can't be watched.",
};

/** What is watched, on one line. */
function aboutLine(w: PriceWatch): Ours {
  if (!isHotel(w)) return ours`${theirs(String(w.title))}, of type ${code(w.type, ours`not recognized`)}`;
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

/** The offer a lower price is compared with: its total and its terms. */
function seenText(w: HotelPriceWatch): Ours {
  return ours`${money(w.seenTotal)} in all, before a coupon, as offered ${when(w.seenAt)} (${mealsWithLabel(w.hotel.meals)}; ${cancellationText(w.hotel.cancellation)})`;
}

/** The call that prices the same thing again, as `surface` makes it. A drop
 *  was emailed with the price of that moment: only live offers are booked. */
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
  const id = token("id", String(w.watchId));
  if (!isHotel(w)) return [ours`- Watch ${id}: ${aboutLine(w)}`];
  if (w.status === "dropped" && w.droppedTotal !== null) {
    return [
      ours`- Price dropped, watch ${id}: ${aboutLine(w)} · ${money(w.droppedTotal)} in all, before a coupon, ${w.checkedAt === null ? ours`when Fortrip looked` : ours`on ${when(w.checkedAt)}`}, on terms no worse than before; it was ${seenText(w)}. The user was emailed, and the watch has ended.`,
      ours`  To book it, get its live offers first, since the price can have changed again: ${offersCall(w, surface)}.`,
    ];
  }
  return [
    ours`- Watched, watch ${id}: ${aboutLine(w)} · compared with ${seenText(w)} · ${w.checkedAt === null ? ours`not looked at yet` : ours`last looked at ${when(w.checkedAt)}`}`,
  ];
}

function countLine(r: PriceWatches): Ours {
  const watched = r.watches.filter((w) => w.status === "watching").length;
  return ours`${plural(watched, "price")} watched now, of at most ${num(r.limit)} at a time.`;
}

/** What happens from here, after a watch started or moved to a new offer. */
function nextLines(r: PriceWatches): Ours[] {
  const to = r.emailTo === null ? ours`the email address of their Fortrip account` : theirs(r.emailTo);
  return [
    ours`Fortrip looks at the price once a day. When it is at least ${r.dropPercent}% lower, on terms no worse than these, Fortrip emails the user once, at ${to}, and the watch ends. Tell the user this, and that nothing is held meanwhile.`,
    countLine(r),
  ];
}

function watchedLines(w: PriceWatch): Ours[] {
  return [
    ours`Watched: ${aboutLine(w)}`,
    ...(isHotel(w) ? [ours`Compared with: ${seenText(w)}. The price can have changed since.`] : []),
  ];
}

const listOf = (r: PriceWatches, surface: RenderSurface): Ours[] => r.watches.flatMap((w) => listLines(w, surface));

/** The call that stops a watch, as `surface` makes it. */
const stopCall = (surface: RenderSurface): Ours =>
  surface === "cli" ? ours`run \`fortrip prices watch --stop\` with its id` : ours`call watch_price with its id as stop`;

function refusedLines(r: PriceWatches, surface: RenderSurface): Ours[] {
  if (r.reason === "limit") {
    return [
      ours`No price watch started: ${plural(r.limit, "price")} are watched already, the most there can be at a time. Ask the user which one to stop, ${stopCall(surface)}, then make this call again.`,
      ...listOf(r, surface),
    ];
  }
  const why = r.reason === null ? ours`the reason is not stated.` : label(REFUSAL_WORDS, r.reason, ours`the reason is not recognized.`);
  return [ours`No price watch started: ${why}`];
}

function stoppedLine(w: PriceWatch): Ours {
  const id = token("id", String(w.watchId));
  return w.status === "dropped"
    ? ours`Price watch ${id} had ended already: the price dropped and the user was emailed.`
    : ours`Price watch ${id} is stopped: Fortrip no longer looks at this price and sends no email about it.`;
}

export function renderPriceWatches(r: PriceWatches, surface: RenderSurface = "mcp"): string {
  const { watch } = r;
  let lines: Ours[];
  if (r.outcome === "refused") lines = refusedLines(r, surface);
  else if (watch !== null && r.outcome === "started") {
    lines = [ours`Price watch ${token("id", String(watch.watchId))} started.`, ...watchedLines(watch), ...nextLines(r)];
  } else if (watch !== null && r.outcome === "updated") {
    lines = [
      ours`Price watch ${token("id", String(watch.watchId))} was on this already: it now goes by this offer's price and terms.`,
      ...watchedLines(watch),
      ...nextLines(r),
    ];
  } else if (watch !== null && r.outcome === "stopped") {
    lines = [stoppedLine(watch), ours`Stopped: ${aboutLine(watch)}`, countLine(r)];
  } else {
    // Listed, or an outcome this build does not know: the watches there are.
    lines =
      r.watches.length === 0
        ? [ours`No price watches: the user has none now, and no watched price dropped lately.`]
        : [ours`Price watches. ${countLine(r)}`, ...listOf(r, surface)];
  }
  return lines.join("\n");
}
