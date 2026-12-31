import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { z } from "zod";

import { addIsoDateDays } from "../src/dates.ts";
import { GUEST_NAME_MESSAGE } from "../src/guest-name.ts";
import {
  cancelOrderInput,
  createOrderInput,
  destination,
  getHotelInput,
  getOrderInput,
  hotelOffersInput,
  listOrdersInput,
  manageAccountInput,
  offersPerHotel,
  payOrderInput,
  manageEsimInput,
  searchEsimsInput,
  searchHotelsInput,
  stay,
  watchPriceInput,
} from "../src/inputs.ts";
import { CURRENCIES, LIMITS } from "../src/limits.ts";
import { AMENITY_CODES, FILTERABLE_AMENITIES } from "../src/vocabulary.ts";

// The production bundle never runs zod's `config(en())`: every message
// asserted here must be our own.
z.config({ localeError: undefined });

type Issue = { path: string; message: string };

function issuesOf(schema: z.ZodType, value: unknown): Issue[] | null {
  const result = schema.safeParse(value);
  return result.success
    ? null
    : result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      }));
}

/** The issues for `value`; fails if it passes or an issue reads "Invalid input". */
function refusalOf(schema: z.ZodType, value: unknown): Issue[] {
  const issues = issuesOf(schema, value);
  assert.ok(issues, `should fail: ${JSON.stringify(value)}`);
  for (const issue of issues) {
    assert.notEqual(issue.message, "Invalid input", JSON.stringify(value));
  }
  return issues;
}

function assertAccepted(schema: z.ZodType, value: unknown) {
  assert.equal(issuesOf(schema, value), null, JSON.stringify(value));
}

function assertRefusedAt(schema: z.ZodType, value: unknown, path: string) {
  const issues = refusalOf(schema, value);
  assert.ok(
    issues.some((issue) => issue.path === path),
    `expected an issue at "${path}", got ${JSON.stringify(issues)}`,
  );
}

const today = new Date().toISOString().slice(0, 10);
const checkIn = addIsoDateDays(today, 30);
const checkOut = addIsoDateDays(today, 32);
const room = { adults: 2, childrenAges: [] };
const goodStay = { checkIn, checkOut, rooms: [room] };
const tokyo = {
  kind: "place_name",
  name: "Tokyo",
  countryCode: "JP",
} as const;
const hotel = "htl_aaaaaaaaaaaaaaaaaaaa";
const offer = "off_aaaaaaaaaaaaaaaaaaaa";

describe("a note for the next assistant", () => {
  const order = { items: [{ offerId: offer }], contact: { name: "Ada", email: "ada@example.com" } };
  for (const [name, schema, input] of [
    ["search_hotels", searchHotelsInput, { text: "Kyoto" }],
    ["get_hotel_offers", hotelOffersInput, { hotelIds: [hotel], dates: [{ checkIn, checkOut }], rooms: [room] }],
    ["search_esims", searchEsimsInput, { countries: ["JP"] }],
    ["create_order", createOrderInput, order],
    ["watch_price", watchPriceInput, { offerId: offer }],
    ["manage_account", manageAccountInput, {}],
    ["manage_account with a code", manageAccountInput, { redeem: "SPRING15" }],
  ] as const) {
    it(`${name} accepts no note, an empty one or the whole text for the service to cut`, () => {
      assertAccepted(schema, input);
      for (const note of ["", "要有电梯。", "x".repeat(5000)]) {
        assert.equal(schema.parse({ ...input, note }).note, note);
      }
      assertRefusedAt(schema, { ...input, note: 1 }, "note");
    });
  }

  it("get_hotel refuses a note that would go in the URL", () => {
    assertAccepted(getHotelInput, { hotelId: hotel });
    assert.deepEqual(refusalOf(getHotelInput, { hotelId: hotel, note: "quiet" }), [{ path: "", message: "Unknown field: note" }]);
  });
});

type Json = {
  description?: string;
  properties?: Record<string, Json>;
  items?: Json;
  anyOf?: Json[];
  oneOf?: Json[];
  [key: string]: unknown;
};

/** Dotted paths of every property that has no description, branches of a union included. */
function undescribed(schema: Json, prefix = ""): string[] {
  const missing: string[] = [];
  for (const [name, property] of Object.entries(schema.properties ?? {})) {
    const path = `${prefix}${name}`;
    if (!property.description?.trim()) missing.push(path);
    missing.push(...undescribed(property, `${path}.`));
  }
  if (schema.items) missing.push(...undescribed(schema.items, `${prefix}[].`));
  for (const branch of [...(schema.anyOf ?? []), ...(schema.oneOf ?? [])]) {
    missing.push(...undescribed(branch, prefix));
  }
  return missing;
}

describe("every request field has a description", () => {
  for (const [name, schema] of [
    ["searchHotelsInput", searchHotelsInput],
    ["getHotelInput", getHotelInput],
    ["hotelOffersInput", hotelOffersInput],
    ["createOrderInput", createOrderInput],
    ["getOrderInput", getOrderInput],
    ["listOrdersInput", listOrdersInput],
    ["cancelOrderInput", cancelOrderInput],
    ["payOrderInput", payOrderInput],
    ["stay", stay],
    ["destination", destination],
  ] as const) {
    it(name, () => {
      const json = z.toJSONSchema(schema, { io: "input" }) as Json;
      assert.deepEqual(undescribed(json), []);
      // A locality is a locality: "hub" is only the name of a field.
      assert.doesNotMatch(JSON.stringify(json), /"description":"[^"]*\bhubs?\b/i);
    });
  }

  it("reaches nested fields, array items and union branches", () => {
    const search = z.toJSONSchema(searchHotelsInput, { io: "input" }) as Json;
    assert.ok(search.properties?.filters?.properties?.stars?.properties?.min);
    assert.ok(search.properties?.stay?.properties?.rooms?.items);
    const order = z.toJSONSchema(createOrderInput, { io: "input" }) as Json;
    assert.ok(
      order.properties?.items?.items?.properties?.hotel?.properties?.rooms
        ?.items?.properties?.guests?.items?.properties?.firstName?.description,
    );
  });
});

describe("amenity codes", () => {
  it("the filterable ones come first and are the nine of §7.7", () => {
    assert.deepEqual(
      [...FILTERABLE_AMENITIES],
      [
        "parking",
        "wifi",
        "laundry",
        "restaurant",
        "room_service",
        "bar",
        "non_smoking",
        "business_center",
        "pool",
      ],
    );
    assert.deepEqual(AMENITY_CODES.slice(0, 9), FILTERABLE_AMENITIES);
    assert.deepEqual(AMENITY_CODES.slice(9), [
      "airport_shuttle",
      "spa",
      "gym",
      "accessible",
      "ev_charging",
      "air_conditioning",
      "pets_allowed",
      "kitchen",
      "other",
    ]);
  });
});

