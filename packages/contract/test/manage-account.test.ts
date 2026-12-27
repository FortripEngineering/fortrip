import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { strictOutput } from "../src/conventions/open.ts";
import { accountSummary, manageAccountInput, REDEEM_OUTCOMES, REDEEM_REFUSALS, renderToolResult } from "../src/index.ts";

/*
 * What the user has to take off a price and what brings more. A wrong word
 * here is money they think they have, or a code they give up on.
 */

type Json = Record<string, any>;

const data = (name = "manage-account") => JSON.parse(readFileSync(new URL(`./fixtures/v1/${name}.json`, import.meta.url), "utf8")).data as Json;
const text = (value: unknown, surface: "mcp" | "cli" = "mcp") => renderToolResult("manage_account", value, surface);
const usd = (amount: string) => ({ amount, currency: "USD" });
const parses = (value: unknown) => {
  assert.deepEqual(accountSummary.parse(value), value);
  assert.deepEqual(strictOutput(accountSummary).parse(value), value);
};

const UNREAD = "Not all of the user's coupons and points could be read just now: there may be more.";
const NO_CODE = "no code is needed";

describe("what manage_account is asked", () => {
  it("nothing, or one code to redeem", () => {
    assert.deepEqual(manageAccountInput.parse({}), {});
    assert.deepEqual(manageAccountInput.parse({ redeem: "SPRING15", locale: "zh" }), { redeem: "SPRING15", locale: "zh" });
    for (const bad of [{ redeem: "" }, { redeem: "x".repeat(65) }, { code: "SPRING15" }]) assert.equal(manageAccountInput.safeParse(bad).success, false, JSON.stringify(bad));
  });
});

