/** The ceilings and floors every agent surface enforces and documents (spec §15). */
export const LIMITS = {
  rooms: 8,
  adultsPerRoom: 8,
  childrenPerRoom: 4,
  childAgeMax: 17,
  nightsFortrip: 30,
  nightsSupplier: 15,
  offersHotels: 15,
  /** Room types one offers call can ask for. */
  offersRoomTypes: 10,
  /** Offers per hotel when the request gives no `limitPerHotel`, while the
   *  call's hotels fit `offersPerCallDefault`. */
  offersPerHotelDefault: 15,
  /** The most `limitPerHotel` can ask for. */
  offersPerHotelMax: 30,
  /** Offers a call answers in all, across its hotels, when the request gives
   *  no `limitPerHotel`. */
  offersPerCallDefault: 45,
  /** Offers a call answers in all, across its hotels, at most: an answer of
   *  the longest offers must stay under the result-size budget. */
  offersPerCallMax: 50,
  pageSizeDefault: 20,
  /** The most hotels `limit` can ask for in a search page. */
  pageSizeMax: 50,
  /** The most orders `limit` can ask for in a page of orders: a page of the
   *  longest orders must stay under the result-size budget. */
  ordersPageSizeMax: 25,
  textLength: 128,
  radiusMetersMax: 80_000,
  radiusMetersDefault: 8_000,
  amenityFilters: 9,
  guestName: 60,
  /** The contact's one name: two names of 59 and the space between, as the
   *  order stores it. */
  contactName: 119,
  contactPhoneMin: 3,
  contactPhoneMax: 40,
  specialRequests: 500,
  poolLimit: 3_000,
  candidatesShown: 8,
  candidatesCounted: 200,
  localitiesShown: 8,
  tokenPaymentMaxUsd: 500,
  /** Minutes that must be left before the order's payment window closes
   *  (`payment.expiresAt`) for the order to offer a token payment
   *  (`payment.tokenRequest`). */
  payMinMinutesLeft: 15,
  /** `pay_order` refuses (`order_not_payable`) when the order's payment
   *  window (`payment.expiresAt`) closes within this many minutes. */
  payCutoffMinutes: 2,
  tokensPerOrder: 5,
  /** Price watches an account can have active at once. */
  priceWatchesActive: 10,
  /** The furthest a watched stay's check-in can be, in days from today. */
  priceWatchDaysAhead: 180,
  /** Drop emails one price watch sends at most; it ends after the last. */
  priceWatchAlerts: 3,
  /** About how often, in hours, a price watch's stay is priced again. */
  priceWatchEveryHours: 6,
  /** Price watches in a page of `list_price_watches`. */
  priceWatchesPageSize: 20,
} as const;

/** Currencies a v1 request can price and charge in (USD is the default). */
export const CURRENCIES = ["USD", "CNY"] as const;

export type Currency = (typeof CURRENCIES)[number];

/** Where a person goes when an agent gets stuck. */
export const SUPPORT_EMAIL = "support@fortrip.ai";