describe("stay", () => {
  it("accepts one to eight rooms, and any check-out after check-in", () => {
    assertAccepted(stay, goodStay);
    assertAccepted(stay, {
      checkIn,
      checkOut: addIsoDateDays(checkIn, LIMITS.nights),
      rooms: Array.from({ length: 8 }, () => ({
        adults: 8,
        childrenAges: [0, 17, 5, 5],
      })),
    });
  });

  it("refuses a bad party", () => {
    assertRefusedAt(stay, { ...goodStay, rooms: [] }, "rooms");
    assertRefusedAt(
      stay,
      { ...goodStay, rooms: Array.from({ length: 9 }, () => room) },
      "rooms",
    );
    assertRefusedAt(
      stay,
      { ...goodStay, rooms: [{ adults: 0, childrenAges: [] }] },
      "rooms.0.adults",
    );
    assertRefusedAt(
      stay,
      { ...goodStay, rooms: [{ adults: 9, childrenAges: [] }] },
      "rooms.0.adults",
    );
    assertRefusedAt(
      stay,
      { ...goodStay, rooms: [{ adults: 2, childrenAges: [1, 2, 3, 4, 5] }] },
      "rooms.0.childrenAges",
    );
    assertRefusedAt(
      stay,
      { ...goodStay, rooms: [{ adults: 2, childrenAges: [18] }] },
      "rooms.0.childrenAges.0",
    );
    assertRefusedAt(
      stay,
      { ...goodStay, rooms: [{ adults: 2 }] },
      "rooms.0.childrenAges",
    );
  });

  it("asks for an empty childrenAges when a room has no children", () => {
    const missing = refusalOf(stay, { ...goodStay, rooms: [{ adults: 2 }] });
    assert.deepEqual(missing, [
      {
        path: "rooms.0.childrenAges",
        message: "childrenAges must list each child's age (0 to 17) in this room, at most 4; with no children in the room, send an empty list: []",
      },
    ]);
    assert.deepEqual(refusalOf(stay, { ...goodStay, rooms: [{ adults: 2, childrenAges: 0 }] }), missing);
    assertAccepted(stay, { ...goodStay, rooms: [{ adults: 2, childrenAges: [] }] });
  });

  it("refuses a check-out that is not after check-in, and a date that is not a date", () => {
    for (const checkOut of [checkIn, addIsoDateDays(checkIn, -1)]) {
      assert.deepEqual(refusalOf(stay, { ...goodStay, checkOut }), [
        { path: "checkOut", message: "checkOut must be after the check-in date" },
      ]);
    }
    assertRefusedAt(stay, { ...goodStay, checkIn: "2026-02-30" }, "checkIn");
  });

  // One ceiling, and one answer for a stay over it: the service's
  // stay_unsupported (max_nights), on every entry that takes a stay. The
  // schema counts no nights, so no stay is refused twice in two ways.
  it("takes a stay longer than the ceiling: the service answers stay_unsupported for it", () => {
    assert.equal(LIMITS.nights, 15);
    for (const nights of [LIMITS.nights + 1, 30, 31, 400]) {
      assertAccepted(stay, { ...goodStay, checkOut: addIsoDateDays(checkIn, nights) });
    }
    assert.equal(
      stay.shape.checkOut.description,
      "Check-out date in the hotel's calendar, yyyy-MM-dd, after check-in. Stays are 1 to 15 nights; a longer one answers stay_unsupported (max_nights): ask the user whether to split it into consecutive stays.",
    );
  });

  it("names an unknown key", () => {
    const issues = refusalOf(stay, { ...goodStay, nights: 2 });
    assert.equal(issues[0]?.message, "Unknown field: nights");
  });
});

describe("destination", () => {
  it("accepts each of the five kinds", () => {
    for (const value of [
      tokyo,
      { ...tokyo, radiusMeters: 500 },
      { kind: "place", placeId: "plc_1850147" },
      { kind: "place", placeId: "plc_1850147", radiusMeters: 80_000 },
      { kind: "point", location: { lat: 35.68, lng: 139.69 }, radiusMeters: 1 },
      { kind: "country", countryCode: "JP" },
      { kind: "locality", placeId: "plc_1", radiusMeters: 8_000 },
    ]) {
      assertAccepted(destination, value);
    }
  });

  it("holds the radius to 1 to 80000 meters", () => {
    for (const radiusMeters of [80_001, 0, -1, 1.5, "100"]) {
      assertRefusedAt(
        destination,
        { kind: "locality", placeId: "plc_1", radiusMeters },
        "radiusMeters",
      );
    }
  });

  it("refuses a country with a radius, a bad code, a bad place id and a bad point", () => {
    assert.equal(
      refusalOf(destination, {
        kind: "country",
        countryCode: "JP",
        radiusMeters: 5,
      })[0]?.message,
      "Unknown field: radiusMeters",
    );
    assertRefusedAt(
      destination,
      { ...tokyo, countryCode: "jp" },
      "countryCode",
    );
    assertRefusedAt(
      destination,
      { ...tokyo, countryCode: "JPN" },
      "countryCode",
    );
    assertRefusedAt(destination, { ...tokyo, name: "" }, "name");
    assertRefusedAt(
      destination,
      { kind: "place", placeId: "1850147" },
      "placeId",
    );
    assertRefusedAt(
      destination,
      { kind: "point", location: { lat: 91, lng: 0 } },
      "location.lat",
    );
    assertRefusedAt(
      destination,
      { kind: "point", location: { lat: 0, lng: 181 } },
      "location.lng",
    );
  });

  it("answers an unknown kind by listing the kinds", () => {
    const issues = refusalOf(destination, { kind: "city", name: "x" });
    assert.match(
      issues[0]?.message ?? "",
      /place_name, place, point, country, locality/,
    );
    refusalOf(destination, "Tokyo");
  });
});

