import { z } from "zod";

import { hotelId, orderId, orderReference } from "../conventions/ids.ts";
import { money } from "../conventions/money.ts";
import { openEnum, openObject } from "../conventions/open.ts";
import { instant, localDate } from "../conventions/time.ts";
import { displayName } from "./common.ts";
import { placeRef } from "./place.ts";

export const HISTORY_ACTIONS = ["search_hotels", "get_hotel", "get_hotel_offers", "search_esims", "watch_price", "create_order"] as const;

const assistant = z.string().nullable().describe("The assistant's name, or null when Fortrip can't name it.");

export const historyCall = openObject({
  at: instant,
  assistant,
  action: openEnum(HISTORY_ACTIONS),
  places: z.array(placeRef),
  text: z.string().nullable().describe("The words searched for, if any."),
  hotels: z.array(openObject({ hotelId, name: displayName })),
  stay: openObject({
    checkIn: localDate,
    checkOut: localDate,
    adults: z.number().int(),
    children: z.number().int(),
  }).nullable(),
  from: money.nullable().describe("The lowest total shown at the time, if any."),
  order: openObject({ orderId, reference: orderReference }).nullable().describe("The order made, if any. Read it again for its current status."),
});

export const historyNote = openObject({
  at: instant,
  assistant,
  places: z.array(placeRef),
  text: z.string().describe("What the assistant understood, in its own words."),
});

export const historyField = openObject({
  calls: z.array(historyCall),
  notes: z.array(historyNote),
}).nullable().optional().describe("Recent calls and notes shared across the user's assistants. A search can leave this out if the assistant has seen it recently. Absent for API keys and from older servers. A missing or null history says nothing about earlier calls.");

export type History = NonNullable<z.infer<typeof historyField>>;
