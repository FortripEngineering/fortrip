import type { RoomType } from "../outputs/hotel.ts";
import { type HotelOffersResult, type Offer, type OffersRoomType, offerCoupon } from "../outputs/offer.ts";
import { LIMITS } from "../limits.ts";
import type { RenderSurface } from "../tools.ts";
import { label, money, named, num, party, plural, roomFacts, stayLine, when } from "./format.ts";
import { code, joined, type Ours, ours, own, theirs, token } from "./third-party.ts";

/* `get_hotel_offers` (spec §9), and the terms orders and errors share. */

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Under this a tool result fits the tool-result caps of the clients measured. */
export const BUDGET_CHARS = 48_000;

type Meals = Offer["meals"];
type Cancellation = Offer["cancellation"];
type PayAtProperty = Offer["payAtProperty"];
type Confirmation = Offer["confirmation"];

/*
 * Each unknown carries its own negation in place: the v1 output eval found
 * models turning an unknown into the fact around it ("room only", "paid on
 * arrival", "no such room") unless the text beside the data says otherwise.
 */
const MEALS_UNKNOWN = ours`meals not stated by the supplier — not known to be room only, may include breakfast; ask or check at booking`;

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

export function cancellationText(c: Cancellation): Ours {
  const unknown = ours`cancellation terms unknown`;
  if (c.status === "unknown") return unknown;
  const steps = joined(
    c.penalties.map(
      (p) => ours`${money(p.amount)} from ${p.startsAt === null ? "booking" : when(p.startsAt)}`,
    ),
    "; ",
  );
  if (c.status === "free") {
    const head =
      c.freeCancellationEndsAt === null
        ? ours`free cancellation until check-in`
        : ours`free cancellation until ${when(c.freeCancellationEndsAt)}`;
    return steps ? ours`${head}, then ${steps}` : head;
  }
  const head = label(PENALTY_STATUSES, c.status, unknown);
  return steps ? ours`${head}: ${steps}` : head;
}

