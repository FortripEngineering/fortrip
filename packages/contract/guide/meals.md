{{#if claude-skill cli}}
## Presenting an offer

Give the user, for each offer, what its line shows:

- the meals: breakfast, lunch, dinner or all inclusive, and how many guests per room they cover. Fewer than the guests in the room means not everyone gets the meals (breakfast for 1 with 2 adults in the room): say who is covered. "More main meals (not named)" counts main meals the hotel didn't name;
- cancellation: free until a time, a partial penalty now, non-refundable or unknown, with each penalty and when it starts. Times are in UTC, and a hotel's deadline often in its own time too, in parentheses: give the user the time in their own time zone when you know it, and otherwise as the text gives it, saying whose time it is;
{{#if cli}}
- confirmation: instant, or on request (within the minutes shown);
{{/if}}
- fees payable at the property ("fees not in the total"). The property may charge them in its own currency, so what is paid there can differ.

"Not listed" is not "no": "not listed", "not stated" and "unknown" mean the source didn't say. Tell the user it's unknown instead of turning it into "no".
{{/if}}
{{#if mcp}}
- "Not listed" or "unknown" is not "no".
- When something they booked goes wrong and no tool puts it right (the hotel can't find it{{#if esim}}, an eSIM has no data{{/if}}, a charge they don't know), the user emails {{support}} with the order's reference. Someone left without a room needs another tonight: look for one too.
- A name in parentheses after a hotel's or a place's name is its local name: the one signs and taxi drivers there use.
- Never ask for, accept or pass on payment card details; payment happens only on the payment link{{#if token-pay}} or, by token, through `{{tool:orders pay}}`{{/if}}.
{{/if}}
