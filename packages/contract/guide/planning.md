# Planning a hotel stay

{{#if mcp}}Read this when the request is more than one hotel for fixed dates: flexible dates, a budget, split stays, several destinations, or "find me the best". The rules in the server instructions still apply; this covers what to ask, how to compare and how to present.{{/if}}{{#if claude-skill cli}}The rules in SKILL.md still apply.{{/if}}

## What to collect

Keep track of: dates (or the flexible window), nights, destination(s) with their country, rooms and the guests in each room, room constraints (beds, connecting rooms, accessibility), budget, and what the user said matters most (cheapest, most flexible, closest to X).

{{#if mcp}}
Offers take one party per call, every room the same, so if the party doesn't split evenly across the rooms, ask how it splits. Rooms for different parties are priced separately, then ordered together.

{{/if}}
Ask only for what changes which hotels qualify or how they rank.{{#if mcp}} "4 stars" as `{ min: 4, max: 4 }` leaves out 4.5: unless the user means exactly 4, use `{ min: 4 }` or ask. If children come along, ask each child's age; `{{tool:hotels offers}}` needs it. When a place name is ambiguous, ask which place the user means, unless what they said or what travellers usually mean by it makes that clear.{{/if}} Don't ask for trip type or style: infer it from the conversation or leave it general.

## Evidence

- {{#if mcp}}A `{{tool:hotels search}}` price is an indicative estimate per room per night, not a quote. Never call a search result available or bookable, and once{{/if}}{{#if claude-skill cli}}Once{{/if}} you have offers, compare offers only. A hotel without a search price can still have offers.
- {{#if mcp}}Use `{{tool:hotels get}}` only when a stated preference needs evidence (a pool, a policy, room size). An amenity or policy it doesn't list{{/if}}{{#if claude-skill cli}}An amenity or policy `{{tool:hotels get}}` doesn't list{{/if}} is unknown, not absent.
{{#if mcp}}
- A hotel is available only once `{{tool:hotels offers}}` returned an offer for it.
{{/if}}
- Anything {{#if mcp claude-skill}}the tools{{/if}}{{#if cli}}the CLI{{/if}} didn't return, such as reviews, style, price trends or exchange rates, is unknown. Say so instead of filling it in.

## Several dates or stops

- For flexible dates, shortlist hotels with one `{{tool:hotels search}}` on one of the dates, then price every date the user could take. One `{{tool:hotels offers}}` call covers up to {{limit:offersStays}} stays, one for each hotel on each date: with fewer hotels, more dates fit.{{#if mcp}} It takes about 15 seconds.{{/if}}
- For a split stay or several destinations, make one `{{tool:hotels offers}}` call for each city, with every date the user could be there. Add up whole trips from the totals before any coupon and points: an order takes one coupon, and the points once, for all its legs.
- Say which dates couldn't be fetched, and which trips that leaves without a total.
{{#if claude-skill cli}}
- Order every leg the user picked in one `{{tool:orders create}}` call: one order, one payment link.
{{/if}}

## Ranking

1. Drop options that break a hard constraint (dates, guests, budget cap, required facility). Compare a budget in the unit the user gave it: per night, per room or for the whole stay.{{#if mcp}} An offer's total covers the whole stay and every room, in the offer's currency.{{/if}}
2. Keep only options with a live offer.
3. Order by the user's stated main goal. Goals they didn't state don't count.
4. Use other preferences only to break ties.

Use the cheapest comparable offer as the baseline unless the user fixed the room type. Two or three plans usually suffice, each with its price difference from the baseline and what it trades off (meals, cancellation, location, confirmation). Give {{#if mcp}}a hotel's name without the double quotes the text shows it in, exactly as written inside them, and {{/if}}dates in the user's notation.

## Stop and say so

- An offer can be ordered later too: `{{tool:orders create}}` checks its price and terms again, and answers `offer_changed` with the new offer when they moved. If the request needs more hotels or date combinations than a few calls can cover, narrow it with the user, or present the result as a comparison of the hotels you priced, not the best overall.
{{#if mcp}}
- When a search is too broad to price, show its localities and ask the user which they prefer, unless the request already names one of them; never pick one yourself.
- Urgency is not consent. Call `{{tool:orders create}}` once, with every offer the user picked, and give its payment link only after the user confirms the total, currency, stay and terms of the order `{{tool:orders create}}` returned.
{{/if}}
