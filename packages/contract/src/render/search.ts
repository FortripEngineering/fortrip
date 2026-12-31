import { LIMITS } from "../limits.ts";
import { heldField } from "../outputs/held.ts";
import { type PointsBalance, pointsBalance } from "../outputs/points.ts";
import { type HotelSummary, type SearchNote, type SearchNoteCode, searchNote, type SearchResult, searchResult } from "../outputs/search.ts";
import type { RenderSurface } from "../tools.ts";
import { couponWords } from "./coupon.ts";
import { km, label, money, named, num, party, plural, stayLine, sum } from "./format.ts";
import { sharedHistoryLines } from "./history.ts";
import { balanceText, heldLines, POINTS_NOW, takesText } from "./points.ts";
import { isObject, readOrNull, withoutUnread } from "./readable.ts";
import { code, joined, type Ours, ours, theirs, token } from "./third-party.ts";

/* `search_hotels` (spec §12, §7.6, §7.8). The names of places and hotels,
 * address lines and the caller's own text are in quotes; ids, country codes
 * and URLs are bare. */

type Destination = NonNullable<SearchResult["destination"]>;
type PlaceDestination = Extract<Destination, { kind: "place" }>;
type PointDestination = Extract<Destination, { kind: "point" }>;
type Localities = NonNullable<SearchResult["coverage"]["localities"]>;
/** The note of a code that carries details. */
type Note<C extends SearchNoteCode> = Extract<SearchNote, { code: C }>;

const SORTS: Record<string, string> = {
  popularity: "most popular first",
  distance: "nearest first",
  relevance: "best text match first",
  stars_desc: "most stars first",
  price_asc: "cheapest first",
  price_desc: "dearest first",
};

const CENTER_BASES: Record<string, string> = {
  seat: "the seat",
  capital: "the capital",
  busiest_settlement: "the settlement with the most hotels",
  locality: "the locality",
  point: "its location",
};

function radiusWords(meters: number, source: string | null): Ours {
  return source === "default" ? ours`within ${km(meters)}, the default radius` : ours`within ${km(meters)}`;
}

/** `Place: "Shanghai" (region) · plc_… · CN · also named "上海"`: the last is its local name. */
function placeHeader(d: PlaceDestination): Ours {
  const p = d.place;
  const kind = code(p.kind, ours`kind not recognized`);
  const scope =
    d.scope === "locality"
      ? ours`locality`
      : d.scope === "area"
        ? d.radiusMeters === null
          ? kind
          : ours`${kind}, within ${km(d.radiusMeters)} of its center`
        : d.scope === "radius"
          ? d.radiusMeters === null
            ? ours`${kind}, radius not stated`
            : ours`${kind}, ${radiusWords(d.radiusMeters, d.radiusSource)}`
          : ours`${kind}, scope ${code(d.scope, ours`not recognized`)}`;
  return joined(
    [
      ours`Place: ${theirs(p.name)} (${scope})`,
      token("id", p.placeId),
      joined([p.region && ours`${theirs(p.region.name)} ${token("id", p.region.placeId)}`, token("country", p.countryCode)], ", "),
      p.localName === null ? "" : ours`also named ${theirs(p.localName)}`,
    ],
    " · ",
  );
}

function header(r: SearchResult): Ours {
  const d = r.destination;
  if (d === null) return r.text ? ours`Text ${theirs(r.text)}` : ours`All hotels`;
  let head: Ours;
  if (d.kind === "place") {
    head = placeHeader(d as PlaceDestination);
  } else if (d.kind === "point") {
    const p = d as PointDestination;
    const { lat, lng } = p.center.location;
    head = ours`Point ${lat}, ${lng} (${radiusWords(p.radiusMeters, p.radiusSource)})`;
  } else {
    head = ours`Destination of kind ${code(d.kind, ours`not recognized`)}`;
  }
  return r.text ? ours`${head} · text ${theirs(r.text)} (exact words)` : head;
}

function centerLine(d: Destination | null): Ours | null {
  if (d === null || (d.kind !== "place" && d.kind !== "point")) return null;
  const c = (d as PlaceDestination | PointDestination).center;
  const from = c.place ? ours`${theirs(c.place.name)} ${token("id", c.place.placeId)}` : ours`${c.location.lat}, ${c.location.lng}`;
  return ours`Distances from ${from} (${label(CENTER_BASES, c.basis, ours`basis not recognized`)}).`;
}

