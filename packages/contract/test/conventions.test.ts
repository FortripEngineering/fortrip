import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { money, requestMoney } from "../src/conventions/money.ts";
import {
  hotelId,
  itemId,
  offerId,
  orderId,
  orderIdOrItemOrReference,
  placeId,
  priceMatchId,
  roomTypeId,
} from "../src/conventions/ids.ts";
import {
  instant,
  localDate,
  localTime,
  timeZone,
} from "../src/conventions/time.ts";

const B62 = "aZ09aZ09aZ09aZ09aZ09";

describe("money", () => {
  it("accepts a decimal string with an uppercase ISO currency", () => {
    assert.equal(money.safeParse({ amount: "132.40", currency: "USD" }).success, true);
    assert.equal(money.safeParse({ amount: "90", currency: "CNY" }).success, true);
  });

  it("rejects numbers, exponents and lowercase currencies", () => {
    assert.equal(money.safeParse({ amount: 132.4, currency: "USD" }).success, false);
    assert.equal(money.safeParse({ amount: "1e3", currency: "USD" }).success, false);
    assert.equal(money.safeParse({ amount: "-1.00", currency: "USD" }).success, false);
    assert.equal(money.safeParse({ amount: "132.40", currency: "usd" }).success, false);
  });

  it("keeps unknown fields in a response Money", () => {
    const parsed = money.parse({ amount: "1.00", currency: "USD", extra: 1 });
    assert.deepEqual(parsed, { amount: "1.00", currency: "USD", extra: 1 });
  });

  it("takes a request Money in a currency we take, strict, naming the field", () => {
    const total = requestMoney("total");
    assert.equal(total.safeParse({ amount: "880.00", currency: "CNY" }).success, true);
    assert.equal(total.safeParse({ amount: "10.00", currency: "USD" }).success, true);
    assert.equal(total.safeParse({ amount: "10.00", currency: "EUR" }).success, true);
    assert.equal(total.safeParse({ amount: "20800", currency: "JPY" }).success, true);
    const nzd = total.safeParse({ amount: "10.00", currency: "NZD" });
    assert.equal(nzd.success, false);
    assert.equal(nzd.error?.issues[0]?.message, "currency must be USD, EUR, GBP, AUD, CAD, CHF, SGD, HKD, TWD, JPY, KRW, INR, AED, SAR or CNY");
    assert.equal(total.safeParse({ amount: 10, currency: "USD" }).success, false);
    assert.equal(
      total.safeParse({ amount: "10.00", currency: "USD", extra: 1 }).success,
      false,
    );
    assert.equal(
      total.safeParse("10.00").error?.issues[0]?.message,
      'total must be Money: { amount: "132.40", currency: "USD", "EUR", "GBP", "AUD", "CAD", "CHF", "SGD", "HKD", "TWD", "JPY", "KRW", "INR", "AED", "SAR" or "CNY" }',
    );
    // An unknown key is told as any input tells it.
    assert.equal(
      total.safeParse({ amount: "10.00", currency: "USD", extra: 1, more: 2 }).error?.issues[0]?.message,
      "Unknown fields: extra, more",
    );
    // A Money in fewer currencies names those alone.
    const usd = requestMoney("total", ["USD"]);
    assert.equal(usd.safeParse({ amount: "10.00", currency: "USD" }).success, true);
    assert.equal(usd.safeParse({ amount: "10.00", currency: "CNY" }).error?.issues[0]?.message, "currency must be USD");
    assert.equal(usd.safeParse(10).error?.issues[0]?.message, 'total must be Money: { amount: "132.40", currency: "USD" }');
  });
});

