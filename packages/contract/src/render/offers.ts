import { z } from "zod";
import { countIsoDateDays } from "../dates.ts";
import { offersPerHotel } from "../inputs.ts";
import type { RoomType } from "../outputs/hotel.ts";
import { heldField } from "../outputs/held.ts";
import { type HotelOffersResult, type Offer, type OffersOnDates, type OffersRoomType, offerCoupon } from "../outputs/offer.ts";
import { offerPoints, pointsEarned } from "../outputs/points.ts";
import { LIMITS } from "../limits.ts";
import type { RenderSurface } from "../tools.ts";
import { hotelDeadline, label, money, named, num, party, partyOf, plural, roomFacts, stayLine } from "./format.ts";
import { BEFORE_DISCOUNTS, comeOffText, couponsOf, couponText, discounted, earningsOf, earnsText, pointsText, totalText, uncountedLines } from "./points.ts";
import { isObject, readOrNull, withoutUnread } from "./readable.ts";
import { code, joined, type Ours, ours, own, theirs, token } from "./third-party.ts";

/* `get_hotel_offers` (spec §9), and the terms orders and errors share. */

/** Under this a tool result fits the tool-result caps of the clients measured. */
export const BUDGET_CHARS = 48_000;

type Meals = Offer["meals"];
type Cancellation = Offer["cancellation"];
/** An offer's penalties are of money alone; an order's say the points too. */
type Penalty = Cancellation["penalties"][number] & { points?: number | null };
type PayAtProperty = Offer["payAtProperty"];
type Confirmation = Offer["confirmation"];

/*
 * Each unknown carries its own negation in place: the v1 output eval found
 * models turning an unknown into the fact around it ("room only", "paid on
 * arrival", "no such room") unless the text beside the data says otherwise.
 */
const MEALS_UNKNOWN = ours`meals not stated by the supplier: breakfast may or may not be included, so don't call it room only`;

/** What the rate includes to eat, without the rate's own label. */
export function mealsText(m: Meals): Ours {
  if (!m.known) return MEALS_UNKNOWN;
  if (m.included === null) return ours`meals not stated`;
  let base: Ours;
  if (m.allInclusive) {
    base = ours`all inclusive`;
  } else {
    // `unspecifiedMainMeals: null` means unstated, never none.
    const extra = m.unspecifiedMainMeals;
    const parts = m.included.map((meal) => code(meal, ours`a meal not recognized`));
    if (extra !== null && extra > 0) parts.push(ours`${plural(extra, "more main meal")} (not named)`);
    if (parts.length === 0 && extra === 0) return ours`room only`;
    base = parts.length > 0 ? joined(parts, " + ") : ours`no meals named`;
    if (extra === null) base = ours`${base}; other main meals not stated`;
  }
  return m.guestsCoveredPerRoom === null
    ? ours`${base}, guests covered not stated`
    : ours`${base} for ${plural(m.guestsCoveredPerRoom, "guest")} per room`;
}

/** Meals with the rate's own label, for offer and order lines. */
export function mealsWithLabel(m: Meals): Ours {
  const text = mealsText(m);
  return m.label ? ours`${text} (labelled ${theirs(m.label.text)})` : text;
}

/** The cancellation statuses that charge something, in our words. */
const PENALTY_STATUSES: Record<string, string> = { partial_penalty: "partial penalty now", non_refundable: "non-refundable" };

/** The terms without an amount: "free cancellation until 2026-11-12 16:00 UTC".
 *  With the hotel's zone, in its time too (`hotelDeadline`). */
export function cancellationHead(c: Cancellation, hotelZone: string | null = null): Ours {
  if (c.status === "free") return ours`free cancellation until ${c.freeCancellationEndsAt === null ? "check-in" : hotelDeadline(c.freeCancellationEndsAt, hotelZone)}`;
  const unknown = ours`cancellation terms unknown`;
  return c.status === "unknown" ? unknown : label(PENALTY_STATUSES, c.status, unknown);
}

/** "free cancellation until 2026-11-12 16:00 UTC, then cancelling costs
 *  USD 182.50", or "USD 182.50 and 4,500 points": an amount says that it is
 *  what cancelling costs, or it is read as the price. */
export function cancellationText(c: Omit<Cancellation, "penalties"> & { penalties: Penalty[] }, hotelZone: string | null = null): Ours {
  const head = cancellationHead(c, hotelZone);
  if (c.status === "unknown" || c.penalties.length === 0) return head;
  const amounts = joined(
    c.penalties.map(({ amount, points, startsAt }) => {
      const cost = points ? ours`${money(amount)} and ${pointsText(points)}` : money(amount);
      // The free time's end, just said, is where the first one starts.
      return startsAt !== null && startsAt === c.freeCancellationEndsAt ? cost : ours`${cost} from ${startsAt === null ? "booking" : hotelDeadline(startsAt, hotelZone)}`;
    }),
    "; ",
  );
  return ours`${head}${c.status === "free" ? ", then" : ":"} cancelling costs ${amounts}`;
}

