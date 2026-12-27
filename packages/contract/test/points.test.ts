import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { z } from "zod";

import { strictOutput } from "../src/conventions/open.ts";
import {
  esimOffer,
  offer,
  offerChange,
  offerPoints,
  order,
  orderCancel,
  orderPoints,
  pointsBalance,
  pointsEarned,
  priceMatch,
  renderError,
  renderToolResult,
  searchResult,
  type ToolName,
} from "../src/index.ts";
import { orderCancelled, orderEvent, priceDropWas } from "../src/outputs/order.ts";
import { itemEarns } from "../src/outputs/points.ts";
import { priceWatch } from "../src/outputs/price-watch.ts";
import { hotelOffersResult } from "../src/outputs/offer.ts";
import { type RenderSurface, toolsFor } from "../src/tools.ts";

/*
 * Points: what an answer says the user pays, keeps and gets back with them.
 * Every wrong word here is a wrong price or a promise Fortrip doesn't keep.
 */

const DIR = new URL("./fixtures/v1/", import.meta.url);

type Json = Record<string, any>;
type Fixture = { tool: ToolName; data: Json } | { status: number; envelope: { error: Json } };

const load = (name: string) => JSON.parse(readFileSync(new URL(`${name}.json`, DIR), "utf8")) as Fixture;
const data = (name: string) => (load(name) as { data: Json }).data;
const text = (tool: ToolName, value: unknown, surface: RenderSurface = "mcp") => renderToolResult(tool, value, surface);
const line = (rendered: string, start: string) => rendered.split("\n").find((l) => l.startsWith(start)) ?? "";
const usd = (amount: string) => ({ amount, currency: "USD" });

function parsesBoth(schema: z.ZodType, value: unknown) {
  assert.deepEqual(schema.parse(value), value);
  assert.deepEqual(strictOutput(schema).parse(value), value);
}

