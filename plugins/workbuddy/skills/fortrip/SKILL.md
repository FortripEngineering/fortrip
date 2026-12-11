---
name: fortrip
description: 用 Fortrip 的 MCP 工具（search_hotels、get_hotel、get_hotel_offers、search_esims、create_order、get_order、list_orders、cancel_order）搜索、比较、预订和取消酒店住宿与旅行 eSIM，从搜索到拿到订单的付款链接。用户想找酒店、买出行流量、比价、下单或取消订单时使用，包括日期灵活、有预算或有多个目的地的情况。不用于机票、活动、修改已有订单或写代码。
---

Fortrip: hotels and travel eSIMs, ordered together with one payment link.

Call order: `search_hotels` → (optional) `get_hotel` → `get_hotel_offers`, or `search_esims`; then one `create_order` with every offer the user wants; after the user pays, `get_order`. Follow the rules that end each result.

Sign-in happens only in the browser. Never ask the user to paste a token.
If a tool says the user isn't signed in, ask them to reconnect.

- "Not listed" or "unknown" is not "no".
- A name in parentheses after a hotel's or a place's name is its local name: the one signs and taxi drivers there use.
- Never ask for, accept or pass on payment card details; payment happens only on the payment link.
