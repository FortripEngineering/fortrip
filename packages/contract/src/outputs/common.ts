import { z } from "zod";

import { localDate } from "../conventions/time.ts";
import { openEnum, openObject } from "../conventions/open.ts";

/*
 * Pieces every v1 response shares (spec §6): a hotel's or a place's two
 * names, free text with its locale, WGS84 points and the echoed stay. All
 * open: objects keep unknown fields, enums take any string.
 */

/** A hotel's or a place's `name`: the one to show the user. */
export const displayName = z
  .string()
  .describe("The name in the language asked for (locale), or in another language when Fortrip has none in it.");

/** A hotel's or a place's `localName`, beside its `name`: the one a taxi
 *  driver or a sign has. */
export const localName = z
  .string()
  .nullable()
  .describe(
    "The name to recognise it by where it is: in the local language when Fortrip has it, otherwise in English. null when it is the same as name, or not known.",
  );

/** A WGS84 point. */
export const latLng = openObject({ lat: z.number(), lng: z.number() });

const LOCALES = ["en", "zh"] as const;

/** Free text whose language is known. */
export const knownLocaleText = openObject({
  text: z.string(),
  locale: openEnum(LOCALES),
});

/**
 * A hotel photo on a first-party URL. `caption` is the catalogue's,
 * with its locale; `null` without one.
 */
export const photo = openObject({
  url: z.string(),
  caption: knownLocaleText.nullable(),
});

/** Free text whose language may be unknown (`locale: null`). */
export const localizedText = openObject({
  text: z.string(),
  locale: openEnum(LOCALES).nullable(),
});

/** The stay as the request gave it. */
export const stayEcho = openObject({
  checkIn: localDate,
  checkOut: localDate,
  rooms: z
    .array(
      openObject({
        adults: z.number().int(),
        childrenAges: z.array(z.number().int()),
      }),
    )
    .min(1),
});
