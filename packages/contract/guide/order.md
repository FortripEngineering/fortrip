{{#if claude-skill cli}}
## Workflow

Match the request. Stop at search for a list, at details for facts, or at live offers for a comparison. Keep dates, guests, rooms and currency consistent. Ask for guest and contact details only after the user picks an offer and asks to book.

For an existing order or after payment, go directly to `{{tool:orders get}}` with its ID or reference. Without one use `{{tool:orders list}}`. Distinguish payment, confirmation and refund. If a result is cut short, read the order again. Stop if the status or terms are still missing.

For a lower price elsewhere, use `{{tool:hotels price-match}}` only if available. Ask for the site and link. Read a running check with `{{tool:hotels price-match-status}}` instead of starting another. A full or partial match lowers the price of the same offer: order that offer, and quote the price the result gives.

1. **Search** with `{{tool:hotels search}}` for candidate hotels: a destination, `{{arg:text}}` or both, and the stay's dates and rooms for indicative prices.
{{#if cli}}

   ```bash
   {{tool:hotels search}} --place-name Kyoto --country JP --check-in YYYY-MM-DD \
     --check-out YYYY-MM-DD --room 2 --stars-min 4 --limit 10
   ```

{{/if}}
2. **Details** (optional) with `{{tool:hotels get}}`, when the user asks about a hotel or a stated preference needs evidence (a pool, a policy, room size). For a details-only question, call it directly when you know the hotel's `hotelId`; otherwise find the hotel with `{{tool:hotels search}}`.
{{#if cli}}

   ```bash
   {{tool:hotels get}} <hotelId> [--room-types]
   ```

{{/if}}
3. **Offers** with `{{tool:hotels offers}}`, for the rooms the user will order, every date they could take, and more hotels than you mean to show: some turn out full, or dearer than their estimate. One call covers up to {{limit:offersStays}} stays, hotels times dates. {{#if cli}}Repeat `{{arg:dates}}` for each pair of dates.{{/if}}{{#if claude-skill}}List each pair of dates in `{{arg:dates}}` as `{ checkIn, checkOut }`.{{/if}} It takes about 15 seconds. A hotel is available only once this returns an offer for it.
{{#if cli}}

   ```bash
   {{tool:hotels offers}} --hotel <hotelId> --hotel <hotelId> \
     --dates YYYY-MM-DD:YYYY-MM-DD --room 2
   ```
{{/if}}
{{#if esim}}
4. **eSIMs** with `{{tool:esims search}}` when the user wants mobile data abroad, by the trip's countries.{{#if cli}} {{china-iphones}}{{/if}}
{{/if}}

## Search

### Where

- **A place by name:** {{#if mcp claude-skill}}`{ kind: "place_name", name, countryCode }`{{/if}}{{#if cli}}`--place-name <name> --country <CC>`{{/if}}, in any language (Kyoto or 京都). The country is required: ask the user when it isn't clear. Names match exactly, ignoring only case and spacing: accents, hyphens, apostrophes and periods count ("Köln" or "Cologne", not "Koln"; "St. Moritz", not "St Moritz").
{{#if cli}}
- **A place from an earlier answer:** `--place <placeId>`.
- **Near a point:** `--point <lat,lng>`, for "near X" when you know where X is.
- **A whole country:** `--country-only <CC>`, as for the Maldives.
{{/if}}
- Countries, regions (states, provinces), prefecture-level cities in China and main islands cover their whole area. Towns, neighbourhoods, districts, small islands and points cover a circle of {{km:radiusMetersDefault}}; `{{arg:destination.radiusMeters}}` sets another, in meters ({{limit:radiusMetersDefault}} for {{km:radiusMetersDefault}}), up to {{limit:radiusMetersMax}} ({{km:radiusMetersMax}}), and narrows an area to a circle around its center.

### Text

`{{arg:text}}` matches exact words in hotel names and addresses, in Chinese or English:

- Every word must match as written: plurals, accents, spacing and abbreviations count ("hostel" and "hostels", "St Regis" and "Saint Regis" find different hotels). Punctuation doesn't (Ritz-Carlton finds Ritz Carlton).
- When the text matches no hotel anywhere, the search may use a close reading of it instead (a misspelt word or character fixed, accents dropped, a city named in the text searched as the city), and a note says so. It finds nothing when no one reading fits, and a misspelt word on its own ("Shangahi") finds nothing.
- In Chinese, matching follows word segmentation, so part of a name can match unrelated hotels (希尔 is not 希尔顿).
- Use only distinctive words: a hotel or brand name, a district or a landmark. Not "hotel", "near", "cheap" or "best".
- Place names belong in the destination: "Maldives" as text finds a hotel named Maldives in China.

### Filters

- {{#if cli}}Stars run from 1 to 5 in half steps. {{/if}}"4 stars" as {{#if mcp claude-skill}}`{ min: 4, max: 4 }`{{/if}}{{#if cli}}`--stars-min 4 --stars-max 4`{{/if}} leaves out 4.5: unless the user means exactly 4, use {{#if mcp claude-skill}}`{ min: 4 }`{{/if}}{{#if cli}}`--stars-min 4`{{/if}} or ask.{{#if cli}} Unrated hotels are left out whenever stars are filtered.{{/if}}
- {{#if cli}}`{{arg:filters.amenities}}` takes only the amenities that can filter (such as pool, parking, wifi); others, such as gym or spa, show in `{{tool:hotels get}}` but can't filter. {{/if}}A hotel matches an amenity filter only when it lists that amenity, and about half the hotels list no amenities at all (the Counts line says how many were left out for it): "not listed" is not "absent".

### Results

- The Notes explain the answer (a limited pool, a circle around an island, more hotels just outside it): pass on what matters to the user.
{{/if}}
