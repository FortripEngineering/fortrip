import type { Money } from "../conventions/money.ts";
import { countIsoDateDays } from "../dates.ts";
import { code, joined, type Ours, ours, own, theirs, token } from "./third-party.ts";

/*
 * Small pieces every renderer shares. Values reach these after `parseOpen`,
 * so an open enum can hold any string: callers map the values they know,
 * and show any other value as it came only when it reads as a code. A name
 * is `theirs`, in quotes; an amount, a date or a time zone is a `token`.
 */

type Room = { adults: number; childrenAges: number[] };

const REGIONS = new Intl.DisplayNames(["en"], { type: "region" });

/** "Japan", from "JP": the name is the runtime's, in English. A code that
 *  is no country's is shown as it came. */
export function countryName(countryCode: string): Ours {
  const name = /^[A-Z]{2}$/.test(countryCode) ? REGIONS.of(countryCode) : undefined;
  return name && name !== countryCode ? own(name) : theirs(countryCode);
}

// Making a formatter costs far more than using one, and a text can write
// hundreds of numbers and times.
const NUMBER = new Intl.NumberFormat("en-US");

/** 31205 → "31,205". */
export function num(n: number): Ours {
  return own(NUMBER.format(n));
}

/** Meters as kilometres with one decimal: 9012 → "9.0 km". */
export function km(meters: number): Ours {
  return ours`${own((meters / 1000).toFixed(1))} km`;
}

export function money(m: Money): Ours {
  return ours`${token("currency", m.currency)} ${token("amount", m.amount)}`;
}

/** Amounts of one currency added up exactly, in the most decimals any of
 *  them has; null when there are none, or when they differ in currency. */
export function sum(amounts: Money[]): Money | null {
  const first = amounts[0];
  if (!first || amounts.some((a) => a.currency !== first.currency || !/^\d+(?:\.\d+)?$/.test(a.amount))) return null;
  const places = Math.max(...amounts.map((a) => a.amount.split(".")[1]?.length ?? 0));
  const scaled = amounts.reduce((total, a) => {
    const [whole, fraction = ""] = a.amount.split(".");
    return total + BigInt(`${whole}${fraction.padEnd(places, "0")}`);
  }, 0n);
  const digits = scaled.toString().padStart(places + 1, "0");
  const amount = places ? `${digits.slice(0, -places)}.${digits.slice(-places)}` : digits;
  return { amount, currency: first.currency };
}

/** A count of things Fortrip names: `one` and `many` are words of ours. */
export function plural(n: number, one: string, many = `${one}s`): Ours {
  return ours`${num(n)} ${own(n === 1 ? one : many)}`;
}

/** The name in quotes, plus the local name when it has one:
 *  "Lakeside Garden Resort" ("湖畔花园度假酒店"). */
export function named(name: string, localName: string | null): Ours {
  return localName === null ? theirs(name) : ours`${theirs(name)} (${theirs(localName)})`;
}

/** A known value's wording. A value the package does not know is shown as
 *  it came when it reads as a code, otherwise as `unknown`. */
export function label(
  words: Record<string, string>,
  value: string,
  unknown: Ours = ours`unknown`,
): Ours {
  return Object.hasOwn(words, value) ? own(words[value] as string) : code(value, unknown);
}

export function stayLine(checkIn: string, checkOut: string): Ours {
  const nights = countIsoDateDays(checkIn, checkOut);
  return ours`${token("date", checkIn)} → ${token("date", checkOut)} (${plural(nights, "night")})`;
}

export function partyOf(room: Room): Ours {
  const adults = plural(room.adults, "adult");
  const n = room.childrenAges.length;
  if (n === 0) return adults;
  const ages = joined(room.childrenAges.map((age) => ours`${age}`), ", ");
  return ours`${adults} and ${plural(n, "child", "children")} (${n === 1 ? "age" : "ages"} ${ages})`;
}

/** "1 room: 2 adults", "2 rooms, each 2 adults", or each room in turn. */
export function party(rooms: Room[]): Ours {
  const parties = rooms.map(partyOf);
  if (parties.length === 1) return ours`1 room: ${parties[0]!}`;
  if (parties.every((p) => p === parties[0])) {
    return ours`${parties.length} rooms, each ${parties[0]!}`;
  }
  return ours`${parties.length} rooms: ${joined(parties.map((p, i) => ours`room ${i + 1} ${p}`), "; ")}`;
}

const UTC = "UTC";
/** The time zone of the text being written (`inTimeZone`). */
let zone = UTC;

