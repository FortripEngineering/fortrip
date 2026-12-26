import {
  type CancelBlocker,
  type FailureReason,
  type OrderStatus,
  type PaymentStatus,
  SUPPORT_EMAIL,
} from "@fortrip/agent-contract";

const SUPPORT_LINK = `[${SUPPORT_EMAIL}](mailto:${SUPPORT_EMAIL})`;

/**
 * What each order status means, keyed by the contract's `OrderStatus`, so a
 * status the contract gains fails the typecheck until it is described.
 * Checked against the server's behaviour.
 */
export const ORDER_STATUS_DOCS: Record<OrderStatus, string> = {
  awaiting_payment:
    "Created and unpaid; nothing is charged. It can be paid until `payment.expiresAt`: by `payment.url`, or with a token while `payment.tokenRequest` is set.",
  expired:
    "Not paid: the time to pay ran out, and nothing was charged. It can't be paid any more: get offers again and order anew.",
  closed:
    "Not paid: the order was closed before its time to pay ran out, at the caller's request (`cancel_order` on an unpaid order) or by Fortrip, and nothing was charged. It can't be paid any more: get offers again and order anew.",
  confirming:
    "The amount is held or paid, and at least one item is still confirming.",
  confirmed:
    "Every item is confirmed. Read `payment.status` for the charge.",
  failed:
    "Every item failed. Each item's `failure.reason` says why.",
  cancelling:
    "At least one item is being cancelled.",
  cancelled:
    "Every item was cancelled. Each item's cancellation record shows its penalty and refund.",
  needs_attention: `Something needs a person to resolve, and Fortrip is looking into it. The user can email ${SUPPORT_LINK} with the order's \`reference\`.`,
  partial: "The items ended differently. Read each item's status.",
};

/**
 * What each payment status means, keyed by the contract's `PaymentStatus`.
 * Checked against the server's behaviour: a token is held, a card on the link
 * is held, a method on the payment page that can't be held is charged at
 * once, and a cancellation refunds what was paid less the penalty.
 */
export const PAYMENT_STATUS_DOCS: Record<PaymentStatus, string> = {
  unpaid: "Nothing is charged or held.",
  authorized:
    "The amount is held, not charged: a shared payment token, or a card on the payment link.",
  paid: "Charged.",
  released: "A hold was let go; nothing was charged.",
  refund_pending: "A refund is under way and hasn't completed yet.",
  refunded:
    "Refunded. Failed items are refunded in full; a cancelled item's refund is its paid share less its penalty. An item cancelled before the charge is never charged.",
};

const SUPPORT = `the user emails ${SUPPORT_LINK} with the order's \`reference\``;

/**
 * What each value of an order's `cancel.blockedBy` means and what to do,
 * keyed by the contract's `CancelBlocker`, so a value the contract gains or
 * renames fails the typecheck until it is described.
 */
export const CANCEL_BLOCKER_DOCS: Record<CancelBlocker, string> = {
  payment_in_progress: "A payment is under way: read the order again shortly. On a `confirming` order, a held payment is not charged yet while an item waits for its supplier, which can take up to one day; until the charge, only a confirmed item with no penalty can be cancelled. Read the order again when the user next asks. On a `needs_attention` order, the same holds while Fortrip looks into an item.",
  order_status: `The order's \`status\` is why. \`expired\` or \`closed\`: unpaid, so nothing is booked and there is nothing to cancel. \`failed\`: all items failed. \`confirming\`: paid or held, and an item is still confirming; read the order again later. A confirmed item's own \`cancel\` may already allow it. \`cancelling\`: a cancellation is already under way; read the order again later. \`cancelled\`: it is already cancelled, and each item records what that kept and returned. \`needs_attention\`: Fortrip is looking into it; for help, ${SUPPORT}. Another item's own \`cancel\` may already allow it. \`partial\`: the statuses of its items do not allow it; each item's \`cancel\` says its own. On an item's \`cancel\`, the item's own \`status\` is why; an unpaid order is closed whole, so each of its items has this blocker.`,
  service_started: `The service has begun and takes no cancellation from then on: an eSIM that has been on a phone. For help, ${SUPPORT}.`,
  service_ended: `The service has ended. For help, ${SUPPORT}.`,
  cancellation_not_allowed: `The item cannot be cancelled under its terms, as data added to an eSIM. A hotel rate that allows cancellation with no refund has \`blockedBy: null\` and a penalty equal to its total. For help, ${SUPPORT}.`,
  cancellation_refused: `The supplier refused a cancellation, and the item stands. For help, ${SUPPORT}.`,
  terms_unknown: `The cancellation terms are not on record. For help, ${SUPPORT}.`,
  support_only: `The booking stands, and it can't be cancelled here. To cancel it, ${SUPPORT}.`,
};

/**
 * What each value of a failed item's `failure.reason` means and what to do,
 * keyed by the contract's `FailureReason`.
 */
export const FAILURE_REASON_DOCS: Record<FailureReason, string> = {
  offer_unavailable:
    "The offer was no longer available when the item was ordered. Get offers again and let the user choose.",
  supplier_refused: `The supplier refused the item. For help, ${SUPPORT}.`,
  unknown: `The reason is not on record. To try again, get new offers; for help, ${SUPPORT}.`,
};
