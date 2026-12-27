import type { PriceMatch } from "../outputs/price-match.ts";
import type { RenderSurface } from "../tools.ts";
import { label, money, plural, sum, when } from "./format.ts";
import { readableDiscounts } from "./offers.ts";
import { totalText } from "./points.ts";
import { isObject } from "./readable.ts";
import { code, joined, type Ours, ours, theirs, token } from "./third-party.ts";

/*
 * A price match, as `request_price_match` and `get_price_match` answer it:
 * one text per status. What someone else wrote (the site's name, the steps
 * and note from the check, names, terms and reasons) is in quotes. What
 * Fortrip generates (ids, links, amounts, dates) is bare.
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

const SAME_WORDS: Record<string, string> = {
  same: "the same as this offer",
  other: "something else",
  worse_terms: "on worse terms",
  not_open_to_all: "not open to everyone",
};

/** Why the check gave no coupon, one sentence each. */
const REASON_WORDS: Record<string, string> = {
  not_lower: "the site was not lower than Fortrip's price.",
  code_lower: "a coupon in the user's account takes at least as much off as a match could.",
  not_offered: "that site does not sell the same thing, so there is no price to match.",
  site_unreadable: "Fortrip could not see the price on that site, so it could not check it.",
  site_not_covered: "price match covers only well-known booking sites and the provider's own site.",
  unsupported: "price match does not cover this kind of product, or a merchant account's orders.",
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

/** The call that orders the offer, as `surface` makes it. */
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
      ours`offer ${token("id", r.offerId)}`,
    ],
    " · ",
  );
}

function seenPrice(s: NonNullable<PriceMatch["seen"]>[number]): Ours {
  const price = money(s.price);
  if (s.taxes === "not_stated") return ours`${price}, and the site doesn't say if taxes are in it`;
  let shown = price;
  if (s.taxes === "included") shown = ours`${price} with taxes`;
  if (s.taxes === "added" && s.addedTaxes) shown = ours`${price} plus ${money(s.addedTaxes)} in taxes and fees`;
  if (!s.total) return shown;
  if (s.price.currency !== s.total.currency) return ours`${shown}, ${money(s.total)} in all in this offer's currency`;
  return s.taxes === "added" ? ours`${shown}, ${money(s.total)} in all` : shown;
}

function seenLines(r: PriceMatch): Ours[] {
  return (r.seen ?? []).map((s) => {
    const what = joined([s.name !== null && theirs(s.name), s.terms !== null && theirs(s.terms)], ", ");
    const same = label(SAME_WORDS, s.same, ours`comparison not recognized`);
    const details = joined(
      [
        what,
        seenPrice(s),
        s.paidOnSite && ours`${money(s.paidOnSite)} more paid on site`,
        label(VIA_WORDS, s.via, ours`from a source not recognized`),
        s.why === null ? same : ours`${same}: ${theirs(s.why)}`,
      ],
      " · ",
    );
    return ours`Seen on ${theirs(s.site)}: ${details}`;
  });
}

const progressLine = (r: PriceMatch): Ours[] =>
  r.progressUrl === null ? [] : [ours`Progress page, to share with the user: ${token("url", r.progressUrl)}`];

const noteLine = (r: PriceMatch): Ours[] =>
  r.note === null || (r.reason === "code_lower" && r.coupon) ? [] : [ours`Note from the check: ${theirs(r.note)}`];

/** The lines every status but checking ends its data with. */
const aboutLines = (r: PriceMatch): Ours[] => [...progressLine(r), ...noteLine(r)];

function comparedLine(r: PriceMatch): Ours[] {
  const c = r.compared;
  if (!c) return [];
  const fees = c.onSiteFeesCounted
    ? ours`Both count what is paid on site.`
    : ours`Neither counts what is paid on site: it is not known for both.`;
  return [
    joined(
      [
        ours`Compared: Fortrip ${money(c.ours)}, ${theirs(r.site)} ${money(c.theirs)}.`,
        fees,
        r.status === "declined" && c.cheaper === "fortrip" && ours`Fortrip is lower by ${money(c.difference)}.`,
        r.status === "declined" && c.cheaper === "same" && ours`Both are the same.`,
      ],
      " ",
    ),
  ];
}

/** The comparison can count costs paid on site, so it can't give the price before discounts. */
function chargeText({ given, compared, coupon, points }: PriceMatch): Ours | null {
  const before = coupon ? sum([coupon.total, coupon.discount]) : points && sum([points.total, points.off]);
  if (!before || before.currency !== (given?.off ?? compared?.ours ?? before).currency) return null;
  return totalText({ before, coupon, points });
}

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
    ...(r.listed ? [ours`Price data lists ${theirs(r.listed.site)} at ${money(r.listed.total)} in all. It is not confirmed on the site yet: tell it only as that.`] : []),
    ours`Look again ${wait}: ${lookCall(r, surface)}. ${sooner}, ${instead}. The check can take up to ten minutes. Until the status is matched or partial, don't tell the user that a price is matched or will be.`,
  ];
}

function matchLines(r: PriceMatch, surface: RenderSurface): Ours[] {
  const { given } = r;
  if (given === null) return [...seenLines(r), ...aboutLines(r), ours`The coupon details are missing from this completed check.`];
  const charge = chargeText(r);
  return [
    ours`${money(given.off)} off for this booking: a coupon in the user's account, only for this booking, until ${when(given.couponUntil)}.`,
    joined([ours`To book: ${orderCall(r.offerId, surface)}.`, charge && ours`${charge}.`], " "),
    ...(given.priceLockedUntil === null
      ? []
      : [ours`Fortrip's price is held until ${when(given.priceLockedUntil)}. After that the price is checked again when it is ordered; the coupon still works.`]),
    ...comparedLine(r),
    ...(r.status === "partial"
      ? [ours`Fortrip's limit on a price match stops short of the other site's total: this is the most it can take off.`]
      : []),
    ...seenLines(r),
    ...aboutLines(r),
  ];
}

function declinedLines(r: PriceMatch): Ours[] {
  const why = noteHasPrice(r)
    ? ours`a coupon in the user's account takes at least as much off as a match could; the note gives the price with it and how to use it.`
    : r.reason === null
      ? ours`not stated.`
      : label(REASON_WORDS, r.reason, ours`a reason not recognized.`);
  const charge = chargeText(r);
  return [
    ...comparedLine(r),
    ...seenLines(r),
    ours`Why: ${why}`,
    ...aboutLines(r),
    ours`Offer ${token("id", r.offerId)} stays as it was${charge ? ours`, ${charge}` : ours``}.`,
  ];
}

/** A price match without a coupon or points that can't be read. */
export function readableMatch(value: unknown): unknown {
  if (!isObject(value)) return value;
  const price = isObject(value.given) ? value.given.off
    : isObject(value.compared) ? value.compared.ours
    : isObject(value.coupon) ? value.coupon.total
    : isObject(value.points) ? value.points.total
    : null;
  return readableDiscounts(value, price);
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
