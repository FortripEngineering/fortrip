import { z } from "zod";

import { offerId } from "../conventions/ids.ts";
import { money } from "../conventions/money.ts";
import { openEnum, openObject } from "../conventions/open.ts";
import { instant } from "../conventions/time.ts";
import { heldField } from "./held.ts";
import { offerCouponField } from "./offer.ts";
import { offerEarnsField, offerPointsField } from "./points.ts";

/* eSIMs: an order's eSIM item, and the offers `search_esims` answers. */

/** Where an eSIM stands. `preparing`: its supplier is making it. `ready`:
 *  it can be installed, including one taken off a phone before it was
 *  used. */
export const ESIM_STATES = ["preparing", "ready", "installed", "in_use", "used_up", "expired", "cancelled"] as const;

export type EsimState = (typeof ESIM_STATES)[number];

/** An order item's own eSIM fields. */
export const esimFields = openObject({
  state: openEnum(ESIM_STATES).describe(
    "preparing: being made. ready: can be installed, including one taken off a phone before it was used. installed, in_use, used_up, expired, cancelled.",
  ),
  installUrl: z
    .string()
    .nullable()
    .describe("The page that installs this one eSIM, on fortrip.ai; null until it is ready, and once it is cancelled."),
  installBy: instant
    .nullable()
    .describe("When the time to install it ends, and with it the full refund; null until it is ready."),
  usage: openObject({
    dataLeftGb: z.number(),
    expiresAt: instant.nullable(),
    measuredAt: instant.describe("When the supplier measured it; its figures lag by one to three hours."),
  })
    .nullable()
    .describe("Data left and when it expires; null until it is installed, and in list_orders."),
});

/** When an eSIM's days start counting. */
export const ESIM_DAYS_FROM = ["installation", "first_connection"] as const;

/** The mobile generation a network offers. */
export const NETWORK_GENERATIONS = ["4G", "5G"] as const;

/** An eSIM offer: what `search_esims` answers, and what `create_order` takes
 *  by its offerId. */
export const esimOffer = openObject({
  offerId: offerId.describe("The offer's id, for create_order. Each search gives its offers ids of their own."),
  title: z.string(),
  countries: z.array(openObject({ code: z.string(), name: z.string() })).describe("The countries it covers."),
  dataGb: z.number().describe("Its data, in GB."),
  days: z.number().int().describe("How many days it lasts."),
  daysFrom: openEnum(ESIM_DAYS_FROM).describe("When its days start counting: at installation or at the first connection."),
  networks: z
    .array(openObject({ operator: z.string(), generation: openEnum(NETWORK_GENERATIONS) }))
    .nullable()
    .describe("The networks it uses; null when not stated."),
  price: money.describe("What one costs, before a coupon and points."),
  installWithinDays: z
    .number()
    .int()
    .describe("Days from purchase to install it; until then it can be cancelled for a full refund."),
  coupon: offerCouponField,
  points: offerPointsField,
  earns: offerEarnsField,
});

export type EsimOffer = z.infer<typeof esimOffer>;

/** `POST /v1/esims/search`: one offer per data size, smallest first. */
export const esimSearchResult = openObject({
  offers: z.array(esimOffer),
  held: heldField,
});

export type EsimSearchResult = z.infer<typeof esimSearchResult>;
