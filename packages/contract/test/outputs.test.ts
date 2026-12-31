import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { z } from "zod";

import { strictOutput } from "../src/conventions/open.ts";
import { ERROR_CODES, type ErrorCode } from "../src/errors.ts";
import { LIMITS } from "../src/limits.ts";
import { authConfig, meResult } from "../src/outputs/account.ts";
import { accountCoupon } from "../src/outputs/coupon.ts";
import { ERROR_DETAILS, errorEnvelope } from "../src/outputs/error-details.ts";
import { esimFields } from "../src/outputs/esim.ts";
import { heldByOrder } from "../src/outputs/held.ts";
import { hotel, POLICY_TOPICS } from "../src/outputs/hotel.ts";
import { FEE_KINDS, hotelOffersResult, offer, offerCoupon, UNAVAILABLE_REASONS } from "../src/outputs/offer.ts";
import {
  CANCEL_BLOCKERS,
  COUPON_REFUSALS,
  FAILURE_REASONS,
  ITEM_STATUSES,
  ORDER_STATUSES,
  offerChange,
  order,
  orderEvent,
  orderCoupon,
  orderCancel,
  orderList,
} from "../src/outputs/order.ts";
import { place } from "../src/outputs/place.ts";
import { priceMatch } from "../src/outputs/price-match.ts";
import { SEARCH_NOTE_CODES, SEARCH_NOTE_DETAILS, searchResult } from "../src/outputs/search.ts";
import { TOOLS } from "../src/tools.ts";
import { jsonSchemaOf, OUTPUT_SCHEMAS, type JsonSchema } from "./output-schemas.ts";

// ---------------------------------------------------------------------------
// Fixtures: one fully populated value per shape, as the spec writes them.

const usd = (amount: string) => ({ amount, currency: "USD" });
const shanghaiRef = { placeId: "plc_1796236", name: "Shanghai", localName: "上海" };
const shanghai = {
  ...shanghaiRef,
  kind: "region",
  cityLike: true,
  population: 24_874_500,
  region: null,
  countryCode: "CN",
  location: { lat: 31.22222, lng: 121.45806 },
};
const stay = {
  checkIn: "2026-11-10",
  checkOut: "2026-11-12",
  rooms: [{ adults: 2, childrenAges: [6] }],
};
const HTL = "htl_0123456789abcdefABCD";
const OFF = "off_0123456789abcdefABCD";
const RMT = "rmt_0123456789abcdefABCD";
const ORD = "ord_0123456789abcdefABCD";

const searchFixture = {
  destination: {
    kind: "place",
    place: shanghai,
    resolution: "only_match",
    otherMatches: 0,
    scope: "area",
    center: { location: { lat: 31.23, lng: 121.47 }, place: shanghaiRef, basis: "seat" },
    radiusMeters: null,
    radiusSource: null,
  },
  text: "Hilton",
  stay,
  pricing: { mode: "indicative", covers: "page", status: "ok" },
  sort: "distance",
  coverage: {
    matched: 2634,
    priced: 20,
    withPrice: 11,
    poolRadiusMeters: null,
    excludedNoPrice: null,
    excludedNoFacilityData: null,
    withinMaxRadius: null,
    textAnywhere: null,
    localities: {
      items: [
        {
          place: { placeId: "plc_1", name: "Pudong", localName: null },
          count: 812,
          localityTotal: 812,
          includes: [
            { place: { placeId: "plc_2", name: "Lujiazui", localName: "陆家嘴" }, members: 90 },
          ],
        },
      ],
      unassigned: 3,
      more: 12,
    },
    nameAsText: null,
  },
  data: [
    {
      hotelId: HTL,
      name: "Hotel A",
      localName: null,
      stars: 4.5,
      address: { line: { text: "1 Nanjing Rd", locale: "en" }, countryCode: "CN", region: shanghaiRef },
      location: { lat: 31.2, lng: 121.4 },
      timeZone: "Asia/Shanghai",
      distanceMeters: 812,
      indicativePrice: {
        fromPerRoomNight: usd("66.20"),
        fromPerRoomStay: usd("132.40"),
      },
      photo: { url: "https://fortrip.ai/hotel-photos/hotels/imgs/1/a.webp", caption: null },
    },
  ],
  coupons: [],
  nextCursor: "c1",
  notes: [{ code: "locality_available", message: "Pudong is a locality: plc_1, 812 hotels." }],
};

const pointSearchFixture = {
  ...searchFixture,
  destination: {
    kind: "point",
    center: { location: { lat: 31.23, lng: 121.47 }, place: null, basis: "point" },
    scope: "radius",
    radiusMeters: 8000,
    radiusSource: "default",
  },
  text: null,
  stay: null,
  pricing: { mode: "none", covers: null, status: null },
  coverage: { ...searchFixture.coverage, localities: null },
  nextCursor: null,
};

const hotelFixture = {
  hotelId: HTL,
  name: "Hotel A",
  localName: "A 酒店",
  bookable: true,
  stars: 4,
  address: { line: null, countryCode: "CN", region: null },
  location: { lat: 31.2, lng: 121.4 },
  timeZone: "Asia/Shanghai",
  description: { text: "A hotel.", locale: "en" },
  photos: [{ url: "https://fortrip.ai/hotel-photos/hotels/imgs/1/a.webp", caption: { text: "Lobby", locale: "en" } }],
  checkInTimes: { from: "14:00", until: null },
  checkOutTimes: { from: null, until: "12:00" },
  policies: [{ topic: "pets", text: "No pets.", locale: "en" }],
  amenities: [{ code: "pool", name: { text: "Pool", locale: "en" } }],
  breakfastServed: null,
  deposit: { required: true, amount: { amount: "500.00", currency: "CNY" } },
  contact: { phone: "+86 21 0000 0000", website: null },
  roomTypes: [
    {
      name: { text: "Deluxe King", locale: "en" },
      beds: { text: "1 king bed", locale: null },
      areaSqm: { min: 30, max: 35 },
      maxOccupancy: 2,
      window: "yes",
    },
  ],
};

const meals = {
  known: true,
  included: ["breakfast"],
  unspecifiedMainMeals: null,
  allInclusive: false,
  guestsCoveredPerRoom: 2,
  label: { text: "Breakfast for 2", locale: "en" },
};
const cancellation = {
  status: "partial_penalty",
  readAt: "2026-10-24T08:00:00Z",
  freeCancellationEndsAt: "2026-11-08T16:00:00Z",
  penalties: [{ startsAt: "2026-11-08T16:00:00Z", amount: usd("66.20") }],
};
const confirmation = { mode: "instant", withinMinutes: null };
const payAtProperty = {
  disclosure: "complete",
  items: [
    {
      kind: "tax",
      amount: { amount: "10.00", currency: "CNY" },
      mandatory: true,
    },
  ],
};

const offerFixture = {
  offerId: OFF,
  hotelId: HTL,
  roomTypeId: RMT,
  roomType: {
    name: { text: "Deluxe King", locale: "en" },
    beds: null,
    areaSqm: null,
    maxOccupancy: 2,
    window: null,
  },
  roomCount: 1,
  meals,
  cancellation,
  confirmation,
  payAtProperty,
  total: usd("132.40"),
  perRoomNight: usd("66.20"),
};

const omitted = { byNationality: 0, byFilters: 1, dominated: 2, unreadable: 0, byLimit: 3, byCallLimit: 4, byRoomTypes: 0 };
const offersFixture = {
  rooms: stay.rooms,
  limitPerHotel: null,
  dates: [{
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    hotels: [{ hotelId: HTL, name: "Hotel A", localName: null, offers: [offerFixture], fromTotal: offerFixture.total, roomTypes: null, omitted }],
    unavailable: [
      { hotelId: "htl_ZYXWVUTSRQponmlkjihg", name: "Hotel B", localName: null, fromTotal: null, reason: "sold_out", omitted, roomTypes: null },
      { hotelId: "htl_ZYXWVUTSRQponmlkji00", name: "Hotel C", localName: null, fromTotal: null, reason: "temporarily_unavailable", omitted: null, roomTypes: null },
    ],
  }],
};

const orderFixture = {
  orderId: ORD,
  reference: "FT-7KQ2MX",
  status: "awaiting_payment",
  createdAt: "2026-10-24T08:00:00Z",
  updatedAt: "2026-10-24T08:01:00.123Z",
  contact: { name: "Mary Smith", email: "mary.smith@example.com", phone: "+1 415 555 0134" },
  items: [
    {
      itemId: "itm_0123456789abcdefABCD",
      type: "hotel",
      offerId: "off_0123456789abcdefABCD",
      status: "awaiting_payment",
      display: {
        title: "Hotel A",
        subtitle: "Deluxe King · 2 nights",
        startsAt: "2026-11-10T15:00",
        endsAt: "2026-11-12T11:00",
        timeZone: "Asia/Shanghai",
        place: null,
      },
      total: usd("132.40"),
      discount: null,
      cancel: { blockedBy: "order_status", penalty: null, refund: null, returnsCoupon: null },
      cancelled: null,
      failure: null,
      hotel: {
        hotelId: HTL,
        name: "Hotel A",
        localName: null,
        checkIn: "2026-11-10",
        checkOut: "2026-11-12",
        timeZone: "Asia/Shanghai",
        rooms: [
          {
            adults: 2,
            childrenAges: [],
            guests: [
              { firstName: "Mary", lastName: "Smith" },
              { firstName: "Tom", lastName: "Smith" },
            ],
            roomType: {
              name: { text: "Deluxe King", locale: "en" },
              beds: null,
              areaSqm: null,
              maxOccupancy: 2,
              window: null,
            },
            meals,
          },
        ],
        specialRequests: null,
        cancellation,
        confirmation,
        payAtProperty,
        confirmationNumber: null,
      },
    },
  ],
  total: usd("132.40"),
  subtotal: usd("132.40"),
  coupon: null,
  billing: "guest",
  history: null,
  payment: {
    status: "unpaid",
    charged: null,
    url: `https://fortrip.ai/pay/${ORD}?s=Lk91`,
    expiresAt: "2026-10-25T08:00:00Z",
    tokenRequest: null,
  },
  cancel: { blockedBy: null, penalty: usd("0.00"), refund: usd("0.00"), returnsCoupon: null },
  manageUrl: "https://fortrip.ai/orders/ord_0123456789abcdefABCD",
};

