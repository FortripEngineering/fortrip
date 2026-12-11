import { z } from "zod";

import { openEnum, openObject } from "../conventions/open.ts";
import { instant, localDate } from "../conventions/time.ts";

/* eSIMs: an order's eSIM item. */

/** Where an eSIM stands. `preparing`: its supplier is making it. `ready`:
 *  it can be installed. */
export const ESIM_STATES = ["preparing", "ready", "installed", "in_use", "used_up", "expired", "cancelled"] as const;

export type EsimState = (typeof ESIM_STATES)[number];

/** An order item's own eSIM fields. */
export const esimFields = openObject({
  state: openEnum(ESIM_STATES).describe(
    "preparing: being made. ready: can be installed. installed, in_use, used_up, expired, cancelled.",
  ),
  installUrl: z
    .string()
    .nullable()
    .describe("The page that installs this one eSIM, on fortrip.ai; null until it is ready, and once it is cancelled."),
  installBy: localDate
    .nullable()
    .describe("The last day it can be installed, and the last day of its full refund; null until it is ready."),
  usage: openObject({
    dataLeftGb: z.number(),
    expiresAt: instant.nullable(),
    measuredAt: instant.describe("When the supplier measured it; its figures lag by one to three hours."),
  })
    .nullable()
    .describe("Data left and when it expires; null until it is installed, and in list_orders."),
});
