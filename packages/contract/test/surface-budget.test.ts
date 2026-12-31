import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { renderGuide } from "../src/guide.ts";
import { toolsFor } from "../src/tools.ts";
import { jsonSchemaOf } from "./output-schemas.ts";

/*
 * What a model reads of the hosted MCP server before its first call: every
 * tool's description and input schema, and the server instructions. The
 * product keeps it small (the fewest tools and the fewest words that say it
 * clearly), so a change that grows it has to say why.
 */

/**
 * Measured 2026-12-14 at 22,431 characters: 22,079 for this release, plus 352 for the two filter
 * descriptions 9.0.0-rc.1 added on main. Raised 2026-12-23 for watch_price, a new tool of 1,003
 * characters: 23,495. Raised 2026-12-24 for EUR, GBP, AUD and CAD, a currency on eSIM searches
 * and when to send one: 23,940. Raised 2026-12-25 for SGD and JPY, named wherever a currency is:
 * 24,082. Raised 2026-12-25 for CHF, HKD, TWD, KRW, INR, AED and SAR in each currency enum,
 * the list leaving the three `currency` descriptions: 24,159. Raised 2026-12-26 for manage_esim, a
 * new tool of 728 characters, and for adding data to an eSIM the user has, on search_esims: 25,194.
 * Raised 2026-12-27 for manage_account, a new tool of 605 characters: 25,738. Until then the user's coupons
 * were said only beside a search, and their invite link nowhere. Raised 2026-12-27 for note, which
 * says in full on each of the five tools that take it what to pass on: 28,672. Raised 2026-12-27 for
 * note on manage_account too, for what no other call would carry: 592 characters for the field, in
 * the words it has on the other five, and 341 for the tool's description, which says when to read what
 * the user's assistants did and noted, and where the user deletes it; redeem's lost 27: 29,578.
 * Lowered 2026-12-27 to 29,162: what the descriptions said twice is said once.
 * Raised 2026-12-29 for popularity, the order of a search that names none, for a budget being a filter
 * and not the cheapest first, and for rooms that differ being a call each: 29,365. Raised 2026-12-29
 * for whom to write to when something booked goes wrong, which was said only of a cancellation, and
 * for the iPhones that take no eSIM and how a phone says it takes one, on search_esims: 29,798.
 * Raised 2026-12-30 for minPerRoomNight, a price filter's lowest price, and for a price about an amount
 * being both limits: 30,398.
 * Raised 2026-12-31 to 30,632 for the dates list, the shared rooms and the per-date offer limit
 * on get_hotel_offers.
 * Raised 2026-12-31 to 30,745 for when to compare dates in one call and how its offers are sorted.
 * The ceiling is that, rounded up to the next 100.
 */
const CEILING = 30_800;

function surfaceSize(): number {
  const tools = toolsFor({ tokenPay: false }).reduce(
    (total, tool) => total + tool.description.length + JSON.stringify(jsonSchemaOf(tool.input)).length,
    0,
  );
  return tools + renderGuide("mcp", "main", { tokenPay: false }).length;
}

describe("the agent surface's size", () => {
  it(`keeps the hosted MCP surface within ${CEILING} characters`, () => {
    assert.ok(surfaceSize() <= CEILING, `${surfaceSize()} > ${CEILING}: raise CEILING only with a reason in the PR`);
  });
});
