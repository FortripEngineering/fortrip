import { z } from "zod";

import { hotelId, placeId } from "../conventions/ids.ts";
import { money } from "../conventions/money.ts";
import { openEnum, type OpenFallback, openObject, openUnion } from "../conventions/open.ts";
import { LIMITS } from "../limits.ts";
import { displayName, knownLocaleText, latLng, localName, photo, stayEcho } from "./common.ts";
import { accountCoupon } from "./coupon.ts";
import { heldField } from "./held.ts";
import { historyField } from "./history.ts";
import { center, place, PLACE_KINDS, placeRef } from "./place.ts";
import { pointsBalance } from "./points.ts";

/* `POST /v1/hotels/search` (spec §7.8). */

export const SEARCH_NOTE_CODES = [
  "text_corrected",
  "prices_unavailable",
  "pool_limited",
  "amenities_listed_only",
  "place_resolved_dominant",
  "area_absorbed",
  "broad_area",
  "island_radius",
  "area_retired",
  "more_outside_radius",
  "more_elsewhere",
  "few_hotels_in_scope",
  "party_split_required",
  "no_results",
  "locality_available",
] as const;

export type SearchNoteCode = (typeof SEARCH_NOTE_CODES)[number];

/**
 * The facts a note's words need that the search itself does not hold, by
 * code. A note of a code listed here may carry them as `details`; a server
 * may leave them out, and a note of any other code has none.
 */
export const SEARCH_NOTE_DETAILS = {
  text_corrected: openObject({
    given: z.string().describe("The text as sent, which matched no hotel as written."),
    city: z
      .string()
      .nullable()
      .describe(
        "When the text named a city: that city, whose words were left out of the text and whose hotels the search was limited to; otherwise null.",
      ),
  }),
  area_absorbed: openObject({
    places: z
      .array(openObject({ placeId, name: z.string(), kind: openEnum(PLACE_KINDS) }))
      .min(1)
      .describe("The smaller places of the same name that the searched area holds."),
  }),
  locality_available: openObject({
    localityTotal: z
      .number()
      .int()
      .describe("How many matching hotels belong to the place as a locality."),
  }),
} satisfies Partial<Record<SearchNoteCode, z.ZodObject>>;

type DetailedNoteCode = keyof typeof SEARCH_NOTE_DETAILS;

/** A note of a search: `details` only on the codes that carry them, and
 *  optional there. */
export type SearchNote =
  | {
      [C in SearchNoteCode]: { code: C; message: string } & (C extends DetailedNoteCode
        ? { details?: z.output<(typeof SEARCH_NOTE_DETAILS)[C]> }
        : unknown);
    }[SearchNoteCode]
  | OpenFallback<"code">;

/**
 * A note of a search, picked by `code`: `details` is that code's, and
 * optional. A code this build does not know falls back, with whatever it
 * carries.
 */
export const searchNote = openUnion(
  "code",
  SEARCH_NOTE_CODES.map((code) => {
    const details = (SEARCH_NOTE_DETAILS as Partial<Record<SearchNoteCode, z.ZodObject>>)[code];
    return openObject({
      code: z.literal(code),
      message: z
        .string()
        .describe("The note in words, for a reader of the JSON."),
      ...(details ? { details: details.optional() } : {}),
    });
  }),
) as unknown as z.ZodType<SearchNote>;

/** An estimate from a price floor; only offers can be booked. */
export const indicativePrice = openObject({
  fromPerRoomNight: money.describe("fromPerRoomStay divided by the nights."),
  fromPerRoomStay: money.describe("The lowest price of each night of the stay, added up."),
  forBeds: z
    .boolean()
    .optional()
    .describe("true: at a hotel that sells beds in shared rooms, for a bed for each guest."),
}).describe(
  "An estimate, not bookable: only an offer says what is charged.",
);

export type IndicativePrice = z.infer<typeof indicativePrice>;

export const hotelSummary = openObject({
  hotelId,
  name: displayName,
  localName,
  stars: z.number().nullable(),
  address: openObject({
    line: knownLocaleText.nullable(),
    countryCode: z.string().nullable(),
    region: placeRef.nullable(),
  }),
  location: latLng.nullable(),
  timeZone: z.string().nullable(),
  distanceMeters: z.number().nullable(),
  indicativePrice: indicativePrice.nullable(),
  /** The cover photo; `null` without one. */
  photo: photo.nullable().describe("The cover photo; null when there is none."),
});

export type HotelSummary = z.infer<typeof hotelSummary>;

/** The top localities of a scope (§7.6); also `search_too_broad` details. */
export const localities = openObject({
  items: z.array(
    openObject({
      place: placeRef,
      count: z
        .number()
        .int()
        .describe("How many of the search's matching hotels belong to the locality."),
      localityTotal: z
        .number()
        .int()
        .describe("How many matching hotels the locality has as a locality, beyond this search's scope too."),
      includes: z.array(
        openObject({ place: placeRef, members: z.number().int() }),
      ),
    }),
  ),
  unassigned: z.number().int(),
  more: z.number().int(),
});

