import {
  center,
  ERROR_CODES,
  ERROR_DETAILS,
  type ErrorCode,
  LIMITS,
  localities,
  offer,
  SUPPORT_EMAIL,
} from "@fortrip/agent-contract";
import type { z } from "zod";
import { fieldShape, type JsonSchema, shapeOf, toJsonSchema } from "./schema-rows.ts";

export interface ErrorRow {
  code: ErrorCode;
  /** `409`, or `404 / 422` for a code answered at two statuses. */
  status: string;
  retryable: boolean;
  /** The fields of `details`, a Markdown line each (a union's branches,
   *  one each), or `null` when the code carries none. */
  details: string[] | null;
  meaning: string;
  meaningZh: string;
}

/** When each code is answered and what to do. Keyed by the contract's codes,
 *  so a code the contract gains fails the typecheck until it is described. */
const MEANINGS: Record<ErrorCode, string> = {
  invalid_request:
    "The request doesn't match the input schema, or breaks a rule between fields (a price sort without a stay, say). A known field sent at the wrong depth is named with the path it belongs at. A guest name the hotel's booking system refuses is answered here too, before any order is made.",
  cursor_invalid:
    "The cursor expired, belongs to another request or user, or was never a cursor. Start again from the first page.",
  unauthenticated:
    "No API key or access token, or one Fortrip doesn't accept. For a key, check it wasn't revoked and that the account's API keys are on; for a token, sign in again.",
  not_found:
    "No such hotel, offer, order, eSIM, price match or price watch, or the order, eSIM, price match or price watch belongs to another account. Sent as 404 when the path names what is missing, and as 422 when the request body does.",
  offer_changed:
    "The price or a term changed for `offerId`, and nothing was ordered. Show the user `changes`. If `offer` gives a new hotel offer, use it after the user agrees; otherwise search again ([how](/payments#offer-changed)). A price-match request answers it too, with the same details, when the offer's price changed since it was made: no check was started, so show the user `changes` and ask for the price match on `offer`.",
  offer_already_ordered:
    "The offer is in an order that is paid or being paid, or in another account's order. Read the order using `orderId` or `reference` when returned; both are null for another account's order. For another booking, search again and order a new offer.",
  cancellation_changed:
    "The order status changed since consent or the penalty now exceeds `maximumPenalty`. `status` gives the current order status. Nothing was cancelled. `cancel` is the cancel asked for as it is now, the listed items' together or the order's, with the new `penalty`, `refund`, `returnsCoupon` and `returnsPoints`: show the status, the penalty, the refund, the points that come back and what happens to the coupon, and ask again before sending the new status and penalty. No second read is needed. If something came to block the cancellation meanwhile, `cancel.blockedBy` says what, its other fields are `null`, and there is nothing to send. When the request listed `items`, `items` gives each of them with its `cancel` now: ask again with their penalties added up, and send the same `items`.",
  order_not_cancellable:
    "The cancel asked for can't be made now, and nothing changed. `cancel` is that cancel as it is now, the listed items' together or the order's ([what it shows](/payments#cancel-state)): its `blockedBy` says what blocks it. `status` is the order's status. A cancel blocked by `order_status` is blocked by a status: the order's, or its items' own when the order is `partial` or the cancel lists items. The order shows each item's status. Waiting helps while the status is `confirming` or `cancelling`, or the blocker is `payment_in_progress`. `service_started`, `service_ended`, `cancellation_not_allowed`, `cancellation_refused`, `terms_unknown` and `support_only` won't change: the user emails support. `items` gives the items the request listed, or without `items` each remaining item, with its cancellation terms. If some can be cancelled, ask the user again, then send their ids in `items` with the sum of their penalties.",
  order_not_payable:
    "`pay_order` on an order that isn't awaiting payment, or on a merchant order, which is billed to its credit line instead. `status` is the order's, never `awaiting_payment` on a guest's order. This call charged nothing.",
  esim_not_active:
    "What was asked can't be done with the eSIM (`itemId`) as it stands, and nothing changed. `state` says where it stands: `ready` has to be installed first, `paused` has to be resumed before anything is added to it, `used_up` has no data left to pause, and an `expired` or `cancelled` one needs a new eSIM.",
  payment_in_progress:
    "Another payment of the order is under way. Read the order after `retryAfterSeconds`.",
  payment_total_mismatch:
    "The `total` sent isn't the order's; `details.total` is, and it hasn't changed. Confirm that total with the user, then call again with it and the same token. This call charged nothing.",
  payment_credential_invalid:
    "The shared payment token can't pay the order (`orderId`): request a new one. `currency` and `amount` mean its limits don't fit the order's `payment.tokenRequest.usageLimits`; `used` means it paid or tried an order before, and a token pays one order only.",
  payment_declined:
    "The card was declined; `declineCode` is the bank's reason when it gives one. After a declined card the account takes no token for a while: the user pays by the `payment.url` of the order (`orderId`), which stays open.",
  payment_action_required:
    "The card needs a verification (such as 3-D Secure) that a token payment can't give. The user pays by the `payment.url` of the order (`orderId`), which stays open.",
  credit_unavailable: `Only for a merchant account: the order can't be billed to its credit line, and nothing was booked or billed. \`reason\`: \`limit_reached\` (the credit \`available\` is less than the order's total) or \`account_suspended\` (the credit line takes no new order). \`orderId\` is \`null\` when the order was refused before any was made, or the order that was made and closed unbilled when the credit ran out at the last step. Paying Fortrip what the account owes frees credit; for a higher line or a suspended account, the merchant emails ${SUPPORT_EMAIL}.`,
  payment_method_unavailable: `No token can pay the order (\`orderId\`), whatever the token. \`reason\`: \`token_not_offered\` (the order's \`payment.tokenRequest\` is \`null\`, or its payment window closes within ${LIMITS.payCutoffMinutes} minutes) or \`charge_refused\` (Stripe refused the charge for a reason a new token wouldn't fix). The user pays by \`payment.url\`. This call charged nothing.`,
  destination_ambiguous:
    `Several places carry the name. \`candidates\` lists up to ${LIMITS.candidatesShown} with their hotel counts, \`candidatesTotal\` how many there are, and \`nameAsText\` how many hotels match the name as text. When what the user said, or what travellers usually mean by the name, makes clear which one they mean, search it by \`placeId\`; otherwise ask the user first.`,
  destination_not_found:
    "`no_match`: no place in the country carries the name. `unknown_id`: the `placeId` isn't known. `not_a_locality`: the place isn't a locality; `locality` is the one it belongs to, and searching the town itself with `place` gives a radius around it.",
  search_too_broad:
    'A price sort or price filter over an area or text with more matches than can be priced (`poolLimit`). Search one of the listed `localities` as `{ kind: "locality", placeId }`.',
  stay_unsupported:
    "Offers take one party per call, with every room the same (`mixed_occupancy`). A stay is at most `max` nights (`max_nights`), on search too: ask the user whether to split it into consecutive stays. Get offers for each: one order can hold them all, paid once. A check-in over a year ahead can't be booked yet (`too_far_ahead`), on search too: `latestCheckIn` is the latest any hotel takes today, and one more day opens each day. Many hotels open their dates later than that. On an offers call, `pointer` is `/rooms` for `mixed_occupancy`, `/dates/3/checkOut` for `max_nights` and `/dates/3/checkIn` for `too_far_ahead`, 3 being the date's index in `dates`.",
  stay_in_past:
    "Check-in is already past: in the hotel's time zone (`timeZone`), or, on a search, everywhere on Earth (`timeZone` is then `null`). Ask the user for new dates. An offers call doesn't answer it: a hotel whose check-in has passed is in that date's `unavailable`, with the reason `stay_in_past`.",
  offer_unavailable:
    "The offer can no longer be ordered: it sold out (`sold_out`) or was refused (`refused`). Offers like it may be gone too: get offers again, or search again, and let the user choose again.",
  currency_unavailable:
    "Prices in the currency asked for (`currency`) aren't available yet. Tell the user, and ask whether to see USD prices.",
  rate_limited:
    "Too many calls of one kind, in a minute or in the day; `rateLimit` names the [rate limit](#rate-limits) that was hit. Retry after `retryAfterSeconds`.",
  ordering_paused:
    "Ordering is paused for now; from an eSIM search, or at one item (`pointer`), eSIMs alone aren't on sale. Hotel search and offers still work, and an order already made can still be read. Retry after `retryAfterSeconds`.",
  service_unavailable:
    "Fortrip, or a service it depends on, couldn't answer this time; the call may or may not have taken effect. Sending the same call again is safe ([retries](/api#retries)): wait `retryAfterSeconds` when it is given. After `pay_order`, read the order first.",
  client_outdated:
    "This version of the Fortrip CLI is too old for the service. `message` says so and gives the command that updates it. Only the CLI gets this, on its HTTP calls and through `fortrip mcp`.",
  internal: "An unexpected error. The `requestId` helps support find it.",
};