describe("searchHotelsInput", () => {
  it("accepts a destination or text, with or without a stay", () => {
    assertAccepted(searchHotelsInput, { destination: tokyo });
    assertAccepted(searchHotelsInput, { text: "ritz" });
    assertAccepted(searchHotelsInput, { destination: tokyo, stay: goodStay });
    assertAccepted(searchHotelsInput, {
      destination: tokyo,
      stay: goodStay,
      pricing: "indicative",
      filters: {
        stars: { min: 3.5, max: 5 },
        amenities: ["pool", "wifi"],
        price: { maxPerRoomNight: { amount: "200.00", currency: "CNY" } },
      },
      sort: "price_asc",
      limit: 50,
      locale: "zh",
      currency: "CNY",
    });
  });

  it("needs a destination or text on a first page", () => {
    assertRefusedAt(searchHotelsInput, {}, "destination");
    assertRefusedAt(searchHotelsInput, { stay: goodStay }, "destination");
    assertRefusedAt(searchHotelsInput, { text: "  " }, "text");
    assertRefusedAt(
      searchHotelsInput,
      { text: "x".repeat(LIMITS.textLength + 1) },
      "text",
    );
  });

  it("a next page takes only a cursor, a limit and a note", () => {
    assertAccepted(searchHotelsInput, { cursor: "c" });
    assertAccepted(searchHotelsInput, { cursor: "c", limit: 10 });
    assertAccepted(searchHotelsInput, { cursor: "c", note: "quiet" });
    assertAccepted(searchHotelsInput, { cursor: "c", limit: 10, note: "" });
    assertRefusedAt(searchHotelsInput, { cursor: "c", note: "quiet", sort: "distance" }, "sort");
    assertRefusedAt(searchHotelsInput, { cursor: "c", text: "x" }, "text");
    assertRefusedAt(
      searchHotelsInput,
      { cursor: "c", destination: tokyo },
      "destination",
    );
    assertRefusedAt(
      searchHotelsInput,
      { cursor: "c", sort: "distance" },
      "sort",
    );
    assertRefusedAt(searchHotelsInput, { cursor: "c", locale: "en" }, "locale");
    assertRefusedAt(searchHotelsInput, { cursor: "" }, "cursor");
  });

  it("limit runs from 1 to 50 and is not defaulted by the schema", () => {
    assertRefusedAt(searchHotelsInput, { text: "x", limit: 0 }, "limit");
    assertRefusedAt(searchHotelsInput, { text: "x", limit: 51 }, "limit");
    assertAccepted(searchHotelsInput, { text: "x", limit: 50 });
    assertRefusedAt(searchHotelsInput, { text: "x", limit: 1.5 }, "limit");
    const parsed = searchHotelsInput.parse({ cursor: "c" });
    assert.equal("limit" in parsed ? parsed.limit : undefined, undefined);
  });

  it("distance needs a destination; relevance needs no text", () => {
    assertRefusedAt(searchHotelsInput, { text: "x", sort: "distance" }, "sort");
    assertAccepted(searchHotelsInput, {
      destination: tokyo,
      sort: "distance",
    });
    assertAccepted(searchHotelsInput, {
      destination: tokyo,
      sort: "relevance",
    });
    assertAccepted(searchHotelsInput, { text: "x", sort: "relevance" });
    assertRefusedAt(searchHotelsInput, { text: "x", sort: "cheapest" }, "sort");
  });

  it("price sorts and the price filter need indicative pricing, which needs a stay", () => {
    const price = { maxPerRoomNight: { amount: "200", currency: "USD" } };
    assertRefusedAt(
      searchHotelsInput,
      { destination: tokyo, sort: "price_asc" },
      "sort",
    );
    assertRefusedAt(
      searchHotelsInput,
      {
        destination: tokyo,
        stay: goodStay,
        pricing: "none",
        sort: "price_desc",
      },
      "sort",
    );
    assertRefusedAt(
      searchHotelsInput,
      {
        destination: tokyo,
        stay: goodStay,
        pricing: "none",
        filters: { price },
      },
      "filters.price",
    );
    assertRefusedAt(
      searchHotelsInput,
      { destination: tokyo, filters: { price } },
      "filters.price",
    );
    assertAccepted(searchHotelsInput, {
      destination: tokyo,
      stay: goodStay,
      filters: { price },
      sort: "price_desc",
    });
    assertRefusedAt(
      searchHotelsInput,
      { destination: tokyo, pricing: "indicative" },
      "stay",
    );
    assertAccepted(searchHotelsInput, {
      destination: tokyo,
      stay: goodStay,
      pricing: "none",
    });
  });

  it("a price bound may be in any currency we take, whatever the search is in", () => {
    const search = (bound: string, currency?: string) => ({
      destination: tokyo,
      stay: goodStay,
      ...(currency && { currency }),
      filters: { price: { maxPerRoomNight: { amount: "150", currency: bound } } },
    });
    for (const bound of CURRENCIES) {
      assertAccepted(searchHotelsInput, search(bound));
      assertAccepted(searchHotelsInput, search(bound, "EUR"));
    }
    assertRefusedAt(searchHotelsInput, search("NZD", "EUR"), "filters.price.maxPerRoomNight.currency");
  });

  it("the price filter takes a minimum, a maximum or both, in one currency and in order", () => {
    const search = (price: object) => ({ destination: tokyo, stay: goodStay, filters: { price } });
    const cny = (amount: string) => ({ amount, currency: "CNY" });
    for (const price of [
      { minPerRoomNight: cny("150") },
      { maxPerRoomNight: cny("250") },
      { minPerRoomNight: cny("150"), maxPerRoomNight: cny("250") },
      { minPerRoomNight: cny("200"), maxPerRoomNight: cny("200.00") },
      // As numbers, not as text: "90" comes after "250".
      { minPerRoomNight: cny("90"), maxPerRoomNight: cny("250") },
    ]) {
      assertAccepted(searchHotelsInput, search(price));
    }
    assertRefusedAt(searchHotelsInput, search({}), "filters.price");
    assertRefusedAt(
      searchHotelsInput,
      search({ minPerRoomNight: cny("250"), maxPerRoomNight: cny("90") }),
      "filters.price.maxPerRoomNight",
    );
    assertRefusedAt(
      searchHotelsInput,
      search({ minPerRoomNight: { amount: "20", currency: "USD" }, maxPerRoomNight: cny("250") }),
      "filters.price.minPerRoomNight.currency",
    );
    assertRefusedAt(
      searchHotelsInput,
      { destination: tokyo, filters: { price: { minPerRoomNight: cny("150") } } },
      "filters.price",
    );
  });

  it("stars run from 1 to 5 in half steps, min not above max", () => {
    for (const stars of [{ min: 4 }, { max: 4.5 }, { min: 1, max: 1 }, {}]) {
      assertAccepted(searchHotelsInput, { text: "x", filters: { stars } });
    }
    for (const [stars, path] of [
      [{ min: 0.5 }, "filters.stars.min"],
      [{ min: 3.7 }, "filters.stars.min"],
      [{ max: 5.5 }, "filters.stars.max"],
      [{ min: 4, max: 3 }, "filters.stars.max"],
    ] as const) {
      assertRefusedAt(
        searchHotelsInput,
        { text: "x", filters: { stars } },
        path,
      );
    }
  });

  it("amenities take only the codes that can filter, up to nine", () => {
    for (const code of FILTERABLE_AMENITIES) {
      assertAccepted(searchHotelsInput, {
        text: "x",
        filters: { amenities: [code] },
      });
    }
    assertAccepted(searchHotelsInput, {
      text: "x",
      filters: { amenities: [...FILTERABLE_AMENITIES] },
    });
    // A code a hotel can list but a search cannot filter by, and one nobody has.
    for (const code of [...AMENITY_CODES.slice(FILTERABLE_AMENITIES.length), "sauna"]) {
      assert.deepEqual(
        refusalOf(searchHotelsInput, {
          text: "x",
          filters: { amenities: [code] },
        }),
        [
          {
            path: "filters.amenities.0",
            message: `Each amenity must be one of: ${FILTERABLE_AMENITIES.join(", ")}`,
          },
        ],
        code,
      );
    }
    assert.deepEqual(
      refusalOf(searchHotelsInput, {
        text: "x",
        filters: { amenities: [...FILTERABLE_AMENITIES, "pool"] },
      }),
      [
        {
          path: "filters.amenities",
          message: `amenities must list 1 to 9 codes from: ${FILTERABLE_AMENITIES.join(", ")}`,
        },
      ],
    );
    assertRefusedAt(searchHotelsInput, { text: "x", filters: { amenities: [] } }, "filters.amenities");
  });

  it("describes the amenities filter by what it takes, with the codes in the schema", () => {
    const json = z.toJSONSchema(searchHotelsInput, { io: "input" }) as Json;
    const amenities = json.properties?.filters?.properties?.amenities;
    assert.deepEqual(amenities?.items?.enum, [...FILTERABLE_AMENITIES]);
    assert.equal(
      amenities?.description,
      "Amenities every hotel must list, 1 to 9 of the codes a search can filter by. A hotel's own amenities can hold other codes.",
    );
  });

  // The schema holds no clock: a check-in that has passed is the service's
  // to answer (stay_in_past), as it is for offers, and the same input parses
  // the same on any day.
  it("takes a check-in in the past: the service answers stay_in_past for it", () => {
    assertAccepted(searchHotelsInput, {
      destination: tokyo,
      stay: { checkIn: "2020-01-01", checkOut: "2020-01-02", rooms: [room] },
    });
  });

  it("a party with different rooms is fine, and so is a stay over the ceiling: the service answers for it", () => {
    assertAccepted(searchHotelsInput, {
      destination: tokyo,
      stay: {
        checkIn,
        checkOut: addIsoDateDays(checkIn, 30),
        rooms: [room, { adults: 1, childrenAges: [3] }],
      },
    });
  });

  it("names an unknown key", () => {
    assert.equal(
      refusalOf(searchHotelsInput, { text: "x", page: 2 })[0]?.message,
      "Unknown field: page",
    );
    assert.equal(
      refusalOf(searchHotelsInput, {
        text: "x",
        filters: { brand: "hilton" },
      })[0]?.message,
      "Unknown field: brand",
    );
  });
});

describe("getHotelInput", () => {
  it("takes a hotel id, include and locale", () => {
    assertAccepted(getHotelInput, { hotelId: hotel });
    assertAccepted(getHotelInput, {
      hotelId: hotel,
      include: "roomTypes",
      locale: "zh",
    });
    assertRefusedAt(getHotelInput, { hotelId: "12345" }, "hotelId");
    // `rooms` is a stay's rooms; a hotel's list is its room types.
    const includeMessage = 'include must be one of: roomTypes, sent as the value itself ("roomTypes"), not a list';
    assert.deepEqual(refusalOf(getHotelInput, { hotelId: hotel, include: "rooms" }), [
      { path: "include", message: includeMessage },
    ]);
    // It takes the value, not a list of values: the refusal says so.
    assert.deepEqual(refusalOf(getHotelInput, { hotelId: hotel, include: ["roomTypes"] }), [
      { path: "include", message: includeMessage },
    ]);
    assertRefusedAt(
      getHotelInput,
      { hotelId: hotel, include: "photos" },
      "include",
    );
    assertRefusedAt(getHotelInput, { hotelId: hotel, locale: "fr" }, "locale");
    assert.equal(
      refusalOf(getHotelInput, { hotelId: hotel, rooms: true })[0]?.message,
      "Unknown field: rooms",
    );
  });
});

