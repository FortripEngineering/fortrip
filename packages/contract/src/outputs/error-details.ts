import { z } from "zod";

import { itemId, offerId, orderId, orderReference, placeId } from "../conventions/ids.ts";
import {
  openEnum,
  openObject,
  openUnion,
  type OpenFallback,
} from "../conventions/open.ts";
import { localDate } from "../conventions/time.ts";
import { ERROR_CODES, type ErrorCode } from "../errors.ts";
import { ESIM_STATES } from "./esim.ts";
import { offer } from "./offer.ts";
import { money } from "../conventions/money.ts";
import {
  CREDENTIAL_INVALID_REASONS,
  CREDIT_UNAVAILABLE_REASONS,
  ORDER_STATUSES,
  offerChange,
  orderCancel,
  PAYMENT_METHOD_UNAVAILABLE_REASONS,
} from "./order.ts";
import { center, place, placeRef } from "./place.ts";
import { localities } from "./search.ts";

/*
 * The error envelope and each code's `details` (spec §11). A code whose row
 * shows "–" carries no `details` (null here).
 */

const count = z.number().int();

export const ERROR_DETAILS = {
  invalid_request: openObject({
    issues: z.array(openObject({ pointer: z.string(), message: z.string() })),
  }),
  cursor_invalid: openObject({
    reason: openEnum(["expired", "mismatch", "malformed"]),
  }),
  unauthenticated: null,
  not_found: null,
  offer_changed: openObject({
    offerId: offerId.describe("The item's offer that changed."),
    changes: z.array(offerChange).min(1),
    offer: offer.nullable().describe("The hotel offer as it is now; null for another category: search again."),
  }),
  offer_already_ordered: openObject({
    orderId: orderId.nullable().describe("The user's order that has the offer; null when it is another account's."),
    reference: orderReference.nullable(),
  }),
  cancellation_changed: openObject({
    orderId,
    status: openEnum(ORDER_STATUSES),
    cancel: orderCancel.describe(
      "The cancel asked for as it is now (the listed items' together, or the order's), with the penalty a cancellation now keeps and the refund it returns.",
    ),
    items: z
      .array(openObject({ itemId, cancel: orderCancel }))
      .describe("The items the cancel covers, each with its own cancel as it is now; empty when it covers the whole order."),
  }),
  order_not_cancellable: openObject({
    orderId,
    status: openEnum(ORDER_STATUSES),
    cancel: orderCancel.describe(
      "The cancel asked for as it is now (the listed items' together, or the order's): blockedBy says what blocks it.",
    ),
    items: z
      .array(openObject({ itemId, cancel: orderCancel }))
      .describe(
        "The items the cancel listed, or without items each item still standing, each with its own cancel; empty for an unpaid order.",
      ),
  }).refine((d) => d.cancel.blockedBy !== null, {
    error: "order_not_cancellable comes with a blocker: cancel.blockedBy is never null",
  }),
  order_not_payable: openObject({ orderId, status: openEnum(ORDER_STATUSES) }),
  esim_not_active: openObject({ itemId, state: openEnum(ESIM_STATES).describe("Where the eSIM stands.") }),
  payment_in_progress: openObject({ orderId }),
  payment_total_mismatch: openObject({
    orderId,
    total: money.describe("The order's total, which the total sent did not equal; it has not changed."),
  }),
  payment_credential_invalid: openObject({
    orderId,
    reason: openEnum(CREDENTIAL_INVALID_REASONS),
  }),
  payment_declined: openObject({ orderId, declineCode: z.string().nullable() }),
  payment_action_required: openObject({ orderId }),
  payment_method_unavailable: openObject({
    orderId,
    reason: openEnum(PAYMENT_METHOD_UNAVAILABLE_REASONS),
  }),
  credit_unavailable: openObject({
    orderId: orderId
      .nullable()
      .describe(
        "null when the order was refused before any was made; otherwise the order made and closed unbilled when the credit ran out at the last step.",
      ),
    reason: openEnum(CREDIT_UNAVAILABLE_REASONS).describe(
      "limit_reached: the credit available is less than the order's total. account_suspended: the credit line takes no new order.",
    ),
    available: money.describe("The credit available now."),
  }),
  destination_ambiguous: openObject({
    name: z.string(),
    countryCode: z.string(),
    candidates: z.array(
      openObject({
        ...place.shape,
        hotels: openObject({
          radiusMeters: z
            .number()
            .nullable()
            .describe(
              "The radius of the circle around the place that count covers, in meters; null when count covers the place's whole area.",
            ),
          count,
        }),
      }),
    ),
    candidatesTotal: count,
    nameAsText: count.nullable(),
  }),
  destination_not_found: openUnion("reason", [
    openObject({
      reason: z.literal("no_match"),
      name: z.string(),
      countryCode: z.string(),
      nameAsText: count.nullable(),
    }),
    openObject({ reason: z.literal("unknown_id"), placeId }),
    openObject({
      reason: z.literal("not_a_locality"),
      placeId,
      locality: placeRef.nullable(),
      localityTotal: count.nullable(),
    }),
  ]),
  search_too_broad: openObject({
    matched: count,
    poolLimit: count,
    localities,
    /** The searched area's center, as a search echoes it; null for text only. */
    center: center.nullable(),
  }),
  stay_unsupported: openUnion("reason", [
    openObject({ reason: z.literal("mixed_occupancy") }),
    openObject({ reason: z.literal("max_nights"), max: count }),
    /** The latest check-in any hotel takes today; many open their dates later. */
    openObject({ reason: z.literal("too_far_ahead"), latestCheckIn: localDate }),
  ]),
  stay_in_past: openObject({
    checkIn: localDate,
    timeZone: z.string().nullable(),
  }),
  offer_unavailable: openObject({
    offerId,
    reason: openEnum(["sold_out", "refused"]),
  }),
  currency_unavailable: openObject({ currency: z.string() }),
  rate_limited: openObject({
    rateLimit: openEnum([
      "hotels_search",
      "esims_search",
      "esims_manage",
      "hotels_offers",
      "hotels_read",
      "orders_read",
      "orders_create",
      "orders_cancel",
      "orders_pay",
      "price_match",
      "price_watch",
      "account",
    ]).describe("Which rate limit was hit, by the kind of call it counts."),
  }),
  ordering_paused: null,
  service_unavailable: null,
  client_outdated: null,
  internal: null,
} satisfies Readonly<Record<ErrorCode, z.ZodType | null>>;

