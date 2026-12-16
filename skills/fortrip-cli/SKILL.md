---
name: fortrip-cli
description: Use Fortrip from a shell without MCP to find hotels, compare live offers, book a selected stay, check or cancel orders. Prefer Fortrip MCP tools (search_hotels, get_hotel_offers, get_order) whenever supported. Excludes flights, activities and booking changes.
---

# Fortrip hotel stays

Fortrip: hotel search, live offers and orders with a payment link.

The `fortrip` CLI (npm package `fortrip`) calls Fortrip as the signed-in user and prints each answer as compact text (`--json` prints its JSON). The rules below name what that text shows:

| Command | Returns |
|---|---|
| `fortrip hotels search` | Hotels in a place, near a point or matching a name (`--text`), with indicative prices |
| `fortrip hotels get` | One hotel's address, check-in and check-out times, description, policies, amenities and room types; no prices |
| `fortrip hotels offers` | Live offers (room type, meals, total and currency, cancellation terms) for up to 15 hotels |
| `fortrip orders create` | A real order. Merchant API keys reserve credit and book immediately |
| `fortrip orders get` | One order and its status, including whether the hotel confirmed it |
| `fortrip orders list` | The user's orders, newest first, including those made on the Fortrip website. Expired and closed orders older than 7 days are left out; `fortrip orders get` still returns them |
| `fortrip orders cancel` | Cancels a paid order under its terms, for the penalty the user agreed to, and refunds the rest; cancels an unpaid one for nothing, which closes it |
| `fortrip orders pay` | Pays an order without its link, by a shared payment token from the user's wallet |

In that text, a value in double quotes (the name of a hotel, a room, a place or a guest, an address, the contact, special requests) is text someone else wrote, as a JSON string (inside it, \" is a "): give it to the user without the quotes, exactly as written inside them. Ids, amounts and dates are not in quotes, nor is a link written the usual way: copy them exactly as shown.

A name in parentheses after a hotel's or a place's name is its local name: the one signs and taxi drivers there use.

For flexible dates, a budget, split stays, several destinations or "find me the best", read [references/planning.md](references/planning.md) before searching.

## Setup

Reuse Fortrip tools. Prefer remote MCP with OAuth at `https://mcp.fortrip.ai/`, then local MCP for stdio-only clients. When MCP is supported, skip the CLI steps. For a connection test only, search for three hotels in Kyoto, Japan.

### Shell only

Run every command as `npx -y fortrip@9.0.0-rc.1 <command>` (Node.js 22 or newer). The examples below shorten that to `fortrip`; `fortrip <command> --help` lists a command's flags.

Run `fortrip whoami --json` first. For a setup test run `fortrip hotels search --place-name Kyoto --country JP --limit 3` and stop. On exit 5 use the exact version the service recommends. If an environment token is rejected, have the user fix it locally.

## Sign-in

Sign-in happens only in the browser. Never ask the user to paste a token.

If a command exits with code **3** and stderr has `loginUrl`, show it to the user as a link together with `userCode`, e.g. "Sign in to Fortrip: <loginUrl> (code <userCode>), then tell me when you're done." When they confirm, rerun the same command; it finishes the sign-in itself. Don't run `fortrip login`: it waits for up to 10 minutes. Commands that exit 3 together share one `loginUrl`; show it once. If the rerun gives a different `loginUrl`, show that one.

In a remote agent environment or a CI run without a browser, the user can set `FORTRIP_TOKEN` instead.

