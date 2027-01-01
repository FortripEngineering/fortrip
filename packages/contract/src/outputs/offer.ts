import { z } from "zod";

import { hotelId, offerId, roomTypeId } from "../conventions/ids.ts";
import { money } from "../conventions/money.ts";
import { openEnum, openObject } from "../conventions/open.ts";
import { instant, localDate } from "../conventions/time.ts";
import { LIMITS } from "../limits.ts";
import { displayName, localizedText, localName, photo, stayEcho } from "./common.ts";
import { heldField } from "./held.ts";
import { roomType } from "./hotel.ts";
import { offerEarnsField, offerPointsField } from "./points.ts";

/* `POST /v1/hotels/offers` (spec §9.2, §9.3). */

export const meals = openObject({
  known: z.boolean(),
  included: z.array(openEnum(["breakfast", "lunch", "dinner"])).nullable(),
  unspecifiedMainMeals: z
    .number()
    .int()
    .nullable()
    .describe(
      "Main meals a day beyond included that the rate doesn't name (e.g. 1 when a half-board rate doesn't say lunch or dinner); null when known is false.",
    ),
  allInclusive: z.boolean().nullable(),
  guestsCoveredPerRoom: z
    .number()
    .int()
    .nullable()
    .describe(
      "How many guests in each room the meals are for; fewer than the guests in the room means not everyone gets them. null when not stated.",
    ),
  label: localizedText.nullable(),
}).describe(
  "What the rate includes to eat. known false: the meals are unknown, not none, and included, unspecifiedMainMeals and allInclusive are null.",
);

/** What a fee payable at the property is for, in Fortrip's words. */
export const FEE_KINDS = [
  "tax",
  "resort_fee",
  "other",
  "unknown",
] as const;

export type FeeKind = (typeof FEE_KINDS)[number];

export const payAtProperty = openObject({
  disclosure: openEnum(["complete", "incomplete"]),
  items: z.array(
    openObject({
      kind: openEnum(FEE_KINDS).describe(
        "What the fee is for: tax (a city, tourist or other tax the property collects, or a fee the supplier lists as a tax, such as a resort fee), resort_fee (a resort, facility or amenity fee), other (a kind not in this list), unknown (the kind is not stated).",
      ),
      amount: money.nullable(),
      mandatory: z.boolean(),
    }),
  ),
}).describe(
  "Fees paid at the property, on top of the total. An amount is as the supplier lists it: the property may charge it in its own currency, so what is paid there can differ. disclosure complete: items has every fee the supplier lists; empty, it means that none is listed, not that the property charges none. disclosure incomplete: there may be fees not listed.",
);

export const cancellation = openObject({
  status: openEnum(["free", "partial_penalty", "non_refundable", "unknown"]).describe(
    "What a cancellation costs at readAt. free: nothing. non_refundable: all that is paid, now and from here on. partial_penalty: any other penalty. unknown: the terms can't be read, which is not free.",
  ),
  readAt: instant.describe("When these terms were read: status and penalties are as of this time."),
  freeCancellationEndsAt: instant
    .nullable()
    .describe("While status is free: until when a cancellation costs nothing; null means until check-in. null for any other status."),
  penalties: z
    .array(openObject({ startsAt: instant.nullable(), amount: money }))
    .describe("What a cancellation keeps, step by step from the first penalty: each amount from its startsAt on, a null startsAt meaning from the booking."),
}).describe("The cancellation terms, read at readAt.");

export const confirmation = openObject({
  mode: openEnum(["instant", "on_request", "unknown"]).describe(
    "instant: the hotel confirms the booking as soon as it is made. on_request: the hotel confirms or refuses it later, within withinMinutes when stated. unknown: not stated.",
  ),
  withinMinutes: z
    .number()
    .int()
    .nullable()
    .describe("For on_request, the minutes the hotel takes to confirm; null when instant or not stated."),
}).describe("How the hotel confirms a booking of this offer.");

/** The coupon an order of one offer alone would take, and the total with it. */
export const offerCoupon = openObject({
  name: z.string().describe("What the coupon is called, in the language asked for."),
  discount: money.describe("What the coupon takes off the offer's total, or off an eSIM offer's price."),
  total: money.describe("That amount less discount: with the coupon alone. With points on the offer too, what is charged is points.total."),
  onlyFor: z
    .string()
    .nullable()
    .describe("The one booking the coupon is for, in words, as a price match's is; null when it isn't for one booking alone."),
});

export type OfferCoupon = z.infer<typeof offerCoupon>;

/** An offer's own `coupon`, a hotel's or an eSIM's. */
export const offerCouponField = offerCoupon
  .nullable()
  .optional()
  .describe(
    "The coupon create_order applies by itself to an order of this offer alone, and the total with it: the coupon in the user's account that takes the most off it now. A coupon is used on one order: once an order holds it, no other offer's order gets it. null when the account has no coupon an order of this offer alone can take. Absent when the account's coupons couldn't be read this time and where an offer is given outside a search for offers and offer_changed: that doesn't say there is none.",
  );