const radiusSource = openEnum(["default", "requested"]);

const destination = openUnion("kind", [
  openObject({
    kind: z.literal("place"),
    place,
    resolution: openEnum([
      "only_match",
      "dominant",
      "by_id",
      "by_country_code",
      "by_locality",
    ]),
    otherMatches: z.number().int(),
    scope: openEnum(["area", "radius", "locality"]).describe(
      "What the search covers: area, the place's whole area; radius, a circle of radiusMeters around center; locality, the hotels that belong to the locality.",
    ),
    center,
    radiusMeters: z.number().nullable(),
    radiusSource: radiusSource.nullable(),
  }),
  openObject({
    kind: z.literal("point"),
    center,
    scope: openEnum(["radius"]),
    radiusMeters: z.number(),
    radiusSource,
  }),
]);

const count = z.number().int();

/** A count of hotels, and when the answer has it. */
const hotels = (what: string) => count.nullable().describe(what);

export const searchResult = openObject({
  destination: destination.nullable(),
  text: z
    .string()
    .nullable()
    .describe(
      "The text searched for, matched as exact words; null when none was given. With a text_corrected note, a close reading of the text sent, which matched nothing.",
    ),
  stay: stayEcho.nullable(),
  pricing: openObject({
    mode: openEnum(["indicative", "none"]),
    covers: openEnum(["page", "pool"])
      .nullable()
      .describe(
        `Which hotels the prices cover: page, the hotels on this page; pool, every matching hotel, as a price sort or price filter needs (the nearest ${LIMITS.poolLimit.toLocaleString("en-US")} when more match); null without prices.`,
      ),
    status: openEnum(["ok", "unavailable"]).nullable(),
  }),
  sort: openEnum([
    "popularity",
    "distance",
    "relevance",
    "stars_desc",
    "price_asc",
    "price_desc",
  ]),
  coverage: openObject({
    matched: count.describe(
      "Hotels that match the destination, the text and every filter but the price filter.",
    ),
    priced: hotels(
      "Hotels priced: those on this page, or with a price sort or price filter the whole priced set (pricing.covers); null without prices.",
    ),
    withPrice: hotels("Of those priced, how many have an indicative price; null when prices weren't asked for or are unavailable."),
    poolRadiusMeters: z
      .number()
      .nullable()
      .describe(
        `When a price sort or price filter priced only the nearest ${LIMITS.poolLimit.toLocaleString("en-US")}: how far the farthest of them is from the center, in meters; otherwise null.`,
      ),
    excludedNoPrice: hotels("With a price filter: priced hotels left out for having no indicative price; otherwise null."),
    excludedNoFacilityData: hotels(
      "With an amenity filter: hotels left out for listing no facilities at all, though they may have the amenity; otherwise null.",
    ),
    withinMaxRadius: hotels(
      `For a radius under ${LIMITS.radiusMetersMax.toLocaleString("en-US")} m: how many would match within ${LIMITS.radiusMetersMax.toLocaleString("en-US")} m of the center; otherwise null.`,
    ),
    textAnywhere: hotels(
      "With text and a place: the hotels that match the text anywhere in the place's country; otherwise null.",
    ),
    localities: localities
      .nullable()
      .describe("For an area: its top localities, the towns its matching hotels belong to; otherwise null."),
    nameAsText: hotels(
      "When a place_name search matched few hotels: how many in its country match the name as text; otherwise null.",
    ),
  }).describe("What the search covered: counts of hotels, each null when it doesn't apply."),
  coupons: z
    .array(accountCoupon)
    .nullable()
    .optional()
    .describe(
      "The coupons in the user's account that an order in this search's currency, of what it lists, can take now: none that is used, expired, paused or held by an unpaid order, or that the account can't use. Each amount says its currency. The prices here are without them; get_hotel_offers gives each offer's total with the one its order takes. Empty when there is none; null when they couldn't be read this time, which doesn't say there is none. Absent from a server before 9.0.",
    ),
  points: pointsBalance
    .nullable()
    .optional()
    .describe(
      "The points in the user's account. The prices here are without them; an order uses them by itself, after any coupon, for at most half of the rest, and get_hotel_offers gives each offer's total with them. null when there are none. Absent when they couldn't be read this time, for a merchant account and from a server before 9.0: that doesn't say there are none.",
    ),
  held: heldField,
  history: historyField,
  data: z.array(hotelSummary),
  nextCursor: z
    .string()
    .nullable()
    .describe("Pass it back as cursor for the next page; null on the last page."),
  notes: z.array(searchNote),
});

export type SearchResult = z.infer<typeof searchResult>;
