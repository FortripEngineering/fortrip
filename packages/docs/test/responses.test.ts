import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { ERROR_CODES, type ErrorCode, errorEnvelope, LIMITS, meResult, order, orderList, priceMatch, strictOutput } from "@fortrip/agent-contract";

import { OPERATIONS } from "../lib/openapi/build.ts";
import {
  abridge,
  abridgedAnswer,
  CANCEL_ORDER_RESPONSES,
  CREATE_ORDER_RESPONSES,
  ERRORS,
  EXAMPLE_IDS,
  GET_ORDER_RESPONSES,
  LIST_ORDERS_RESPONSES,
  ME_RESPONSES,
  MERCHANT_ERRORS,
  PAY_RESPONSES,
  PRICE_MATCH_RESPONSES,
  RESPONSES,
} from "../lib/reference/responses.ts";

const body = (name: string) =>
  JSON.parse(readFileSync(new URL(`../examples/bodies/${name}.json`, import.meta.url), "utf8"));

describe("example responses", () => {
  it("has one per operation, each valid under the operation's strict output schema", () => {
    assert.deepEqual(Object.keys(RESPONSES).sort(), OPERATIONS.map((op) => op.id).sort());
    for (const op of OPERATIONS) {
      const result = strictOutput(op.output).safeParse(RESPONSES[op.id as keyof typeof RESPONSES]);
      assert.ok(result.success, `${op.id}: ${JSON.stringify(result.error?.issues)}`);
    }
    for (const [name, answer] of Object.entries(PAY_RESPONSES)) {
      const result = strictOutput(order).safeParse(answer);
      assert.ok(result.success, `${name}: ${JSON.stringify(result.error?.issues)}`);
    }
    for (const [name, answer] of Object.entries(ME_RESPONSES)) {
      const result = strictOutput(meResult).safeParse(answer);
      assert.ok(result.success, `me.${name}: ${JSON.stringify(result.error?.issues)}`);
    }
    for (const [name, answer] of Object.entries(CREATE_ORDER_RESPONSES)) {
      const result = strictOutput(order).safeParse(answer);
      assert.ok(result.success, `create_order.${name}: ${JSON.stringify(result.error?.issues)}`);
    }
    for (const [name, answer] of Object.entries(GET_ORDER_RESPONSES)) {
      const result = strictOutput(order).safeParse(answer);
      assert.ok(result.success, `get_order.${name}: ${JSON.stringify(result.error?.issues)}`);
    }
    for (const [name, answer] of Object.entries(LIST_ORDERS_RESPONSES)) {
      const result = strictOutput(orderList).safeParse(answer);
      assert.ok(result.success, `list_orders.${name}: ${JSON.stringify(result.error?.issues)}`);
    }
    for (const [name, answer] of Object.entries(CANCEL_ORDER_RESPONSES)) {
      const result = strictOutput(order).safeParse(answer);
      assert.ok(result.success, `cancel_order.${name}: ${JSON.stringify(result.error?.issues)}`);
    }
  });

  it("has a price match answer for each state and decline reason it shows, each valid and about the example offer", () => {
    assert.deepEqual(Object.keys(PRICE_MATCH_RESPONSES), ["checking", "matched", "partial", "declined-not-lower", "declined-not-offered", "declined-site-unreadable"]);
    for (const [name, answer] of Object.entries(PRICE_MATCH_RESPONSES)) {
      const result = strictOutput(priceMatch).safeParse(answer);
      assert.ok(result.success, `${name}: ${JSON.stringify(result.error?.issues)}`);
      assert.equal(answer.offerId, EXAMPLE_IDS.offerId, name);
      assert.equal(answer.priceMatchId, EXAMPLE_IDS.priceMatchId, name);
      assert.equal(answer.given !== null, answer.status === "matched" || answer.status === "partial", name);
    }
    assert.equal(RESPONSES.request_price_match, PRICE_MATCH_RESPONSES.checking);
    assert.equal(RESPONSES.get_price_match, PRICE_MATCH_RESPONSES.matched);
    const { checking, matched, partial, "declined-not-lower": declined } = PRICE_MATCH_RESPONSES;
    assert.equal(checking.listed.site, body("price-match").site);
    assert.deepEqual(checking.listed.total, body("price-match").seenTotal);
    assert.deepEqual(checking.listed.total, matched.compared.theirs);
    const cents = (money: { amount: string }) => Math.round(Number(money.amount) * 100);
    for (const answer of [matched, partial]) {
      assert.equal(answer.offerId, body("price-match").offerId);
      assert.deepEqual(answer.coupon.discount, answer.given.off);
      assert.equal(cents(answer.compared.ours) - cents(answer.coupon.total), cents(answer.given.off));
      assert.equal(cents(answer.compared.ours) - cents(answer.compared.theirs), cents(answer.compared.difference));
    }
    assert.deepEqual(matched.coupon.total, matched.compared.theirs);
    assert.ok(cents(partial.coupon.total) > cents(partial.compared.theirs));
    assert.deepEqual([matched.compared.ours.amount, matched.coupon.total.amount, matched.given.off.amount], ["84.81", "79.00", "5.81"]);
    const seen = declined.seen[0]!;
    assert.deepEqual([declined.compared.ours.amount, seen.price.amount, seen.addedTaxes.amount], ["96.38", "149.00", "19.32"]);
    assert.deepEqual([declined.compared.ourInPersonFees.amount, seen.paidInPerson], ["44.08", null]);
    assert.equal(declined.compared.inPersonFeesCounted, false);
    assert.equal(cents(seen.price) + cents(seen.addedTaxes), cents(declined.compared.theirs));
    assert.equal(cents(declined.compared.theirs) - cents(declined.compared.ours), cents(declined.compared.difference));
  });

  it("shows which booking the price match coupon covers in the account example", () => {
    const { coupons } = abridgedAnswer("manage-account") as { coupons: { name: string; onlyFor: string | null }[] };
    assert.equal(coupons.find((c) => c.name === "Price match")?.onlyFor, "Superior King, Novotel Bangkok, Jan 19-21");
    assert.equal(coupons.find((c) => c.name === "Spring 15%")?.onlyFor, null);
  });

  it("has valid error envelopes, at a status their code is answered with", () => {
    for (const [name, { status, envelope }] of Object.entries({ ...ERRORS, ...MERCHANT_ERRORS })) {
      const result = strictOutput(errorEnvelope).safeParse(envelope);
      assert.ok(result.success, `${name}: ${JSON.stringify(result.error?.issues)}`);
      const code = envelope.error.code as ErrorCode;
      const spec = ERROR_CODES[code];
      if (name in ERRORS) assert.equal(code, name);
      assert.ok(spec.status.includes(status), name);
      assert.equal(envelope.error.retryable, spec.retryable, name);
      assert.match(envelope.error.requestId, /^req_[0-9A-Za-z]{20}$/);
    }
  });

  it("every fixture file is used", () => {
    const files = readdirSync(new URL("../lib/reference/fixtures/", import.meta.url)).length;
    const used = new Set([...Object.values(RESPONSES), ...Object.values(PAY_RESPONSES), ...Object.values(PRICE_MATCH_RESPONSES), ...Object.values(ERRORS).map((e) => e.envelope)]);
    // list_orders and the inline errors are built in code, not read from a file.
    assert.equal(files, used.size - 3);
  });

  it("chain as the example requests do: search, offers, order, pay", () => {
    const { search_hotels: search, get_hotel_offers: offers, create_order: created } = RESPONSES;
    // The search answers the search request, and its first hotel is the one the offers ask for.
    assert.deepEqual(search.stay, body("search").stay);
    assert.equal(search.data[0]?.hotelId, EXAMPLE_IDS.hotelId);
    assert.deepEqual(body("offers").hotelIds, [EXAMPLE_IDS.hotelId]);
    // The same dates and party, which an offers call names apart.
    const { rooms, ...dates } = body("search").stay;
    assert.deepEqual(body("offers").dates, [dates]);
    assert.deepEqual(offers.dates.map(({ checkIn, checkOut }) => ({ checkIn, checkOut })), body("offers").dates);
    assert.deepEqual(body("offers").rooms, rooms);
    assert.deepEqual(offers.rooms, rooms);
    assert.equal(RESPONSES.get_hotel.hotelId, EXAMPLE_IDS.hotelId);
    // The order is of the first offer, at its total, for the order request's guests.
    const first = offers.dates[0]?.hotels[0]?.offers[0];
    assert.equal(body("order").items[0].offerId, EXAMPLE_IDS.offerId);
    assert.equal(first?.offerId, EXAMPLE_IDS.offerId);
    const [hotel, esim] = created.items;
    assert.ok(hotel?.hotel && esim?.esim);
    assert.equal(hotel.offerId, EXAMPLE_IDS.offerId);
    assert.equal(hotel.hotel.hotelId, EXAMPLE_IDS.hotelId);
    assert.deepEqual(hotel.total, first?.total);
    const esimOffer = RESPONSES.search_esims.offers[0]!;
    assert.equal(body("order").items[1].offerId, esimOffer.offerId);
    assert.deepEqual(esim.total, esimOffer.price);
    const cents = ({ amount }: { amount: string }) => Math.round(Number(amount) * 100);
    assert.equal(cents(created.total), cents(hotel.total) + cents(esim.total));
    assert.deepEqual(body("cancel").items, [esim.itemId]);
    // Every answer about the order is about the same order, at the total the pay requests send.
    for (const answer of [RESPONSES.get_order, RESPONSES.cancel_order, ...Object.values(PAY_RESPONSES)]) {
      assert.equal(answer.orderId, EXAMPLE_IDS.orderId);
      assert.equal(answer.items[0]?.offerId, EXAMPLE_IDS.offerId);
      assert.deepEqual(answer.contact, body("order").contact);
      const [stay] = answer.items;
      assert.deepEqual(stay?.hotel?.rooms.map((room) => room.guests), body("order").items[0].hotel.rooms.map((room: { guests: unknown }) => room.guests));
      assert.deepEqual(answer.total, created.total);
    }
    assert.deepEqual(body("pay-token").total, created.total);
    assert.equal(created.status, "awaiting_payment");
    assert.ok(created.payment.url?.includes(EXAMPLE_IDS.orderId));
    // The changed offer is a new offer of the same hotel.
    const changed = ERRORS.offer_changed.envelope.error.details;
    assert.equal(changed.offerId, EXAMPLE_IDS.offerId);
    assert.equal(changed.offer.hotelId, EXAMPLE_IDS.hotelId);
    assert.notEqual(changed.offer.offerId, EXAMPLE_IDS.offerId);
    assert.deepEqual(changed.changes[0]?.previous, first?.total);
    assert.deepEqual(changed.changes[0]?.current, changed.offer.total);
  });

  it("state the contract's numbers where they are its", () => {
    const destination = RESPONSES.search_hotels.destination;
    assert.equal(destination.radiusSource, "default");
    assert.equal(destination.radiusMeters, LIMITS.radiusMetersDefault);
    const { usageLimits } = RESPONSES.create_order.payment.tokenRequest;
    // A token is offered: the total is under the token cap, in cents, until the time to pay ends.
    assert.ok(Number(RESPONSES.create_order.total.amount) <= LIMITS.tokenPaymentMaxUsd);
    assert.equal(usageLimits.max_amount, Math.round(Number(RESPONSES.create_order.total.amount) * 100));
    assert.equal(usageLimits.expires_at, Date.parse(RESPONSES.create_order.payment.expiresAt) / 1000);
  });
});

describe("abridge", () => {
  const value = { a: 1, b: { c: 2, d: [{ e: 3, f: 4 }, { e: 5, f: 6 }] }, g: null };

  it("keeps the listed paths in the value's own order", () => {
    assert.deepEqual(abridge(value, ["g", "a"]), { a: 1, g: null });
    assert.deepEqual(abridge(value, ["b.d[0].e"]), { b: { d: [{ e: 3 }] } });
    assert.deepEqual(abridge(value, ["b.d[].f", "b.c"]), { b: { c: 2, d: [{ f: 4 }, { f: 6 }] } });
    assert.deepEqual(abridge(value, ["b.d[1]"]), { b: { d: [{ e: 5, f: 6 }] } });
  });

  it("throws on a path that leads nowhere", () => {
    assert.throws(() => abridge(value, ["b.x"]), /no b\.x/);
    assert.throws(() => abridge(value, ["b.d[2].e"]), /no b\.d\[2\]\.e/);
    assert.throws(() => abridge(value, ["a.b"]), /no a\.b/);
  });
});
