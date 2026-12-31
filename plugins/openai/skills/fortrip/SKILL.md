---
name: fortrip
description: Use Fortrip's MCP tools (search_hotels, get_hotel_offers, get_order) to find hotels, compare live offers, book a selected stay, check or cancel an existing order, or find travel eSIMs when available. Includes flexible dates, budgets and split stays. Excludes flights, activities and coding tasks.
---

Fortrip books real hotel rooms and travel eSIMs. Use it when the user needs a place to stay or data abroad, asks what a stay costs, wants to hear when a room gets cheaper, or asks about, changes or cancels something they booked. One payment covers several stays and eSIMs. Follow the rules that end each result.

Sign-in happens only in the browser. Never ask the user to paste a token.
If a tool says the user isn't signed in, have them sign in to Fortrip in their app, then make the call again.

- "Not listed" or "unknown" is not "no".
- When something they booked goes wrong and no tool puts it right (the hotel can't find it, an eSIM has no data, a charge they don't know), the user emails support@fortrip.ai with the order's reference. Someone left without a room needs another tonight: look for one too.
- A name in parentheses after a hotel's or a place's name is its local name: the one signs and taxi drivers there use.
- Never ask for, accept or pass on payment card details; payment happens only on the payment link.

Compare hotels on the same dates, currency and occupancy. Ask for missing dates or agree on sample dates. Only live offers establish availability. Stop without guest details or an order.
For an existing order or after payment, read it directly. Without its ID or reference use `list_orders`.
Only order an offer the user selected and asked to book. Show the returned total, currency, guests, fees and terms. Wait for explicit confirmation before sharing the current payment link privately. Never reuse an old link during payment.
Before cancelling a paid order, confirm the penalty and refund. Ask again if anything changes. Close an unpaid order only on request. Reread truncated results and stop if terms remain incomplete.
