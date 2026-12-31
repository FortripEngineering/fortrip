import { z } from "zod";

import { countIsoDateDays, isIsoDate } from "./dates.ts";
import { hotelId, itemId, offerId, orderId, orderIdOrItemOrReference, placeId, priceMatchId, priceWatchId, roomTypeId } from "./conventions/ids.ts";
import { echoedMoney, either, requestMoney, statedMoney } from "./conventions/money.ts";
import { localDate } from "./conventions/time.ts";
import {
  flag,
  nonEmpty,
  oneOf,
  strictInput,
  text,
  wholeNumber,
} from "./fields.ts";
import {
  GUEST_NAME_MESSAGE,
  guestNameRe,
  normalizeGuestName,
} from "./guest-name.ts";
import { CURRENCIES, LIMITS } from "./limits.ts";
import { FILTERABLE_AMENITIES, SEARCH_SORTS } from "./vocabulary.ts";

/*
 * What an agent may send to API v1 (spec §7.1, §8, §9.1, §10.1, §10.5). Every
 * schema is strict (an unknown key is named, never dropped), carries its own
 * messages (see `fields.ts`) and describes every leaf: the descriptions reach
 * MCP clients and the docs through the JSON Schema. Whatever needs no catalogue
 * or supplier to decide is decided here and answers 400. No schema compares a
 * date with today or counts a stay's nights against the limit: the service
 * does both (`stay_in_past`, `stay_unsupported`), so each has one answer on
 * every surface.
 */

const locale = oneOf("locale", ["en", "zh"] as const).describe(
  "Language for names and text in the response: en or zh.",
);

/** An opaque cursor from a previous response. */
const cursor = nonEmpty("cursor");

const note = z
  .string({ error: "note must be text" })
  .optional()
  .describe(
    `What the user's next assistant needs to go on from here, in the user's language: what they want of the stay and why, who comes along, what they chose or ruled out and the reason, what they looked for and didn't find, a price they saw elsewhere, how a place they stayed at was, what they still wait for. The whole of it each time, not only what is new; say where something is your guess. Not the place, dates or prices: those are on record. Empty when they have said nothing of the kind. They read it too: hotels by name, not id, and not "the user".`,
  );

// ---------------------------------------------------------------------------
// Stay

export const offerDates = strictInput({
  checkIn: localDate.describe(
    "Check-in date in the hotel's calendar, yyyy-MM-dd.",
  ),
  checkOut: localDate.describe(
    `Check-out date in the hotel's calendar, yyyy-MM-dd, after check-in. Stays are 1 to ${LIMITS.nights} nights; a longer one answers stay_unsupported (max_nights): ask the user whether to split it into consecutive stays.`,
  ),
}).superRefine((value, ctx) => {
  if (!isIsoDate(value.checkIn) || !isIsoDate(value.checkOut)) return;
  if (countIsoDateDays(value.checkIn, value.checkOut) < 1) {
    ctx.addIssue({
      code: "custom",
      path: ["checkOut"],
      message: "checkOut must be after the check-in date",
    });
  }
});

export type OfferDates = z.output<typeof offerDates>;

export const stay = offerDates.safeExtend({
  rooms: z
    .array(
      strictInput({
        adults: wholeNumber("adults", 1, LIMITS.adultsPerRoom).describe(
          "Adults in this room.",
        ),
        childrenAges: z
          .array(wholeNumber("Each child's age", 0, LIMITS.childAgeMax), {
            error: `childrenAges must list each child's age (0 to ${LIMITS.childAgeMax}) in this room, at most ${LIMITS.childrenPerRoom}; with no children in the room, send an empty list: []`,
          })
          .max(LIMITS.childrenPerRoom, {
            error: `childrenAges must list each child's age (0 to ${LIMITS.childAgeMax}) in this room, at most ${LIMITS.childrenPerRoom}`,
          })
          .describe(
            "Age of each child in this room, 0 to 17. An empty list means no children.",
          ),
      }),
      { error: `rooms must list 1 to ${LIMITS.rooms} rooms` },
    )
    .min(1, { error: `rooms must list 1 to ${LIMITS.rooms} rooms` })
    .max(LIMITS.rooms, {
      error: `rooms must list 1 to ${LIMITS.rooms} rooms`,
    })
    .describe(
      `The rooms wanted, 1 to ${LIMITS.rooms}, each with its party.`,
    ),
});

export type Stay = z.infer<typeof stay>;

// ---------------------------------------------------------------------------
// Destination

const countryCode = z
  .string({ error: "countryCode must be an ISO 3166-1 alpha-2 code" })
  .regex(/^[A-Z]{2}$/, {
    error: "countryCode must be 2 uppercase letters (ISO 3166-1 alpha-2)",
  });

const radiusMeters = wholeNumber("radiusMeters", 1, LIMITS.radiusMetersMax)
  .optional()
  .describe(
    `Radius in meters, 1 to ${LIMITS.radiusMetersMax}. Left out, the service picks one.`,
  );

