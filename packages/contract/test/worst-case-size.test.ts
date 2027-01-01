import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { strictOutput } from "../src/conventions/open.ts";
import { offersPerHotel } from "../src/inputs.ts";
import { LIMITS } from "../src/limits.ts";
import { type AccountSummary, accountSummary } from "../src/outputs/account-summary.ts";
import { type HotelOffersResult, hotelOffersResult, type OffersOnDates, UNAVAILABLE_REASONS } from "../src/outputs/offer.ts";
import { type ItemStatus, ORDER_STATUSES, type Order, type OrderStatus, orderList, type PaymentStatus } from "../src/outputs/order.ts";
import { type SearchResult, searchResult } from "../src/outputs/search.ts";
import { noteHint } from "../src/render/history.ts";
import { renderToolResult } from "../src/render/index.ts";
import { BUDGET_CHARS, offerLine, renderOffers } from "../src/render/offers.ts";
import { presentationHint } from "../src/tools.ts";

/*
 * The largest results a call can answer, measured as the text a model reads:
 * the whole MCP text, with the rules and hints that end it. In characters,
 * since tokens cannot be counted offline. Four results: offers (hotels with
 * offers, each also saying what it left out, alone and with the call's other
 * hotels unavailable), a page of orders, a page of search results, and the
 * user's account. The pages repeat the fixtures' longest item, not a bound of
 * the schema: a real item can be longer than any fixture's. An answer of
 * offers is shortened until it fits (`renderOffers`), so its offers are as
 * long as they get, a hotel's differing in what they leave unknown, with every
 * combination of what an account's coupons and points add to them, and once
 * far longer than any. The counts come from `offersPerHotel` and `LIMITS`, so
 * a change of a limit is measured too.
 */

const fixture = (
  JSON.parse(
    readFileSync(new URL("./fixtures/v1/offers-two-hotels-one-unavailable.json", import.meta.url), "utf8"),
  ) as { data: HotelOffersResult }
).data;
const date = fixture.dates[0]!;
/** Far from the reader, so that each of its deadlines is there in two times. */
const hotel = { ...date.hotels[0]!, timeZone: "America/Argentina/Buenos_Aires" };
const READER = { timeZone: "Australia/Broken_Hill" };
const usd = (amount: number) => ({ amount: amount.toFixed(2), currency: "USD" });
const longest = hotel.offers.reduce((a, b) => (offerLine(b).length > offerLine(a).length ? b : a));

/** What an account adds to every offer: a coupon by each of `names` in turn,
 *  points to use, and points that the booking earns. */
type Extras = { names: string[]; points: boolean; earns: boolean };
const PLAIN: Extras = { names: [], points: false, earns: false };
const EVERY: Extras = { names: ["First stay 10%"], points: true, earns: true };

/** How long the names are, and how many fees an offer lists. */
type Length = { hotelName: number; roomName: number; fees: number };
const LONG: Length = { hotelName: 63, roomName: 60, fees: 2 };
const FAR_BEYOND: Length = { hotelName: 200, roomName: 200, fees: 6 };

const roomNamed = (nameLength: number) =>
  ({
    name: { text: "N".repeat(nameLength), locale: "en" },
    beds: { text: "B".repeat(28), locale: "en" },
    areaSqm: { min: 100, max: 120 },
    maxOccupancy: 10,
    window: "partial",
  }) as typeof longest.roomType;

/** The `n`th offer of a hotel: USD 900, then 10% off by the coupon, then
 *  half of what is left by points. Of each three, one states no meals and
 *  one no cancellation terms. */
function offerWith({ names, points, earns }: Extras, n = 0, { roomName, fees } = LONG): typeof longest {
  const left = names.length > 0 ? 810 : 900;
  const [noMeals, breakfast, noTerms] = hotel.offers as [typeof longest, typeof longest, typeof longest];
  const penalties = [
    { startsAt: "2026-11-12T16:00:00Z", amount: usd(left / 2) },
    { startsAt: "2026-11-13T16:00:00Z", amount: usd(left) },
  ];
  return {
    ...longest,
    roomType: roomNamed(roomName),
    meals: n % 3 === 0 ? noMeals.meals : breakfast.meals,
    cancellation: n % 3 === 1 ? noTerms.cancellation : { ...breakfast.cancellation, penalties },
    payAtProperty: { disclosure: "incomplete", items: Array.from({ length: fees }, () => noMeals.payAtProperty.items[0]!) },
    total: usd(900),
    ...(names.length > 0 && { coupon: { name: names[n % names.length]!, discount: usd(90), total: usd(left), onlyFor: null } }),
    ...(points && { points: { used: left * 50, off: usd(left / 2), total: usd(left / 2) } }),
    ...(earns && { earns: { points: 2025, on: "2027-01-09" } }),
  };
}

const id = (prefix: "htl" | "off" | "rmt", n: number) => `${prefix}_${String(n).padStart(20, "0")}`;

/** A lowest total under every offer's, so the line that gives it is written. */
const fromTotal = { ...longest.total, amount: (Number(longest.total.amount) - 0.01).toFixed(2) };

const omittedEvery = { byNationality: 12, byFilters: 12, dominated: 12, unreadable: 12, byLimit: 12, byCallLimit: 12, byRoomTypes: 12 };

function unavailableLine(u: OffersOnDates["unavailable"][number]): string {
  return renderToolResult("get_hotel_offers", { ...fixture, dates: [{ ...date, hotels: [], unavailable: [u] }] })
    .split("\n")
    .find((line) => line.startsWith("- Hotel "))!;
}

/** The unavailable hotel whose line is the longest the renderer writes: the
 *  longest reason, and offers left out for every reason. */
