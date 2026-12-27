import { z } from "zod";

import { money } from "../conventions/money.ts";
import { openEnum, openObject } from "../conventions/open.ts";
import { localDate } from "../conventions/time.ts";

/*
 * Points of the user's account: what they are worth, take off a price and
 * come to after a booking. Their amounts are in the currency of the search,
 * offer or order they stand in, as the prices beside them.
 */

/** A number of points. */
export const pointCount = z.number().int().min(0);

/** The points in the user's account, as a search says them. */
export const pointsBalance = openObject({
  balance: pointCount.describe("The points the user can use now: none that an unpaid order holds."),
  worth: money.describe("What they take off a price today, in the search's currency."),
  lastDay: localDate
    .nullable()
    .describe("The last day all of them can be used (YYYY-MM-DD), good until that day is over everywhere on Earth: say this date as it is. Earning or using points before then moves it on. null when they don't expire."),
});

export type PointsBalance = z.infer<typeof pointsBalance>;

/** The same after a list of the user's orders, with what those still bring. */
export const pointsAndComing = pointsBalance.extend({
  worth: money.describe("What they take off a price today, in the currency of a search that names none."),
  coming: pointCount.describe("How many the user's bookings are still to bring. They are not the user's yet."),
});

export type PointsAndComing = z.infer<typeof pointsAndComing>;

/** The points an order of one offer alone would use, and what is then paid. */
export const offerPoints = openObject({
  used: pointCount.describe("How many points the order uses."),
  off: money.describe("What they take off, after any coupon."),
  total: money.describe("What an order of one of this offer alone is charged: its price less the coupon and the points."),
});

export type OfferPoints = z.infer<typeof offerPoints>;

/** An offer's own `points`, a hotel's or an eSIM's. */
export const offerPointsField = offerPoints
  .nullable()
  .optional()
  .describe(
    "The points in the user's account that create_order uses by itself on an order of this offer alone, after any coupon. With them, what is really charged is points.total. Their amounts are in the currency of the price beside them. The user can turn them off on the payment page. Points are used once: what one order uses, no other can. null when it would use none. Absent when they couldn't be read this time, for a merchant account, from a server before 9.0, and where an offer is given outside a search for offers and offer_changed: that doesn't say there are none.",
  );

/** The points a booking earns. They are not the user's yet. */
export const pointsEarned = openObject({
  points: pointCount.describe("How many points: a part of what is really paid, after the coupon and the points used."),
  worth: money.describe("What they take off the user's next booking, in the currency of the price beside them."),
  on: localDate
    .nullable()
    .describe("The day they reach the user's account, for a hotel the day after check-out; null for an eSIM, whose points come within a day of installing it, or of the end of its time to install; a top-up's come within a day."),
});

export type PointsEarned = z.infer<typeof pointsEarned>;

/** An offer's own `earns`, a hotel's or an eSIM's. */
export const offerEarnsField = pointsEarned
  .nullable()
  .optional()
  .describe(
    "The points this booking would earn. They are not the user's yet, and come off no price here; a booking cancelled before they arrive earns none. null when it earns none; absent as points is.",
  );

/** Where the points an item earns are. */
export const EARNS_STATES = ["ahead", "due", "given"] as const;

export type EarnsState = (typeof EARNS_STATES)[number];

/** The points an order's item earns, and whether the user has them. */
export const itemEarns = pointsEarned.extend({
  worth: money.describe(
    "Until state is given, what they take off the user's next booking, in the currency of the price beside them. Once it is, don't show it: the user may have used them since, and what they have is worth what a search says.",
  ),
  state: openEnum(EARNS_STATES).describe(
    "ahead: still to come, when on says. due: their time has come (for a hotel the day in on, for an eSIM once it is installed or its installBy has passed, for data added to an eSIM once that item is confirmed), and they are on their way: not in the user's account yet. given: they were added to the user's account.",
  ),
});

/** The points an order, or one item of it, is priced with. */
export const orderPoints = openObject({
  used: pointCount.describe("How many points it uses."),
  off: money.describe("What they take off, after any coupon."),
});

export type OrderPoints = z.infer<typeof orderPoints>;
