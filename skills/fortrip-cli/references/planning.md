# Planning a hotel stay

Read this when the request is more than one hotel for fixed dates: flexible dates, a budget, split stays, several destinations, or "find me the best". The rules in SKILL.md still apply; this covers what to ask, how to compare and how to present. As there, `fortrip` is short for `npx -y fortrip@8.0.0-rc.0`.

## What to collect

Keep track of: dates (or the flexible window), nights, destination(s) with their country, rooms and the guests in each room, room constraints (beds, connecting rooms, accessibility), budget, and what the user said matters most (cheapest, most flexible, closest to X).

Ask only for what changes which hotels qualify or how they rank. "4 stars" as `--stars-min 4 --stars-max 4` leaves out 4.5: unless the user means exactly 4, use `--stars-min 4` or ask. Don't ask for trip type or style: infer it from the conversation or leave it general.

## Evidence

- Once you have offers, compare offers only. A hotel without a search price can still have offers.
- Use `fortrip hotels get` only when a stated preference needs evidence (a pool, a policy, room size). An amenity or policy it doesn't list is unknown, not absent.
- Anything the CLI didn't return, such as reviews, style, price trends or exchange rates, is unknown. Say so instead of filling it in.

## Ranking

1. Drop options that break a hard constraint (dates, guests, budget cap, required facility). Compare a budget in the unit the user gave it: per night, per room or for the whole stay. An offer's total covers the whole stay and every room, in the offer's currency. It is before any promotion code: a code the user gave goes with `fortrip orders create` as `--promotion-code` (never guess or try one), and only the order's total is after it.
2. Keep only options with a live offer.
3. Order by the user's stated main goal. Goals they didn't state don't count.
4. Use other preferences only to break ties.

Use the cheapest comparable offer as the baseline unless the user fixed the room type. Two or three plans usually suffice, each with its price difference from the baseline and what it trades off (meals, cancellation, location, confirmation). Give a hotel's name without the double quotes the text shows it in, exactly as written inside them, and dates in the user's notation.

For a split stay or several destinations, price each leg with its own `fortrip hotels offers` call and add up the legs. Each leg is a separate `fortrip orders create` call, with its own confirmation and its own payment link.

## Stop and say so

- `fortrip hotels offers` covers up to 15 hotels per call and takes about 15 seconds. An offer can be ordered later too: `fortrip orders create` checks its price and terms again, and answers `offer_changed` with the new offer when they moved. If the request needs more hotels or date combinations than a few calls can cover, narrow it with the user, or present the result as a comparison of the hotels you priced, not the best overall.
- When a search is too broad to price, show its localities and ask the user which they prefer, unless the request already names one of them; never pick one yourself.
- Urgency is not consent. Call `fortrip orders create` only for the offer the user picked, and give its payment link only after the user confirms the total, currency, stay and terms of the order `fortrip orders create` returned.