const MEANINGS_ZH: Record<ErrorCode, string> = {
  invalid_request: "请求字段、层级或字段组合有误。检查 `pointer`。酒店拒绝住客姓名时，请核对证件，勿编造姓名。",
  cursor_invalid: "游标过期、无效或属于其他请求或用户。从第一页重新查询。",
  unauthenticated: "凭证缺失或失效。检查 API key 是否启用，使用 OAuth 时重新授权。",
  not_found: "记录不存在或属于其他账户。请核对 ID 及当前身份。路径参数对应 404，请求体参数对应 422。",
  offer_changed: "价格或条款已变化，未下单。展示 `changes` 并重新确认。没有新报价时重新搜索。比价申请遇到此错误时也未开始核查。",
  offer_already_ordered: "报价已用于其他订单。有订单号时先查单，再次预订需重新获取报价。",
  cancellation_changed: "状态变了或罚金超过已同意的上限，本次未取消。按 `cancel` 重新展示状态、罚金和退款，取得同意后再发起。若有 `blockedBy`，请先处理限制。",
  order_not_cancellable: "当前无法取消。查看 `cancel.blockedBy`。确认、取消或支付处理中可稍后查单。其他情况见[取消条件](/payments#cancel-state)。",
  order_not_payable: "订单已不在待支付状态，或为商户授信订单。本次未扣款。",
  esim_not_active: "这个 eSIM（`itemId`）现在做不了这件事，没有任何改动。`state` 说明它的状态：`ready` 要先安装；`paused` 要先恢复才能加流量；`used_up` 没有流量可以暂停；`expired` 或 `cancelled` 需要买新的。",
  payment_in_progress: "支付处理中。等待 `retryAfterSeconds` 指定的秒数后重新查单，期间不要再付款或提供旧链接。",
  payment_total_mismatch: "金额不符，本次未扣款。用 `details.total` 重新取得确认，再用该金额和原令牌付款。",
  payment_credential_invalid: "令牌的币种或金额限制不匹配，或已用于其他支付。检查订单的 `payment.tokenRequest.usageLimits`，重新申请令牌。",
  payment_declined: "银行拒付。查看 `declineCode`，请用户更换钱包里的付款方式，或在确认后使用订单当前的支付链接。",
  payment_action_required: "发卡行要求额外验证。用户确认后在订单当前的支付页面完成验证。",
  credit_unavailable: "商户授信余额不足或已暂停。未预订、未出账。查看 `reason` 和 `orderId`，必要时联系支持。",
  payment_method_unavailable: "此单无法用令牌支付，本次未扣款。检查 `reason`，待用户确认后使用订单当前的支付链接。",
  destination_ambiguous: "有多个同名地点。用户的话或这个地名的通常所指能说明是哪一个时，按 `placeId` 搜索它；否则展示 `candidates` 请用户选择。",
  destination_not_found: "地点名称或 ID 无匹配。若原因为 `not_a_locality`，可用返回的 `locality`，或按城镇周边搜索。",
  search_too_broad: "符合条件的酒店超过可定价上限。选择 `localities` 中的一个地区缩小范围。",
  stay_unsupported: "查报价时，一次调用里每个房间的入住人数和儿童年龄必须相同（`mixed_occupancy`），搜索没有这个要求。一次住宿最多 `max` 晚（`max_nights`），搜索也是如此：超过时，先问用户要不要拆成首尾相接的几次住宿，再分别查报价，它们可以放进同一个订单，一次付清。入住日在一年以后的还不能预订（`too_far_ahead`），搜索也是如此：`latestCheckIn` 是今天所有酒店中最晚能订的入住日，每过一天就多开放一天，很多酒店要更晚才开放。查报价时，`pointer` 在 `mixed_occupancy` 时是 `/rooms`，在 `max_nights` 时是 `/dates/3/checkOut`，在 `too_far_ahead` 时是 `/dates/3/checkIn`，其中 3 是该组日期在 `dates` 里的下标。",
  stay_in_past: "入住日已过：一般按酒店所在时区（`timeZone`）判断；搜索时则是全球各地都已过了这一天，此时 `timeZone` 为 `null`。请用户重新选择日期。查报价时不会返回此错误：入住日已过的酒店列在该组日期的 `unavailable` 里，原因为 `stay_in_past`。",
  offer_unavailable: "报价售罄或已失效。重新获取报价，请用户再选。",
  currency_unavailable: "暂时无法按指定币种报价。询问用户是否接受美元报价。",
  rate_limited: "本分钟或当天的调用次数已达上限。查看 `rateLimit`，等待 `retryAfterSeconds` 指定的秒数再试。",
  ordering_paused: "暂时无法下单；如果来自 eSIM 搜索，或 `pointer` 指向某一项，则只是 eSIM 暂时停售。仍可搜索酒店、查报价和查单。按指定时间稍后重试。",
  service_unavailable: "服务暂时没有响应，请求可能已生效。遵循[重试规则](/api#retries)，支付超时时先查单。",
  client_outdated: "CLI 或本地 MCP 桥接的版本过旧。按 `message` 给出的确切版本更新并重试。",
  internal: "发生意外错误。联系支持时请提供 `requestId`。",
};

