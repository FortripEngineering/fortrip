/** The ceilings and floors every agent surface enforces and documents (spec §15). */
export const LIMITS = {
  rooms: 8,
  adultsPerRoom: 8,
  childrenPerRoom: 4,
  childAgeMax: 17,
  /** The most nights of one stay: a longer one answers `stay_unsupported`
   *  (`max_nights`) wherever a stay is taken. */
  nights: 15,
  offersHotels: 15,
  offersDates: 15,
  /** Stays priced in one call, hotels times dates. */
  offersStays: 15,
  /** Room types one offers call can ask for. */
  offersRoomTypes: 10,
  /** Offers per hotel for one date when the request gives no
   *  `limitPerHotel`, while the call's hotels fit `offersPerCallDefault`. */
  offersPerHotelDefault: 15,
  offersPerDateDefault: 3,
  /** The most `limitPerHotel` can ask for. */
  offersPerHotelMax: 30,
  /** Offers a call answers in all, across its hotels and dates, when the request gives
   *  no `limitPerHotel`. */
  offersPerCallDefault: 45,
  /** Offers a call answers in all, across its hotels and dates, at most: an answer of
   *  the longest offers must stay under the result-size budget. */
  offersPerCallMax: 50,
  pageSizeDefault: 20,
  /** The most hotels `limit` can ask for in a search page. */
  pageSizeMax: 50,
  /** The most orders `limit` can ask for in a page of orders: a page of the
   *  longest orders must stay under the result-size budget. */
  ordersPageSizeMax: 25,
  textLength: 128,
  /** The service cuts a longer note or reason so the call still succeeds. */
  noteLength: 1000,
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
  couponCode: 40,
  poolLimit: 3_000,
  candidatesShown: 8,
  candidatesCounted: 200,
  localitiesShown: 8,
  tokenPaymentMaxUsd: 500,
  /** Minutes that must be left before the order's payment window closes
   *  (`payment.expiresAt`) for the order to offer a token payment
   *  (`payment.tokenRequest`). */
  payMinMinutesLeft: 15,
  /** `pay_order` takes no token (`payment_method_unavailable`, reason
   *  `token_not_offered`) when the order's payment window
   *  (`payment.expiresAt`) closes within this many minutes. */
  payCutoffMinutes: 2,
  tokensPerOrder: 5,
  /** The most items of one order, each item's `quantity` counted. */
  orderItems: 10,
  /** The most countries one eSIM search takes. */
  esimCountries: 30,
  /** The most days one eSIM search asks for. */
  esimDays: 180,
} as const;

/** Currencies a v1 request can price and charge in. */
export const CURRENCIES = ["USD", "EUR", "GBP", "AUD", "CAD", "CHF", "SGD", "HKD", "TWD", "JPY", "KRW", "INR", "AED", "SAR", "CNY"] as const;

export type Currency = (typeof CURRENCIES)[number];

/** Where a person goes when an agent gets stuck. */
export const SUPPORT_EMAIL = "support@fortrip.ai";

/** Which iPhones sold in mainland China take an eSIM, and where: Apple's list,
 *  support.apple.com/en-us/123879, read 2026-12-29. */
export const CHINA_IPHONES =
  "An iPhone sold in mainland China takes no eSIM, except the Air, 17e, 18 Pro, 18 Pro Max and Duo, and those install these only once outside mainland China.";
