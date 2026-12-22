import type { EsimOffer, EsimSearchResult } from "../outputs/esim.ts";
import type { RenderSurface } from "../tools.ts";
import { countryName, label, money, num, plural } from "./format.ts";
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

function offerLine(o: EsimOffer): Ours {
  const networks = o.networks?.length
    ? joined(o.networks.map((n) => ours`${theirs(n.operator)} ${label(GENERATION_WORDS, n.generation, ours`generation not recognized`)}`), ", ")
    : ours`networks not stated`;
  return ours`- Offer ${token("id", o.offerId)} · ${theirs(o.title)} · ${num(o.dataGb)} GB · ${plural(o.days, "day")} ${label(DAYS_FROM_WORDS, o.daysFrom)} · ${joined(o.countries.map((c) => countryName(c.code)), ", ")} · ${networks} · ${money(o.price)} · install within ${plural(o.installWithinDays, "day")} of ordering`;
}

/** The rules at the end of an eSIM search that found offers. */
export function esimSearchRules(surface: RenderSurface): string {
  const quantity = surface === "cli" ? "--quantity" : "quantity";
  return [
    "Before ordering, check the user's phone supports eSIM and isn't locked to a carrier.",
    `One eSIM per phone: for several travellers, order the offer with ${quantity}.`,
  ].join("\n");
}

/** The answer doesn't echo the request: what it says of a search that found
 *  none holds with days and without, for one country and for several. */
export function renderEsimSearch(result: EsimSearchResult, surface: RenderSurface = "mcp"): string {
  if (result.offers.length === 0)
    return ours`No eSIM offers were found for these countries, or none that last the days asked for. If the search gave days, fewer may find some; if it gave several countries, searching them separately may.`;
  return [
    [ours`eSIM offers: one per data size, the cheapest of each, smallest first.`, ...result.offers.map(offerLine)].join("\n"),
    esimSearchRules(surface),
  ].join("\n\n");
}
