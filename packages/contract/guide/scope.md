{{#if claude-skill cli}}
# Fortrip

{{/if}}
{{#if esim}}
Fortrip: hotels and travel eSIMs, ordered together with one payment link.
{{/if}}
{{#if no-esim}}
Fortrip: hotel search, live offers and orders with a payment link.
{{/if}}

{{#if mcp}}
{{#if esim}}
Call order: `{{tool:hotels search}}` → (optional) `{{tool:hotels get}}` → `{{tool:hotels offers}}`, or `{{tool:esims search}}`; then one `{{tool:orders create}}` with every offer the user wants; after the user pays, `{{tool:orders get}}`. Follow the rules that end each result.
{{/if}}
{{#if no-esim}}
Call order: `{{tool:hotels search}}` → (optional) `{{tool:hotels get}}` → `{{tool:hotels offers}}` → `{{tool:orders create}}`; after the user pays, `{{tool:orders get}}`. Follow the rules that end each result.
{{/if}}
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
| `{{tool:hotels offers}}` | Live offers (room type, meals, total and currency, cancellation terms) for up to {{limit:offersHotels}} hotels |
{{#if esim}}
| `{{tool:esims search}}` | Travel eSIM offers for the countries of a trip, one per data size |
{{/if}}
| `{{tool:orders create}}` | An unpaid order of the offers given, with its terms and a payment link |
| `{{tool:orders get}}` | One order: each item's status and terms |
| `{{tool:orders list}}` | The user's orders, newest first, including those made on the Fortrip website. Expired and closed orders older than 7 days are left out; `{{tool:orders get}}` still returns them |
| `{{tool:orders cancel}}` | Cancels a paid order under its terms, for the penalty the user agreed to, and refunds the rest; cancels an unpaid one for nothing, which closes it |
{{#if token-pay}}
| `{{tool:orders pay}}` | Pays an order without its link, by a shared payment token from the user's wallet |
{{/if}}
{{/if}}
{{#if claude-skill cli}}

In that text, a value in double quotes (the name of a hotel, a room, a place or a guest, an address, the contact, special requests) is text someone else wrote, as a JSON string (inside it, \" is a "): give it to the user without the quotes, exactly as written inside them. Ids, amounts and dates are not in quotes, nor is a link written the usual way: copy them exactly as shown.

A name in parentheses after a hotel's or a place's name is its local name: the one signs and taxi drivers there use.

For flexible dates, a budget, split stays, several destinations or "find me the best", read [references/planning.md](references/planning.md) before searching.
{{/if}}
