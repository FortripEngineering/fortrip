import type { PriceMatch } from "../outputs/price-match.ts";
import type { RenderSurface } from "../tools.ts";
import { label, money, plural, when } from "./format.ts";
import { readableDiscounts } from "./offers.ts";
import { discounted, totalText } from "./points.ts";
import { isObject } from "./readable.ts";
import { code, joined, type Ours, ours, theirs, token } from "./third-party.ts";

/*
 * A price match, as `request_price_match` and `get_price_match` answer it:
 * one text per status. Every line begins with Fortrip's words. What someone
 * else wrote (the site's name as the user gave it, what the check wrote of
 * its steps and its note, a room's name and terms as a site gave them) is
 * in quotes; what Fortrip generates (ids, links, amounts, dates) is bare.
 * Fortrip's own prices here are before any discounts, so an order can be
 * charged less. Only the other site's is called a total, and what an order is
 * charged, in the words offers have for it, once it is known what comes off.
 * A status this build does not know says nothing of a match.
 */

const STATUS_WORDS: Record<string, string> = {
  checking: "checking",
  matched: "matched",
  partial: "partly matched",
  declined: "declined",
};

const VIA_WORDS: Record<string, string> = {
  site: "read from the site's own page",
  data: "from price data for that site",
};

/** Why there is no new offer, one sentence each. */
const REASON_WORDS: Record<string, string> = {
  not_lower: "the site was not lower than Fortrip's price.",
  code_lower: "a coupon in the user's account takes at least as much off as a match could.",
  not_offered: "that site does not sell this room for these dates, so there is no price to match.",
  site_unreadable: "Fortrip could not see this stay's price on that site, so it could not check it.",
  site_not_covered: "Fortrip only matches well-known booking sites and the hotel's own site.",
  unsupported: "price match is not available for this offer: it covers USD offers of one room, and not a price already matched. For an offer in another currency, get the offers again in USD and request it on one of those.",
  daily_limit: "no more checks for now; try again later.",
  monthly_limit: "price match is not available for now.",
  unfinished: "the check could not finish in time; the same request again starts a new check.",
  unavailable: "price match is not available right now.",
};

/** Whether the price with the coupon that made a match pointless is told only
 *  by the note: a server before 9.0 sends no `coupon`. With one, the note
 *  would say it a second time. */
const noteHasPrice = (r: PriceMatch): boolean => r.reason === "code_lower" && !r.coupon && r.note !== null;

/** The call that reads the price match again, as `surface` makes it. Before
 *  an id exists, the same request again answers the same price match. */
function lookCall(r: PriceMatch, surface: RenderSurface): Ours {
  if (r.priceMatchId === null) {
    return surface === "cli"
      ? ours`run the same \`fortrip hotels price-match\` command again`
      : ours`call request_price_match again with the same arguments`;
  }
  return surface === "cli"
    ? ours`run \`fortrip hotels price-match-status ${token("id", r.priceMatchId)}\``
    : ours`call get_price_match { priceMatchId: ${theirs(r.priceMatchId)} }`;
}

/** The call that orders the new offer, as `surface` makes it. */
function orderCall(offerId: string, surface: RenderSurface): Ours {
  return surface === "cli"
    ? ours`run \`fortrip orders create --offer ${token("id", offerId)}\` with the guests and the contact`
    : ours`call create_order with offer ${token("id", offerId)}`;
}

function headLine(r: PriceMatch): Ours {
  return joined(
    [
      r.priceMatchId === null ? ours`Price match` : ours`Price match ${token("id", r.priceMatchId)}`,
      label(STATUS_WORDS, r.status, ours`status not recognized`),
      ours`site ${theirs(r.site)}`,
      ours`offer ${token("id", r.offerId)}, Fortrip's price ${money(r.ourTotal)} before any discounts`,
    ],
    " · ",
  );
}

function seenLines(r: PriceMatch): Ours[] {
  return (r.seen ?? []).map((s) =>
    joined(
      [
        ours`Seen on ${theirs(s.site)}: ${money(s.total)}, ${label(VIA_WORDS, s.via, ours`from a source not recognized`)}`,
        s.room !== null && ours`room ${theirs(s.room)}`,
        s.terms !== null && ours`terms ${theirs(s.terms)}`,
      ],
      " · ",
    ),
  );
}

const progressLine = (r: PriceMatch): Ours[] =>
  r.progressUrl === null ? [] : [ours`Progress page, to share with the user: ${token("url", r.progressUrl)}`];

const noteLine = (r: PriceMatch): Ours[] =>
  r.note === null || (r.reason === "code_lower" && r.coupon) ? [] : [ours`Note from the check: ${theirs(r.note)}`];

/** The lines every status but checking ends its data with. */
const aboutLines = (r: PriceMatch): Ours[] => [...progressLine(r), ...noteLine(r)];

/** Fortrip's own fees at the hotel, counted in the comparison; none when
 *  null or zero. On a match, they are why the new price is below the
 *  other site's; a partial match is above it, so it says only that. */
