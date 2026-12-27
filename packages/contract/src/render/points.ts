import type { Money } from "../conventions/money.ts";
import type { HeldByOrder } from "../outputs/held.ts";
import type { OfferCoupon } from "../outputs/offer.ts";
import type { OfferPoints, PointsAndComing, PointsBalance, PointsEarned } from "../outputs/points.ts";
import { money, num, plural, sum, when } from "./format.ts";
import { joined, type Ours, ours, theirs, token } from "./third-party.ts";

/*
 * What a coupon and points do to a price, in words. An offer has one total,
 * first on its line: what an order of it alone is charged. The price they
 * come off, which nobody pays, is never called one. Points a booking earns
 * come with when they arrive, since until then the user has none of them.
 *
 * A list of offers says on a line above them what is the same for each: that
 * the coupon and the points come off every total, and the day the points they
 * earn arrive.
 */

/** "16,500 points" */
export const pointsText = (n: number): Ours => plural(n, "point");

/** Said of a price that is only compared, and so not called a total: what an
 *  order pays can be lower. */
export const BEFORE_DISCOUNTS = ours`before any coupon or points`;

/** An offer with a coupon, points or both, and the price they come off. Its
 *  coupon is absent when it can't be read, null when it takes none. */
export type Discounted = { before: Money; points?: OfferPoints | null; coupon?: OfferCoupon | null };

/** The offer when anything comes off its price, null when nothing does. */
export function discounted(before: Money, { points, coupon }: Omit<Discounted, "before">): Discounted | null {
  return points || coupon ? { before, points, coupon } : null;
}

/** Whether a coupon comes off. One that can't be read does when the points
 *  alone don't make up the difference. */
function hasCoupon({ before, points, coupon }: Discounted): boolean {
  if (coupon !== undefined || !points) return Boolean(coupon);
  return Number(sum([points.total, points.off])?.amount) !== Number(before.amount);
}

/** What a result says once of what comes off its totals: each offer is priced
 *  as if it were the only one ordered. How much comes off several together,
 *  no offer says: a fixed amount comes off one of them, a percentage off each,
 *  points off a second one only as far as they reach. So it says how to add
 *  them up from the prices before. Offers that count different coupons, each
 *  the best for it, can't be: ordered apart, each takes its own. Nor can
 *  those that count a percentage: one order's totals do add up. So a coupon
 *  alone has to show that it is a fixed amount. With points it says how all
 *  the same, since the totals then come to too little, which is worse than
 *  too much: by the fixed amount, unless the offers show a percentage. No
 *  offer says the most a percentage takes off. A hotel search does, of the
 *  coupons that cover hotels: under eSIMs (`esims`) it can be another one.
 *  Points are the user's to keep, so it says where to turn them off. */
export function comeOffText(offers: Discounted[], esims = false): Ours | null {
  if (offers.length === 0) return null;
  const points = offers.some((o) => o.points);
  const counted = offers.filter(hasCoupon);
  // One that can't be read is one more.
  const coupons = new Set(counted.map((o) => o.coupon?.name)).size;
  const amounts = new Set(counted.map((o) => o.coupon?.discount.amount)).size;
  // The same off different prices. So is a percentage at its cap, which one order takes once too.
  const fixed = amounts === 1 && new Set(counted.map((o) => o.before.amount)).size > 1;
  // A fixed amount comes off whole or not at all.
  const percentage = coupons === 1 && amounts > 1;
  const [both, them] = coupons ? [ours`The coupon and the points`, ours`the points`] : [ours`The points`, ours`them`];
  const lead = points
    ? ours`${both} come off by themselves, and each total counts them; the user can turn ${them} off on the payment page`
    : ours`The coupon comes off by itself, and each total counts it`;
  if (coupons > 1 || (!points && !fixed))
    return ours`${lead}${points ? ours`. Several` : ours`: several`} offers or eSIMs, in one order or more, can cost more than their totals added up.`;
  // One order takes a percentage off each, up to its cap in all; a second order takes none.
  const several = percentage ? ours`offers or eSIMs in one order` : ours`offers or eSIMs, in one order or more`;
  const same = joined([coupons > 0 && !percentage && ours`coupon`, points && ours`points`], " and ");
  const stated = esims ? ours`if there is one and the coupon covers hotels` : ours`if there is one`;
  const off = percentage
    ? ours`each one's coupon amount, together no more than the most the coupon takes off (a hotel search says it, ${stated}), and no more points than the user has`
    : joined([coupons > 0 && ours`that one coupon`, points && ours`no more points than the user has`], " and ");
  return joined(
    [
      ours`${lead}.`,
      points && ours`Points pay at most half of a price, after any coupon.`,
      ours`Don't add totals up: each counts the same ${same}. For several ${several}, add up the prices before that, then take off ${off}.`,
      percentage && ours`In separate orders they can cost more.`,
    ],
    " ",
  );
}

/** "Unpaid order FT-BTK8UDA9 holds the coupon "First stay 10%" and 11,925
 *  points until 2026-12-10 11:20 UTC, or until it is cancelled.": one
 *  sentence for each order. While a payment is on its way it ends in "unless
 *  its payment, now on its way, fails.": one that goes through uses them. */
export const heldText = (held: readonly HeldByOrder[]): Ours =>
  joined(
    held.map((h) => {
      const what = joined([h.coupon !== null && ours`the coupon ${theirs(h.coupon)}`, h.points > 0 && pointsText(h.points)], " and ");
      const end = h.until === null ? ours`unless its payment, now on its way, fails` : ours`until ${when(h.until)}, or until it is cancelled`;
      return ours`Unpaid order ${token("id", h.reference)} holds ${what} ${end}.`;
    }),
    " ",
  );

