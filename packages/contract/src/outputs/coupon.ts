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
      "The types of item it covers, as an item's type. Only an order's items of these types count toward minSpend and take its discount; an order with none of them can't take it.",
    ),
  off: openUnion("kind", [
    openObject({
      kind: z.literal("amount"),
      amount: money.describe("What it takes off the items it covers, converted when the order is in another currency."),
    }),
    openObject({
      kind: z.literal("percent"),
      percent: z.number().describe("The part of the covered items' total it takes off, in percent."),
      max: money.nullable().describe("The most it takes off, converted when the order is in another currency; null when it has no ceiling."),
    }),
  ]).describe("What the coupon takes off the items it covers: a fixed amount, or a percentage of their total."),
  minSpend: money
    .nullable()
    .describe(
      "The least the items it covers must come to in an order, before the coupon, for the order to take it, converted when the order is in another currency; null when it states none. An order must also leave something to pay after the coupon.",
    ),
  expiresAt: instant.nullable().describe("Until when it can be used; null when it doesn't expire."),
});

export type AccountCoupon = z.infer<typeof accountCoupon>;