/** A v1 fixture's `data`. */
const fixture = (name: string): any =>
  JSON.parse(readFileSync(new URL(`./fixtures/v1/${name}.json`, import.meta.url), "utf8")).data;
const hotelItemFixture = orderFixture.items[0]!;
const esimItemFixture = fixture("order-hotel-and-esims").items[1];
/** The price match the 8.2 fixture's `ordered` event carried. */
const priceMatchFixture = {
  priceMatchId: "clm_LakeMatch0000000000",
  site: "Booking.com",
  saved: { amount: "12.40", currency: "USD" },
};
/** A copy of `o` whose first item's hotel has `fields` merged in. */
function withHotel(o: typeof orderFixture, fields: Record<string, unknown>) {
  const [first, ...rest] = o.items;
  return { ...o, items: [{ ...first!, hotel: { ...first!.hotel, ...fields } }, ...rest] };
}

const cancelNow = { blockedBy: null, penalty: usd("66.20"), refund: usd("66.20"), returnsCoupon: null };
/** An order not paid: cancelling keeps nothing and returns nothing. */
const cancelUnpaid = { blockedBy: null, penalty: usd("0.00"), refund: usd("0.00"), returnsCoupon: null };
const blockedBy = (reason: string) => ({ blockedBy: reason, penalty: null, refund: null, returnsCoupon: null });

const totalChange = { field: "total", previous: usd("132.40"), current: usd("140.00"), worse: true };

const ERROR_FIXTURES: Record<ErrorCode, unknown> = {
  invalid_request: {
    issues: [{ pointer: "/filters/amenities/0", message: "spa cannot filter" }],
  },
  cursor_invalid: { reason: "expired" },
  unauthenticated: undefined,
  not_found: undefined,
  offer_changed: { changes: [totalChange], offer: offerFixture, offerId: "off_Changed0000000000000" },
  offer_already_ordered: { orderId: ORD, reference: "FT-7KQ2MX" },
  cancellation_changed: { orderId: ORD, status: "confirmed", cancel: cancelNow, items: [] },
  order_not_cancellable: { orderId: ORD, status: "confirmed", cancel: blockedBy("service_ended"), items: [] },
  order_not_payable: { orderId: ORD, status: "expired" },
  esim_not_active: { itemId: "itm_JapanEsim10000000000", state: "ready" },
  payment_in_progress: { orderId: ORD },
  payment_total_mismatch: { orderId: ORD, total: usd("140.00") },
  payment_credential_invalid: { orderId: ORD, reason: "amount" },
  payment_declined: { orderId: ORD, declineCode: "insufficient_funds" },
  payment_action_required: { orderId: ORD },
  payment_method_unavailable: { orderId: ORD, reason: "charge_refused" },
  credit_unavailable: { orderId: null, reason: "limit_reached", available: usd("120.00") },
  destination_ambiguous: {
    name: "Suzhou",
    countryCode: "CN",
    candidates: [{ ...shanghai, hotels: { radiusMeters: null, count: 1200 } }],
    candidatesTotal: 2,
    nameAsText: 14,
  },
  destination_not_found: {
    reason: "not_a_locality",
    placeId: "plc_1151254",
    locality: { placeId: "plc_1151253", name: "Phuket", localName: null },
    localityTotal: 2752,
  },
  search_too_broad: {
    matched: 3044,
    poolLimit: 3000,
    localities: searchFixture.coverage.localities,
    center: searchFixture.destination.center,
  },
  stay_unsupported: { reason: "max_nights", max: 15 },
  stay_in_past: { checkIn: "2026-10-23", timeZone: null },
  offer_unavailable: { offerId: OFF, reason: "sold_out" },
  currency_unavailable: { currency: "CNY" },
  rate_limited: { rateLimit: "hotels_search" },
  ordering_paused: undefined,
  service_unavailable: undefined,
  client_outdated: undefined,
  internal: undefined,
};

function envelope(code: string, details: unknown) {
  return {
    error: {
      code,
      message: "Something happened.",
      retryable: false,
      ...(details === undefined ? {} : { details }),
      requestId: "req_1",
    },
  };
}

// ---------------------------------------------------------------------------

/** Parses with the open schema and with its strict copy. */
function parsesBoth(schema: z.ZodType, value: unknown) {
  const open = schema.safeParse(value);
  assert.ok(open.success, JSON.stringify(open.error?.issues));
  const strict = strictOutput(schema).safeParse(value);
  assert.ok(strict.success, JSON.stringify(strict.error?.issues));
}

describe("required response fields", () => {
  const date = hotelOffersResult.shape.dates.element.shape;
  const offers = offersFixture.dates[0]!;
  const account = { userId: "user_1", email: null, name: "Ann", tier: "standard", merchant: null };
  const held = { orderId: ORD, reference: "FT-7KQ2MX", until: null, coupon: "Welcome gift", onlyFor: null, points: 0 };
  const coupon = { name: "Welcome gift", discount: usd("20.00"), onlyFor: null };
  const at = "2026-12-10T08:00:00Z";
  const refund = { type: "refund", at, amount: usd("20.00"), status: "pending", succeededAt: null, points: null };
  const drop = { type: "price_lowered", at, saved: usd("20.00"), returned: null, was: null };

  const required: [string, z.ZodType, Record<string, unknown>, string[]][] = [
    ["account", meResult, account, ["tier", "merchant"]],
    ["accountCoupon", accountCoupon, fixture("search-coupons").coupons[0], ["onlyFor", "firstOrderOnly"]],
    ["heldByOrder", heldByOrder, held, ["onlyFor"]],
    ["offerCoupon", offerCoupon, { ...coupon, total: usd("112.40") }, ["onlyFor"]],
    ["orderCoupon", orderCoupon, { ...coupon, returned: null }, ["onlyFor", "returned"]],
    ["order", order, orderFixture, ["subtotal", "coupon", "billing", "history"]],
    ["refund", orderEvent, refund, ["points"]],
    ["price_lowered", orderEvent, drop, ["returned", "was"]],
    ["hotels", date.hotels.element, offers.hotels[0]!, ["fromTotal"]],
    ["unavailable", date.unavailable.element, offers.unavailable[0]!, ["fromTotal", "name", "localName"]],
    ["search", searchResult, searchFixture, ["coupons"]],
  ];
  for (const [name, schema, value, fields] of required) {
    for (const field of fields) {
      it(`${name}.${field} is required`, () => {
        parsesBoth(schema, value);
        const { [field]: _, ...without } = value;
        assert.equal(schema.safeParse(without).success, false);
        assert.equal(strictOutput(schema).safeParse(without).success, false);
      });
    }
  }

  it("no description speaks of an older server or version", () => {
    const outdated = /server before|older server|before 9\.0|upgrade the CLI/i;
    for (const [name, schema] of Object.entries(OUTPUT_SCHEMAS)) {
      assert.doesNotMatch(JSON.stringify(jsonSchemaOf(schema)), outdated, name);
    }
    for (const { name, input } of TOOLS) {
      assert.doesNotMatch(JSON.stringify(z.toJSONSchema(input, { io: "input" })), outdated, name);
    }
  });
});