function bounded(name: string, min: number, max: number) {
  const error = `${name} must be a number from ${min} to ${max}`;
  return z.number({ error }).min(min, { error }).max(max, { error });
}

const KINDS = ["place_name", "place", "point", "country", "locality"] as const;

export const destination = z.discriminatedUnion(
  "kind",
  [
    strictInput({
      kind: z
        .literal("place_name", { error: "kind must be place_name" })
        .describe("A place named in words, with its country."),
      name: text("name", 1, LIMITS.textLength).describe(
        "The place name, in any language, e.g. Tokyo or 东京. It must match the place's name exactly: accents and periods count. Its region may follow a comma: Otaru, Hokkaido.",
      ),
      countryCode: countryCode.describe(
        "ISO 3166-1 alpha-2 country the place is in, e.g. JP. Ask the user when it is unclear.",
      ),
      radiusMeters,
    }),
    strictInput({
      kind: z
        .literal("place", { error: "kind must be place" })
        .describe("A place id from an earlier response."),
      placeId: placeId.describe("placeId from an earlier response."),
      radiusMeters,
    }),
    strictInput({
      kind: z
        .literal("point", { error: "kind must be point" })
        .describe(
          "A point the user asked to stay near: a landmark or an address they named, or the coordinates hotel details showed.",
        ),
      location: strictInput({
        lat: bounded("lat", -90, 90).describe("Latitude, WGS84."),
        lng: bounded("lng", -180, 180).describe("Longitude, WGS84."),
      }).describe("The point, WGS84."),
      radiusMeters,
    }),
    strictInput({
      kind: z
        .literal("country", { error: "kind must be country" })
        .describe("A whole country."),
      countryCode: countryCode.describe("ISO 3166-1 alpha-2 country, e.g. JP."),
    }),
    strictInput({
      kind: z
        .literal("locality", { error: "kind must be locality" })
        .describe("A locality listed in an earlier search response."),
      placeId: placeId.describe("placeId of the locality."),
      radiusMeters,
    }),
  ],
  {
    error: `destination.kind must be one of: ${KINDS.join(", ")}`,
  },
);

export type Destination = z.infer<typeof destination>;

// ---------------------------------------------------------------------------
// Search

const textQuery = z
  .string({
    error: `text must be text of 1 to ${LIMITS.textLength} characters`,
  })
  .trim()
  .min(1, {
    error: `text must be text of 1 to ${LIMITS.textLength} characters`,
  })
  .max(LIMITS.textLength, {
    error: `text must be text of 1 to ${LIMITS.textLength} characters`,
  });

const starsError = "must be from 1 to 5 in steps of 0.5";

function starBound(name: string) {
  return z
    .number({ error: `${name} ${starsError}` })
    .min(1, { error: `${name} ${starsError}` })
    .max(5, { error: `${name} ${starsError}` })
    .refine((value) => Number.isInteger(value * 2), {
      error: `${name} ${starsError}`,
    });
}

const amenitiesError = `amenities must list 1 to ${LIMITS.amenityFilters} codes from: ${FILTERABLE_AMENITIES.join(", ")}`;

const searchFilters = strictInput({
  stars: strictInput({
    min: starBound("stars.min")
      .optional()
      .describe("Lowest star rating, 1 to 5 in steps of 0.5."),
    max: starBound("stars.max")
      .optional()
      .describe("Highest star rating, 1 to 5 in steps of 0.5."),
  })
    .superRefine((value, ctx) => {
      if (
        value.min !== undefined &&
        value.max !== undefined &&
        value.min > value.max
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["max"],
          message: "stars.max must be at least stars.min",
        });
      }
    })
    .optional()
    .describe(
      "Star rating range. Unrated hotels are left out whenever it is set.",
    ),
  amenities: z
    .array(oneOf("Each amenity", FILTERABLE_AMENITIES), { error: amenitiesError })
    .min(1, { error: amenitiesError })
    .max(LIMITS.amenityFilters, { error: amenitiesError })
    .optional()
    .describe(
      `Amenities every hotel must list, 1 to ${LIMITS.amenityFilters} of the codes a search can filter by. A hotel's own amenities can hold other codes.`,
    ),
  price: strictInput({
    minPerRoomNight: requestMoney("filters.price.minPerRoomNight")
      .optional()
      .describe(
        'Lowest price per room per night. For "about 200" send both, such as 150 and 250: under a maximum alone many hotels cost far less.',
      ),
    maxPerRoomNight: requestMoney("filters.price.maxPerRoomNight")
      .optional()
      .describe("Highest price per room per night."),
  })
    .superRefine(({ minPerRoomNight: min, maxPerRoomNight: max }, ctx) => {
      const issue = (path: string[], message: string) =>
        ctx.addIssue({ code: "custom", path, message });
      if (!min && !max) {
        issue(
          [],
          "filters.price needs minPerRoomNight, maxPerRoomNight or both",
        );
      } else if (min && max && min.currency !== max.currency) {
        issue(
          ["minPerRoomNight", "currency"],
          "minPerRoomNight and maxPerRoomNight must be in the same currency",
        );
      } else if (min && max && Number(min.amount) > Number(max.amount)) {
        issue(
          ["maxPerRoomNight"],
          "maxPerRoomNight must be at least minPerRoomNight",
        );
      }
    })
    .optional()
    .describe(
      "Price range, by each hotel's lowest price. Needs indicative pricing, so a stay.",
    ),
})
  .optional()
  .describe("Filters every hotel in the answer must pass.");

