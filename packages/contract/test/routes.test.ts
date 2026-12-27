import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ACCOUNT_ROUTES, HTTP_ROUTES, routePath } from "../src/routes.ts";
import { TOOLS } from "../src/tools.ts";

describe("HTTP routes", () => {
  it("cover every tool", () => {
    assert.deepEqual(
      Object.keys(HTTP_ROUTES).sort(),
      TOOLS.map((tool) => tool.name).sort(),
    );
  });

  it("name only fields of the tool's input", () => {
    for (const [name, route] of Object.entries(HTTP_ROUTES)) {
      const shape = (TOOLS.find((tool) => tool.name === name)?.input as unknown as { shape: object }).shape;
      for (const field of [...route.pathFields, ...route.queryFields]) {
        assert.ok(field in shape, `${name}: ${field}`);
      }
    }
  });

  it("build each request's path, URL-encoded, with the query fields that are set", () => {
    const id = "a/b c";
    const p = (tool: keyof typeof HTTP_ROUTES, input: Record<string, unknown>) =>
      routePath(HTTP_ROUTES[tool], input);
    assert.equal(p("search_hotels", {}), "/v1/hotels/search");
    assert.equal(p("get_hotel_offers", {}), "/v1/hotels/offers");
    assert.equal(p("create_order", {}), "/v1/orders");
    assert.deepEqual(HTTP_ROUTES.search_esims, { method: "POST", path: "/v1/esims/search", pathFields: [], queryFields: [] });
    assert.equal(p("get_hotel", { hotelId: id }), "/v1/hotels/a%2Fb%20c");
    assert.equal(
      p("get_hotel", { hotelId: id, include: "roomTypes", locale: "zh" }),
      "/v1/hotels/a%2Fb%20c?include=roomTypes&locale=zh",
    );
    assert.equal(p("get_hotel", { hotelId: "htl_x", include: "roomTypes" }), "/v1/hotels/htl_x?include=roomTypes");
    assert.equal(p("get_hotel", { hotelId: "htl_x", locale: "en" }), "/v1/hotels/htl_x?locale=en");
    assert.equal(p("get_order", { orderId: id }), "/v1/orders/a%2Fb%20c");
    assert.equal(p("get_order", { orderId: "ord_x", locale: "zh" }), "/v1/orders/ord_x?locale=zh");
    assert.equal(p("cancel_order", { orderId: id }), "/v1/orders/a%2Fb%20c/cancel");
    assert.equal(p("pay_order", { orderId: id }), "/v1/orders/a%2Fb%20c/pay");
    assert.equal(p("request_price_match", {}), "/v1/price-matches");
    assert.equal(p("get_price_match", { priceMatchId: id }), "/v1/price-matches/a%2Fb%20c");
    assert.equal(HTTP_ROUTES.request_price_match.method, "POST");
    assert.equal(HTTP_ROUTES.get_price_match.method, "GET");
    assert.equal(p("watch_price", {}), "/v1/price-watches");
    assert.equal(HTTP_ROUTES.watch_price.method, "POST");
    assert.equal(p("manage_account", {}), "/v1/account");
    assert.equal(HTTP_ROUTES.manage_account.method, "POST");
    assert.equal(p("list_orders", {}), "/v1/orders");
    assert.equal(
      p("list_orders", { locale: "en", limit: 5, cursor: "c" }),
      "/v1/orders?cursor=c&limit=5&locale=en",
    );
    assert.equal(routePath(ACCOUNT_ROUTES.me, {}), "/v1/me");
    assert.equal(routePath(ACCOUNT_ROUTES.authConfig, {}), "/v1/auth/config");
  });

  it("never expose a /api/ path", () => {
    for (const route of [...Object.values(HTTP_ROUTES), ...Object.values(ACCOUNT_ROUTES)]) {
      assert.match(route.path, /^\/v1\//);
      assert.ok(!route.path.includes("/api/"), route.path);
    }
  });
});