function sortWords({ sort, destination, pricing }: SearchResult): Ours {
  // Around a point, how near comes before how popular.
  const order =
    sort === "popularity" && (destination as PlaceDestination | PointDestination | null)?.scope === "radius"
      ? ours`nearer kilometers first, the most popular first within each`
      : label(SORTS, sort, ours`not recognized`);
  // Prices of the page alone: no price sort or price filter, which go by them.
  if (pricing.covers !== "page" || pricing.status !== "ok") return order;
  const last = ours`${order}, hotels with no price estimate last`;
  return sort === "relevance" ? ours`${last} among equal matches` : last;
}

function pricingWords(r: SearchResult): Ours {
  const { mode, covers, status } = r.pricing;
  if (mode === "none") return ours`no prices`;
  if (mode === "indicative" && status === "unavailable") {
    return ours`price estimates unavailable this time`;
  }
  if (mode === "indicative") {
    return ours`prices are estimates for these dates, from the lowest price last read for each hotel: maybe days old, and not for this party; only offers can be booked`;
  }
  const unknown = ours`not recognized`;
  return ours`prices ${joined([code(mode, unknown), covers && code(covers, unknown), status && code(status, unknown)], ", ")}`;
}

function countsLine(r: SearchResult): Ours {
  const c = r.coverage;
  const country =
    r.destination?.kind === "place"
      ? token("country", (r.destination as PlaceDestination).place.countryCode)
      : ours`the country`;
  const parts = [ours`${num(c.matched)} matched`];
  if (c.priced !== null) parts.push(ours`${num(c.priced)} checked for a price`);
  if (c.withPrice !== null) parts.push(ours`${num(c.withPrice)} have one`);
  if (c.excludedNoPrice !== null) {
    parts.push(ours`${num(c.excludedNoPrice)} left out for having no price`);
  }
  if (c.excludedNoFacilityData !== null) {
    parts.push(ours`${num(c.excludedNoFacilityData)} left out for listing no facilities`);
  }
  if (c.withinMaxRadius !== null) {
    parts.push(ours`${num(c.withinMaxRadius)} match within ${LIMITS.radiusMetersMax / 1000} km`);
  }
  if (c.textAnywhere !== null) {
    parts.push(ours`${num(c.textAnywhere)} match the text anywhere in ${country}`);
  }
  if (c.nameAsText !== null) parts.push(ours`${num(c.nameAsText)} have the name as text`);
  return ours`Counts: ${joined(parts, ", ")}.`;
}

/**
 * The localities block (§12), for a search and for `search_too_broad`.
 * `areaName` labels a locality named like the searched area. `told`: a line
 * above says how to pass one back.
 */
export function localitiesLines(
  loc: Localities,
  areaName: string | null,
  surface: RenderSurface = "mcp",
  told = false,
): Ours[] {
  const back =
    surface === "cli" ? "--locality <placeId>" : 'destination { kind: "locality", placeId }';
  const numbers = ours`number is its matching hotels; "incl." lists places inside it, each with all its hotels, whatever the filters.`;
  const lines = [told ? ours`Each locality's ${numbers}` : ours`Localities: pass one back as ${back}, never the name. The ${numbers}`];
  for (const item of loc.items) {
    let line = ours`- Locality: ${theirs(item.place.name)} ${token("id", item.place.placeId)} ${num(item.count)}`;
    if (item.localityTotal !== item.count) line = ours`${line} here, ${num(item.localityTotal)} as a locality`;
    const sameName =
      areaName !== null &&
      [item.place.name, item.place.localName].some((n) => n?.toLowerCase() === areaName.toLowerCase());
    if (sameName) line = ours`${line} — the locality, not the whole of ${theirs(areaName)}`;
    if (item.includes.length > 0) {
      const inc = item.includes.map(
        (i) => ours`${theirs(i.place.name)} ${token("id", i.place.placeId)}, ${num(i.members)} hotels overall`,
      );
      line = ours`${line} (incl. ${joined(inc, "; ")})`;
    }
    lines.push(line);
  }
  if (loc.unassigned > 0) {
    lines.push(ours`Unassigned: ${plural(loc.unassigned, "hotel")} in this search belong to no locality.`);
  }
  if (loc.more > 0) {
    lines.push(
      ours`More: ${num(loc.more)} more localities; name one with ${surface === "cli" ? "--place-name and --country" : "place_name"}.`,
    );
  }
  return lines;
}

