import { z } from "zod";

import { hotelId, roomTypeId, watchId } from "../conventions/ids.ts";
import { money } from "../conventions/money.ts";
import { openEnum, openObject } from "../conventions/open.ts";
import { instant, localDate } from "../conventions/time.ts";

/* A price watch: what `create_price_watch`, `list_price_watches` and
 * `delete_price_watch` answer. */

/** `active`: the stay is priced again about every few hours. `ended`: it is
 *  no longer watched; `endedReason` says why. */
export const PRICE_WATCH_STATES = ["active", "ended"] as const;

export type PriceWatchState = (typeof PRICE_WATCH_STATES)[number];

/** Why a price watch ended. */
export const PRICE_WATCH_END_REASONS = [
  "deleted",
  "unsubscribed",
  "checked_in",
  "alerts_sent",
] as const;

export type PriceWatchEndReason = (typeof PRICE_WATCH_END_REASONS)[number];

export const priceWatch = openObject({
  watchId: watchId.describe("The price watch's id."),
  state: openEnum(PRICE_WATCH_STATES).describe(
    "active: the stay is priced again about every few hours until check-in. ended: no longer watched; endedReason says why.",
  ),
  endedReason: openEnum(PRICE_WATCH_END_REASONS)
    .nullable()
    .describe(
      "When ended: deleted (with delete_price_watch), unsubscribed (from the drop email), checked_in (check-in day began at the hotel), alerts_sent (every drop email it can send was sent). Null while active.",
    ),
  hotel: openObject({
    hotelId: hotelId.describe("The hotel watched."),
    name: z.string().describe("The hotel's name."),
  }),
  stay: openObject({
    checkIn: localDate,
    checkOut: localDate,
    rooms: z.array(openObject({ adults: z.number().int(), childrenAges: z.array(z.number().int()) })),
  }).describe("The stay watched: dates and each room's party."),
  roomTypeIds: z
    .array(roomTypeId)
    .nullable()
    .describe("The room types watched; null for every room type."),
  filters: openObject({
    requireBreakfast: z.boolean(),
    requireFreeCancellation: z.boolean(),
  }).describe("The filters every watched offer must pass."),
  priceToBeat: money.describe(
    "The lowest total when the watch was made, or the total of the last drop email: an email is sent when the lowest total falls below it.",
  ),
  lastTotal: money
    .nullable()
    .describe("The lowest total the last check found; null before the first check or when it found none."),
  lastCheckedAt: instant.nullable().describe("When the stay was last priced; null before the first check."),
  alertsSent: z.number().int().nonnegative().describe("Drop emails sent so far."),
  alertsMax: z.number().int().positive().describe("Drop emails the watch sends at most."),
  notifyEmail: z
    .string()
    .describe("Where the drop emails go: the account's verified email, partly hidden, such as j***@gmail.com."),
  createdAt: instant.describe("When the watch was made."),
});

export type PriceWatch = z.infer<typeof priceWatch>;

export const priceWatchList = openObject({
  data: z.array(priceWatch).describe("The user's price watches, newest first: active ones and those ended recently."),
  nextCursor: z.string().nullable().describe("The cursor of the next page, or null on the last."),
});

export type PriceWatchList = z.infer<typeof priceWatchList>;
