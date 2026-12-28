import type { Money } from "../conventions/money.ts";
import type { HeldByOrder } from "../outputs/held.ts";
import type { OfferCoupon } from "../outputs/offer.ts";
import type { OfferPoints, PointsBalance, PointsEarned } from "../outputs/points.ts";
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

/** What a coupon is called. One for one booking alone is how a price match
 *  lowers that booking's price: the user is told of a discount, since nobody
 *  gave them a coupon. */
export const couponWord = (c: Pick<OfferCoupon, "onlyFor"> | null | undefined): Ours => (c?.onlyFor == null ? ours`coupon` : ours`discount`);

/** Which coupon it is. Those for one booking each have the same name. */
const couponKey = ({ name, onlyFor }: Pick<OfferCoupon, "name" | "onlyFor">): string => JSON.stringify([name, onlyFor ?? null]);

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
 *  too much. Of `listed` offers some may not name the coupon, one for another
 *  booking say: it then comes off only with one that does. Points are the
 *  user's to keep, so it says where to turn them off. */
export function comeOffText(offers: Discounted[], listed: number): Ours | null {
  if (offers.length === 0) return null;
  const points = offers.some((o) => o.points);
  const counted = offers.filter(hasCoupon);
  // One that can't be read is one more.
  const coupons = new Set(counted.map((o) => o.coupon && couponKey(o.coupon))).size;
  // The same off different prices. So is a percentage at its cap, which one order takes once too.
  const fixed = new Set(counted.map((o) => o.coupon?.discount.amount)).size === 1 && new Set(counted.map((o) => o.before.amount)).size > 1;
  const word = counted.length > 0 && counted.every((o) => o.coupon?.onlyFor != null) ? couponWord(counted[0]!.coupon) : couponWord(null);
  const [both, them] = coupons ? [ours`The ${word} and the points`, ours`the points`] : [ours`The points`, ours`them`];
  const lead = points
    ? ours`${both} come off by themselves, and each total that names them counts them; the user can turn ${them} off on the payment page`
    : ours`The ${word} comes off by itself, and each total that names it counts it`;
  if (coupons > 1 || (!points && !fixed))
    return ours`${lead}${points ? ours`. Several` : ours`: several`} offers or eSIMs, in one order or more, can cost more than their totals added up.`;
  const some = coupons > 0 && counted.length < listed;
  const each = some
    ? ours`those that name ${points ? ours`a ${word} or points count the same ones` : ours`a ${word} count the same one`}`
    : ours`each counts the same ${joined([coupons > 0 && word, points && ours`points`], " and ")}`;
  const off = joined(
    [coupons > 0 && (some ? ours`that ${word} once, if one of them names it` : ours`that one ${word}`), points && ours`no more points than the user has`],
    some ? ", and " : " and ",
  );
  return joined(
    [
      ours`${lead}.`,
      points && ours`Points pay at most half of a price, after any ${word}.`,
      ours`Don't add totals up: ${each}. For several offers or eSIMs, in one order or more, add up the prices before that, then take off ${off}.`,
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
      const only = h.onlyFor == null ? null : ours`(only for ${theirs(h.onlyFor)})`;
      const coupon = h.coupon !== null && joined([ours`the ${couponWord(h)} ${theirs(h.coupon)}`, only], " ");
      const what = joined([coupon, h.points > 0 && pointsText(h.points)], " and ");
      const end = h.until === null ? ours`unless its payment, now on its way, fails` : ours`until ${when(h.until)}, or until it is cancelled`;
      return ours`Unpaid order ${token("id", h.reference)} holds ${what} ${end}.`;
    }),
    " ",
  );

/** Said when any of it couldn't be read: not that there is none. */
export const UNREAD = ours`Not all of the user's coupons and points could be read just now: there may be more.`;

/** Whether they hold one thing in all, a coupon or a point: "it", not "them". */
export const holdsOne = (held: readonly HeldByOrder[]): boolean =>
  held.length === 1 && held[0]!.points + (held[0]!.coupon === null ? 0 : 1) === 1;

type Held = readonly HeldByOrder[] | null | undefined;

/** The lines on what other orders hold. A user with nothing held reads
 *  nothing of it. */
