import { z } from "zod";

import { money } from "../conventions/money.ts";
import { openEnum, openObject, openUnion } from "../conventions/open.ts";
import { instant } from "../conventions/time.ts";
import { ITEM_TYPES } from "../vocabulary.ts";

/* A coupon of the user's account, before any order takes it. */

/** A coupon in the user's account, with its own terms. */
export const accountCoupon = openObject({
  name: z.string().describe("What the coupon is called, in the language asked for."),
  categories: z
    .array(openEnum(ITEM_TYPES))
    .min(1)
    .describe(
      "The types of item it covers, as an item's type. Only an order's items of these types can reach minSpend and take its discount; an order with none of them can't take it.",
    ),
  off: openUnion("kind", [
    openObject({
      kind: z.literal("amount"),
      amount: money.describe("What it takes off the item it is for, or else the dearest it covers, converted when the order is in another currency."),
    }),
    openObject({
      kind: z.literal("percent"),
      percent: z.number().describe("The part of each covered item's total it takes off, in percent."),
      max: money.nullable().describe("The most it takes off in all, converted when the order is in another currency; null when it has no ceiling."),
    }),
  ]).describe("What the coupon takes off: a fixed amount off one item it covers, or a percentage off each."),
  minSpend: money
    .nullable()
    .describe(
      "The least an item it covers must come to by itself, before the coupon, to take its discount, converted when the order is in another currency; null when it states none. The item must also leave something to pay after the coupon.",
    ),
  expiresAt: instant.nullable().describe("Until when it can be used; null when it doesn't expire."),
  onlyFor: z
    .string()
    .nullable()
    .optional()
    .describe("The one booking it can be used on, in words, for a coupon that is only for that; null for any other. Absent from a server before 9.0."),
  firstOrderOnly: z
    .boolean()
    .optional()
    .describe("Whether only the user's first order can take it: once they have paid for one, it can't be used. Absent from a server before 9.0."),
});

export type AccountCoupon = z.infer<typeof accountCoupon>;
