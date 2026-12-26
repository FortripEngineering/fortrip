import type { EsimOffer, EsimSearchResult } from "../outputs/esim.ts";
import { heldField } from "../outputs/held.ts";
import type { RenderSurface } from "../tools.ts";
import { countryName, label, money, num, plural } from "./format.ts";
import { readableOffer } from "./offers.ts";
import { comeOffText, discounted, earningsOf, type earnsText, totalText, uncountedLines } from "./points.ts";
import { withoutUnread } from "./readable.ts";
import { joined, type Ours, ours, theirs, token } from "./third-party.ts";

/*
 * eSIM offers, as `search_esims` answers them, and the rules that end the
 * result. Country names are Fortrip's, from the codes; an offer's title and
 * its networks' operators are the supplier's, in quotes.
 */

const GENERATION_WORDS: Record<string, string> = { "4G": "4G", "5G": "5G" };

const DAYS_FROM_WORDS: Record<string, string> = {
  installation: "from installation",
  first_connection: "from the first connection",
};

/** What one costs, as a hotel's offer says it. */
function priceText(o: EsimOffer): Ours {
  const less = discounted(o.price, o);
  return less ? totalText(less) : money(o.price);
}

function offerLine(o: EsimOffer, earns: typeof earnsText): Ours {
  const networks = o.networks?.length
    ? joined(o.networks.map((n) => ours`${theirs(n.operator)} ${label(GENERATION_WORDS, n.generation, ours`generation not recognized`)}`), ", ")
    : ours`networks not stated`;
  return joined(
    [
      ours`- Offer ${token("id", o.offerId)}`,
      theirs(o.title),
      ours`${num(o.dataGb)} GB`,
      ours`${plural(o.days, "day")} ${label(DAYS_FROM_WORDS, o.daysFrom)}`,
      joined(o.countries.map((c) => countryName(c.code)), ", "),
      networks,
      priceText(o),
      ours`install within ${plural(o.installWithinDays, "day")} of ordering`,
      o.earns && ours`earns ${earns(o.earns)}`,
    ],
    " · ",
  );
}

/** The rules at the end of an eSIM search that found offers. */
export function esimSearchRules(surface: RenderSurface): string {
  const quantity = surface === "cli" ? "--quantity" : "quantity";
  return [
    "Before ordering, check the user's phone supports eSIM and isn't locked to a carrier.",
    `One eSIM per phone: for several travellers, order the offer with ${quantity}.`,
  ].join("\n");
}

/** eSIM offers as they came, without the optional parts that do not parse. */
export function readableEsimSearch(value: unknown): unknown {
  if (typeof value !== "object" || value === null || !Array.isArray((value as { offers?: unknown }).offers)) return value;
  const search = value as { offers: unknown[] };
  return { ...withoutUnread(search, { held: heldField }), offers: search.offers.map(readableOffer) };
}

/** The answer doesn't echo the request: what it says of a search that found
 *  none holds with days and without, for one country and for several. */
export function renderEsimSearch(result: EsimSearchResult, surface: RenderSurface = "mcp"): string {
  const held = uncountedLines(result.held);
  if (result.offers.length === 0)
    return [
      ours`No eSIM offers were found for these countries, or none that last the days asked for. If the search gave days, fewer may find some; if it gave several countries, searching them separately may.`,
      ...held,
    ].join("\n");
  const earnings = earningsOf(result.offers);
  const comeOff = comeOffText(result.offers.flatMap((o) => discounted(o.price, o) ?? []));
  return [
    [
      ours`eSIM offers: one per data size, the cheapest of each, smallest first.`,
      ...(comeOff ? [ours`total = what an order of one of that offer alone is charged. ${comeOff}`] : []),
      ...held,
      ...earnings.legend,
      ...result.offers.map((o) => offerLine(o, earnings.text)),
    ].join("\n"),
    esimSearchRules(surface),
  ].join("\n\n");
}