describe("hotelOffersInput", () => {
  const base = { hotelIds: [hotel], dates: [{ checkIn, checkOut }], rooms: [room] };
  const ids = (n: number) =>
    Array.from({ length: n }, (_, i) => `htl_${String(i).padStart(20, "a")}`);
  const dates = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      checkIn: addIsoDateDays(checkIn, i),
      checkOut: addIsoDateDays(checkOut, i),
    }));

  it("takes 15 dates of one hotel, 5 of three, 1 of fifteen", () => {
    assertAccepted(hotelOffersInput, { ...base, dates: dates(15) });
    assertAccepted(hotelOffersInput, { ...base, hotelIds: ids(3), dates: dates(5) });
    assertAccepted(hotelOffersInput, { ...base, hotelIds: ids(15) });
  });

  it("refuses 3 hotels on 6 dates and says how to split", () => {
    assert.deepEqual(refusalOf(hotelOffersInput, { ...base, hotelIds: ids(3), dates: dates(6) }), [{
      path: "dates",
      message: "A call prices at most 15 stays, one for each hotel on each date: 3 hotels on 6 dates are 18. Send at most 5 dates in a call with these hotels, and the rest in another.",
    }]);
    assert.match(
      refusalOf(hotelOffersInput, { ...base, hotelIds: ids(4), dates: dates(4) })[0]!.message,
      /4 hotels on 4 dates are 16\. Send at most 3 dates/,
    );
  });

  it("refuses the same dates twice, at the second", () => {
    const other = { checkIn, checkOut: addIsoDateDays(checkOut, 1) };
    assertAccepted(hotelOffersInput, { ...base, dates: [{ checkIn, checkOut }, other] });
    assert.deepEqual(refusalOf(hotelOffersInput, { ...base, dates: [{ checkIn, checkOut }, other, { checkIn, checkOut }] }), [
      { path: "dates.2", message: "These dates are already listed" },
    ]);
  });

  it("reports only the length error for 16 identical pairs", () => {
    assert.deepEqual(refusalOf(hotelOffersInput, { ...base, dates: Array(16).fill({ checkIn, checkOut }) }), [
      { path: "dates", message: "dates must list 1 to 15 stays" },
    ]);
  });

  it("refuses a check-out not after its check-in, at its date", () => {
    for (const end of [checkIn, addIsoDateDays(checkIn, -1)]) {
      assert.deepEqual(refusalOf(hotelOffersInput, { ...base, dates: [...dates(3), { checkIn, checkOut: end }] }), [
        { path: "dates.3.checkOut", message: "checkOut must be after the check-in date" },
      ]);
    }
  });

  it("refuses no dates, and 16", () => {
    for (const n of [0, 16]) {
      assert.deepEqual(refusalOf(hotelOffersInput, { ...base, dates: dates(n) }), [
        { path: "dates", message: "dates must list 1 to 15 stays" },
      ]);
    }
  });

  it("names stay as unknown, and dates and rooms as missing", () => {
    assert.deepEqual(refusalOf(hotelOffersInput, { hotelIds: [hotel], stay: goodStay }), [
      { path: "dates", message: "dates must list 1 to 15 stays" },
      { path: "rooms", message: "rooms must list 1 to 8 rooms" },
      { path: "", message: "Unknown field: stay" },
    ]);
  });

  it("roomTypeIds holds with several dates of one hotel", () => {
    const input = { ...base, dates: dates(3), roomTypeIds: ["rmt_aaaaaaaaaaaaaaaaaaaa"], locale: "zh" };
    assert.deepEqual(hotelOffersInput.parse(input), input);
    assertRefusedAt(hotelOffersInput, { ...input, hotelIds: ids(2) }, "roomTypeIds");
  });

  it("takes rooms once and checks each room and each date", () => {
    assert.deepEqual(refusalOf(hotelOffersInput, { ...base, dates: [goodStay] }), [
      { path: "dates.0", message: "Unknown field: rooms" },
    ]);
    assertRefusedAt(hotelOffersInput, { ...base, rooms: [{ adults: 2, childrenAges: [18] }] }, "rooms.0.childrenAges.0");
    assertRefusedAt(hotelOffersInput, { ...base, dates: [{ checkIn: "2027-02-29", checkOut }] }, "dates.0.checkIn");
  });

  it("currency is one of those we take", () => {
    for (const currency of CURRENCIES) {
      assertAccepted(hotelOffersInput, { ...base, currency });
      assertAccepted(searchHotelsInput, { destination: tokyo, stay: goodStay, currency });
    }
    for (const [schema, value] of [
      [hotelOffersInput, base],
      [searchHotelsInput, { destination: tokyo, stay: goodStay }],
    ] as const) {
      assert.deepEqual(refusalOf(schema, { ...value, currency: "NZD" }), [
        { path: "currency", message: "currency must be one of: USD, EUR, GBP, AUD, CAD, CHF, SGD, HKD, TWD, JPY, KRW, INR, AED, SAR, CNY" },
      ]);
      assert.equal(
        refusalOf(schema, { ...value, displayCurrency: "CNY" })[0]?.message,
        "Unknown field: displayCurrency",
      );
    }
  });

  it("each offers filter says to send it only when the user requires it, and why", () => {
    const json = z.toJSONSchema(hotelOffersInput, { io: "input" }) as Json;
    const filters = json.properties?.filters?.properties ?? {};
    assert.match(filters.requireBreakfast?.description ?? "", /Only when the user requires breakfast: it leaves out the hotel's cheaper offers/);
    assert.match(filters.requireFreeCancellation?.description ?? "", /Only when the user requires free cancellation: it leaves out the hotel's cheaper offers/);
  });

  it("accepts the full request, and leaves limitPerHotel for the service to resolve", () => {
    assertAccepted(hotelOffersInput, {
      ...base,
      filters: { requireBreakfast: true, requireFreeCancellation: false },
      limitPerHotel: 30,
      locale: "en",
      currency: "USD",
    });
    assertAccepted(hotelOffersInput, { ...base, limitPerHotel: 1 });
    assert.equal(hotelOffersInput.parse(base).limitPerHotel, undefined);
    const json = z.toJSONSchema(hotelOffersInput, { io: "input" }) as Json;
    assert.equal(json.properties?.limitPerHotel?.default, undefined);
    assert.deepEqual(json.required, ["hotelIds", "dates", "rooms"]);
  });

  it("exports roomTypeIds as the schema an MCP client sees, one hotel only", () => {
    const json = z.toJSONSchema(hotelOffersInput, { io: "input" }) as Json;
    const ids = json.properties?.roomTypeIds as any;
    assert.equal(ids.type, "array");
    assert.equal(ids.minItems, 1);
    assert.equal(ids.maxItems, 10);
    assert.match(ids.items.pattern, /rmt_/);
    assert.equal(
      ids.description,
      "The room types to return offers for, by their ids from a recent answer for this hotel (roomTypeId); hotelIds must then be one hotel. 1 to 10, no repeats.",
    );
    assert.deepEqual(json.required, ["hotelIds", "dates", "rooms"]);
  });

  it("describes limitPerHotel by its range and its default", () => {
    const json = z.toJSONSchema(hotelOffersInput, { io: "input" }) as Json;
    assert.equal(
      json.properties?.limitPerHotel?.description,
      "Offers of a hotel for each date, 1 to 30. Default 15 for one date, fewer when the call's hotels share its 45 offers, and 3 for each of several dates.",
    );
  });

  it("holds hotelIds to 1 to 15, distinct", () => {
    assertRefusedAt(hotelOffersInput, { ...base, hotelIds: [] }, "hotelIds");
    assertRefusedAt(
      hotelOffersInput,
      { ...base, hotelIds: ids(16) },
      "hotelIds",
    );
    assertRefusedAt(
      hotelOffersInput,
      { ...base, hotelIds: [hotel, hotel] },
      "hotelIds",
    );
    assertRefusedAt(
      hotelOffersInput,
      { ...base, hotelIds: ["12"] },
      "hotelIds.0",
    );
  });

  it("bounds limitPerHotel and is strict", () => {
    assertRefusedAt(
      hotelOffersInput,
      { ...base, limitPerHotel: 0 },
      "limitPerHotel",
    );
    assertRefusedAt(
      hotelOffersInput,
      { ...base, limitPerHotel: 31 },
      "limitPerHotel",
    );
    assertRefusedAt(
      hotelOffersInput,
      { ...base, filters: { requireBreakfast: "yes" } },
      "filters.requireBreakfast",
    );
    assert.equal(
      refusalOf(hotelOffersInput, { ...base, filters: { board: "BB" } })[0]
        ?.message,
      "Unknown field: board",
    );
  });

  it("does not check the date against today: the service does, in the hotel's zone", () => {
    assertAccepted(hotelOffersInput, {
      ...base,
      dates: [{ checkIn: "2020-01-01", checkOut: "2020-01-02" }],
    });
  });
});

