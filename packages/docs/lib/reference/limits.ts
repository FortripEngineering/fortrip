import { type LIMITS, RATE_LIMITS, type RateLimitName, type ToolName } from "@fortrip/agent-contract";

type Limits = typeof LIMITS;

const n = (value: number) => value.toLocaleString("en-US");

/** Each contract limit as a table row: what it limits, its value, and where
 *  it applies; `null` for a limit shown in another's row. Keyed by limit, so
 *  a limit the contract gains fails the typecheck until it has a place. */
const ROWS: Record<keyof Limits, ((l: Limits) => [string, string, string]) | null> = {
  orderItems: (l) => ["Items per order", `1–${l.orderItems}`, "Counts each unit ordered."],
  esimCountries: (l) => ["Countries per eSIM search", `1–${l.esimCountries}`, "Distinct two-letter country codes."],
  esimDays: (l) => ["Days per eSIM search", `1–${l.esimDays}`, "Minimum length of the plan, when given."],
  rooms: (l) => ["Rooms", `1–${l.rooms}`, "Per search, offers call or hotel item of an order."],
  adultsPerRoom: (l) => ["Adults per room", `1–${l.adultsPerRoom}`, "Per room."],
  childrenPerRoom: (l) => [
    "Children per room",
    `0–${l.childrenPerRoom}`,
    "Per room, each with an age.",
  ],
  childAgeMax: (l) => ["Child age", `0–${l.childAgeMax}`, "Years, at check-in."],
  nights: (l) => [
    "Nights per stay",
    String(l.nights),
    "Search, offers and orders answer `stay_unsupported` (`max_nights`) for a longer stay.",
  ],
  offersHotels: (l) => [
    "Hotels per offers call",
    `1–${l.offersHotels}`,
    "`hotelIds` in one offers request.",
  ],
  offersDates: (l) => [
    "Dates per offers call",
    `1–${l.offersDates}`,
    "`dates` in one offers request, each a check-in and a check-out.",
  ],
  offersStays: (l) => [
    "Stays per offers call",
    String(l.offersStays),
    "Hotels times dates: each hotel on each date is one stay.",
  ],
  offersRoomTypes: (l) => [
    "Room types per offers call",
    String(l.offersRoomTypes),
    "`roomTypeIds` in one offers request, which then names one hotel.",
  ],
  offersPerHotelDefault: (l) => [
    "Offers per hotel on each date",
    `1–${l.offersPerHotelMax}, default ${l.offersPerHotelDefault} for one date, ${l.offersPerDateDefault} for several`,
    "`limitPerHotel`. A hotel gets fewer when the call's total is reached.",
  ],
  offersPerDateDefault: null,
  offersPerHotelMax: null,
  offersPerCallDefault: (l) => [
    "Offers per call",
    `${l.offersPerCallDefault}, up to ${l.offersPerCallMax}`,
    "See [the offers budget](#offers-budget).",
  ],
  offersPerCallMax: null,
  pageSizeDefault: (l) => [
    "Page size",
    `1–${l.pageSizeMax}, default ${l.pageSizeDefault}`,
    `\`limit\`: hotels per search page. Orders per list page: 1–${l.ordersPageSizeMax}, default ${l.pageSizeDefault}.`,
  ],
  pageSizeMax: null,
  ordersPageSizeMax: null,
  textLength: (l) => ["Search text", `1–${l.textLength} characters`, "`text` in a search."],
  noteLength: (l) => ["Assistant note", `${n(l.noteLength)} characters`, "Fortrip keeps the start of a longer `note` and still answers the call."],
  radiusMetersMax: (l) => [
    "Search radius",
    `1–${n(l.radiusMetersMax)} m, default ${n(l.radiusMetersDefault)} m`,
    "`radiusMeters`. The default applies to towns, neighbourhoods, small islands and points; a whole area has no radius unless one is given.",
  ],
  radiusMetersDefault: null,
  amenityFilters: (l) => [
    "Amenity filters",
    `up to ${l.amenityFilters}`,
    "`filters.amenities` in a search.",
  ],
  guestName: (l) => [
    "Guest name",
    `${l.guestName} characters`,
    "Each first or last name, in Latin letters.",
  ],
  contactName: (l) => [
    "Contact name",
    `${l.contactName} characters`,
    "`contact.name` of an order.",
  ],
  contactPhoneMin: (l) => [
    "Contact phone",
    `${l.contactPhoneMin}–${l.contactPhoneMax} characters`,
    "`contact.phone`, with its country code.",
  ],
  contactPhoneMax: null,
  specialRequests: (l) => [
    "Special requests",
    `${l.specialRequests} characters`,
    "In English; the hotel doesn't guarantee them.",
  ],
  couponCode: (l) => [
    "Redeem code",
    `${l.couponCode} characters`,
    "Optional; without one, the best coupon in the user's account applies.",
  ],
  poolLimit: (l) => [
    "Hotels priced for a price sort or filter",
    n(l.poolLimit),
    "Over an area or text with more matches, the search answers `search_too_broad`.",
  ],
  candidatesShown: (l) => [
    "Candidates shown",
    String(l.candidatesShown),
    "Places listed by `destination_ambiguous`.",
  ],
  candidatesCounted: (l) => [
    "Candidates counted",
    `up to ${l.candidatesCounted}`,
    "`candidatesTotal` of `destination_ambiguous`.",
  ],
  localitiesShown: (l) => [
    "Localities listed",
    String(l.localitiesShown),
    "`localities` of an area search or `search_too_broad`, by match count.",
  ],
  tokenPaymentMaxUsd: (l) => [
    "Token payment",
    `up to $${n(l.tokenPaymentMaxUsd)}`,
    "A USD order's total payable with a shared payment token (Link's cap on a spend request); on a larger order, or one in another currency, `payment.tokenRequest` is `null`.",
  ],
  payMinMinutesLeft: (l) => [
    "Time left to offer a Link token",
    `${l.payMinMinutesLeft} minutes`,
    "Once less is left before the order's `payment.expiresAt`, `payment.tokenRequest` is `null`: the user pays by the link.",
  ],
  payCutoffMinutes: (l) => [
    "Time left to pay",
    `${l.payCutoffMinutes} minutes`,
    "Once less is left before the order's `payment.expiresAt`, `pay_order` answers `payment_method_unavailable` (`token_not_offered`): the user pays by the link.",
  ],
  tokensPerOrder: (l) => [
    "Tokens per order",
    String(l.tokensPerOrder),
    "Shared payment tokens one order can take, declined ones included; past it, `payment_method_unavailable`.",
  ],
};

