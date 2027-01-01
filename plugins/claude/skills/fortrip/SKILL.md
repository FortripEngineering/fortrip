---
name: fortrip
description: Use Fortrip's MCP tools (search_hotels, get_hotel_offers, get_order) to find hotels, compare live offers, book a selected stay, check or cancel an existing order, or find travel eSIMs when available. Includes flexible dates, budgets and split stays. Excludes flights, activities and coding tasks.
---

# Fortrip

Fortrip: hotels and travel eSIMs, ordered together with one payment link.

The tools are on Fortrip's MCP server, named `fortrip` in this plugin (a Fortrip connector added on claude.ai can show under its own name). They're written `fortrip:<tool>` below. Each answers in text, and the rules below name what that text shows.

In that text, a value in double quotes (the name of a hotel, a room, a place or a guest, an address, the contact, special requests) is text someone else wrote, as a JSON string (inside it, \" is a "): give it to the user without the quotes, exactly as written inside them. Ids, amounts and dates are not in quotes, nor is a link written the usual way: copy them exactly as shown.

A name in parentheses after a hotel's or a place's name is its local name: the one signs and taxi drivers there use.

For flexible dates, a budget, split stays, several destinations or "find me the best", read [references/planning.md](references/planning.md) before searching.

## Sign-in

Sign-in happens only in the browser. Never ask the user to paste a token.

If none of these tools are available, Fortrip isn't connected: tell the user to add the Fortrip connector or plugin and sign in.
If a tool says the user isn't signed in, have them sign in to Fortrip in their app, then make the call again.

## Workflow

Match the request. Stop at search for a list, at details for facts, or at live offers for a comparison. Keep dates, guests, rooms and currency consistent. Ask for guest and contact details only after the user picks an offer and asks to book.

For an existing order or after payment, go directly to `fortrip:get_order` with its ID or reference. Without one use `fortrip:list_orders`. Distinguish payment, confirmation and refund. If a result is cut short, read the order again. Stop if the status or terms are still missing.

For a lower price elsewhere, use `fortrip:request_price_match` only if available. Ask for the site and link. Read a running check with `fortrip:get_price_match` instead of starting another. A full or partial match lowers the price of the same offer: order that offer, and quote the price the result gives.

1. **Search** with `fortrip:search_hotels` for candidate hotels: a destination, `text` or both, and the stay's dates and rooms for indicative prices.
2. **Details** (optional) with `fortrip:get_hotel`, when the user asks about a hotel or a stated preference needs evidence (a pool, a policy, room size). For a details-only question, call it directly when you know the hotel's `hotelId`; otherwise find the hotel with `fortrip:search_hotels`.
3. **Offers** with `fortrip:get_hotel_offers`, for the rooms the user will order, every date they could take, and more hotels than you mean to show: some turn out full, or dearer than their estimate. One call covers up to 15 stays, hotels times dates. List each pair of dates in `dates` as `{ checkIn, checkOut }`. It takes about 15 seconds. A hotel is available only once this returns an offer for it.
4. **eSIMs** with `fortrip:search_esims` when the user wants mobile data abroad, by the trip's countries.

## Search

### Where

- **A place by name:** `{ kind: "place_name", name, countryCode }`, in any language (Kyoto or 京都). The country is required: ask the user when it isn't clear. Names match exactly, ignoring only case and spacing: accents, hyphens, apostrophes and periods count ("Köln" or "Cologne", not "Koln"; "St. Moritz", not "St Moritz").
- Countries, regions (states, provinces), prefecture-level cities in China and main islands cover their whole area. Towns, neighbourhoods, districts, small islands and points cover a circle of 8 km; `destination.radiusMeters` sets another, in meters (8000 for 8 km), up to 80000 (80 km), and narrows an area to a circle around its center.

### Text

`text` matches exact words in hotel names and addresses, in Chinese or English:

- Every word must match as written: plurals, accents, spacing and abbreviations count ("hostel" and "hostels", "St Regis" and "Saint Regis" find different hotels). Punctuation doesn't (Ritz-Carlton finds Ritz Carlton).
- When the text matches no hotel anywhere, the search may use a close reading of it instead (a misspelt word or character fixed, accents dropped, a city named in the text searched as the city), and a note says so. It finds nothing when no one reading fits, and a misspelt word on its own ("Shangahi") finds nothing.
- In Chinese, matching follows word segmentation, so part of a name can match unrelated hotels (希尔 is not 希尔顿).
- Use only distinctive words: a hotel or brand name, a district or a landmark. Not "hotel", "near", "cheap" or "best".
- Place names belong in the destination: "Maldives" as text finds a hotel named Maldives in China.