describe("offersPerHotel", () => {
  it("pins the budget's limits", () => {
    assert.equal(LIMITS.offersDates, 15);
    assert.equal(LIMITS.offersStays, 15);
    assert.equal(LIMITS.offersPerDateDefault, 3);
    assert.equal(LIMITS.offersPerHotelDefault, 15);
    assert.equal(LIMITS.offersPerHotelMax, 30);
    assert.equal(LIMITS.offersPerCallDefault, 45);
    assert.equal(LIMITS.offersPerCallMax, 50);
    assert.equal(LIMITS.pageSizeMax, 50);
    assert.equal(LIMITS.ordersPageSizeMax, 25);
  });

  it("defaults to 3 for several dates even when only one stay has offers", () => {
    assert.equal(offersPerHotel(undefined, 1, true), 3);
    assert.equal(offersPerHotel(undefined, 15, true), 3);
    assert.equal(offersPerHotel(10, 2, true), 10);
    assert.equal(offersPerHotel(10, 15, true), 3);
    assert.equal(offersPerHotel(undefined, 1), 15);
  });

  it("without a limit: 15 per hotel while that fits 45 offers, otherwise 45 split evenly", () => {
    for (const [hotels, each] of [
      [1, 15],
      [3, 15],
      [4, 11],
      [5, 9],
      [15, 3],
    ] as const) {
      assert.equal(offersPerHotel(undefined, hotels), each, `${hotels} hotels`);
    }
  });

  it("with a limit: honoured per hotel while that fits 50 offers, otherwise 50 split evenly", () => {
    for (const [limit, hotels, each] of [
      [30, 1, 30],
      [30, 2, 25],
      [30, 3, 16],
      [30, 4, 12],
      [30, 5, 10],
      [30, 15, 3],
      [20, 2, 20],
      [20, 3, 16],
      [20, 5, 10],
      [20, 15, 3],
      // What the default would have cut is given more when asked for.
      [15, 4, 12],
      [15, 5, 10],
      [15, 15, 3],
      // A small limit is what the caller asked for.
      [1, 1, 1],
      [2, 15, 2],
    ] as const) {
      assert.equal(offersPerHotel(limit, hotels), each, `${limit} for ${hotels} hotels`);
    }
  });

  it("with no hotel that has offers, the answer is still at least 1 and the usual limit", () => {
    assert.equal(offersPerHotel(undefined, 0), LIMITS.offersPerHotelDefault);
    assert.equal(offersPerHotel(30, 0), 30);
    assert.equal(offersPerHotel(2, 0), 2);
  });

  it("never answers more than the limit, nor more than the call's ceiling in all", () => {
    for (const limit of [undefined, ...Array.from({ length: LIMITS.offersPerHotelMax }, (_, i) => i + 1)]) {
      for (let hotels = 1; hotels <= LIMITS.offersHotels; hotels++) {
        const each = offersPerHotel(limit, hotels);
        const label = `${limit} for ${hotels} hotels`;
        assert.ok(each >= 1 && each <= (limit ?? LIMITS.offersPerHotelDefault), label);
        assert.ok(
          each * hotels <= (limit === undefined ? LIMITS.offersPerCallDefault : LIMITS.offersPerCallMax),
          label,
        );
      }
    }
  });
});

