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
    assert.match(text, /Every order can be paid by card, Apple Pay or Google Pay: [^.]*held while items confirm, then charged once for the confirmed items\. A CNY order can also be paid by Alipay or WeChat Pay/);
    assert.match(text, /Neither is shown when the stay ends too far ahead for the wallet to refund\./);
    assert.match(pageText("/zh/payments"), /人民币订单还可以用支付宝或微信支付/);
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
    assert.match(text, /For selected items of a paid order, send their IDs in items/);
    assert.match(text, /Close an unpaid order only once the user says they no longer want it: it is closed whole, with a zero penalty/);
    assert.match(text, /order_not_cancellable gives the current status and each remaining item's cancellation terms/);
    // One mode: no page names the other.
    for (const page of ["/payments", "/zh/payments", "/api-quickstart", "/zh/api-quickstart", "/faq", "/zh/faq"]) {
      assert.doesNotMatch(pageText(page), /close: true|--close|cancel\.action|\baction: /, page);
    }
    // A payment under way is one of order_not_cancellable's blockers: payment_in_progress is pay_order's.
    assert.match(text, /While a payment is under way, cancellation returns order_not_cancellable with the blocker payment_in_progress/);
    assert.doesNotMatch(pageHtml("/payments"), /href="\/errors#code-payment_in_progress"/);
    assert.match(pageText("/zh/payments"), /阻塞原因为 payment_in_progress/);
    assert.match(text, /The order and each item give cancel as \{ blockedBy, penalty, refund, returnsCoupon, returnsPoints \}/);
    assert.match(text, /its payment is only held, a confirmed item whose penalty is 0 can be cancelled: send its ID in items with expectedStatus: "confirming"/);
    assert.match(pageText("/zh/payments"), /已确认且罚金为 0 的项可以取消/);
    assert.match(text, /A cancelled item's cancelled records \{ at, penalty, refund, returnedPoints \}/);
    assert.match(text, /A failed item's failure.reason says why/);
    assert.match(text, /An eSIM can be cancelled for a full refund before installation/);
    assert.match(text, /then charges once for the confirmed items. Failed items cost nothing/);
    assert.match(CANCEL_BLOCKER_DOCS.service_started, /an eSIM that has been on a phone/);
    assert.match(CANCEL_BLOCKER_DOCS.cancellation_not_allowed, /data added to an eSIM/);
    // A blocker that only repeated the order's status is order_status: its row says each status's reason.
    for (const status of ["expired", "closed", "failed", "confirming", "cancelling", "cancelled", "needs_attention"]) {
      assert.ok(CANCEL_BLOCKER_DOCS.order_status.includes(`\`${status}\``), status);
    }
    assert.match(CANCEL_BLOCKER_DOCS.order_status, /^The order's `status` is why\./);
    // A higher penalty comes with the order's cancel as it is now: no second read.
    assert.match(text, /the answer is cancellation_changed and nothing is cancelled\. Show the current terms and ask again\./);
    assert.match(pageText("/zh/payments"), /会返回 cancellation_changed ，不会取消任何项。向用户展示当前条款并重新确认。/);
  });

  it("shows the offer_changed details and says to order the new offer, and what happens to the data sent", () => {
    const text = pageText("/payments");
    assert.match(text, /"worse": (true|false)/);
    assert.match(text, /error\.details\.offerId identifies the original offer that changed/);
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
