import type { AccountCoupon } from "../outputs/coupon.ts";
import { heldField } from "../outputs/held.ts";
import { historyField } from "../outputs/history.ts";
import type { AccountSummary } from "../outputs/account-summary.ts";
import { pointsAndComing } from "../outputs/points.ts";
import type { RenderSurface } from "../tools.ts";
import { bookingRestriction, couponTerms, couponWords } from "./coupon.ts";
import { money, num } from "./format.ts";
import { sharedHistoryLines } from "./history.ts";
import { balanceText, heldText, pointsText, POINTS_NOW, takesText, UNREAD } from "./points.ts";
import { isObject, withoutUnread } from "./readable.ts";
import { code, joined, type Ours, ours, own, theirs, token } from "./third-party.ts";

/*
 * What the user has to take off a price, as `manage_account` answers it: what
 * came of a code first, then their coupons and points, then what brings more,
 * and last what their assistants did and noted.
 */

/** How many of the user's coupons the text spells out. */
const COUPONS_SHOWN = 20;

/** Why a code gave nothing, and what the user can do about it. */
const REFUSAL_WORDS: Record<string, string> = {
  not_found: "there is no such code. Have the user check it.",
  inactive: "it is no longer offered.",
  expired: "it has expired, or the coupon it gave the user has.",
  used_up: "it has been redeemed as many times as it can be.",
  already_used: "the user redeemed it before and has used its coupon.",
  not_first_order: "its coupon is for a first order, and the user has paid for one already.",
  own_code: "it is the user's own invite code, which is for their friends.",
  not_new_account: "it is for new accounts, and the user's isn't one any more.",
  newcomer_taken: "the user has already redeemed a code for new accounts, and an account can redeem only one.",
  merchant_account: "a merchant account takes no coupons.",
  unavailable: "it couldn't be tried just now, as happens after several codes in a short time. Try it once more in 10 minutes.",
};

/** "the coupon "Spring 10%"", "the coupons "A" and "B"": their terms are in
 *  the list under it, or with the order that holds them. */
function named(coupons: readonly AccountCoupon[]): Ours {
  const names = coupons.map((c) => joined([theirs(c.name), bookingRestriction(c)], ", "));
  return ours`${names.length === 1 ? ours`the coupon` : ours`the coupons`} ${joined([joined(names.slice(0, -1), ", "), names.at(-1)!], " and ")}`;
}

function redeemedText({ code: sent, outcome, reason, coupons }: NonNullable<AccountSummary["redeemed"]>, { coupons: usable, held }: AccountSummary): Ours {
  const which = ours`Code ${theirs(sent)}`;
  const gave = coupons?.length ? named(coupons) : ours`what it gives`;
  // One of a paused promotion is in neither list.
  const listed = ({ name }: AccountCoupon) => usable?.some((c) => c.name === name) || held?.some((by) => by.coupon === name);
  const unusable = Boolean(usable && held && coupons?.length) && !coupons!.some(listed) && ours`It can't be used at the moment.`;
  if (outcome === "redeemed") return joined([ours`${which} is redeemed: the user now has ${gave}.`, unusable], " ");
  if (outcome === "already_redeemed") return joined([ours`${which} was redeemed before, and the user still has ${gave}. Nothing changed.`, unusable], " ");
  if (outcome !== "refused") return ours`${which}: ${code(outcome, ours`what came of it is not recognized`)}.`;
  if (reason !== null && Object.hasOwn(REFUSAL_WORDS, reason)) return ours`${which} gave nothing: ${own(REFUSAL_WORDS[reason]!)}`;
  return ours`${which} gave nothing: ${reason === null ? ours`no reason given` : code(reason, ours`a reason not recognized`)}.`;
}

function couponLines(coupons: readonly AccountCoupon[]): Ours[] {
  if (coupons.length === 0) return [ours`Coupons the user can use now: none.`];
  const more = coupons.length - COUPONS_SHOWN;
  return [
    ours`Coupons the user can use now:`,
    ...coupons.slice(0, COUPONS_SHOWN).map((c) => ours`- ${couponWords(c)}`),
    ...(more > 0 ? [ours`- and ${num(more)} more`] : []),
  ];
}

function pointsLine(points: NonNullable<AccountSummary["points"]> | null): Ours {
  const has = points !== null && points.balance > 0;
  const coming = points !== null && points.coming > 0 && ours`${num(points.coming)} ${has ? ours`more to come` : ours`to come`} from what they already booked`;
  return ours`${POINTS_NOW}: ${joined([has ? balanceText(points) : ours`none`, coming], "; ")}.`;
}

function inviteLines(invite: NonNullable<AccountSummary["invite"]>): Ours[] {
  const { link, friendGets, userGets } = invite;
  return [
    ours`Invite link, for the user to send to friends: ${token("url", link)}`,
    ...(friendGets ? [ours`A friend new to Fortrip who signs up with it gets a coupon: ${couponTerms(friendGets)}.`] : []),
    ...(userGets
      ? [
          ours`Once the first hotel stay that friend booked with Fortrip is over, the user gets ${pointsText(userGets.points)}, worth ${money(userGets.worth)}.`,
        ]
      : []),
    ...(friendGets || userGets ? [] : [ours`Right now it brings neither of them anything.`]),
  ];
}

/** What the user's assistants did and noted, after an empty line. The model
 *  came for it: unlike beside a search, that there is none, or that it couldn't
 *  be read, is said. An empty one can still have orders behind it, since a stay
 *  that is over is left out. Absent, the caller has no such record, or the
 *  server is older. */
function historyBlock(history: AccountSummary["history"], surface: RenderSurface): Ours[] {
  if (history === undefined) return [];
  if (history === null) return [ours``, ours`What the user's assistants did with Fortrip before couldn't be read just now.`];
  const lines = sharedHistoryLines(history, surface);
  if (lines.length) return [ours``, ...lines];
  const orders = surface === "cli" ? ours`\`fortrip orders list\`` : ours`list_orders`;
  return [ours``, ours`Before this call, there was nothing recent from the user's assistants to go on from. Their orders are in ${orders}.`];
}

/** The account without the points that do not parse, which reads as points
 *  that couldn't be read. So do what is held and the history: left out, one
 *  would say that this is a merchant account, and the other nothing at all. */
export const readableAccountSummary = (value: unknown): unknown => {
  if (!isObject(value)) return value;
  const account = withoutUnread(value, { points: pointsAndComing.nullable() });
  return {
    ...account,
    ...(heldField.safeParse(account.held).success ? {} : { held: null }),
    ...(historyField.safeParse(account.history).success ? {} : { history: null }),
  };
};

export function renderAccountSummary(account: AccountSummary, surface: RenderSurface): string {
  const { redeemed, coupons, points, held, invite } = account;
  const lines = redeemed ? [redeemedText(redeemed, account), ours``] : [];
  // Only a merchant account has no `held` at all.
  if (held === undefined)
    return [...lines, ours`This is a merchant account: its orders take no coupons and no points, and it has no invite link.`].join("\n");
  if (coupons !== null) lines.push(...couponLines(coupons));
  if (points !== undefined) lines.push(pointsLine(points));
  const takes = takesText(Boolean(coupons?.length), Boolean(points?.balance));
  if (takes) lines.push(ours`${takes}: no code is needed.`);
  if (held?.length) lines.push(heldText(held));
  if (coupons === null || points === undefined || held === null)
    lines.push(UNREAD);
  lines.push(ours``, ...(invite ? inviteLines(invite) : [ours`The user's invite link couldn't be read just now.`]), ...historyBlock(account.history, surface));
  return lines.join("\n");
}
