import { z } from "zod";

import { offerId, priceMatchId } from "../conventions/ids.ts";
import { money } from "../conventions/money.ts";
import { openEnum, openObject } from "../conventions/open.ts";
import { instant } from "../conventions/time.ts";
import { offerCoupon } from "./offer.ts";
import { offerPoints } from "./points.ts";

/* A price match: what `request_price_match` and `get_price_match` answer. */

/** `checking`: the other site is being checked. `matched`: a new offer
 *  whose total, with Fortrip's own fees paid at the hotel, is the other
 *  site's total. `partial`: a new offer below ours that stops short of the
 *  other site's total. `declined`: no new offer, and why. */
export const PRICE_MATCH_STATUSES = ["checking", "matched", "partial", "declined"] as const;

export type PriceMatchStatus = (typeof PRICE_MATCH_STATUSES)[number];

/** Why a price match gave no new offer. */
export const PRICE_MATCH_REASONS = [
  "not_lower",
  "code_lower",
  "not_offered",
  "site_unreadable",
  "site_not_covered",
  "unsupported",
  "daily_limit",
  "monthly_limit",
  "unfinished",
  "unavailable",
] as const;

export type PriceMatchReason = (typeof PRICE_MATCH_REASONS)[number];

/** Where a price seen was read: the site's own page, or price data for
 *  that site when its page could not be read. */
export const PRICE_SOURCES = ["site", "data"] as const;

/** A price the check saw on the other site. */
export const priceSeen = openObject({
  site: z.string().describe("The site the price was seen on."),
  total: money.describe("The total seen there for the stay."),
  via: openEnum(PRICE_SOURCES).describe(
    "site: read from the site's own page. data: from price data for that site, when its page could not be read.",
  ),
  room: z.string().nullable().describe("The room the price was for, as the site named it; null when not on record."),
  terms: z.string().nullable().describe("The terms that price came with, as the site gave them; null when not on record."),
});

/** The new offer a match gives: the original offer at a lower total. */
export const matchedOffer = openObject({
  offerId: offerId.describe("The new offer's offerId, to order as any offer."),
  total: money.describe("The new offer's total, before any discounts."),
  totalValidUntil: instant.describe(
    "Until when the matched total can be ordered. After it the offer is ordered at Fortrip's own price, and `create_order` says so with `offer_changed`.",
  ),
  saved: money.describe("How much less than the original offer's total it is."),
});

export const readablePriceMatch = openObject({
  status: openEnum(PRICE_MATCH_STATUSES).describe(
    "checking: the other site is being checked. matched: a new offer whose total, with ourFeesAtProperty when it is not null, is the other site's total. partial: a new offer below the original, short of the other site's total. declined: no new offer; reason says why.",
  ),
  offerId: offerId.describe("The offer the price match is about."),
  site: z.string().describe("The other site, as the request named it."),
  ourTotal: money.describe("That offer's total, before any discounts."),
  priceMatchId: priceMatchId
    .nullable()
    .describe("The price match's id, to read it again; null only when it was declined before any check started."),
  progressUrl: z.string().nullable().describe("A page the user can follow the check on; set with priceMatchId."),
  checkAgainAfterSeconds: z
    .number()
    .int()
    .nonnegative()
    .nullable()
    .describe("While checking: how many seconds to wait before reading the price match again. Null otherwise."),
  step: z.string().nullable().describe("While checking: the latest step of the check. Null otherwise, or when none is on record."),
  seen: z
    .array(priceSeen)
    .nullable()
    .describe("The prices the check saw on the other site; null when none is on record."),
  matchedOffer: matchedOffer.nullable().describe("When matched or partial: the new offer. Null otherwise."),
  otherTotal: money
    .nullable()
    .describe("When matched or partial: what the other site charges for the stay, with its taxes and fees. Null otherwise."),
  ourFeesAtProperty: money
    .nullable()
    .describe(
      "Fortrip's own fees for this stay paid at the hotel, known and counted in the comparison; null when there are none or they can't all be counted (propertyFeeLeftOut says so on a matched or partial answer).",
    ),
  reason: openEnum(PRICE_MATCH_REASONS)
    .nullable()
    .describe(
      "When declined: not_lower, the site was not lower. code_lower: a coupon in the user's account takes at least as much off as this match could; coupon gives the price with it, or note from a server before 9.0. not_offered: the site does not sell this room for these dates. site_unreadable: this stay's price could not be seen on the site. site_not_covered: not a site price match covers. unsupported: an offer price match does not cover. daily_limit: no more checks for now. monthly_limit: price match is not available for now. unfinished: the check could not finish in time; the same request again starts a new check. unavailable: price match is not available now. Null when not declined.",
    ),
  note: z.string().nullable().describe("One sentence about the check; null when there is none."),
  coupon: offerCoupon
    .nullable()
    .optional()
    .describe(
      "The coupon create_order applies by itself now to an order of matchedOffer, or, without one, of offerId; its total is that offer's less the coupon. null when it applies none: an order at a matched price takes no coupon. Absent while checking, when it couldn't be read this time, for a merchant account and from a server before 9.0.",
    ),
  points: offerPoints
    .nullable()
    .optional()
    .describe("The points create_order uses by itself now on an order of that same offer, after any coupon: what is really charged is points.total. null when it would use none. Absent when coupon is."),
  propertyFeeLeftOut: z
    .boolean()
    .nullable()
    .describe(
      "When matched or partial: true when Fortrip's own fees paid at the hotel for this stay can't all be counted (one is not known, or is not in the offer's currency), so the comparison leaves them out; false when they are counted or there are none. Null otherwise.",
    ),
});

export const priceMatch = readablePriceMatch.refine((result) => !["matched", "partial"].includes(result.status) || result.matchedOffer !== null, {
  path: ["matchedOffer"],
  error: "A successful price match must include the offer that can be booked.",
});

export type PriceMatch = z.infer<typeof priceMatch>;