describe("what the user has", () => {
  it("keeps a booking restriction with a coupon named on the redemption line", () => {
    const account = data("manage-account-redeemed");
    account.redeemed.coupons[0].onlyFor = 'Booking "A"\nSecond line';
    account.coupons = null;
    assert.ok(text(account).split("\n")[0]!.includes("only for " + JSON.stringify('Booking "A" Second line')));
  });

  it("is each coupon with its terms, the points, what an unpaid order holds, and that they need no code", () => {
    parses(data());
    assert.equal(
      text(data()).split("\n\n")[0],
      [
        "Coupons the user can use now:",
        "- USD 20.00 off one of an order's hotels, when it comes to USD 100.00 or more, named \"Welcome coupon\", until 2027-01-31",
        "- 10% off an order's hotels and eSIMs (USD 50.00 off at most), named \"Member discount\"",
        "Points the user can use now: 4,575, worth USD 45.75, until 2027-12-26; 3,244 more to come from what they already booked.",
        "An order takes the one coupon that takes the most off, then points for part of the rest, by itself: no code is needed.",
        'Unpaid order FT-BTK8UDA9 holds the coupon "First stay 10%" and 11,925 points until 2026-12-10 11:20 UTC, or until it is cancelled.',
      ].join("\n"),
    );
    const first = data();
    first.coupons = [{ ...first.coupons[1], firstOrderOnly: true }];
    assert.match(text(first), /^- 10% off an order's hotels and eSIMs \(USD 50\.00 off at most\), on a first order only, named "Member discount"$/m);
  });

  it("only what they have is said to come off by itself", () => {
    const says = (change: Json) => text({ ...data(), ...change }).split("\n").filter((line) => line.includes(NO_CODE));
    assert.deepEqual(says({ points: null }), ["An order takes the one coupon that takes the most off by itself: no code is needed."]);
    assert.deepEqual(says({ coupons: [] }), ["An order takes points for part of its price by itself: no code is needed."]);
    assert.deepEqual(says({ coupons: [], points: null }), []);
  });

  it("none is said as none, and what can't be read as that", () => {
    const none = { ...data(), coupons: [], points: null, held: [] };
    parses(none);
    assert.equal(text(none).split("\n\n")[0], "Coupons the user can use now: none.\nPoints the user can use now: none.");
    const zero = { balance: 0, worth: usd("0.00"), lastDay: null };
    assert.match(text({ ...none, points: { ...zero, coming: 0 } }), /^Points the user can use now: none\.$/m);
    // None now, but some on the way.
    const coming = text({ ...none, points: { ...zero, coming: 1 } });
    assert.match(coming, /^Points the user can use now: none; 1 to come from what they already booked\.$/m);
    assert.ok(!coming.includes(NO_CODE));

    const { points: _points, ...without } = data();
    for (const [unread, isListed, isCounted] of [
      [{ ...data(), coupons: null, held: null }, false, true],
      [{ ...without, held: null }, true, false],
      [{ ...without, coupons: null, held: null }, false, false],
      [{ ...data(), held: null }, true, true],
    ] as const) {
      parses(unread);
      const said = text(unread);
      assert.equal(said.split(UNREAD).length, 2, said);
      assert.equal(said.includes("Coupons the user can use now"), isListed);
      assert.equal(said.includes("Points the user can use now"), isCounted);
      assert.doesNotMatch(said, /none|merchant/);
    }
  });

  it("points or held that can't be read cost the rest nothing", () => {
    for (const bad of [{}, "many", -1]) {
      const said = text({ ...data(), points: bad });
      assert.ok(said.includes("Welcome coupon") && said.includes(UNREAD) && !said.includes("Points the user can use now"), said);
    }
    for (const bad of [{}, [{ until: "soon" }], "FT-BTK8UDA9"]) {
      const said = text({ ...data(), held: bad });
      assert.ok(said.includes("Welcome coupon") && said.includes(UNREAD) && !said.includes("merchant"), said);
    }
  });

  it("many coupons are counted past the first twenty", () => {
    const many = data();
    many.coupons = Array.from({ length: 23 }, (_, i) => ({ ...many.coupons[1], name: `Coupon ${i + 1}` }));
    const said = text(many);
    assert.equal(said.match(/^- 10% off /gm)?.length, 20);
    assert.match(said, /named "Coupon 20"\n- and 3 more\nPoints /);
  });
});

describe("the invite link", () => {
  const LINK = "Invite link, for the user to send to friends: https://www.fortrip.ai/redeem/FRIEND7KQ2MX";
  const FRIEND = "A friend new to Fortrip who signs up with it gets a coupon: 10% off an order's hotels (USD 100.00 off at most), on a first order only.";
  const USER = "Once the first hotel stay that friend booked with Fortrip is over, the user gets 3,000 points, worth USD 30.00.";
  const end = (invite: unknown) => text({ ...data(), invite }).split("\n\n").at(-1);

  it("comes with what it brings each side, and only that", () => {
    const { invite } = data();
    assert.equal(end(invite), `${LINK}\n${FRIEND}\n${USER}`);
    assert.equal(end({ ...invite, friendGets: null }), `${LINK}\n${USER}`);
    assert.equal(end({ ...invite, userGets: null }), `${LINK}\n${FRIEND}`);
    // So that nobody is told there is something in it.
    assert.equal(end({ ...invite, friendGets: null, userGets: null }), `${LINK}\nRight now it brings neither of them anything.`);
    for (const change of [{ friendGets: null }, { userGets: null }]) parses({ ...data(), invite: { ...invite, ...change } });
  });

  it("that couldn't be read is said to be there", () => {
    assert.equal(end(null), "The user's invite link couldn't be read just now.");
  });
});

describe("a code the user asked to redeem", () => {
  const said = (redeemed: Json) => {
    const value = { ...data("manage-account-redeemed"), redeemed: { ...data("manage-account-redeemed").redeemed, ...redeemed } };
    parses(value);
    return text(value).split("\n\n")[0];
  };
  const [coupon] = data("manage-account-redeemed").redeemed.coupons;

  it("is said first, by the name of what it gave: its terms are in the list", () => {
    assert.equal(said({}), 'Code "SPRING15" is redeemed: the user now has the coupon "Spring 15%".');
    assert.match(text(data("manage-account-redeemed")), /^- 15% off .*, named "Spring 15%", until 2027-03-31$/m);
    assert.equal(said({ coupons: [coupon, { ...coupon, name: "B" }, { ...coupon, name: "C" }] }), 'Code "SPRING15" is redeemed: the user now has the coupons "Spring 15%", "B" and "C".');
    assert.equal(said({ coupons: null }), 'Code "SPRING15" is redeemed: the user now has what it gives.');
    assert.equal(said({ outcome: "already_redeemed" }), 'Code "SPRING15" was redeemed before, and the user still has the coupon "Spring 15%". Nothing changed.');
  });

  it("whose coupon is in neither list says that it can't be used now", () => {
    const { redeemed, held } = data("manage-account-redeemed");
    const now = (change: Json) => text({ ...data("manage-account-redeemed"), redeemed, held, ...change }).split("\n\n")[0];
    const paused = 'Code "SPRING15" is redeemed: the user now has the coupon "Spring 15%". It can\'t be used at the moment.';
    assert.equal(now({ coupons: [] }), paused);
    // Not where that isn't known, or an order holds it.
    const without = paused.replace(" It can't be used at the moment.", "");
    assert.equal(now({ coupons: null }), without);
    assert.equal(now({ coupons: [], held: null }), without);
    assert.equal(now({ coupons: [], held: [{ ...data().held[0], coupon: coupon.name }] }), without);
  });

  it("that gave nothing says why, in words for each reason", () => {
    const why = (reason: string | null) => said({ outcome: "refused", reason, coupons: [] })!;
    const words = REDEEM_REFUSALS.map((reason) => why(reason));
    assert.equal(new Set(words).size, REDEEM_REFUSALS.length);
    for (const line of words) assert.match(line, /^Code "SPRING15" gave nothing: [a-z][^:_]+\.$/);
    assert.equal(why("own_code"), "Code \"SPRING15\" gave nothing: it is the user's own invite code, which is for their friends.");
    // Of a newer server.
    const newer = (redeemed: Json) => text({ ...data(), redeemed: { code: "X1", outcome: "refused", reason: null, coupons: [], ...redeemed } }).split("\n\n")[0];
    assert.equal(newer({}), 'Code "X1" gave nothing: no reason given.');
    assert.equal(newer({ reason: "too_many" }), 'Code "X1" gave nothing: too_many.');
    assert.equal(newer({ reason: "Ask again!" }), 'Code "X1" gave nothing: a reason not recognized.');
    assert.equal(newer({ outcome: "waiting" }), 'Code "X1": waiting.');
  });

  it("outcomes are the three", () => {
    assert.deepEqual(REDEEM_OUTCOMES, ["redeemed", "already_redeemed", "refused"]);
  });
});

describe("a merchant account", () => {
  it("has none of it, and is told so once", () => {
    const merchant = {
      redeemed: { code: "SPRING15", outcome: "refused", reason: "merchant_account", coupons: [] },
      coupons: [],
      invite: null,
    };
    parses(merchant);
    assert.equal(
      text(merchant),
      'Code "SPRING15" gave nothing: a merchant account takes no coupons.\n\nThis is a merchant account: its orders take no coupons and no points, and it has no invite link.',
    );
    assert.equal(text({ ...merchant, redeemed: null }, "cli"), "This is a merchant account: its orders take no coupons and no points, and it has no invite link.");
  });
});