describe("createOrderInput", () => {
  const guest = { firstName: "Wei", lastName: "Zhang" };
  // A party of two adults with one guest named: a model invented an
  // unnamed second guest, or a second room. The refusal says what to send.
  it("tells a caller that invented a guest or a room to list only the named guests, in the offer's rooms", () => {
    const rooms = (r: object[]) => ({ ...order, items: [{ ...item, hotel: { rooms: r } }] });
    const blank = refusalOf(createOrderInput, rooms([{ guests: [guest, { firstName: "", lastName: "" }] }]));
    for (const name of ["firstName", "lastName"]) {
      assert.ok(
        blank.some(
          (i) =>
            i.path === `items.0.hotel.rooms.0.guests.1.${name}` &&
            i.message === `${name} must not be blank: list only the guests the user named, as they gave the names; one guest per room is enough`,
        ),
        name,
      );
    }
    assert.deepEqual(refusalOf(createOrderInput, rooms([{ guests: [guest] }, { guests: [] }])), [
      {
        path: "items.0.hotel.rooms.1.guests",
        message: "guests must list at least one guest per room, and rooms one entry per room of the offer, not one per adult",
      },
    ]);
    const shape = z.toJSONSchema(createOrderInput, { io: "input" }) as any;
    const hotelRooms = shape.properties.items.items.properties.hotel.properties.rooms;
    assert.equal(hotelRooms.description, "One entry per room of the offer, in order, not one per adult.");
    assert.equal(
      hotelRooms.items.properties.guests.description,
      "Guests staying in this room: at least one, no more than the room sleeps. List only the guests the user named; one is enough, even when more adults share the room. Never invent a guest.",
    );
  });

  const item = {
    offerId: offer,
    hotel: { rooms: [{ guests: [guest] }] },
  };
  const order = {
    contact: {
      name: "Wei Zhang",
      email: "wei@example.com",
      phone: "+86 138 0013 8000",
    },
    items: [item],
  };
  const withItem = (hotelPart: object) => ({
    ...order,
    items: [{ ...item, hotel: { ...item.hotel, ...hotelPart } }],
  });
  const withContact = (contact: object) => ({
    ...order,
    contact: { ...order.contact, ...contact },
  });

  it("accepts a complete order", () => {
    assertAccepted(createOrderInput, order);
    assertAccepted(
      createOrderInput,
      withItem({ specialRequests: "High floor" }),
    );
    assertAccepted(
      createOrderInput,
      withItem({
        rooms: [
          { guests: [guest, { firstName: "O’Brien", lastName: "St. John" }] },
          { guests: [{ firstName: "Kaʻiulani", lastName: "'t Hooft" }] },
        ],
      }),
    );
  });

  const esim = { offerId: "off_e1" };
  const esim2 = { offerId: "off_e2" };
  const zero = { amount: "0.00", currency: "USD" };

  it("takes 1 to 10 items, counting quantity", () => {
    assertAccepted(createOrderInput, { ...order, items: [item, esim, { ...esim2, quantity: 2 }] });
    assertRefusedAt(createOrderInput, { ...order, items: [] }, "items");
    assertRefusedAt(createOrderInput, { ...order, items: [item, { ...esim, quantity: 10 }] }, "items");
    assertRefusedAt(createOrderInput, { ...order, items: [{ ...item, offerId: "htl_1" }] }, "items.0.offerId");
    // Over the most, each way of being over says once what to do:
    // a second order of the same offer would replace the first.
    const rest = "Split them into two orders that share no offer (a new order with an offer of an unpaid one replaces it): for more of one offer than an order holds, search again for a second offer.";
    const over = (items: unknown[]) => refusalOf(createOrderInput, { ...order, items }).map((issue) => `${issue.path}: ${issue.message}`);
    assert.deepEqual(over([item, { ...esim, quantity: 10 }]), [`items: items must list 1 to 10 items, each item's quantity counted. ${rest}`]);
    assert.deepEqual(over(Array.from({ length: 11 }, (_, n) => ({ offerId: `off_e${n}` }))), [`items: items must list 1 to 10 items, each item's quantity counted. ${rest}`]);
    assert.deepEqual(over([{ ...esim, quantity: 11 }]), ["items.0.quantity: quantity must be a whole number from 1 to 10", `items: items must list 1 to 10 items, each item's quantity counted. ${rest}`]);
    // A hotel's item counts as one: a quantity it wrongly gives is its own issue, with nothing to split.
    assert.deepEqual(over([{ ...item, quantity: 11 }]).filter((line) => line.startsWith("items:")), []);
    // Nothing to order, or a quantity that is no count, has nothing to split.
    assert.deepEqual(over([]), ["items: items must list 1 to 10 items, each item's quantity counted"]);
    assert.deepEqual(over([{ ...esim, quantity: 0 }]), ["items.0.quantity: quantity must be a whole number from 1 to 10"]);
    assert.deepEqual(over([{ ...esim, quantity: 1.5 }]), ["items.0.quantity: quantity must be a whole number from 1 to 10"]);
    // Exactly ten is taken, however the quantities add up to it.
    assertAccepted(createOrderInput, { ...order, items: [item, { ...esim, quantity: 9 }] });
    assertAccepted(createOrderInput, { ...order, items: [{ ...esim, quantity: 10 }] });
  });

  it("says once that there are too many items", () => {
    const many = Array.from({ length: 11 }, (_, i) => ({ offerId: `off_e${i}` }));
    const issues = createOrderInput.safeParse({ ...order, items: many }).error?.issues ?? [];
    assert.equal(issues.filter((issue) => issue.path.join(".") === "items").length, 1);
  });

  it("refuses an offer listed twice, pointing to quantity", () => {
    const out = createOrderInput.safeParse({ ...order, items: [esim, esim] });
    assert.equal(out.success, false);
    assert.deepEqual(out.error?.issues[0]?.path, ["items", 1, "offerId"]);
    assert.match(out.error?.issues[0]?.message ?? "", /give quantity/);
  });

  it("refuses a hotel offer listed twice in a hotel's words, never pointing to quantity", () => {
    const issues = createOrderInput.safeParse({ ...order, items: [item, item] }).error?.issues ?? [];
    const twice = issues.find((issue) => issue.path.join(".") === "items.1.offerId");
    assert.equal(twice?.message, "A hotel offer is listed once: its rooms are in the offer.");
    assert.ok(!issues.some((issue) => /quantity/.test(issue.message)));
  });

  it("takes no quantity above 1 on a hotel item", () => {
    assertRefusedAt(createOrderInput, { ...order, items: [{ ...item, quantity: 2 }] }, "items.0.quantity");
    assertAccepted(createOrderInput, { ...order, items: [{ ...item, quantity: 1 }] });
  });

  it("needs a phone only with a hotel item", () => {
    const noPhone = { ...order.contact, phone: undefined };
    assertAccepted(createOrderInput, { ...order, items: [esim], contact: noPhone });
    assertRefusedAt(createOrderInput, { ...order, items: [item, esim], contact: noPhone }, "contact.phone");
  });

  it("gets an order by id, item id or reference; cancels by order id only", () => {
    for (const orderId of ["ord_1", "itm_1", "FT-7KQ2MX9P"]) assertAccepted(getOrderInput, { orderId });
    const out = cancelOrderInput.safeParse({ orderId: "itm_1", expectedStatus: "confirmed", maximumPenalty: zero });
    assert.equal(out.success, false);
    assert.match(out.error?.issues[0]?.message ?? "", /ord_.*items/);
  });

  it("cancels some items", () => {
    const cancel = { orderId: "ord_1", expectedStatus: "confirmed", maximumPenalty: zero };
    assertAccepted(cancelOrderInput, { ...cancel, expectedStatus: "partial", items: ["itm_1"] });
    assertRefusedAt(cancelOrderInput, { ...cancel, items: ["itm_1", "itm_1"] }, "items.1");
    assertRefusedAt(cancelOrderInput, { ...cancel, items: [] }, "items");
    assertRefusedAt(cancelOrderInput, { ...cancel, expectedStatus: "awaiting_payment", items: ["itm_1"] }, "items");
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `itm_${i}`);
    assertAccepted(cancelOrderInput, { ...cancel, items: ids(10) });
    assertRefusedAt(cancelOrderInput, { ...cancel, items: ids(11) }, "items");
  });

  it("searches eSIMs by country codes and days", () => {
    assertAccepted(searchEsimsInput, { countries: ["JP", "KR"], days: 7 });
    assertRefusedAt(searchEsimsInput, { countries: ["Japan"] }, "countries.0");
    assertRefusedAt(searchEsimsInput, { countries: ["JP", "JP"] }, "countries.1");
    assertRefusedAt(searchEsimsInput, { countries: ["JP"], days: 181 }, "days");
    // Up to 30 countries.
    const two = (n: number) => Array.from({ length: n }, (_, i) => String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26)));
    assertAccepted(searchEsimsInput, { countries: two(30) });
    assertRefusedAt(searchEsimsInput, { countries: two(31) }, "countries");
    // The one code a model is likely to guess wrong.
    const uk = searchEsimsInput.safeParse({ countries: ["FR", "UK"] }).error?.issues ?? [];
    assert.deepEqual(uk.map((issue) => [issue.path.join("."), issue.message]), [["countries.1", "the United Kingdom is GB"]]);
  });

  it("searches by the trip's countries or by the eSIM to add to", () => {
    assertAccepted(searchEsimsInput, { addTo: "itm_JapanEsim10000000000", days: 3 });
    assertRefusedAt(searchEsimsInput, { addTo: "ord_JapanTrip00000000000" }, "addTo");
    // The eSIM has its own countries, so naming them again is no mistake.
    assertAccepted(searchEsimsInput, { addTo: "itm_JapanEsim10000000000", countries: ["JP"] });
    assertRefusedAt(searchEsimsInput, { days: 3 }, "countries");
  });

  it("manages an eSIM by its item: pause or resume", () => {
    for (const action of ["pause", "resume"]) assertAccepted(manageEsimInput, { itemId: "itm_JapanEsim10000000000", action });
    assertRefusedAt(manageEsimInput, { itemId: "itm_JapanEsim10000000000", action: "revoke" }, "action");
    assertRefusedAt(manageEsimInput, { itemId: "ord_JapanTrip00000000000", action: "pause" }, "itemId");
  });

  it("searches eSIMs in every currency", () => {
    for (const currency of CURRENCIES) assertAccepted(searchEsimsInput, { countries: ["DE"], currency });
  });

  it("says the user can pick another currency on an order's payment page", () => {
    const { properties } = z.toJSONSchema(hotelOffersInput, { io: "input" }) as unknown as { properties: { currency: { description: string } } };
    assert.match(properties.currency.description, /unless the user picks another on its payment page/);
  });

  it("takes the contact's name as one field, in any script, trimmed", () => {
    for (const name of ["Wei Zhang", "张伟", "José Müller-O’Brien", "Cher"]) {
      assertAccepted(createOrderInput, withContact({ name }));
    }
    assert.equal(
      createOrderInput.parse(withContact({ name: "  Wei Zhang \n" })).contact.name,
      "Wei Zhang",
    );
    // Every run of whitespace, tabs and newlines too, becomes one space.
    assert.equal(
      createOrderInput.parse(withContact({ name: " Wei \t\n  Zhang\u00a0 Jr " })).contact.name,
      "Wei Zhang Jr",
    );
    for (const name of ["", "   ", undefined, 5, "\u200b", " \u200b\u200d\ufeff ", "\u2060 \u00ad"]) {
      assert.deepEqual(
        refusalOf(createOrderInput, withContact({ name })),
        [{ path: "contact.name", message: "name must be text of 1 to 119 characters" }],
        JSON.stringify(name),
      );
    }
    // The two names of old are sent as one.
    for (const key of ["firstName", "lastName"]) {
      assert.equal(
        refusalOf(createOrderInput, withContact({ [key]: "Wei" }))[0]?.message,
        `Unknown field: ${key}`,
      );
    }
  });

  it("holds the contact name to 119 characters: two names of 59 and the space between", () => {
    assert.equal(LIMITS.contactName, 59 + 1 + 59);
    const longest = `${"a".repeat(59)} ${"b".repeat(59)}`;
    assertAccepted(createOrderInput, withContact({ name: longest }));
    assertAccepted(createOrderInput, withContact({ name: ` ${longest}  ` }));
    assertRefusedAt(createOrderInput, withContact({ name: `${longest}c` }), "contact.name");
    const json = z.toJSONSchema(createOrderInput, { io: "input" }) as Json;
    assert.deepEqual(json.properties?.contact?.required, ["name", "email"]);
    assert.equal(
      json.properties?.contact?.properties?.name?.description,
      "Contact person's full name, in any script, at most 119 characters.",
    );
  });

  it("checks the contact email and phone", () => {
    assertRefusedAt(
      createOrderInput,
      withContact({ email: "wei" }),
      "contact.email",
    );
    assertRefusedAt(
      createOrderInput,
      withContact({ email: undefined }),
      "contact.email",
    );
    assertRefusedAt(
      createOrderInput,
      withContact({ phone: "12" }),
      "contact.phone",
    );
    assertRefusedAt(
      createOrderInput,
      withContact({ phone: "1".repeat(LIMITS.contactPhoneMax + 1) }),
      "contact.phone",
    );
  });

  it("holds guests to the guest-name rule", () => {
    for (const firstName of ["张伟", "Мария", "-Wei", "   "]) {
      assertRefusedAt(
        createOrderInput,
        withItem({ rooms: [{ guests: [{ firstName, lastName: "Zhang" }] }] }),
        "items.0.hotel.rooms.0.guests.0.firstName",
      );
    }
    const issues = refusalOf(
      createOrderInput,
      withItem({
        rooms: [{ guests: [{ firstName: "张伟", lastName: "Zhang" }] }],
      }),
    );
    assert.equal(issues[0]?.message, GUEST_NAME_MESSAGE);
    assertRefusedAt(
      createOrderInput,
      withItem({
        rooms: [{ guests: [{ firstName: "a".repeat(61), lastName: "Zhang" }] }],
      }),
      "items.0.hotel.rooms.0.guests.0.firstName",
    );
  });

  it("holds rooms and guests to their counts", () => {
    assertRefusedAt(
      createOrderInput,
      withItem({ rooms: [] }),
      "items.0.hotel.rooms",
    );
    assertRefusedAt(
      createOrderInput,
      withItem({
        rooms: Array.from({ length: 9 }, () => ({ guests: [guest] })),
      }),
      "items.0.hotel.rooms",
    );
    assertRefusedAt(
      createOrderInput,
      withItem({ rooms: [{ guests: [] }] }),
      "items.0.hotel.rooms.0.guests",
    );
    assertRefusedAt(
      createOrderInput,
      withItem({
        rooms: [{ guests: Array.from({ length: 13 }, () => guest) }],
      }),
      "items.0.hotel.rooms.0.guests",
    );
  });

  it("limits the special requests", () => {
    assertRefusedAt(
      createOrderInput,
      withItem({ specialRequests: "x".repeat(LIMITS.specialRequests + 1) }),
      "items.0.hotel.specialRequests",
    );
  });

  it("names an unknown key at every level", () => {
    for (const value of [
      { ...order, extra: 1 },
      withContact({ nationality: "CN" }),
      { ...order, items: [{ ...item, count: 1 }] },
      withItem({ breakfast: true }),
      withItem({ rooms: [{ guests: [guest], adults: 2 }] }),
      withItem({ rooms: [{ guests: [{ ...guest, roomNo: 1 }] }] }),
    ]) {
      assert.match(
        refusalOf(createOrderInput, value)[0]?.message ?? "",
        /^Unknown fields?: /,
      );
    }
  });
});

