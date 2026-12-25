import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CURRENCIES, type Currency } from "../src/index.ts";

describe("currency exports", () => {
  // `pnpm typecheck` fails if the entry point doesn't export the type.
  it("exports CURRENCIES and its type Currency", () => {
    const currencies: readonly Currency[] = CURRENCIES;
    assert.deepEqual(currencies, ["USD", "EUR", "GBP", "AUD", "CAD", "CHF", "SGD", "HKD", "TWD", "JPY", "KRW", "INR", "AED", "SAR", "CNY"]);
  });
});