/** A next page carries these and nothing else. */
const NEXT_PAGE_KEYS = new Set(["cursor", "limit", "note"]);

/** `POST /v1/hotels/search` and the MCP `search_hotels` arguments. */
export const searchHotelsInput = strictInput({
  destination: destination
    .optional()
    .describe("Where to search. A first page needs this, `text`, or both."),
  text: textQuery
    .optional()
    .describe(
      `Hotel name, brand or area, matched word for word; 1 to ${LIMITS.textLength} characters.`,
    ),
  stay: stay
    .optional()
    .describe(
      "Dates and party. Needed for indicative prices. Search uses only the dates when the rooms differ.",
    ),
  pricing: oneOf("pricing", ["indicative", "none"] as const)
    .optional()
    .describe(
      "`indicative` adds an indicative price per hotel and needs a stay; `none` skips prices. Default: indicative with a stay, otherwise none.",
    ),
  filters: searchFilters,
  sort: oneOf("sort", SEARCH_SORTS)
    .optional()
    .describe(
      "Default: `relevance` with `text`, else `popularity`, the nearer kilometers first around a point. `price_asc` starts at the cheapest bed: for a budget use `filters.price`. `distance` needs a destination, the price orders need indicative pricing.",
    ),
  limit: wholeNumber("limit", 1, LIMITS.pageSizeMax)
    .optional()
    .describe(
      `Hotels per page, 1 to ${LIMITS.pageSizeMax}. Default ${LIMITS.pageSizeDefault}.`,
    ),
  cursor: cursor
    .optional()
    .describe(
      "The cursor the previous response gave for its next page (`nextCursor`). Only `limit` and `note` can go with it.",
    ),
  locale: locale.optional(),
  currency: oneOf("currency", CURRENCIES)
    .optional()
    .describe(
      `The currency to show prices in, only when the user asks for one. Every price says its own currency.`,
    ),
  note,
}).superRefine((input, ctx) => {
  const issue = (path: (string | number)[], message: string) =>
    ctx.addIssue({ code: "custom", path, message });

  if (input.cursor !== undefined) {
    for (const [key, value] of Object.entries(input)) {
      if (value !== undefined && !NEXT_PAGE_KEYS.has(key)) {
        issue(
          [key],
          `${key} cannot be sent with cursor: only limit and note can go with it`,
        );
      }
    }
    return;
  }

  if (input.destination === undefined && input.text === undefined) {
    issue(["destination"], "Provide a destination or text");
  }
  if (input.sort === "distance" && input.destination === undefined) {
    issue(["sort"], "sort distance needs a destination");
  }

  const indicative =
    (input.pricing ?? (input.stay ? "indicative" : "none")) === "indicative";
  if (input.pricing === "indicative" && input.stay === undefined) {
    issue(["stay"], "pricing indicative needs a stay");
  }
  if (!indicative) {
    const reason =
      input.pricing === "none" ? 'pricing is "none"' : "there is no stay";
    if (input.sort === "price_asc" || input.sort === "price_desc") {
      issue(
        ["sort"],
        `${input.sort} needs indicative pricing, but ${reason}`,
      );
    }
    if (input.filters?.price !== undefined) {
      issue(
        ["filters", "price"],
        `filters.price needs indicative pricing, but ${reason}`,
      );
    }
  }
});

export type SearchHotelsInput = z.input<typeof searchHotelsInput>;

// ---------------------------------------------------------------------------
// Hotel detail

/** `GET /v1/hotels/{hotelId}` and the MCP `get_hotel` arguments. */
export const getHotelInput = strictInput({
  hotelId: hotelId.describe("hotelId from a search response."),
  include: z
    .enum(["roomTypes"], {
      error: 'include must be one of: roomTypes, sent as the value itself ("roomTypes"), not a list',
    })
    .optional()
    .describe("`roomTypes` adds the hotel's room types."),
  locale: locale.optional(),
});

export type GetHotelInput = z.input<typeof getHotelInput>;

// ---------------------------------------------------------------------------
// Offers

const hotelIdsError = `hotelIds must list 1 to ${LIMITS.offersHotels} distinct hotelIds`;

const datesError = `dates must list 1 to ${LIMITS.offersDates} stays`;
const staysError = `A call prices at most ${LIMITS.offersStays} stays, one for each hotel on each date`;

const roomTypeIdsError = `roomTypeIds must list 1 to ${LIMITS.offersRoomTypes} distinct roomTypeIds`;

