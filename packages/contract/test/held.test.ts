import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { z } from "zod";

import { strictOutput } from "../src/conventions/open.ts";
import { esimSearchResult, heldByOrder, hotelOffersResult, order, renderToolResult, searchResult, type ToolName } from "../src/index.ts";

/*
 * What an unpaid order of the user's holds: a coupon and points that no other
 * order can use until then. An assistant that isn't told reads "none", and an
 * order that comes to more than its offer has no reason.
 */

type Json = Record<string, any>;

const data = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/v1/${name}.json`, import.meta.url), "utf8")).data as Json;
const text = (tool: ToolName, value: unknown) => renderToolResult(tool, value);
const usd = (amount: string) => ({ amount, currency: "USD" });

const KYOTO = { orderId: "ord_KyotoHeld0000000000", reference: "FT-BTK8UDA9", until: "2026-12-10T11:20:00Z", coupon: "First stay 10%", points: 11925 };
const HOLDS = 'Unpaid order FT-BTK8UDA9 holds the coupon "First stay 10%" and 11,925 points until 2026-12-10 11:20 UTC, or until it is cancelled.';
/** The same while a payment of it is on its way: its time to pay may be over
 *  by then, and it can't be cancelled. */
const PAYING = { ...KYOTO, until: null };
const HOLDS_PAYING = 'Unpaid order FT-BTK8UDA9 holds the coupon "First stay 10%" and 11,925 points unless its payment, now on its way, fails.';
const UNREAD = "Not all of the user's coupons and points could be read just now: there may be more.";

const SEARCHES: [ToolName, z.ZodType, () => Json][] = [
  ["search_hotels", searchResult, () => data("search-shanghai-area")],
  ["get_hotel_offers", hotelOffersResult, () => data("offers-one-hotel-room-types")],
  ["search_esims", esimSearchResult, () => data("esim-search")],
];

function parsesBoth(schema: z.ZodType, value: unknown) {
  assert.deepEqual(schema.parse(value), value);
  assert.deepEqual(strictOutput(schema).parse(value), value);
}

describe("what an unpaid order holds", () => {
  it("is a coupon, points or both, never neither", () => {
    for (const held of [KYOTO, PAYING, { ...KYOTO, coupon: null }, { ...KYOTO, points: 0 }]) parsesBoth(heldByOrder, held);
    assert.equal(heldByOrder.safeParse({ ...KYOTO, coupon: null, points: 0 }).success, false);
  });

  for (const [tool, schema, answer] of SEARCHES) {
    // A search's prices are without every coupon and all points: only offers would count these.
    const without = (replaced: string, [them, are] = ["them", "they are"]) =>
      tool === "search_hotels"
        ? " Mention these to the user once, not at every search."
        : // A coupon for hotels never comes off an eSIM: nothing there says that it will.
          ` No price here has ${them} off${tool === "search_esims" ? ". Ordering only these eSIMs" : `, and until ${are} free again an order of these offers can't use ${them}. Ordering only these offers`} leaves ${replaced}.`;
    const UNCOUNTED = without("that order as it is");

    it(`${tool}: none, held and couldn't be read are three answers`, () => {
      const before = text(tool, answer());
      const said = (held: unknown) => text(tool, { ...answer(), held });
      for (const held of [[], [KYOTO], null]) parsesBoth(schema, { ...answer(), held });
      assert.equal(said([]), before);
      assert.equal(said([KYOTO]).split(`\n${HOLDS}${UNCOUNTED}`).length, 2, said([KYOTO]));
      // With none known of, there is nothing to mention to the user.
      assert.equal(said(null).split(`\n${UNREAD}\n`).length, 2, said(null));
      assert.doesNotMatch(before, /Unpaid order|could be read/);
      // One that can't be read costs the answer nothing.
      for (const bad of [{}, [{ ...KYOTO, until: "soon" }], [{ ...KYOTO, coupon: null, points: 0 }], "FT-BTK8UDA9"]) assert.equal(said(bad), before);
    });

    it(`${tool}: a payment on its way gives neither a time nor a cancellation to wait for`, () => {
      const value = { ...answer(), held: [PAYING] };
      parsesBoth(schema, value);
      for (const surface of ["mcp", "cli"] as const) {
        const rendered = renderToolResult(tool, value, surface);
        assert.equal(rendered.split(`\n${HOLDS_PAYING}${UNCOUNTED}`).length, 2, rendered);
      }
    });

    it(`${tool}: one coupon or one point is "it"`, () => {
      const says = (h: Json, what: string, [them, are]: [string, string]) => {
        const rendered = text(tool, { ...answer(), held: [{ ...KYOTO, ...h }] });
        const line = `\nUnpaid order FT-BTK8UDA9 holds ${what} until 2026-12-10 11:20 UTC, or until it is cancelled.${without("that order as it is", [them, are])}\n`;
        assert.ok(rendered.includes(line), rendered);
      };
      says({ points: 0 }, 'the coupon "First stay 10%"', ["it", "it is"]);
      says({ coupon: null, points: 1 }, "1 point", ["it", "it is"]);
      says({ coupon: null }, "11,925 points", ["them", "they are"]);
      says({ points: 1 }, 'the coupon "First stay 10%" and 1 point', ["them", "they are"]);
    });

    it(`${tool}: each of several orders says its own`, () => {
      const rendered = text(tool, { ...answer(), held: [{ ...KYOTO, points: 0 }, { ...KYOTO, reference: "FT-7KQ2MX9P", until: "2026-12-10T12:05:00Z", coupon: null, points: 1 }] });
      assert.ok(
        rendered.includes(
          '\nUnpaid order FT-BTK8UDA9 holds the coupon "First stay 10%" until 2026-12-10 11:20 UTC, or until it is cancelled. Unpaid order FT-7KQ2MX9P holds 1 point until 2026-12-10 12:05 UTC, or until it is cancelled.' + without("those orders as they are"),
        ),
        rendered,
      );
    });
  }

  it("a coupon for one booking says which", () => {
    const held = [{ ...KYOTO, coupon: "Price match", onlyFor: "Deluxe King, Jan 19-21", points: 0 }];
    assert.match(text("search_esims", { addsTo: null, offers: [], held }), /\nUnpaid order FT-BTK8UDA9 holds the discount "Price match" \(only for "Deluxe King, Jan 19-21"\) until 2026-12-10 11:20 UTC, or until it is cancelled\./);
  });

  // Free again, it still comes off no other booking: a user who cancels for it loses that order and gains nothing.
  it("offers don't say that an order of them could use a coupon for one booking once it is free", () => {
    const matched = { ...KYOTO, coupon: "Price match", onlyFor: "Deluxe King, Jan 19-21", points: 0 };
    const said = (...held: Json[]) => {
      const answer = { ...data("offers-one-hotel-room-types"), held };
      parsesBoth(hotelOffersResult, answer);
      return text("get_hotel_offers", answer).split("\n").find((l) => l.startsWith("Unpaid order "))!.replace(/^.*or until it is cancelled\. /, "");
    };
    assert.equal(said(matched), "No price here has it off. Ordering only these offers leaves that order as it is.");
    assert.equal(said({ ...matched, points: 500 }), "No price here has them off. Ordering only these offers leaves that order as it is.");
    // Beside one that any order can use, in either place.
    const other = { ...KYOTO, reference: "FT-7KQ2MX9P" };
    for (const both of [[matched, other], [other, matched]]) assert.equal(said(...both), "No price here has them off. Ordering only these offers leaves those orders as they are.");
    for (const onlyFor of [null, undefined]) assert.match(said({ ...matched, onlyFor }), /^No price here has it off, and until it is free again an order of these offers can't use it\. /);
  });

  it("an eSIM search that found none says it too", () => {
    assert.match(text("search_esims", { addsTo: null, offers: [], held: [KYOTO] }), /\nUnpaid order FT-BTK8UDA9 holds /);
  });
});

