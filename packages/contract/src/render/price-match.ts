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
 * What a match takes off is kept as a coupon in the user's account. That is
 * how it is done, so the text says only that the price is lower, for which
 * booking and until when.
 */

const STATUS_WORDS: Record<string, string> = {
  checking: "checking",
  matched: "matched",
  partial: "partly matched",
  declined: "declined",
};

const SAME_WORDS: Record<string, string> = {
  same: "the same as this offer",
  other: "something else",
  worse_terms: "on worse terms",
  not_open_to_all: "not open to everyone",
};

/** Why the check took nothing off, one sentence each. */
const REASON_WORDS: Record<string, string> = {
  not_lower: "the site was not lower than Fortrip's price.",
  code_lower: "when Fortrip checked, a coupon in the user's account took at least as much off as a match could.",
  not_offered: "that site has no price to match: none for the same thing, on terms as good and open to everyone.",
  site_unreadable: "Fortrip could not see a full price with taxes on that site, so there was nothing to compare.",
  site_not_covered: "price match covers only well-known booking sites and the hotel's own site.",
  unsupported: "price match does not cover this kind of product, or a merchant account's orders.",
  daily_limit: "no more checks for now; try again later.",
  monthly_limit: "price match is not available for now.",
  unfinished: "the check could not finish in time; the same request again starts a new check.",
  unavailable: "price match is not available right now.",
};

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

/** The call that reads the user's order, as `surface` makes it. */
function readOrder(reference: string, surface: RenderSurface): Ours {
  return surface === "cli"
    ? ours`run \`fortrip orders get ${token("id", reference)}\``
    : ours`call get_order { orderId: ${theirs(reference)} }`;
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
  const added = s.taxes === "added";
  let shown = price;
  if (s.taxes === "included") shown = ours`${price} with taxes`;
  if (added) {
    shown = s.addedTaxes
      ? ours`${price} plus ${money(s.addedTaxes)} in taxes and fees`
      : ours`${price} plus taxes and fees, amount not shown`;
  }
  if (!s.total) return shown;
  const total = added ? ours`${money(s.total)} with them` : money(s.total);
  if (s.price.currency !== s.total.currency) return ours`${shown}, ${total} converted to this offer's currency`;
  return added ? ours`${shown}, ${total}` : shown;
}

/** Whose price it is. Price data is not something seen on the site. */
function seenOn(s: NonNullable<PriceMatch["seen"]>[number]): Ours {
  const site = theirs(s.site);
  if (s.via === "site") return ours`Seen on ${site}`;
  if (s.via === "data") return ours`Price data for ${site}, not read on its page`;
  return ours`A price for ${site}, from a source not recognized`;
}

function inPerson({ paidInPerson }: NonNullable<PriceMatch["seen"]>[number]): Ours | null {
  if (!paidInPerson) return null;
  return Number(paidInPerson.amount) === 0
    ? ours`nothing more to pay in person`
    : ours`${money(paidInPerson)} more to pay in person`;
}

function seenLines(r: PriceMatch): Ours[] {
  return (r.seen ?? []).map((s) => {
    const what = joined([s.name !== null && theirs(s.name), s.terms !== null && theirs(s.terms)], ", ");
    const same = label(SAME_WORDS, s.same, ours`comparison not recognized`);
    const details = joined(
      [
        what,
        seenPrice(s),
        inPerson(s),
        s.why === null ? same : ours`${same}: ${theirs(s.why)}`,
      ],
      " · ",
    );
    return ours`${seenOn(s)}: ${details}`;
  });
}

const progressLine = (r: PriceMatch): Ours[] =>
  r.progressUrl === null ? [] : [ours`Progress page, to share with the user: ${token("url", r.progressUrl)}`];

const noteLine = (r: PriceMatch): Ours[] =>
  r.note === null ? [] : [ours`Note from the check: ${theirs(r.note)}`];

/** The lines every status but checking ends its data with. */
const aboutLines = (r: PriceMatch): Ours[] => [...progressLine(r), ...noteLine(r)];

