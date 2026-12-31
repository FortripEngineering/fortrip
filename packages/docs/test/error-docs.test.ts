import assert from "node:assert/strict";
import { test } from "node:test";

import { ERROR_CODES, ERROR_DETAILS, LIMITS } from "@fortrip/agent-contract";

import { RETRY_DOCS, RETRY_WAYS } from "../lib/prose/retries.ts";
import { detailFields, ERROR_ROWS } from "../lib/reference/error-docs.ts";

test("every contract error code has exactly one row, with its status and retry rule", () => {
  assert.deepEqual(
    ERROR_ROWS.map((row) => row.code),
    Object.keys(ERROR_CODES),
  );
  for (const row of ERROR_ROWS) {
    const spec = ERROR_CODES[row.code];
    assert.equal(row.status, spec.status.join(" / "), row.code);
    assert.equal(row.retryable, spec.retryable, row.code);
    assert.ok(row.meaning.length > 20, `${row.code} says when it happens`);
    assert.equal(
      row.details === null,
      ERROR_DETAILS[row.code] === null,
      `${row.code}: details`,
    );
  }
});

test("details are listed field by field, as the contract's shapes", () => {
  const details = (code: keyof typeof ERROR_CODES) =>
    ERROR_ROWS.find((row) => row.code === code)?.details;
  assert.deepEqual(details("cursor_invalid"), ['`reason`: `"expired" | "mismatch" | "malformed"`']);
  assert.deepEqual(details("payment_in_progress"), ["`orderId`: `string`"]);
  assert.deepEqual(details("stay_in_past"), ["`checkIn`: `string`", "`timeZone`: `string | null`"]);
  assert.deepEqual(details("payment_total_mismatch"), ["`orderId`: `string`", "`total`: `{ amount: string; currency: string }`"]);
  // A union lists each of its branches whole.
  assert.deepEqual(details("stay_unsupported"), ['`{ reason: "mixed_occupancy" }`', '`{ reason: "max_nights"; max: number }`', '`{ reason: "too_far_ahead"; latestCheckIn: string }`']);
  assert.equal(details("destination_not_found")?.length, 3);
  assert.match(details("destination_not_found")?.[2] ?? "", /^`\{ reason: "not_a_locality"; placeId: string; locality: \{ placeId: string; name: string; localName: string \| null \} \| null; localityTotal: number \| null \}`$/);
  // offer_changed: each change's fields, and the new offer linked to its schema.
  assert.deepEqual(details("offer_changed"), [
    "`offerId`: `string`",
    '`changes[]`: `{ field: "total" | "coupon" | "points" | "meals" | "cancellation" | "confirmation" | "payAtProperty"; previous; current; worse: boolean }`',
    "`offer`: [Offer](/schemas#offers) or `null`",
  ]);
  assert.deepEqual(details("offer_already_ordered"), ["`orderId`: `string | null`", "`reference`: `string | null`"]);
  // Objects the schemas page describes link there; other nested objects name their fields.
  assert.ok(details("search_too_broad")?.includes("`localities`: [`coverage.localities`](/schemas#search-result)"));
  assert.ok(details("search_too_broad")?.includes("`center`: [`destination.center`](/schemas#search-result) or `null`"));
  assert.match(details("destination_ambiguous")?.find((line) => line.startsWith("`candidates[]`")) ?? "", /\{ placeId; name; localName; .*; hotels \}/);
  assert.deepEqual(details("invalid_request"), ["`issues[]`: `{ pointer: string; message: string }`"]);
  // order_not_cancellable carries the order's cancel, by its fields' names.
  const ORDER_STATUS = '"awaiting_payment" | "expired" | "closed" | "confirming" | "confirmed" | "failed" | "cancelling" | "cancelled" | "needs_attention" | "partial"';
  assert.deepEqual(details("order_not_cancellable"), ["`orderId`: `string`", `\`status\`: \`${ORDER_STATUS}\``, "`cancel`: `{ blockedBy; penalty; refund; returnsCoupon; returnsPoints }`", "`items[]`: `{ itemId; cancel }`"]);
  // cancellation_changed carries it too: the penalty and the refund now.
  assert.deepEqual(details("cancellation_changed"), ["`orderId`: `string`", `\`status\`: \`${ORDER_STATUS}\``, "`cancel`: `{ blockedBy; penalty; refund; returnsCoupon; returnsPoints }`", "`items[]`: `{ itemId; cancel }`"]);
  // Every error of a payment names its order.
  assert.deepEqual(details("payment_method_unavailable"), [
    "`orderId`: `string`",
    '`reason`: `"token_not_offered" | "charge_refused"`',
  ]);
  assert.deepEqual(details("payment_action_required"), ["`orderId`: `string`"]);
  assert.deepEqual(details("payment_declined"), ["`orderId`: `string`", "`declineCode`: `string | null`"]);
  assert.equal(details("payment_credential_invalid")?.[0], "`orderId`: `string`");
  assert.equal(details("client_outdated"), null);
  for (const row of ERROR_ROWS) {
    for (const line of row.details ?? []) assert.doesNotMatch(line, /\bobject\b/, `${row.code}: ${line}`);
  }
  assert.equal(detailFields(null), null);
});