export const heldLines = (held: Held): Ours[] => (held === null ? [UNREAD] : held?.length ? [heldText(held)] : []);

/** The same under offers, which count what the user can use: not this. An
 *  order of one of them with that order's own offers does replace it, and
 *  then has what it held. "Until they are free again" would say that these
 *  can use them then. Not under eSIMs: a coupon for hotels never comes off
 *  one, and only its name is known here. Nor with a coupon for one booking,
 *  which comes off no other. */
export const uncountedLines = (held: Held, esims = false): Ours[] => {
  if (!held?.length) return heldLines(held);
  const [them, are] = holdsOne(held) ? [ours`it`, ours`it is`] : [ours`them`, ours`they are`];
  const later = esims || held.some((h) => h.onlyFor != null) ? ours`` : ours`, and until ${are} free again an order of these offers can't use ${them}`;
  const here = ours`No price here has ${them} off${later}. Ordering only these ${esims ? ours`eSIMs` : ours`offers`} leaves`;
  return [ours`${heldText(held)} ${here} ${held.length === 1 ? ours`that order as it is` : ours`those orders as they are`}.`];
};

/** What the line on the user's own points begins with. */
export const POINTS_NOW = ours`Points the user can use now`;

/** "16,500, until 2027-12-22": how many those are. */
export const balanceText = (p: PointsBalance): Ours =>
  joined([num(p.balance), p.lastDay && ours`until ${token("date", p.lastDay)}`], ", ");

/** "By itself, an order takes the one coupon that takes the most off it, then
 *  points for at most half of the rest": what an order does with the coupons
 *  and the points an account has. Null when it has neither. */
export function takesText(coupon: boolean, points: boolean): Ours | null {
  const takes = joined(
    [
      coupon && ours`the one coupon that takes the most off it`,
      points && (coupon ? ours`then points for at most half of the rest` : ours`points for at most half of its price`),
    ],
    ", ",
  );
  return takes ? ours`By itself, an order takes ${takes}` : null;
}

/** "coupon "First stay 10%"" */
export const couponText = (c: OfferCoupon): Ours => ours`${couponWord(c)} ${theirs(c.name)}`;

/** How a long list of offers names its coupons once: by a number, which a
 *  line above them gives each name. */
export function couponsOf(offers: { coupon?: OfferCoupon | null }[]): { legend: Ours[]; text: typeof couponText } {
  const coupons = new Map(offers.flatMap(({ coupon }) => (coupon ? [[couponKey(coupon), coupon] as const] : [])));
  const keys = [...coupons.keys()];
  const text = (c: OfferCoupon) => ours`${couponWord(c)} #${keys.indexOf(couponKey(c)) + 1}`;
  return {
    legend: [...coupons.values()].map((c) => ours`${text(c)} = ${theirs(c.name)}${c.onlyFor == null ? ours`` : ours`, only for ${theirs(c.onlyFor)}`}.`),
    text,
  };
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

/** "3,225 points, added to the user's account on 2026-12-22 (any a refund took
 *  back are already off this number)": points a booking has brought, never
 *  said to be there now, as the user may have used them since. */
export function earnedText(e: PointsEarned): Ours {
  const added = ours`${pointsText(e.points)}, added to the user's account`;
  return ours`${e.on === null ? added : ours`${added} on ${token("date", e.on)}`} (any a refund took back are already off this number)`;
}

/** "3,225 points on 2026-12-22, to use on a later booking": what a booking earns,
 *  and when the user has it. `topUp`: it adds to an eSIM, which is installed
 *  already. */
export const earnsText = (e: PointsEarned, topUp = false): Ours =>
  ours`${pointsText(e.points)} ${e.on === null ? (topUp ? ours`within a day` : ours`within a day of installing the eSIM`) : ours`on ${token("date", e.on)}`}, to use on a later booking`;

/** The same once that time has come and they aren't there: it says no day, as
 *  if it were ahead. */
export const dueText = (e: PointsEarned): Ours => ours`${pointsText(e.points)}, on their way, not in the user's account yet`;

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
    legend: [ours`earns = points ${brings}. They are not off any price here.`],
    text: (e) => pointsText(e.points),
  };
}
