import { z } from "zod";

import { itemId, offerId } from "../conventions/ids.ts";
import { money } from "../conventions/money.ts";
import { openEnum, openObject } from "../conventions/open.ts";
import { instant } from "../conventions/time.ts";
import { heldField } from "./held.ts";
import { historyField } from "./history.ts";
import { offerCouponField } from "./offer.ts";
import { offerEarnsField, offerPointsField } from "./points.ts";

/* eSIMs: an order's eSIM item, and the offers `search_esims` answers. */

/** Where an eSIM stands. `preparing`: its supplier is making it. `ready`:
 *  it can be installed, including one taken off a phone before it was
 *  used. `paused`: its user stopped its data (`manage_esim`). `added`: a
 *  top-up that is on the eSIM it was bought for. */
export const ESIM_STATES = [
  "preparing",
  "ready",
  "installed",
  "in_use",
  "paused",
  "used_up",
  "expired",
  "cancelled",
  "added",
] as const;

export type EsimState = (typeof ESIM_STATES)[number];

/** An order item's own eSIM fields. */
export const esimFields = openObject({
  state: openEnum(ESIM_STATES).describe(
    "preparing: being made. ready: can be installed, including one taken off a phone before it was used. installed, in_use, used_up, expired, cancelled. paused: the user stopped its data with manage_esim; its days keep running. added: a top-up, on the eSIM addsTo names, whose own item says where that one stands.",
  ),
  addsTo: itemId
    .nullable()
    .describe("For a top-up, the itemId of the eSIM its data and days were bought for; null for an eSIM of its own."),
  installUrl: z
    .string()
    .nullable()
    .describe("The page that installs this one eSIM, on fortrip.ai; null until it is ready, once it is cancelled, and for a top-up."),
  installBy: instant
    .nullable()
    .describe("When the time to install it ends, and with it the full refund of one that can be cancelled; null until it is ready, and for a top-up."),
  usage: openObject({
    dataLeftGb: z.number().nullable().describe("null for a day pass, whose data starts again each day, and for one whose offer had tracksUsage false."),
    expiresAt: instant.nullable(),
    measuredAt: instant.describe("When the supplier measured it; its figures lag by one to three hours."),
  })
    .nullable()
    .describe("Data left and when it expires; null until it is installed, and in list_orders."),
});

/** What an offer's `dataGb` is given for: the whole plan, or each day of a
 *  day pass. */
export const ESIM_DATA_PER = ["plan", "day"] as const;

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
  dataGb: z.number().describe("Its data, in GB: for all its days, or for each day when dataPer is day."),
  dataPer: openEnum(ESIM_DATA_PER).describe("plan: dataGb is for all its days. day: a day pass, with dataGb at full speed each day."),
  slowsToKbps: z
    .number()
    .int()
    .nullable()
    .describe("The speed, in kbps, once a day pass's data for the day is used, until the next day; null when data stops instead, as a plan's does."),
  days: z.number().int().describe("How many days it lasts; for a top-up, how many it adds."),
  daysFrom: openEnum(ESIM_DAYS_FROM).describe("When its days start counting: at installation or at the first connection."),
  networks: z
    .array(openObject({ operator: z.string(), generation: openEnum(NETWORK_GENERATIONS) }))
    .nullable()
    .describe("The networks it uses; null when not stated."),
  price: money.describe("What one costs, before a coupon and points."),
  installWithinDays: z
    .number()
    .int()
    .nullable()
    .describe("Days from purchase to install it; null for a top-up, which is on the eSIM once paid."),
  refundable: z
    .boolean()
    .describe("Whether it can be cancelled for a full refund until it is installed or its installBy has passed. false: nothing of its price comes back once it is paid, as of a top-up's."),
  tracksUsage: z.boolean().describe("Whether its order says how much data is left; false for the few whose supplier can't."),
  coupon: offerCouponField,
  points: offerPointsField,
  earns: offerEarnsField,
});

export type EsimOffer = z.infer<typeof esimOffer>;

/** `POST /v1/esims/search`: the cheapest offer of each data size, smallest
 *  first, the day passes after the plans. One that is not refundable has the
 *  cheapest refundable one of its size beside it. */
export const esimSearchResult = openObject({
  addsTo: openObject({ itemId, title: z.string() })
    .nullable()
    .describe("The eSIM these offers add data and days to, as addTo asked; null for offers of new eSIMs."),
  offers: z.array(esimOffer),
  held: heldField,
  history: historyField,
});

export type EsimSearchResult = z.infer<typeof esimSearchResult>;
