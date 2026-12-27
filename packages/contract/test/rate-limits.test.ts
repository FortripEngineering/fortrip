import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { strictOutput } from "../src/conventions/open.ts";
import { ERROR_DETAILS } from "../src/outputs/error-details.ts";
import { RATE_LIMITS } from "../src/rate-limits.ts";
import { renderError } from "../src/render/index.ts";

describe("rate limits", () => {
  it("states every limit, each named by its category and what it counts", () => {
    for (const name of Object.keys(RATE_LIMITS)) assert.match(name, /^(?:hotels|esims|orders)_[a-z]+$|^price_(?:match|watch)$|^account$/, name);
    assert.deepEqual(RATE_LIMITS, {
      hotels_search: { limit: 30, windowSeconds: 60 },
      esims_search: { limit: 30, windowSeconds: 60 },
      esims_manage: { limit: 10, windowSeconds: 60 },
      hotels_offers: { limit: 30, windowSeconds: 60 },
      hotels_read: { limit: 60, windowSeconds: 60 },
      orders_create: { limit: 20, windowSeconds: 60 },
      orders_read: { limit: 120, windowSeconds: 60 },
      orders_cancel: { limit: 10, windowSeconds: 60 },
      orders_pay: { limit: 10, windowSeconds: 60 },
      price_match: { limit: 60, windowSeconds: 60 },
      price_watch: { limit: 30, windowSeconds: 60 },
      account: { limit: 30, windowSeconds: 60 },
    });
  });

  // The names are kept by hand in three places: the limits, the error's
  // details and the words of its text.
  it("each limit is one a rate_limited error names, and has its words", () => {
    const names = Object.keys(RATE_LIMITS);
    const named = strictOutput(ERROR_DETAILS.rate_limited.shape.rateLimit) as unknown as { options: string[] };
    assert.deepEqual([...named.options].sort(), [...names].sort());
    for (const rateLimit of names) {
      const text = renderError(
        { error: { code: "rate_limited", message: "Too many requests.", retryable: true, requestId: "req_1", details: { rateLimit } } },
        429,
        "mcp",
      );
      // A name with no words is shown as it came, or as "not recognized".
      const counts = /^The limit reached counts (.+): wait, then retry once\.$/m.exec(text)?.[1];
      assert.ok(counts && counts !== rateLimit && !counts.includes("not recognized"), `${rateLimit}: ${text}`);
    }
  });

  it("a wait of hours is told to the user, not waited out", () => {
    const limited = (retryAfterSeconds: number) =>
      renderError(
        { error: { code: "rate_limited", message: "Too many requests.", retryable: true, retryAfterSeconds, requestId: "req_1", details: { rateLimit: "hotels_offers" } } },
        429,
        "mcp",
      );
    assert.match(limited(60), /: wait, then retry once\.$/m);
    const day = limited(43_200);
    assert.match(day, /: tell the user, and don't try again before then\.$/m);
    assert.doesNotMatch(day, /short time|retry once/);
  });
});
