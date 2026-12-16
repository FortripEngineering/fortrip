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
    "No such hotel, offer, order or price match, or the order or price match belongs to another account. Sent as 404 when the path names what is missing, and as 422 when the request body does.",
  offer_changed:
    "The price or a term changed for `offerId`, and nothing was ordered. Show the user `changes`. If `offer` gives a new hotel offer, use it after the user agrees; otherwise search again ([how](/payments#offer-changed)). A price-match request answers it too, with the same details, when the offer's price changed since it was made: no check was started, so show the user `changes` and ask for the price match on `offer`.",
  offer_already_ordered:
    "The offer is in an order that is paid or being paid, or in another account's order. Read the order using `orderId` or `reference` when returned; both are null for another account's order. For another booking, search again and order a new offer.",
  cancellation_changed:
    "The order status changed since consent or the penalty now exceeds `maximumPenalty`. `status` gives the current order status. Nothing was cancelled. `cancel` is the order's `cancel` as it is now, with the new `penalty` and `refund`: show the status, penalty and refund, and ask again before sending the new status and penalty. No second read is needed. If something came to block the cancellation meanwhile, `cancel.blockedBy` says what, `penalty` and `refund` are `null`, and there is nothing to send. When the request listed `items`, `items` gives each of them with its `cancel` now: ask again with their penalties added up, and send the same `items`.",
  order_not_cancellable:
    "The cancel asked for can't be made now, and nothing changed. `cancel` is that cancel as it is now, the listed items' together or the order's ([what it shows](/payments#cancel-state)): its `blockedBy` says what blocks it. `status` is the order's status. A cancel blocked by `order_status` is blocked by a status: the order's, or its items' own when the order is `partial` or the cancel lists items. The order shows each item's status. Waiting helps while the status is `confirming` or `cancelling`, or the blocker is `payment_in_progress`. `service_ended`, `cancellation_not_allowed`, `cancellation_refused`, `terms_unknown` and `support_only` won't change: the user emails support. `items` gives the items the request listed, or without `items` each remaining item, with its cancellation terms. If some can be cancelled, ask the user again, then send their ids in `items` with the sum of their penalties.",
  order_not_payable:
    "`pay_order` on an order that isn't awaiting payment, or on a merchant order, which is billed to its credit line instead. `status` is the order's, never `awaiting_payment` on a guest's order. This call charged nothing.",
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
    `Several places carry the name. \`candidates\` lists up to ${LIMITS.candidatesShown} with their hotel counts, \`candidatesTotal\` how many there are, and \`nameAsText\` how many hotels match the name as text. Ask the user which one is meant, then search it by \`placeId\`.`,
  destination_not_found:
    "`no_match`: no place in the country carries the name. `unknown_id`: the `placeId` isn't known. `not_a_locality`: the place isn't a locality; `locality` is the one it belongs to, and searching the town itself with `place` gives a radius around it.",
  search_too_broad:
    'A price sort or price filter over an area or text with more matches than can be priced (`poolLimit`). Search one of the listed `localities` as `{ kind: "locality", placeId }`.',
  stay_unsupported:
    "Offers take one party per call, with every room the same (`mixed_occupancy`). A stay is at most `max` nights (`max_nights`), on search too: ask the user whether to split it into consecutive stays, each its own order.",
  stay_in_past:
    "Check-in is already past: in the hotel's time zone (`timeZone`), or, on a search, everywhere on Earth (`timeZone` is then `null`). Ask the user for new dates.",
  offer_unavailable:
    "The offer can no longer be ordered: it sold out (`sold_out`) or was refused (`refused`). Offers like it may be gone too: get offers again, or search again, and let the user choose again.",
  currency_unavailable:
    "Prices in the currency asked for (`currency`) aren't available yet. Tell the user, and ask whether to see USD prices.",
  rate_limited:
    "Too many calls of one kind in a minute; `rateLimit` names the [rate limit](#rate-limits) that was hit. Retry after `retryAfterSeconds`.",
  ordering_paused:
    "Ordering is paused for now. Search and offers still work, and an order already made can still be read. Retry after `retryAfterSeconds`.",
  service_unavailable:
    "Fortrip, or a service it depends on, couldn't answer this time; the call may or may not have taken effect. Sending the same call again is safe ([retries](/api#retries)): wait `retryAfterSeconds` when it is given. After `pay_order`, read the order first.",
  client_outdated:
    "The Fortrip CLI that sent the call is a major version behind the service. `message` says so and gives the command that updates it. Only the CLI gets this, on its HTTP calls and through `fortrip mcp`.",
  internal: "An unexpected error. The `requestId` helps support find it.",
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
}));