describe("getOrderInput and listOrdersInput", () => {
  it("getOrderInput takes an order's reference as the user quotes it, and only get_order does", () => {
    for (const orderId of ["FT-7KQ2MX9P", "ft-7kq2mx9p", "FT-ABC234"]) assertAccepted(getOrderInput, { orderId });
    for (const orderId of ["FT-", "FT 7KQ2MX9P", "FT-7KQ2-MX9P", "XFT-7KQ2MX9P", "ORD_aaaa", "7KQ2MX9P"]) {
      assert.deepEqual(
        refusalOf(getOrderInput, { orderId }).map((i) => i.message),
        ["orderId must be ord_ or itm_ followed by letters or digits, or an order's reference, FT- followed by letters or digits"],
        orderId,
      );
    }
    assertRefusedAt(cancelOrderInput, { orderId: "FT-7KQ2MX9P", expectedStatus: "confirmed", maximumPenalty: "0" }, "orderId");
  });

  it("getOrderInput takes an order id and a locale", () => {
    assertAccepted(getOrderInput, { orderId: "ord_aaaaaaaaaaaaaaaaaaaa" });
    assertAccepted(getOrderInput, {
      orderId: "ord_aaaaaaaaaaaaaaaaaaaa",
      locale: "zh",
    });
    assertRefusedAt(getOrderInput, { orderId: hotel }, "orderId");
    assert.equal(
      refusalOf(getOrderInput, { orderId: "ord_aaaaaaaaaaaaaaaaaaaa", x: 1 })[0]
        ?.message,
      "Unknown field: x",
    );
  });

  it("listOrdersInput takes a cursor, a limit of 1 to 25 and a locale", () => {
    assertAccepted(listOrdersInput, {});
    assertAccepted(listOrdersInput, { cursor: "c", limit: 25, locale: "en" });
    assertAccepted(listOrdersInput, { limit: "20" });
    assertRefusedAt(listOrdersInput, { limit: 0 }, "limit");
    assertRefusedAt(listOrdersInput, { limit: 26 }, "limit");
    assert.match(refusalOf(listOrdersInput, { limit: 26 })[0]?.message ?? "", /1 to 25/);
    assertRefusedAt(listOrdersInput, { limit: "" }, "limit");
    assertRefusedAt(listOrdersInput, { cursor: "" }, "cursor");
    assert.equal(
      refusalOf(listOrdersInput, { status: "confirmed" })[0]?.message,
      "Unknown field: status",
    );
  });
});

