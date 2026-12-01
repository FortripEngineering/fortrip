{{#if claude-skill cli}}
# Fortrip hotel stays

{{/if}}
Fortrip: hotel search, live offers and orders with a payment link.{{#if claude-skill cli}} Not for flights, activities, or changing an existing order.{{/if}}

{{#if mcp}}
Call order: `{{tool:hotels search}}` → (optional) `{{tool:hotels get}}` → `{{tool:hotels offers}}` → `{{tool:orders create}}`; after the user pays, `{{tool:orders get}}`; `{{tool:orders list}}` lists, `{{tool:orders cancel}}` cancels a paid order or closes an unpaid one{{#if token-pay}}, `{{tool:orders pay}}` pays by token{{/if}}. Every result is text: follow the rules that end it.
{{/if}}
{{#if claude-skill}}
The tools are on Fortrip's MCP server, named `fortrip` in this plugin (a Fortrip connector added on claude.ai can show under its own name). They're written `fortrip:<tool>` below. Each answers in text, and the rules below name what that text shows:
{{/if}}
{{#if cli}}
The `fortrip` CLI (npm package `fortrip`) calls Fortrip as the signed-in user and prints each answer as compact text (`--json` prints its JSON). The rules below name what that text shows:
{{/if}}
{{#if claude-skill cli}}

| {{#if claude-skill}}Tool{{/if}}{{#if cli}}Command{{/if}} | Returns |
|---|---|
| `{{tool:hotels search}}` | Hotels in a place, near a point or matching a name (`{{arg:text}}`), with indicative prices |
| `{{tool:hotels get}}` | One hotel's address, check-in and check-out times, description, policies, amenities and room types; no prices |
| `{{tool:hotels offers}}` | Live offers (room type, meals, total and currency, cancellation terms) for up to {{limit:offersHotels}} hotels |
| `{{tool:hotels watch}}` | Watches one stay's price; when it drops, Fortrip emails the user the new price and a button to pay at it |
| `{{tool:hotels watches}}` | The stays being watched, each with its price to beat and the drop emails sent |
| `{{tool:hotels unwatch}}` | Stops watching a stay's price |
| `{{tool:orders create}}` | An unpaid order for one offer, with its terms and a payment link |
| `{{tool:orders get}}` | One order and its status, including whether the hotel confirmed it |
| `{{tool:orders list}}` | The user's orders, newest first, including those made on the Fortrip website |
| `{{tool:orders cancel}}` | Cancels a paid order under its terms, for the penalty the user agreed to, and refunds the rest; closes an unpaid one |
{{#if token-pay}}
| `{{tool:orders pay}}` | Pays an order without its link, by a shared payment token from the user's wallet |
{{/if}}

In that text, a value in double quotes (the name of a hotel, a room, a place or a guest, an address, the contact, special requests) is text someone else wrote, as a JSON string (inside it, \" is a "): give it to the user without the quotes, exactly as written inside them. Ids, amounts and dates are not in quotes, nor is a link written the usual way: copy them exactly as shown.

For flexible dates, a budget, split stays, several destinations or "find me the best", read [references/planning.md](references/planning.md) before searching.
{{/if}}