const FEE_KINDS: Record<string, string> = {
  // Suppliers list some resort fees as taxes too.
  tax: "tax or fee",
  resort_fee: "resort fee",
  other: "other fee",
  unknown: "fee of a kind not stated",
};

export function feesText(p: PayAtProperty): Ours {
  const items = joined(
    p.items.map((i) => {
      const kind = label(FEE_KINDS, i.kind, ours`fee of a kind not stated`);
      return joined(
        [
          i.amount ? ours`${kind} ${money(i.amount)}` : ours`${kind}, amount not stated`,
          i.mandatory ? ours`mandatory` : ours`optional`,
        ],
        ", ",
      );
    }),
    "; ",
  );
  const listed = ours`fees not in the total: ${items}`;
  if (p.disclosure === "complete") {
    return items ? listed : ours`no fees at the property listed`;
  }
  const caveat =
    p.disclosure === "incomplete"
      ? ours`fees not fully disclosed (fees or amounts may be missing)`
      : ours`fees not in the total: disclosure ${code(p.disclosure, ours`not recognized`)}`;
  return items ? ours`${listed}; ${caveat}` : caveat;
}

export function confirmationText(c: Confirmation): Ours {
  if (c.mode === "instant") return ours`instant confirmation`;
  if (c.mode === "on_request") {
    return c.withinMinutes === null
      ? ours`confirmation on request`
      : ours`confirmation on request, within ${c.withinMinutes} min`;
  }
  if (c.mode === "unknown") return ours`confirmation mode unknown`;
  return ours`confirmation ${code(c.mode, ours`mode unknown`)}`;
}

/** The zone of a hotel's line, whose offers say "hotel time" alone; false when
 *  it isn't known. */
const zonePart = (hotelZone: string | null): Ours | false => hotelZone !== null && ours`time zone ${token("timeZone", hotelZone)}`;

/** A room type's name and facts, for an offer's line and an order's room. */
export function roomTypeText(r: RoomType): Ours {
  return joined([r.name ? theirs(r.name.text) : ours`room name not listed`, ...roomFacts(r)], ", ");
}

/** How an offer names its coupon and says what it earns, null when it
 *  doesn't: in full, or beside lines above its list. */
type OfferWords = { coupon: typeof couponText; earns: typeof earnsText | null; cancellation: typeof cancellationHead };
const ALONE: OfferWords = { coupon: couponText, earns: earnsText, cancellation: cancellationText };

/** What the offer costs. The average is of the price before a coupon and
 *  points: with either it is of a price nobody pays, and is left out. */
function priceText(o: Offer, coupon: typeof couponText): Ours {
  const less = discounted(o.total, o);
  return less ? totalText(less, coupon) : ours`${money(o.total)} total (average ${money(o.perRoomNight)} per room-night)`;
}

/** One offer on one line: "Offer", then its id. It names its room type's id
 *  after the room's facts. */
export function offerLine(o: Offer, hotelZone: string | null = null, words: OfferWords = ALONE): Ours {
  return joined(
    [
      ours`Offer ${token("id", o.offerId)}`,
      ours`${plural(o.roomCount, "room")}: ${roomTypeText(o.roomType)}`,
      ours`room type ${token("id", o.roomTypeId)}`,
      priceText(o, words.coupon),
      mealsWithLabel(o.meals),
      words.cancellation(o.cancellation, hotelZone),
      confirmationText(o.confirmation),
      feesText(o.payAtProperty),
      o.earns && words.earns && ours`earns ${words.earns(o.earns)}`,
    ],
    " · ",
  );
}

/*
 * An unknown on one offer is lost in a sentence about them all: models that
 * read each offer's unknown rightly still summed up "none of the five offers
 * includes breakfast" (6.0 output eval). So where some of a hotel's offers
 * state a term and some do not, a line under them says so. With every offer
 * unknown, or one offer alone, the offers' own lines already say it all.
 */
/** Whether the offer leaves open that it includes breakfast: its meals are
 *  not stated, or no breakfast is named and a main meal is left unnamed or
 *  unstated (`mealsText` then says "more main meal (not named)" or "other
 *  main meals not stated"). */
function breakfastUnknown(m: Meals): boolean {
  if (!m.known || m.included === null) return true;
  return !m.allInclusive && !m.included.includes("breakfast") && m.unspecifiedMainMeals !== 0;
}