/**
 * How many offers each hotel of an offers call gets on each date: what
 * `limitPerHotel` resolves to, on every surface. `limitPerHotel` is the
 * request's, or undefined when it gave none; `staysWithOffers` counts the
 * call's hotels on its dates that have any offer; `severalDates` says the
 * request had more than one date, whatever came of them. The limit (the
 * default one when none was given) holds while every such stay can have it
 * within the call's budget; past that the budget is split evenly among them.
 * A call has at most `LIMITS.offersStays` stays, so a share is never under 3,
 * and needs no floor; with no stay that has offers, the limit stands. The
 * budget is smaller when no limit was given.
 */
export function offersPerHotel(
  limitPerHotel: number | undefined,
  staysWithOffers: number,
  severalDates = false,
): number {
  const budget =
    limitPerHotel === undefined
      ? LIMITS.offersPerCallDefault
      : LIMITS.offersPerCallMax;
  const share = Math.floor(budget / staysWithOffers);
  const defaultLimit = severalDates ? LIMITS.offersPerDateDefault : LIMITS.offersPerHotelDefault;
  return Math.min(limitPerHotel ?? defaultLimit, share);
}

/** `POST /v1/hotels/offers` and the MCP `get_hotel_offers` arguments. */
export const hotelOffersInput = strictInput({
  hotelIds: z
    .array(hotelId, { error: hotelIdsError })
    .min(1, { error: hotelIdsError })
    .max(LIMITS.offersHotels, { error: hotelIdsError })
    .refine((ids) => new Set(ids).size === ids.length, {
      error: hotelIdsError,
    })
    .describe(`Hotels to price, 1 to ${LIMITS.offersHotels}, no repeats.`),
  dates: z
    .array(offerDates, { error: datesError })
    .min(1, { error: datesError })
    .max(LIMITS.offersDates, { error: `${staysError}. Send the rest in another call.` })
    .superRefine((dates, ctx) => {
      if (dates.length > LIMITS.offersDates) return;
      const seen = new Set<string>();
      dates.forEach(({ checkIn, checkOut }, i) => {
        const key = `${checkIn}:${checkOut}`;
        if (seen.has(key)) {
          ctx.addIssue({ code: "custom", path: [i], message: "These dates are already listed" });
        }
        seen.add(key);
      });
    })
    .describe(
      `The stays to price, 1 to ${LIMITS.offersDates}, no repeats: one for fixed dates, or every one the user is choosing between, whose lengths can differ. Hotels times dates is at most ${LIMITS.offersStays}.`,
    ),
  rooms: stay.shape.rooms.describe(
    "The party (adults, children's ages), the same in every room and on every date. Rooms that differ take a call per party, and go in one order.",
  ),
  filters: strictInput({
    requireBreakfast: flag("requireBreakfast")
      .optional()
      .describe(
        "Keep only offers that include breakfast. Only when the user requires breakfast: it leaves out the hotel's cheaper offers, and at the default limit a hotel's offers already include its cheapest with breakfast.",
      ),
    requireFreeCancellation: flag("requireFreeCancellation")
      .optional()
      .describe(
        "Keep only offers that can still be cancelled free of charge. Only when the user requires free cancellation: it leaves out the hotel's cheaper offers, and at the default limit a hotel's offers already include its cheapest that is free to cancel.",
      ),
  })
    .optional()
    .describe("Filters every offer must pass."),
  roomTypeIds: z
    .array(roomTypeId, { error: roomTypeIdsError })
    .min(1, { error: roomTypeIdsError })
    .max(LIMITS.offersRoomTypes, { error: roomTypeIdsError })
    .refine((ids) => new Set(ids).size === ids.length, {
      error: roomTypeIdsError,
    })
    .optional()
    .describe(
      `The room types to return offers for, by their ids from a recent answer for this hotel (roomTypeId); hotelIds must then be one hotel. 1 to ${LIMITS.offersRoomTypes}, no repeats.`,
    ),
  limitPerHotel: wholeNumber("limitPerHotel", 1, LIMITS.offersPerHotelMax)
    .optional()
    .describe(
      `Offers of a hotel for each date, 1 to ${LIMITS.offersPerHotelMax}. Default ${LIMITS.offersPerHotelDefault} for one date, fewer when the call's hotels share its ${LIMITS.offersPerCallDefault} offers, and ${LIMITS.offersPerDateDefault} for each of several dates.`,
    ),
  locale: locale.optional(),
  currency: oneOf("currency", CURRENCIES)
    .optional()
    .describe(
      `The currency of the prices you last showed the user, or the one they ask for. An order made from these offers is charged in this currency, unless the user picks another on its payment page. Alipay and WeChat Pay are there on a CNY order only.`,
    ),
  note,
}).superRefine((input, ctx) => {
  const hotels = input.hotelIds.length;
  const dates = input.dates.length;
  const stays = hotels * dates;
  if (hotels <= LIMITS.offersHotels && dates <= LIMITS.offersDates && stays > LIMITS.offersStays) {
    const maxDates = Math.floor(LIMITS.offersStays / hotels);
    ctx.addIssue({
      code: "custom",
      path: ["dates"],
      message: `${staysError}: ${hotels} hotels on ${dates} dates are ${stays}. Send at most ${maxDates} ${maxDates === 1 ? "date" : "dates"} a call with these hotels.`,
    });
  }
  if (input.roomTypeIds !== undefined && input.hotelIds.length > 1) {
    ctx.addIssue({
      code: "custom",
      path: ["roomTypeIds"],
      message: "roomTypeIds takes room types of one hotel: send one hotelId with it",
    });
  }
});

