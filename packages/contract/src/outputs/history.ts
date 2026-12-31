import { z } from "zod";

import { hotelId, orderId, orderReference, placeId } from "../conventions/ids.ts";
import { money } from "../conventions/money.ts";
import { openEnum, openObject } from "../conventions/open.ts";
import { instant, localDate } from "../conventions/time.ts";

export const HISTORY_ACTIONS = ["search_hotels", "get_hotel", "get_hotel_offers", "search_esims", "watch_price", "create_order"] as const;

const assistant = z.string().nullable().describe("The assistant's name, or null when Fortrip can't name it.");

const keptName = z.string().describe("The name as it was kept with the call, whatever the language of this one.");
const places = z.array(openObject({ placeId, name: keptName }));

export const historyCall = openObject({
  at: instant,
  assistant,
  action: openEnum(HISTORY_ACTIONS),
  places,
  text: z.string().nullable().describe("The words searched for, if any."),
  hotels: z.array(openObject({ hotelId, name: keptName })),
  stay: openObject({
    checkIn: localDate,
    checkOut: localDate,
    adults: z.number().int(),
    children: z.number().int(),
  }).nullable(),
  datesCompared: z.number().int().nullable().describe("How many dates the call compared, of which stay is the cheapest by the night. null where it was about one stay or none."),
  from: money.nullable().describe("The lowest total shown at the time, before any coupon and points. null when none was shown."),
  order: openObject({ orderId, reference: orderReference }).nullable().describe("The order made, if any. Read it again for its current status."),
});

export const historyNote = openObject({
  at: instant,
  assistant,
  places,
  text: z.string().describe("What the assistant understood, in its own words."),
});

export const historyField = openObject({
  calls: z.array(historyCall),
  notes: z.array(historyNote),
}).nullable().optional().describe("Recent calls and notes shared across the user's assistants, each oldest first. A search can leave this out if the assistant has seen it recently. Absent for API keys and from older servers. A missing or null history says nothing about earlier calls.");

export type History = NonNullable<z.infer<typeof historyField>>;