/** What those lines mean, said once above a long list. */
const UNKNOWN_LEGEND = ours`Unknown under a hotel = some of its offers don't state that term: don't say of all its offers that they include breakfast, that none does, that all are room only, that none is free to cancel or that all are refundable.`;

/** `explained`: a line above the hotels says what these mean. */
function unknownTermLines(offers: readonly Offer[], explained: boolean): Ours[] {
  const n = offers.length;
  const mixed = (unknown: (o: Offer) => boolean) => {
    const k = offers.filter(unknown).length;
    return k > 0 && k < n ? k : null;
  };
  const meals = mixed((o) => breakfastUnknown(o.meals));
  const cancellation = mixed((o) => o.cancellation.status !== "free" && !Object.hasOwn(PENALTY_STATUSES, o.cancellation.status));
  const say = (what: Ours, meaning: Ours) => (explained ? ours`${what}.` : ours`${what}, so don't say of all of them that ${meaning}.`);
  return [
    meals !== null &&
      say(
        ours`Unknown: the meals of ${num(meals)} of these ${plural(n, "offer")}`,
        ours`they include breakfast, that none does or that all are room only`,
      ),
    cancellation !== null &&
      say(
        ours`Unknown: the cancellation terms of ${num(cancellation)} of these ${plural(n, "offer")}`,
        ours`none is free to cancel or that all are refundable`,
      ),
  ].filter((line): line is Ours => line !== false);
}

const OMITTED: Record<string, string> = {
  byNationality: "restricted by nationality",
  byFilters: "removed by the filters",
  byRoomTypes: "of other room types than the ones named",
  dominated: "no better than another offer for the same room",
  unreadable: "that couldn't be read",
};

/** How `surface` names the per-hotel limit. */
const limitName = (surface: RenderSurface): Ours => (surface === "cli" ? ours`--limit-per-hotel` : ours`limitPerHotel`);

/** What a guest asks for beside a low price. The service picks a hotel's
 *  offers to include the cheapest of each, and a call's filters are
 *  described by it, so a cut keeps them, or says that it could not. */
const ASKED_FOR: { words: Ours; has: (o: Offer, guests: number) => boolean }[] = [
  { words: ours`free to cancel`, has: (o) => o.cancellation.status === "free" },
  {
    words: ours`with breakfast`,
    has: ({ meals: m }, guests) =>
      (m.allInclusive === true || m.included?.includes("breakfast") === true) && (m.guestsCoveredPerRoom ?? guests) >= guests,
  },
];

/** What an order of the offer alone is charged. */
const paid = (o: Offer): number => Number((o.points ?? o.coupon ?? o).total.amount);

/** A hotel's offers cut to `keep`, one at least: the cheapest, the cheapest
 *  of each thing asked for (`guests` is how many a room has), then by price,
 *  shown in the order they came. They came by total, and a coupon with a
 *  minimum spend can make a dearer one the cheaper to pay. */
function cutTo(keep: number, offers: Offer[], guests: number): { shown: Offer[]; left: Offer[] } {
  const byPaid = offers.toSorted((a, b) => paid(a) - paid(b));
  const asked = ASKED_FOR.flatMap(({ has }) => byPaid.find((o) => has(o, guests)) ?? []);
  const kept = [...new Set([...byPaid.slice(0, 1), ...asked, ...byPaid])].slice(0, Math.max(1, keep));
  return { shown: offers.filter((o) => kept.includes(o)), left: offers.filter((o) => !kept.includes(o)) };
}

/** A hotel as the text shows it: the offers it shows, and those the text
 *  had no room for. */
type ShownHotel = OffersOnDates["hotels"][number] & ReturnType<typeof cutTo>;

/** Offers left out because the call's hotels share its offers, or its text:
 *  a call for the hotel alone shows them, with the limit the call gave when
 *  it gave one (`sent`): without it such a call takes the default again. It
 *  also lists every room type, where this call listed none (`roomTypes` is
 *  null). A call for one hotel leaves offers out only when its text is too
 *  long, and lists the room types under this line. What a guest asks for is
 *  named when only offers left out have it: "at least one", since those the
 *  service left out can have it too. */
function callLimitText(h: ShownHotel, guests: number, sent: number | null, surface: RenderSurface): Ours | null {
  const n = h.omitted.byCallLimit + h.left.length;
  if (n <= 0) return null;
  const lost = ASKED_FOR.filter(({ has }) => h.left.some((o) => has(o, guests)) && !h.shown.some((o) => has(o, guests)));
  const more = joined([plural(n, "more offer"), ...lost.map(({ words }) => (n === 1 ? words : ours`at least one ${words}`))], ", ");
  if (h.roomTypes !== null) return ours`Left out to fit: ${more}. Ask for them by room type, as below`;
  const alone = sent === null ? ours`A call for this hotel alone` : ours`A call for this hotel alone with the same ${limitName(surface)}`;
  return ours`${alone} lists every room type with an offer and would show ${more}: this call's offers are shared among its hotels`;
}

