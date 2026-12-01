import { type LIMITS, RATE_LIMITS, type RateLimitName, type ToolName } from "@fortrip/agent-contract";

type Limits = typeof LIMITS;

const n = (value: number) => value.toLocaleString("en-US");

/** Each contract limit as a table row: what it limits, its value, and where
 *  it applies; `null` for a limit shown in another's row. Keyed by limit, so
 *  a limit the contract gains fails the typecheck until it has a place. */
const ROWS: Record<keyof Limits, ((l: Limits) => [string, string, string]) | null> = {
  rooms: (l) => ["Rooms", `1–${l.rooms}`, "Per search, offers call or order."],
  adultsPerRoom: (l) => ["Adults per room", `1–${l.adultsPerRoom}`, "Per room."],
  childrenPerRoom: (l) => [
    "Children per room",
    `0–${l.childrenPerRoom}`,
    "Per room, each with an age.",
  ],
  childAgeMax: (l) => ["Child age", `0–${l.childAgeMax}`, "Years, at check-in."],
  nightsFortrip: null,
  nightsSupplier: (l) => [
    "Nights per stay",
    String(l.nightsSupplier),
    `Search, offers and orders answer \`stay_unsupported\` for a longer stay (\`invalid_request\` past ${l.nightsFortrip}); split it into consecutive stays, each its own order.`,
  ],
  offersHotels: (l) => [
    "Hotels per offers call",
    String(l.offersHotels),
    "`hotelIds` in one offers request.",
  ],
  offersRoomTypes: (l) => [
    "Room types per offers call",
    String(l.offersRoomTypes),
    "`roomTypeIds` in one offers request, which then names one hotel.",
  ],
  offersPerHotelDefault: (l) => [
    "Offers per hotel",
    `1–${l.offersPerHotelMax}, default ${l.offersPerHotelDefault}`,
    "`limitPerHotel`. A hotel gets fewer when the call's total is reached.",
  ],
  offersPerHotelMax: null,
  offersPerCallDefault: (l) => [
    "Offers per call",
    `${l.offersPerCallDefault}, up to ${l.offersPerCallMax}`,
    `Across the hotels of one offers call: ${l.offersPerCallDefault} when \`limitPerHotel\` is left out, up to ${l.offersPerCallMax} when it is given. See [the offers budget](#offers-budget).`,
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
  poolLimit: (l) => [
    "Hotels priced for a price sort or filter",
    n(l.poolLimit),
    "Over an area or text with more matches, the search answers `search_too_broad` with its localities; over a radius, it prices the nearest ones.",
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
    "A USD order's total payable with a shared payment token (Link's cap on a spend request); on a larger order, or a CNY order, `payment.tokenRequest` is `null`.",
  ],
  payMinMinutesLeft: (l) => [
    "Time left to offer a Link token",
    `${l.payMinMinutesLeft} minutes`,
    "Once less is left before the order's `payment.expiresAt`, `payment.tokenRequest` is `null`: the user pays by the link.",
  ],
  payCutoffMinutes: (l) => [
    "Time left to pay",
    `${l.payCutoffMinutes} minutes`,
    "Once less is left before the order's `payment.expiresAt`, `pay_order` answers `order_not_payable`.",
  ],
  tokensPerOrder: (l) => [
    "Tokens per order",
    String(l.tokensPerOrder),
    "Shared payment tokens one order can take, declined ones included; past it, `payment_method_unavailable`.",
  ],
  priceWatchesActive: (l) => [
    "Active price watches",
    String(l.priceWatchesActive),
    "Per account; past it, `watch_limit_reached`.",
  ],
  priceWatchDaysAhead: (l) => [
    "Price watch check-in",
    `Within ${l.priceWatchDaysAhead} days`,
    "From today, for a watched stay's check-in.",
  ],
  priceWatchAlerts: (l) => [
    "Drop emails per price watch",
    String(l.priceWatchAlerts),
    `Each lowers the price to beat; the watch ends after the last. A stay is priced again about every ${l.priceWatchEveryHours} hours.`,
  ],
  priceWatchEveryHours: null,
  priceWatchesPageSize: (l) => [
    "Price watches per list page",
    String(l.priceWatchesPageSize),
    "`list_price_watches`, newest first.",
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
  get_hotel: "hotel details",
  get_hotel_offers: "offers",
  request_price_match: "price match requests",
  get_price_match: "price match reads",
  create_order: "order creation",
  get_order: "order reads",
  list_orders: "order lists",
  cancel_order: "order cancellations",
  pay_order: "order payments",
  create_price_watch: "price watches made",
  list_price_watches: "price watch lists",
  delete_price_watch: "price watches stopped",
};

/** The rate limits the contract names (its type also admits any other string). */
type Scope = RateLimitName extends infer S ? (S extends string ? (string extends S ? never : S) : never) : never;

/** What the contract doesn't say about a rate limit: the tools whose calls
 *  count against it. Keyed by the limit's name, so one the contract gains
 *  fails the typecheck until it is described. */
const SCOPES: Record<Scope, { operations: ToolName[] }> = {
  search: { operations: ["search_hotels"] },
  offers: { operations: ["get_hotel_offers"] },
  hotel: { operations: ["get_hotel"] },
  orders_create: { operations: ["create_order"] },
  orders_read: { operations: ["get_order", "list_orders"] },
  orders_cancel: { operations: ["cancel_order"] },
  orders_pay: { operations: ["pay_order"] },
  price_match: { operations: ["request_price_match", "get_price_match"] },
  price_watch: { operations: ["create_price_watch", "list_price_watches", "delete_price_watch"] },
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