describe("ids", () => {
  it("takes item ids, and orders by id, item or reference", () => {
    assert.ok(itemId.safeParse("itm_8Hq2").success);
    assert.equal(itemId.safeParse("ord_8Hq2").success, false);
    for (const id of ["ord_8Hq2", "itm_8Hq2", "FT-7KQ2MX9P", "ft-7kq2mx9p"])
      assert.ok(orderIdOrItemOrReference.safeParse(id).success, id);
    assert.equal(orderIdOrItemOrReference.safeParse("off_1").success, false);
  });

  // The length is the service's to change: today's 20 characters, and a shorter or longer id.
  it("accepts its prefix plus letters or digits, of any length", () => {
    for (const rest of [B62, `${B62}${B62}`, B62.slice(1), "a"]) {
      assert.equal(hotelId.safeParse(`htl_${rest}`).success, true, rest);
      assert.equal(offerId.safeParse(`off_${rest}`).success, true, rest);
      assert.equal(orderId.safeParse(`ord_${rest}`).success, true, rest);
      assert.equal(roomTypeId.safeParse(`rmt_${rest}`).success, true, rest);
      assert.equal(priceMatchId.safeParse(`clm_${rest}`).success, true, rest);
    }
  });

  // The prefix tells an agent it passed a hotel's name or the wrong kind of id.
  it("refuses the wrong prefix, no prefix, nothing after it and other characters", () => {
    assert.equal(hotelId.safeParse(`off_${B62}`).success, false);
    assert.equal(offerId.safeParse(`htl_${B62}`).success, false);
    assert.equal(roomTypeId.safeParse(`off_${B62}`).success, false);
    assert.equal(orderId.safeParse(`clm_${B62}`).success, false);
    assert.equal(priceMatchId.safeParse(`ord_${B62}`).success, false);
    assert.equal(hotelId.safeParse(B62).success, false);
    assert.equal(hotelId.safeParse("Grand Hyatt Shanghai").success, false);
    assert.equal(hotelId.safeParse("htl_").success, false);
    assert.equal(hotelId.safeParse(`htl_${B62}-`).success, false);
    assert.equal(orderId.safeParse(`ord_${B62}\n`).success, false);
    assert.equal(hotelId.safeParse(`htl_${B62}`.toUpperCase()).success, false);
    assert.equal(
      hotelId.safeParse(`off_${B62}`).error?.issues[0]?.message,
      "hotelId must be htl_ followed by letters or digits",
    );
  });

  it("accepts plc_ plus letters or digits, a number or not", () => {
    for (const id of ["plc_1796236", "plc_1", "plc_1234567890123", "plc_abc", "plc_osm4f2K9"]) {
      assert.equal(placeId.safeParse(id).success, true, id);
    }
    for (const id of ["plc_", "1796236", "htl_1796236", "plc_1-2", "PLC_1796236"]) {
      assert.equal(placeId.safeParse(id).success, false, id);
    }
    assert.equal(placeId.safeParse("plc_").error?.issues[0]?.message, "placeId must be plc_ followed by letters or digits");
  });
});

describe("time", () => {
  it("accepts RFC 3339 UTC instants only", () => {
    assert.equal(instant.safeParse("2026-10-23T08:00:00Z").success, true);
    assert.equal(instant.safeParse("2026-10-23T08:00:00.123Z").success, true);
    assert.equal(instant.safeParse("2026-10-23T08:00:00+08:00").success, false);
    assert.equal(instant.safeParse("2026-10-23T08:00:00").success, false);
    assert.equal(instant.safeParse("2026-02-30T08:00:00Z").success, false);
  });

  it("accepts real yyyy-MM-dd dates", () => {
    assert.equal(localDate.safeParse("2026-10-23").success, true);
    assert.equal(localDate.safeParse("2026-02-30").success, false);
    assert.equal(localDate.safeParse("2026-1-3").success, false);
  });

  it("accepts HH:mm local times", () => {
    assert.equal(localTime.safeParse("14:00").success, true);
    assert.equal(localTime.safeParse("00:00").success, true);
    assert.equal(localTime.safeParse("24:00").success, false);
    assert.equal(localTime.safeParse("9:05").success, false);
    assert.equal(localTime.safeParse("14:00:00").success, false);
  });

  it("accepts IANA zone names", () => {
    assert.equal(timeZone.safeParse("Asia/Shanghai").success, true);
    assert.equal(timeZone.safeParse("America/Argentina/Buenos_Aires").success, true);
    assert.equal(timeZone.safeParse("+08:00").success, false);
    assert.equal(timeZone.safeParse("Mars/Olympus").success, false);
  });
});
