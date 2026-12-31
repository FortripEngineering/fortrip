/*
 * What stopped being true, and the names that left the contract. No text an
 * agent or a developer reads states any of it: what agents read is held to
 * this in no-stale-copy.test.ts, the docs in packages/docs/test/stale-copy.test.ts.
 */

/** Gone before contract 8. The changelog doesn't name these either: an agent
 *  that reads it must not learn a tool, field or command that is gone. */
export const RETIRED_BEFORE_8: readonly RegExp[] = [
  /payment is in USD/,
  /Charged in USD/,
  /in USD for offers/,
  /total in USD/,
  /the USD total/,
  // A request's money "must be USD, EUR, … or CNY" is the rule, and stays.
  /must be USD(?!, EUR)/,
  /displayCurrency/,
  /display-currency/,
  /\bapprox\b/,
  /--wallet/,
  /payment\.wallets/,
  /payment\.handlers/,
  /credentialLimits/,
  /cancel\.penalty\.amount/,
  /get_planning_guide/,
  /fortrip guide/,
  /US dollars/,
  /alipay_wechat_pay/,
  // One offer is one order: no per-stay check, cap or removed order.
  /order_exists/,
  /order_removed/,
  /order_attempts_exhausted/,
  /ordersPerStay/,
  /[Oo]rders per stay/,
  // Contract 6: agents open no Alipay or WeChat Pay payment, and the total
  // an order refuses has not changed.
  /Pay with Alipay or WeChat Pay/,
  /wechatPay/,
  /payment_total_changed/,
  // A failed order's reason is one the server can tell apart.
  /details_refused/,
  // Contract 6: the tool and the command that create an order were renamed,
  // an MCP result is text alone, and these names left the shapes.
  /book_hotel/,
  /hotels book/,
  /nextStep/,
  /payment\.methods/,
  /payment\.instruments/,
  /price\.total/,
  /price\.fromPerRoomNight/,
  /perNightAllRooms/,
  /chargeCurrency/,
  /cancel\.(?:available|reason)/,
  /maxAmount/,
  /\bhub(?:Total)?\b/,
  /include: "rooms"/,
  /hubIncludes/,
  /include=rooms/,
  /collectedAt/,
  /\basOf\b/,
  /--method/,
  /--first-name|--last-name/,
  /contact\.(?:firstName|lastName)/,
  /pricing\.scope/,
  /RateLimitScope/,
  /`param`/,
  /WeChat Pay code|qrData/,
  /hasn't failed or expired/,
  /unless the offer's order failed/,
  // A price-match request on an offer whose price moved answers
  // offer_changed, as create_order does. price_changed was never released.
  /price_changed/,
];

/** All of it. What contracts 8 and 9 removed is in the changelog alone. */
export const RETIRED: readonly RegExp[] = [
  ...RETIRED_BEFORE_8,
  // Contract 8: an offer has no lifetime, and no error for one.
  /offer_expired/,
  /offers? (?:expires?|last)/i,
  /about 30 minutes/,
  // Contract 8: an order still being confirmed answers cancel_order with
  // order_not_cancellable, and a repeated create_order its order.
  /order_in_progress/,
  // Contract 8: nothing converts a card payment, so no text says what a card
  // may pay or was charged in another currency.
  /localCurrencyAtCheckout/,
  /localCharge/,
  /local currency/i,
  /card charged/,
  /Stripe's rate/,
  // Contract 8: one code says an answer can't be given now, and the code
  // nothing answered is gone.
  /supplier_unavailable/,
  /\bforbidden\b/,
  // Contract 8: what blocks a cancellation is never a copy of the order's
  // status.
  /already_cancelled/,
  // Contract 8: a stay has one ceiling, answered by the service alone.
  /nightsSupplier/,
  /nightsFortrip/,
  /\b30 nights\b/,
  /must not be in the past/,
  /blockedBy: "?(?:expired|closed|failed|confirming|cancelling|needs_attention)/,
  // Contract 8: cancel_order has one mode. An order not paid is cancelled by
  // the same call, for nothing, and an order's cancel names no action.
  /close: true/,
  /--close\b/,
  /Cancel: can be closed now/,
  /\bnor closed\b/,
  /\b(?:which|other|either) mode\b/,
  /\baction (?:is|cancel|close)\b/,
  // Contract 8: a search has no note that its prices are estimates: its
  // Stay line says so.
  /indicative_prices/,
  // Contract 8: a hotel and a place have a name and a local name, not a name
  // in each of two languages.
  /\bnames\.(?:en|zh)\b/,
  /\bnames: \{/,
  // Contract 9: a price match gives a coupon for the offer it checked, not a
  // new offer. "on site" can be read as on the web page.
  /matchedOffer/,
  /\b(?:our|other)Total\b/,
  /ourFeesAtProperty/,
  /propertyFeeLeftOut/,
  /\bpaid on[- ]?site\b/i,
  /onSiteFees/,
  // Contract 8: a price match has a status and a priceMatchId, a reason
  // site_not_covered, and no offer of its own that expires.
  /\bclaimId\b/,
  /site_not_credible/,
  /the state is (?:matched|partial)/,
  /before it expires/,
  // Contract 9: CNY is priced and paid as every other currency.
  /CNY[^.\n]*mainland China|mainland China[^.\n]*CNY/i,
  /no CNY price/,
  /currencyHint/,
  /currency_unsupported/,
];
