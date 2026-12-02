---
name: fortrip
description: Finds, compares, prices, orders and cancels hotel stays with Fortrip's MCP tools (search_hotels, get_hotel, get_hotel_offers, create_order, get_order, list_orders, cancel_order), from hotel search to an order's payment link. Use when those tools are available and the user wants to find, compare, price, book or cancel a hotel stay, including flexible dates, budgets, split stays or several destinations. Not for flights, activities, changing an existing booking, or coding work.
---

Fortrip: hotel search, live offers and orders with a payment link.

Call order: `search_hotels` → (optional) `get_hotel` → `get_hotel_offers` → `create_order`; after the user pays, `get_order`; `list_orders` lists, `cancel_order` cancels an order, paid or not. Every result is text: follow the rules that end it.

Sign-in happens only in the browser. Never ask the user to paste a token.
If a tool says the user isn't signed in, ask them to reconnect.

- "Not listed" or "unknown" is not "no".
- A name in parentheses after a hotel's or a place's name is its local name: the one signs and taxi drivers there use.
- `create_order` can take about two minutes. If it times out, call it again with the same details: it returns the same order.
- Never ask for, accept or pass on payment card details; payment happens only on the payment link.