describe("v1 response fixtures parse, open and strict", () => {
  it("search, with a place and with a point destination", () => {
    parsesBoth(searchResult, searchFixture);
    parsesBoth(searchResult, pointSearchFixture);
    parsesBoth(searchResult, { ...searchFixture, destination: null });
    // A hotel always says whether it has a cover photo.
    const [summary] = searchFixture.data;
    parsesBoth(searchResult, { ...searchFixture, data: [{ ...summary, photo: null }] });
    const { photo: _photo, ...noPhoto } = summary!;
    assert.equal(searchResult.safeParse({ ...searchFixture, data: [noPhoto] }).success, false);
  });

  it("a search result has no currency hint", () => {
    assert.equal("currencyHint" in searchResult.shape, false);
  });

  it("a coupon is never refused for the order's currency", () => {
    assert.equal((COUPON_REFUSALS as readonly string[]).includes("currency_unsupported"), false);
  });

  it("search text is the string searched for, or null", () => {
    parsesBoth(searchResult, { ...searchFixture, text: null });
    assert.equal(searchResult.safeParse({ ...searchFixture, text: { value: "Hilton", match: "exact" } }).success, false);
  });
  // A note is worded from its code. Those whose words need a fact the search does not hold
  // carry it in details, which a server may leave out.
  it("a search note's details: the facts its words need, by code, and optional", () => {
    const withNotes = (...notes: unknown[]) => ({ ...searchFixture, notes });
    const absorbed = { places: [{ placeId: "plc_1796236", name: "Shanghai", kind: "settlement" }] };
    const available = { localityTotal: 6953 };
    const corrected = { given: "Ritz Carltn Niseko", city: "Niseko" };
    assert.deepEqual(Object.keys(SEARCH_NOTE_DETAILS).sort(), ["area_absorbed", "locality_available", "text_corrected"]);
    parsesBoth(searchResult, withNotes({ code: "area_absorbed", message: "m", details: absorbed }));
    parsesBoth(searchResult, withNotes({ code: "locality_available", message: "m", details: available }));
    parsesBoth(searchResult, withNotes({ code: "text_corrected", message: "m", details: corrected }));
    parsesBoth(searchResult, withNotes({ code: "text_corrected", message: "m", details: { ...corrected, city: null } }));
    // Without them a note still reads: the server fills them later.
    for (const code of SEARCH_NOTE_CODES) parsesBoth(searchResult, withNotes({ code, message: "m" }));
    // Details are open objects: a field this build does not know is kept, and closed in the strict copy.
    const more = withNotes({ code: "locality_available", message: "m", details: { ...available, share: 0.4 } });
    assert.ok(searchResult.safeParse(more).success);
    assert.equal(strictOutput(searchResult).safeParse(more).success, false);
    // A known code's details are that code's: malformed ones do not read.
    for (const details of [{ localityTotal: "many" }, {}, { places: absorbed.places }, null]) {
      assert.equal(searchResult.safeParse(withNotes({ code: "locality_available", message: "m", details })).success, false, JSON.stringify(details));
    }
    for (const details of [{ places: [] }, { places: [{ placeId: "plc_1", name: "Shanghai" }] }, { places: [{ placeId: "one", name: "Shanghai", kind: "settlement" }] }, available]) {
      assert.equal(searchResult.safeParse(withNotes({ code: "area_absorbed", message: "m", details })).success, false, JSON.stringify(details));
    }
    for (const details of [{ given: "Ritz Carltn" }, { given: 7, city: null }, { city: "Niseko" }, "Ritz Carltn"]) {
      assert.equal(searchResult.safeParse(withNotes({ code: "text_corrected", message: "m", details })).success, false, JSON.stringify(details));
    }
    // A kind of place this build does not know reads, as an open enum.
    assert.ok(searchResult.safeParse(withNotes({ code: "area_absorbed", message: "m", details: { places: [{ ...absorbed.places[0], kind: "atoll" }] } })).success);
    // A code with no details of its own: none in the strict copy.
    const stray = withNotes({ code: "broad_area", message: "m", details: available });
    assert.ok(searchResult.safeParse(stray).success);
    assert.equal(strictOutput(searchResult).safeParse(stray).success, false);
    // A code this build does not know reads with whatever it carries; every note has a message.
    const later = withNotes({ code: "something_new", message: "m", details: { anything: [1, { at: "all" }] } });
    assert.ok(searchResult.safeParse(later).success);
    assert.equal(strictOutput(searchResult).safeParse(later).success, false);
    for (const code of ["area_absorbed", "broad_area"]) {
      assert.equal(searchResult.safeParse(withNotes({ code })).success, false, code);
      assert.equal(searchResult.safeParse(withNotes({ code, message: 7 })).success, false, code);
    }
  });

  it("hotel, with and without room types", () => {
    parsesBoth(hotel, hotelFixture);
    // Absent unless asked for; asked for, null when the catalogue lists none.
    const { roomTypes: _roomTypes, ...notAsked } = hotelFixture;
    parsesBoth(hotel, notAsked);
    parsesBoth(hotel, { ...hotelFixture, roomTypes: null });
    // A room type's facts not on record are null, its name included.
    parsesBoth(hotel, {
      ...hotelFixture,
      roomTypes: [{ name: null, beds: null, areaSqm: null, maxOccupancy: null, window: null }],
    });
    // Photos aren't asked for: always there, null when none are listed.
    parsesBoth(hotel, { ...hotelFixture, photos: null });
    const { photos: _photos, ...noPhotos } = hotelFixture;
    assert.equal(hotel.safeParse(noPhotos).success, false);
  });
  it("offer and the offers response", () => {
    parsesBoth(offer, offerFixture);
    parsesBoth(hotelOffersResult, offersFixture);
  });
  it("order and the order list", () => {
    parsesBoth(order, orderFixture);
    parsesBoth(orderList, { data: [orderFixture], nextCursor: null });
  });
  it("an order requires a coupon's name and keeps the redeem code on the refusal", () => {
    const coupon = { name: "Welcome gift", discount: usd("20.00"), onlyFor: null, returned: null };
    const couponRefused = { code: "SPRING10", reason: "category_unsupported" };
    parsesBoth(order, { ...orderFixture, coupon, couponRefused });
    assert.equal(order.safeParse({ ...orderFixture, coupon: { ...coupon, name: null } }).success, false);
    assert.equal(strictOutput(order).safeParse({ ...orderFixture, coupon: { ...coupon, code: "SPRING10" } }).success, false);
  });
  it("an order's payment token: the handler in UCP's shape, the usage limits in Stripe's", () => {
    const usageLimits = { max_amount: 13240, currency: "usd", expires_at: 1792915200 };
    const handler = {
      id: "stripe_payments",
      type: "com.stripe.payments",
      version: "2026-06-25",
      spec: "https://docs.stripe.com/agentic-commerce/ucp/stripe-payments-handler",
      schema: "https://ucp.stripe.com/payments/2026-06-25/schema.json",
      available_instruments: [
        { type: "card" },
        { type: "link", config: { business_profile: "profile_test_1" } },
      ],
      config: { environment: "testmode", business_profile: "profile_test_1" },
    };
    const withToken = (tokenRequest: unknown) => ({ ...orderFixture, payment: { ...orderFixture.payment, tokenRequest } });
    const withHandler = (h: unknown, l: unknown = usageLimits) => withToken({ handler: h, usageLimits: l });
    parsesBoth(order, withHandler(handler));
    // An instrument's config is UCP's: the strict copy keeps what it doesn't know.
    const hinted = { ...handler, available_instruments: [{ type: "link", config: { hint: { any: ["thing"] } } }] };
    parsesBoth(order, withHandler(hinted));
    // An environment this contract doesn't know reads, as an open enum.
    assert.ok(order.safeParse(withHandler({ ...handler, config: { ...handler.config, environment: "staging" } })).success);
    // What the contract closes stays closed in the strict copy.
    for (const leaked of [
      withHandler({ ...handler, available_instruments: [{ type: "card", extra: 1 }] }),
      withHandler({ ...handler, config: { ...handler.config, extra: 1 } }),
      withHandler({ ...handler, networkId: "profile_test_1" }),
      withHandler(handler, { ...usageLimits, maxAmount: 13240 }),
      withToken({ handler, usageLimits, limits: usageLimits }),
    ]) {
      assert.ok(order.safeParse(leaked).success);
      assert.equal(strictOutput(order).safeParse(leaked).success, false);
    }
    for (const field of ["schema", "available_instruments", "config"] as const) {
      const { [field]: _gone, ...without } = handler;
      assert.equal(order.safeParse(withHandler(without)).success, false, field);
    }
    assert.equal(
      order.safeParse(withHandler({ ...handler, config: { environment: "testmode" } })).success,
      false,
    );
    // The usage limits are Stripe's object, whole: its three names, its value types.
    for (const field of ["max_amount", "currency", "expires_at"] as const) {
      const { [field]: _gone, ...without } = usageLimits;
      assert.equal(order.safeParse(withHandler(handler, without)).success, false, field);
    }
    assert.equal(order.safeParse(withHandler(handler, null)).success, false);
    assert.equal(order.safeParse(withHandler(handler, { ...usageLimits, max_amount: 132.4 })).success, false);
    assert.equal(order.safeParse(withHandler(handler, { ...usageLimits, expires_at: "2026-10-25T08:00:00Z" })).success, false);
    // expires_at is Unix seconds: a plausible instant, never milliseconds, zero or a fraction.
    for (const expires_at of [1_000_000_000, 1_600_000_000, 1792915200, 9_999_999_999]) {
      parsesBoth(order, withHandler(handler, { ...usageLimits, expires_at }));
    }
    for (const expires_at of [0, -1, 999_999_999, 10_000_000_000, 1792915200000, 1792915200.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(order.safeParse(withHandler(handler, { ...usageLimits, expires_at })).success, false, String(expires_at));
    }
    // The 5.x names are not the token's.
    assert.equal(order.safeParse(withHandler(handler, { maxAmount: 13240, currency: "usd", expiresAt: "2026-10-25T08:00:00Z" })).success, false);
  });

  it("an order's payment: a token or null, always said, and nothing of a method list or a charge currency", () => {
    parsesBoth(order, orderFixture);
    const { tokenRequest: _gone, ...without } = orderFixture.payment;
    assert.equal(order.safeParse({ ...orderFixture, payment: without }).success, false);
    for (const gone of [{ methods: [] }, { chargeCurrency: "USD" }, { requiresSignIn: false }, { localCurrencyAtCheckout: false }, { localCharge: null }]) {
      assert.equal(strictOutput(order).safeParse({ ...orderFixture, payment: { ...orderFixture.payment, ...gone } }).success, false);
    }
    const payment = (jsonSchemaOf(order).properties as Record<string, JsonSchema>).payment!;
    assert.deepEqual(Object.keys(payment.properties as Record<string, unknown>), [
      "status",
      "charged",
      "url",
      "expiresAt",
      "tokenRequest",
    ]);
  });

  it("an order's total is the order's own, not under price", () => {
    const { total: _total, ...without } = orderFixture;
    assert.equal(order.safeParse(without).success, false);
    assert.equal(order.safeParse({ ...without, price: { total: orderFixture.total } }).success, false);
    assert.equal(strictOutput(order).safeParse({ ...orderFixture, price: { total: orderFixture.total } }).success, false);
  });

  it("an order's rooms each carry the party, the guests, the room type and the meals", () => {
    const [item] = orderFixture.items;
    const [room] = item!.hotel.rooms;
    const withRoom = (r: unknown) => ({ ...orderFixture, items: [{ ...item, hotel: { ...item!.hotel, rooms: [r] } }] });
    parsesBoth(order, withRoom(room));
    // Rooms can differ: each has its own type and meals.
    parsesBoth(order, {
      ...orderFixture,
      items: [
        {
          ...item,
          hotel: {
            ...item!.hotel,
            rooms: [room, { ...room, guests: null, roomType: { ...room!.roomType, name: null }, meals: { ...meals, included: [] } }],
          },
        },
      ],
    });
    for (const field of ["roomType", "meals", "guests", "adults"] as const) {
      const { [field]: _gone, ...without } = room!;
      assert.equal(order.safeParse(withRoom(without)).success, false, field);
    }
    // A room type is always an object; a fact not on record is null inside it.
    assert.equal(order.safeParse(withRoom({ ...room, roomType: null })).success, false);
    // The item holds no room or meals of its own.
    for (const gone of [{ room: { name: null, beds: null } }, { meals }]) {
      const leaked = { ...orderFixture, items: [{ ...item, hotel: { ...item!.hotel, ...gone } }] };
      assert.equal(strictOutput(order).safeParse(leaked).success, false, Object.keys(gone)[0]);
    }
  });

  it("an order's hotel item carries the stay's terms by an offer's names", () => {
    const [item] = orderFixture.items;
    const hotelWith = (change: object) => ({ ...orderFixture, items: [{ ...item, hotel: { ...item!.hotel, ...change } }] });
    // A confirmation mode not on record is the mode unknown, never a null confirmation.
    parsesBoth(order, hotelWith({ confirmation: { mode: "unknown", withinMinutes: null } }));
    assert.equal(order.safeParse(hotelWith({ confirmation: null })).success, false);
    // An order always has its contact.
    assert.equal(order.safeParse({ ...orderFixture, contact: null }).success, false);
    for (const field of ["cancellation", "confirmation", "payAtProperty"] as const) {
      const { [field]: _gone, ...without } = item!.hotel;
      assert.equal(order.safeParse({ ...orderFixture, items: [{ ...item, hotel: without }] }).success, false, field);
      assert.ok(field in offerFixture, field);
    }
    assert.equal(order.safeParse(hotelWith({ cancellation: null })).success, false);
  });

  it("an order's cancel: the penalty and the refund, or what blocks it", () => {
    parsesBoth(order, { ...orderFixture, status: "confirmed", cancel: cancelNow });
    // An order not paid: 0 for both, in its currency.
    parsesBoth(order, { ...orderFixture, cancel: cancelUnpaid });
    for (const reason of CANCEL_BLOCKERS) parsesBoth(orderCancel, blockedBy(reason));
    // A paid order past its free deadline: the whole total kept, nothing refunded.
    parsesBoth(orderCancel, { ...cancelNow, penalty: usd("132.40"), refund: usd("0.00") });
    // It stays open: a blocker this contract doesn't know reads.
    assert.ok(orderCancel.safeParse(blockedBy("later")).success);
    assert.equal(strictOutput(orderCancel).safeParse(blockedBy("later")).success, false);
    // An order always says it.
    const { cancel: _cancel, ...withoutCancel } = orderFixture;
    assert.equal(order.safeParse(withoutCancel).success, false);
    for (const field of ["blockedBy", "penalty", "refund", "returnsCoupon"] as const) {
      const { [field]: _gone, ...without } = cancelNow;
      assert.equal(orderCancel.safeParse(without).success, false, field);
    }
    // Contract 8: one mode, so no action. The strict copy refuses the key.
    assert.deepEqual(Object.keys(orderCancel.shape), ["blockedBy", "penalty", "refund", "returnsCoupon", "returnsPoints"]);
    assert.equal(strictOutput(orderCancel).safeParse({ action: "cancel", ...cancelNow }).success, false);
    // The 5.x values that were no reasons, and the one that meant four situations, are gone.
    for (const gone of ["cancellable", "unpaid", "not_confirmed", "in_progress"]) {
      assert.ok(!(CANCEL_BLOCKERS as readonly string[]).includes(gone), gone);
      assert.equal(strictOutput(orderCancel).safeParse(blockedBy(gone)).success, false, gone);
    }
    assert.equal(strictOutput(order).safeParse({ ...orderFixture, cancel: { available: true, reason: "unpaid", penalty: null, refund: null, returnsCoupon: null } }).success, false);
  });

  it("pins the 9.0 vocabularies", () => {
    assert.deepEqual(ITEM_STATUSES, ["awaiting_payment", "expired", "closed", "confirming", "confirmed", "failed", "cancelling", "cancelled", "needs_attention"]);
    assert.deepEqual(ORDER_STATUSES, [...ITEM_STATUSES, "partial"]);
    // What the server can tell apart: not a sold-out room from a rate gone, nor a refusal for the details.
    assert.deepEqual(FAILURE_REASONS, ["offer_unavailable", "supplier_refused", "unknown"]);
    assert.ok(CANCEL_BLOCKERS.includes("service_ended"));
    assert.equal(CANCEL_BLOCKERS.includes("stay_over" as never), false);
    assert.equal(LIMITS.orderItems, 10);
    assert.ok(COUPON_REFUSALS.includes("category_unsupported"));
  });

  // Contract 8: a blocker that only repeated the order's status is `order_status`.
  it("a blocker is never one of the order's statuses: order_status says the status is why", () => {
    assert.deepEqual([...CANCEL_BLOCKERS], [
      "payment_in_progress",
      "order_status",
      "service_started",
      "service_ended",
      "cancellation_not_allowed",
      "cancellation_refused",
      "terms_unknown",
      "support_only",
    ]);
    for (const gone of ["expired", "closed", "failed", "confirming", "cancelling", "already_cancelled", "needs_attention"]) {
      assert.equal(strictOutput(orderCancel).safeParse(blockedBy(gone)).success, false, gone);
    }
    for (const status of ["expired", "closed", "confirming", "cancelling", "cancelled", "needs_attention"]) {
      parsesBoth(order, { ...orderFixture, status, cancel: blockedBy("order_status") });
    }
  });

  it("an order's cancel holds both figures exactly when nothing blocks it", () => {
    const refused: unknown[] = [
      // Nothing blocks it: a penalty and a refund, both.
      { blockedBy: null, penalty: null, refund: null, returnsCoupon: null },
      { ...cancelNow, penalty: null },
      { ...cancelNow, refund: null },
      // A blocker: neither.
      { ...cancelNow, blockedBy: "service_ended" },
      { ...cancelUnpaid, blockedBy: "payment_in_progress" },
      { ...blockedBy("cancellation_not_allowed"), penalty: usd("132.40"), refund: usd("0.00") },
      { ...blockedBy("later"), penalty: usd("132.40") },
      // Nor what becomes of the coupon.
      { ...blockedBy("payment_in_progress"), returnsCoupon: false },
    ];
    for (const cancel of refused) {
      assert.equal(orderCancel.safeParse(cancel).success, false, JSON.stringify(cancel));
      assert.equal(strictOutput(orderCancel).safeParse(cancel).success, false, JSON.stringify(cancel));
      assert.equal(order.safeParse({ ...orderFixture, cancel }).success, false, JSON.stringify(cancel));
      assert.equal(
        errorEnvelope.safeParse(envelope("order_not_cancellable", { orderId: ORD, status: "confirmed", cancel, items: [] })).success,
        false,
        JSON.stringify(cancel),
      );
    }
  });

  it("a cancelled item's figures, and a failed item's reason", () => {
    // An order of one item whose fields are `fields`, the order reading the item's status.
    const one = (fields: Record<string, unknown>) => ({
      ...orderFixture,
      status: (fields.status as string | undefined) ?? orderFixture.status,
      items: [{ ...hotelItemFixture, ...fields }],
    });
    const cancelled = { at: "2026-10-26T09:41:00Z", penalty: usd("66.20"), refund: usd("66.20") };
    parsesBoth(order, one({ status: "cancelled", cancel: blockedBy("order_status"), cancelled }));
    // Not on record: null, never figures of zero.
    parsesBoth(order, one({ status: "cancelled", cancel: blockedBy("order_status"), cancelled: null }));
    for (const field of ["at", "penalty", "refund"] as const) {
      const { [field]: _gone, ...without } = cancelled;
      assert.equal(order.safeParse(one({ cancelled: without })).success, false, field);
    }
    for (const reason of FAILURE_REASONS) {
      parsesBoth(order, one({ status: "failed", cancel: blockedBy("order_status"), failure: { reason } }));
    }
    const later = one({ status: "failed", cancel: blockedBy("order_status"), failure: { reason: "later" } });
    assert.ok(order.safeParse(later).success);
    assert.equal(strictOutput(order).safeParse(later).success, false);
    assert.equal(order.safeParse(one({ failure: {} })).success, false);
    // A failed item always says why: a reason not on record is `unknown`, never a null failure.
    const failed = { status: "failed", cancel: blockedBy("order_status") };
    assert.equal(order.safeParse(one({ ...failed, failure: null })).success, false);
    assert.equal(strictOutput(order).safeParse(one({ ...failed, failure: null })).success, false);
    assert.equal(orderList.safeParse({ data: [one({ ...failed, failure: null })], nextCursor: null }).success, false);
    parsesBoth(order, one({ ...failed, failure: { reason: "unknown" } }));
    // Every other status has none, and a status this build does not know is not held to the rule.
    parsesBoth(order, one({ failure: null }));
    assert.ok(order.safeParse(one({ status: "later", failure: null })).success);
    // An item always says both, null when they don't apply; the order says neither.
    for (const field of ["cancelled", "failure"] as const) {
      const { [field]: _gone, ...without } = hotelItemFixture;
      assert.equal(order.safeParse({ ...orderFixture, items: [without] }).success, false, field);
      assert.equal(strictOutput(order).safeParse({ ...orderFixture, [field]: null }).success, false, field);
    }
  });

  it("order_not_cancellable carries the order's cancel, the same object, and only a blocked one", () => {
    assert.equal(ERROR_DETAILS.order_not_cancellable.shape.cancel._zod.def, orderCancel._zod.def);
    // Something always blocks it: the service never answers this error for
    // an order that can be cancelled, paid or not.
    for (const cancel of [cancelNow, cancelUnpaid]) {
      const details = { orderId: ORD, status: "confirmed", cancel };
      assert.equal(ERROR_DETAILS.order_not_cancellable.safeParse(details).success, false);
      assert.equal(strictOutput(ERROR_DETAILS.order_not_cancellable).safeParse(details).success, false);
      assert.equal(errorEnvelope.safeParse(envelope("order_not_cancellable", details)).success, false);
    }
    // A blocker this build does not know is still a blocker.
    assert.ok(ERROR_DETAILS.order_not_cancellable.safeParse({ orderId: ORD, status: "confirmed", cancel: blockedBy("later"), items: [] }).success);
    for (const cancel of [blockedBy("service_ended"), blockedBy("payment_in_progress"), blockedBy("support_only")]) {
      parsesBoth(errorEnvelope, envelope("order_not_cancellable", { orderId: ORD, status: "confirmed", cancel, items: [] }));
      // It names its order: the call it leads to is that order's.
      assert.equal(errorEnvelope.safeParse(envelope("order_not_cancellable", { status: "confirmed", cancel, items: [] })).success, false);
      // And says the order's status, which words the blocker order_status.
      assert.equal(errorEnvelope.safeParse(envelope("order_not_cancellable", { orderId: ORD, cancel, items: [] })).success, false);
    }
    parsesBoth(errorEnvelope, envelope("order_not_cancellable", { orderId: ORD, status: "confirming", cancel: blockedBy("order_status"), items: [] }));
    assert.equal(errorEnvelope.safeParse(envelope("order_not_cancellable", { reason: "service_ended", items: [] })).success, false);
  });

  it("cancellation_changed carries the order's id and its cancel as it is now", () => {
    assert.equal(ERROR_DETAILS.cancellation_changed.shape.cancel._zod.def, orderCancel._zod.def);
    assert.deepEqual(Object.keys(ERROR_DETAILS.cancellation_changed.shape), ["orderId", "status", "cancel", "items"]);
    parsesBoth(errorEnvelope, envelope("cancellation_changed", { orderId: ORD, status: "confirmed", cancel: cancelNow, items: [] }));
    assert.equal(errorEnvelope.safeParse(envelope("cancellation_changed", { cancel: cancelNow })).success, false);
    assert.equal(errorEnvelope.safeParse(envelope("cancellation_changed", { orderId: ORD })).success, false);
    assert.equal(errorEnvelope.safeParse(envelope("cancellation_changed", undefined)).success, false);
  });

  it("both cancel errors say their cancel is the one asked for", () => {
    for (const code of ["cancellation_changed", "order_not_cancellable"] as const) {
      const said = ERROR_DETAILS[code].shape.cancel.description ?? "";
      assert.ok(said.startsWith("The cancel asked for as it is now (the listed items' together, or the order's)"), `${code}: ${said}`);
    }
    assert.match(ERROR_DETAILS.cancellation_changed.shape.cancel.description ?? "", /the penalty a cancellation now keeps and the refund it returns\.$/);
  });

  it("every error of a payment names its order", () => {
    for (const code of ["payment_credential_invalid", "payment_declined", "payment_action_required", "payment_method_unavailable"] as const) {
      assert.ok(Object.keys(ERROR_DETAILS[code].shape).includes("orderId"), code);
      const { orderId: _gone, ...without } = ERROR_FIXTURES[code] as { orderId: string };
      assert.equal(errorEnvelope.safeParse(envelope(code, without)).success, false, code);
    }
  });

  it("an error's locator is pointer, on the error and on each issue", () => {
    const located = envelope("invalid_request", ERROR_FIXTURES.invalid_request);
    parsesBoth(errorEnvelope, { error: { ...located.error, pointer: "/filters/amenities/0" } });
    assert.equal(strictOutput(errorEnvelope).safeParse({ error: { ...located.error, param: "/filters" } }).success, false);
    // The amenities refusal's own details are gone with it.
    for (const gone of [{ filterable: ["parking"] }, { share: { code: "spa", listedShare: 0.1 } }]) {
      const details = { ...(ERROR_FIXTURES.invalid_request as object), ...gone };
      assert.equal(strictOutput(errorEnvelope).safeParse(envelope("invalid_request", details)).success, false);
    }
  });

  it("every change field", () => {
    for (const [field, value] of [
      ["meals", meals],
      ["cancellation", cancellation],
      ["confirmation", confirmation],
      ["payAtProperty", payAtProperty],
    ] as const) {
      parsesBoth(offerChange, { field, previous: value, current: value, worse: false });
    }
    parsesBoth(offerChange, totalChange);
    const coupon = { name: "Welcome coupon", discount: usd("10.00"), total: usd("122.40"), onlyFor: null };
    parsesBoth(offerChange, { field: "coupon", previous: coupon, current: null, worse: true });
    // An unrecognized field still reads as a change.
    for (const field of ["price", "pay_at_property"]) {
      const change = { field, previous: 1, current: 2, worse: false };
      assert.ok(offerChange.safeParse(change).success, field);
      assert.equal(strictOutput(offerChange).safeParse(change).success, false, field);
    }
  });
  it("account", () => {
    parsesBoth(meResult, { userId: "user_1", email: null, name: "Ann", tier: "standard", merchant: null });
    parsesBoth(meResult, {
      userId: "user_2",
      email: "ops@acme.example",
      name: "Acme",
      tier: "merchant",
      merchant: {
        status: "active",
        credit: { limit: usd("50000.00"), used: usd("12345.60"), available: usd("37654.40") },
      },
    });
    parsesBoth(authConfig, {
      issuer: "https://clerk.fortrip.ai",
      clientId: "c",
      scopes: "openid email",
      deviceAuthorizationEndpoint: "https://clerk.fortrip.ai/oauth/device",
      tokenEndpoint: "https://clerk.fortrip.ai/oauth/token",
      revocationEndpoint: "https://clerk.fortrip.ai/oauth/revoke",
    });
  });
  it("an error envelope for every code", () => {
    for (const [code, details] of Object.entries(ERROR_FIXTURES)) {
      parsesBoth(errorEnvelope, envelope(code, details));
    }
    parsesBoth(errorEnvelope, envelope("destination_not_found", { reason: "no_match", name: "Atlantis", countryCode: "GR", nameAsText: 0 }));
    parsesBoth(errorEnvelope, envelope("destination_not_found", { reason: "unknown_id", placeId: "plc_9" }));
    parsesBoth(errorEnvelope, envelope("stay_unsupported", { reason: "mixed_occupancy" }));
    parsesBoth(errorEnvelope, envelope("stay_unsupported", { reason: "too_far_ahead", latestCheckIn: "2027-12-30" }));
  });
});

describe("open where the spec says, strict in server tests", () => {
  it("strictOutput(offer) rejects a supplier field the open offer keeps", () => {
    const leaked = { ...offerFixture, ratePlanCode: "RP1" };
    assert.equal((offer.parse(leaked) as Record<string, unknown>).ratePlanCode, "RP1");
    assert.equal(strictOutput(offer).safeParse(leaked).success, false);
  });

  it("keeps unknown enum values and union branches open", () => {
    const later = {
      ...orderFixture,
      status: "on_hold",
      items: [orderFixture.items[0], { type: "flight", flight: { number: "MU5101" } }],
    };
    assert.ok(order.safeParse(later).success);
    assert.equal(strictOutput(order).safeParse(later).success, false);
    const fee = { ...payAtProperty.items[0], kind: "parking_fee" };
    const withFee = { ...offerFixture, payAtProperty: { ...payAtProperty, items: [fee] } };
    assert.ok(offer.safeParse(withFee).success);
    assert.equal(strictOutput(offer).safeParse(withFee).success, false);
    assert.ok(offerChange.safeParse({ field: "room", previous: 1, current: 2 }).success);
    assert.ok(errorEnvelope.safeParse(envelope("teapot", { x: 1 })).success);
  });

  it("fails a malformed known branch instead of falling back", () => {
    assert.equal(
      offerChange.safeParse({ field: "total", previous: "132.40", current: usd("1.00"), worse: true }).success,
      false,
    );
    assert.equal(
      errorEnvelope.safeParse(envelope("destination_not_found", { reason: "unknown_id" })).success,
      false,
    );
    assert.equal(
      order.safeParse({ ...orderFixture, items: [{ type: "hotel", hotel: {} }] }).success,
      false,
    );
  });

  it("holds every code to §11's details: required where listed, none where the row shows –", () => {
    const strict = strictOutput(errorEnvelope);
    for (const [code, details] of Object.entries(ERROR_FIXTURES)) {
      if (details === undefined) {
        assert.equal(strict.safeParse(envelope(code, { x: 1 })).success, false, `${code} with details`);
      } else {
        assert.equal(errorEnvelope.safeParse(envelope(code, undefined)).success, false, `${code} without details`);
      }
    }
    assert.ok(errorEnvelope.safeParse(envelope("internal", { x: 1 })).success);
    assert.equal(strict.safeParse(envelope("teapot", undefined)).success, false);
  });

  it("search_too_broad carries the area's center: required, null for text-only searches", () => {
    const details = ERROR_FIXTURES.search_too_broad as Record<string, unknown>;
    const { center: _center, ...withoutCenter } = details;
    assert.equal(errorEnvelope.safeParse(envelope("search_too_broad", withoutCenter)).success, false);
    parsesBoth(errorEnvelope, envelope("search_too_broad", { ...details, center: null }));
  });
});

describe("shape rules", () => {
  it("no approx: a price is in one currency, in the search-hotel and offer shapes", () => {
    for (const [name, schema] of [
      ["search_hotels", searchResult],
      ["get_hotel_offers", hotelOffersResult],
    ] as const) {
      assert.doesNotMatch(JSON.stringify(jsonSchemaOf(schema)), /approx/, name);
    }
  });

  it("no basis: a fee payable at the property is its kind, its amount and whether it is mandatory", () => {
    assert.deepEqual(Object.keys(offer.shape.payAtProperty.shape.items.element.shape), ["kind", "amount", "mandatory"]);
  });

  it("an order has at least one item", () => {
    assert.equal(order.safeParse({ ...orderFixture, items: [] }).success, false);
  });

  it("an offer change list is never empty", () => {
    assert.equal(
      errorEnvelope.safeParse(envelope("offer_changed", { changes: [], offer: offerFixture, offerId: "off_Changed0000000000000" })).success,
      false,
    );
  });

  it("place kinds, policy topics and note codes are as listed", () => {
    assert.ok(place.safeParse(shanghai).success);
    assert.equal(POLICY_TOPICS.length, 15);
    assert.equal(POLICY_TOPICS.at(-1), "other");
    assert.ok(SEARCH_NOTE_CODES.includes("locality_available"));
    assert.equal(SEARCH_NOTE_CODES.length, 15);
    // A corrected text comes first: every other note is about the search of that text.
    assert.equal(SEARCH_NOTE_CODES[0], "text_corrected");
    // The Stay line says the prices are estimates: no note repeats it.
    assert.ok(!(SEARCH_NOTE_CODES as readonly string[]).includes("indicative_prices"));
  });

  it("details are declared for exactly the codes that carry them", () => {
    assert.deepEqual(Object.keys(ERROR_DETAILS).sort(), Object.keys(ERROR_CODES).sort());
    const withDetails = Object.entries(ERROR_FIXTURES)
      .filter(([, d]) => d !== undefined)
      .map(([code]) => code)
      .sort();
    const declared = Object.entries(ERROR_DETAILS)
      .filter(([, d]) => d !== null)
      .map(([code]) => code)
      .sort();
    assert.deepEqual(declared, withDetails);
  });
});

/** Every key an output schema declares. A new key fails the test below until it
 *  is listed here, so a name from outside the public vocabulary can't slip in. */
const PUBLIC_KEYS = new Set([
  "address", "adults", "available_instruments", "allInclusive", "amenities", "amount", "areaSqm",
  "basis", "beds", "business_profile", "bookable", "breakfastServed", "byCallLimit", "byFilters", "byLimit", "byNationality", "byRoomTypes",
  "cancel", "cancellation", "candidates", "candidatesTotal", "caption", "center", "changes",
  "checkIn", "checkInTimes", "checkOut", "checkOutTimes", "childrenAges", "city", "cityLike", "clientId",
  "code", "config", "confirmation", "confirmationNumber", "contact", "count", "countryCode",
  "coverage", "covers", "createdAt", "currency", "current", "data", "declineCode", "deposit", "description", "destination",
  "details", "deviceAuthorizationEndpoint", "disclosure", "distanceMeters", "dominated", "email",
  "environment", "error", "excludedNoFacilityData", "excludedNoPrice", "expiresAt", "field",
  "firstName", "freeCancellationEndsAt", "from", "fromPerRoomNight", "fromPerRoomStay", "fromTotal",
  "given", "guests", "guestsCoveredPerRoom", "handler", "hotel", "hotelId", "hotels", "id", "included", "includes", "indicativePrice",
  "issuer", "issues", "items", "kind", "known", "label", "lastName", "lat", "line",
  "latestCheckIn", "lng", "localName", "locale", "localities", "locality", "localityTotal", "location",
  "manageUrl", "mandatory", "matched", "max", "maxOccupancy", "meals", "members",
  "message", "min", "mode", "more", "name", "nameAsText", "nextCursor",
  "notes", "offer", "offerCount", "offerId", "offers", "omitted", "orderId", "otherMatches",
  "payAtProperty", "payment", "penalties", "penalty", "perRoomNight", "phone", "photo", "photos", "place", "placeId",
  "pointer", "policies", "poolLimit", "poolRadiusMeters", "population", "previous",
  "priced", "pricing", "radiusMeters", "radiusSource", "rateLimit", "readAt", "reason", "reference", "refund",
  "region", "requestId", "required", "resolution", "retryAfterSeconds",
  "retryable", "revocationEndpoint", "roomCount", "roomType", "roomTypeId", "roomTypes", "rooms", "schema", "scope", "scopes",
  "sort", "spec", "specialRequests", "stars", "startsAt", "status", "stay", "text", "textAnywhere", "timeZone",
  "tokenEndpoint", "topic", "total", "type", "unassigned", "unavailable", "unreadable",
  "unspecifiedMainMeals", "until", "updatedAt", "url", "userId", "version", "website", "window",
  "withPrice", "withinMaxRadius", "withinMinutes", "worse",
  // Orders and errors in 6.0.
  "at", "blockedBy", "cancelled", "expires_at", "failure", "limitPerHotel", "max_amount", "tokenRequest", "usageLimits",
  // A search note's details.
  "places",
  // A price match in 9.0.
  "checkAgainAfterSeconds", "emailTo", "note", "priceMatchId", "progressUrl", "seen", "site", "step", "terms", "via",
  "listed", "compared", "ours", "theirs", "difference", "cheaper", "inPersonFeesCounted", "ourInPersonFees", "couponUntil", "priceLockedUntil",
  "taxes", "addedTaxes", "paidInPerson", "same", "why", "onlyFor", "onOrder",
  // An order's history in 8.1.
  "by", "history", "saved", "succeededAt",
  // A merchant account: its credit line, and who pays an order.
  "available", "billing", "credit", "limit", "merchant", "tier", "used",
  // A coupon on an order in 8.2.
  "coupon", "couponRefused", "discount", "subtotal",
  "coupons", "minSpend", "off", "percent",
  // Orders of several items, and eSIMs, in 9.0.
  "itemId", "display", "title", "subtitle", "endsAt", "esim", "state", "installUrl", "installBy",
  "usage", "dataLeftGb", "measuredAt", "canAdd", "countries", "days", "replaces",
  "dataGb", "dataPer", "slowsToKbps", "addsTo", "daysFrom", "networks", "operator", "generation", "installWithinDays", "refundable", "tracksUsage", "price",
  // Whose estimate is for a bed each, in 9.0.
  "forBeds",
  // What a partly failed order charged, after the review of 9.0.
  "charged",
  // What an account's coupon covers, and whether an order's comes back, in 9.0.
  "categories", "returnsCoupon", "returned",
  // Points, in 9.0: an account's, and what they take off, earn and return.
  "points", "balance", "lastDay", "earns", "on", "returnsPoints", "returnedPoints",
  "back", "coming", "was",
  // What an unpaid order holds, and an order that came to more than offered.
  "held", "moreThanOffered", "offered",
  // Price watches in 9.0.
  "afterDiscounts", "checkedAt", "dropPercent", "droppedTotal", "emailTo", "outcome", "seenAt", "seenTotal", "watch", "watches", "watchId",
  "action", "assistant", "calls", "children", "order",
  // The dates priced and how many a call in history compared.
  "dates", "datesCompared",
  // What the user's account has, and their invite link, in 9.0.
  "firstOrderOnly", "friendGets", "invite", "link", "redeemed", "userGets",
]);

function propertyNames(node: JsonSchema, into = new Set<string>()): Set<string> {
  for (const [key, value] of Object.entries(node)) {
    if (key === "properties" && value && typeof value === "object") {
      for (const name of Object.keys(value)) into.add(name);
    }
    if (value && typeof value === "object") propertyNames(value as JsonSchema, into);
  }
  return into;
}

describe("no supplier fields", () => {
  it("every key an output schema declares is a listed public key", () => {
    for (const [name, schema] of Object.entries(OUTPUT_SCHEMAS)) {
      for (const key of propertyNames(jsonSchemaOf(schema))) assert.ok(PUBLIC_KEYS.has(key), `${name}.${key}`);
    }
  });

  it("every listed public key is declared by some output schema", () => {
    const used = new Set<string>();
    for (const schema of Object.values(OUTPUT_SCHEMAS)) for (const key of propertyNames(jsonSchemaOf(schema))) used.add(key);
    for (const key of PUBLIC_KEYS) assert.ok(used.has(key), key);
  });
});

/** The description at a dotted path of a published output schema: dots step
 *  into properties, and through the items of a list and the branches of a
 *  union or a nullable. */
function descriptionAt(schema: z.ZodType, path: string): string | undefined {
  return descriptionsAt(schema, path)[0];
}

/** Every description at a dotted path, as `descriptionAt` steps: the field's
 *  own first, then those of its items and branches. */
function descriptionsAt(schema: z.ZodType, path: string): string[] {
  const expand = (node: JsonSchema): JsonSchema[] => [
    node,
    ...((node.anyOf ?? node.oneOf ?? []) as JsonSchema[]).flatMap(expand),
    ...(node.items ? expand(node.items as JsonSchema) : []),
  ];
  let nodes: JsonSchema[] = [jsonSchemaOf(schema)];
  for (const part of path.split(".")) {
    nodes = nodes.flatMap(expand).flatMap((node) => {
      const child = (node.properties as Record<string, JsonSchema> | undefined)?.[part];
      return child ? [child] : [];
    });
  }
  return nodes
    .flatMap(expand)
    .map((node) => node.description as string | undefined)
    .filter((d): d is string => Boolean(d));
}

describe("field descriptions", () => {
  it("the payment token says when it is null, its cap from LIMITS", () => {
    const text = descriptionAt(order, "payment.tokenRequest") ?? "";
    assert.match(text, /^What to request a Stripe shared payment token with, for pay_order\. null when no token can pay this order: /);
    // Some orders started on the website, not every one.
    assert.match(text, /an order not in USD, some orders started on the Fortrip website, a total over \$/);
    assert.doesNotMatch(text, /website_checkout|own checkout/);
    assert.doesNotMatch(text, /an order from the Fortrip website/);
    assert.ok(text.includes(`a total over $${LIMITS.tokenPaymentMaxUsd}`), text);
    assert.match(text, /then the user pays by url\.$/);
  });

  it("the usage limits say they go into the token request as they are, each in Stripe's unit", () => {
    assert.match(
      descriptionAt(order, "payment.tokenRequest.usageLimits") ?? "",
      /^Stripe's usage limits for the token: copy these values as they are into the token request\.$/,
    );
    assert.match(descriptionAt(order, "payment.tokenRequest.usageLimits.max_amount") ?? "", /minor unit \(cents for usd\)/);
    assert.match(descriptionAt(order, "payment.tokenRequest.usageLimits.currency") ?? "", /lowercase/);
    assert.match(descriptionAt(order, "payment.tokenRequest.usageLimits.expires_at") ?? "", /Unix seconds/);
  });

  it("cancel explains everything that blocks it, and once what an order not paid reads; failure, every reason", () => {
    assert.match(descriptionAt(order, "cancel") ?? "", /an order not paid is cancelled for nothing, which closes it\.$/);
    for (const field of ["cancel.penalty", "cancel.refund"]) assert.doesNotMatch(descriptionAt(order, field) ?? "", /not paid|blockedBy/, field);
    const blocked = descriptionAt(order, "cancel.blockedBy") ?? "";
    for (const value of CANCEL_BLOCKERS) assert.ok(blocked.includes(value), value);
    const reason = descriptionAt(order, "items.failure.reason") ?? "";
    for (const value of FAILURE_REASONS) assert.ok(reason.includes(`${value}: `), value);
  });

  // The fields a caller acts on say what they mean, where the docs and an
  // MCP client read them: in the published JSON Schema.
  const described: Array<[string, z.ZodType, string[]]> = [
    [
      "offers",
      hotelOffersResult,
      [
        "dates.hotels.offers.confirmation",
        "dates.hotels.offers.confirmation.mode",
        "dates.hotels.offers.confirmation.withinMinutes",
        "dates.hotels.offers.total",
        "dates.hotels.offers.perRoomNight",
        "dates.hotels.offers.roomType",
        "dates.hotels.offers.cancellation",
        "dates.hotels.offers.cancellation.readAt",
        "dates.hotels.offers.meals",
        "dates.hotels.offers.meals.unspecifiedMainMeals",
        "dates.hotels.offers.meals.guestsCoveredPerRoom",
        "dates.hotels.offers.payAtProperty",
        "dates.hotels.offers.payAtProperty.items.kind",
        "dates.hotels.omitted",
        "dates.hotels.omitted.byNationality",
        "dates.hotels.omitted.byFilters",
        "dates.hotels.omitted.dominated",
        "dates.hotels.omitted.unreadable",
        "dates.hotels.omitted.byLimit",
        "dates.hotels.omitted.byCallLimit",
        "dates.hotels.omitted.byRoomTypes",
        "dates.hotels.fromTotal",
        "dates.hotels.roomTypes",
        "dates.hotels.roomTypes.fromTotal",
        "dates.unavailable.reason",
        "dates.unavailable.fromTotal",
      ],
    ],
    [
      "order",
      order,
      [
        "status",
        "total",
        "items.hotel.rooms.roomType",
        "items.hotel.rooms.meals",
        "items.hotel.cancellation",
        "items.hotel.confirmation",
        "items.hotel.payAtProperty",
        "payment.expiresAt",
        "payment.tokenRequest",
        "cancel",
        "cancel.penalty",
        "cancel.refund",
        "items",
        "items.itemId",
        "items.status",
        "items.display",
        "items.total",
        "items.cancel",
        "items.cancelled",
        "items.failure",
        "items.esim.state",
        "items.esim.installUrl",
        "items.esim.installBy",
        "items.esim.usage",
        "canAdd",
        "replaces",
      ],
    ],
    [
      "search",
      searchResult,
      [
        "text",
        "destination.scope",
        "pricing.covers",
        "data.indicativePrice",
        "data.indicativePrice.fromPerRoomNight",
        "data.indicativePrice.fromPerRoomStay",
        "coverage",
        "coverage.matched",
        "coverage.priced",
        "coverage.withPrice",
        "coverage.poolRadiusMeters",
        "coverage.excludedNoPrice",
        "coverage.excludedNoFacilityData",
        "coverage.withinMaxRadius",
        "coverage.textAnywhere",
        "coverage.localities",
        "coverage.nameAsText",
      ],
    ],
    ["hotel", hotel, ["roomTypes"]],
  ];
  for (const [name, schema, paths] of described) {
    it(`${name}: the fields a caller acts on say what they mean`, () => {
      for (const path of paths) assert.ok(descriptionAt(schema, path)?.trim(), `${name}.${path}`);
    });
  }

  it("explains every reason a hotel has no offers, nationality_restricted as a rate Fortrip can't book", () => {
    const text = descriptionAt(hotelOffersResult, "dates.unavailable.reason") ?? "";
    for (const reason of UNAVAILABLE_REASONS) assert.ok(text.includes(reason), reason);
    assert.match(text, /nationality_restricted \([^)]*nationalities[^)]*Fortrip can't book/);
    assert.match(text, /may_not_be_on_sale_yet \([^)]*far ahead[^)]*not known to be sold out/);
  });

  it("an offer's perRoomNight is the total divided by rooms and nights, for comparison only", () => {
    const text = descriptionAt(hotelOffersResult, "dates.hotels.offers.perRoomNight") ?? "";
    assert.match(text, /^total divided by the rooms and the nights, rounded: for comparison only\./);
    assert.match(text, /need not multiply back to total\.$/);
    assert.match(descriptionAt(hotelOffersResult, "dates.hotels.offers.total") ?? "", /what is charged/);
  });

  it("a search price says it is an estimate, not bookable, and that an offer says what is charged", () => {
    assert.equal(descriptionAt(searchResult, "data.indicativePrice"), "An estimate, not bookable: only an offer says what is charged.");
  });

  it("explains each fee kind and how the hotels on each date share the offers", () => {
    const kind = descriptionAt(hotelOffersResult, "dates.hotels.offers.payAtProperty.items.kind") ?? "";
    for (const value of FEE_KINDS) assert.ok(kind.includes(value), value);
    const shared = descriptionAt(hotelOffersResult, "dates.hotels.omitted.byCallLimit") ?? "";
    assert.ok(shared.includes(`share ${LIMITS.offersPerCallDefault} offers in all (${LIMITS.offersPerCallMax} when limitPerHotel is given)`), shared);
    assert.match(shared, /split evenly by hotel and date\.$/);
    assert.match(descriptionAt(hotelOffersResult, "dates.hotels.omitted.byLimit")!, /15.*one date.*3.*several dates/);
    assert.match(descriptionAt(hotelOffersResult, "dates.hotels.roomTypes")!, /the call priced more than one hotel or date/);
    assert.match(descriptionAt(hotelOffersResult, "dates.unavailable.roomTypes")!, /the call priced more than one hotel or date/);
  });

  it("scope is a search's destination scope and nothing else of a search", () => {
    const found: string[] = [];
    const walk = (node: unknown, path: string): void => {
      if (!node || typeof node !== "object") return;
      for (const [key, value] of Object.entries(node)) {
        if (key === "properties" && value && typeof value === "object") {
          for (const name of Object.keys(value)) if (name === "scope") found.push(path);
          for (const [name, child] of Object.entries(value)) walk(child, `${path}.${name}`);
        } else {
          walk(value, path);
        }
      }
    };
    walk(jsonSchemaOf(searchResult), "search");
    walk(jsonSchemaOf(ERROR_DETAILS.destination_ambiguous), "destination_ambiguous");
    assert.deepEqual([...new Set(found)], ["search.destination"]);
  });

  it("calls a locality a locality, never a hub", () => {
    for (const [name, schema] of Object.entries(OUTPUT_SCHEMAS)) {
      const descriptions: string[] = [];
      const collect = (node: unknown): void => {
        if (!node || typeof node !== "object") return;
        for (const [key, value] of Object.entries(node)) {
          if (key === "description" && typeof value === "string") descriptions.push(value);
          else collect(value);
        }
      };
      collect(jsonSchemaOf(schema));
      for (const text of descriptions) assert.doesNotMatch(text, /\bhubs?\b/i, `${name}: ${text}`);
    }
  });

  it("the payment link description: the page, who gets it, and the one reason it is null on an unpaid order awaiting payment", () => {
    const text = descriptionAt(order, "payment.url") ?? "";
    assert.equal(
      text,
      "The payment page, on fortrip.ai. Give it to this user only, exactly as returned. null while a payment is held (authorized) or when the order isn't awaiting payment, or, while it is and its payment is unpaid, while a payment is being processed: read the order again shortly, and don't give an earlier link.",
    );
    assert.doesNotMatch(text, /sign|anyone holding/i);
  });

  it("manageUrl is the order's page or null, and always said", () => {
    assert.ok(order.safeParse({ ...orderFixture, manageUrl: null }).success);
    assert.ok(strictOutput(order).safeParse({ ...orderFixture, manageUrl: null }).success);
    const { manageUrl: _gone, ...without } = orderFixture;
    assert.equal(order.safeParse(without).success, false);
    assert.equal(
      descriptionAt(order, "manageUrl"),
      "The order's page on fortrip.ai, for its signed-in owner; null when the account has no such page.",
    );
  });
});