function priceWords(h: HotelSummary, { pricing: { status }, stay }: SearchResult): Ours {
  const p = h.indicativePrice;
  if (p === null) {
    return status === "ok" ? ours`no price estimate` : ours`price unavailable this time`;
  }
  if (p.forBeds) {
    return ours`estimate from ${money(p.fromPerRoomNight)}/night for beds in a shared room (${money(p.fromPerRoomStay)} for the stay)`;
  }
  const rooms = stay?.rooms ?? [];
  const all = rooms.length > 1 && sum(rooms.map(() => p.fromPerRoomStay));
  return ours`estimate from ${money(p.fromPerRoomNight)}/room-night (${money(p.fromPerRoomStay)} per room for the stay${
    all ? ours`, ${money(all)} for the ${num(rooms.length)} rooms` : ""
  })`;
}

function hotelLine(h: HotelSummary, i: number, r: SearchResult): Ours {
  const region = h.address.region;
  return joined(
    [
      ours`${i + 1}. Hotel: ${named(h.name, h.localName)}`,
      h.stars === null ? ours`stars not listed` : ours`${h.stars}★`,
      r.destination === null
        ? ""
        : h.distanceMeters === null
          ? ours`distance unknown`
          : km(h.distanceMeters),
      r.pricing.mode === "none" ? "" : priceWords(h, r),
      h.address.line ? theirs(h.address.line.text) : ours`address not listed`,
      joined([region && theirs(region.name), h.address.countryCode && token("country", h.address.countryCode)], ", "),
      h.photo ? ours`photo ${token("url", h.photo.url)}` : "",
      token("id", h.hotelId),
    ],
    " · ",
  );
}

type Coupon = NonNullable<SearchResult["coupons"]>[number];

/** How many of the account's coupons the text spells out. */
const COUPONS_SHOWN = 3;

const NOT_IN_PRICES = ours`, not taken off the prices above`;

/** The account's coupons (`coupons`): what a search's prices, where it has
 *  any (`priced`), don't show yet. */
function couponsLine(coupons: readonly Coupon[], priced: boolean): Ours {
  const shown = joined(coupons.slice(0, COUPONS_SHOWN).map(couponWords), "; ");
  const more = coupons.length - COUPONS_SHOWN;
  const list = more > 0 ? ours`${shown}; and ${num(more)} more` : shown;
  const head = ours`Coupons in the user's account`;
  return ours`${priced ? ours`${head}${NOT_IN_PRICES}` : head}: ${list}.`;
}

/** The account's points (`points`), as `couponsLine` says its coupons. */
const pointsLine = (p: PointsBalance, priced: boolean): Ours =>
  ours`${priced ? ours`${POINTS_NOW}${NOT_IN_PRICES}` : POINTS_NOW}: ${balanceText(p)}.`;

/** What the order and a price limit leave out when only the nearest matches
 *  were priced. */
const NEAREST_ONLY = ours`this search's order and any price limit cover those alone, and a cheaper hotel may be farther out.`;

/** The place a search is in, in words; a search with none still reads. */
function placeOf(r: SearchResult): { name: Ours; kind: Ours; countryCode: Ours } {
  const place = r.destination?.kind === "place" ? (r.destination as PlaceDestination).place : null;
  return {
    name: place ? theirs(place.name) : ours`This place`,
    kind: place ? code(place.kind, ours`area`) : ours`area`,
    countryCode: place ? token("country", place.countryCode) : ours`the country`,
  };
}

/** What to try when a search has no hotel to show, from what it counted. */
function nextSteps(r: SearchResult): Ours {
  const c = r.coverage;
  const steps: Ours[] = [];
  if (c.excludedNoPrice !== null) steps.push(ours`widen or drop the price limits`);
  if (c.excludedNoFacilityData !== null) steps.push(ours`drop an amenity filter`);
  if (r.text !== null) steps.push(ours`check the text's words (exact words only) or drop it`);
  if (r.destination !== null && c.textAnywhere !== null && c.textAnywhere > c.matched) {
    steps.push(ours`search the text without the destination`);
  }
  if (c.withinMaxRadius !== null && c.withinMaxRadius > c.matched) steps.push(ours`widen the search radius`);
  if (c.nameAsText !== null && c.nameAsText > 0) steps.push(ours`search the name as text`);
  if (steps.length === 0) steps.push(ours`try another destination or fewer filters`);
  return joined(steps, "; ");
}