/** What `render` writes, with its times in `timeZone`; in UTC when it is not
 *  a zone. A renderer is synchronous, so one text's zone is never another's. */
export function inTimeZone<T>(timeZone: string | null | undefined, render: () => T): T {
  const before = zone;
  zone = timeZone && clockOf(timeZone) ? timeZone : UTC;
  try {
    return render();
  } finally {
    zone = before;
  }
}

/** Each zone's formatter, null for a name that is no zone's. A caller can name
 *  a zone in any case, so they are not kept without end. */
const clocks = new Map<string, Intl.DateTimeFormat | null>();

function clockOf(timeZone: string): Intl.DateTimeFormat | null {
  let clock = clocks.get(timeZone);
  if (clock === undefined) {
    if (clocks.size === 50) clocks.clear();
    clock = newClock(timeZone);
    clocks.set(timeZone, clock);
  }
  return clock;
}

function newClock(timeZone: string): Intl.DateTimeFormat | null {
  try {
    // Swedish writes a date and a time as ISO 8601 does.
    return new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeStyle: "short", timeZone });
  } catch {
    return null;
  }
}

/** An instant, with its zone: "2026-11-12 16:00 UTC", "2026-11-13 00:00
 *  Asia/Shanghai". */
export function when(instant: string): Ours {
  const at = local(instant);
  return at === null ? theirs(instant) : ours`${own(at)} ${token("timeZone", zone)}`;
}

/** A hotel's deadline, in its own time too where its clock says another:
 *  "2026-11-13 00:00 Asia/Shanghai (2026-11-12 16:00 hotel time)". The hotel's
 *  line names its zone, once for all its deadlines. */
export function hotelDeadline(instant: string, hotelZone: string | null): Ours {
  const there = hotelZone === null ? null : local(instant, hotelZone);
  return there === null || there === local(instant) ? when(instant) : ours`${when(instant)} (${own(there)} hotel time)`;
}

/** The day of an instant, where only the day is told: "2026-11-12". */
export function day(instant: string): Ours {
  const at = local(instant);
  return at === null ? theirs(instant) : own(at.slice(0, 10));
}

/** "2026-11-12 16:00", in the text's zone unless another is given. Null for
 *  anything but an RFC 3339 instant: it is not one of ours, and is shown whole,
 *  in quotes. */
function local(instant: string, timeZone = zone): string | null {
  const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(instant) ? Date.parse(instant) : Number.NaN;
  return Number.isNaN(at) ? null : (clockOf(timeZone)?.format(at) ?? null);
}

/** The characters `JSON.stringify` leaves as they are that a reader or a
 *  terminal could take as a line break or a control, or that a reader does
 *  not see (the set `oneLine` removes). */
const UNESCAPED = /[\u007f-\u009f\u2028\u2029\p{Default_Ignorable_Code_Point}\ufff9-\ufffb]/gu;

/** A character as JSON escapes it, a surrogate pair for one past U+FFFF. */
function escaped(character: string): string {
  return Array.from({ length: character.length }, (_, i) =>
    `\\u${character.charCodeAt(i).toString(16).padStart(4, "0")}`,
  ).join("");
}

/** JSON text of a value that may not be JSON at all, on one line: its
 *  strings are in JSON's quotes, as `theirs` are. */
export function raw(value: unknown): Ours {
  let text: string | undefined;
  try {
    text = JSON.stringify(value);
  } catch {
    // A value JSON can't write (a cycle, a BigInt): its own words, quoted.
    return theirs(String(value));
  }
  return text === undefined ? ours`no value` : own(text.replace(UNESCAPED, escaped));
}

const WINDOWS: Record<string, string> = {
  yes: "window",
  no: "no window",
  partial: "window in some rooms",
};

type RoomFacts = {
  beds: { text: string } | null;
  areaSqm: { min: number; max: number } | null;
  maxOccupancy: number | null;
  window: string | null;
};

/** A room type's facts, each written out when not listed. */
export function roomFacts(r: RoomFacts): Ours[] {
  const area = r.areaSqm
    ? r.areaSqm.min === r.areaSqm.max
      ? ours`${r.areaSqm.min} m²`
      : ours`${r.areaSqm.min}–${r.areaSqm.max} m²`
    : ours`size not stated`;
  const notListed = ours`window not listed`;
  return [
    r.beds ? ours`beds: ${theirs(r.beds.text)}` : ours`beds not listed`,
    area,
    r.maxOccupancy === null ? ours`max occupancy not listed` : ours`max ${plural(r.maxOccupancy, "guest")}`,
    r.window === null ? notListed : label(WINDOWS, r.window, notListed),
  ];
}