describe("an offer has no expiry", () => {
  const fixtureText = (name: string) => readFileSync(new URL(`./fixtures/v1/${name}.json`, import.meta.url), "utf8");

  it("an offer has no expiry", () => {
    assert.equal("expiresAt" in offer.shape, false);
    for (const name of ["offers-named-room-types", "offers-one-hotel-room-types", "offers-two-hotels-one-unavailable"]) {
      assert.doesNotMatch(fixtureText(name), /"expiresAt"/, name);
    }
  });

  it("offer_expired is no error code, and has no details", () => {
    assert.equal(Object.hasOwn(ERROR_CODES, "offer_expired"), false);
    assert.equal(Object.hasOwn(ERROR_DETAILS, "offer_expired"), false);
  });

  // The strict copy: the open enum reads any reason. A price-match request on
  // an offer whose price moved answers offer_changed, as create_order does.
  it("offer_unavailable has no reason for a price that changed", () => {
    const details = (reason: string) => ({ offerId: "off_00000000000000000001", reason });
    assert.equal(strictOutput(ERROR_DETAILS.offer_unavailable).safeParse(details("price_changed")).success, false);
    for (const reason of ["sold_out", "refused"]) {
      assert.equal(strictOutput(ERROR_DETAILS.offer_unavailable).safeParse(details(reason)).success, true, reason);
    }
  });
});