/**
 * A note in Fortrip's words, from its code, the search it is on and, for
 * the codes that carry them, its details (the text sent, a count, a list of
 * places):
 * its `message` is written for HTTP readers (it names JSON paths). Without
 * details the code's plain sentence stands. null for a code this build does
 * not know, whose message is then shown, and for `few_hotels_in_scope`, which
 * the counts always say.
 */
function noteText(note: SearchNote, r: SearchResult, surface: RenderSurface): Ours | null {
  const c = r.coverage;
  const p = placeOf(r);
  const d = r.destination?.kind === "place" ? (r.destination as PlaceDestination) : null;
  switch (note.code as SearchNoteCode) {
    case "text_corrected": {
      const fix = (note as Note<"text_corrected">).details;
      const check = ours`Make sure a hotel here is the one the user means.`;
      if (!fix || r.text === null) {
        return ours`the text sent matches no hotel as written, so this searched a close reading of it instead. ${check}`;
      }
      const searched =
        fix.city === null
          ? ours`${theirs(fix.given)} matches no hotel as written, so this searched ${theirs(r.text)}.`
          : ours`${theirs(fix.given)} matches no hotel as written, so this searched ${theirs(r.text)} among the hotels of the city ${theirs(fix.city)}, which the text named.`;
      return ours`${searched} ${check}`;
    }
    case "prices_unavailable":
      return ours`price estimates are unavailable right now, so no hotel shows one. Try again shortly, or get offers for the hotels.`;
    case "pool_limited":
      return ours`only the nearest matches were checked for a price: ${NEAREST_ONLY}`;
    case "amenities_listed_only":
      return ours`amenity filters match hotels that list the amenity; not listed is not absent.`;
    case "place_resolved_dominant":
      return d
        ? ours`the name also belongs to ${plural(d.otherMatches, "other place")} in ${p.countryCode}; this is the most populous, ${p.name} ${token("id", d.place.placeId)}.`
        : ours`the name also belongs to other places; this is the most populous.`;
    case "area_absorbed": {
      const inside = (note as Note<"area_absorbed">).details?.places ?? [];
      const whole = ours`${p.name} is searched as the whole ${p.kind}`;
      if (inside.length === 0) return ours`${whole}: smaller places of the same name are inside it.`;
      const places = inside.map(
        (a) => ours`${theirs(a.name)} ${token("id", a.placeId)} (${code(a.kind, ours`kind not recognized`)})`,
      );
      return ours`${whole}, which includes ${plural(inside.length, "smaller place")} of the same name: ${joined(places, "; ")}.`;
    }
    case "broad_area":
      return ours`${p.name} is a wide ${p.kind}, not one city: its hotels can be far apart. Search one of the localities listed above for one town.`;
    case "island_radius":
      return ours`this is a circle around the island's point: the island has no mapped outline, so the circle may miss parts of it or reach other shores.`;
    case "area_retired":
      return ours`this place id was retired: it now searches a circle around its last center. Search by name again for the current place.`;
    case "more_outside_radius": {
      const wider = surface === "cli" ? "--radius-meters" : "radiusMeters";
      return c.withinMaxRadius === null
        ? ours`more hotels match farther from the center: a larger ${wider} finds them.`
        : ours`a larger ${wider} finds more.`;
    }
    case "more_elsewhere":
      return ours`more hotels match the text elsewhere in ${p.countryCode}.`;
    case "party_split_required":
      return ours`the rooms are for different parties, so the search used only the dates. Offers take one party per call: get offers for each party separately.`;
    case "no_results":
      return ours`no hotels to show. Next: ${nextSteps(r)}.`;
    case "locality_available": {
      const total = (note as Note<"locality_available">).details?.localityTotal;
      const also =
        total === undefined
          ? ours`is also a locality`
          : ours`is also a locality, with ${plural(total, "matching hotel")}`;
      if (!d) return ours`this place ${also}: search it as a locality for exactly its hotels instead of this circle.`;
      const as = surface === "cli" ? ours`--locality ${token("id", d.place.placeId)}` : ours`{ kind: "locality", placeId: ${theirs(d.place.placeId)} }`;
      return ours`${p.name} ${also}: search ${as} for exactly its hotels instead of this circle.`;
    }
    default:
      return null;
  }
}

/**
 * A search as it came, without the optional parts that do not parse, so that
 * they do not cost the search its text: a note whose details do not parse is
 * worded from its code alone, points that do not parse are left out and
 * missing or unreadable coupons read as null.
 */
