{{#if claude-skill cli}}
## Presenting an offer

Give the user, for each offer, what its line shows:

- the room type (name, beds, size) and the total, as above;
- the meals: breakfast, lunch, dinner or all inclusive, and how many guests per room they cover. Fewer than the guests in the room means not everyone gets the meals (breakfast for 1 with 2 adults in the room): say who is covered. "More main meals (not named)" counts main meals the hotel didn't name. "Meals not stated" means the meals are unknown: say so, and don't call it room only;
- cancellation: free until a time, a partial penalty now, non-refundable or unknown, with each penalty and when it starts. Times are in UTC: give the user the time in their own time zone when you know it, and otherwise in UTC, saying so;
- confirmation: instant, or on request (within the minutes shown);
- fees payable at the property ("fees not in the total"), in the property's currency. "Fees not fully disclosed" means there can be fees not listed: say so.

`{{tool:hotels offers}}` shows a bounded number of offers: up to {{limit:offersPerHotelDefault}} per hotel, and fewer each when the call's hotels share its {{limit:offersPerCallDefault}} offers. Offers not shown still exist: don't conclude they don't. Each hotel says how many more a call for it alone would show. A call for one hotel alone also lists every room type that has an offer, each with its room type id and its lowest total: a "from" price, not an offer: nothing can be ordered from it. A call for several hotels has no room type list, so "not listed" there never means the hotel has no other room types. To see the offers of the room types the user wants, call that hotel alone again with `{{arg:roomTypeIds}}` (up to {{limit:offersRoomTypes}} room types), by ids from a recent answer for the same hotel. A higher `{{arg:limitPerHotel}}`, up to {{limit:offersPerHotelMax}}, shows more offers in all.

"Not listed" is not "no": "not listed", "not stated" and "unknown" mean the source didn't say. Tell the user it's unknown instead of turning it into "no".
{{/if}}
{{#if mcp}}
- "Not listed" or "unknown" is not "no".
- A name in parentheses after a hotel's or a place's name is its local name: the one signs and taxi drivers there use.
- `{{tool:orders create}}` can take about two minutes. If it times out, call it again with the same details: it returns the same order.
- Never ask for, accept or pass on payment card details; payment happens only on the payment link{{#if token-pay}} or, by token, through `{{tool:orders pay}}`{{/if}}.
{{/if}}