export const offer = openObject({
  offerId,
  hotelId,
  roomTypeId,
  roomType,
  roomCount: z.number().int(),
  meals,
  cancellation: cancellation.describe(
    "The cancellation terms, read at readAt. The penalties are of what is charged: points.total when the offer has points, else coupon.total when it has a coupon, else total.",
  ),
  confirmation,
  payAtProperty,
  total: money.describe(
    "The price of the whole stay for all rooms before a coupon and points: what is charged when the offer has neither. With points it is points.total, with a coupon alone coupon.total. Fees payable at the property are not in it.",
  ),
  perRoomNight: money.describe(
    "total divided by the rooms and the nights, rounded: for comparison only. It need not multiply back to total.",
  ),
  coupon: offerCouponField,
  points: offerPointsField,
  earns: offerEarnsField,
});

export type Offer = z.infer<typeof offer>;

export const offersRoomType = openObject({
  roomTypeId,
  roomType,
  fromTotal: money.describe(
    "The lowest total quoted for this room type, for the whole stay, before a coupon and points. It is a price to compare, not an offer: it may be for an offer not shown.",
  ),
  offerCount: z.number().int(),
  photos: z
    .array(photo)
    .nullable()
    .describe("Up to 3 photos of the room type; null when the catalogue lists none."),
});

export type OffersRoomType = z.infer<typeof offersRoomType>;

const roomTypes = z
  .array(offersRoomType)
  .nullable()
  .describe(
    "The room types that have an offer for this stay under the request's filters, whether or not their offers are shown, cheapest fromTotal first; to ask for by roomTypeId. An empty array: none has. null: not listed, because the call priced more than one hotel or date.",
  );

const hotelFromTotal = money.describe(
  "The lowest total quoted at this hotel for the stay, before a coupon and points, and before the request's filters, the room types it named and its limit. A price to compare, not an offer: nothing can be ordered from it. When it is lower than every offer and room type here, the request's filters left the cheaper offers out, and a call without filters and without room types named returns them.",
);

const removed = (step: string) => z.number().int().describe(`Offers left out ${step}.`);

export const omitted = openObject({
  byNationality: removed(
    "because the hotel sells them only to guests of some nationalities; Fortrip can't book them",
  ),
  byFilters: removed("by filters"),
  dominated: removed(
    "because another offer of the same room is as good on price and every term, or can't be told apart from one kept",
  ),
  unreadable: removed("because their details came back incomplete or inconsistent"),
  byLimit: removed(
    `by limitPerHotel for this hotel on this date. The default is ${LIMITS.offersPerHotelDefault} for one date or ${LIMITS.offersPerDateDefault} for each of several dates`,
  ),
  byCallLimit: removed(
    `because the stays with offers share ${LIMITS.offersPerCallDefault} offers in all (${LIMITS.offersPerCallMax} when limitPerHotel is given), split evenly by hotel and date`,
  ),
  byRoomTypes: removed("because the request named other room types"),
}).describe("How many offers each selection step left out.");

export type Omitted = z.infer<typeof omitted>;

export const UNAVAILABLE_REASONS = [
  "sold_out",
  "may_not_be_on_sale_yet",
  "no_matching_offers",
  "nationality_restricted",
  "offers_unreadable",
  "not_found",
  "temporarily_unavailable",
  "stay_in_past",
] as const;

const offersOnDates = openObject({
  checkIn: localDate,
  checkOut: localDate,
  hotels: z.array(
    openObject({
      hotelId,
      name: displayName,
      localName,
      timeZone: z.string().nullable(),
      offers: z.array(offer),
      fromTotal: hotelFromTotal,
      roomTypes,
      omitted,
    }),
  ),
  unavailable: z.array(
    openObject({
      hotelId,
      name: displayName
        .nullable()
        .describe("The hotel's name; null when Fortrip has no hotel with this hotelId."),
      localName,
      reason: openEnum(UNAVAILABLE_REASONS).describe(
        "Why the hotel has no offers: sold_out (nothing left for the stay), may_not_be_on_sale_yet (nothing for the stay now, and it is far ahead: the hotel may not have opened those dates, so it is not known to be sold out), no_matching_offers (the filters, or the room types named, left none), nationality_restricted (the hotel sells this stay only to guests of some nationalities; Fortrip can't book it), offers_unreadable (its offers came back incomplete or inconsistent), not_found (Fortrip has no bookable hotel with this hotelId), temporarily_unavailable (offers couldn't be fetched this time; try again), stay_in_past (check-in has passed in the hotel's time zone).",
      ),
      omitted: omitted.nullable(),
      fromTotal: money
        .nullable()
        .describe(
          "The lowest total quoted at this hotel for the stay, before a coupon and points, and before the request's filters and the room types it named: what a call without them starts at. A price to compare, not an offer. null when no offer of the hotel was read for the stay: its reason says why.",
        ),
      roomTypes,
    }),
  ),
});

export const hotelOffersResult = openObject({
  rooms: stayEcho.shape.rooms,
  limitPerHotel: z
    .number()
    .int()
    .nullable()
    .describe(
      `The requested limit per hotel on each date. null for the default of ${LIMITS.offersPerHotelDefault} for one date or ${LIMITS.offersPerDateDefault} for each of several dates, within the call's ${LIMITS.offersPerCallDefault} offers.`,
    ),
  dates: z.array(offersOnDates).describe("The stays in the order asked for, each with the hotels that have offers and those that do not."),
  held: heldField,
});

export type HotelOffersResult = z.infer<typeof hotelOffersResult>;
export type OffersOnDates = HotelOffersResult["dates"][number];