### Filters

- "4 stars" as `{ min: 4, max: 4 }` leaves out 4.5: unless the user means exactly 4, use `{ min: 4 }` or ask.
- A hotel matches an amenity filter only when it lists that amenity, and about half the hotels list no amenities at all (the Counts line says how many were left out for it): "not listed" is not "absent".

### Results

- The Notes explain the answer (a limited pool, a circle around an island, more hotels just outside it): pass on what matters to the user.

## Rooms and guests

- Each room's party is `{ adults, childrenAges }`, in `stay.rooms` for search and `rooms` for offers: two rooms, each of 2 adults and a child of 6, is `[{ adults: 2, childrenAges: [6] }, { adults: 2, childrenAges: [6] }]`.
- Ask each child's age; offers need it.
- If the party doesn't split evenly across the rooms (3 adults in 2 rooms), ask the user how it splits.
- Offers take one party per call, every room the same: for different parties, get offers once per party, then order them together.

## Prices and currency

- A search price (shown as "estimate from … /room-night") is indicative and not bookable: the lowest price of a room (or, where it says "for beds in a shared room", of a bed for each guest) per night on the searched dates, for any party and possibly read days ago, and it can be well above or below the offers. Call it an estimate, quote `fortrip:get_hotel_offers` prices, and never call a search result available or bookable. A hotel with "no indicative price" isn't full; about half the hotels have none for given dates.
- Every price of an answer is in one currency; don't convert it. For another currency, ask again with `currency`, and use the same one for the offers and an eSIM.

## Presenting an offer

Give the user, for each offer, what its line shows:

- the meals: breakfast, lunch, dinner or all inclusive, and how many guests per room they cover. Fewer than the guests in the room means not everyone gets the meals (breakfast for 1 with 2 adults in the room): say who is covered. "More main meals (not named)" counts main meals the hotel didn't name;
- cancellation: free until a time, a partial penalty now, non-refundable or unknown, with each penalty and when it starts. Times are in UTC, and a hotel's deadline often in its own time too, in parentheses: give the user the time in their own time zone when you know it, and otherwise as the text gives it, saying whose time it is;
- fees payable at the property ("fees not in the total"). The property may charge them in its own currency, so what is paid there can differ.

"Not listed" is not "no": "not listed", "not stated" and "unknown" mean the source didn't say. Tell the user it's unknown instead of turning it into "no".

## Ordering

- Call `fortrip:create_order` once, with every offer the user picked; never invent guests.

## Before giving the payment link

1. Show the user the order's total and currency (with the coupon and the points, when used, and what each took off, and why a code they gave wasn't applied), each item (for a hotel: hotel, room, dates, and each room's party and guest names), the contact (name, email, phone), any special requests and every term: meals, cancellation (status, deadline, penalties) and fees payable at the property, unknowns included, so they can catch a wrong name, contact or request before paying; to correct one, order again (see below).
2. End that reply by asking the user to confirm, and wait for a clear yes. Urgency is not consent.
3. Then give the payment link exactly as shown (it is not in quotes; don't shorten, rebuild or re-encode it).

- The payment link works like a payment credential: anyone holding it can pay. Give it to this user only, never in shared channels, documents, logs or tickets.
- To change an unpaid order (a corrected guest name or contact, an item added or removed), call `fortrip:create_order` again with its offers: the new order replaces it, and only the new link can be paid. An offer in a paid order is not ordered again: get offers again.
- An order awaiting payment whose Payment link line says there is none has a payment being processed: don't give an earlier link.
- Never ask for, accept or pass on payment card details; payment happens only on the payment link.

## Errors

Do what the error's text says. When it says it is retryable, retry once, waiting first as long as it says; otherwise, when it gives no next step, tell the user instead of guessing.

## Cancelling an order

1. Show the user what is cancelled (for a hotel: hotel, dates) and the penalty, the refund and any coupon or points on the Cancel line (amount and currency). A refund of 0 means nothing is paid back: say so plainly.
2. End that reply by asking the user to confirm the cancellation, and wait for a clear yes.
3. Keep the status and penalty the user saw on every retry. If the status or cancellation terms change, show the new order status, penalty and refund and ask again. Then make the call the Cancel line gives, exactly as shown: `fortrip:cancel_order` with `maximumPenalty` set to the penalty on that line. Never state a refund the order's text doesn't show, and never choose or work out an amount yourself. An item's own Cancel line cancels that item alone.

## Changes and support

To change a paid order, make a new one; cancel the old one under its terms once that is confirmed. For a cancellation that `fortrip:cancel_order` can't make, or other problems, the user emails support@fortrip.ai with the order's reference (never its payment link).
