import { z } from "zod";

import { offerId, orderId, orderReference, priceMatchId } from "../conventions/ids.ts";
import { money } from "../conventions/money.ts";
import { openEnum, openObject } from "../conventions/open.ts";
import { instant } from "../conventions/time.ts";
import { offerCoupon } from "./offer.ts";
import { offerPoints } from "./points.ts";

/* A price match: what `request_price_match` and `get_price_match` answer. */

/** A match gives a coupon for the difference, up to Fortrip's limit. */
export const PRICE_MATCH_STATUSES = ["checking", "matched", "partial", "declined"] as const;

export type PriceMatchStatus = (typeof PRICE_MATCH_STATUSES)[number];

/** Why a price match gave no coupon. */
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
 *  that site. */
export const PRICE_SOURCES = ["site", "data"] as const;

/** A price the check saw on the other site. */
export const priceSeen = openObject({
  site: z.string().describe("The site the price was seen on."),
  name: z.string().nullable().describe("What the site calls it, or null when not shown."),
  terms: z.string().nullable().describe("The terms that price came with, as the site gave them; null when not on record."),
  via: openEnum(PRICE_SOURCES).describe(
    "site: read from the site's own page. data: from price data for that site, not its own page.",
  ),
  price: money.describe("The price as shown, in the site's currency."),
  taxes: openEnum(["included", "added", "not_stated"]).describe(
    "included: the price includes taxes. added: taxes and fees come on top. not_stated: the site does not say.",
  ),
  addedTaxes: money.nullable().describe("Taxes and fees added to the price in the site's currency, or null when none are shown separately."),
  paidInPerson: money.nullable().describe("What is paid in person in addition, such as at the hotel, in the site's currency; 0 when it is known that nothing is, null when unknown."),
  total: money.nullable().describe("The total with taxes in the offer's currency, or null when the site doesn't say whether they are in the price or how much they are, or when it couldn't be converted."),
  same: openEnum(["same", "other", "worse_terms", "not_open_to_all"]).describe(
    "Whether this is the same as the offer, something else, on worse terms or not open to everyone.",
  ),
  why: z.string().nullable().describe("Why the price counts or does not count for this offer, or null when no reason is given."),
});

export const readablePriceMatch = openObject({
  status: openEnum(PRICE_MATCH_STATUSES).describe(
    "checking: Fortrip is checking the site. matched: Fortrip takes off the whole difference. partial: it takes off part of it. declined: nothing comes off from this check. See reason.",
  ),
  offerId: offerId.describe("The offer checked. After a match, order this same offerId, unless given.onOrder names an order."),
  site: z.string().describe("While checking, the site the user named. Afterwards, the site that decided the result."),
  priceMatchId: priceMatchId
    .nullable()
    .describe("The price match's id, to read it again; null only when it was declined before any check started."),
  progressUrl: z.string().nullable().describe("A page the user can follow the check on; set with priceMatchId."),
  checkAgainAfterSeconds: z
    .number()
    .int()
    .nonnegative()
    .nullable()
    .describe("While checking: in how many seconds the next look is worth making. Null otherwise."),
  emailTo: z
    .string()
    .nullable()
    .describe("While checking: the address the result goes to if Fortrip lowers its price. Null otherwise, when the account has no verified address, and when this sign-in may not read it."),
  step: z.string().nullable().describe("While checking: the latest step of the check. Null otherwise, or when none is on record."),
  listed: openObject({
    site: z.string().describe("The site named in the price data."),
    total: money.describe("The total in the price data, in the offer's currency, still to be confirmed on the site."),
  }).nullable().describe("While checking, the price listed for the site if available. Null otherwise."),
  compared: openObject({
    ours: money.describe("Fortrip's price before any coupon or points, with what is paid in person when inPersonFeesCounted is true."),
    theirs: money.describe("The other site's price on the same basis."),
    difference: money.describe("How much the higher price exceeds the lower one."),
    cheaper: openEnum(["fortrip", "site", "same"]).describe("Which price is lower, or same if they are equal."),
    inPersonFeesCounted: z.boolean().describe("Whether both prices count what is paid in person, such as at the hotel. An order's total never does. If it is unknown for either, neither counts it."),
    ourInPersonFees: money.nullable().describe("What is paid in person for Fortrip's offer; 0 when it is known that nothing is, null when unknown."),
  }).nullable().describe("The two prices compared in the offer's currency, or null when there was no comparison, as when the site doesn't say whether taxes are in its price."),
  given: openObject({
    off: money.describe("What the match takes off."),
    couponUntil: instant.describe("Until when the coupon can be used."),
    priceLockedUntil: instant.nullable().describe("Until when Fortrip holds this offer's price, or null if it is not held. After that the price is checked again when ordered. The coupon still works until couponUntil."),
    onOrder: openObject({ orderId, reference: orderReference })
      .nullable()
      .describe("The user's unpaid order that already has the coupon: give the user its payment link instead of ordering again. Null when none has it."),
  }).nullable().describe("When matched or partial, what the match takes off, as a coupon in the user's account, only for the same booking as this offer: for a hotel, the same room type, dates and guests. A newer offer of that booking takes it too. Null otherwise."),
  seen: z
    .array(priceSeen)
    .nullable()
    .describe("The prices the check saw on the other site, at most five; null when none is on record."),
  reason: openEnum(PRICE_MATCH_REASONS)
    .nullable()
    .describe(
      "When declined: not_lower, the site was not lower. code_lower: a discount the user already has took at least as much off as this match could; coupon gives the price with it. not_offered: the site has no price to match, none for the same thing on terms as good and open to everyone. site_unreadable: no full price with taxes could be seen on the site. site_not_covered: not a site price match covers. unsupported: price match does not cover this kind of product, or a merchant account's orders. daily_limit: no more checks for now. monthly_limit: price match is not available for now. unfinished: the check could not finish in time; the same request again starts a new check. unavailable: price match is not available now. Null when not declined.",
    ),
  note: z.string().nullable().describe("One sentence about the check; null when there is none."),
  coupon: offerCoupon
    .nullable()
    .optional()
    .describe(
      "The coupon create_order applies by itself now to an order of offerId, or the one given.onOrder has, and the total with it. Null when it applies none. After a match, a coupon other than the one given (onlyFor null), or null, says that the one given isn't applied: it was used, has ended or is on another order, or another takes more off. Absent while checking, when it couldn't be read this time, for a merchant account and from a server before 9.0.",
    ),
  points: offerPoints
    .nullable()
    .optional()
    .describe("The points create_order uses by itself now on an order of that same offer, or the ones given.onOrder has, after any coupon: what is really charged is points.total. null when it would use none. Absent when coupon is."),
});

/** A status added later says for itself whether it gives one. */
const GIVES: Record<string, boolean> = { checking: false, matched: true, partial: true, declined: false } satisfies Record<PriceMatchStatus, boolean>;

export const priceMatch = readablePriceMatch.refine(({ status, given }) => (GIVES[status] ?? given !== null) === (given !== null), {
  path: ["given"],
  error: "Only a matched or partial price match gives a coupon, and both must include it.",
});

export type PriceMatch = z.infer<typeof priceMatch>;
