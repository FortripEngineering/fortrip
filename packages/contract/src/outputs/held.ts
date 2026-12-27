import { z } from "zod";

import { orderId, orderReference } from "../conventions/ids.ts";
import { openObject } from "../conventions/open.ts";
import { instant } from "../conventions/time.ts";
import { pointCount } from "./points.ts";

/* A coupon and points in no search, offer or balance, since an unpaid order
 * of the user's holds them: which one, what and until when. */

export const heldByOrder = openObject({
  orderId,
  reference: orderReference,
  until: instant
    .nullable()
    .describe(
      "When that order's time to pay ends. Unless it is paid by then, the user can use them again; cancelling it frees them at once. null while a payment of it is on its way: only if that fails can the user use them again, and the order can't be cancelled meanwhile.",
    ),
  coupon: z.string().nullable().describe("The name of the coupon it holds; null for none."),
  onlyFor: z
    .string()
    .nullable()
    .optional()
    .describe("The one booking that coupon is for, in words, as a price match's is; null when it isn't for one booking alone, or it holds none. Absent from a server before 9.0."),
  points: pointCount.describe("How many points it holds; 0 for none."),
}).refine((h) => h.coupon !== null || h.points !== 0, { error: "an order that holds neither a coupon nor points is not listed" });

export type HeldByOrder = z.infer<typeof heldByOrder>;

/** The `held` of an answer that shows what the user has to take off a price. */
export const heldField = z
  .array(heldByOrder)
  .nullable()
  .optional()
  .describe(
    "The user's unpaid orders that hold a coupon or points, which no other order can use meanwhile: an offer, or what the account has, is given here without them. A search in pages has it on the first only. Empty when none does. null when the user's coupons, their points or what is held couldn't be read this time, which doesn't say there are none. Absent for a merchant account and from a server before 9.0.",
  );