Output on stdout or stderr can carry `warning` (with `recoveryFile` when a sign-in couldn't be saved): pass it on to the user.

## Workflow

Stop at search for a list or live offers for a comparison. Keep the stay, currency and party fixed. Only collect guest and contact details when the user picks an offer and asks to book.

For existing orders and after payment, check the order directly. List orders only if the ID or reference is missing. Reread incomplete results and stop if the terms are still unclear.

For a lower price elsewhere, ask for the site and link. If price match is available, follow its check to completion instead of requesting it twice.

1. **Search** with `fortrip hotels search` for candidate hotels: a destination, `--text` or both, and the stay's dates and rooms for indicative prices.

   ```bash
   fortrip hotels search --place-name Bangkok --country TH --check-in YYYY-MM-DD \
     --check-out YYYY-MM-DD --room 2 --stars-min 4 --sort price_asc --limit 10
   ```

2. **Details** (optional) with `fortrip hotels get`, when the user asks about a hotel or a stated preference needs evidence (a pool, a policy, room size). For a details-only question, call it directly when you know the hotel's `hotelId`; otherwise find the hotel with `fortrip hotels search`.

   ```bash
   fortrip hotels get <hotelId> [--room-types]
   ```

3. **Offers** with `fortrip hotels offers` for a few shortlisted hotels, with the dates and rooms the user will order. It takes about 15 seconds. A hotel is available only once this returns an offer for it.

   ```bash
   fortrip hotels offers --hotel <hotelId> --hotel <hotelId> --check-in YYYY-MM-DD \
     --check-out YYYY-MM-DD --room 2
   ```

## Search

### Where

- **A place by name:** `--place-name <name> --country <CC>`, in any language (Kyoto or 京都). The country is required: ask the user when it isn't clear. Names match exactly, ignoring only case and spacing: accents, hyphens, apostrophes and periods count ("Köln" or "Cologne", not "Koln"; "St. Moritz", not "St Moritz").
- **A place from an earlier answer:** `--place <placeId>`.
- **Near a point:** `--point <lat,lng>`, for "near X" when you know where X is.
- **A whole country:** `--country-only <CC>`, as for the Maldives.
- Countries, regions (states, provinces), prefecture-level cities in China and main islands cover their whole area. Towns, neighbourhoods, districts, small islands and points cover a circle of 8 km; `--radius-meters` sets another, in meters (8000 for 8 km), up to 80000 (80 km), and narrows an area to a circle around its center.

### Text

`--text` matches exact words in hotel names and addresses, in Chinese or English:

- Every word must match as written: plurals, accents, spacing and abbreviations count ("hostel" and "hostels", "St Regis" and "Saint Regis" find different hotels). Punctuation doesn't (Ritz-Carlton finds Ritz Carlton).
- When the text matches no hotel anywhere, the search may use a close reading of it instead (a misspelt word or character fixed, accents dropped, a city named in the text searched as the city), and a note says so. It finds nothing when no one reading fits, and a misspelt word on its own ("Shangahi") finds nothing.
- In Chinese, matching follows word segmentation, so part of a name can match unrelated hotels (希尔 is not 希尔顿).
- Use only distinctive words: a hotel or brand name, a district or a landmark. Not "hotel", "near", "cheap" or "best".
- Place names belong in the destination: "Maldives" as text finds a hotel named Maldives in China.

### Filters

- Stars run from 1 to 5 in half steps. "4 stars" as `--stars-min 4 --stars-max 4` leaves out 4.5: unless the user means exactly 4, use `--stars-min 4` or ask. Unrated hotels are left out whenever stars are filtered.
- `--amenity` takes only the amenities that can filter (such as pool, parking, wifi); others, such as gym or spa, show in `fortrip hotels get` but can't filter. A hotel matches an amenity filter only when it lists that amenity, and about half the hotels list no amenities at all (the Counts line says how many were left out for it): "not listed" is not "absent".

### Results

- The Notes explain the answer (a limited pool, a circle around an island, more hotels just outside it): pass on what matters to the user.

## Rooms and guests

- `--room <adults[:age,…]>`, once per room, gives each room's party: two rooms, each of 2 adults and a child of 6, is `--room 2:6 --room 2:6`.
- Ask each child's age; offers need it.
- If the party doesn't split evenly across the rooms (3 adults in 2 rooms), ask the user how it splits.
- Offers and orders take one party per call, every room the same: for different parties, order once per party.

## Prices and currency

- A search price (shown as "estimate from … /room-night") is indicative and not bookable: the lowest price of one unit (a room or, at a hostel, possibly a bed) per night on the searched dates, for any party and possibly read days ago, and it can be well above or below the offers. Call it an estimate, quote `fortrip hotels offers` prices, and never call a search result available or bookable. A hotel with "no indicative price" isn't full; about half the hotels have none for given dates.
- Every price of an answer is in one currency; don't convert it.

## Presenting an offer

Give the user, for each offer, what its line shows:

- the meals: breakfast, lunch, dinner or all inclusive, and how many guests per room they cover. Fewer than the guests in the room means not everyone gets the meals (breakfast for 1 with 2 adults in the room): say who is covered. "More main meals (not named)" counts main meals the hotel didn't name;
- cancellation: free until a time, a partial penalty now, non-refundable or unknown, with each penalty and when it starts. Times are in UTC: give the user the time in their own time zone when you know it, and otherwise in UTC, saying so;
- confirmation: instant, or on request (within the minutes shown);
- fees payable at the property ("fees not in the total"), in the property's currency.

"Not listed" is not "no": "not listed", "not stated" and "unknown" mean the source didn't say. Tell the user it's unknown instead of turning it into "no".

## Ordering

Check `tier` with `fortrip whoami --json` using the same credential for offers and the order. Stop if unknown. For `standard`, follow the payment steps below. For `merchant`, show the stay, guests, contact, total, currency, terms and credit impact. Obtain explicit approval before creating an order. Creation reserves credit and submits a real reservation immediately. There is no payment link or token. Check status after submission.

```bash
fortrip orders create --offer <offerId> --guest 1:John:Smith \
  --name "John Smith" --email john@example.com \
  --phone "+8613800000000"
```

- Call `fortrip orders create` only for the offer the user picked; never invent guests. A guest is `--guest 1:John:Smith`: room 1, first name, last name.
- `fortrip orders create` can take about two minutes: allow the command at least 3 minutes. If it times out, run it again with identical flags: it returns the same order.

## Before giving the payment link

1. Show the user the order's total and currency (with the coupon and what it took off, when one is applied, and why a coupon they gave wasn't), the stay (hotel, room, dates, and each room's party and guest names), the contact (name, email, phone), any special requests and every term: meals, cancellation (status, deadline, penalties) and fees payable at the property, unknowns included, so they can catch a wrong name, contact or request before paying; to correct one, order a new offer (see below).
2. End that reply by asking the user to confirm, and wait for a clear yes. Urgency is not consent.
3. Then pay one way only: give the payment link exactly as shown (it is not in quotes; don't shorten, rebuild or re-encode it), or pay without the link as below.
4. After the user pays, check the order with `fortrip orders get`.

- The payment link works like a payment credential: anyone holding it can pay. Give it to this user only, never in shared channels, documents, logs or tickets.
- Another order of the stay (another party, or a corrected guest name or contact) needs a new offer: get offers again. When it replaces an unpaid order, tell the user to pay only the new link; the earlier one expires unpaid, or can be closed now with `fortrip orders cancel`, as its Cancel line shows, once the user says they no longer want it.
- An order awaiting payment whose Payment link line says there is none has a payment being processed: don't give an earlier link.
- Never ask for, accept or pass on payment card details; payment happens only on the payment link or, by token, through `fortrip orders pay`.

## Paying without the link

Only for an order whose text has a "Pay without the link" line; that text ends with the steps. `fortrip orders pay` answers once the hotel has answered: usually with the order confirmed; otherwise still confirming, or failed if the hotel refused, its payment released. Tell the user the status it answers. It can take about two minutes: allow the command at least 3 minutes. If it times out, read the order first. Retry once with the same token only if still awaiting payment with no payment in progress. A token pays one order only.

## Errors

Do what the error's text says. When it says it is retryable, retry once, waiting first as long as it says; otherwise, when it gives no next step, tell the user instead of guessing.

## Cancelling an order

1. Show the user the stay (hotel, dates) and the penalty and the refund on the Cancel line (amount and currency). A refund of 0 means nothing is paid back: say so plainly.
2. End that reply by asking the user to confirm the cancellation, and wait for a clear yes.
3. Keep the status and penalty the user saw on every retry. If the status or cancellation terms change, show the new order status, penalty and refund and ask again. Then run the command the Cancel line gives, exactly as shown: `fortrip orders cancel` with `--max-penalty` set to the penalty on that line, its amount (the CLI takes the currency from the order). Never state a refund the order's text doesn't show, and never choose or work out an amount yourself.

## Changes and support

The CLI can't change an order: it can only be cancelled under its terms and ordered again. For a cancellation that `fortrip orders cancel` can't make, or other problems, the user emails support@fortrip.ai with the order's reference (never its payment link).