function ourFeesLine(r: PriceMatch): Ours[] {
  const fees = r.ourFeesAtProperty;
  if (fees === null || /^0+(?:\.0+)?$/.test(fees.amount)) return [];
  const due = ours`The comparison counts what is paid at the hotel: this offer also has ${money(fees)} due at the property`;
  return [
    r.status === "matched"
      ? ours`${due}, so the new price can be below the other site's total by that amount.`
      : ours`${due}.`,
  ];
}

const feeLine = (r: PriceMatch): Ours[] =>
  r.propertyFeeLeftOut === true ? [ours`Fortrip's own fees paid at the hotel for this stay can't all be counted (one is not known, or is not in the offer's currency), so this comparison leaves them out.`] : [];

function checkingLines(r: PriceMatch, surface: RenderSurface): Ours[] {
  const wait =
    r.checkAgainAfterSeconds === null ? ours`shortly` : ours`in ${plural(r.checkAgainAfterSeconds, "second")}`;
  // A model in a chat cannot wait within its turn: without this it reads
  // the same answer again at once, over and over.
  const instead =
    r.progressUrl === null
      ? ours`ask the user to ask again in a few minutes`
      : ours`give the user the progress page and ask them to ask again in a few minutes`;
  // With no wait stated there is nothing to be sooner than.
  const sooner =
    r.checkAgainAfterSeconds === null ? ours`If you cannot wait` : ours`Do not look sooner: if you cannot wait`;
  return [
    ...progressLine(r),
    ...(r.step === null ? [] : [ours`Latest step: ${theirs(r.step)}`]),
    ...noteLine(r),
    ours`Look again ${wait}: ${lookCall(r, surface)}. ${sooner}, ${instead}. The check can take up to ten minutes. Until the status is matched or partial, say nothing to the user about a match or a lower price.`,
  ];
}

function matchLines(r: PriceMatch, surface: RenderSurface): Ours[] {
  const m = r.matchedOffer;
  if (m === null) {
    return [
      ...seenLines(r),
      ...aboutLines(r),
      ours`The bookable offer is missing from this completed check. Tell the user it could not be retrieved.`,
    ];
  }
  const charged = discounted(m.total, r);
  // Offers count the user's coupon in their totals, so its absence here is said.
  const noCoupon = r.coupon === null ? ours`. No coupon comes off a matched price.` : ours``;
  const price = charged
    ? ours`${totalText(charged)}${noCoupon}`
    : r.coupon === null && r.points === null
      ? ours`${money(m.total)} total${noCoupon}`
      : ours`${money(m.total)} before any discounts, ${money(m.saved)} less than the price of offer ${token("id", r.offerId)}`;
  const other =
    r.status === "partial"
      ? [
          ours`Other site's total: ${r.otherTotal === null ? ours`not stated` : money(r.otherTotal)}. Fortrip's limit on a price match stopped short of it: the new offer is the lowest this price match can give.`,
        ]
      : [];
  return [
    ours`New offer: ${token("id", m.offerId)} · ${price}`,
    ...other,
    ...ourFeesLine(r),
    ...seenLines(r),
    ours`Every other term of the new offer is as in offer ${token("id", r.offerId)}: the room, meals, cancellation (what cancelling costs is worked out from the new offer's total) and fees payable at the property.`,
    ...feeLine(r),
    ...aboutLines(r),
    ours`To book at this price: ${orderCall(m.offerId, surface)}, by ${when(m.totalValidUntil)}; after that, ordering it answers offer_changed with Fortrip's own price, and nothing is ordered.`,
  ];
}

function declinedLines(r: PriceMatch): Ours[] {
  const why = noteHasPrice(r)
    ? ours`a coupon in the user's account takes at least as much off as a match could; the note gives the price with it and how to use it.`
    : r.reason === null
      ? ours`not stated.`
      : label(REASON_WORDS, r.reason, ours`a reason not recognized.`);
  const charged = discounted(r.ourTotal, r);
  return [
    ...seenLines(r),
    ours`Why: ${why}`,
    ...feeLine(r),
    ...aboutLines(r),
    ours`No new offer: offer ${token("id", r.offerId)} stays as it was${charged ? ours`, ${totalText(charged)}` : ours``}.`,
  ];
}

/** A price match without a coupon or points that can't be read. */
export function readableMatch(value: unknown): unknown {
  if (!isObject(value)) return value;
  return readableDiscounts(value, isObject(value.matchedOffer) ? value.matchedOffer.total : value.ourTotal);
}

export function renderPriceMatch(r: PriceMatch, surface: RenderSurface = "mcp"): string {
  let lines: Ours[];
  switch (r.status) {
    case "checking":
      lines = checkingLines(r, surface);
      break;
    case "matched":
    case "partial":
      lines = matchLines(r, surface);
      break;
    case "declined":
      lines = declinedLines(r);
      break;
    default:
      lines = [
        ...aboutLines(r),
        ours`Status ${code(r.status, ours`not recognized`)}: say nothing to the user about a match, and look again: ${lookCall(r, surface)}.`,
      ];
  }
  return [headLine(r), ...lines].join("\n");
}