/**
 * Offers cut by the per-hotel limit exist: say so where they are missing,
 * by the limit that cut them. `sent` is the limit the call gave, or null:
 * then the default cut them, and the limit is not called the caller's.
 * A limit already at the most there is shows no more: the offers exist all the same.
 * No line names a filter as a way to see more: a filter leaves out the
 * hotel's cheaper offers.
 * With the room type list (a call for one hotel) the list under the line
 * says how to get a room type's offers. Where the call priced several
 * hotels (`roomTypes` is null) the line says instead that a call for this
 * hotel alone lists every room type with an offer, unless the hotel's text
 * has said so (`said`, by `callLimitText`).
 */
function limitText(o: Record<string, unknown>, sent: number | null, roomTypes: OffersRoomType[] | null, surface: RenderSurface, said = false): Ours | null {
  const n = o.byLimit;
  if (typeof n !== "number" || n <= 0) return null;
  const cut = ours`${plural(n, "more offer")} ${n === 1 ? ours`exists and isn't` : ours`exist and aren't`} shown`;
  const text = ours`${cut}: ${limitReason(sent, roomTypes !== null, surface)}`;
  return roomTypes === null && !said ? ours`${text}. A call for this hotel alone also lists every room type with an offer` : text;
}

function limitReason(sent: number | null, alone: boolean, surface: RenderSurface): Ours {
  const { offersPerHotelDefault: usual, offersPerHotelMax: most } = LIMITS;
  const limit = limitName(surface);
  if (sent === null) {
    const more = ours`a hotel gets ${usual} unless ${limit} asks for more, up to ${most}`;
    return alone ? more : ours`${more} in a call for this hotel alone`;
  }
  return sent >= most ? ours`a hotel gets ${most} at most` : ours`your ${limit} is ${sent}, and it can be up to ${most}`;
}

/** The room types to list for a hotel: none when the answer has no list
 *  (null) or an empty one. */
function roomTypesOf(entry: { roomTypes: OffersRoomType[] | null }): OffersRoomType[] | null {
  return entry.roomTypes !== null && entry.roomTypes.length > 0 ? entry.roomTypes : null;
}

/** What the text shows: each room type's photos, and its facts unless
 *  `compact`; `once`, above the hotels and not beside each offer, the
 *  coupons' names and what an unknown term means; what each offer earns; and
 *  only `keep` of a hotel's offers (`cutTo`) and its `keep` cheapest room
 *  types. */
type Form = { photos: boolean; compact: boolean; once: boolean; earns: boolean; keep: number };

/** What the text gives up while it is too long, in this order, before any
 *  offer or room type. A step need not make a given text shorter: when it
 *  does not fit, the next is tried. */
const FULL: Form = { photos: true, compact: false, once: false, earns: true, keep: Infinity };
const NO_PHOTOS: Form = { ...FULL, photos: false };
const COMPACT: Form = { ...NO_PHOTOS, compact: true };
const ONCE: Form = { ...COMPACT, once: true };
const NO_EARNINGS: Form = { ...ONCE, earns: false };

/**
 * The room types a call for one hotel found, after its offers. A line is
 * not an offer: its price is the lowest quoted for the room type, and
 * nothing can be ordered from it, so no line says "Offer" and the heading
 * says so. Nor is it a total, which is what an order is charged.
 * `hotelId` names the hotel when its lines stand apart from its offers.
 * `form` shortens the list when the whole result would be too long to read:
 * the lines leave out the room type's photos, then its facts, then the
 * dearest are not listed and a last line says how many, and that they
 * exist.
 */
