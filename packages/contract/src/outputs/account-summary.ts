import { z } from "zod";

import { money } from "../conventions/money.ts";
import { openEnum, openObject } from "../conventions/open.ts";
import { accountCoupon } from "./coupon.ts";
import { heldField } from "./held.ts";
import { historyField } from "./history.ts";
import { pointCount, pointsAndComing } from "./points.ts";

/* What the user has to take off a price, what brings more, and what their
 * assistants did and noted (`manage_account`). */

export const REDEEM_OUTCOMES = ["redeemed", "already_redeemed", "refused"] as const;

export type RedeemOutcome = (typeof REDEEM_OUTCOMES)[number];

/** Why a code gave the user nothing. */
export const REDEEM_REFUSALS = [
  "not_found",
  "inactive",
  "expired",
  "used_up",
  "already_used",
  "not_first_order",
  "own_code",
  "not_new_account",
  "newcomer_taken",
  "merchant_account",
  "unavailable",
] as const;

export type RedeemRefusal = (typeof REDEEM_REFUSALS)[number];

/** The code a call was sent, and what came of it. */
const redeemed = openObject({
  code: z.string().describe("The code as sent."),
  outcome: openEnum(REDEEM_OUTCOMES).describe(
    "redeemed: what the code gives is in the user's account now. already_redeemed: the user redeemed it before and still has what it gave; nothing changed. refused: it gave nothing; reason says why.",
  ),
  reason: openEnum(REDEEM_REFUSALS)
    .nullable()
    .describe(
      "When refused: not_found, no code like this exists. inactive: the code is no longer offered. expired: the code's last day to redeem has passed, or the coupon it gave the user has expired. used_up: the code has been redeemed as many times as it can be. already_used: the user redeemed this code before, and has used its coupon. not_first_order: its coupon is for a first order, and the user has paid for one. own_code: it is the user's own invite code. not_new_account: the code is for new accounts, and the user's isn't one any more. newcomer_taken: the user has redeemed another code for new accounts, and an account can redeem one. merchant_account: a merchant account takes no coupons. unavailable: the code couldn't be tried just now, as after several codes in a short time; it may work 10 minutes later. null otherwise.",
    ),
  coupons: z
    .array(accountCoupon)
    .nullable()
    .describe("The coupons the code gave the user. Empty when refused; null when they couldn't be read this time."),
});

/** The user's own link, and what it brings a friend and the user. */
export const invite = openObject({
  link: z.string().describe("The user's own link, for them to send to friends."),
  friendGets: accountCoupon
    .omit({ expiresAt: true })
    .nullable()
    .describe("The coupon a friend new to Fortrip gets by signing up with the link; null when there is none now."),
  userGets: openObject({
    points: pointCount.describe("How many points."),
    worth: money.describe("What they take off a price today, in the currency of a search that names none."),
  })
    .nullable()
    .describe(
      "The points the user gets for each such friend, once the first hotel stay that friend booked with Fortrip is over. They are not the user's yet. null when there are none to get now.",
    ),
});

export type Invite = z.infer<typeof invite>;

/** `POST /v1/account`. */
export const accountSummary = openObject({
  redeemed: redeemed.nullable().describe("What came of the code sent in redeem; null when none was sent."),
  coupons: z
    .array(accountCoupon)
    .nullable()
    .describe(
      "The coupons the user can use now, the newest first: none that is used, expired or paused, and none that an unpaid order holds, which is in held. Their amounts are in the currency of a search that names none. Empty when there are none, and for a merchant account; null when they couldn't be read this time, which doesn't say there are none.",
    ),
  points: pointsAndComing
    .nullable()
    .optional()
    .describe(
      "The points in the user's account and those to come. null when there are neither. Absent when they couldn't be read this time, which doesn't say there are none, and for a merchant account.",
    ),
  held: heldField,
  invite: invite.nullable().describe("The user's invite link and what it brings; null when it couldn't be read this time, and for a merchant account."),
  history: historyField,
});

export type AccountSummary = z.infer<typeof accountSummary>;