const longestUnavailable = UNAVAILABLE_REASONS.map((reason) => ({
  hotelId: id("htl", 0),
  name: hotel.name,
  localName: hotel.localName,
  reason,
  omitted: omittedEvery,
  fromTotal,
  roomTypes: null,
})).reduce((a, b) => (unavailableLine(b).length > unavailableLine(a).length ? b : a));

/** The answer to a call with `limitPerHotel`: `hotels` hotels, each with as
 *  many offers as that gets it and offers left out for every reason, and
 *  `unavailable` hotels with the longest unavailable line. */
function result(limitPerHotel: number | undefined, hotels: number, unavailable = 0, extras = EVERY, length = LONG): HotelOffersResult {
  const each = offersPerHotel(limitPerHotel, hotels);
  return {
    ...fixture,
    limitPerHotel: limitPerHotel ?? null,
    dates: [{
      ...date,
      hotels: Array.from({ length: hotels }, (_, h) => ({
        ...hotel,
        hotelId: id("htl", h),
        offers: Array.from({ length: each }, (_, o) => ({
          ...offerWith(extras, o, length),
          hotelId: id("htl", h),
          offerId: id("off", h * LIMITS.offersPerCallMax + o),
        })),
        fromTotal,
        omitted: omittedEvery,
      })),
      unavailable: Array.from({ length: unavailable }, (_, u) => ({ ...longestUnavailable, hotelId: id("htl", hotels + u) })),
    }],
  };
}

/** `data` as it reads with every hotel's name this long and every USD amount
 *  in a currency worth `rate` to the dollar. */
function longer(data: HotelOffersResult, nameLength: number, currency: string, rate: number, digits: number): HotelOffersResult {
  const name = "N".repeat(nameLength);
  const dates = data.dates.map((d) => ({ ...d, hotels: d.hotels.map((h) => ({ ...h, name })), unavailable: d.unavailable.map((u) => ({ ...u, name })) }));
  return JSON.parse(JSON.stringify({ ...data, dates }), (_key, value) =>
    value?.currency === "USD" ? { amount: (Number(value.amount) * rate).toFixed(digits), currency } : value,
  ) as HotelOffersResult;
}

/** The offers each hotel of the text shows. */
const offersShown = (text: string) =>
  text.split("\nHotel: ").slice(1).map((section) => [...section.matchAll(/^\d+\. Offer (off_\d+) /gm)].map((m) => m[1]!));

/** What a guest asks for, as an offer's line has it. */
const FREE = / · free cancellation until /;
const BREAKFAST = / · breakfast for 2 guests per room /;

/** The characters a model reads for the result. Each hotel shows its
 *  cheapest offer at least, in the order of its list, and how many more a
 *  call for it alone would; and where it has an offer that is free to cancel
 *  or with breakfast, one of those, or that such an offer is left out. */
function size(data: HotelOffersResult): number {
  strictOutput(hotelOffersResult).parse(data);
  const text = renderToolResult("get_hotel_offers", data, "mcp", READER);
  const shown = offersShown(text);
  assert.equal(shown.length, data.dates[0]!.hotels.length);
  data.dates[0]!.hotels.forEach(({ offers, omitted }, h) => {
    const ids = shown[h]!;
    assert.equal(ids[0], offers[0]!.offerId);
    assert.deepEqual(ids, offers.map((o) => o.offerId).filter((offerId) => ids.includes(offerId)));
    const section = text.split("\nHotel: ")[h + 1]!;
    assert.ok(section.includes(` · ${ids.length} offer${ids.length === 1 ? "" : "s"} · time zone `), section);
    const more = section.split(` and would show ${omitted.byCallLimit + offers.length - ids.length} more offers`)[1]!.split(": ")[0]!;
    for (const [line, words] of [[FREE, "free to cancel"], [BREAKFAST, "with breakfast"]] as const) {
      const has = offers.some((o) => line.test(offerLine(o)));
      assert.equal(more.includes(words), has && !line.test(section), section);
    }
  });
  assert.equal(text.split("\n").filter((line) => line.startsWith("- Hotel ")).length, data.dates[0]!.unavailable.length);
  assert.ok(text.endsWith(`\n\n${presentationHint("get_hotel_offers")}\n\n${noteHint("mcp")}`));
  return text.length;
}

/** For each number of hotels with offers a call can have: its offers, and
 *  the size of its text; with `fill`, the call's other hotels unavailable. */
function sizes(limitPerHotel: number | undefined, fill = false) {
  return Array.from({ length: LIMITS.offersHotels }, (_, i) => {
    const hotels = i + 1;
    const unavailable = fill ? LIMITS.offersHotels - hotels : 0;
    return { hotels, unavailable, offers: hotels * offersPerHotel(limitPerHotel, hotels), chars: size(result(limitPerHotel, hotels, unavailable)) };
  });
}