describe("price match", () => {
  it("a match without what it gives is not a match", () => {
    const matched = fixture("price-match-matched");
    for (const status of ["matched", "partial"]) {
      assert.equal(priceMatch.safeParse({ ...matched, status, given: null }).success, false, status);
    }
    for (const status of ["checking", "declined"]) {
      assert.equal(priceMatch.safeParse({ ...matched, status }).success, false, status);
      assert.equal(priceMatch.safeParse({ ...matched, status, given: null }).success, true, status);
    }
    // One added later says for itself.
    for (const given of [matched.given, null]) assert.equal(priceMatch.safeParse({ ...matched, status: "queued", given }).success, true);
  });

  // Null says "does not apply" or "not on record"; a field left out is a broken answer.
  it("a price match and a price seen require every field except the coupon and points", () => {
    const strict = strictOutput(priceMatch);
    const matched = fixture("price-match-matched");
    assert.equal(strict.safeParse(matched).success, true);
    for (const status of ["matched", "partial"])
      assert.equal(strict.safeParse({ ...matched, status, given: null }).success, false);
    for (const key of Object.keys(priceMatch.shape)) {
      if (key === "coupon" || key === "points") continue;
      const { [key]: _, ...rest } = matched;
      assert.equal(strict.safeParse(rest).success, false, key);
    }
    for (const key of Object.keys(matched.seen[0])) {
      const { [key]: _, ...seen } = matched.seen[0];
      assert.equal(strict.safeParse({ ...matched, seen: [seen] }).success, false, key);
      const nullable = ["name", "terms", "addedTaxes", "paidInPerson", "total", "why"].includes(key);
      assert.equal(strict.safeParse({ ...matched, seen: [{ ...seen, [key]: null }] }).success, nullable, key);
    }
    const declined = fixture("price-match-declined-before-check");
    assert.equal(strict.safeParse(declined).success, true);
    assert.equal(declined.priceMatchId, null);
  });
});