function roomTypeLines(list: OffersRoomType[] | null, surface: RenderSurface, form: Form, hotelId?: string): Ours[] {
  if (!list) return [];
  const how =
    surface === "cli"
      ? ours`run this again with --room-type and the id of each room type wanted, up to ${LIMITS.offersRoomTypes}`
      : ours`call this hotel again with the ids of the room types wanted in roomTypeIds, up to ${LIMITS.offersRoomTypes}`;
  const stay = hotelId === undefined ? ours`this stay` : ours`this stay at hotel ${token("id", hotelId)}`;
  // An unavailable hotel shows no offer: its list is not "shown or not".
  const shown = hotelId === undefined ? ours`, shown or not` : ours``;
  const kept = list.slice(0, form.keep);
  const which = kept.length < list.length ? ours`the cheapest of them` : ours`all of them`;
  const getOffers = ours`To get a room type's offers, ${how}.`;
  const facts = ours`beds, size, occupancy and window, which its offers show`;
  const photosLeftOut = !form.photos && kept.some((r) => r.photos?.length);
  const leftOut = form.compact ? (photosLeftOut ? ours`${facts}, and its photos` : facts) : photosLeftOut ? ours`photos` : null;
  const ending = leftOut ? ours`This list is shortened to fit: each line leaves out the room type's ${leftOut}. ${getOffers}` : getOffers;
  const lines = [
    ours`Room types with an offer for ${stay}: ${which} under the request's filters${shown}. Each price is the lowest quoted for that room type and the whole stay, ${BEFORE_DISCOUNTS}. It is not an offer: nothing can be ordered from it. ${ending}`,
    ...kept.map((r) =>
      form.compact
        ? ours`- Room type ${token("id", r.roomTypeId)} · ${nameOf(r.roomType)} · from ${money(r.fromTotal)} · ${plural(r.offerCount, "offer")}`
        : joined(
            [
              ours`- Room type ${token("id", r.roomTypeId)} · ${roomTypeText(r.roomType)} · from ${money(r.fromTotal)} · ${plural(r.offerCount, "offer")}`,
              form.photos && r.photos?.length ? ours`photos: ${joined(r.photos.map((p) => token("url", p.url)), ", ")}` : false,
            ],
            " · ",
          ),
    ),
  ];
  if (kept.length < list.length) {
    const more = list.length - kept.length;
    lines.push(
      ours`- ${plural(more, "more room type")} with an offer, the dearer ${more === 1 ? ours`one, exists and isn't` : ours`ones, exist and aren't`} listed here.`,
    );
  }
  return lines;
}

/** A room type's name alone, for a compact list line. */
function nameOf(r: RoomType): Ours {
  return r.name ? theirs(r.name.text) : ours`room name not listed`;
}

function omittedText(o: Record<string, unknown>): Ours {
  return joined(
    Object.entries(OMITTED).map(([key, words]) => {
      const n = o[key];
      if (typeof n !== "number" || n <= 0) return false;
      const what = own(words);
      return key === "byRoomTypes" ? ours`${plural(n, "offer")} ${what}` : ours`${n} ${what}`;
    }),
    ", ",
  );
}

/**
 * The hotel's lowest total, when the request's filters left out every offer
 * that cheap: lower than each offer and each room type the answer has, which
 * are the cheapest that pass the filters. Then it is the one price the
 * answer would not otherwise show, and a call `WITHOUT_FILTERS` returns
 * its offer. null when the answer already shows it, or has none.
 */
function cheaperWithoutFilters(entry: {
  fromTotal: Offer["total"] | null;
  offers?: Offer[];
  roomTypes: OffersRoomType[] | null;
  omitted: { byFilters: number } | null;
}): Offer["total"] | null {
  const from = entry.fromTotal;
  if (!from || !entry.omitted || entry.omitted.byFilters <= 0) return null;
  const shown = [...(entry.offers ?? []).map((o) => o.total), ...(entry.roomTypes ?? []).map((r) => r.fromTotal)];
  return shown.every((m) => m.currency === from.currency && Number(from.amount) < Number(m.amount)) ? from : null;
}

/** The call that returns that offer. It can be of a room type the call didn't
 *  name, and the filters come first, so `byRoomTypes` doesn't tell. */
const WITHOUT_FILTERS = ours`without filters and without room types named`;

const UNAVAILABLE: Record<string, string> = {
  sold_out: "sold out",
  may_not_be_on_sale_yet: "nothing on sale now, maybe because the hotel hasn't opened dates this far ahead",
  no_matching_offers: "no offer matches the filters",
  nationality_restricted: "restricted by nationality",
  offers_unreadable: "its offers couldn't be read",
  not_found: "hotel not found",
  temporarily_unavailable: "offers could not be fetched this time",
  stay_in_past: "check-in is already past",
};

/** Why a hotel has no offers. A hotel whose named room types had none says
 *  so, not that the filters left none. */
function unavailableReason(u: OffersOnDates["unavailable"][number]): Ours {
  if (u.reason === "no_matching_offers" && u.omitted && u.omitted.byRoomTypes > 0) {
    return u.omitted.byFilters > 0 ? ours`no offer of the room types named under the filters` : ours`no offer of the room types named`;
  }
  return label(UNAVAILABLE, u.reason, ours`reason not recognized`);
}

/** Whether a hotel with no offers has some of room types the call didn't name,
 *  and no list of them that says so. */