type Details = typeof ERROR_DETAILS;

/** The error body of a known code; `details` typed by the code. */
export type ErrorBody<C extends ErrorCode> = {
  code: C;
  message: string;
  pointer?: string;
  retryable: boolean;
  retryAfterSeconds?: number;
  requestId: string;
} & (Details[C] extends z.ZodType ? { details: z.output<Details[C]> } : unknown);

/** Any known code's error body; narrows by `code`. */
export type KnownErrorBody = { [C in ErrorCode]: ErrorBody<C> }[ErrorCode];

export type ErrorEnvelope = { error: KnownErrorBody | OpenFallback<"code"> };

/**
 * `{ error: { code, message, pointer?, retryable, retryAfterSeconds?, details,
 * requestId } }`, picked by `code`: a known code whose §11 row lists details
 * carries them, parsed as that code's; one whose row shows "–" has none. An
 * unknown code falls back.
 */
export const errorEnvelope = openObject({
  error: openUnion(
    "code",
    (Object.keys(ERROR_CODES) as ErrorCode[]).map((code) => {
      const details: z.ZodType | null = ERROR_DETAILS[code];
      return openObject({
        code: z.literal(code),
        message: z.string(),
        pointer: z
          .string()
          .optional()
          .describe("A JSON Pointer to the one field of the request the error is about, when there is one."),
        retryable: z.boolean(),
        retryAfterSeconds: z.number().int().optional(),
        ...(details ? { details } : {}),
        requestId: z.string(),
      });
    }),
  ),
}) as unknown as z.ZodType<ErrorEnvelope>;
