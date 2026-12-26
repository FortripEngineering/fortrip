import { z } from "zod";

import { hotelId, priceWatchId, roomTypeId } from "../conventions/ids.ts";
import { money } from "../conventions/money.ts";
import { openEnum, openObject, openUnion } from "../conventions/open.ts";
import { instant } from "../conventions/time.ts";
import { displayName, localName, stayEcho } from "./common.ts";
import { roomType } from "./hotel.ts";
import { cancellation, confirmation, meals, payAtProperty } from "./offer.ts";

/*
 * Price watches: what `watch_price` answers. Fortrip looks at the price of
 * an offer the user has seen, once a day, and emails the user when it drops.
 * A watch is of one type, like an order's item: what every type has is on
 * the watch, and what only its type has is under the type's name.
 */

export const PRICE_WATCH_STATUSES = ["watching", "dropped", "ended"] as const;

export type PriceWatchStatus = (typeof PRICE_WATCH_STATUSES)[number];

/** What a call did. */
export const PRICE_WATCH_OUTCOMES = ["listed", "started", "updated", "stopped", "refused"] as const;

export type PriceWatchOutcome = (typeof PRICE_WATCH_OUTCOMES)[number];

/** Why a watch was not started. */
export const PRICE_WATCH_REFUSALS = ["limit", "too_late", "already_booked", "no_email", "unsupported"] as const;

export type PriceWatchRefusal = (typeof PRICE_WATCH_REFUSALS)[number];

/** The fields every watch has, whatever its type: enough to show one of a type
 *  a client does not know. */
export const sharedPriceWatch = openObject({
  watchId: priceWatchId.describe("This watch's id, to stop it by."),
  title: z.string().min(1).describe("What is watched, for any type: a hotel's name, say."),
  status: openEnum(PRICE_WATCH_STATUSES).describe(
    "watching: Fortrip looks at the price once a day. dropped: the price dropped and the watch ended; Fortrip emails the user about it. ended: it ended without a drop (the user stopped it or booked, or the time to book has passed).",
  ),
  seenTotal: money.describe(
    "The total of the offer it watches, before a coupon and points: what a lower price is compared with. Fees paid at a hotel are not in it.",
  ),
  dropPercent: z
    .number()
    .describe(
      "How many percent lower the total must be for the user to be emailed. Where fees are paid at a hotel, the total with them must be this much lower too.",
    ),
  seenAt: instant.describe("When that offer was made. Its price can have changed since."),
  checkedAt: instant.nullable().describe("When Fortrip last looked at the price; null before its first look."),
  droppedTotal: money
    .nullable()
    .describe(
      "When dropped: the lower total, before a coupon and points and without fees paid at a hotel, as it was at checkedAt. Not an offer: get live offers to book. null otherwise.",
    ),
  afterDiscounts: money
    .nullable()
    .optional()
    .describe(
      "What an order at droppedTotal, or without one at seenTotal, would be charged with the coupon and points the user can use now. null when nothing would come off. Absent when they couldn't be read this time and from a server before 9.0.",
    ),
});

export type SharedPriceWatch = z.infer<typeof sharedPriceWatch>;

/** A watch on a hotel room for a stay. Its `hotel` holds what a new call for
 *  the same room takes (the hotel, the stay, the room type), and the terms
 *  of the offer it watches. */
const hotelPriceWatch = openObject({
  type: z.literal("hotel"),
  ...sharedPriceWatch.shape,
  hotel: openObject({
    hotelId,
    name: displayName,
    localName,
    stay: stayEcho,
    roomTypeId,
    roomType,
    meals: meals.describe("What the offer it watches includes to eat. A lower price counts only with meals no worse."),
    cancellation: cancellation.describe(
      "The cancellation terms of the offer it watches, read when that offer was made. The penalties are of seenTotal, so before a coupon and points. A lower price counts only on terms no worse.",
    ),
    confirmation: confirmation.describe(
      "How the hotel confirms a booking of the offer it watches. A lower price counts only when it is confirmed as fast or faster.",
    ),
    payAtProperty,
  }),
});

export type HotelPriceWatch = z.infer<typeof hotelPriceWatch>;

export const priceWatch = openUnion("type", [hotelPriceWatch]);

export type PriceWatch = z.infer<typeof priceWatch>;

export const priceWatches = openObject({
  outcome: openEnum(PRICE_WATCH_OUTCOMES).describe(
    "What the call did. listed: nothing changed. started: watch is watched now. updated: the same thing was watched already by another offer, and is now watched at this offer's price and terms. stopped: watch is no longer watched. refused: no watch was started; reason says why.",
  ),
  reason: openEnum(PRICE_WATCH_REFUSALS)
    .nullable()
    .describe(
      "When refused: limit, the user already has as many watches as there can be at a time. too_late: it starts today, or too soon for a look at the price before then, or has started. already_booked: the user already has a booking that covers it: the same hotel, say, for all or some of the same dates. no_email: the user's Fortrip account has no verified email address to write to. unsupported: this offer's price can't be watched. null otherwise.",
    ),
  watch: priceWatch.nullable().describe("The watch started, updated or stopped; null when listed or refused."),
  watches: z
    .array(priceWatch)
    .describe("The user's watches: those watched now, and those whose price dropped lately and that can still be booked."),
  limit: z.number().int().describe("How many prices a user can have watched at a time; only those watched now count."),
  emailTo: z
    .string()
    .nullable()
    .describe("The address the email goes to; null when this sign-in may not read the user's email address."),
});

export type PriceWatches = z.infer<typeof priceWatches>;