export type HotelOffersInput = z.input<typeof hotelOffersInput>;

// ---------------------------------------------------------------------------
// Orders

/** A guest's first or last name: Latin letters as on the passport, after the
 *  same normalizing the order applies. */
function guestName(name: string) {
  return text(name, 1, LIMITS.guestName)
    .refine((value) => normalizeGuestName(value) !== "", {
      error: `${name} must not be blank: list only the guests the user named, as they gave the names; one guest per room is enough`,
    })
    .refine(
      (value) => {
        const normalized = normalizeGuestName(value);
        return normalized === "" || guestNameRe.test(normalized);
      },
      { error: GUEST_NAME_MESSAGE },
    );
}

const contactNameError = `name must be text of 1 to ${LIMITS.contactName} characters`;

/** The contact's name: one field, in any script, trimmed, every run of
 *  whitespace one space, and not only invisible characters. */
const contactName = z
  .string({ error: contactNameError })
  .trim()
  .overwrite((value) => value.replace(/\s+/g, " "))
  .min(1, { error: contactNameError })
  .max(LIMITS.contactName, { error: contactNameError })
  // Empty is `min`'s to report; this is for a name with nothing to see.
  .refine((value) => value === "" || value.replace(/[\p{Cf}\s]/gu, "") !== "", {
    error: contactNameError,
  });

const emailError = "email must be an email address";
const itemsError = `items must list 1 to ${LIMITS.orderItems} items, each item's quantity counted`;
/** What to do with more than an order holds. The obvious way, a second
 *  order of the same offer, would close the first: a new order with an
 *  offer of an unpaid one replaces it. Nothing was made yet, so it speaks
 *  of the items sent, not of an order and its rest. */
const tooManyItemsError = `${itemsError}. Split them into two orders that share no offer (a new order with an offer of an unpaid one replaces it): for more of one offer than an order holds, search again for a second offer.`;
const guestsError =
  "guests must list at least one guest per room, and rooms one entry per room of the offer, not one per adult";
const maxGuestsPerRoom = LIMITS.adultsPerRoom + LIMITS.childrenPerRoom;

/** `POST /v1/orders` and the MCP `create_order` arguments. `items` comes
 *  first: it is the first property a model reads, and the offer goes inside
 *  its item (a model that also sent a top-level `offerId` was refused). */