describe("cancelOrderInput", () => {
  const orderId = "ord_aaaaaaaaaaaaaaaaaaaa";
  const penalty = { amount: "12.50", currency: "CNY" };
  // Neither refusal gives a sample amount: sent back as it is, it would be the user's ceiling.
  const FROM = "the penalty on the order's Cancel line (cancel.penalty), as returned; for an unpaid order, 0 in the order's currency.";
  const notMoney = `maximumPenalty must be Money, { amount, currency }: ${FROM}`;
  const missing = `maximumPenalty is required: ${FROM}`;

  it("cancels an order with the penalty the user agreed to, as Money", () => {
    assertAccepted(cancelOrderInput, { orderId, expectedStatus: "confirmed", maximumPenalty: penalty });
    // An order not paid: its penalty is 0.
    assertAccepted(cancelOrderInput, { orderId, expectedStatus: "awaiting_payment", maximumPenalty: { amount: "0.00", currency: "USD" } });
    // The order's cancel.penalty as returned: a website order's may be in any currency.
    assertAccepted(cancelOrderInput, { orderId, expectedStatus: "confirmed", maximumPenalty: { amount: "12.50", currency: "EUR" } });
    assert.deepEqual(refusalOf(cancelOrderInput, { orderId, expectedStatus: "confirmed", maximumPenalty: 12.5 }), [
      { path: "maximumPenalty", message: notMoney },
    ]);
    assertRefusedAt(cancelOrderInput, { orderId, expectedStatus: "confirmed", maximumPenalty: { amount: "-1", currency: "USD" } }, "maximumPenalty.amount");
    assertRefusedAt(cancelOrderInput, { orderId, expectedStatus: "confirmed", maximumPenalty: { amount: "12.50", currency: "eur" } }, "maximumPenalty.currency");
  });

  it("requires the status the user saw and refuses non-cancellable statuses", () => {
    // An order still with a supplier: an item already confirmed can be cancelled.
    assertAccepted(cancelOrderInput, { orderId, expectedStatus: "confirming", items: ["itm_0123456789abcdefABCD"], maximumPenalty: { amount: "0.00", currency: "USD" } });
    for (const expectedStatus of [undefined, "cancelling", "closed"]) {
      assert.deepEqual(refusalOf(cancelOrderInput, { orderId, maximumPenalty: penalty, expectedStatus }), [
        { path: "expectedStatus", message: "Read the order and use the status shown to the user when they agreed to cancel." },
      ]);
    }
  });

  it("has one mode: the penalty is required, and close is no key of it", () => {
    // The order alone cancels nothing.
    assert.deepEqual(refusalOf(cancelOrderInput, { orderId, expectedStatus: "confirmed" }), [{ path: "maximumPenalty", message: missing }]);
    assert.deepEqual(
      refusalOf(cancelOrderInput, { orderId, expectedStatus: "confirmed", close: true }).map((issue) => issue.message),
      [missing, "Unknown field: close"],
    );
    for (const message of [missing, notMoney]) assert.doesNotMatch(message, /\d\.\d/);
    assert.equal(
      refusalOf(cancelOrderInput, { orderId, expectedStatus: "confirmed", close: true, maximumPenalty: penalty })[0]?.message,
      "Unknown field: close",
    );
  });

  it("needs the order and is strict", () => {
    assertRefusedAt(cancelOrderInput, { orderId: hotel, maximumPenalty: penalty }, "orderId");
    assertRefusedAt(cancelOrderInput, { maximumPenalty: penalty }, "orderId");
    assert.equal(
      refusalOf(cancelOrderInput, { orderId, expectedStatus: "confirmed", maximumPenalty: penalty, refund: 1 })[0]?.message,
      "Unknown field: refund",
    );
  });

  it("describes the penalty by where the order gives it", () => {
    const json = z.toJSONSchema(cancelOrderInput, { io: "input" }) as Json;
    assert.deepEqual(Object.keys(json.properties ?? {}), ["orderId", "items", "expectedStatus", "maximumPenalty"]);
    assert.equal(
      json.properties?.maximumPenalty?.description,
      // The concept first, for a model that reads the order as text; the
      // path in parentheses, for a reader of the JSON.
      "The most the user agreed to lose: the money of the penalty on the Cancel line, as the call there has it (cancel.penalty; with items, the sum of theirs), 0 in the order's currency for an unpaid order.",
    );
    assert.deepEqual(json.required, ["orderId", "expectedStatus", "maximumPenalty"]);
  });
});

describe("payOrderInput", () => {
  const orderId = "ord_aaaaaaaaaaaaaaaaaaaa";
  const total = { amount: "132.40", currency: "USD" };
  const token = "spt_1TestToken0123456789";
  const tokenError = "sharedPaymentToken must be the shared payment token the user's agent got from Stripe";

  it("takes the order, the token and the total, all required", () => {
    assertAccepted(payOrderInput, { orderId, sharedPaymentToken: token, total });
    assert.deepEqual(payOrderInput.parse({ orderId, sharedPaymentToken: token, total }), {
      orderId,
      sharedPaymentToken: token,
      total,
    });
    const json = z.toJSONSchema(payOrderInput, { io: "input" }) as Json;
    assert.deepEqual(Object.keys(json.properties ?? {}), ["orderId", "sharedPaymentToken", "total"]);
    assert.deepEqual(json.required, ["orderId", "sharedPaymentToken", "total"]);
    assertRefusedAt(payOrderInput, { sharedPaymentToken: token, total }, "orderId");
    assert.deepEqual(refusalOf(payOrderInput, { orderId, total }), [
      { path: "sharedPaymentToken", message: tokenError },
    ]);
    assertRefusedAt(payOrderInput, { orderId, sharedPaymentToken: token }, "total");
  });

  it("takes any token up to 255 characters, Stripe's to judge, and holds the total to Money in USD, the one currency a token pays in", () => {
    // The token's format is Stripe's: anything else it is sent is the caller's to get right, and
    // Stripe refuses a non-token with payment_credential_invalid.
    for (const sharedPaymentToken of ["tok_1", "spt_", "spt_a-b", "x", "s".repeat(255)]) {
      assertAccepted(payOrderInput, { orderId, sharedPaymentToken, total });
    }
    for (const sharedPaymentToken of ["", "s".repeat(256), 5, null]) {
      assert.deepEqual(
        refusalOf(payOrderInput, { orderId, sharedPaymentToken, total }),
        [{ path: "sharedPaymentToken", message: tokenError }],
        JSON.stringify(sharedPaymentToken),
      );
    }
    assertRefusedAt(
      payOrderInput,
      { orderId, sharedPaymentToken: token, total: { amount: "132.40", currency: "EUR" } },
      "total.currency",
    );
    assertRefusedAt(payOrderInput, { orderId, sharedPaymentToken: token, total: 132.4 }, "total");
    // No token pays an order in another currency (it offers none to request), so the schema
    // names only USD. The refusal is not "send USD", which a caller could obey by relabelling
    // or converting the total: it says how such an order is paid.
    assert.deepEqual(refusalOf(payOrderInput, { orderId, sharedPaymentToken: token, total: { amount: "880.00", currency: "CNY" } }), [
      {
        path: "total.currency",
        message:
          "a token pays a USD order only. An order in another currency is paid by the user at its payment link: give them the link, and never convert or relabel the total",
      },
    ]);
    assert.deepEqual(refusalOf(payOrderInput, { orderId, sharedPaymentToken: token, total: "132.40" }), [
      { path: "total", message: 'total must be Money: { amount: "132.40", currency: "USD" }' },
    ]);
    assert.deepEqual(refusalOf(payOrderInput, { orderId, sharedPaymentToken: token, total: { ...total, extra: 1 } }), [
      { path: "total", message: "Unknown field: extra" },
    ]);
    const currency = (z.toJSONSchema(payOrderInput, { io: "input" }) as any).properties.total.properties.currency;
    assert.deepEqual([currency.enum ?? [currency.const], currency.description], [["USD"], "USD."]);
  });

  it("takes no other way to pay: no UCP payment object, no method", () => {
    const card = {
      id: "instr_1",
      handler_id: "stripe_payments",
      type: "card",
      selected: true,
      credential: { type: "stripe_payment_token", token },
    };
    for (const [key, value] of [
      ["payment", { instruments: [card] }],
      ["method", "stripe_alipay_wechat_pay"],
      ["credential", "x"],
    ] as const) {
      // With the token or in its place, the key is unknown.
      assert.deepEqual(refusalOf(payOrderInput, { orderId, sharedPaymentToken: token, total, [key]: value }), [
        { path: "", message: `Unknown field: ${key}` },
      ]);
      assert.ok(
        refusalOf(payOrderInput, { orderId, total, [key]: value }).some(
          (issue) => issue.message === `Unknown field: ${key}`,
        ),
        key,
      );
    }
  });

  // That a token pays a USD order only is said by pay_order's description
  // (specs.test.ts) and by the refusal of another currency, above.
  it("describes the token without naming another way to send it", () => {
    const json = z.toJSONSchema(payOrderInput, { io: "input" }) as Json;
    assert.equal(
      json.properties?.sharedPaymentToken?.description,
      "The shared payment token (spt_…) the user approved for this order, requested with the usage limits the order gives for a token (payment.tokenRequest.usageLimits).",
    );
    assert.equal(
      json.properties?.total?.description,
      "The total the user approved: the order's total, amount and currency, exactly as the order gives it (total).",
    );
    // Paid by token only: no other way to send one, and no method to name.
    assert.doesNotMatch(JSON.stringify(json), /Exactly one of|instrument|method/);
  });
});
