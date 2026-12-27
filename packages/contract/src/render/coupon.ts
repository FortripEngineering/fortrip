import type { AccountCoupon } from "../outputs/coupon.ts";
import { day, label, money, num, when } from "./format.ts";
import { code, joined, type Ours, ours, theirs } from "./third-party.ts";

/* A coupon in the user's account, in words: what it takes off, of what, and
 * until when. */

type Off<K extends string> = Extract<AccountCoupon["off"], { kind: K }>;

/** The items of a type a coupon covers, in words. */
const COVERED_WORDS: Record<string, string> = { hotel: "hotels", esim: "eSIMs" };

/** "an order's hotels and eSIMs": what a coupon covers. A type this build
 *  has no words for is named by its code. */
function coveredWords(categories: readonly string[]): Ours {
  const words = categories.map((t) =>
    Object.hasOwn(COVERED_WORDS, t) ? label(COVERED_WORDS, t) : ours`items of type ${code(t, ours`unknown`)}`,
  );
  const last = words.at(-1)!;
  return words.length > 1 ? ours`an order's ${joined(words.slice(0, -1), ", ")} and ${last}` : ours`an order's ${last}`;
}

export const bookingRestriction = ({ onlyFor }: Pick<AccountCoupon, "onlyFor">): Ours | null =>
  onlyFor == null ? null : ours`only for ${theirs(onlyFor)}`;

/** What a coupon takes off, of what, and what it needs. */
export function couponTerms(c: Omit<AccountCoupon, "expiresAt">): Ours {
  const booking = bookingRestriction(c);
  // A kind this build does not know still has a name and an end.
  let takes = ours`a discount`;
  let most: AccountCoupon["minSpend"] = null;
  // An amount comes off one item, a percentage off each.
  const one = c.off.kind === "amount";
  if (one) takes = ours`${money((c.off as Off<"amount">).amount)} off`;
  if (c.off.kind === "percent") {
    const { percent, max } = c.off as Off<"percent">;
    takes = ours`${num(percent)}% off`;
    most = max;
  }
  // The minimum spend is on each item alone, not on the whole order.
  const covered = coveredWords(c.categories);
  // The one booking it is for says what it covers.
  const of = booking ? takes : c.off.kind === "percent" ? ours`${takes} ${covered}` : one ? ours`${takes} one of ${covered}` : ours`${takes} on ${covered}`;
  const terms = !c.minSpend
    ? of
    : one || booking
      ? ours`${of}, when it comes to ${money(c.minSpend)} or more`
      : ours`${of} that each come to ${money(c.minSpend)} or more`;
  return joined(
    [
      // The ceiling is on what the coupon takes off, not on what it needs.
      most ? ours`${terms} (${money(most)} off at most)` : terms,
      booking,
      c.firstOrderOnly && ours`on a first order only`,
    ],
    ", ",
  );
}

/** A coupon by its own terms, its name and its end: to the minute for one
 *  booking's, which can end within the day. */
export const couponWords = (c: AccountCoupon): Ours =>
  joined(
    [
      couponTerms(c),
      ours`named ${theirs(c.name)}`,
      c.expiresAt !== null && ours`until ${c.onlyFor == null ? day(c.expiresAt) : when(c.expiresAt)}`,
    ],
    ", ",
  );
