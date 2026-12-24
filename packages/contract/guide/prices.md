{{#if claude-skill cli}}
## Prices and currency

- A search price (shown as "estimate from … /room-night") is indicative and not bookable: the lowest price of one unit (a room or, at a hostel, possibly a bed) per night on the searched dates, for any party and possibly read days ago, and it can be well above or below the offers. Call it an estimate, quote `{{tool:hotels offers}}` prices, and never call a search result available or bookable. A hotel with "no indicative price" isn't full; about half the hotels have none for given dates.
- Every price of an answer is in one currency; don't convert it. For another currency, ask again with `{{arg:currency}}`, and use the same one for the offers{{#if esim}} and an eSIM. eSIMs have no CNY price, so one can't join a CNY order{{/if}}.
{{/if}}