describe("one answer for cancelling an order still being confirmed", () => {
  it("order_in_progress is no error code, and has no details", () => {
    assert.equal(Object.hasOwn(ERROR_CODES, "order_in_progress"), false);
    assert.equal(Object.hasOwn(ERROR_DETAILS, "order_in_progress"), false);
  });
});

// A non-refundable rate is not one answer: the supplier may take no cancellation
// of it, or take one that keeps the whole total. The order's cancel says which.
describe("a non-refundable rate reads either way", () => {
  it("blockedBy says a non-refundable rate may read cancellation_not_allowed, or no blocker and the whole total", () => {
    const description = orderCancel.shape.blockedBy.description ?? "";
    assert.ok(
      description.includes(
        "cancellation_not_allowed: the supplier takes no cancellation at all, even one that keeps the whole total; a non-refundable rate may read this, or no blocker and the whole total as the penalty.",
      ),
      description,
    );
  });
});

describe("the 9.0 order", () => {
  it("reads an order of a hotel and two eSIMs", () => {
    const o = strictOutput(order).parse(fixture("order-hotel-and-esims")) as any;
    assert.equal(o.items.length, 3);
    assert.deepEqual(o.items.map((i: any) => i.type), ["hotel", "esim", "esim"]);
    assert.equal(o.items[1].esim.state, "ready");
    assert.equal(o.items[1].display.title, "Japan 10 GB · 7 days");
    assert.equal("failure" in o, false);
  });

  it("holds an item's failure to its status", () => {
    const failed = { ...hotelItemFixture, status: "failed", failure: null };
    assert.equal(order.safeParse({ ...orderFixture, items: [failed] }).success, false);
    // An eSIM item too, and a failure only on a failed item.
    const paid = { ...orderFixture, status: "partial" };
    const esimFailed = { ...esimItemFixture, status: "failed", failure: null };
    assert.equal(order.safeParse({ ...paid, items: [hotelItemFixture, esimFailed] }).success, false);
    const confirmedWhy = { ...esimItemFixture, status: "confirmed", failure: { reason: "unknown" } };
    assert.equal(order.safeParse({ ...paid, items: [hotelItemFixture, confirmedWhy] }).success, false);
  });

  it("gives each item its own id, and never reads partial with one item", () => {
    const paid = { ...orderFixture, status: "confirmed" };
    const esim = { ...esimItemFixture, itemId: hotelItemFixture.itemId };
    assert.equal(order.safeParse({ ...paid, items: [hotelItemFixture, esim] }).success, false);
    assert.equal(order.safeParse({ ...paid, status: "partial" }).success, false);
  });

  it("closes an unpaid order whole: its items' cancel reads order_status", () => {
    const zeros = { ...hotelItemFixture, cancel: { blockedBy: null, penalty: usd("0.00"), refund: usd("0.00"), returnsCoupon: null } };
    assert.equal(order.safeParse({ ...orderFixture, items: [zeros] }).success, false);
    assert.ok(order.safeParse(orderFixture).success);
    // The blocker's enum stays open: a later version's blocker parses.
    const later = { ...hotelItemFixture, cancel: { blockedBy: "unpaid_whole", penalty: null, refund: null, returnsCoupon: null } };
    assert.ok(order.safeParse({ ...orderFixture, items: [later] }).success);
  });

  it("says what the coupon took off each item, and whether a cancellation brings it back", () => {
    const paid = { ...orderFixture, status: "confirmed" };
    const free = (returnsCoupon: boolean | null) => ({ blockedBy: null, penalty: usd("0.00"), refund: usd("132.40"), returnsCoupon });
    const item = (discount: unknown, returnsCoupon: boolean | null) => ({ ...hotelItemFixture, status: "confirmed", discount, cancel: free(returnsCoupon) });
    for (const returnsCoupon of [true, false]) parsesBoth(order, { ...paid, items: [item(usd("20.00"), returnsCoupon)], cancel: free(returnsCoupon) });
    parsesBoth(order, { ...paid, items: [item(null, null)], cancel: free(null) });
    // Cancelling an item the coupon is not on does nothing to it: neither yes nor no.
    for (const returnsCoupon of [true, false]) {
      assert.equal(order.safeParse({ ...paid, items: [item(null, returnsCoupon)] }).success, false);
      assert.equal(order.safeParse({ ...paid, items: [{ ...esimItemFixture, status: "confirmed", cancel: free(returnsCoupon) }] }).success, false);
    }
    const { discount: _gone, ...without } = hotelItemFixture;
    assert.equal(order.safeParse({ ...orderFixture, items: [without] }).success, false);
  });

  it("takes a display date without a time, never one made up", () => {
    const dated = { ...hotelItemFixture, display: { ...hotelItemFixture.display, startsAt: "2026-11-10", endsAt: "2026-11-12" } };
    assert.ok(strictOutput(order).safeParse({ ...orderFixture, items: [dated] }).success);
    const wrong = { ...hotelItemFixture, display: { ...hotelItemFixture.display, startsAt: "2026-11-10 15:00" } };
    assert.equal(order.safeParse({ ...orderFixture, items: [wrong] }).success, false);
    const untitled = { ...hotelItemFixture, display: { ...hotelItemFixture.display, title: "" } };
    assert.equal(order.safeParse({ ...orderFixture, items: [untitled] }).success, false);
  });

  it("says a ready eSIM can be one taken off a phone unused", () => {
    assert.match(esimFields.shape.state.description ?? "", / ready: can be installed, including one taken off a phone before it was used\. /);
  });

  it("takes an eSIM's install-by as an instant", () => {
    const at = (installBy: string) => ({ ...esimItemFixture, esim: { ...esimItemFixture.esim, installBy } });
    const paid = { ...orderFixture, status: "confirmed" };
    assert.ok(strictOutput(order).safeParse({ ...paid, items: [at("2027-01-09T08:30:00Z")] }).success);
    assert.equal(order.safeParse({ ...paid, items: [at("2027-01-09")] }).success, false);
  });

  it("says what a partly failed order charged", () => {
    const mixed = strictOutput(order).parse(fixture("order-mixed-outcome")) as any;
    assert.deepEqual(mixed.payment.charged, usd("25.98"));
    assert.deepEqual(mixed.total, usd("385.98"));
    const { charged: _gone, ...without } = orderFixture.payment;
    assert.equal(order.safeParse({ ...orderFixture, payment: without }).success, false);
  });

  it("an item's offerId is not null", () => {
    const { offerId, ...without } = hotelItemFixture;
    assert.equal(order.parse(orderFixture).items[0]!.offerId, offerId);
    for (const item of [without, { ...without, offerId: null }]) {
      const value = { ...orderFixture, items: [item] };
      assert.equal(order.safeParse(value).success, false);
      assert.equal(strictOutput(order).safeParse(value).success, false);
    }
  });

  it("takes more than ten items: the limit is the input's, so a later version can raise it", () => {
    const many = Array.from({ length: 11 }, (_, i) => ({ ...esimItemFixture, itemId: `itm_e${i}` }));
    assert.ok(order.safeParse({ ...orderFixture, status: "confirmed", items: many }).success);
  });

  it("has no separate price match on the item or ordered event and no price_matched refusal", () => {
    assert.ok(strictOutput(order).safeParse(orderFixture).success);
    assert.equal(strictOutput(order).safeParse(withHotel(orderFixture, { priceMatch: priceMatchFixture })).success, false);
    assert.equal((COUPON_REFUSALS as readonly string[]).includes("price_matched"), false);
    const ordered = { type: "ordered", at: "2026-12-10T08:00:00Z", by: "assistant", priceMatch: priceMatchFixture };
    assert.equal(strictOutput(orderEvent).safeParse(ordered).success, false);
  });

  it("keeps canAdd and replaces optional", () => {
    assert.ok(order.safeParse(orderFixture).success);
    assert.ok(order.safeParse({ ...orderFixture, canAdd: [{ type: "esim", countries: ["JP"], days: 3 }] }).success);
    // A type a later minor version adds is kept, whatever its fields.
    assert.ok(order.safeParse({ ...orderFixture, canAdd: [{ type: "activity", city: "Tokyo" }] }).success);
    assert.ok(order.safeParse({ ...orderFixture, replaces: { orderId: "ord_old1", reference: "FT-7KQ2MX9P" } }).success);
  });
});

