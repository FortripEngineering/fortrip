---
name: fortrip
description: Finds, compares, prices, orders and cancels hotel stays and travel eSIMs with Fortrip's MCP tools (search_hotels, get_hotel, get_hotel_offers, search_esims, create_order, get_order, list_orders, cancel_order), from search to one order's payment link. Use when those tools are available and the user wants to find, compare, price, book or cancel a hotel stay or mobile data for a trip, including flexible dates, budgets, split stays or several destinations. Not for flights, activities, changing an existing booking, or coding work.
---

Fortrip: hotels and travel eSIMs, ordered together with one payment link.

Call order: `search_hotels` → (optional) `get_hotel` → `get_hotel_offers`, or `search_esims`; then one `create_order` with every offer the user wants; after the user pays, `get_order`. Follow the rules that end each result.

Sign-in happens only in the browser. Never ask the user to paste a token.
If a tool says the user isn't signed in, ask them to reconnect.

- "Not listed" or "unknown" is not "no".
- A name in parentheses after a hotel's or a place's name is its local name: the one signs and taxi drivers there use.
- Never ask for, accept or pass on payment card details; payment happens only on the payment link.