const UNREAD = ours`Not all of the user's coupons and points could be read just now: there may be more.`;

type Held = readonly HeldByOrder[] | null | undefined;

/** The lines on what other orders hold. A user with nothing held reads
 *  nothing of it. */
export const heldLines = (held: Held): Ours[] => (held === null ? [UNREAD] : held?.length ? [heldText(held)] : []);

/** The same under offers, which count what the user can use: not this. An
 *  order of one of them with that order's own offers does replace it, and
 *  then has what it held. Under eSIMs it doesn't say "until they are free
 *  again": a coupon for hotels never comes off one, and only its name is
 *  known here. */
export const uncountedLines = (held: Held, esims = false): Ours[] =>
  held?.length
    ? [
        ours`${heldText(held)} No price here counts them, and none can be given with them: ${esims ? ours`an order` : ours`until they are free again, an order`} of any offer here alone goes without them, and doesn't replace ${held.length === 1 ? ours`that one` : ours`those orders`}.`,
      ]
    : heldLines(held);

/** What the line on the user's own points begins with. */
export const POINTS_NOW = ours`Points the user can use now`;

/** "16,500, worth USD 165.00, until 2027-12-22": how many those are. */
export const balanceText = (p: PointsBalance): Ours =>
  joined([num(p.balance), ours`worth ${money(p.worth)}`, p.lastDay && ours`until ${token("date", p.lastDay)}`], ", ");

/** What the user has, has to come and has held, in the one line after a page
 *  of their orders; none when all of it is nothing. */
export function accountLines(points: PointsAndComing | null | undefined, held: Held): Ours[] {
  const parts = [
    points &&
      (points.balance > 0
        ? ours`${POINTS_NOW}: ${joined([balanceText(points), points.coming > 0 && ours`${num(points.coming)} more to come from their bookings`], "; ")}.`
        : points.coming > 0 && ours`${POINTS_NOW}: none; ${num(points.coming)} to come from their bookings.`),
    ...heldLines(held),
  ].filter((part): part is Ours => Boolean(part));
  return parts.length ? [joined(parts, " ")] : [];
}

/** "coupon "First stay 10%"" */
export const couponText = (c: OfferCoupon): Ours => ours`coupon ${theirs(c.name)}`;

/** How a long list of offers names its coupons once: by a number, which a
 *  line above them gives each name. */
export function couponsOf(offers: { coupon?: OfferCoupon | null }[]): { legend: Ours[]; text: typeof couponText } {
  const names = [...new Set(offers.flatMap((o) => o.coupon?.name ?? []))];
  const text = ({ name }: { name: string }) => ours`coupon #${names.indexOf(name) + 1}`;
  return { legend: names.map((name) => ours`${text({ name })} = ${theirs(name)}.`), text };
}

/** "USD 645.00 total after coupon "First stay 10%" (-USD 90.00) and 16,500
 *  points (-USD 165.00), USD 900.00 before". The price before comes last:
 *  next to the word total it was read as the total. `named` is how the
 *  coupon is named. */
export function totalText(offer: Discounted, named = couponText): Ours {
  const { before, points, coupon } = offer;
  const off = joined(
    [
      coupon ? ours`${named(coupon)} (-${money(coupon.discount)})` : hasCoupon(offer) && ours`a coupon`,
      points && ours`${pointsText(points.used)} (-${money(points.off)})`,
    ],
    " and ",
  );
  return ours`${money((points ?? coupon)!.total)} total after ${off}, ${money(before)} before`;
}

/** "3,225 points after any refund, added to the user's account on 2026-12-22":
 *  points a booking has brought, less those a refund since took back, and
 *  never with a worth, as the user may have used them since. */
export function earnedText(e: PointsEarned): Ours {
  const added = ours`${pointsText(e.points)} after any refund, added to the user's account`;
  return e.on === null ? added : ours`${added} on ${token("date", e.on)}`;
}

/** Points the user doesn't have yet, as an assistant tells them. */
const worthNext = (e: PointsEarned): Ours => ours`${pointsText(e.points)} (worth ${money(e.worth)} off the user's next booking)`;

/** "3,225 points (worth USD 32.25 off the user's next booking) on 2026-12-22": what
 *  a booking earns, and when the user has it. `topUp`: it adds to an eSIM,
 *  which is installed already. */
export const earnsText = (e: PointsEarned, topUp = false): Ours =>
  ours`${worthNext(e)} ${e.on === null ? (topUp ? ours`within a day` : ours`within a day of installing the eSIM`) : ours`on ${token("date", e.on)}`}`;

/** The same once that time has come and they aren't there: it says no day, as
 *  if it were ahead. */
export const dueText = (e: PointsEarned): Ours => ours`${worthNext(e)}, on their way, not in the user's account yet`;

/** How a list of offers says what each one earns. The offers of one stay, and
 *  eSIM offers, all earn at the same time: a line above them says it once.
 *  Offers that differ each say it. `topUp`: they add to an eSIM. */
export function earningsOf(offers: { earns?: PointsEarned | null }[], topUp = false): { legend: Ours[]; text: typeof earnsText } {
  const [first, ...rest] = offers.flatMap((o) => o.earns ?? []);
  if (!first || rest.some((e) => e.on !== first.on)) return { legend: [], text: (e) => earnsText(e, topUp) };
  const brings =
    first.on === null
      ? topUp
        ? ours`the top-up brings the user within a day`
        : ours`the eSIM brings the user within a day of installing it`
      : ours`the booking brings the user on ${token("date", first.on)}`;
  return {
    legend: [ours`earns = points ${brings}, and what they take off the user's next booking; no price here counts them.`],
    text: (e) => ours`${pointsText(e.points)} (${money(e.worth)})`,
  };
}