function createOrderInputOf(esim: boolean) {
  return strictInput({
    items: z
      .array(
        strictInput({
          offerId: offerId.describe(
            "The offer to order: an offerId from an offers response.",
          ),
          hotel: strictInput({
            rooms: z
              .array(
                strictInput({
                  guests: z
                    .array(
                      strictInput({
                        firstName: guestName("firstName").describe(
                          "Guest's first name, in Latin letters as on the passport; accents are fine (Müller → Mueller).",
                        ),
                        lastName: guestName("lastName").describe(
                          "Guest's last name, in Latin letters as on the passport.",
                        ),
                      }),
                      { error: guestsError },
                    )
                    .min(1, { error: guestsError })
                    .max(maxGuestsPerRoom, {
                      error: `guests must list at most ${maxGuestsPerRoom} guests per room`,
                    })
                    .describe(
                      "Guests staying in this room: at least one, no more than the room sleeps. List only the guests the user named; one is enough, even when more adults share the room. Never invent a guest.",
                    ),
                }),
                { error: `rooms must list 1 to ${LIMITS.rooms} rooms` },
              )
              .min(1, { error: `rooms must list 1 to ${LIMITS.rooms} rooms` })
              .max(LIMITS.rooms, {
                error: `rooms must list 1 to ${LIMITS.rooms} rooms`,
              })
              .describe(
                "One entry per room of the offer, in order, not one per adult.",
              ),
            specialRequests: text("specialRequests", 0, LIMITS.specialRequests)
              .optional()
              .describe("Requests for the hotel, in English. Not guaranteed."),
          })
            .optional()
            .describe("What the hotel needs to know: only in a hotel's item."),
          quantity: wholeNumber("quantity", 1, LIMITS.orderItems)
            .optional()
            .describe(esim ? "How many of this offer: for eSIMs, one per phone. Leave it out for a hotel." : "How many of this offer. Leave it out for a hotel."),
        }),
        { error: itemsError },
      )
      .min(1, { error: itemsError })
      .max(LIMITS.orderItems, { error: tooManyItemsError })
      .describe(
        `What to order: one item per offer${esim ? ", a hotel's or an eSIM's" : ""}. A hotel's item also holds what its hotel needs to know. The offerId goes inside the item, not beside items.`,
      ),
    contact: strictInput({
      name: contactName.describe(
        `Contact person's full name, in any script, at most ${LIMITS.contactName} characters.`,
      ),
      email: z
        .string({ error: emailError })
        .trim()
        .pipe(z.email({ error: emailError }))
        .describe("Contact email; the confirmation is sent here."),
      phone: text("phone", LIMITS.contactPhoneMin, LIMITS.contactPhoneMax)
        .optional()
        .describe("Contact phone number, with country code; required when the order has a hotel."),
    }).describe("Who the suppliers and the confirmation reach."),
    couponCode: text("couponCode", 1, LIMITS.couponCode)
      .optional()
      .describe(
        "A code the user gave for a coupon. It is redeemed into the user's account and the coupon it gives is applied to this order. Leave it out otherwise: a coupon already in the account needs no code. A code that can't be used doesn't stop the order; the answer says why.",
      ),
    note,
  }).superRefine((input, ctx) => {
    const items = input.items;
    // A hotel's item is one, whatever quantity it wrongly gives: that has its own issue.
    const count = items.reduce((n, i) => n + (i.hotel ? 1 : (i.quantity ?? 1)), 0);
    // Too many entries is the array's own issue: say it once.
    if (items.length <= LIMITS.orderItems && count > LIMITS.orderItems) {
      ctx.addIssue({ code: "custom", path: ["items"], message: tooManyItemsError });
    }
    const seen = new Set<string>();
    items.forEach((item, i) => {
      if (seen.has(item.offerId)) {
        ctx.addIssue({
          code: "custom",
          path: ["items", i, "offerId"],
          message: item.hotel
            ? "A hotel offer is listed once: its rooms are in the offer."
            : esim
            ? "An offer is listed once: for several eSIMs of one offer, give quantity."
            : "An offer is listed once: for several of one offer, give quantity.",
        });
      }
      seen.add(item.offerId);
      if (item.hotel && (item.quantity ?? 1) !== 1) {
        ctx.addIssue({
          code: "custom",
          path: ["items", i, "quantity"],
          message: "A hotel's rooms are in its offer: leave out quantity.",
        });
      }
    });
    if (input.contact.phone === undefined && items.some((i) => i.hotel)) {
      ctx.addIssue({ code: "custom", path: ["contact", "phone"], message: "phone is required when the order has a hotel" });
    }
  });
}

export const createOrderInput = createOrderInputOf(true);

/** `create_order`'s input for a host whose eSIM sales are off: the same
 *  fields, described without eSIMs (`toolsFor`). */
export const createOrderInputWithoutEsims = createOrderInputOf(false);

export type CreateOrderInput = z.input<typeof createOrderInput>;

/** `GET /v1/orders/{orderId}` and the MCP `get_order` arguments. */
export const getOrderInput = strictInput({
  orderId: orderIdOrItemOrReference.describe(
    "The order's orderId, one of its items' id (itemId), or the reference the user quotes for it, such as FT-7KQ2MX9P.",
  ),
  locale: locale.optional(),
});

export type GetOrderInput = z.input<typeof getOrderInput>;

const listLimitError = `limit must be a whole number from 1 to ${LIMITS.ordersPageSizeMax}`;

/** `GET /v1/orders` and the MCP `list_orders` arguments. A query string gives
 *  `limit` as text, so it is coerced. */
export const listOrdersInput = strictInput({
  cursor: cursor
    .optional()
    .describe("The cursor the previous page of orders gave for the next one (`nextCursor`)."),
  limit: z.coerce
    .number({ error: listLimitError })
    .int({ error: listLimitError })
    .min(1, { error: listLimitError })
    .max(LIMITS.ordersPageSizeMax, { error: listLimitError })
    .optional()
    .describe(
      `Orders per page, 1 to ${LIMITS.ordersPageSizeMax}. Default ${LIMITS.pageSizeDefault}.`,
    ),
  locale: locale.optional(),
});

export type ListOrdersInput = z.input<typeof listOrdersInput>;

/** `POST /v1/orders/{orderId}/cancel` and the MCP `cancel_order` arguments:
 *  the order, the items to cancel when only some, and the penalty the user
 *  agreed to as a ceiling. The server computes the refund; a higher penalty
 *  now answers `cancellation_changed`. An order not paid is cancelled whole,
 *  its penalty 0: it is closed. */
const cancelOrderIdError =
  "orderId must be the order's ord_ id. To cancel one item, pass its order's id and list the item's itm_ id in items.";
const cancelItemsError = `items must list 1 to ${LIMITS.orderItems} itemIds`;

