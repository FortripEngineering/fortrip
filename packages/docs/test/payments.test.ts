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
    // The payment link's way to pay says what the page offers.
    assert.match(text, /On a USD order, a card is entered on that page, in Stripe's form, and is held until the hotel confirms, then charged; Alipay and WeChat Pay continue to the provider/);
    assert.match(text, /The user chooses how to pay there: an agent doesn't open or choose a way to pay, it gives the link\./);
    assert.match(text, /If the user is paying on the page while an agent pays with a token, only one payment goes through; the other is released or refunded\./);
    assert.match(pageText("/zh/payments"), /如果用户在页面上付款的同时，智能体也在用令牌付款，只会有一笔付款成功，另一笔会被释放或退款。/);
  });

  it("cancels any order with one request, and describes exactly the contract's cancel blockers and failure reasons", () => {
    assert.deepEqual(Object.keys(CANCEL_BLOCKER_DOCS), [...CANCEL_BLOCKERS]);
    assert.deepEqual(Object.keys(FAILURE_REASON_DOCS), [...FAILURE_REASONS]);
    const html = pageHtml("/payments");
    for (const value of [...CANCEL_BLOCKERS, ...FAILURE_REASONS]) {
      assert.ok(html.includes(`<td><code>${value}</code></td>`), value);
    }
    const text = pageText("/payments");
    assert.match(text, /cancels any order, paid or not, with one request: the order, expectedStatus as shown to the user \(--expected-status on the CLI\), and maximumPenalty, the penalty the user agreed to/);
    assert.match(text, /An order that can't be cancelled now answers order_not_cancellable with its status and its cancel, and nothing changes\./);
    // One mode: no page names the other.
    for (const page of ["/payments", "/zh/payments", "/api-quickstart", "/zh/api-quickstart", "/faq", "/zh/faq"]) {
      assert.doesNotMatch(pageText(page), /close: true|--close|cancel\.action|\baction: /, page);
    }
    // A payment under way is one of order_not_cancellable's blockers: payment_in_progress is pay_order's.
    assert.match(text, /While a payment of the order is under way, its cancel reads blockedBy: "payment_in_progress", and cancelling answers order_not_cancellable with it: read the order again shortly\./);
    assert.doesNotMatch(pageHtml("/payments"), /href="\/errors#code-payment_in_progress"/);
    assert.match(pageText("/zh/payments"), /取消会返回 order_not_cancellable 并附上它/);
    // Any unpaid order is cancelled for nothing, one started on the Fortrip website too.
    assert.match(text, /An unpaid order, wherever it was made, is cancelled for nothing: its cancel\.penalty is 0, nothing is charged, and the order is closed and can no longer be paid\./);
    assert.doesNotMatch(text, /made through the API/);
    assert.match(pageText("/zh/payments"), /未付款的订单，无论在哪里创建，取消时都不产生任何费用：它的 cancel\.penalty 为 0，不扣款，订单变为 closed ，之后不能再付款。/);
    assert.doesNotMatch(pageText("/zh/payments"), /通过 API 创建的未付款订单/);
    assert.match(text, /Every order says whether it can be cancelled now, in cancel: \{ blockedBy, penalty, refund \}\./);
    assert.match(text, /A cancelled order's cancelled holds what the cancellation kept and returned: \{ at, penalty, refund \}/);
    // A failed order never reads failure: null (the contract refuses it).
    assert.match(text, /Every failed order has failure: a reason that isn't on record is unknown\. On any other order failure is null\./);
    // The blockers that changed meaning say their one situation.
    assert.match(CANCEL_BLOCKER_DOCS.cancellation_not_allowed, /takes no cancellation for this order at all, even one that keeps the whole total/);
    // A non-refundable rate may read either: the order's cancel says which.
    assert.match(text, /A non-refundable rate may read this, when the hotel takes no cancellation of the rate, or blockedBy: null with a penalty equal to the total: the order's cancel says which\./);
    assert.doesNotMatch(text, /is not this: it reads/);
    // A blocker that only repeated the order's status is order_status: its row says each status's reason.
    for (const status of ["expired", "closed", "failed", "confirming", "cancelling", "cancelled", "needs_attention"]) {
      assert.ok(CANCEL_BLOCKER_DOCS.order_status.includes(`\`${status}\``), status);
    }
    assert.match(CANCEL_BLOCKER_DOCS.order_status, /^The order's `status` is why\./);
    // A higher penalty comes with the order's cancel as it is now: no second read.
    assert.match(text, /the answer is cancellation_changed and nothing is cancelled\. Show the user the returned status, cancel\.penalty and cancel\.refund and ask again\./);
    assert.match(pageText("/zh/payments"), /会返回 cancellation_changed ，不会取消任何东西。向用户展示返回的 status 、 cancel\.penalty 和 cancel\.refund ，再次取得同意。/);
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
