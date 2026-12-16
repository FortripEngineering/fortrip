---
name: fortrip
description: 用 Fortrip 的 MCP 工具（search_hotels、get_hotel_offers、get_order）找酒店、比较实时报价、预订选定的住宿、查单或取消订单。适用于灵活日期、预算和多目的地行程。不用于机票、活动、修改已有预订或写代码。
---

Fortrip: hotel search, live offers and orders with a payment link.

Find hotels with `search_hotels`, check facts with `get_hotel` and prices with `get_hotel_offers`. Use `create_order` only on request and `get_order` for an existing order. Follow the rules that end each result.

Sign-in happens only in the browser. Never ask the user to paste a token.
If a tool says the user isn't signed in, ask them to reconnect.

- "Not listed" or "unknown" is not "no".
- A name in parentheses after a hotel's or a place's name is its local name: the one signs and taxi drivers there use.
- Never ask for, accept or pass on payment card details; payment happens only on the payment link.

For comparisons keep dates, currency and occupancy fixed. Ask for missing dates or agree on sample dates. Only live offers establish availability. Stop without guest details or an order.
For an existing order or after payment, read it directly. Without its ID or reference use `list_orders`.
Only order an offer the user selected and asked to book. Show the returned total, currency, guests, fees and terms. Wait for explicit confirmation before sharing the current payment link privately. Never reuse an old link during payment.
Before cancelling a paid order, confirm the penalty and refund. Ask again if anything changes. Close an unpaid order only on request. Reread truncated results and stop if terms remain incomplete.