const hasOtherRooms = (u: OffersOnDates["unavailable"][number]): boolean =>
  u.roomTypes === null && u.omitted !== null && u.omitted.byRoomTypes > 0;

function noOffers(unavailable: OffersOnDates["unavailable"], hotels: number, dates: Ours): Ours {
  // Other room types with an offer at an unavailable hotel, or its price without the filters: it is not that no hotel has offers.
  if (unavailable.some((u) => roomTypesOf(u) !== null || hasOtherRooms(u) || cheaperWithoutFilters(u) !== null)) return ours`No offers to show for this request.`;
  // Full is about these hotels: models took it for the place, and asked the user for other dates.
  const full = unavailable.some((u) => u.reason === "sold_out" || u.reason === "may_not_be_on_sale_yet");
  const asked = hotels === 1 ? ours`this hotel` : ours`these ${hotels} hotels`;
  // What couldn't be fetched may have offers.
  const where = unavailable.some((u) => u.reason === "temporarily_unavailable") ? ours`${asked} where they could be fetched` : asked;
  return joined([ours`No offers ${dates} at ${where}.`, full && ours`Other hotels may have rooms: get offers for more of the search's.`], " ");
}

/**
 * The text of an offers answer. `reserve` is what the caller adds after it
 * (the presentation hint on MCP). When the whole would not stay under
 * `BUDGET_CHARS`, it is shortened step by step, last to fewer offers and
 * room types of each hotel, as many as fit. A hotel always keeps one offer,
 * and an offer its price and terms. The JSON is never shortened.
 */
export function renderOffers(r: HotelOffersResult, surface: RenderSurface = "mcp", reserve = 0): string {
  if (r.dates.length !== 1) return severalDatesText(r, surface, reserve);
  const date = r.dates[0]!;
  const fits = (form: Form) => {
    const text = offersText(r, surface, form);
    return text.length + reserve < BUDGET_CHARS ? text : null;
  };
  const only = (keep: number) => ({ ...NO_EARNINGS, keep });
  for (const form of [FULL, NO_PHOTOS, COMPACT, ONCE, NO_EARNINGS]) {
    const text = fits(form);
    if (text !== null) return text;
  }
  // Fewer lines is shorter: the most that fit.
  const longest = Math.max(...date.hotels.map((h) => h.offers.length), ...[...date.hotels, ...date.unavailable].map((h) => h.roomTypes?.length ?? 0));
  let [low, high] = [0, longest - 1];
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(only(mid)) !== null) low = mid;
    else high = mid - 1;
  }
  return offersText(r, surface, only(low));
}

/** What gets more than `limit` offers of a hotel on each of several dates,
 *  null when nothing does. Fewer stays do where the text was `cut` or the
 *  call's `stays` share its offers, and fewer dates alone may not when it has
 *  several `hotels`: they can all have their offers on one. A stay that has
 *  the limit it was asked for (`sent`, or the default one) needs a higher one. */
function moreOffers(limit: number, cut: boolean, sent: number | null, stays: number, hotels: number, surface: RenderSurface): Ours | null {
  const name = limitName(surface);
  const fewer = hotels > 1 ? ours`send fewer hotels or dates` : ours`send fewer dates`;
  if (cut || limit < (sent ?? LIMITS.offersPerDateDefault)) return fewer;
  const most = offersPerHotel(LIMITS.offersPerHotelMax, stays, true);
  if (limit < most) return ours`send ${name}, up to ${most}`;
  return limit < LIMITS.offersPerHotelMax ? ours`${fewer} with a higher ${name}` : null;
}

