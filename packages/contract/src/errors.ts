/** Every code the v1 error envelope can carry (spec §11). */
export type ErrorCode =
  | "invalid_request"
  | "cursor_invalid"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "offer_expired"
  | "offer_changed"
  | "offer_already_ordered"
  | "order_in_progress"
  | "cancellation_changed"
  | "order_not_cancellable"
  | "order_not_payable"
  | "payment_in_progress"
  | "payment_total_mismatch"
  | "payment_credential_invalid"
  | "payment_declined"
  | "payment_action_required"
  | "payment_method_unavailable"
  | "destination_ambiguous"
  | "destination_not_found"
  | "search_too_broad"
  | "stay_unsupported"
  | "stay_in_past"
  | "offer_unavailable"
  | "currency_unavailable"
  | "watch_limit_reached"
  | "email_required"
  | "no_offers"
  | "rate_limited"
  | "ordering_paused"
  | "service_unavailable"
  | "supplier_unavailable"
  | "client_outdated"
  | "internal";

/** The statuses `supplier_unavailable` is sent with (by its `details.outcome`:
 *  `SUPPLIER_OUTCOME_STATUS`). */
export const SUPPLIER_STATUSES = [503, 504] as const;

/** The HTTP statuses each code is sent with, and whether a retry can help.
 *  `not_found` is 404 when the path names what is missing and 422 when the
 *  request body does. */
export const ERROR_CODES: Readonly<
  Record<ErrorCode, { status: readonly number[]; retryable: boolean }>
> = {
  invalid_request: { status: [400], retryable: false },
  cursor_invalid: { status: [400], retryable: false },
  unauthenticated: { status: [401], retryable: false },
  forbidden: { status: [403], retryable: false },
  not_found: { status: [404, 422], retryable: false },
  offer_expired: { status: [409], retryable: false },
  offer_changed: { status: [409], retryable: false },
  offer_already_ordered: { status: [409], retryable: false },
  order_in_progress: { status: [409], retryable: true },
  cancellation_changed: { status: [409], retryable: false },
  order_not_cancellable: { status: [409], retryable: false },
  order_not_payable: { status: [409], retryable: false },
  payment_in_progress: { status: [409], retryable: true },
  payment_total_mismatch: { status: [409], retryable: false },
  payment_credential_invalid: { status: [422], retryable: false },
  payment_declined: { status: [402], retryable: false },
  payment_action_required: { status: [402], retryable: false },
  payment_method_unavailable: { status: [409], retryable: false },
  destination_ambiguous: { status: [422], retryable: false },
  destination_not_found: { status: [422], retryable: false },
  search_too_broad: { status: [422], retryable: false },
  stay_unsupported: { status: [422], retryable: false },
  stay_in_past: { status: [422], retryable: false },
  offer_unavailable: { status: [422], retryable: false },
  currency_unavailable: { status: [422], retryable: false },
  watch_limit_reached: { status: [409], retryable: false },
  email_required: { status: [422], retryable: false },
  no_offers: { status: [422], retryable: false },
  rate_limited: { status: [429], retryable: true },
  ordering_paused: { status: [503], retryable: true },
  service_unavailable: { status: [503], retryable: true },
  supplier_unavailable: { status: SUPPLIER_STATUSES, retryable: true },
  client_outdated: { status: [426], retryable: false },
  internal: { status: [500], retryable: false },
};