describe("the largest offers result", () => {
  const UNKNOWN =
    "\nUnknown under a hotel = some of its offers don't state that term: don't say of all its offers that they include breakfast, that none does, that all are room only, that none is free to cancel or that all are refundable.\n";

  function onDates(hotels: number, dateCount: number, roomName: number) {
    const each = offersPerHotel(undefined, hotels * dateCount, true);
    return Array.from({ length: dateCount }, (_, d) => ({
      checkIn: `2027-05-${10 + d}`,
      checkOut: `2027-05-${13 + d}`,
      hotels: Array.from({ length: hotels }, (_, h) => ({
        ...hotel,
        hotelId: id("htl", h),
        name: "N".repeat(FAR_BEYOND.hotelName),
        fromTotal: usd(810),
        offers: Array.from({ length: each }, (_, o) => ({
          ...offerWith(o === 0 ? PLAIN : EVERY, o, { ...FAR_BEYOND, roomName }),
          hotelId: id("htl", h),
          offerId: id("off", (d * hotels + h) * each + o),
          // The higher total costs less after a coupon and points.
          total: usd(o === 0 ? 810 : 900),
          perRoomNight: usd(o === 0 ? 270 : 300),
        })),
      })),
      unavailable: [],
    }));
  }

  it("several dates keep every offer by explaining unknown terms once", () => {
    const dates = onDates(1, LIMITS.offersStays, 275);
    const ids = dates.flatMap((d) => d.hotels.flatMap((h) => h.offers.map((o) => o.offerId)));
    for (const surface of ["mcp", "cli"] as const) {
      const text = renderToolResult("get_hotel_offers", { ...fixture, dates }, surface);
      assert.equal(text.split(UNKNOWN).length - 1, 1);
      assert.deepEqual(offersShown(text).flat(), ids);
      assert.ok(text.length < BUDGET_CHARS, `${surface}: ${text.length} characters`);
    }
  });

  it("several dates cut to two offers keep the cheapest and the cheapest free to cancel, and give that number even when the call allows a higher limit", () => {
    const dates = onDates(1, 12, 1_000);
    // Each date's cheapest can't be cancelled for free, and of its two dearer ones only the last can.
    for (const d of dates) d.hotels[0]!.offers[0]!.cancellation = hotel.offers[0]!.cancellation;
    const kept = dates.flatMap((d) => [d.hotels[0]!.offers[0]!.offerId, d.hotels[0]!.offers[2]!.offerId]);
    for (const surface of ["mcp", "cli"] as const) {
      const text = renderToolResult("get_hotel_offers", { ...fixture, dates }, surface);
      assert.deepEqual(offersShown(text).flat(), kept);
      assert.equal(text.split("\n")[3], "Up to 2 offers of a hotel for each date. For more, send fewer dates.");
    }
  });

  it("15 dates of one hotel and 3 hotels on 5 dates keep every date and its cheapest total under the budget", () => {
    for (const hotels of [1, 3]) {
      const dates = onDates(hotels, LIMITS.offersStays / hotels, 1_000);
      const data = { ...fixture, dates };
      strictOutput(hotelOffersResult).parse(data);
      for (const surface of ["mcp", "cli"] as const) {
        const text = renderToolResult("get_hotel_offers", data, surface, READER);
        assert.ok(text.length < BUDGET_CHARS, `${hotels} hotels on ${dates.length} dates: ${text.length} characters`);
        assert.equal(text.split("\n")[3], `Up to 1 offer of a hotel for each date. For more, send fewer ${hotels > 1 ? "hotels or dates" : "dates"}.`);
        const groups = text.split("\nHotel: ").slice(1);
        assert.equal(groups.length, hotels);
        groups.forEach((group, h) => {
          assert.ok(group.split("\n")[0]!.includes(` · ${id("htl", h)} · time zone `));
          assert.deepEqual(group.split("\n").filter((line) => line.startsWith("2027-")), dates.map((d) => `${d.checkIn} → ${d.checkOut} · 3 nights`));
          const shown = [...group.matchAll(/^\d+\. Offer (off_\d+) /gm)].map((m) => m[1]);
          assert.deepEqual(shown, dates.map((d) => d.hotels[h]!.offers[0]!.offerId));
        });
        if (surface === "mcp") assert.ok(text.endsWith(`\n\n${presentationHint("get_hotel_offers", { severalDates: true })}\n\n${noteHint("mcp")}`));
      }
    }
  });

  it(`at the default budget is under ${BUDGET_CHARS} characters`, () => {
    const all = sizes(undefined);
    const most = all.at(-1)!;
    // The most hotels a call takes, three offers each: the whole default budget.
    assert.deepEqual([most.hotels, most.offers], [LIMITS.offersHotels, LIMITS.offersPerCallDefault]);
    for (const { hotels, offers, chars } of all) {
      assert.ok(offers <= LIMITS.offersPerCallDefault, `${hotels} hotels: ${offers} offers`);
      assert.ok(chars < BUDGET_CHARS, `${hotels} hotels, ${offers} offers: ${chars} characters`);
    }
  });

  it(`at the ceiling of a call is under ${BUDGET_CHARS} characters`, () => {
    const all = sizes(LIMITS.offersPerHotelMax);
    // Some number of hotels fills the ceiling exactly.
    assert.equal(Math.max(...all.map((s) => s.offers)), LIMITS.offersPerCallMax);
    for (const { hotels, offers, chars } of all) {
      assert.ok(offers <= LIMITS.offersPerCallMax, `${hotels} hotels: ${offers} offers`);
      assert.ok(chars < BUDGET_CHARS, `${hotels} hotels, ${offers} offers: ${chars} characters`);
    }
  });

  it(`with the call's other hotels unavailable is under ${BUDGET_CHARS} characters`, () => {
    for (const limitPerHotel of [undefined, LIMITS.offersPerHotelMax]) {
      const all = sizes(limitPerHotel, true);
      for (const { hotels, unavailable, offers, chars } of all) {
        assert.equal(hotels + unavailable, LIMITS.offersHotels);
        assert.ok(chars < BUDGET_CHARS, `${hotels} hotels, ${offers} offers, ${unavailable} unavailable: ${chars} characters`);
      }
    }
  });

  /** Three coupons' names, each as long as the service lets one be. */
  const NAMES = ["Welcome back", "First stay", "Spring"].map((name) => name.padEnd(60, "."));
  const CURRENCY = [["USD", 1, 2], ["INR", 100, 2], ["KRW", 1_400, 0]] as const;
  /** A call for the most hotels, `hotels` of them with the most offers. */
  const full = (hotels: number, extras: Extras, [currency, rate, digits]: (typeof CURRENCY)[number], length = LONG) =>
    longer(result(LIMITS.offersPerHotelMax, hotels, LIMITS.offersHotels - hotels, extras, length), length.hotelName, currency, rate, digits);

  for (const currency of CURRENCY) {
    for (const count of [0, 1, 2, 3]) {
      for (const points of [false, true]) {
        for (const earns of [false, true]) {
          const extras = { names: NAMES.slice(0, count), points, earns };
          it(`with long names, in ${currency[0]}, ${count} coupons${points ? ", points" : ""}${earns ? ", what each earns" : ""}: under ${BUDGET_CHARS} characters`, () => {
            for (let hotels = 1; hotels <= LIMITS.offersHotels; hotels++) {
              const chars = size(full(hotels, extras, currency));
              assert.ok(chars < BUDGET_CHARS, `${hotels} hotels: ${chars} characters`);
            }
          });
        }
      }
    }
  }

  it(`with offers far longer than any is under ${BUDGET_CHARS} characters: each hotel shows as many`, () => {
    for (const currency of CURRENCY) {
      // One hotel's 30 fit even so; two hotels' 25 each don't.
      for (let hotels = 2; hotels <= LIMITS.offersHotels; hotels++) {
        const data = full(hotels, { names: NAMES, points: true, earns: true }, currency, FAR_BEYOND);
        const chars = size(data);
        assert.ok(chars < BUDGET_CHARS, `${hotels} hotels: ${chars} characters`);
        const each = data.dates[0]!.hotels[0]!.offers.length;
        const shown = offersShown(renderToolResult("get_hotel_offers", data, "mcp", READER)).map((ids) => ids.length);
        assert.ok(shown.every((n) => n < each && n === shown[0]), `${hotels} hotels show ${shown} of ${each}`);
      }
    }
  });

  it("says less only when the text would not fit: what several offers share once, then nothing of what a booking earns", () => {
    const text = (hotels: number, extras: Extras, length = LONG) => renderToolResult("get_hotel_offers", full(hotels, extras, CURRENCY[1], length));
    const times = (whole: string, part: string) => whole.split(part).length - 1;
    const names = NAMES.slice(0, 2);
    const COUPONS = `\ncoupon #1 = "${names[0]}".\ncoupon #2 = "${names[1]}".\n`;
    const EARNS = "\nLeft out to fit: the points each booking earns.\n";
    const every = { names, points: true, earns: true };

    const whole = text(1, every);
    for (const line of [COUPONS, UNKNOWN, EARNS]) assert.equal(times(whole, line), 0);
    assert.equal(times(whole, ` · INR 40500.00 total after coupon "${names[0]}" (-INR 9000.00) and 40,500 points (-INR 40500.00), INR 90000.00 before · `), 15);
    assert.equal(times(whole, " · earns 2,025 points"), 30);
    assert.match(whole, /\nUnknown: the meals of 10 of these 30 offers, so don't say of all of them /);

    // 15 hotels, 3 offers each: every offer is there, and what is paid and its terms on each.
    const length = { ...LONG, roomName: 30 };
    const long = text(15, every, length);
    assert.equal(offersShown(long).flat().length, 45);
    for (const line of [COUPONS, UNKNOWN, EARNS]) assert.equal(times(long, line), 1, line);
    assert.equal(times(long, "lists every room type with an offer"), 15);
    for (const name of names) assert.equal(times(long, name), 1);
    // Two of one name are told apart by the booking each is for.
    const apart = full(15, every, CURRENCY[1], length);
    for (const hotel of apart.dates[0]!.hotels)
      for (const o of hotel.offers) if (o.coupon) Object.assign(o.coupon, { name: "Price match", onlyFor: o.coupon.name === names[0] ? "Deluxe King" : "Superior Twin" });
    const matched = renderToolResult("get_hotel_offers", apart);
    assert.ok(matched.includes('\ndiscount #1 = "Price match", only for "Deluxe King".\ndiscount #2 = "Price match", only for "Superior Twin".\n'), matched);
    assert.equal(times(matched, "after discount #1 "), 30);
    assert.equal(times(long, " · INR 40500.00 total after coupon #1 (-INR 9000.00) and 40,500 points (-INR 40500.00), INR 90000.00 before · "), 30);
    assert.equal(times(long, " · INR 40500.00 total after coupon #2 (-INR 9000.00) and 40,500 points (-INR 40500.00), INR 90000.00 before · "), 15);
    assert.equal(times(long, " · meals not stated by the supplier: breakfast may or may not be included, so don't call it room only · "), 15);
    assert.equal(times(long, " · cancellation terms unknown · "), 15);
    assert.equal(times(long, "\nUnknown: the meals of 1 of these 3 offers.\nUnknown: the cancellation terms of 1 of these 3 offers.\n"), 15);
    assert.equal(times(long, "earns 2,025"), 0);
  });
});

describe("the largest offers result of a call for one hotel", () => {
  const one = (JSON.parse(readFileSync(new URL("./fixtures/v1/offers-one-hotel-room-types.json", import.meta.url), "utf8")) as {
    data: HotelOffersResult;
  }).data;

  /** A call for one hotel with `LIMITS.offersPerHotelMax` offers and `count` room types whose
   *  names are `nameLength` characters, listed cheapest first. The budget is checked for 80 room
   *  types averaging 50 characters, above the highest per-hotel average measured (46) on about
   *  2,400 live room types; single names reached 128 and the largest hotel had 62 room types.
   *  With 3 photos each and the most offers, a list of 50 keeps its photos, unless the offers
   *  come with a coupon and points; a longer one leaves them out first. Nothing enforces these:
   *  a longer list is shortened in the text, and the JSON keeps it whole. */
  function oneHotel(count: number, nameLength: number, unavailable: boolean, offer: typeof longest): HotelOffersResult {
    const roomType = roomNamed(nameLength);
    // Each with 3 photos on URLs as long as the catalogue's (89 characters).
    const photos = Array.from({ length: 3 }, (_, p) => ({
      url: `https://fortrip.ai/hotel-photos/hotels/imgs/6347257/${String(p).repeat(32)}.webp`,
      caption: null,
    }));
    const roomTypes = Array.from({ length: count }, (_, r) => ({
      roomTypeId: id("rmt", r),
      roomType,
      fromTotal: longest.total,
      offerCount: LIMITS.offersPerHotelMax,
      photos,
    }));
    const offers = Array.from({ length: LIMITS.offersPerHotelMax }, (_, o) => ({ ...offer, roomType, offerId: id("off", o), roomTypeId: id("rmt", o) }));
    const stay = one.dates[0]!;
    const data: HotelOffersResult = {
      ...one,
      limitPerHotel: LIMITS.offersPerHotelMax,
      dates: [{
        ...stay,
        hotels: unavailable ? [] : [{ ...stay.hotels[0]!, offers, fromTotal, roomTypes, omitted: { ...omittedEvery, byCallLimit: 0 } }],
        unavailable: unavailable ? [{ hotelId: id("htl", 0), name: hotel.name, localName: hotel.localName, reason: "no_matching_offers", omitted: omittedEvery, fromTotal, roomTypes }] : [],
      }],
    };
    strictOutput(hotelOffersResult).parse(data);
    return data;
  }

  it(`with offers far longer than any is under ${BUDGET_CHARS} characters: it says how to get the offers left out`, () => {
    for (const surface of ["mcp", "cli"] as const) {
      const data = oneHotel(400, 1_000, false, offerWith(EVERY, 0, FAR_BEYOND));
      const text = renderToolResult("get_hotel_offers", data, surface);
      assert.ok(text.length < BUDGET_CHARS, `${surface}: ${text.length} characters`);
      const [ids] = offersShown(text);
      assert.ok(ids!.length > 1 && ids!.length < LIMITS.offersPerHotelMax, `${ids!.length} offers`);
      assert.deepEqual(ids, data.dates[0]!.hotels[0]!.offers.slice(0, ids!.length).map((o) => o.offerId));
      assert.ok(text.includes(`\nLeft out to fit: ${LIMITS.offersPerHotelMax - ids!.length} more offers. Ask for them by room type, as below.\n`), text.slice(0, 1_500));
      assert.doesNotMatch(text, /hotel alone/);
      // As many room types, under the line that says how to ask for one's offers.
      assert.equal(listLines(text).length, ids!.length);
    }
  });

  const listLines = (text: string) => text.split("\n").filter((line) => line.startsWith("- Room type "));
  const rows: [number, number][] = [
    [50, 50],
    [80, 50],
    [100, 128],
    [160, 23],
    [400, 128],
  ];

  for (const [count, nameLength] of rows) {
    for (const unavailable of [false, true]) {
      // An unavailable hotel has no offers, so only its longest list reaches the budget.
      if (unavailable && count !== 400) continue;
      for (const surface of ["mcp", "cli"] as const) {
        it(`${count} room types of ${nameLength} characters${unavailable ? ", unavailable hotel" : ""}, ${surface}: under ${BUDGET_CHARS} characters`, () => {
          const textWith = (offer: typeof longest) => renderToolResult("get_hotel_offers", oneHotel(count, nameLength, unavailable, offer), surface);
          const withPoints = textWith(offerWith(EVERY));
          assert.ok(withPoints.length < BUDGET_CHARS, `${surface}, with points: ${withPoints.length} characters`);
          const text = textWith(longest);
          // An answer whose one hotel is unavailable shows no hotel to present.
          if (surface === "mcp") assert.equal(text.endsWith(`\n\n${presentationHint("get_hotel_offers")}\n\n${noteHint("mcp")}`), !unavailable);
          assert.ok(text.length < BUDGET_CHARS, `${surface}: ${text.length} characters`);
          const lines = listLines(text);
          if (count === 50) {
            // Fits: the lines are the full ones.
            assert.equal(lines.length, 50);
            assert.ok(lines.every((l) => l.includes("beds: ") && l.includes(" · photos: https://")));
            assert.doesNotMatch(text, /shortened/);
          } else if (count === 80) {
            // Fits without the photos: the facts stay.
            assert.equal(lines.length, 80);
            assert.ok(lines.every((l) => l.includes("beds: ") && !l.includes("photos")));
            assert.match(text, /from it\. This list is shortened to fit: each line leaves out the room type's photos\. To get a room type's offers, /);
          } else if (count !== 400) {
            // Does not fit: every room type, on a compact line.
            assert.deepEqual(lines.map((l) => /rmt_\d+/.exec(l)![0]), Array.from({ length: count }, (_, r) => id("rmt", r)));
            assert.ok(lines.every((l) => !l.includes("beds: ") && !l.includes("photos")));
            assert.match(text, /from it\. This list is shortened to fit: each line leaves out the room type's beds, size, occupancy and window, which its offers show, and its photos\. To get a room type's offers, /);
            assert.doesNotMatch(text, /listed here/);
          } else {
            // Still does not fit: the cheapest that fit, then the count of the rest.
            assert.ok(lines.length > 0 && lines.length < 400);
            assert.deepEqual(lines.map((l) => /rmt_\d+/.exec(l)![0]), Array.from({ length: lines.length }, (_, r) => id("rmt", r)));
            assert.ok(lines.every((l) => !l.includes("beds: ")));
            assert.match(text, /This list is shortened to fit/);
            const last = text.split("\n").find((l) => l.endsWith(" listed here."));
            assert.equal(last, `- ${400 - lines.length} more room types with an offer, the dearer ones, exist and aren't listed here.`);
            if (unavailable) {
              // Without the count at the end, another room can fit. Keep the space the shortened text used.
              const reserve = BUDGET_CHARS - text.length + `\n\n${noteHint(surface)}`.length;
              const oneMore = renderOffers(oneHotel(lines.length + 1, nameLength, true, longest), surface, reserve);
              assert.match(oneMore, /^- 1 more room type with an offer, the dearer one, exists and isn't listed here\.$/m);
            }
          }
        });
      }
    }
  }
});

describe("the offers left when not all of them fit", () => {
  const [, breakfast, unknown] = hotel.offers as [typeof longest, typeof longest, typeof longest];
  const plain: Partial<typeof longest> = {
    meals: { known: true, included: [], unspecifiedMainMeals: 0, allInclusive: false, guestsCoveredPerRoom: null, label: null },
    cancellation: { status: "non_refundable", readAt: "2026-11-01T09:00:00Z", freeCancellationEndsAt: null, penalties: [] },
  };
  const free = { cancellation: breakfast.cancellation };
  const fed = { meals: breakfast.meals };

  /** `hotels` hotels, each with an offer for each of `offers`: room only and
   *  non-refundable but for what it gives, each USD 10 dearer than the last. */
  const answer = (offers: Partial<typeof longest>[], hotels = 15): HotelOffersResult => ({
    ...fixture,
    dates: [{
      ...date,
      unavailable: [],
      hotels: Array.from({ length: hotels }, (_, h) => ({
        ...hotel,
        hotelId: id("htl", h),
        fromTotal: usd(100),
        omitted: { ...omittedEvery, byCallLimit: 0 },
        offers: offers.map((offer, o) => ({ ...breakfast, ...plain, total: usd(100 + 10 * o), ...offer, hotelId: id("htl", h), offerId: id("off", 50 * h + o) })),
      })),
    }],
  });

  /** The text once it leaves `each` offers of each hotel: which offers those
   *  are, by their place in the list, and what it says of the others. */
  function cut(data: HotelOffersResult, each: number) {
    for (let reserve = 0; reserve < BUDGET_CHARS; reserve += 250) {
      const text = renderOffers(data, "mcp", reserve);
      const shown = offersShown(text).map((ids) => ids.map((offerId) => Number(offerId.slice(4)) % 50));
      if (shown.some((ids) => ids.length !== each)) continue;
      assert.ok(shown.every((ids) => String(ids) === String(shown[0])));
      return { shown: shown[0], left: /(?:would show|Left out to fit:) (\d+ more offers?.*?)[:.] /.exec(text)?.[1], text };
    }
    return assert.fail(`never ${each} offers of each hotel`);
  }

  const both = ", at least one free to cancel, at least one with breakfast";
  const cases: [string, Partial<typeof longest>[], [number[], string][]][] = [
    ["the dearest alone is free to cancel", [{}, {}, {}, {}, free], [[[0, 1, 4], ""], [[0, 4], ""], [[0], ", at least one free to cancel"]]],
    ["the dearest alone has breakfast", [{}, {}, {}, {}, fed], [[[0, 1, 4], ""], [[0, 4], ""], [[0], ", at least one with breakfast"]]],
    ["the two dearest have one each", [{}, {}, {}, fed, free], [[[0, 3, 4], ""], [[0, 4], ", at least one with breakfast"], [[0], both]]],
    ["the dearest alone has both", [{}, {}, {}, {}, { ...free, ...fed }], [[[0, 1, 4], ""], [[0, 4], ""], [[0], both]]],
    ["the cheapest has both", [{ ...free, ...fed }, {}, {}, fed, free], [[[0, 1, 2], ""], [[0, 1], ""], [[0], ""]]],
    ["several have each", [{}, free, free, fed, fed], [[[0, 1, 3], ""], [[0, 1], ", at least one with breakfast"], [[0], both]]],
    [
      "the dearest state no terms, or breakfast for one of two guests",
      [{}, {}, {}, { cancellation: unknown.cancellation, meals: { ...breakfast.meals, guestsCoveredPerRoom: 1 } }, { meals: longest.meals }],
      [[[0, 1, 2], ""], [[0, 1], ""], [[0], ""]],
    ],
  ];
  for (const [name, offers, expected] of cases) {
    it(`include what a guest asks for, or say it is left out: ${name}`, () => {
      expected.forEach(([shown, words], i) => {
        const each = 3 - i;
        const result = cut(answer(offers), each);
        assert.deepEqual([result.shown, result.left], [shown, `${5 - each} more offers${words}`]);
      });
    });
  }

  it("say it of the one offer left out", () => {
    for (const [offer, words] of [[{}, ""], [free, ", free to cancel"], [fed, ", with breakfast"], [{ ...free, ...fed }, ", free to cancel, with breakfast"]] as const) {
      assert.equal(cut(answer([{}, offer]), 1).left, `1 more offer${words}`);
    }
  });

  it("start from the one the guest pays least for: a coupon can ask for a minimum spend", () => {
    const coupon = { coupon: { name: "Referral reward", discount: usd(50), total: usd(70), onlyFor: null } };
    const { shown, text } = cut(answer([{}, {}, coupon, free]), 1);
    assert.deepEqual(shown, [2]);
    // The lowest total is an offer's, left out here: no filter hides it.
    assert.doesNotMatch(text, /Cheaper without the filters/);
    assert.deepEqual(cut(answer([{}, {}, coupon, free]), 3).shown, [0, 2, 3]);
    const points = { points: { used: 6_000, off: usd(60), total: usd(60) } };
    assert.deepEqual(cut(answer([{}, {}, coupon, points]), 1).shown, [3]);
  });

  it("of one hotel are the same ones, and it says how to get the others", () => {
    const offers = Array.from({ length: 30 }, (_, o) => (o === 28 ? fed : o === 29 ? free : {}));
    const data = answer(offers, 1);
    const roomType = { roomTypeId: id("rmt", 0), roomType: roomNamed(50), fromTotal: usd(100), offerCount: 30, photos: null };
    data.dates[0]!.hotels[0]!.roomTypes = [roomType];
    const twelve = cut(data, 12);
    assert.deepEqual([twelve.shown, twelve.left], [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 28, 29], "18 more offers"]);
    const { shown, text } = cut(data, 1);
    assert.deepEqual(shown, [0]);
    assert.ok(text.includes(`\nLeft out to fit: 29 more offers${both}. Ask for them by room type, as below.\n`));
  });
});

describe("the largest page of orders", () => {
  it(`is under ${BUDGET_CHARS} characters`, () => {
    const dir = new URL("./fixtures/v1/", import.meta.url);
    const fixtures = readdirSync(dir)
      .filter((name) => /^order-.*\.json$/.test(name))
      .map((name) => ({
        name,
        order: (JSON.parse(readFileSync(new URL(name, dir), "utf8")) as { data: unknown }).data,
      }));
    const pageOf = (order: unknown, n: number) => ({
      data: Array.from({ length: n }, () => order),
      nextCursor: "c".repeat(120),
    });
    // The longest order is the one that adds the most to a page: a page of it alone.
    const measured = fixtures.map((f) => ({ ...f, chars: renderToolResult("list_orders", pageOf(f.order, 1)).length }));
    const longest = measured.reduce((a, b) => (b.chars > a.chars ? b : a));
    const page = pageOf(longest.order, LIMITS.ordersPageSizeMax);
    strictOutput(orderList).parse(page);
    const text = renderToolResult("list_orders", page);
    assert.equal(text.split("\n").filter((line) => /^Order ord_/.test(line)).length, LIMITS.ordersPageSizeMax, text.slice(0, 600));
    assert.ok(text.length < BUDGET_CHARS, `${LIMITS.ordersPageSizeMax} of ${longest.name}: ${text.length} characters`);
  });

  /*
   * The fixtures hold few orders of several items, and none of the most in
   * every status, so the page above does not measure them. Here each
   * fixture's order is given the most items an order holds, every item the
   * one whose line is the longest, in each status an order reads. A page
   * whose items are longer than these is shortened to fit (`renderOrderList`).
   */
  for (const points of [false, true]) it(`of orders of ${LIMITS.orderItems} items${points ? ", which use and earn points," : ""} is under ${BUDGET_CHARS} characters in every status`, () => {
    const dir = new URL("./fixtures/v1/", import.meta.url);
    const bases = readdirSync(dir)
      .filter((name) => /^order-.*\.json$/.test(name))
      .map((name) => ({ name, order: (JSON.parse(readFileSync(new URL(name, dir), "utf8")) as { data: Order }).data }));
    const pageOf = (order: unknown, n: number) => ({ data: Array.from({ length: n }, () => order), nextCursor: "c".repeat(120) });
    const page = (order: unknown) => renderToolResult("list_orders", pageOf(order, LIMITS.ordersPageSizeMax));

    const blocked = (blockedBy: string) => ({ blockedBy, penalty: null, refund: null, returnsCoupon: null });
    const at = "2027-01-09T08:30:00Z";
    const returns = (n: number) => (points ? { returnsPoints: 12_345 * n } : {});
    /** An item in `status`, with what that status comes with. */
    const itemIn = (item: Order["items"][number], status: ItemStatus, n: number) => ({
      ...item,
      itemId: `itm_${String(n).padStart(20, "0")}`,
      status,
      total: usd(48.99),
      ...(points && { points: { used: 12_345, off: usd(123.45) }, earns: { points: 12_345, on: "2027-01-10", state: "due" } }),
      cancel:
        status === "confirmed"
          ? { blockedBy: null, penalty: usd(0), refund: usd(48.99), returnsCoupon: null, ...returns(1) }
          : blocked(status === "confirming" ? "payment_in_progress" : "order_status"),
      cancelled: status === "cancelled" ? { at, penalty: usd(0), refund: usd(48.99) } : null,
      failure: status === "failed" ? { reason: "supplier_refused" } : null,
    });
    const PAYMENT: Record<OrderStatus, PaymentStatus> = {
      awaiting_payment: "unpaid",
      expired: "unpaid",
      closed: "unpaid",
      confirming: "authorized",
      confirmed: "paid",
      failed: "released",
      cancelling: "paid",
      cancelled: "refunded",
      needs_attention: "paid",
      partial: "paid",
    };
    /** `base` holding the most items, each `item`, as an order in `status`
     *  reads: every item in it, or, for `partial`, failed and confirmed in
     *  turn. */
    const orderIn = (base: Order, item: Order["items"][number], status: OrderStatus) => {
      const items = Array.from({ length: LIMITS.orderItems }, (_, n) =>
        itemIn(item, status === "partial" ? (n % 2 ? "confirmed" : "failed") : status, n),
      ).map((i, n) => (base.coupon ? { ...i, discount: n % 2 ? null : usd(1) } : i));
      const total = usd(48.99 * items.length);
      const standing = items.filter((i) => i.status === "confirmed").length;
      const unpaid = status === "awaiting_payment";
      return {
        ...base,
        status,
        items,
        total,
        subtotal: base.coupon ? usd(Number(total.amount) + Number(base.coupon.discount.amount)) : total,
        payment: {
          status: PAYMENT[status],
          charged: status === "partial" ? usd(48.99 * standing) : null,
          url: unpaid ? "https://fortrip.ai/pay/ord_0?k=abc" : null,
          expiresAt: unpaid ? at : null,
          tokenRequest: null,
        },
        cancel:
          status === "confirmed" || status === "partial"
            ? { blockedBy: null, penalty: usd(0), refund: usd(48.99 * standing), returnsCoupon: null, ...returns(standing) }
            : blocked(status === "confirming" ? "payment_in_progress" : "order_status"),
        ...(points && { points: { used: 123_450, off: usd(1234.5) } }),
        replaces: undefined,
        couponRefused: undefined,
        canAdd: undefined,
      };
    };

    // The item whose line on a page is the longest, of every fixture's.
    const items = bases.flatMap((b) => b.order.items);
    const line = (item: Order["items"][number]) => page(orderIn(bases[0]!.order, item, "confirmed")).length;
    const longest = items.reduce((a, b) => (line(b) > line(a) ? b : a));

    const sizes = ORDER_STATUSES.map((status) => {
      const measured = bases.map((b) => {
        const order = orderIn(b.order, longest, status);
        strictOutput(orderList).parse(pageOf(order, 1));
        return { name: b.name, chars: page(order).length };
      });
      const most = measured.reduce((a, b) => (b.chars > a.chars ? b : a));
      return `${status}, on ${most.name}: ${most.chars} characters`;
    });
    assert.deepEqual(sizes.filter((size) => Number(/: (\d+) characters$/.exec(size)![1]) >= BUDGET_CHARS), []);
  });
});

describe("the largest page of search results", () => {
  it(`is under ${BUDGET_CHARS} characters`, () => {
    const dir = new URL("./fixtures/v1/", import.meta.url);
    const fixtures = readdirSync(dir)
      .filter((name) => /^search-.*\.json$/.test(name))
      .map((name) => ({
        name,
        result: (JSON.parse(readFileSync(new URL(name, dir), "utf8")) as { data: SearchResult }).data,
      }));
    // Each fixture's page filled with copies of one of its hotels: the
    // longest row is the one whose page is the longest.
    const pages = fixtures.flatMap(({ name, result }) =>
      result.data.map((hotel) => {
        const page = { ...result, data: Array.from({ length: LIMITS.pageSizeMax }, () => hotel) };
        strictOutput(searchResult).parse(page);
        return { name, hotelId: hotel.hotelId, text: renderToolResult("search_hotels", page) };
      }),
    );
    assert.ok(pages.length > 0);
    const most = pages.reduce((a, b) => (b.text.length > a.text.length ? b : a));
    assert.equal(
      most.text.split("\n").filter((line) => /^\d+\. Hotel: /.test(line)).length,
      LIMITS.pageSizeMax,
      most.text.slice(0, 600),
    );
    assert.ok(most.text.endsWith(`\n\n${presentationHint("search_hotels")}\n\n${noteHint("mcp")}`));
    assert.ok(
      most.text.length < BUDGET_CHARS,
      `${LIMITS.pageSizeMax} of ${most.hotelId} (${most.name}): ${most.text.length} characters`,
    );

    // Beside it, more than the service sends of what other assistants did:
    // twelve calls of fifteen hotels each, five of them named, and 3,000
    // characters of notes.
    const at = "2026-12-26T10:00:00Z";
    const places = [{ placeId: "plc_1", name: "Kyoto" }];
    const call = {
      at, assistant: "Claude", action: "get_hotel_offers" as const, places, text: null,
      hotels: Array.from({ length: 15 }, () => ({ hotelId: "htl_1", name: "N".repeat(63) })),
      stay: { checkIn: "2027-01-23", checkOut: "2027-01-25", adults: 2, children: 1 },
      datesCompared: null, from: usd(900), order: null,
    };
    const { result } = fixtures.find(({ name }) => name === most.name)!;
    const page: SearchResult = {
      ...result,
      data: Array.from({ length: LIMITS.pageSizeMax }, () => result.data.find((hotel) => hotel.hotelId === most.hotelId)!),
      history: {
        calls: Array.from({ length: 12 }, () => call),
        notes: Array.from({ length: 3 }, () => ({ at, assistant: "Claude", places, text: '"'.repeat(1000) })),
      },
    };
    strictOutput(searchResult).parse(page);
    const text = renderToolResult("search_hotels", page);
    assert.ok(text.length > most.text.length + 12 * 5 * 63 + 3000);
    assert.ok(text.length < BUDGET_CHARS, `with what other assistants did: ${text.length} characters`);
  });
});

describe("the largest answer on the user's account", () => {
  // The most the service sends of what the user's assistants did, thirty calls
  // and 10,000 characters of notes, with as many coupons as the text spells out.
  // The service limits the notes' characters and not how many there are. Assumed
  // here: a hundred of them, each about one place with an ordinary name.
  it(`is under ${BUDGET_CHARS} characters`, () => {
    const { data } = JSON.parse(
      readFileSync(new URL("./fixtures/v1/manage-account.json", import.meta.url), "utf8"),
    ) as { data: AccountSummary };
    const at = "2026-12-26T10:00:00Z";
    const places = [{ placeId: "plc_1", name: "N".repeat(63) }];
    const call = {
      at, assistant: "Claude", action: "get_hotel_offers" as const, places, text: null,
      hotels: Array.from({ length: 15 }, () => ({ hotelId: "htl_1", name: "N".repeat(63) })),
      stay: { checkIn: "2027-01-23", checkOut: "2027-01-25", adults: 2, children: 1 },
      datesCompared: null, from: usd(900), order: null,
    };
    const account: AccountSummary = {
      ...data,
      coupons: Array.from({ length: 20 }, () => ({ ...data.coupons![0]!, name: "N".repeat(63), firstOrderOnly: true })),
      history: {
        calls: Array.from({ length: 30 }, () => call),
        // Quotes: each is two characters in the text.
        notes: Array.from({ length: 100 }, () => ({ at, assistant: "Claude", places: [{ placeId: "plc_1", name: "Kyoto" }], text: '"'.repeat(100) })),
      },
    };
    strictOutput(accountSummary).parse(account);
    const text = renderToolResult("manage_account", account);
    assert.ok(text.length > 30 * 5 * 63 + 100 * 200 + 20 * 63, `all of it is in the text: ${text.length} characters`);
    assert.ok(text.length < BUDGET_CHARS, `${text.length} characters`);
  });
});