/** Compare whole stays before discounts. Cancellation costs depend on what the order pays. */
function severalDatesText(r: HotelOffersResult, surface: RenderSurface, reserve: number): string {
  const priced = r.dates.flatMap((d) => d.hotels);
  const allUnavailable = r.dates.flatMap((d) => d.unavailable);
  const groups = new Map<string, { title: Ours; timeZone: string | null; dates: { line: Ours; offers: Offer[] }[] }>();
  // A hotel first seen without a room takes its place when it first has one.
  for (const h of [...priced, ...allUnavailable]) {
    if (groups.has(h.hotelId)) continue;
    const hotel = h.name ? ours`${named(h.name, h.localName)} · ${token("id", h.hotelId)}` : token("id", h.hotelId);
    const timeZone = "timeZone" in h ? h.timeZone : null;
    groups.set(h.hotelId, { title: joined([ours`Hotel: ${hotel}`, zonePart(timeZone)], " · "), timeZone, dates: [] });
  }
  for (const { checkIn, checkOut, hotels, unavailable } of r.dates) {
    const date = ours`${token("date", checkIn)} → ${token("date", checkOut)} · ${plural(countIsoDateDays(checkIn, checkOut), "night")}`;
    for (const h of hotels) {
      const cheaper = cheaperWithoutFilters(h);
      const line = cheaper ? ours`${date}: from ${money(cheaper)} ${WITHOUT_FILTERS}` : date;
      const offers = h.offers.map((o) => ({ ...o, coupon: null, points: null, earns: null }));
      groups.get(h.hotelId)!.dates.push({ line, offers });
    }
    for (const u of unavailable) {
      const why = ours`${date}: no offers, ${unavailableReason(u)}`;
      const cheaper = cheaperWithoutFilters(u);
      const lowest = cheaper
        ? ours`from ${money(cheaper)} ${WITHOUT_FILTERS}`
        : hasOtherRooms(u) && u.fromTotal && ours`other rooms from ${money(u.fromTotal)}`;
      groups.get(u.hotelId)!.dates.push({ line: joined([why, lowest], "; "), offers: [] });
    }
  }

  const guests = Math.max(...r.rooms.map((room) => room.adults + room.childrenAges.length));
  const words = { ...ALONE, cancellation: cancellationHead };
  const who = r.rooms.length === 1 ? ours`1 room, ${partyOf(r.rooms[0]!)}` : party(r.rooms);
  const longest = Math.max(...priced.map((h) => h.offers.length));
  function compare(once: boolean, keep: number): string {
    const header = [
      ours`Live offers · ${plural(r.dates.length, "date")} · ${who}`,
      ours`total = the whole stay and every room, before any coupon and points: what those take off depends on what is ordered together. Fees not in the total may be charged in the property's own currency. What cancelling costs isn't given here: offers for one date alone have it.`,
    ];
    if (priced.length === 0) {
      header.push(noOffers(allUnavailable, groups.size, ours`on these dates`));
    } else {
      const roomType = surface === "cli" ? ours`--room-type` : ours`roomTypeIds`;
      const cut = keep < longest;
      const limit = cut ? keep : offersPerHotel(r.limitPerHotel ?? undefined, priced.length, true);
      const more = moreOffers(limit, cut, r.limitPerHotel, priced.length, groups.size, surface);
      header.push(
        ours`Rooms can differ from one date to the next. To compare one room on every date, send its id in ${roomType}, for one hotel.`,
        joined([ours`Up to ${plural(limit, "offer")} of a hotel for each date.`, more && ours`For more, ${more}.`], " "),
      );
    }
    const lines: Ours[] = [];
    let legend = false;
    for (const { title, timeZone, dates } of groups.values()) {
      lines.push(ours``, title);
      for (const { line, offers } of dates) {
        lines.push(line);
        if (!offers.length) continue;
        const { shown } = cutTo(keep, offers, guests);
        shown.forEach((o, i) => lines.push(ours`${i + 1}. ${offerLine(o, timeZone, words)}`));
        const unknown = unknownTermLines(shown, once);
        if (once && unknown.length) legend = true;
        lines.push(...unknown);
      }
    }
    return [...header, ...(legend ? [UNKNOWN_LEGEND] : []), ...lines].join("\n");
  }
  let text = compare(false, Infinity);
  for (let keep = longest; text.length + reserve >= BUDGET_CHARS && keep >= 1; keep--) {
    text = compare(true, keep);
  }
  return text;
}

/** What an offer, a hotel's or an eSIM's, can do without: each reads as not
 *  read when it does not parse. So do points in another currency than the
 *  offer's price: they come off no such price. */
const OPTIONAL_PARTS = { coupon: offerCoupon.nullable(), points: offerPoints.nullable(), earns: pointsEarned.nullable() };

/** An offer as it came, without the optional parts that can't be read, so
 *  that those do not cost it its text. */
export const readableOffer = (offer: unknown): unknown =>
  isObject(offer) ? readableDiscounts(offer, offer.total ?? offer.price) : offer;

/** The same for anything with the parts of an offer whose price is `price`. */
export function readableDiscounts(value: Record<string, unknown>, price: unknown): Record<string, unknown> {
  const currency = isObject(price) ? price.currency : null;
  const inCurrency = OPTIONAL_PARTS.points.refine((p) => p === null || (p.off.currency === currency && p.total.currency === currency));
  return withoutUnread(value, { ...OPTIONAL_PARTS, points: inCurrency });
}

/** Hotels' offers as they came, each read by `readableOffer`. A hotel whose
 *  time zone was not sent reads as one whose zone isn't known. */
