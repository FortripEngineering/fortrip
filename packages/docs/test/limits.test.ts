import assert from "node:assert/strict";
import { test } from "node:test";

import { LIMITS, RATE_LIMITS } from "@fortrip/agent-contract";

import { limitRows, rateLimitRows } from "../lib/reference/limits.ts";

test("the limits table reads every limit the contract defines", () => {
  const read = new Set<string>();
  const watched = new Proxy(LIMITS, {
    get(limits, key: keyof typeof LIMITS) {
      read.add(key);
      return limits[key];
    },
  });
  limitRows(watched);
  assert.deepEqual(
    Object.keys(LIMITS).filter((key) => !read.has(key)),
    [],
    "a limit missing from the table",
  );
});

test("each limit row says what it limits and shows its value", () => {
  for (const [name, value, description] of limitRows(LIMITS)) {
    assert.ok(name && description, name);
    assert.match(value, /\d/, name);
    assert.doesNotMatch(name, /^[a-z]+[A-Z]/, `${name} is a label, not a key`);
  }
  const row = (name: string) => limitRows(LIMITS).find(([label]) => label === name);
  assert.equal(row("Nights per stay")?.[1], "15");
  assert.deepEqual(row("Stays per offers call"), ["Stays per offers call", "15", "Hotels times dates: each hotel on each date is one stay."]);
  assert.equal(row("Hotels per offers call")?.[1], "1–15");
  assert.equal(row("Dates per offers call")?.[1], "1–15");
  assert.equal(row("Offers per hotel on each date")?.[1], "1–30, default 15 for one date, 3 for several");
  assert.equal(row("Search radius")?.[1], "1–80,000 m, default 8,000 m");
  assert.equal(row("Token payment")?.[1], "up to $500");
  assert.equal(row("WeChat Pay code"), undefined);
  assert.equal(row("Time left to pay")?.[1], `${LIMITS.payCutoffMinutes} minutes`);
});

test("the rate limits are the contract's, one row per scope, per minute", () => {
  assert.deepEqual(
    rateLimitRows().map(({ scope, perMinute }) => [scope, perMinute]),
    Object.entries(RATE_LIMITS).map(([scope, { limit }]) => [scope, limit]),
  );
  assert.deepEqual(
    rateLimitRows().map(({ scope, perMinute }) => [scope, perMinute]),
    [
      ["hotels_search", 30],
      ["esims_search", 30],
      ["esims_manage", 10],
      ["hotels_offers", 30],
      ["hotels_read", 60],
      ["orders_create", 20],
      ["orders_read", 120],
      ["orders_cancel", 10],
      ["orders_pay", 10],
      ["price_match", 60],
      ["price_watch", 30],
      ["account", 30],
    ],
  );
  const operations = Object.fromEntries(
    rateLimitRows().map(({ scope, operations }) => [scope, operations]),
  );
  assert.deepEqual(operations.orders_read, ["get_order", "list_orders"]);
  assert.deepEqual(operations.orders_create, ["create_order"]);
  assert.deepEqual(operations.orders_cancel, ["cancel_order"]);
  assert.deepEqual(operations.orders_pay, ["pay_order"]);
  assert.deepEqual(operations.price_match, ["request_price_match", "get_price_match"]);
  assert.deepEqual(operations.price_watch, ["watch_price"]);
  assert.deepEqual(operations.account, ["manage_account"]);
});

test("every HTTP tool counts against exactly one scope", () => {
  const counted = rateLimitRows().flatMap((row) => row.operations);
  assert.equal(new Set(counted).size, counted.length);
  assert.deepEqual(
    [...counted].sort(),
    [
      "cancel_order",
      "create_order",
      "get_hotel",
      "get_hotel_offers",
      "get_order",
      "get_price_match",
      "list_orders",
      "manage_account",
      "manage_esim",
      "pay_order",
      "request_price_match",
      "search_esims",
      "search_hotels",
      "watch_price",
    ],
  );
});

test("the rate limits say nothing of what happens while the limiter is down", async () => {
  const { BLOCKS } = await import("../lib/markdown/components.ts");
  assert.doesNotMatch(JSON.stringify(BLOCKS.RateLimitsTable?.({})), /limiter|go through/i);
});
