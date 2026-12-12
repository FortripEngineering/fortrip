import { z } from "zod";

import { money } from "../conventions/money.ts";
import { openObject, openUnion } from "../conventions/open.ts";
import { instant } from "../conventions/time.ts";

/* A coupon of the user's account, before any order takes it. */

/** A coupon in the user's account, with its own terms. */
export const accountCoupon = openObject({
  code: z.string().describe("The coupon's code."),
  name: z
    .string()
    .nullable()
    .describe("What the coupon is called, in the language asked for; null when it has no name."),
  off: openUnion("kind", [
    openObject({
      kind: z.literal("amount"),
      amount: money.describe("What it takes off an order's total, converted when the order is in another currency."),
    }),
    openObject({
      kind: z.literal("percent"),
      percent: z.number().describe("The part of an order's total it takes off, in percent."),
      max: money.nullable().describe("The most it takes off, converted when the order is in another currency; null when it has no ceiling."),
    }),
  ]).describe("What the coupon takes off: a fixed amount, or a percentage of the order's total."),
  minSpend: money
    .nullable()
    .describe(
      "The least an order must come to, before the coupon, to take it, converted when the order is in another currency; null when it states none. An order must also leave something to pay after the coupon.",
    ),
  expiresAt: instant.nullable().describe("Until when it can be used; null when it doesn't expire."),
});

export type AccountCoupon = z.infer<typeof accountCoupon>;