export function readableOffers(value: unknown): unknown {
  if (!isObject(value) || !Array.isArray(value.dates)) return value;
  const dates = value.dates.map((date: unknown) => {
    if (!isObject(date) || !Array.isArray(date.hotels)) return date;
    const hotels = date.hotels.map((hotel: unknown) => {
      if (!isObject(hotel) || !Array.isArray(hotel.offers)) return hotel;
      return { ...hotel, timeZone: readOrNull(hotel.timeZone, z.string()), offers: hotel.offers.map(readableOffer) };
    });
    return { ...date, hotels };
  });
  return { ...withoutUnread(value, { held: heldField }), dates };
}

function offersText(r: HotelOffersResult, surface: RenderSurface, form: Form): string {
  const date = r.dates[0]!;
  const guests = Math.max(...r.rooms.map((room) => room.adults + room.childrenAges.length));
  const hotels = date.hotels.map((h) => ({ ...h, ...cutTo(form.keep, h.offers, guests) }));
  const offers = hotels.flatMap((h) => h.shown);
  const less = offers.flatMap((o) => discounted(o.total, o) ?? []);
  const comeOff = comeOffText(less, offers.length);
  const averages = less.length === 0 || less.length < offers.length;
  const above = form.once ? couponsOf(offers) : { legend: [], text: couponText };
  const earnings = earningsOf(offers);
  const words: OfferWords = { ...ALONE, coupon: above.text, earns: form.earns ? earnings.text : null };
  const charged = comeOff ? ours`what an order of that offer alone is charged` : ours`the amount charged`;
  const average = averages
    ? ours`; the average per room-night is that total divided by rooms and nights, for comparison only`
    : ours``;
  const lines: Ours[] = [
    ours`Live offers · ${stayLine(date.checkIn, date.checkOut)} · ${party(r.rooms)}`,
    ours`total = the whole stay and every room, ${charged}${average}. Fees not in the total may be charged in the property's own currency.`,
  ];
  if (comeOff) lines.push(comeOff);
  lines.push(...uncountedLines(r.held));
  lines.push(...above.legend);
  if (form.earns) lines.push(...earnings.legend);
  else if (offers.some((o) => o.earns)) lines.push(ours`Left out to fit: the points each booking earns.`);
  if (form.once && hotels.some((h) => unknownTermLines(h.shown, true).length > 0)) lines.push(UNKNOWN_LEGEND);
  if (hotels.length === 0) lines.push(ours``, noOffers(date.unavailable, date.unavailable.length, ours`for this stay`));
  for (const h of hotels) {
    lines.push(ours``, joined([ours`Hotel: ${named(h.name, h.localName)}`, token("id", h.hotelId), plural(h.shown.length, "offer"), zonePart(h.timeZone)], " · "));
    h.shown.forEach((o, i) => lines.push(ours`${i + 1}. ${offerLine(o, h.timeZone, words)}`));
    lines.push(...unknownTermLines(h.shown, form.once));
    const cheaper = cheaperWithoutFilters(h);
    if (cheaper) {
      lines.push(
        ours`Cheaper without the filters: this hotel has offers from ${money(cheaper)} for this stay, ${BEFORE_DISCOUNTS} — tell the user. That is a price, not an offer: call again ${WITHOUT_FILTERS} to get its offers.`,
      );
    }
    const omitted = omittedText(h.omitted);
    if (omitted) lines.push(ours`Not shown: ${omitted}.`);
    const callLimit = callLimitText(h, guests, r.limitPerHotel, surface);
    if (callLimit) lines.push(ours`${callLimit}.`);
    const roomTypes = roomTypesOf(h);
    const limit = limitText(h.omitted, r.limitPerHotel, h.roomTypes, surface, callLimit !== null);
    if (limit) lines.push(ours`Limit: ${limit}.`);
    lines.push(...roomTypeLines(roomTypes, surface, form));
  }
  if (date.unavailable.length > 0) {
    lines.push(ours``, ours`Unavailable:`);
    for (const u of date.unavailable) {
      const hotel = u.name ? ours`${named(u.name, u.localName)} · ${token("id", u.hotelId)}` : token("id", u.hotelId);
      const why = ours`- Hotel ${hotel}: ${unavailableReason(u)}`;
      const roomTypes = roomTypesOf(u);
      const cheaper = cheaperWithoutFilters(u);
      const omitted =
        u.omitted &&
        joined(
          [
            omittedText(u.omitted),
            limitText(u.omitted, r.limitPerHotel, u.roomTypes, surface),
            cheaper !== null && ours`${WITHOUT_FILTERS} it has offers from ${money(cheaper)} for this stay, ${BEFORE_DISCOUNTS} — tell the user`,
          ],
          "; ",
        );
      lines.push(omitted ? ours`${why} (${omitted})` : why, ...roomTypeLines(roomTypes, surface, form, u.hotelId));
    }
  }
  return lines.join("\n");
}
