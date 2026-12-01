// Reads the output of `next build`, which the package's test script runs first.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CANCEL_BLOCKERS,
  FAILURE_REASONS,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  SUPPORT_EMAIL,
} from "@fortrip/agent-contract";

import { fact } from "../components/fact.tsx";
import {
  CANCEL_BLOCKER_DOCS,
  FAILURE_REASON_DOCS,
  ORDER_STATUS_DOCS,
  PAYMENT_STATUS_DOCS,
} from "../lib/prose/order-statuses.ts";
import { pageHtml, pageText } from "./built-page.ts";

describe("order and payment guide", () => {
  it("describes exactly the contract's order and payment statuses, in its order", () => {
    assert.deepEqual(Object.keys(ORDER_STATUS_DOCS), [...ORDER_STATUSES]);
    assert.deepEqual(Object.keys(PAYMENT_STATUS_DOCS), [...PAYMENT_STATUSES]);
  });

  it("renders every status as a row of its table", () => {
    const html = pageHtml("/payments");
    for (const status of [...ORDER_STATUSES, ...PAYMENT_STATUSES]) {
      assert.ok(html.includes(`<td><code>${status}</code></td>`), status);
    }
  });

  it("has no WeChat Pay code section, and leaves the token's conditions to payment.tokenRequest", () => {
    const text = pageText("/payments");
    assert.doesNotMatch(text, /The WeChat Pay code|qrData/);
    assert.ok(!text.includes(`$${fact("LIMITS.tokenPaymentMaxUsd")}`));
    assert.match(text, /A token can pay only while the order's payment\.tokenRequest is set; that field says when it is null/);
  });

  it("says the payment page, not the agent, offers Alipay and WeChat Pay", () => {
    const text = pageText("/payments");
    assert.match(text, /A USD order: a card, through Stripe Checkout, or Alipay or WeChat Pay\./);
    assert.match(text, /An agent doesn't open or choose any of these: it gives the link, and the user pays\./);
    assert.match(text, /answers payment_method_unavailable with reason payment_open_on_page/);
  });

  it("tells cancel from close, and describes exactly the contract's cancel blockers and failure reasons", () => {
    assert.deepEqual(Object.keys(CANCEL_BLOCKER_DOCS), [...CANCEL_BLOCKERS]);
    assert.deepEqual(Object.keys(FAILURE_REASON_DOCS), [...FAILURE_REASONS]);
    const html = pageHtml("/payments");
    for (const value of [...CANCEL_BLOCKERS, ...FAILURE_REASONS]) {
      assert.ok(html.includes(`<td><code>${value}</code></td>`), value);
    }
    const text = pageText("/payments");
    assert.match(text, /Send exactly one of maximumPenalty and close\. Nothing is ever cancelled or closed by the other mode/);
    assert.match(text, /close on an order paid meanwhile, answers order_not_cancellable with the order's cancel as it is now/);
    // A payment under way is one of order_not_cancellable's blockers: payment_in_progress is pay_order's.
    assert.match(text, /While a payment of the order is under way, its cancel reads blockedBy: "payment_in_progress", and closing answers order_not_cancellable with it: read the order again shortly\./);
    assert.doesNotMatch(pageHtml("/payments"), /href="\/errors#code-payment_in_progress"/);
    assert.match(pageText("/zh/payments"), /关闭会返回 order_not_cancellable 并附上它/);
    // Any unpaid order can be closed, one started on the Fortrip website too.
    assert.match(text, /An unpaid order, wherever it was made\./);
    assert.doesNotMatch(text, /made through the API/);
    assert.match(pageText("/zh/payments"), /未付款的订单，无论在哪里创建。/);
    assert.doesNotMatch(pageText("/zh/payments"), /通过 API 创建的未付款订单/);
    assert.match(text, /Exactly one of action and blockedBy is set\./);
    assert.match(text, /A cancelled order's cancelled holds what the cancellation kept and returned: \{ at, penalty, refund \}/);
    // A failed order never reads failure: null (the contract refuses it).
    assert.match(text, /Every failed order has failure: a reason that isn't on record is unknown\. On any other order failure is null\./);
    // The blockers that changed meaning say their one situation.
    assert.match(CANCEL_BLOCKER_DOCS.cancellation_not_allowed, /takes no cancellation for this order at all, even one that keeps the whole total/);
    // A non-refundable rate may read either: the order's cancel says which.
    assert.match(text, /A non-refundable rate may read this, when the hotel takes no cancellation of the rate, or action: "cancel" with a penalty equal to the total: the order's cancel says which\./);
    assert.doesNotMatch(text, /is not this: it reads/);
    assert.match(CANCEL_BLOCKER_DOCS.expired, /its time to pay ran out/);
    assert.match(CANCEL_BLOCKER_DOCS.closed, /closed at the caller's request/);
  });

  it("shows the offer_changed details and says to order the new offer, and what happens to the data sent", () => {
    const text = pageText("/payments");
    assert.match(text, /"worse": (true|false)/);
    assert.match(text, /order details\.offer\.offerId; there is no need to fetch offers again/);
    assert.match(text, /go to the hotel to make the booking/);
    assert.match(text, /emails the booking confirmation to the contact/);
    assert.match(pageHtml("/payments"), /href="https:\/\/fortrip\.ai\/privacy"/);
  });

  // A real name the hotel's system refuses is support's to resolve: never a name to alter.
  it("says what to do when a guest's real name is refused: support, and the name as it is", () => {
    const text = pageText("/payments");
    assert.match(
      text,
      /A guest name that the hotel's booking system would refuse answers invalid_request with a pointer to the name, before any order is made\. If the name is the guest's real one, as on their passport, don't alter it to get past the check: the stay is booked under that name\. The user emails support@fortrip\.ai instead\./,
    );
  });

  it("names any promotion code and its discount among what to confirm before payment", () => {
    assert.match(pageText("/payments"), /the total and its currency, and any promotion code and its discount;/);
    assert.match(pageText("/zh/payments"), /总价及币种，以及订单使用的优惠码和它抵扣的金额（如有）；/);
  });

  it("says to pay one way only", () => {
    assert.match(pageText("/payments"), /Pay one way only/);
  });

  it("covers after payment: confirmation number, manageUrl, support, and the operations' pages", () => {
    const text = pageText("/payments");
    assert.ok(text.includes("confirmationNumber"));
    assert.ok(text.includes("manageUrl"));
    assert.ok(text.includes(SUPPORT_EMAIL));
    const html = pageHtml("/payments");
    for (const href of ["/reference/cancel_order", "/reference/get_order"]) {
      assert.ok(html.includes(`href="${href}"`), href);
    }
  });
});