/** The rows of the limits table. Takes the limits as an argument so a test
 *  can see that every one is read. */
export function limitRows(limits: Limits): Array<[string, string, string]> {
  return Object.values(ROWS).flatMap((row) => (row ? [row(limits)] : []));
}

/** Each operation in prose. Keyed by tool, so a tool the contract gains
 *  fails the typecheck until it has a name. */
export const OPERATION_NAMES: Record<ToolName, string> = {
  search_hotels: "search",
  search_esims: "eSIM search",
  manage_esim: "eSIM changes",
  get_hotel: "hotel details",
  get_hotel_offers: "offers",
  request_price_match: "price match requests",
  get_price_match: "price match reads",
  watch_price: "price watches",
  create_order: "order creation",
  get_order: "order reads",
  list_orders: "order lists",
  cancel_order: "order cancellations",
  pay_order: "order payments",
  manage_account: "coupons, points and notes",
};

/** The rate limits the contract names (its type also admits any other string). */
type Scope = RateLimitName extends infer S ? (S extends string ? (string extends S ? never : S) : never) : never;

/** What the contract doesn't say about a rate limit: the tools whose calls
 *  count against it. Keyed by the limit's name, so one the contract gains
 *  fails the typecheck until it is described. */
const SCOPES: Record<Scope, { operations: ToolName[] }> = {
  hotels_search: { operations: ["search_hotels"] },
  esims_search: { operations: ["search_esims"] },
  esims_manage: { operations: ["manage_esim"] },
  hotels_offers: { operations: ["get_hotel_offers"] },
  hotels_read: { operations: ["get_hotel"] },
  orders_create: { operations: ["create_order"] },
  orders_read: { operations: ["get_order", "list_orders"] },
  orders_cancel: { operations: ["cancel_order"] },
  orders_pay: { operations: ["pay_order"] },
  price_match: { operations: ["request_price_match", "get_price_match"] },
  price_watch: { operations: ["watch_price"] },
  account: { operations: ["manage_account"] },
};

export interface RateLimitRow {
  scope: Scope;
  perMinute: number;
  /** The tools whose calls count against it. */
  operations: ToolName[];
}

/** The per-user limits the API enforces (spec §13), from the contract's
 *  `RATE_LIMITS`. */
export function rateLimitRows(): RateLimitRow[] {
  return (Object.keys(SCOPES) as Scope[]).map((scope) => {
    const { limit, windowSeconds } = RATE_LIMITS[scope];
    if (windowSeconds !== 60) throw new Error(`${scope} is not per minute`);
    return { scope, perMinute: limit, ...SCOPES[scope] };
  });
}