/** Objects the schemas page describes, which a detail links to rather than spells out. */
const DESCRIBED: Array<[z.ZodType, string]> = [
  [offer, "[Offer](/schemas#offers)"],
  [localities, "[`coverage.localities`](/schemas#search-result)"],
  [center, "[`destination.center`](/schemas#search-result)"],
];

type Def = { type: string; innerType?: z.ZodType; shape?: Record<string, z.ZodType> };
const defOf = (schema: z.ZodType) => schema._zod.def as unknown as Def;

/** A field's schema less `.nullable()` and `.optional()`, and whether it can be null. */
function unwrapped(schema: z.ZodType): { inner: z.ZodType; nullable: boolean } {
  let inner = schema;
  let nullable = false;
  for (let def = defOf(inner); (def.type === "nullable" || def.type === "optional") && def.innerType; def = defOf(inner)) {
    nullable ||= def.type === "nullable";
    inner = def.innerType;
  }
  return { inner, nullable };
}

/** The fields of a code's `details`, a Markdown line each: `name`, then its
 *  shape, or a link to the object the schemas page describes. A union of
 *  objects is a line per branch. */
export function detailFields(schema: z.ZodType | null): string[] | null {
  if (!schema) return null;
  const json = toJsonSchema(schema, "output");
  const shape = defOf(schema).shape;
  if (!shape) {
    // A union: each known branch whole (one with a constant discriminator),
    // not the fallback that keeps a branch to come.
    return (json.anyOf ?? json.oneOf ?? [json])
      .filter((branch) => Object.values(branch.properties ?? {}).some((p) => p.const !== undefined))
      .map((branch) => `\`${shapeOf(branch)}\``);
  }
  return Object.entries(json.properties ?? {}).map(([name, prop]) => {
    const optional = json.required?.includes(name) ? "" : " (optional)";
    const field = shape[name];
    const { inner, nullable } = field ? unwrapped(field) : { inner: null, nullable: false };
    const described = DESCRIBED.find(([known]) => known === inner)?.[1];
    if (described) return `\`${name}\`${optional}: ${described}${nullable ? " or `null`" : ""}`;
    const items = prop.type === "array" && prop.items ? prop.items : null;
    return items
      ? `\`${name}[]\`${optional}: \`${fieldShape(items as JsonSchema)}\``
      : `\`${name}\`${optional}: \`${fieldShape(prop)}\``;
  });
}

/** One row per contract error code, in the contract's order. */
export const ERROR_ROWS: ErrorRow[] = (
  Object.keys(ERROR_CODES) as ErrorCode[]
).map((code) => ({
  code,
  status: ERROR_CODES[code].status.join(" / "),
  retryable: ERROR_CODES[code].retryable,
  details: detailFields(ERROR_DETAILS[code] as z.ZodType | null),
  meaning: MEANINGS[code],
  meaningZh: MEANINGS_ZH[code],
}));