describe("the error details of an order of several items", () => {
  const esimChanges = [{ field: "total", previous: usd("12.99"), current: usd("13.49"), worse: true }];
  const notCancellable = { orderId: "ord_1", status: "confirmed", cancel: { blockedBy: "cancellation_not_allowed", penalty: null, refund: null, returnsCoupon: null } };
  const free = { blockedBy: null, penalty: usd("0.00"), refund: usd("12.99"), returnsCoupon: null };

  it("gives the error details of an order of several items", () => {
    assert.ok(ERROR_DETAILS.offer_changed.safeParse({ offerId: "off_e1", changes: esimChanges, offer: null }).success);
    assert.ok(ERROR_DETAILS.offer_already_ordered.safeParse({ orderId: null, reference: null }).success);
    assert.ok(ERROR_DETAILS.order_not_cancellable.safeParse({ ...notCancellable, items: [{ itemId: "itm_1", cancel: free }] }).success);
    const changed = { orderId: "ord_1", status: "partial", cancel: free };
    assert.ok(ERROR_DETAILS.cancellation_changed.safeParse({ ...changed, items: [{ itemId: "itm_1", cancel: free }] }).success);
    assert.equal(ERROR_DETAILS.cancellation_changed.safeParse(changed).success, false);
  });
});

describe("an account's coupon", () => {
  const coupon = {
    name: "Welcome coupon",
    categories: ["hotel"],
    off: { kind: "amount", amount: { amount: "20.00", currency: "USD" } },
    minSpend: { amount: "100.00", currency: "USD" },
    expiresAt: null,
    onlyFor: null,
    firstOrderOnly: false,
  };

  it("onlyFor can name one booking or be null", () => {
    for (const onlyFor of ["Superior King, Novotel Bangkok, Jan 19-21", null])
      assert.ok(strictOutput(accountCoupon).safeParse({ ...coupon, onlyFor }).success);
    assert.equal(accountCoupon.safeParse({ ...coupon, onlyFor: true }).success, false);
  });

  it("says what it covers, by item type, and takes a type a later version adds", () => {
    assert.ok(strictOutput(accountCoupon).safeParse(coupon).success);
    assert.ok(accountCoupon.safeParse({ ...coupon, categories: ["hotel", "esim", "activity"] }).success);
    const { categories: _gone, ...without } = coupon;
    assert.equal(accountCoupon.safeParse(without).success, false);
    assert.equal(accountCoupon.safeParse({ ...coupon, categories: [] }).success, false);
  });
});