export const cancelOrderInput = strictInput({
  orderId: z
    .string({ error: cancelOrderIdError })
    .regex(/^ord_[0-9A-Za-z]+$/, { error: cancelOrderIdError })
    .describe("The orderId of the order to cancel."),
  items: z
    .array(itemId, { error: cancelItemsError })
    .min(1, { error: cancelItemsError })
    .max(LIMITS.orderItems, { error: cancelItemsError })
    .optional()
    .describe("To cancel only some items of a paid order: their itemIds. Leave it out to cancel every item that still stands."),
  expectedStatus: z.enum(["awaiting_payment", "confirming", "confirmed", "partial", "needs_attention"], {
    error: "Read the order and use the status shown to the user when they agreed to cancel.",
  }).describe("The order status shown when the user agreed to cancel."),
  maximumPenalty: echoedMoney(
    "maximumPenalty",
    "the penalty on the order's Cancel line (cancel.penalty), as returned; for an unpaid order, 0 in the order's currency",
  ).describe(
    "The most the user agreed to lose: the money of the penalty on the Cancel line, as the call there has it (cancel.penalty; with items, the sum of theirs), 0 in the order's currency for an unpaid order.",
  ),
}).superRefine((input, ctx) => {
  if (!input.items) return;
  const seen = new Set<string>();
  input.items.forEach((id, i) => {
    if (seen.has(id)) ctx.addIssue({ code: "custom", path: ["items", i], message: "items lists each itemId once" });
    seen.add(id);
  });
  if (input.expectedStatus === "awaiting_payment") {
    ctx.addIssue({ code: "custom", path: ["items"], message: "An unpaid order is closed whole: leave out items." });
  }
});

export type CancelOrderInput = z.input<typeof cancelOrderInput>;

const esimCountriesError = `countries must list 1 to ${LIMITS.esimCountries} ISO 3166-1 alpha-2 codes`;

const addToError = "addTo must be the itemId of an eSIM the user has, such as itm_…, from get_order or list_orders";

/** `POST /v1/esims/search` and the MCP `search_esims` arguments: the trip's
 *  countries, or the eSIM to add to. */
export const searchEsimsInput = strictInput({
  countries: z
    .array(
      z.string({ error: "a country must be 2 uppercase letters (ISO 3166-1 alpha-2), such as JP" }).regex(/^[A-Z]{2}$/, {
        error: "a country must be 2 uppercase letters (ISO 3166-1 alpha-2), such as JP",
      }),
      { error: esimCountriesError },
    )
    .min(1, { error: esimCountriesError })
    .max(LIMITS.esimCountries, { error: esimCountriesError })
    .superRefine((codes, ctx) => {
      codes.forEach((code, i) => {
        if (codes.indexOf(code) !== i) ctx.addIssue({ code: "custom", path: [i], message: "countries lists each country once" });
        // The one code a model is likely to guess wrong.
        if (code === "UK") ctx.addIssue({ code: "custom", path: [i], message: "the United Kingdom is GB" });
      });
    })
    .optional()
    .describe("The countries of the trip, as ISO 3166-1 alpha-2 codes (JP, KR). Leave out with addTo."),
  addTo: z
    .string({ error: addToError })
    .regex(/^itm_[0-9A-Za-z]+$/, { error: addToError })
    .optional()
    .describe("To add data or days to an eSIM the user already has on a phone: its itemId."),
  days: wholeNumber("days", 1, LIMITS.esimDays)
    .optional()
    .describe("The trip's length in days, or how many more days the user needs. Day passes are offered only when it is given."),
  locale: locale.optional(),
  currency: oneOf("currency", CURRENCIES)
    .optional()
    .describe(
      `The currency of the prices you last showed the user, or the one they ask for. All of an order's offers are in one currency.`,
    ),
  note,
}).superRefine((input, ctx) => {
  if (!input.countries && !input.addTo) ctx.addIssue({ code: "custom", path: ["countries"], message: esimCountriesError });
});

export type SearchEsimsInput = z.input<typeof searchEsimsInput>;

const manageEsimIdError = "itemId must be the itm_ id of an eSIM the user has, from get_order or list_orders";

/** What `manage_esim` does to an eSIM. Each can be undone by another. */
export const ESIM_ACTIONS = ["pause", "resume"] as const;

/** `POST /v1/esims/{itemId}/manage` and the MCP `manage_esim` arguments. */
export const manageEsimInput = strictInput({
  itemId: z
    .string({ error: manageEsimIdError })
    .regex(/^itm_[0-9A-Za-z]+$/, { error: manageEsimIdError })
    .describe("The eSIM's itemId."),
  action: oneOf("action", ESIM_ACTIONS).describe("pause stops its data; resume starts it again."),
  locale: locale.optional(),
});

export type ManageEsimInput = z.input<typeof manageEsimInput>;

/** The longest shared payment token taken. Its format is Stripe's, so it is
 *  not pinned here: the service and Stripe judge the token. */
const SHARED_PAYMENT_TOKEN_MAX = 255;