test("the meanings say what the contract and its guide say", () => {
  const meaning = (code: keyof typeof ERROR_CODES) =>
    ERROR_ROWS.find((row) => row.code === code)?.meaning ?? "";
  // Its details are `issues` alone: nothing of the `filterable` and `share` that 6.0 removed.
  assert.doesNotMatch(meaning("invalid_request"), /filterable|listedShare|`share`/);
  // The cancel asked for: the listed items' together, or the order's (error-details.ts).
  assert.match(meaning("order_not_cancellable"), /`cancel` is that cancel as it is now, the listed items' together or the order's/);
  // The service names the oldest CLI it takes; it isn't a matter of majors.
  assert.match(meaning("client_outdated"), /^This version of the Fortrip CLI is too old for the service\. `message` says so and gives the command that updates it\./);
  // An offers call can have several dates: a past one is told beside the others.
  assert.match(meaning("stay_in_past"), /An offers call doesn't answer it: a hotel whose check-in has passed is in that date's `unavailable`, with the reason `stay_in_past`\./);
  assert.match(meaning("stay_unsupported"), /On an offers call, `pointer` is `\/rooms` for `mixed_occupancy`, `\/dates\/3\/checkOut` for `max_nights` and `\/dates\/3\/checkIn` for `too_far_ahead`, 3 being the date's index in `dates`\./);
  assert.match(
    meaning("destination_ambiguous"),
    new RegExp(`lists up to ${LIMITS.candidatesShown} with`),
  );
  // Only an order paid or being paid, or another account's, answers it: an
  // unpaid order's offer sent again replaces the order, with no error.
  assert.match(meaning("offer_already_ordered"), /^The offer is in an order that is paid or being paid, or in another account's order\./);
  assert.doesNotMatch(meaning("offer_already_ordered"), /replace/);
  // No order_in_progress: an order still being confirmed answers cancel_order
  // with order_not_cancellable, and a repeated create_order its order.
  assert.deepEqual(ERROR_ROWS.filter((row) => row.code === ("order_in_progress" as string)), []);
  const createAgain = RETRY_DOCS.find((doc) => doc.tools.includes("create_order"))?.again ?? "";
  assert.doesNotMatch(createAgain, /order_in_progress/);
  assert.match(createAgain, / A call with the same details made while the first is still running answers the same order too\.$/);
  // Whether waiting helps after order_not_cancellable is its details' to say.
  const cancelAgain = RETRY_DOCS.find((doc) => doc.tools.includes("cancel_order"))?.again ?? "";
  assert.match(cancelAgain, / Whether waiting helps is in its details: an order whose `status` is `confirming` or `cancelling`, or whose `cancel\.blockedBy` is `payment_in_progress`, will change, so read the order again later; nothing else that blocks it passes by waiting\.$/);
  assert.match(meaning("order_not_cancellable"), /Waiting helps while the status is `confirming` or `cancelling`, or the blocker is `payment_in_progress`\./);
  assert.match(meaning("cancellation_changed"), /`cancel` is the cancel asked for as it is now, the listed items' together or the order's, with the new `penalty`, `refund`, `returnsCoupon` and `returnsPoints`: show the status, the penalty, the refund, the points that come back and what happens to the coupon, and ask again before sending the new status and penalty\. No second read is needed\./);
  // A price-match request on an offer whose price moved: offer_changed, as for an order.
  assert.match(meaning("offer_changed"), /A price-match request answers it too, with the same details, when the offer's price changed since it was made: no check was started, so show the user `changes` and ask for the price match on `offer`\.$/);
  assert.doesNotMatch(meaning("offer_unavailable"), /price|price-match/);
  assert.deepEqual(ERROR_ROWS.find((row) => row.code === "offer_unavailable")?.details, ["`offerId`: `string`", '`reason`: `"sold_out" | "refused"`']);
});

test("the pay cutoff comes from the contract", () => {
  const meaning = (code: keyof typeof ERROR_CODES) =>
    ERROR_ROWS.find((row) => row.code === code)?.meaning ?? "";
  // An order still awaiting payment, too close to its window's end, takes no
  // token: payment_method_unavailable, never order_not_payable.
  assert.ok(
    meaning("payment_method_unavailable").includes(`or its payment window closes within ${LIMITS.payCutoffMinutes} minutes) or`),
    meaning("payment_method_unavailable"),
  );
  assert.match(meaning("order_not_payable"), /`status` is the order's, never `awaiting_payment` on a guest's order\./);
  assert.doesNotMatch(meaning("order_not_payable"), /window/);
});

test("the retry advice places exactly the codes a retry can help, each once", () => {
  const placed = Object.values(RETRY_WAYS).flat();
  assert.equal(new Set(placed).size, placed.length);
  // A way with no code would print its advice with no code before it.
  for (const [way, codes] of Object.entries(RETRY_WAYS)) assert.ok(codes.length > 0, way);
  assert.deepEqual(
    [...placed].sort(),
    ERROR_ROWS.filter((row) => row.retryable).map((row) => row.code).sort(),
  );
});
