# Planning a hotel stay

The rules in SKILL.md still apply.

## What to collect

Keep track of: dates (or the flexible window), nights, destination(s) with their country, rooms and the guests in each room, room constraints (beds, connecting rooms, accessibility), budget, and what the user said matters most (cheapest, most flexible, closest to X).

Ask only for what changes which hotels qualify or how they rank. Don't ask for trip type or style: infer it from the conversation or leave it general.

## Evidence

- Once you have offers, compare offers only. A hotel without a search price can still have offers.
- An amenity or policy `fortrip:get_hotel` doesn't list is unknown, not absent.
- Anything the tools didn't return, such as reviews, style, price trends or exchange rates, is unknown. Say so instead of filling it in.

## Ranking

1. Drop options that break a hard constraint (dates, guests, budget cap, required facility). Compare a budget in the unit the user gave it: per night, per room or for the whole stay.
2. Keep only options with a live offer.
3. Order by the user's stated main goal. Goals they didn't state don't count.
4. Use other preferences only to break ties.

Use the cheapest comparable offer as the baseline unless the user fixed the room type. Two or three plans usually suffice, each with its price difference from the baseline and what it trades off (meals, cancellation, location, confirmation). Give dates in the user's notation.

For a split stay or several destinations, price each leg with its own `fortrip:get_hotel_offers` call and add up the legs. Order every leg the user picked in one `fortrip:create_order` call: one order, one payment link.

## Stop and say so

- `fortrip:get_hotel_offers` covers up to 15 stays per call, one for each hotel on each date. An offer can be ordered later too: `fortrip:create_order` checks its price and terms again, and answers `offer_changed` with the new offer when they moved. If the request needs more hotels or date combinations than a few calls can cover, narrow it with the user, or present the result as a comparison of the hotels you priced, not the best overall.