describe("the shapes of points", () => {
  it("each parses, and only whole", () => {
    const shapes: [z.ZodType, Json][] = [
      [pointsBalance, { balance: 16500, worth: usd("165.00"), lastDay: "2027-12-22" }],
      [offerPoints, { used: 16500, off: usd("165.00"), total: usd("645.00") }],
      [pointsEarned, { points: 3225, worth: usd("32.25"), on: "2026-12-22" }],
      [orderPoints, { used: 16500, off: usd("165.00") }],
    ];
    for (const [schema, value] of shapes) {
      parsesBoth(schema, value);
      for (const key of Object.keys(value)) {
        const { [key]: _gone, ...without } = value;
        assert.equal(schema.safeParse(without).success, false, key);
        assert.equal(schema.safeParse({ ...value, [key]: typeof value[key] === "number" ? 1.5 : "soon" }).success, false, key);
        if (typeof value[key] === "number") assert.equal(schema.safeParse({ ...value, [key]: -1 }).success, false, key);
      }
    }
    // No day for an eSIM's: they come once it is installed. No end for a balance that has none.
    parsesBoth(pointsEarned, { points: 50, worth: usd("0.50"), on: null });
    parsesBoth(pointsBalance, { balance: 0, worth: usd("0.00"), lastDay: null });
    // A day, not a moment: the moment they end is on the day after it in UTC.
    assert.equal(pointsBalance.safeParse({ balance: 1, worth: usd("0.01"), lastDay: "2027-12-23T12:00:00Z" }).success, false);
  });

  it("an offer, a search and an order read with them, with null for each, and without them", () => {
    const [hotelOffer] = data("offers-points").hotels[0].offers;
    const [esim] = data("esim-search-points").offers;
    const paid = data("order-points-earned");
    const cancelled = data("order-points-cancelled");
    const cases: [z.ZodType, Json, string[]][] = [
      [offer, hotelOffer, ["points", "earns"]],
      [esimOffer, esim, ["coupon", "points", "earns"]],
      [searchResult, data("search-points"), ["points"]],
      [priceMatch, data("price-match-points-declined"), ["coupon", "points"]],
      [priceWatch, data("price-watch-points-listed").watches[0], ["afterDiscounts"]],
      [order, paid, ["points"]],
      [orderCancel, paid.items[0].cancel, ["returnsPoints"]],
      [orderCancelled, cancelled.items[0].cancelled, ["returnedPoints"]],
      [orderEvent, data("order-points-rebooked").history.at(-1), ["returned", "was"]],
      [orderEvent, { type: "refund", at: "2026-10-24T08:01:00Z", amount: usd("45.00"), status: "pending", succeededAt: null, points: 4500 }, ["points"]],
    ];
    for (const [schema, value, keys] of cases) {
      parsesBoth(schema, value);
      for (const key of keys) {
        const { [key]: _gone, ...without } = value;
        parsesBoth(schema, { ...value, [key]: null });
        parsesBoth(schema, without);
      }
    }
    for (const key of ["points", "earns"]) {
      const [stay, ...rest] = paid.items;
      const { [key]: _gone, ...without } = stay;
      parsesBoth(order, { ...paid, items: [{ ...stay, [key]: null }, ...rest] });
      parsesBoth(order, { ...paid, items: [without, ...rest] });
    }
    // An item's own say where they are: still to come, due by now, or in the account.
    const [stay, ...rest] = paid.items;
    const stands = (state: unknown) => ({ ...paid, items: [{ ...stay, earns: { ...stay.earns, state } }, ...rest] });
    for (const state of ["ahead", "due", "given"]) parsesBoth(order, stands(state));
    assert.equal(strictOutput(order).safeParse(stands("soon")).success, false);
    for (const state of [undefined, null, true]) assert.equal(order.safeParse(stands(state)).success, false, String(state));
  });

  it("each says of itself what a reader could take wrongly", () => {
    // Three travellers order three eSIMs of one offer: the points come off once.
    assert.match(offerPoints.shape.total.description!, /^What an order of one of this offer alone is charged: /);
    assert.match(pointsEarned.shape.worth.description!, /, in the currency of the price beside them\.$/);
    assert.match(pointsEarned.shape.on.description!, /null for an eSIM, whose points come within a day of installing it, or of the end of its time to install; a top-up's come within a day\.$/);
    // Money that staff gave back before the drop is no part of what the item came to. What an earlier drop gave back
    // must not be taken off again: the lower price has it.
    assert.match(priceDropWas.shape.total.description!, /, less any refund of it by then \(an earlier price drop isn't one: the total has it already\)\. /);
    // Data added to an eSIM is installed by nobody and has no installBy.
    assert.match(itemEarns.shape.state.description!, /for data added to an eSIM once that item is confirmed\)/);
    for (const schema of [offer, esimOffer]) {
      const { points } = (schema as unknown as { shape: Record<string, z.ZodType> }).shape;
      assert.doesNotMatch(points!.description!, /earns/);
    }
  });

  it("say when they are left off, which is not that there are none", () => {
    const { items } = (order as unknown as { shape: { items: { element: { options: { shape: Record<string, z.ZodType> }[] } } } }).shape;
    for (const { shape } of items.element.options.slice(0, 2)) {
      assert.match(shape.earns!.description!, /Absent while the item is being cancelled or a person at Fortrip looks into it, /);
    }
    for (const field of [orderCancel.shape.returnsPoints, orderCancelled.shape.returnedPoints]) {
      assert.match(field.description!, /Absent when it isn't known: a person at Fortrip may have to settle it, or it couldn't be read\. /);
    }
  });

  it("a blocked cancel brings no points back", () => {
    const blocked = { blockedBy: "service_ended", penalty: null, refund: null, returnsCoupon: null };
    parsesBoth(orderCancel, blocked);
    parsesBoth(orderCancel, { ...blocked, returnsPoints: null });
    for (const returnsPoints of [0, 11000]) {
      assert.equal(orderCancel.safeParse({ ...blocked, returnsPoints }).success, false, String(returnsPoints));
      assert.equal(strictOutput(orderCancel).safeParse({ ...blocked, returnsPoints }).success, false, String(returnsPoints));
    }
  });

  it("the fixtures add up: an order's subtotal is its total, its coupon and its points", () => {
    for (const name of ["order-points", "order-points-earned", "order-points-cancelled", "order-points-cancelled-cny", "order-points-rebooked"]) {
      const o = data(name);
      const cents = (m: { amount: string } | null | undefined) => Math.round(Number(m?.amount ?? 0) * 100);
      assert.equal(cents(o.subtotal), cents(o.total) + cents(o.coupon?.discount) + cents(o.points.off), name);
      assert.equal(cents(o.points.off), o.items.reduce((n: number, i: Json) => n + cents(i.points.off), 0), name);
      assert.equal(o.points.used, o.items.reduce((n: number, i: Json) => n + i.points.used, 0), name);
      // What a penalty keeps of the points is told with what it keeps of the money, and is the same part of it.
      for (const { hotel, points, total } of o.items)
        for (const p of hotel?.cancellation.penalties ?? []) assert.ok(Math.abs(p.points / points.used - cents(p.amount) / cents(total)) < 0.001, name);
    }
  });
});

describe("an offer with points", () => {
  // Not "once": a percentage comes off every item of its order, and points left over off a second offer.
  const several = (same: string, off: string) =>
    `Don't add totals up: each counts the same ${same}. For several offers or eSIMs, in one order or more, add up the prices before that, then take off ${off}.`;
  /** The same when some of the offers don't name the coupon, or the points. */
  const someOf = (name: string, same: string, off: string) =>
    `Don't add totals up: those that name ${name} count the same ${same}. For several offers or eSIMs, in one order or more, add up the prices before that, then take off ${off}.`;
  const HALF = "Points pay at most half of a price, after any coupon.";
  const BOTH = "The coupon and the points come off by themselves, and each total that names them counts them; the user can turn the points off on the payment page.";
  const COME_OFF = `${BOTH} ${HALF} ${several("coupon and points", "that one coupon and no more points than the user has")}`;
  const POINTS_COME_OFF = `The points come off by themselves, and each total that names them counts them; the user can turn them off on the payment page. ${HALF} ${several("points", "no more points than the user has")}`;
  const SOME_COME_OFF = `${BOTH} ${HALF} ${someOf("a coupon or points", "ones", "that coupon once, if one of them names it, and no more points than the user has")}`;
  const COUPON_COMES_OFF = `The coupon comes off by itself, and each total that names it counts it. ${several("coupon", "that one coupon")}`;
  const COUPON_ON_SOME = `The coupon comes off by itself, and each total that names it counts it. ${someOf("a coupon", "one", "that coupon once, if one of them names it")}`;
  const APART = "offers or eSIMs, in one order or more, can cost more than their totals added up.";
  const ESIM_TOTAL = "total = what an order of one of that offer alone is charged.";
  const earnsLegend = (what: string) => `earns = points ${what}, and what they will take off a later booking. They are not off any price here.`;
  const earnsOn = (day: string) => earnsLegend(`the booking brings the user on ${day}`);

  /** The first amount of money on a line. */
  const firstAmount = (l: string) => /[A-Z]{3} \d[\d.]*/.exec(l)?.[0];

  it("calls only what is paid the total, first, then says what the coupon and the points each took off and what it was before that", () => {
    const rendered = text("get_hotel_offers", data("offers-points"));
    const both = line(rendered, "1. Offer ");
    assert.equal(firstAmount(both), "USD 645.00");
    assert.ok(
      both.includes(
        ' · USD 645.00 total after coupon "First stay 10%" (-USD 90.00) and 16,500 points (-USD 165.00), USD 900.00 before · ',
      ),
      both,
    );
    // No other price in the answer is called a total, nor stands where it reads as one ("total: USD 900.00").
    assert.doesNotMatch(rendered, /\d total: /);
    assert.deepEqual([...rendered.matchAll(/([A-Z]{3} [\d.]+) total\b/g)].map((m) => m[1]), ["USD 645.00", "USD 100.00"]);
    // Nobody pays what it comes to after the coupon alone, nor the total's average.
    assert.doesNotMatch(both, /810\.00|300\.00|per room-night/);
    const alone = line(rendered, "2. Offer ");
    assert.equal(firstAmount(alone), "USD 100.00");
    assert.ok(alone.includes(" · USD 100.00 total after 10,000 points (-USD 100.00), USD 200.00 before · "), alone);
    assert.match(rendered, /^total = the whole stay and every room, what an order of that offer alone is charged\. Fees /m);
    // The second takes no coupon.
    assert.ok(rendered.includes(`\n${SOME_COME_OFF}\nearns = `), rendered);
    assert.ok(text("get_hotel_offers", data("offers-points"), "cli").includes(SOME_COME_OFF));
    // No coupon on any of them: nothing says there is one.
    const none = data("offers-points");
    none.hotels[0].offers = [none.hotels[0].offers[1]];
    const without = text("get_hotel_offers", none);
    assert.ok(without.includes(`\n${POINTS_COME_OFF}\nearns = `), without);
    assert.doesNotMatch(without.replaceAll("before any coupon or points", "").replace(HALF, ""), /coupon/);
  });

  it("coupons that differ are each named on their own offer, and nothing says that they are one", () => {
    const apart = data("offers-points");
    const [first, second] = apart.hotels[0].offers;
    second.coupon = { name: "Spring 5%", discount: usd("10.00"), total: usd("190.00") };
    second.points = { used: 9500, off: usd("95.00"), total: usd("95.00") };
    assert.notEqual(first.coupon.name, second.coupon.name);
    const rendered = text("get_hotel_offers", apart);
    assert.match(line(rendered, "1. Offer "), / after coupon "First stay 10%" \(-USD 90\.00\) and 16,500 points \(-USD 165\.00\), USD /);
    assert.match(line(rendered, "2. Offer "), / after coupon "Spring 5%" \(-USD 10\.00\) and 9,500 points \(-USD 95\.00\), USD /);
    // Ordered apart, each takes its own: their totals can be added up then.
    assert.ok(rendered.includes(`\n${BOTH} Several ${APART}\n`), rendered);
    // One that can't be read may be another than the one named. Alone, it is one.
    second.coupon.name = 7;
    assert.ok(text("get_hotel_offers", apart).includes(`\n${BOTH} Several ${APART}\n`));
    first.coupon.name = 7;
    assert.ok(text("get_hotel_offers", apart).includes(`\n${COME_OFF}\n`));
    // The same of coupons without points.
    const esims = data("esim-search-coupon");
    esims.offers[2].coupon.name = "Spring 5%";
    assert.ok(text("search_esims", esims).includes(`\n${ESIM_TOTAL} The coupon comes off by itself, and each total that names it counts it: several ${APART}\n`));
  });

  it("two coupons of one name, each for its own booking, are two", () => {
    const answer = data("offers-coupon");
    const [first, second] = answer.hotels[0].offers;
    const matched = (price: string, total: string, onlyFor: string) => ({ total: usd(price), coupon: { name: "Price match", discount: usd("40.00"), total: usd(total), onlyFor } });
    Object.assign(first, matched("400.00", "360.00", "Deluxe King, Jan 19-21"));
    Object.assign(second, matched("300.00", "260.00", "Superior Twin, Jan 19-21"));
    answer.hotels[0].offers = [first, second];
    strictOutput(hotelOffersResult).parse(answer);
    assert.ok(text("get_hotel_offers", answer).includes(`: several ${APART}\n`));
    second.coupon.onlyFor = first.coupon.onlyFor;
    assert.ok(text("get_hotel_offers", answer).includes(`\n${COUPON_COMES_OFF}\n`));
    // Null and absent both name no booking.
    first.coupon.onlyFor = null;
    delete second.coupon.onlyFor;
    assert.ok(text("get_hotel_offers", answer).includes(`\n${COUPON_COMES_OFF}\n`));
  });

  it("a percentage comes off every stay of one order: nothing says not to add its totals up", () => {
    const stays = data("offers-coupon");
    const [first, second] = stays.hotels[0].offers;
    Object.assign(first, { total: usd("400.00"), coupon: { name: "First booking gift", discount: usd("40.00"), total: usd("360.00") } });
    Object.assign(second, { total: usd("300.00"), coupon: { name: "First booking gift", discount: usd("30.00"), total: usd("270.00") } });
    stays.hotels[0].offers = [first, second];
    const rendered = text("get_hotel_offers", stays);
    assert.match(line(rendered, "1. Offer "), / · USD 360\.00 total after coupon "First booking gift" \(-USD 40\.00\), USD 400\.00 before · /);
    assert.match(line(rendered, "2. Offer "), / · USD 270\.00 total after coupon "First booking gift" \(-USD 30\.00\), USD 300\.00 before · /);
    // One order of both is 10% off 700: 630, as the totals add up to. Less one coupon as an offer shows it, 660.
    assert.ok(rendered.includes(`\nThe coupon comes off by itself, and each total that names it counts it: several ${APART}\n`), rendered);
    // 3,000 points come off once: 600. The totals add up to 570, too low; the prices less one coupon and the points come to 630.
    first.points = { used: 3000, off: usd("30.00"), total: usd("330.00") };
    second.points = { used: 3000, off: usd("30.00"), total: usd("240.00") };
    assert.ok(text("get_hotel_offers", stays).includes(`\n${COME_OFF}\n`));
  });

  it("when some of the offers don't name the coupon or the points, the way to add several up holds for those too", () => {
    const answer = data("offers-coupon");
    const { offers } = answer.hotels[0];
    /** A coupon of USD 5.81 for the first room alone, say, and up to 3,000 points on any. */
    const said = (...prices: [price: number, coupon: number, points: number][]) => {
      answer.hotels[0].offers = prices.map(([price, coupon, points], i) => {
        const after = price - coupon;
        return {
          ...offers[0],
          offerId: `off_Several00000000${i}`,
          total: usd(price.toFixed(2)),
          coupon: coupon ? { name: "Price match", discount: usd(coupon.toFixed(2)), total: usd(after.toFixed(2)), onlyFor: "Deluxe King, Jan 19-21" } : null,
          points: points ? { used: points, off: usd((points / 100).toFixed(2)), total: usd((after - points / 100).toFixed(2)) } : null,
        };
      });
      strictOutput(hotelOffersResult).parse(answer);
      return text("get_hotel_offers", answer);
    };
    /** What the offers `picked` come to together, by the sentence, from their lines alone. */
    const together = (rendered: string, picked: number[], balance = 0) => {
      const lines = picked.map((n) => line(rendered, `${n}. Offer `));
      const amount = (l: string, re: RegExp) => Number(re.exec(l)?.[1] ?? 0);
      const before = lines.reduce((n, l) => n + (amount(l, /USD ([\d.]+) before/) || amount(l, /USD ([\d.]+)/)), 0);
      const coupon = Math.max(...lines.map((l) => amount(l, /coupon "[^"]+" \(-USD ([\d.]+)\)/)));
      return (before - coupon - balance / 100).toFixed(2);
    };
    const coupons = said([900, 5.81, 0], [950, 5.81, 0], [200, 0, 0], [210, 0, 0]);
    assert.ok(coupons.includes(`\n${COUPON_ON_SOME}\n`), coupons);
    // The coupon is on neither of the two: less it, they would come to 404.19.
    assert.equal(together(coupons, [3, 4]), "410.00");
    assert.equal(together(coupons, [1, 3]), "1094.19");
    const both = said([900, 5.81, 3000], [200, 0, 3000], [200, 0, 3000]);
    assert.ok(both.includes(`\n${SOME_COME_OFF}\n`), both);
    assert.equal(together(both, [2, 3], 3000), "370.00");
    assert.equal(together(both, [1, 2], 3000), "1064.19");
    // Points on some, with a coupon on all, on some, or on none.
    assert.ok(said([900, 5.81, 3000], [200, 5.81, 0]).includes(`\n${SOME_COME_OFF}\n`));
    assert.ok(said([900, 5.81, 0], [200, 0, 3000]).includes(`\n${SOME_COME_OFF}\n`));
    const points = said([900, 0, 3000], [200, 0, 0]);
    assert.ok(points.includes(`${HALF} ${someOf("points", "ones", "no more points than the user has")}\n`), points);
    // On all of them it stays as it was.
    assert.ok(said([900, 5.81, 3000], [200, 5.81, 3000]).includes(`\n${COME_OFF}\n`));
    assert.ok(said([900, 5.81, 0], [200, 5.81, 0]).includes(`\n${COUPON_COMES_OFF}\n`));
    assert.ok(said([900, 0, 3000], [200, 0, 3000]).includes(`\n${POINTS_COME_OFF}\n`));
  });

  it("a coupon alone: how to add up is said only where the offers show that it is a fixed amount", () => {
    const answer = data("offers-coupon");
    const { offers } = answer.hotels[0];
    /** Offers of one coupon, each its price, what comes off and what is left. */
    const said = (...prices: [string, string, string][]) => {
      answer.hotels[0].offers = prices.map(([price, off, total], i) => ({ ...offers[i], total: usd(price), coupon: { name: "Gift", discount: usd(off), total: usd(total) } }));
      return text("get_hotel_offers", answer);
    };
    const unsaid = `\nThe coupon comes off by itself, and each total that names it counts it: several ${APART}\n`;
    assert.ok(said(["400.00", "40.00", "360.00"], ["300.00", "40.00", "260.00"]).includes(`\n${COUPON_COMES_OFF}\n`));
    // Each of these can be 10%, off every stay of one order.
    assert.ok(said(["400.00", "40.00", "360.00"]).includes(unsaid));
    assert.ok(said(["300.00", "30.00", "270.00"], ["300.00", "30.00", "270.00"]).includes(unsaid));
    // At most USD 100 of it: two are at that, one is not.
    assert.ok(said(["500.00", "50.00", "450.00"], ["1200.00", "100.00", "1100.00"], ["1500.00", "100.00", "1400.00"]).includes(unsaid));
  });

  it("says nothing of a coupon the offer says there is none of, and drops points in another currency", () => {
    const odd = data("offers-points");
    const [, second] = odd.hotels[0].offers;
    assert.equal(second.coupon, null);
    second.points = { used: 9500, off: usd("95.00"), total: usd("95.00") };
    assert.match(line(text("get_hotel_offers", odd), "2. Offer "), / · USD 95\.00 total after 9,500 points \(-USD 95\.00\), USD 200\.00 before · /);
    for (const amounts of [
      { off: { amount: "95.00", currency: "EUR" }, total: usd("105.00") },
      { off: usd("95.00"), total: { amount: "105.00", currency: "EUR" } },
    ]) {
      second.points = { used: 9500, ...amounts };
      assert.match(line(text("get_hotel_offers", odd), "2. Offer "), / · USD 200\.00 total \(average /);
    }
    const esims = data("esim-search-points");
    esims.offers[2].points.off.currency = "EUR";
    const twenty = line(text("search_esims", esims), "- Offer off_JapanEsim20GB");
    assert.match(twenty, / · USD 18\.00 total after coupon "Travel data gift" \(-USD 2\.00\), USD 20\.00 before · install /);
  });

  it("ends with what it earns, and the day before which the user doesn't have it", () => {
    const rendered = text("get_hotel_offers", data("offers-points"));
    assert.ok(
      line(rendered, "1. Offer ").endsWith(" · earns 3,225 points (USD 32.25)"),
      rendered,
    );
    assert.equal(rendered.split(earnsOn("2026-12-22")).length, 2);
    // The day is said once because it is every offer's. When it isn't, each says its own.
    const apart = data("offers-points");
    apart.hotels[0].offers[1].earns.on = "2026-12-23";
    const each = text("get_hotel_offers", apart);
    assert.doesNotMatch(each, /^earns = /m);
    assert.match(line(each, "1. Offer "), / · earns 3,225 points \(worth USD 32\.25 off a later booking\) on 2026-12-22$/);
    assert.match(line(each, "2. Offer "), / · earns 500 points \(worth USD 5\.00 off a later booking\) on 2026-12-23$/);
    // Whoever has no points to use still earns some: nothing else on the line moves.
    const plain = data("offers-coupon");
    const before = text("get_hotel_offers", plain);
    plain.hotels[0].offers[0].earns = { points: 1500, worth: usd("15.00"), on: "2026-11-17" };
    const first = line(before, "1. Offer ");
    assert.equal(
      text("get_hotel_offers", plain),
      before.replace(first, `${first} · earns 1,500 points (USD 15.00)`).replace("\n\nHotel: ", `\n${earnsOn("2026-11-17")}\n\nHotel: `),
    );
  });

  it("beside an offer with a coupon alone and one with neither, each one's total is what it charges", () => {
    const mixed = data("offers-points");
    const [first, second] = mixed.hotels[0].offers;
    delete first.points;
    mixed.hotels[0].offers.push({ ...second, offerId: "off_BundNeither000000000", points: null });
    const rendered = text("get_hotel_offers", mixed);
    assert.match(line(rendered, "1. Offer "), / · USD 810\.00 total after coupon "First stay 10%" \(-USD 90\.00\), USD 900\.00 before · /);
    assert.match(line(rendered, "2. Offer "), / · USD 100\.00 total after 10,000 points \(-USD 100\.00\), USD 200\.00 before · /);
    assert.match(line(rendered, "3. Offer "), / · USD 200\.00 total \(average USD 66\.67 per room-night\) · /);
    assert.match(rendered, /^total = the whole stay and every room, what an order of that offer alone is charged; the average per room-night is that total /m);
    assert.ok(rendered.includes(`\n${SOME_COME_OFF}\n`), rendered);
  });

  it("an eSIM's reads the same way, its coupon named as a hotel's is", () => {
    const result = data("esim-search-points");
    const rendered = text("search_esims", result);
    const both = line(rendered, "- Offer off_JapanEsim20GB");
    assert.equal(firstAmount(both), "USD 9.00");
    assert.ok(
      both.endsWith(
        ' · USD 9.00 total after coupon "Travel data gift" (-USD 2.00) and 900 points (-USD 9.00), USD 20.00 before · install within 30 days of ordering · earns 45 points (USD 0.45)',
      ),
      both,
    );
    assert.match(line(rendered, "- Offer off_JapanEsim03GB"), / · USD 3\.00 total after 299 points \(-USD 2\.99\), USD 5\.99 before · /);
    for (const legend of [`${ESIM_TOTAL} ${SOME_COME_OFF}`, earnsLegend("the eSIM brings the user within a day of installing it")]) {
      assert.equal(rendered.split(`\n${legend}\n`).length, 2, rendered);
    }
    // What adds to an eSIM goes on one that is installed already.
    const topUps = text("search_esims", { ...result, addsTo: { itemId: "itm_JapanEsim10000000000", title: "Japan 10 GB · 7 days" } });
    assert.equal(topUps.split(`\n${earnsLegend("the top-up brings the user within a day")}\n`).length, 2, topUps);
    assert.doesNotMatch(topUps, /installing/);
    // One that can't be read is still not hidden: the amounts show it.
    result.offers[2].coupon.name = 7;
    assert.match(text("search_esims", result), / · USD 9\.00 total after a coupon and 900 points \(-USD 9\.00\), USD 20\.00 before · /);
    // None of them takes one: nothing says there is.
    for (const o of result.offers) Object.assign(o, { coupon: null, points: { used: 100, off: usd("1.00"), total: usd((Number(o.price.amount) - 1).toFixed(2)) } });
    const none = text("search_esims", result);
    assert.ok(none.includes(`\n${ESIM_TOTAL} ${POINTS_COME_OFF}\n`), none);
    assert.doesNotMatch(none.replace(HALF, ""), /coupon/);
  });

  it("an eSIM's coupon is said without points too, and what an order then comes to", () => {
    const rendered = text("search_esims", data("esim-search-coupon"));
    assert.equal(rendered.split(`\n${ESIM_TOTAL} ${COUPON_ON_SOME}\n`).length, 2, rendered);
    assert.match(line(rendered, "- Offer off_JapanEsim20GB"), / · USD 18\.00 total after coupon "Travel data gift" \(-USD 2\.00\), USD 20\.00 before · install /);
    assert.match(line(rendered, "- Offer off_JapanEsim03GB"), / · USD 5\.99 · install /);
    assert.doesNotMatch(rendered, /points/);
    // As an answer that says nothing of coupons, where no offer takes one.
    const plain = data("esim-search");
    const before = text("search_esims", plain);
    for (const o of plain.offers) o.coupon = null;
    assert.equal(text("search_esims", plain), before);
  });

  it("says every amount in the currency of the prices beside it", () => {
    const yen = text("get_hotel_offers", data("offers-points-jpy"));
    const first = line(yen, "1. Offer ");
    assert.equal(firstAmount(first), "JPY 24500");
    assert.ok(
      first.includes(
        ' · JPY 24500 total after coupon "First stay 10%" (-JPY 4500) and 10,000 points (-JPY 16000), JPY 45000 before · ',
      ),
      first,
    );
    assert.ok(first.endsWith(" · earns 765 points (JPY 1224)"), first);
    for (const rendered of [yen, text("cancel_order", data("order-points-cancelled-cny"))]) assert.doesNotMatch(rendered, /USD|\$/);
  });

  it("offer_changed says what is paid before and now, and shows the new offer by what is paid", () => {
    const [fresh] = data("offers-points").hotels[0].offers;
    const changes = [
      { field: "total", previous: usd("850.00"), current: usd("900.00"), worse: true },
      { field: "coupon", previous: { name: "First stay 10%", discount: usd("85.00"), total: usd("765.00") }, current: fresh.coupon, worse: true },
      { field: "points", previous: { used: 16500, off: usd("165.00"), total: usd("600.00") }, current: fresh.points, worse: true },
    ];
    for (const c of changes) parsesBoth(offerChange, c);
    const changed = (some: unknown[]) =>
      renderError({ error: { code: "offer_changed", message: "changed", retryable: false, requestId: "req_1", details: { offerId: fresh.offerId, changes: some, offer: fresh } } }, 409);
    const rendered = changed(changes);
    assert.match(rendered, /^- price before any coupon or points: USD 850\.00 → USD 900\.00 \(worse\)$/m);
    // Beside points, the total with the coupon is not what is paid.
    assert.match(rendered, /^- with the coupon, before points: USD 765\.00 → USD 810\.00 \(worse\)$/m);
    assert.match(rendered, /^- total with the points: USD 600\.00 → USD 645\.00 \(worse\)$/m);
    assert.match(
      rendered,
      /^New offer:\nOffer .* · USD 645\.00 total after coupon "First stay 10%" \(-USD 90\.00\) and .*, USD 900\.00 before · .* · earns 3,225 points \(worth USD 32\.25 off a later booking\) on 2026-12-22$/m,
    );
    assert.match(changed([{ ...changes[2], current: null }]), /^- total with the points: USD 600\.00 → no points apply \(worse\)$/m);
  });
});

describe("a search with points", () => {
  const LINE = "Points the user can use now, not taken off the prices above: 16,500, worth USD 165.00, until 2027-12-22.";
  const TELL = "Mention these to the user once, not at every search.";

  it("says what the user has after the coupons, and nothing for none", () => {
    const search = data("search-points");
    const rendered = text("search_hotels", search);
    // What an order does with the two is said once, after both.
    assert.match(rendered, /\n\nCoupons in the user's account, .*\nPoints the user can use now, .*\nBy itself, an order takes the one coupon that takes the most off it, then points for at most half of the rest; live offers show each total after what comes off it\. Mention these to the user once, not at every search\.\n/);
    assert.equal(rendered.split(TELL).length, 2);
    assert.equal(line(rendered, "Points "), LINE);
    assert.equal(line(text("search_hotels", search, "cli"), "Points "), LINE);
    const { coupons: _none, ...alone } = search;
    assert.match(text("search_hotels", alone), /\nLast page\.\n\nPoints the user can use now, .*\nBy itself, an order takes points for at most half of its price; live offers show each total after what comes off it\. Mention /);
    search.points.lastDay = null;
    assert.match(text("search_hotels", search), /: 16,500, worth USD 165\.00\.$/m);
    for (const h of search.data) h.indicativePrice = null;
    assert.match(text("search_hotels", search), /^Points the user can use now: 16,500, /m);
    search.points = { balance: 0, worth: usd("0.00"), lastDay: null };
    assert.doesNotMatch(text("search_hotels", search), /points/i);
  });

  it("says their worth in the search's currency", () => {
    const search = data("search-points");
    search.points = { balance: 16500, worth: { amount: "26400", currency: "JPY" }, lastDay: null };
    assert.match(text("search_hotels", search), /: 16,500, worth JPY 26400\.$/m);
    search.points.worth = { amount: "1155.00", currency: "CNY" };
    assert.match(text("search_hotels", search), /: 16,500, worth CNY 1155\.00\.$/m);
  });
});

describe("an order with points", () => {
  it("says what they took off after the coupon, on which item, and that the user can turn them off", () => {
    const rendered = text("create_order", data("order-points"));
    assert.match(rendered, /^Total: USD 665\.00 · payment unpaid\nCoupon: USD 90\.00 off USD 920\.00, named "First stay 10%", all on item 1; .*\nPoints: USD 165\.00 off after the coupon, with 16,500 points \(16,102 on item 1; 398 on item 2\)\. The user can turn them off on the payment page\.$/m);
    // Without a coupon, they come off the subtotal.
    const alone = data("order-points");
    alone.coupon = null;
    alone.items[0].discount = null;
    alone.subtotal = usd("830.00");
    alone.items[1].points = null;
    assert.match(text("create_order", alone), /^Points: USD 165\.00 off USD 830\.00, with 16,500 points \(all on item 1\)\. The user can turn /m);
    delete alone.subtotal;
    assert.match(text("create_order", alone), /^Points: USD 165\.00 off, with 16,500 points /m);
    // A page of orders says how each stands: what came off is in the order's own text.
    assert.doesNotMatch(text("list_orders", { data: [data("order-points")], nextCursor: null }), /points/i);
  });

  it("each item says what it earns and when, until it has", () => {
    const unpaid = text("create_order", data("order-points"));
    assert.match(unpaid, /^Earns: 3,244 points \(worth USD 32\.44 off a later booking\) on 2026-12-22$/m);
    assert.match(unpaid, /^Earns: 80 points \(worth USD 0\.80 off a later booking\) within a day of installing the eSIM$/m);
    // A top-up goes on an eSIM that is installed already.
    const topUp = data("order-points");
    topUp.items[1].esim.addsTo = "itm_JapanEsim20000000000";
    assert.match(text("create_order", topUp), /^Earns: 80 points \(worth USD 0\.80 off a later booking\) within a day$/m);
    // The day has come and they aren't there yet: no day is given as if it were ahead.
    const due = data("order-points-earned");
    due.items[0].earns.state = "due";
    assert.match(
      text("get_order", due),
      /^Earns: 3,244 points \(worth USD 32\.44 off a later booking\), on their way, not in the user's account yet$/m,
    );
    // A state this build doesn't know promises nothing.
    due.items[0].earns.state = "held";
    assert.match(text("get_order", due), /^Earns: 3,244 points, state not recognized$/m);
    // Once added they may be used already: it says when they came, and nothing of what they are worth.
    // A refund since may have taken some back: these are what it left.
    const given = data("order-points-earned");
    assert.match(text("get_order", given), /^Earns: 3,244 points /m);
    assert.match(text("get_order", given), /^Earned: 80 points, added to the user's account \(any a refund took back are already off this number\)$/m);
    given.items[0].earns.state = "given";
    assert.match(text("get_order", given), /^Earned: 3,244 points, added to the user's account on 2026-12-22 \(any a refund took back are already off this number\)$/m);
    // What is over earns nothing, whatever the answer still says of it.
    const cancelled = data("order-points-cancelled");
    cancelled.items[0].earns = { points: 3225, worth: usd("32.25"), on: "2026-12-22", state: "ahead" };
    assert.doesNotMatch(text("cancel_order", cancelled), /^Earn/m);
  });

  it("a cancel says the money and the points it returns, and one that returned them says so", () => {
    const earned = data("order-points-earned");
    const cancelOf = () => line(text("get_order", earned), "Cancel this item: ");
    assert.match(cancelOf(), /: can cancel now: penalty USD 216\.33 and 5,368 points, refund USD 432\.65 and 10,734 points; the coupon does not come back; the user loses the 3,244 points this item would still earn \(only after the user's yes: /);
    // The whole total kept: the user is told their points stay kept too.
    Object.assign(earned.items[0].cancel, { penalty: usd("648.98"), refund: usd("0.00"), returnsPoints: 0 });
    assert.match(cancelOf(), /: penalty USD 648\.98 and 16,102 points, refund USD 0\.00 and no points; /);
    const cancelled = text("cancel_order", data("order-points-cancelled"));
    assert.match(cancelled, /^Cancelled 2026-12-17 08:00 UTC: penalty kept USD 215\.00 and 5,500 points, refund USD 430\.00 and 11,000 points; the coupon is used$/m);
    assert.match(
      text("cancel_order", data("order-points-cancelled-cny")),
      /^Cancelled 2026-12-17 08:00 UTC: penalty kept CNY 233\.33 and 3,334 points, refund CNY 466\.67 and 6,666 points$/m,
    );
  });

  // An assistant tells the user what the Cancel line says, not what the terms above it do.
  it("a cancel names the points its penalty keeps, those used less those that come back, as the terms do", () => {
    const o = data("order-points-earned");
    const terms = /cancelling costs (USD 216\.33 and 5,368 points) /.exec(text("get_order", o))![1]!;
    const lineOf = (start: string) => line(text("get_order", o), start);
    const item = () => lineOf("Cancel this item: ");
    const whole = () => text("get_order", o).split("\n").find((l) => /^Cancel(?: the whole order)?: /.test(l))!;
    assert.ok(item().includes(`: penalty ${terms}, refund `), item());
    // The call takes the money alone.
    assert.match(item(), /maximumPenalty: \{ amount: "216\.33", currency: "USD" \}/);
    // The whole order's adds up what its items used, those still standing.
    const open = { blockedBy: null, penalty: usd("216.33"), refund: usd("448.67"), returnsCoupon: null, returnsPoints: 11132 };
    o.cancel = open;
    o.items[1].cancel = { ...open, penalty: usd("0.00"), refund: usd("16.02"), returnsPoints: 398 };
    assert.ok(whole().includes(": penalty USD 216.33 and 5,368 points, refund USD 448.67 and 11,132 points"), whole());
    // Free of charge, nothing is kept.
    assert.match(text("get_order", o), /^Cancel this item: can cancel now: penalty USD 0\.00, refund USD 16\.02 and 398 points /m);
    const esim = structuredClone(o.items[1]);
    Object.assign(o, { status: "partial", cancel: { ...open, refund: usd("432.65"), returnsPoints: 10734 } });
    Object.assign(o.items[1], { status: "cancelled", cancel: { ...open, blockedBy: "order_status", penalty: null, refund: null, returnsPoints: null } });
    parsesBoth(order, o);
    assert.ok(whole().includes(": penalty USD 216.33 and 5,368 points, refund USD 432.65 and 10,734 points"), whole());
    // The payment is only held: what is kept is kept all the same.
    Object.assign(o.payment, { status: "authorized", charged: null });
    assert.ok(whole().includes(": penalty USD 216.33 and 5,368 points, and USD 432.65 will not be charged; 10,734 points go back to the user's account"), whole());
    Object.assign(o.cancel, { penalty: usd("0.00"), refund: usd("648.98") });
    assert.ok(whole().includes(": penalty USD 0.00, and USD 648.98 will not be charged"), whole());
    Object.assign(o.payment, { status: "paid" });
    Object.assign(o.cancel, { penalty: usd("216.33"), refund: usd("432.65"), returnsPoints: 16101 });
    assert.ok(whole().includes(": penalty USD 216.33 and 1 point, refund "), whole());
    // All of them back.
    o.cancel.returnsPoints = 16102;
    assert.ok(whole().includes(": penalty USD 216.33, refund USD 432.65 and 16,102 points"), whole());
    // How many come back isn't known: the line names none.
    delete o.cancel.returnsPoints;
    assert.ok(whole().includes(": penalty USD 216.33, refund USD 432.65; how many points come back isn't known now"), whole());
    o.cancel.returnsPoints = 10734;
    // How many were used isn't: it says that some may be kept, and of a penalty of nothing, no such thing.
    const unnamed = ": penalty USD 216.33 and any points that don't come back, refund USD 432.65 and 10,734 points";
    o.items[1] = { ...esim, type: "activity", points: undefined };
    assert.ok(whole().includes(unnamed), whole());
    o.items[1] = { ...esim, points: undefined };
    assert.ok(whole().includes(unnamed), whole());
    o.items[1] = { ...esim, points: null };
    assert.ok(whole().includes(": penalty USD 216.33 and 5,368 points, refund "), whole());
    delete o.items[0].points;
    assert.ok(whole().includes(unnamed), whole());
    Object.assign(o.cancel, { penalty: usd("0.00"), refund: usd("648.98"), returnsPoints: 16102 });
    assert.ok(whole().includes(": penalty USD 0.00, refund USD 648.98 and 16,102 points"), whole());
  });

  it("a cancel says the points it costs the user: those still to come, not those they have", () => {
    const o = data("order-points-earned");
    const whole = { blockedBy: null, penalty: usd("216.33"), refund: usd("448.67"), returnsCoupon: false, returnsPoints: 11132 };
    // One item left standing is the whole of the order's line.
    const cancelOf = () => text("get_order", o).split("\n").find((l) => /^Cancel(?: the whole order)?: /.test(l))!;
    // Beside points that came back to the account and stay there.
    o.cancel = whole;
    o.items[1].cancel = { ...whole, penalty: usd("0.00"), refund: usd("16.02"), returnsCoupon: null, returnsPoints: 398 };
    const loses = (points: string, what = "order") => `; the user loses the ${points} this ${what} would still earn (only after the user's yes: `;
    assert.ok(cancelOf().includes(`refund USD 448.67 and 11,132 points; the coupon does not come back${loses("3,244 points")}`), cancelOf());
    const items = text("get_order", o).split("\n").filter((l) => l.startsWith("Cancel this item: "));
    assert.ok(items[0]!.includes(loses("3,244 points", "item")), items[0]);
    assert.match(items[1]!, /, refund USD 16\.02 and 398 points \(only /);
    // Due by now, and more than one of them.
    o.items[0].earns.state = "due";
    o.items[1].earns.state = "ahead";
    assert.ok(cancelOf().includes(loses("3,324 points")), cancelOf());
    // An item that is over has none to lose.
    Object.assign(o, { status: "partial" });
    Object.assign(o.items[1], { status: "cancelled", cancel: { ...whole, blockedBy: "order_status", penalty: null, refund: null, returnsCoupon: null, returnsPoints: null } });
    assert.ok(cancelOf().includes(loses("3,244 points")), cancelOf());
    // Not said by the answer, not said here.
    for (const earns of [null, undefined]) {
      o.items[0].earns = earns;
      assert.match(cancelOf(), /; the coupon does not come back \(only /);
    }
    // Nothing is paid yet: an order that is closed has nothing to lose.
    assert.doesNotMatch(line(text("create_order", data("order-points")), "Cancel: "), /user loses/);
  });

  it("points used, and no word of how many come back: the cancel says that it isn't known", () => {
    const UNKNOWN = "how many points come back isn't known now";
    const o = data("order-points-earned");
    const whole = { blockedBy: null, penalty: usd("216.33"), refund: usd("448.67"), returnsCoupon: false };
    delete o.items[0].cancel.returnsPoints;
    o.cancel = whole;
    o.items[1].earns = null;
    o.items[0].earns = null;
    const cancelOf = (start: string) => line(text("get_order", o), start);
    assert.ok(cancelOf("Cancel this item: ").includes(`refund USD 432.65; ${UNKNOWN}; the coupon does not come back (only `), cancelOf("Cancel this item: "));
    assert.ok(cancelOf("Cancel the whole order: ").includes(`refund USD 448.67; ${UNKNOWN}; the coupon does not come back (only `), cancelOf("Cancel the whole order: "));
    // One that can't be read is as one that isn't there.
    o.items[0].cancel.returnsPoints = "10734";
    assert.ok(cancelOf("Cancel this item: ").includes(UNKNOWN));
    // An item that used none has none to ask about.
    o.items[0].points = null;
    assert.doesNotMatch(cancelOf("Cancel this item: "), /points/);
    // The payment is only held.
    const held = data("order-points-earned");
    Object.assign(held, { status: "confirming", history: null });
    Object.assign(held.payment, { status: "authorized", charged: null });
    held.items[0].cancel = { blockedBy: null, penalty: usd("0.00"), refund: usd("648.98"), returnsCoupon: true };
    held.items[0].earns = null;
    assert.ok(
      line(text("get_order", held), "Cancel this item: ").includes(` will not be charged; ${UNKNOWN}; the coupon goes back to the user's account (only `),
    );
    // Cancelled, and still to be settled.
    const cancelled = data("order-points-cancelled");
    delete cancelled.items[0].cancelled.returnedPoints;
    assert.match(text("get_order", cancelled), /^Cancelled 2026-12-17 08:00 UTC: penalty kept USD 215\.00, refund USD 430\.00; how many points come back isn't known now; the coupon is used$/m);
  });

  /** The last lines of what happened to `o`. */
  const happened = (o: Json, lines: number) => text("get_order", o).split("\n\n").find((block) => block.startsWith("What happened"))!.split("\n").slice(-lines);

  it("a refund says its points are back, and only of its money that it is on its way", () => {
    const refund: Json = { type: "refund", at: "2026-10-24T08:01:00Z", amount: usd("241.41"), status: "succeeded", succeededAt: "2026-10-26T02:15:00Z", points: 16500 };
    parsesBoth(orderEvent, refund);
    const said = () => happened({ ...data("order-points-rebooked"), history: [refund] }, 1)[0];
    assert.equal(said(), "- 2026-10-24 08:01 UTC: refund of USD 241.41, returned 2026-10-26 02:15 UTC; 16,500 points, back in the user's account");
    Object.assign(refund, { status: "pending", succeededAt: null });
    assert.equal(said(), "- 2026-10-24 08:01 UTC: refund of USD 241.41, on its way; 16,500 points, back in the user's account");
    // None said, or none that can be read: as before points.
    for (const points of [null, undefined, 0, -1, 1.5, "16500", {}]) {
      refund.points = points;
      assert.equal(said(), "- 2026-10-24 08:01 UTC: refund of USD 241.41, on its way", String(points));
    }
  });

  it("a price drop says in one line what it saved and how much of it comes back in money and in points, which add up", () => {
    const rebooked = data("order-points-rebooked");
    const drop = rebooked.history.at(-1);
    parsesBoth(orderEvent, drop);
    delete drop.was;
    assert.equal(Number(drop.saved.amount), Number(drop.returned.amount.amount) + Number(drop.returned.points.off.amount));
    const LOWERED = "- 2026-10-24 08:00 UTC: price lowered: the same stay rebooked for USD 90.00 less";
    assert.deepEqual(happened(rebooked, 1), [`${LOWERED}: USD 60.00, returned 2026-10-26 02:15 UTC; 3,000 points (USD 30.00), back in the user's account`]);
    Object.assign(drop.returned, { status: "pending", succeededAt: null });
    assert.deepEqual(happened(rebooked, 1), [`${LOWERED}: USD 60.00, on its way; 3,000 points (USD 30.00), back in the user's account`]);
    // Paid without points: all of it in money.
    Object.assign(drop.returned, { amount: usd("90.00"), points: null });
    parsesBoth(orderEvent, drop);
    assert.deepEqual(happened(rebooked, 1), [`${LOWERED}: USD 90.00, on its way`]);
    // Not said, or not readable: a refund event says it, as before, and the rest of the history stays.
    for (const returned of [null, undefined, {}, "soon", { ...drop.returned, points: 3000 }]) {
      drop.returned = returned;
      assert.deepEqual(happened(rebooked, 1), [LOWERED], JSON.stringify(returned));
    }
  });

  it("a price drop ends with the price it came off and the points used then", () => {
    const rebooked = data("order-points-rebooked");
    const drop = rebooked.history.at(-1);
    const { saved, returned, was } = drop;
    const said = () => happened(rebooked, 1)[0];
    const LOWERED = "- 2026-10-24 08:00 UTC: price lowered: the same stay rebooked for USD 90.00 less";
    const BACK = ": USD 60.00, returned 2026-10-26 02:15 UTC; 3,000 points (USD 30.00), back in the user's account";
    // The price before the points, as on the order's Points line: less what the drop saved, it is the one there.
    assert.equal(said(), `${LOWERED}${BACK}. It was USD 900.00, with 30,000 points used`);
    assert.equal(Number(was.total.amount) + Number(was.points.off.amount) - Number(saved.amount), 810);
    assert.match(text("get_order", rebooked), /^Points: USD 270\.00 off USD 810\.00, with 27,000 points$/m);
    // The words a model was tested with, on the order it read.
    drop.was = { total: usd("163.43"), points: { used: 5000, off: usd("50.00") } };
    assert.equal(said(), `${LOWERED}${BACK}. It was USD 213.43, with 5,000 points used`);
    drop.was = { total: usd("213.43"), points: null };
    parsesBoth(orderEvent, drop);
    assert.equal(said(), `${LOWERED}${BACK}. It was USD 213.43`);
    drop.returned = null;
    assert.equal(said(), `${LOWERED}. It was USD 213.43`);
    // With a coupon the price is what it left, as on the Points line. Another item's coupon is not this one's.
    Object.assign(drop, { returned, was });
    const [item] = rebooked.items;
    item.discount = usd("100.00");
    assert.equal(said(), `${LOWERED}${BACK}. It was USD 900.00 after the coupon, with 30,000 points used`);
    drop.was = { total: usd("900.00"), points: null };
    assert.equal(said(), `${LOWERED}${BACK}. It was USD 900.00 after the coupon`);
    rebooked.items = [{ ...item, discount: null }, { ...item, itemId: "itm_AnotherStay000000000" }];
    assert.match(said()!, /\. It was USD 900\.00$/);
    rebooked.items = [{ ...item, discount: null }];
    // Each of two drops has its own.
    drop.returned = returned;
    drop.was = was;
    const second = { ...drop, at: "2026-10-28T08:00:00Z", was: { total: usd("540.00"), points: { used: 27000, off: usd("270.00") } } };
    rebooked.history.push(second);
    assert.deepEqual(happened(rebooked, 2).map((l) => l.split(". It was ")[1]), ["USD 900.00, with 30,000 points used", "USD 810.00, with 27,000 points used"]);
    rebooked.history.pop();
    // Not known, or not readable: the rest of the line stays.
    const eur = { amount: "300.00", currency: "EUR" };
    for (const bad of [null, undefined, {}, "soon", { total: usd("600.00") }, { ...was, points: 30000 }, { ...was, points: { used: 30000, off: eur } }]) {
      drop.was = bad;
      assert.equal(said(), `${LOWERED}${BACK}`, JSON.stringify(bad));
    }
  });

  it("a payment only held is not refunded, and its points go back all the same", () => {
    const held = data("order-points-earned");
    Object.assign(held, { status: "confirming", history: null });
    Object.assign(held.payment, { status: "authorized", charged: null });
    Object.assign(held.items[1], { status: "confirming", earns: null });
    const cancel = held.items[0].cancel;
    Object.assign(cancel, { penalty: usd("0.00"), refund: usd("648.98"), returnsPoints: 16102, returnsCoupon: true });
    const cancelOf = () => line(text("get_order", held), "Cancel this item: ");
    assert.match(cancelOf(), /: penalty USD 0\.00, and USD 648\.98 will not be charged; the coupon and 16,102 points go back to the user's account; the user loses the 3,244 points this item would still earn \(only /);
    held.items[0].earns = null;
    cancel.returnsCoupon = null;
    cancel.returnsPoints = 1;
    assert.match(cancelOf(), / will not be charged; 1 point goes back to the user's account \(only /);
    cancel.returnsCoupon = false;
    cancel.returnsPoints = 5000;
    assert.match(cancelOf(), / will not be charged; 5,000 points go back to the user's account; the coupon does not come back \(only /);
    Object.assign(held.items[0], {
      status: "cancelled",
      cancel: { blockedBy: "order_status", penalty: null, refund: null, returnsCoupon: null, returnsPoints: null },
      cancelled: { at: "2026-12-10T10:00:00Z", penalty: usd("0.00"), refund: usd("648.98"), returnedPoints: 16102 },
    });
    assert.match(text("get_order", held), /^Cancelled .*: penalty kept USD 0\.00, and USD 648\.98 was never charged; 16,102 points go back to the user's account$/m);
    held.items[0].cancelled.returnedPoints = 1;
    assert.match(text("get_order", held), /^Cancelled .* was never charged; 1 point goes back to the user's account$/m);
  });

  it("an order that ended unpaid says once what the user can use again, and only what the answer says is back", () => {
    for (const status of ["closed", "expired"]) {
      const over = data("order-points");
      Object.assign(over, { status, cancel: over.items[0].cancel });
      Object.assign(over.payment, { url: null, expiresAt: null });
      for (const i of over.items) i.status = status;
      const said = (coupon: unknown, points: unknown) => {
        const o = { ...over, coupon: { ...over.coupon, returned: coupon }, points: { ...over.points, returned: points } };
        if (points !== 5) parsesBoth(order, o);
        const lines = text("get_order", o).split("\n");
        const from = lines.findIndex((l) => l.startsWith("Coupon: "));
        return lines.slice(from, lines.findIndex((l) => l.startsWith("Cancel: "))).map((l) => l.replace(/^(?:Coupon: .* named "First stay 10%"|Points: .* on item 2\))/, "…"));
      };
      assert.deepEqual(said("back", "back"), ["…", "…", "The coupon and the points can be used again."]);
      assert.deepEqual(said("back", null), ["…", "…; nothing was booked, so this order doesn't use the points", "The coupon can be used again."]);
      assert.deepEqual(said(null, "back"), ["…; nothing was booked, so this order doesn't use the coupon", "…", "The points can be used again."]);
      // Replaced by an order that uses them, say: nothing is promised.
      for (const unsaid of [null, undefined, 5]) assert.deepEqual(said(null, unsaid), ["…; nothing was booked, so this order doesn't use the coupon", "…; nothing was booked, so this order doesn't use the points"]);
    }
    // Any other order says it as before, whatever this says.
    const paid = data("order-points-earned");
    const before = text("get_order", paid);
    paid.points.returned = "back";
    assert.equal(text("get_order", paid), before);
  });

  it("a cancellation that kept a penalty says what it kept of the points, and that the coupon is used; a free one neither", () => {
    const o = data("order-points-cancelled");
    const [item] = o.items;
    const cancelledLine = () => line(text("get_order", o), "Cancelled ").replace(/^Cancelled .*?: /, "");
    assert.ok(item.discount && item.points.used === 16500);
    assert.equal(cancelledLine(), "penalty kept USD 215.00 and 5,500 points, refund USD 430.00 and 11,000 points; the coupon is used");
    Object.assign(item.cancelled, { penalty: usd("645.00"), refund: usd("0.00"), returnedPoints: 0 });
    assert.equal(cancelledLine(), "penalty kept USD 645.00 and 16,500 points, refund USD 0.00; the coupon is used");
    item.discount = null;
    assert.equal(cancelledLine(), "penalty kept USD 645.00 and 16,500 points, refund USD 0.00");
    item.points.used = 1;
    assert.equal(cancelledLine(), "penalty kept USD 645.00 and 1 point, refund USD 0.00");
    // How many it used isn't known: none is named.
    delete item.points;
    assert.equal(cancelledLine(), "penalty kept USD 645.00, refund USD 0.00");
    Object.assign(item, { points: null });
    item.cancelled.returnedPoints = null;
    assert.equal(cancelledLine(), "penalty kept USD 645.00, refund USD 0.00");
    const free = data("order-points-cancelled");
    Object.assign(free.items[0].cancelled, { penalty: usd("0.00"), refund: usd("645.00"), returnedPoints: 16500 });
    assert.match(line(text("get_order", free), "Cancelled "), /: penalty kept USD 0\.00, refund USD 645\.00 and 16,500 points$/);
  });

  it("closing an unpaid order puts them back; one closed says that it doesn't use them, and one whose booking failed that they go back, which holds before they have", () => {
    const unpaid = data("order-points");
    assert.match(line(text("create_order", unpaid), "Cancel: "), /: nothing was paid, so cancelling costs nothing and closes the order; the coupon and 16,500 points go back to the user's account \(only after /);
    for (const status of ["closed", "expired"]) {
      const over = data("order-points");
      Object.assign(over, { status, cancel: over.items[0].cancel });
      Object.assign(over.payment, { url: null, expiresAt: null });
      for (const i of over.items) i.status = status;
      const rendered = text("get_order", over);
      assert.match(rendered, /^Points: USD 165\.00 off after the coupon, with 16,500 points \(16,102 on item 1; 398 on item 2\); nothing was booked, so this order doesn't use the points$/m);
      assert.doesNotMatch(rendered, /^Earns/m);
    }
    // Paid, and no item of it went through: its points do go back.
    const failed = data("order-points-earned");
    failed.status = "failed";
    for (const i of failed.items) Object.assign(i, { status: "failed", failure: { reason: "offer_unavailable" }, earns: null, cancel: { ...i.cancel, blockedBy: "order_status", penalty: null, refund: null, returnsCoupon: null, returnsPoints: null } });
    assert.match(text("get_order", failed), /^Points: .*; nothing was booked, so they go back to the user's account$/m);
    // One item failed: its own go back, and the other's are used.
    const partial = data("order-points-earned");
    partial.status = "partial";
    Object.assign(partial.items[1], { status: "failed", failure: { reason: "offer_unavailable" }, earns: null, cancel: { ...partial.items[1].cancel, blockedBy: "order_status" } });
    assert.match(text("get_order", partial), /^Points: .* \(16,102 on item 1; 398 on item 2, which go back, as it failed\)$/m);
    partial.items[1].points.used = 1;
    assert.match(text("get_order", partial), /; 1 on item 2, which goes back, as it failed\)$/m);
  });

  it("the terms say what a late cancellation costs in points too, on an order; a list of offers keeps to the money", () => {
    const o = data("order-points");
    const terms = () => line(text("create_order", o), "Terms: ");
    assert.match(terms(), /^Terms: free cancellation until 2026-12-16 16:00 UTC, then cancelling costs USD 216\.33 and 5,368 points · instant /);
    const { cancellation } = o.items[0].hotel;
    cancellation.penalties.push({ startsAt: "2026-12-18T07:00:00Z", amount: usd("648.98"), points: 16102 });
    assert.match(terms(), /, then cancelling costs USD 216\.33 and 5,368 points; USD 648\.98 and 16,102 points from 2026-12-18 07:00 UTC · /);
    // None kept, none said and none that can be read are the money alone.
    const [{ points: _gone, ...penalty }] = cancellation.penalties;
    for (const points of [0, null, undefined, -1, "5368"]) {
      cancellation.penalties = [points === undefined ? penalty : { ...penalty, points }];
      if (typeof points !== "string" && points !== -1) parsesBoth(order, o);
      assert.match(terms(), /, then cancelling costs USD 216\.33 · instant /, String(points));
    }
    assert.doesNotMatch(text("get_hotel_offers", data("offers-points")), /cancelling costs [^·]*points/);
  });

  // The last question before the cancellation, asked again. An error doesn't say how many points were used, and
  // the money alone would read as a lower price than the order gave.
  it("items cancelled together add up their points, and their penalty says that some may not come back", () => {
    const cancel = (penalty: string, refund: string, returnsPoints: number | null) => ({ blockedBy: null, penalty: usd(penalty), refund: usd(refund), returnsCoupon: null, returnsPoints });
    const items = (...cancels: unknown[]) => cancels.map((c, i) => ({ itemId: data("order-points").items[i].itemId, cancel: c }));
    const changed = (list: unknown[]) =>
      renderError({ error: { code: "cancellation_changed", message: "changed", retryable: false, requestId: "req_1", details: { orderId: "ord_TokyoBundle000000000", status: "confirmed", cancel: cancel("216.33", "448.67", 11132), items: list } } }, 409);
    assert.match(changed(items(cancel("216.33", "432.65", 10734), cancel("0.00", "16.02", 398))), /^Cancel these items: can cancel now: penalty USD 216\.33 and any points that don't come back, refund USD 448\.67 and 11,132 points \(only after /m);
    assert.match(changed(items(cancel("216.33", "432.65", 10734), cancel("0.00", "16.02", null))), /: penalty USD 216\.33 and any points that don't come back, refund USD 448\.67 and 10,734 points \(only /);
    // None used, or nothing kept.
    assert.match(changed(items(cancel("216.33", "432.65", null), cancel("0.00", "16.02", null))), /: penalty USD 216\.33, refund USD 448\.67 \(only /);
    assert.match(changed(items(cancel("0.00", "648.98", 16102), cancel("0.00", "16.02", 398))), /: penalty USD 0\.00, refund USD 665\.00 and 16,500 points \(only /);
    // One whose points aren't known is not left out of the sum in silence.
    const { returnsPoints: _gone, ...unknown } = cancel("0.00", "16.02", null);
    for (const known of [10734, 0, null]) {
      assert.match(changed(items(cancel("216.33", "432.65", known), unknown)), /: penalty USD 216\.33, refund USD 448\.67; how many points come back isn't known now \(only /, String(known));
    }
    assert.match(changed([]), /^Cancel: can cancel now: penalty USD 216\.33 and any points that don't come back, refund USD 448\.67 and 11,132 points \(only /m);
  });
});

/*
 * Every place an answer can say something of points, found by what stands
 * around it, with `put` in place of what it says.
 */
function atEveryPlace(value: unknown, put: (key: "points" | "earns" | "returnsPoints" | "returnedPoints" | "held" | "moreThanOffered" | "coupon" | "afterDiscounts") => unknown): unknown {
  // A change of the points is a place of its own: without points there is none.
  const isChange = (v: unknown) => typeof v === "object" && v !== null && (v as Json).field === "points";
  if (Array.isArray(value)) {
    return value.flatMap((v) => (!isChange(v) ? [atEveryPlace(v, put)] : put("points") === undefined ? [] : [{ ...v, previous: put("points"), current: put("points") }]));
  }
  if (typeof value !== "object" || value === null) return value;
  const v = value as Json;
  const out: Json = Object.fromEntries(Object.entries(v).map(([k, inner]) => [k, atEveryPlace(inner, put)]));
  const has = (...keys: string[]) => keys.every((k) => k in v);
  if (has("offerId", "perRoomNight") || has("offerId", "installWithinDays") || has("itemId", "display")) {
    out.points = put("points");
    out.earns = put("earns");
  }
  if (has("orderId", "items", "payment") || has("coverage", "pricing")) out.points = put("points");
  if (has("orderId", "items", "payment")) out.moreThanOffered = put("moreThanOffered");
  if (has("coverage", "pricing") || has("hotels", "unavailable") || Array.isArray(v.offers)) out.held = put("held");
  if (has("blockedBy", "penalty")) out.returnsPoints = put("returnsPoints");
  if (has("at", "penalty", "refund") && !("type" in v)) out.returnedPoints = put("returnedPoints");
  if (v.type === "refund") out.points = put("points");
  if (has("priceMatchId", "given")) Object.assign(out, { coupon: put("coupon"), points: put("points") });
  if (has("watchId", "seenTotal")) out.afterDiscounts = put("afterDiscounts");
  return out;
}

describe("a price match and a price watch with a coupon and points", () => {
  it("a match gives the charge on the same offer, what comes off and the price before", () => {
    for (const status of ["matched", "partial"]) {
      const match: Json = { ...data("price-match-points-matched"), status };
      const book = () => line(text("get_price_match", match), "To book: ");
      const call = "To book: call create_order with offer off_BundRiverDeluxe00000.";
      assert.equal(book(), call + ' USD 69.00 total after coupon "Price match" (-USD 5.81) and 1,000 points (-USD 10.00), USD 84.81 before.');
      const wrong = { name: "Other", discount: { currency: "EUR", amount: "1.00" }, total: { currency: "EUR", amount: "78.00" } };
      assert.doesNotMatch(text("get_price_match", { ...match, coupon: wrong }), /EUR/);
      match.points.total = { amount: "69.00", currency: "EUR" };
      assert.equal(book(), call + ' USD 79.00 total after coupon "Price match" (-USD 5.81), USD 84.81 before.');
      match.points = null;
      match.coupon = null;
      assert.equal(book(), "");
      delete match.points;
      delete match.coupon;
      assert.equal(book(), call + " The total with it couldn't be read this time.");
    }
  });

  it("uses the discount amounts, even without compared, and preserves whole units", () => {
    const declined = { ...data("price-match-declined-unreadable"), coupon: null };
    const yen = (amount: string) => ({ amount, currency: "JPY" });
    const points = { used: 50, total: yen("1234"), off: yen("76") };
    assert.match(text("get_price_match", { ...declined, points }), /JPY 1234 total after 50 points \(-JPY 76\), JPY 1310 before\.$/);
    const coupon = { name: "Welcome", discount: yen("100"), total: usd("79.00") };
    assert.doesNotMatch(text("get_price_match", { ...declined, coupon }), /total after/);
    // A coupon that couldn't be read can be part of what comes off.
    assert.doesNotMatch(text("get_price_match", { ...declined, coupon: undefined, points }), /total after|before\.$/);
  });

  it("one declined for the coupon gives the price with it", () => {
    const declined = data("price-match-points-declined");
    const said = text("get_price_match", declined);
    assert.equal(line(said, "Why: "), "Why: when Fortrip checked, a coupon in the user's account took at least as much off as a match could.");
    assert.ok(said.endsWith('\nOffer off_BundRiverDeluxe00000 stays as it was, USD 66.33 total after coupon "First stay 10%" (-USD 8.48) and 1,000 points (-USD 10.00), USD 84.81 before.'), said);
    assert.match(said, /^Note from the check: "The page on /m);
    // Points take as much off a match, so another reason gives them too.
    const higher = text("get_price_match", { ...declined, reason: "not_lower", coupon: null, points: { ...declined.points, total: usd("74.81") } });
    assert.ok(higher.endsWith("stays as it was, USD 74.81 total after 1,000 points (-USD 10.00), USD 84.81 before."), higher);
    // Not read this time, or used since: the reason points to no price.
    const { coupon: _coupon, points: _points, ...unread } = declined;
    for (const answer of [unread, { ...unread, coupon: null, points: null }])
      assert.ok(text("get_price_match", answer).endsWith("\nOffer off_BundRiverDeluxe00000 stays as it was."));
  });

  it("a match being checked says nothing of them", () => {
    const { coupon, points } = data("price-match-points-declined");
    const checking = data("price-match-checking");
    assert.equal(text("get_price_match", { ...checking, coupon, points }), text("get_price_match", checking));
  });

  it("a watch compares the price before them, and gives what the user would be charged now beside the price that counts now", () => {
    const [watching, dropped] = text("watch_price", data("price-watch-points-listed")).split("\n").filter((l) => l.startsWith("- "));
    assert.match(watching!, / · compared with USD 320\.00 before any coupon or points \(USD 123\.00 with those the user can use now\), as offered /);
    assert.match(dropped!, / · USD 756\.00 before any coupon or points \(USD 591\.00 with those the user can use now\), on .*; it was USD 840\.00 before any coupon or points, as offered /);
    const [watch] = data("price-watch-points-listed").watches;
    const started = { ...data("price-watch-points-listed"), outcome: "started", watch };
    assert.match(line(text("watch_price", started), "Compared with: "), /^Compared with: USD 320\.00 before any coupon or points \(USD 123\.00 with those the user can use now\), as offered /);
  });
});

describe("without points, nothing changes", () => {
  /** The fixtures from before points: what each reads is its `.txt`, which
   *  `render.test.ts` holds. */
  const before = readdirSync(DIR)
    .filter((f) => f.endsWith(".json") && !/-points(?:-|\.)/.test(f))
    .map((f) => f.replace(/\.json$/, ""));
  const render = (f: Fixture, surface: RenderSurface) => ("tool" in f ? renderToolResult(f.tool, f.data, surface) : renderError(f.envelope, f.status, surface));
  const SURFACES = ["mcp", "cli"] as const;
  it("null everywhere, and nothing held, reads as an answer from before points, byte for byte", () => {
    let places = 0;
    for (const name of before) {
      const fixture = load(name);
      const nulls = atEveryPlace(fixture, (key) => {
        places++;
        if (key === "coupon" && "tool" in fixture) return fixture.data.coupon ?? null;
        return key === "held" ? [] : null;
      }) as Fixture;
      assert.equal(`${render(nulls, "mcp")}\n`, readFileSync(new URL(`${name}.txt`, DIR), "utf8"), name);
      for (const surface of SURFACES) assert.equal(render(nulls, surface), render(fixture, surface), `${name} ${surface}`);
    }
    assert.ok(places > 100, `${places} places`);
  });

  it("points that don't parse cost no offer, eSIM, search, order or error its text", () => {
    const names = [...before, ...readdirSync(DIR).filter((f) => /-points(?:-|\.).*json$|-points\.json$/.test(f)).map((f) => f.replace(/\.json$/, ""))];
    for (const name of names) {
      const fixture = load(name);
      const without = atEveryPlace(fixture, () => undefined) as Fixture;
      for (const bad of [{}, "16500", -1, 1.5, [], { used: "16500", off: usd("165.00"), total: usd("645.00") }, { points: 50, worth: "0.50", on: null, state: "ahead" }]) {
        const broken = atEveryPlace(fixture, () => bad) as Fixture;
        for (const surface of SURFACES) assert.equal(render(broken, surface), render(without, surface), `${name} ${surface} ${JSON.stringify(bad)}`);
      }
    }
  });

  it("a blocked cancel that still counts points reads as one that doesn't", () => {
    const o = data("order-points-earned");
    const rendered = text("get_order", o);
    o.cancel.returnsPoints = 5;
    o.items[1].cancel.returnsPoints = 0;
    assert.equal(text("get_order", o), rendered);
    const refused = load("error-not-cancellable-points") as { status: number; envelope: { error: Json } };
    const before = render(refused, "mcp");
    refused.envelope.error.details.cancel.returnsPoints = 0;
    refused.envelope.error.details.items[1].cancel.returnsPoints = 5;
    assert.equal(render(refused, "mcp"), before);
  });

  it("an offer whose only change is one that can't be read is still shown, and the user still asked", () => {
    const changed = load("error-offer-changed-points") as { status: number; envelope: { error: Json } };
    const { details } = changed.envelope.error;
    details.changes = [{ field: "points", previous: { used: "16500" }, current: null, worse: true }];
    const rendered = render(changed, "mcp");
    assert.match(rendered, /^Offer off_BundKingBefore000000 changed:\nNew offer:\nOffer off_BundKingBreakfast000 .* · USD 645\.00 total after /m);
    assert.match(rendered, /^Show the user these changes, then end your reply by asking them whether to order the new offer, and wait for their answer before ordering it\.$/m);
    assert.doesNotMatch(rendered, /Details: |16500/);
  });
});

describe("what the tools say of points before a call", () => {
  const description = (name: string) => toolsFor({ tokenPay: false }).find((t) => t.name === name)!.description;

  it("ordering uses them by itself, as it does the coupon; their account is where to ask how many there are", () => {
    assert.match(description("create_order"), /\. The best coupon and the points in the user's account come off by themselves\. The answer is the order/);
    assert.match(description("manage_account"), /^Use this when the user asks what coupons or points they have, /);
    assert.doesNotMatch(description("list_orders"), /point|coupon/);
  });
});