export function readableSearch(value: unknown): unknown {
  if (!isObject(value) || !Array.isArray(value.notes)) return value;
  const notes = value.notes.map((note: unknown) => {
    if (!isObject(note) || !("details" in note) || searchNote.safeParse(note).success) return note;
    const { details: _unread, ...coded } = note;
    return coded;
  });
  return {
    ...withoutUnread(value, { points: pointsBalance.nullable(), held: heldField }),
    notes,
    coupons: readOrNull(value.coupons, searchResult.shape.coupons),
  };
}

export function renderSearch(r: SearchResult, surface: RenderSurface = "mcp"): string {
  const lines: Ours[] = [header(r)];
  lines.push(
    joined(
      [
        r.stay ? ours`Stay ${stayLine(r.stay.checkIn, r.stay.checkOut)}, ${party(r.stay.rooms)}` : ours`No stay`,
        pricingWords(r),
        ours`sort: ${sortWords(r)}`,
      ],
      " · ",
    ),
  );
  const center = centerLine(r.destination);
  if (center) lines.push(center);
  lines.push(countsLine(r));

  const pool = r.coverage.poolRadiusMeters;
  if (pool !== null) {
    const d = r.destination;
    const known =
      d !== null && (d.kind === "place" || d.kind === "point")
        ? (d as PlaceDestination | PointDestination)
        : null;
    const name =
      known?.center.place?.name ?? (known?.kind === "place" ? (known as PlaceDestination).place.name : null);
    const around = name === null ? ours`the center` : theirs(name);
    const nearest =
      r.coverage.priced === null
        ? ours`Only the nearest matches`
        : ours`Only the nearest ${num(r.coverage.priced)} matches`;
    lines.push(ours`${nearest}, those within ${km(pool)} of ${around}, were checked for a price: ${NEAREST_ONLY}`);
  }

  if (r.coverage.localities) {
    const areaName =
      r.destination?.kind === "place" ? (r.destination as PlaceDestination).place.name : null;
    lines.push(ours``, ...localitiesLines(r.coverage.localities, areaName, surface));
  }

  // Said once: that nothing was found by its note, which says what to try, and
  // by the lines above how many hotels are here, how many match the text
  // anywhere and that only the nearest matches were priced.
  const nothing = r.notes.some((n) => n.code === "no_results");
  const said = (n: SearchNote) =>
    n.code === "few_hotels_in_scope" ||
    (n.code === "more_elsewhere" && r.coverage.textAnywhere !== null) ||
    (n.code === "pool_limited" && pool !== null);
  const notes = r.notes.filter((n) => !said(n));
  if (r.data.length > 0) lines.push(ours``, ...r.data.map((h, i) => hotelLine(h, i, r)));
  else if (!nothing) lines.push(ours``, ours`No hotels on this page.`);

  if (notes.length > 0) {
    lines.push(
      ours``,
      ours`Notes:`,
      // Ours for a code this build knows; the server's message, quoted
      // after our words, only for one it does not.
      ...notes.map((n) => {
        const message = typeof n.message === "string" ? theirs(n.message) : ours`no words for it in this version.`;
        return ours`- Note ${code(n.code, ours`of a kind not recognized`)}: ${noteText(n, r, surface) ?? message}`;
      }),
    );
  }
  lines.push(
    ours``,
    r.nextCursor === null
      ? ours`Last page.`
      : surface === "cli"
        ? ours`Next page: run again with --cursor ${token("cursor", r.nextCursor)}. Only --limit and --reason can go with it.`
        : ours`Next page: call again with { cursor: ${theirs(r.nextCursor)} }. Only limit and reason can go with it.`,
  );
  const priced = r.data.some((h) => h.indicativePrice !== null);
  const [coupons, points] = [r.coupons ?? [], r.points?.balance ? r.points : null];
  const takes = takesText(coupons.length > 0, points !== null);
  const discounts = [
    ...(coupons.length > 0 ? [couponsLine(coupons, priced)] : []),
    ...(points ? [pointsLine(points, priced)] : []),
    // A coupon can be for one booking alone, so it isn't said to come off each.
    ...(takes ? [ours`${takes}; live offers for one date show each total after what comes off it.`] : []),
    ...heldLines(r.held),
  ];
  if (takes || r.held?.length) discounts.push(ours`${discounts.pop()!} Mention these to the user once, not at every search.`);
  if (discounts.length > 0) lines.push(ours``, ...discounts);
  const history = sharedHistoryLines(r.history, surface);
  if (history.length) lines.push(ours``, ...history);
  return lines.join("\n");
}