const FEE_KINDS: Record<string, string> = {
  tax: "tax",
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

/** A room type's name and facts, for an offer's line and an order's room. */
export function roomTypeText(r: RoomType): Ours {
  return joined([r.name ? theirs(r.name.text) : ours`room name not listed`, ...roomFacts(r)], ", ");
}

/** "with coupon", and the coupon's name. */
function couponName(name: string): Ours {
  return ours`with coupon ${theirs(name)}`;
}

/** One offer on one line: "Offer", then its id. It names its room type's id
 *  after the room's facts. */
export function offerLine(o: Offer): Ours {
  return joined(
    [
      ours`Offer ${token("id", o.offerId)}`,
      ours`${plural(o.roomCount, "room")}: ${roomTypeText(o.roomType)}`,
      ours`room type ${token("id", o.roomTypeId)}`,
      ours`${money(o.total)} total (average ${money(o.perRoomNight)} per room-night)`,
      o.coupon ? ours`${money(o.coupon.total)} ${couponName(o.coupon.name)} (${money(o.coupon.discount)} off)` : "",
      mealsWithLabel(o.meals),
      cancellationText(o.cancellation),
      confirmationText(o.confirmation),
      feesText(o.payAtProperty),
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

function unknownTermLines(offers: readonly Offer[]): Ours[] {
  const n = offers.length;
  const mixed = (unknown: (o: Offer) => boolean) => {
    const k = offers.filter(unknown).length;
    return k > 0 && k < n ? k : null;
  };
  const meals = mixed((o) => breakfastUnknown(o.meals));
  const cancellation = mixed((o) => o.cancellation.status !== "free" && !Object.hasOwn(PENALTY_STATUSES, o.cancellation.status));
  return [
    meals !== null &&
      ours`Unknown: the meals of ${num(meals)} of these ${plural(n, "offer")}. A statement about the meals of every one of them (that none includes breakfast, that all are room only) is not known to be true: make it only about the offers that state their meals.`,
    cancellation !== null &&
      ours`Unknown: the cancellation terms of ${num(cancellation)} of these ${plural(n, "offer")}. A statement about the cancellation of every one of them (that none is free to cancel, that all are refundable) is not known to be true: make it only about the offers that state their terms.`,
  ].filter((line): line is Ours => line !== false);
}

const OMITTED: Record<string, string> = {
  byNationality: "restricted by nationality",
  byFilters: "removed by the filters",
  byRoomTypes: "of other room types than the ones named",
  dominated: "beaten by or the same as another offer for the same room",
  unreadable: "unreadable",
};

/** How `surface` names the per-hotel limit. */
function limitWords(surface: RenderSurface) {
  return surface === "cli" ? ({ limit: "--limit-per-hotel", sent: "given" } as const) : ({ limit: "limitPerHotel", sent: "sent" } as const);
}

/** Offers left out because the call's hotels share its offers: a call for
 *  the hotel alone shows them, with the limit the call gave when it gave
 *  one (`sent`): without it such a call takes the default again. A call for
 *  one hotel also lists every room type, where this call listed none
 *  (`roomTypes` is null). */
function callLimitText(o: Record<string, unknown>, sent: number | null, roomTypes: OffersRoomType[] | null, surface: RenderSurface): Ours | null {
  const n = o.byCallLimit;
  if (typeof n !== "number" || n <= 0) return null;
  const alone = sent === null ? ours`A call for this hotel alone` : ours`A call for this hotel alone with the same ${limitWords(surface).limit}`;
  const shows = ours`would show ${plural(n, "more offer")}: this call's offers are shared among its hotels`;
  return roomTypes === null ? ours`${alone} lists every room type with an offer and ${shows}` : ours`${alone} ${shows}`;
}

/**
 * Offers cut by the per-hotel limit exist: say so where they are missing,
 * by the limit that cut them. `sent` is the limit the call gave, or null:
 * then the default cut them, and no parameter is named as the caller's.
 * A limit already at the most there is shows no more: the offers exist all the same.
 * No line names a filter as a way to see more: a filter leaves out the
 * hotel's cheaper offers.
 * With the room type list (a call for one hotel) the list under the line
 * says how to get a room type's offers. Where the call priced several
 * hotels (`roomTypes` is null) the line says instead that a call for this
 * hotel alone lists every room type with an offer.
 */
function limitText(o: Record<string, unknown>, sent: number | null, roomTypes: OffersRoomType[] | null, surface: RenderSurface): Ours | null {
  const n = o.byLimit;
  if (typeof n !== "number" || n <= 0) return null;
  const listed = roomTypes !== null && roomTypes.length > 0;
  const cut = ours`${plural(n, "more offer")} not shown`;
  const exist = ours`may show them — don't conclude they don't exist`;
  const text = limitSentence(cut, exist, sent, listed, surface);
  return roomTypes === null ? ours`${text}. A call for this hotel alone also lists every room type with an offer` : text;
}

function limitSentence(cut: Ours, exist: Ours, sent: number | null, listed: boolean, surface: RenderSurface): Ours {
  const { limit, sent: was } = limitWords(surface);
  if (sent === null) {
    return listed
      ? ours`${cut}: no ${limit} was ${was}, so a hotel gets at most ${LIMITS.offersPerHotelDefault}; a ${limit} up to ${LIMITS.offersPerHotelMax} ${exist}`
      : ours`${cut}: no ${limit} was ${was}, so a hotel gets at most ${LIMITS.offersPerHotelDefault}; ${limit} up to ${LIMITS.offersPerHotelMax} in a call for this hotel alone ${exist}`;
  }
  if (sent >= LIMITS.offersPerHotelMax) {
    return ours`${cut}: over your ${limit} (${sent}), the most a hotel gets — don't conclude they don't exist`;
  }
  return ours`${cut}: over your ${limit} (${sent}); a higher ${limit}, up to ${LIMITS.offersPerHotelMax}, ${exist}`;
}

/** The room types to list for a hotel: none when the answer has no list
 *  (null) or an empty one. */
function roomTypesOf(entry: { roomTypes: OffersRoomType[] | null }): OffersRoomType[] | null {
  return entry.roomTypes !== null && entry.roomTypes.length > 0 ? entry.roomTypes : null;
}

/** How much of a room type list the text shows: its lines in full, without
 *  photos, or compact, and only the `keep` cheapest of them. */
type ListForm = { photos: boolean; compact: boolean; keep: number };
const FULL: ListForm = { photos: true, compact: false, keep: Infinity };

/**
 * The room types a call for one hotel found, after its offers. A line is
 * not an offer: its price is the lowest total quoted for the room type, and
 * nothing can be ordered from it, so no line says "Offer" and the heading
 * says so.
 * `hotelId` names the hotel when its lines stand apart from its offers.
 * `form` shortens the list when the whole result would be too long to read:
 * the lines leave out the room type's photos, then its facts, then the
 * dearest are not listed and a last line says how many, and that they
 * exist.
 */
function roomTypeLines(list: OffersRoomType[] | null, surface: RenderSurface, form: ListForm, hotelId?: string): Ours[] {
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
    ours`Room types with an offer for ${stay}: ${which} under the request's filters${shown}. Each price is the lowest total quoted for that room type, not an offer: nothing can be ordered from it. ${ending}`,
    ...kept.map((r) =>
      form.compact
        ? ours`- Room type ${token("id", r.roomTypeId)} · ${nameOf(r.roomType)} · from ${money(r.fromTotal)} total · ${plural(r.offerCount, "offer")}`
        : joined(
            [
              ours`- Room type ${token("id", r.roomTypeId)} · ${roomTypeText(r.roomType)} · from ${money(r.fromTotal)} total · ${plural(r.offerCount, "offer")}`,
              form.photos && r.photos?.length ? ours`photos: ${joined(r.photos.map((p) => token("url", p.url)), ", ")}` : false,
            ],
            " · ",
          ),
    ),
  ];
  if (kept.length < list.length) {
    lines.push(
      ours`- Not listed here: ${plural(list.length - kept.length, "more room type")} with an offer, the dearer ones. Room types not listed still exist and have offers — don't conclude they don't exist.`,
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
 * answer would not otherwise show, and a call without the filters returns
 * its offer. null when the answer already shows it, or has none.
 */
function cheaperWithoutFilters(entry: {
  fromTotal?: Offer["total"] | null;
  offers?: Offer[];
  roomTypes: OffersRoomType[] | null;
  omitted: { byFilters: number } | null;
}): Offer["total"] | null {
  const from = entry.fromTotal;
  if (!from || !entry.omitted || entry.omitted.byFilters <= 0) return null;
  const shown = [...(entry.offers ?? []).map((o) => o.total), ...(entry.roomTypes ?? []).map((r) => r.fromTotal)];
  return shown.every((m) => m.currency === from.currency && Number(from.amount) < Number(m.amount)) ? from : null;
}

const UNAVAILABLE: Record<string, string> = {
  sold_out: "sold out",
  no_matching_offers: "no offer matches the filters",
  nationality_restricted: "restricted by nationality",
  offers_unreadable: "offers unreadable",
  not_found: "hotel not found",
  temporarily_unavailable: "offers could not be fetched this time",
  stay_in_past: "check-in is already past",
};

/** Why a hotel has no offers. A hotel whose named room types had none says
 *  so, not that the filters left none. */
function unavailableReason(u: HotelOffersResult["unavailable"][number]): Ours {
  if (u.reason === "no_matching_offers" && u.omitted && u.omitted.byRoomTypes > 0) {
    return u.omitted.byFilters > 0 ? ours`no offer of the room types named under the filters` : ours`no offer of the room types named`;
  }
  return label(UNAVAILABLE, u.reason, ours`reason not recognized`);
}

/**
 * The text of an offers answer. `reserve` is what the caller adds after it
 * (the presentation hint on MCP). When the whole would not stay under
 * `BUDGET_CHARS`, the room type lists alone are shortened: every room type
 * without its photos, else on a compact line, else only the cheapest that
 * fit. The JSON is never shortened.
 */
export function renderOffers(r: HotelOffersResult, surface: RenderSurface = "mcp", reserve = 0): string {
  const fits = (form: ListForm) => {
    const text = offersText(r, surface, form);
    return text.length + reserve < BUDGET_CHARS ? text : null;
  };
  const longest = Math.max(0, ...r.hotels.map((h) => h.roomTypes?.length ?? 0), ...r.unavailable.map((u) => u.roomTypes?.length ?? 0));
  const compact = { photos: false, compact: true, keep: Infinity };
  const cheapest = (keep: number) => ({ ...compact, keep });
  const found = fits(FULL) ?? fits({ ...FULL, photos: false }) ?? fits(compact);
  if (found !== null) return found;
  // Fewer lines is shorter: the most that fit, or none when even that is too long.
  let [low, high] = [0, longest - 1];
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(cheapest(mid)) !== null) low = mid;
    else high = mid - 1;
  }
  return offersText(r, surface, cheapest(low));
}

/**
 * Offers as they came, a coupon that does not parse left out, so that it does
 * not cost the offers their text: its offer reads as one whose coupons
 * weren't read.
 */
export function readableOffers(value: unknown): unknown {
  if (!isObject(value) || !Array.isArray(value.hotels)) return value;
  const hotels = value.hotels.map((hotel: unknown) => {
    if (!isObject(hotel) || !Array.isArray(hotel.offers)) return hotel;
    const offers = hotel.offers.map((o: unknown) => {
      if (!isObject(o) || !("coupon" in o) || offerCoupon.nullable().safeParse(o.coupon).success) return o;
      const { coupon: _unread, ...read } = o;
      return read;
    });
    return { ...hotel, offers };
  });
  return { ...value, hotels };
}

function offersText(r: HotelOffersResult, surface: RenderSurface, form: ListForm): string {
  // One coupon is quoted on every offer it fits, and goes to one order.
  const coupons = r.hotels.some((h) => h.offers.some((o) => o.coupon));
  const charged = coupons ? ours`the amount charged before a coupon` : ours`the amount charged`;
  const lines: Ours[] = [
    ours`Live offers · ${stayLine(r.stay.checkIn, r.stay.checkOut)} · ${party(r.stay.rooms)}`,
    ours`total = the whole stay and every room, ${charged}; the average per room-night is that total divided by rooms and nights, for comparison only. Fees not in the total are in the property's currency, not converted. Times are UTC.`,
  ];
  if (coupons) {
    lines.push(
      ours`with coupon = what an order of that offer alone comes to with a coupon in the user's account, applied by itself when it is ordered. One coupon goes to one order, paid or not: across several orders, count it once. Show the user both totals.`,
    );
  }
  if (r.hotels.length === 0) {
    // Room types with an offer under an unavailable hotel's name, or its price without the filters: it is not that no hotel has offers.
    const listed = r.unavailable.some((u) => roomTypesOf(u) !== null || cheaperWithoutFilters(u) !== null);
    lines.push(ours``, listed ? ours`No offers to show for this request.` : ours`No hotel has offers for this stay.`);
  }
  for (const h of r.hotels) {
    lines.push(ours``, ours`Hotel: ${named(h.name, h.localName)} · ${token("id", h.hotelId)} · ${plural(h.offers.length, "offer")}`);
    h.offers.forEach((o, i) => lines.push(ours`${i + 1}. ${offerLine(o)}`));
    lines.push(...unknownTermLines(h.offers));
    const cheaper = cheaperWithoutFilters(h);
    if (cheaper) {
      // The cheaper offers can be of a room type the call did not name.
      const without = h.omitted.byRoomTypes > 0 ? ours`the filters and the room types named` : ours`the filters`;
      lines.push(
        ours`Cheaper without the filters: this hotel has offers from ${money(cheaper)} total for this stay — tell the user. That is a price, not an offer: call again without ${without} to get its offers.`,
      );
    }
    const omitted = omittedText(h.omitted);
    if (omitted) lines.push(ours`Not shown: ${omitted}.`);
    const callLimit = callLimitText(h.omitted, r.limitPerHotel, h.roomTypes, surface);
    if (callLimit) lines.push(ours`${callLimit}.`);
    const roomTypes = roomTypesOf(h);
    const limit = limitText(h.omitted, r.limitPerHotel, h.roomTypes, surface);
    if (limit) lines.push(ours`Limit: ${limit}.`);
    lines.push(...roomTypeLines(roomTypes, surface, form));
  }
  if (r.unavailable.length > 0) {
    lines.push(ours``, ours`Unavailable:`);
    for (const u of r.unavailable) {
      const hotel = u.name ? ours`${named(u.name, u.localName ?? null)} · ${token("id", u.hotelId)}` : token("id", u.hotelId);
      const why = ours`- Hotel ${hotel}: ${unavailableReason(u)}`;
      const roomTypes = roomTypesOf(u);
      const cheaper = cheaperWithoutFilters(u);
      const omitted =
        u.omitted &&
        joined(
          [
            omittedText(u.omitted),
            limitText(u.omitted, r.limitPerHotel, u.roomTypes, surface),
            cheaper !== null && ours`without the filters it has offers from ${money(cheaper)} total for this stay — tell the user`,
          ],
          "; ",
        );
      lines.push(omitted ? ours`${why} (${omitted})` : why, ...roomTypeLines(roomTypes, surface, form, u.hotelId));
    }
  }
  return lines.join("\n");
}