describe("an order that came to more than its offer", () => {
  const MORE = "That is USD 209.25 more than the USD 645.00 this order would have come to with the coupon and points its offers showed.";

  it("says by how much, and which order holds what, under its total", () => {
    const o = data("order-points-held");
    parsesBoth(order, o);
    assert.ok(
      text("create_order", o).includes(`\nTotal: USD 854.25 · payment unpaid\n${MORE} ${HOLDS} Even then this total stays until the user adds them on this order's payment page. Tell the user.\n`),
      text("create_order", o),
    );
    // One thing held is "it".
    const [held] = o.moreThanOffered.held;
    const alone = (h: Json) => text("create_order", { ...o, moreThanOffered: { ...o.moreThanOffered, held: [h] } });
    for (const h of [{ ...held, points: 0 }, { ...held, coupon: null, points: 1 }]) assert.match(alone(h), /, or until it is cancelled\. Even then this total stays until the user adds it on this order's payment page\. Tell the user\.$/m);
    assert.ok(text("create_order", { ...o, moreThanOffered: { ...o.moreThanOffered, held: [PAYING] } }).includes(`\n${MORE} ${HOLDS_PAYING} Even then this total stays until the user adds them on this order's payment page. Tell the user.\n`));
    // What took it is not held any more: it says no more than it knows.
    for (const held of [[], null]) assert.ok(text("create_order", { ...o, moreThanOffered: { ...o.moreThanOffered, held } }).includes(`\n${MORE} Tell the user.\n`), String(held));
    const { moreThanOffered: _gone, ...without } = o;
    assert.doesNotMatch(text("create_order", without), /more than the/);
    for (const bad of [null, {}, { by: usd("209.25") }]) assert.equal(text("create_order", { ...o, moreThanOffered: bad }), text("create_order", without));
  });

  // Each offer was shown with the coupon and all points to itself: no offer showed what the order of two would have come to.
  it("of several offers, never says that an offer showed what the whole order would have come to", () => {
    const o = data("order-points");
    assert.equal(o.items.length, 2);
    o.moreThanOffered = { by: usd("209.25"), offered: usd("455.75"), held: [] };
    parsesBoth(order, o);
    assert.match(
      text("create_order", o),
      /^That is USD 209\.25 more than the USD 455\.75 this order would have come to with the coupon and points its offers showed\. Tell the user\.$/m,
    );
  });
});
