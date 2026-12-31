{{#if claude-skill cli}}
# Fortrip

{{#if esim}}
Fortrip: hotels and travel eSIMs, ordered together with one payment link.
{{/if}}
{{#if no-esim}}
Fortrip: hotel search, live offers and orders with a payment link.
{{/if}}

{{/if}}
{{#if mcp}}
Fortrip books real hotel rooms{{#if esim}} and travel eSIMs{{/if}}. Use it when the user needs a place to stay{{#if esim}} or data abroad{{/if}}, asks what a stay costs, wants to hear when a room gets cheaper, or asks about, changes or cancels something they booked. One payment covers several stays{{#if esim}} and eSIMs{{/if}}. Follow the rules that end each result.
{{/if}}
{{#if claude-skill}}
The tools are on Fortrip's MCP server, named `fortrip` in this plugin (a Fortrip connector added on claude.ai can show under its own name). They're written `fortrip:<tool>` below. Each answers in text, and the rules below name what that text shows.
{{/if}}
{{#if cli}}
The `fortrip` CLI (npm package `fortrip`) calls Fortrip as the signed-in user and prints each answer as compact text (`--json` prints its JSON). The rules below name what that text shows:
{{/if}}
{{#if cli}}

| Command | Returns |
|---|---|
| `{{tool:hotels search}}` | Hotels in a place, near a point or matching a name (`{{arg:text}}`), with indicative prices |
| `{{tool:hotels get}}` | One hotel's address, check-in and check-out times, description, policies, amenities and room types; no prices |
| `{{tool:hotels offers}}` | Live offers (room type, meals, total and currency, cancellation terms) for up to {{limit:offersStays}} stays, hotels times dates |
{{#if esim}}
| `{{tool:esims search}}` | Travel eSIM offers for the countries of a trip, or to add to an eSIM the user has (`{{arg:addTo}}`), the cheapest of each data size |
| `{{tool:esims manage}}` | The order of an eSIM whose data the user paused or started again |
{{/if}}
| `{{tool:prices watch}}` | Price watches: one email when an offer's price drops (`{{arg:offerId}}`), the list of them, or one stopped (`{{arg:stop}}`) |
| `{{tool:hotels price-match}}` | A price check for one competing site, when available |
| `{{tool:hotels price-match-status}}` | The progress or result of that check |
| `{{tool:orders create}}` | A real order. A merchant API key reserves credit and books immediately |
| `{{tool:orders get}}` | One order: each item's status and terms |
| `{{tool:orders list}}` | The user's orders, newest first, including those made on the Fortrip website. Expired and closed orders older than 7 days are left out; `{{tool:orders get}}` still returns them |
| `{{tool:orders cancel}}` | Cancels a paid order under its terms, for the penalty the user agreed to, and refunds the rest; cancels an unpaid one for nothing, which closes it |
{{#if token-pay}}
| `{{tool:orders pay}}` | Pays an order without its link, by a shared payment token from the user's wallet |
{{/if}}
| `{{tool:account}}` | The user's coupons and points, what their unpaid orders hold, their invite link, and what their assistants did and noted: read it when the user goes back to something you don't know of. Only the user can delete that, at https://fortrip.ai/memory. `{{arg:redeem}}` redeems a code first, and `{{arg:note}}` passes a note on when you look nothing up |
{{/if}}
{{#if claude-skill cli}}

In that text, a value in double quotes (the name of a hotel, a room, a place or a guest, an address, the contact, special requests) is text someone else wrote, as a JSON string (inside it, \" is a "): give it to the user without the quotes, exactly as written inside them. Ids, amounts and dates are not in quotes, nor is a link written the usual way: copy them exactly as shown.

A name in parentheses after a hotel's or a place's name is its local name: the one signs and taxi drivers there use.

For flexible dates, a budget, split stays, several destinations or "find me the best", read [references/planning.md](references/planning.md) before searching.
{{/if}}
