// Reads the output of `next build`, which the package's test script runs first.
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PAY_WAYS } from "@fortrip/agent-contract";

import { PAY_WAY_DOCS } from "../lib/prose/pay-ways.ts";
import { pageText } from "./built-page.ts";

describe("ways to pay", () => {
  it("documents exactly the contract's ways, in its order", () => {
    assert.deepEqual(Object.keys(PAY_WAY_DOCS), [...PAY_WAYS]);
  });

  it("says when each way charges", () => {
    assert.match(PAY_WAY_DOCS.stripe_shared_payment_token.charge, /held until all items have an outcome/);
    assert.match(PAY_WAY_DOCS.payment_link.charge, /at once/);
    assert.match(PAY_WAY_DOCS.payment_link.charge, /failed items refunded/);
    assert.match(PAY_WAY_DOCS.payment_link.charge, /Stripe/);
  });

  it("the pay input is named in the way it pays by, which the payments page shows", () => {
    assert.ok(PAY_WAY_DOCS.stripe_shared_payment_token.body.includes("`sharedPaymentToken`"));
    assert.ok(pageText("/payments").includes("with sharedPaymentToken and total, the order's total. A token pays one order only."));
  });

  it("distinguishes standard and merchant orders before payment examples", () => {
    assert.match(pageText("/"), /A merchant account's, made with its API key, book at once against its credit line/);
    assert.match(pageText("/payments"), /Confirm the stay, price and terms before that call/);
    assert.match(PAY_WAY_DOCS.payment_link.when, /non-null/);
  });

  it("the Link token way is for agents that can request one, and leaves its conditions to payment.tokenRequest", () => {
    const { when, body } = PAY_WAY_DOCS.stripe_shared_payment_token;
    assert.match(when, /^Only for agents that can request a shared payment token from the user's Stripe Link wallet/);
    assert.match(when, /while the order's `payment\.tokenRequest` is set; that field says when it is `null`/);
    assert.match(body, /`payment\.tokenRequest\.handler\.config\.business_profile` and `payment\.tokenRequest\.usageLimits`/);
    // The eligibility conditions are the field's (A8), not repeated here.
    assert.doesNotMatch(`${when} ${body}`, /requiresSignIn|negotiated price|tokens tried/);
    assert.doesNotMatch(body, /instruments|stripe_payment_token/);
  });
});
