import type { EsimOffer, EsimSearchResult } from "../outputs/esim.ts";
import { heldField } from "../outputs/held.ts";
import type { RenderSurface } from "../tools.ts";
import { countryName, label, money, num, plural } from "./format.ts";
import { sharedHistoryLines } from "./history.ts";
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

/** "3 GB", or a day pass's "1 GB a day, then 512 kbps until the next day". */
function dataText(o: EsimOffer): Ours {
  if (o.dataPer === "plan") return ours`${num(o.dataGb)} GB`;
  if (o.dataPer !== "day") return ours`${num(o.dataGb)} GB, for how long not recognized`;
  return o.slowsToKbps === null
    ? ours`${num(o.dataGb)} GB a day, then no data until the next day`
    : ours`${num(o.dataGb)} GB a day, then ${speedText(o.slowsToKbps)} until the next day`;
}

/** "512 kbps", "1 Mbps". */
const speedText = (kbps: number): Ours => (kbps >= 1000 ? ours`${num(kbps / 1000)} Mbps` : ours`${num(kbps)} kbps`);

function offerLine(o: EsimOffer, earns: typeof earnsText): Ours {
  const networks = o.networks?.length
    ? joined(o.networks.map((n) => ours`${theirs(n.operator)} ${label(GENERATION_WORDS, n.generation, ours`generation not recognized`)}`), ", ")
    : ours`networks not stated`;
  return joined(
    [
      ours`- Offer ${token("id", o.offerId)}`,
      theirs(o.title),
      dataText(o),
      // A top-up has no window to be installed in: its days follow the ones the eSIM has.
      o.installWithinDays === null
        ? ours`${plural(o.days, "more day")}`
        : ours`${plural(o.days, "day")} ${label(DAYS_FROM_WORDS, o.daysFrom)}`,
      joined(o.countries.map((c) => countryName(c.code)), ", "),
      networks,
      priceText(o),
      o.installWithinDays !== null && ours`install within ${plural(o.installWithinDays, "day")} of ordering`,
      o.installWithinDays !== null && !o.refundable && ours`no refund once paid`,
      !o.tracksUsage && ours`data left can't be shown`,
      o.earns && ours`earns ${earns(o.earns)}`,
    ],
    " · ",
  );
}

/** The rules at the end of an eSIM search that found offers. `forGood`: one of
 *  them is not refundable. */
export function esimSearchRules(surface: RenderSurface, { topUp = false, forGood = false } = {}): string {
  if (topUp)
    return "Before the user pays, tell them that a top-up goes on the eSIM at once and can't be cancelled or refunded.";
  const quantity = surface === "cli" ? "--quantity" : "quantity";
  return [
    "Before ordering, check that the user's phone takes eSIMs and isn't locked to a carrier.",
    "These eSIMs carry data only: no phone number, calls or texts.",
    forGood
      ? "An eSIM can be cancelled for a full refund until it is installed or the time to install it ends, except one marked no refund: say so before the user pays for that one."
      : "Each can be cancelled for a full refund until it is installed or the time to install it ends.",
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
  const { addsTo } = result;
  const held = uncountedLines(result.held, true);
  const history = sharedHistoryLines(result.history, surface);
  if (history.length) history.unshift(ours``);
  if (result.offers.length === 0 && addsTo)
    return [
      ours`Nothing can be added to eSIM ${token("id", addsTo.itemId)} (${theirs(addsTo.title)}), or nothing that lasts the days asked for. A day pass takes more days only when the search gives days. Else order a new eSIM: search by the trip's countries.`,
      ...held,
      ...history,
    ].join("\n");
  if (result.offers.length === 0)
    return [
      ours`No eSIM offers were found for these countries, or none that last the days asked for. If the search gave days, fewer may find some; if it gave several countries, searching them separately may.`,
      ...held,
      ...history,
    ].join("\n");
  const earnings = earningsOf(result.offers, addsTo !== null);
  const comeOff = comeOffText(result.offers.flatMap((o) => discounted(o.price, o) ?? []), result.offers.length);
  return [
    [
      addsTo
        ? ours`Offers that add data and days to eSIM ${token("id", addsTo.itemId)} (${theirs(addsTo.title)}): the cheapest of each data size, smallest first.`
        : result.offers.some((o) => o.dataPer === "day")
          ? ours`eSIM offers: the cheapest of each data size, smallest first; the day passes last.`
          : ours`eSIM offers: the cheapest of each data size, smallest first.`,
      ...(comeOff ? [ours`total = what an order of one of that offer alone is charged. ${comeOff}`] : []),
      ...held,
      ...earnings.legend,
      ...result.offers.map((o) => offerLine(o, earnings.text)),
      ...history,
    ].join("\n"),
    esimSearchRules(surface, { topUp: addsTo !== null, forGood: result.offers.some((o) => !o.refundable) }),
  ].join("\n\n");
}
