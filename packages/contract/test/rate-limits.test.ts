import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { RATE_LIMITS } from "../src/rate-limits.ts";

describe("rate limits", () => {
  it("states the eight limits, each named by its category and what it counts", () => {
    for (const name of Object.keys(RATE_LIMITS)) assert.match(name, /^(?:hotels|orders)_[a-z]+$|^price_match$/, name);
    assert.deepEqual(RATE_LIMITS, {
      hotels_search: { limit: 10, windowSeconds: 60 },
      hotels_offers: { limit: 20, windowSeconds: 60 },
      hotels_read: { limit: 30, windowSeconds: 60 },
      orders_create: { limit: 20, windowSeconds: 60 },
      orders_read: { limit: 60, windowSeconds: 60 },
      orders_cancel: { limit: 10, windowSeconds: 60 },
      orders_pay: { limit: 10, windowSeconds: 60 },
      price_match: { limit: 60, windowSeconds: 60 },
    });
  });
});