function comparedLine(r: PriceMatch): Ours[] {
  const c = r.compared;
  if (!c) return [];
  const some = Number(c.ourInPersonFees?.amount) > 0;
  const mine = c.ourInPersonFees && ours`${some ? money(c.ourInPersonFees) : ours`nothing`} for Fortrip's offer`;
  const fees = c.inPersonFeesCounted
    ? ours`Both count what is paid in person, such as at the hotel${mine ? ours`: ${mine}` : ours``}${some ? ours`, on top of an order's total` : ours``}.`
    : ours`Neither counts what is paid in person, such as at the hotel: ${mine ? ours`${mine}, not known for ${theirs(r.site)}` : ours`it isn't known for Fortrip's offer`}.`;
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

/** The comparison can count what is paid in person, so it can't give the
 *  price before discounts. Nor can points alone when the coupon couldn't be
 *  read. */
function chargeText({ given, compared, coupon, points }: PriceMatch): Ours | null {
  if (coupon === undefined) return null;
  const before = coupon ? sum([coupon.total, coupon.discount]) : points && sum([points.total, points.off]);
  if (!before || before.currency !== (given?.off ?? compared?.ours ?? before).currency) return null;
  // A match's own coupon names its booking.
  const matched = given !== null && coupon?.onlyFor != null;
  return totalText({ before, coupon, points }, matched ? () => ours`the price match` : undefined);
}

/** Where the result shows without anyone reading it again. */
function resultLine({ progressUrl, emailTo }: PriceMatch): Ours[] {
  const page = progressUrl !== null && ours`shows on the progress page by itself`;
  const email = emailTo !== null && ours`goes to ${theirs(emailTo)} by email if Fortrip lowers its price`;
  return page || email ? [ours`The result ${joined([page, email], ", and ")}.`] : [];
}

function checkingLines(r: PriceMatch, surface: RenderSurface): Ours[] {
  // A model in a chat cannot wait within its turn: told only of the call, it
  // reads the same answer again at once, over and over, or promises the user
  // to come back with the result, which it can't.
  const wait = r.checkAgainAfterSeconds === null ? ours`later` : ours`after ${plural(r.checkAgainAfterSeconds, "second")}`;
  const next = ours`Read it again when the user next writes, or ${wait} if you can wait that long now: ${lookCall(r, surface)}.`;
  return [
    ...progressLine(r),
    ...(r.step === null ? [] : [ours`Latest step: ${theirs(r.step)}`]),
    ...noteLine(r),
    ...(r.listed ? [ours`Price data lists ${theirs(r.listed.site)} at ${money(r.listed.total)} in all. It is not confirmed on the site yet: tell it only as that.`] : []),
    joined(
      [
        ours`The check is still running and can take up to ten minutes.`,
        next,
        ...resultLine(r),
        ours`Until the status is matched or partial, don't tell the user that a price is matched or will be.`,
      ],
      " ",
    ),
  ];
}

/** What a match takes off, and how the user gets its price. */
function offLines(r: PriceMatch, given: NonNullable<PriceMatch["given"]>, surface: RenderSurface): Ours[] {
  const off = ours`${money(given.off)} off`;
  const until = when(given.couponUntil);
  const charge = chargeText(r);
  // Used, ended or held elsewhere since: an order now goes without it.
  if (r.coupon === null) {
    return [
      ours`This check took ${off} until ${until}, but an order now would not get it: it was used, has ended or is on another order. Don't tell the user that it comes off.`,
    ];
  }
  // One order takes one coupon, the best of those left. A match's names its booking.
  if (r.coupon && r.coupon.onlyFor == null) {
    return [
      ours`This check took ${off} until ${until}, but an order now would take one of the user's coupons instead, the one that takes the most off now. Don't tell the user that both come off.`,
      joined([ours`To book: ${orderCall(r.offerId, surface)}.`, charge && ours`${charge}.`], " "),
    ];
  }
  const total = charge
    ? ours`${charge}.`
    : r.coupon === undefined && ours`The total with it couldn't be read this time.`;
  const covers = ours`${off} until ${until}, only for this booking (for a hotel: the same room type, dates and guests).`;
  if (given.onOrder) {
    const { reference } = given.onOrder;
    return [
      covers,
      joined(
        [
          ours`It is already on the user's unpaid order ${token("id", reference)}: ${readOrder(reference, surface)} and give the user its payment link. Don't order this offer again.`,
          total,
        ],
        " ",
      ),
    ];
  }
  const apart = surface === "cli" ? ours`make an order for each` : ours`order each with its own create_order call`;
  return [
    ours`${covers} It comes off by itself, on a newer offer of that booking too. If another booking was matched too, ${apart}: one order takes only one match or coupon.`,
    joined([ours`To book: ${orderCall(r.offerId, surface)}.`, total], " "),
    ...(given.priceLockedUntil === null
      ? []
      : [ours`Fortrip's price is held until ${when(given.priceLockedUntil)}. After that the price is checked again when it is ordered; the ${money(given.off)} still comes off.`]),
  ];
}

function matchLines(r: PriceMatch, surface: RenderSurface): Ours[] {
  const { given } = r;
  if (given === null) {
    return [
      ...seenLines(r),
      ...aboutLines(r),
      ours`What the match takes off is missing from this answer: don't tell the user that a price was matched.`,
    ];
  }
  return [
    ...offLines(r, given, surface),
    ...comparedLine(r),
    ...(r.status === "partial"
      ? [ours`Fortrip's limit on a price match stops short of the other site's total: a match can take no more off.`]
      : []),
    ...seenLines(r),
    ...aboutLines(r),
  ];
}

function declinedLines(r: PriceMatch): Ours[] {
  const why = r.reason === null ? ours`not stated.` : label(REASON_WORDS, r.reason, ours`a reason not recognized.`);
  const charge = chargeText(r);
  // The two prices compared say that one themselves.
  const compared = r.reason === "not_lower" && r.compared !== null;
  return [
    ...comparedLine(r),
    ...seenLines(r),
    ...(compared ? [] : [ours`Why: ${why}`]),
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