const sharedPaymentTokenError =
  "sharedPaymentToken must be the shared payment token the user's agent got from Stripe";

/** The ways an order is paid: the order's own link, or through `pay_order`
 *  a shared payment token, which the order offers as `payment.tokenRequest`. */
export const PAY_WAYS = ["payment_link", "stripe_shared_payment_token"] as const;
export type PayWay = (typeof PAY_WAYS)[number];

/** `POST /v1/orders/{orderId}/pay` and the MCP `pay_order` arguments: the
 *  order, the Stripe shared payment token granted for it, and the total the
 *  user approved. A total other than the order's answers
 *  `payment_total_mismatch` and charges nothing. */
const PAY_OTHER_CURRENCY =
  "a token pays a USD order only. An order in another currency is paid by the user at its payment link: give them the link, and never convert or relabel the total";

export const payOrderInput = strictInput({
  orderId: orderId.describe("The orderId of the order to pay."),
  sharedPaymentToken: z
    .string({ error: sharedPaymentTokenError })
    .min(1, { error: sharedPaymentTokenError })
    .max(SHARED_PAYMENT_TOKEN_MAX, { error: sharedPaymentTokenError })
    .describe(
      "The shared payment token (spt_…) the user approved for this order, requested with the usage limits the order gives for a token (payment.tokenRequest.usageLimits).",
    ),
  // USD alone: an order offers a token request only when it is in USD. A
  // total in another currency is not a field to correct: relabelled or
  // converted it would be a total the user never approved.
  total: requestMoney("total", ["USD"], PAY_OTHER_CURRENCY).describe(
    "The total the user approved: the order's total, amount and currency, exactly as the order gives it (total).",
  ),
});

export type PayOrderInput = z.input<typeof payOrderInput>;

// ---------------------------------------------------------------------------
// Price match

const SITE_MAX = 64;
// Booking sites' own links for a dated stay run to several hundred characters
// (one measured at 744), so the limit leaves room for them.
const LINK_MAX = 2048;

const linkError = `link must be an https URL of at most ${LINK_MAX} characters`;
const siteError = `site must be text of 1 to ${SITE_MAX} characters`;

/** The site's name: trimmed, and not blank. */
const site = z
  .string({ error: siteError })
  .trim()
  .min(1, { error: siteError })
  .max(SITE_MAX, { error: siteError });

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/** `POST /v1/price-matches` and the MCP `request_price_match` arguments:
 *  the offer, the other site as the user named it, and what else the user
 *  gave of what they saw there. */
export const requestPriceMatchInput = strictInput({
  offerId: offerId.describe(
    "The offerId of the offer the user saw cheaper on another site, as an offers answer gave it.",
  ),
  site: site.describe(
    `The other site's name as the user gave it, such as a booking site or the hotel's own website; 1 to ${SITE_MAX} characters.`,
  ),
  link: text("link", 1, LINK_MAX)
    .refine(isHttpsUrl, { error: linkError })
    .optional()
    .describe(
      `The link to the page where the user saw the price: on that site, or on a comparison site that leads to it. Ask the user for it. An https URL of at most ${LINK_MAX} characters.`,
    ),
  seenTotal: statedMoney("seenTotal")
    .optional()
    .describe(
      "The total the user says they saw on that site for the same stay, if they gave one, in the currency they saw it in.",
    ),
  locale: locale.optional(),
});

export type RequestPriceMatchInput = z.input<typeof requestPriceMatchInput>;

/** `GET /v1/price-matches/{priceMatchId}` and the MCP `get_price_match` arguments. */
export const getPriceMatchInput = strictInput({
  priceMatchId: priceMatchId.describe("The priceMatchId the price-match request answered with."),
});

export type GetPriceMatchInput = z.input<typeof getPriceMatchInput>;

/** `POST /v1/price-watches` and the MCP `watch_price` arguments: the offer
 *  to watch, the watch to stop, or neither, to list them. */
export const watchPriceInput = strictInput({
  offerId: offerId
    .optional()
    .describe("The offer whose price to watch. Left out, with no stop either, the watches are listed."),
  stop: priceWatchId.optional().describe("The id of the watch to stop. Never with offerId."),
  locale: locale.optional(),
  note,
}).superRefine((input, ctx) => {
  if (input.offerId !== undefined && input.stop !== undefined) {
    ctx.addIssue({
      code: "custom",
      path: ["stop"],
      message: "offerId starts a watch and stop ends one: send one of them, or neither to list the watches",
    });
  }
});

export type WatchPriceInput = z.input<typeof watchPriceInput>;

/** `POST /v1/account` and the MCP `manage_account` arguments: a code to redeem
 *  first, a note to pass on, both, or neither, to only read. */
export const manageAccountInput = strictInput({
  redeem: text("redeem", 1, LIMITS.couponCode)
    .optional()
    .describe("A code the user asks to redeem."),
  locale: locale.optional(),
  note,
});

export type ManageAccountInput = z.input<typeof manageAccountInput>;
